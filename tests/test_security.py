"""隐私、重定向、签名与更新失败恢复的独立回归。"""
import base64
import hashlib
import json
from pathlib import Path
import threading
import unittest
import urllib.error
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from unittest.mock import patch
import quota_backend as quota
import update_backend as updater
from server import _build_summary_text
import test_updates
fixture=test_updates.fixture
COMMIT=test_updates.COMMIT

class PrivacyTests(unittest.TestCase):
    def test_account_identity_is_never_normalized_or_summarized(self):
        raw={'userStatus':{'name':'Private Identity','email':'private@example.invalid','planStatus':{'planInfo':{'planName':'PrivatePlan'},'availablePromptCredits':123},'userTier':{'name':'PrivateTier'}}}
        snapshot=quota.normalize_status(raw)
        self.assertEqual(snapshot['account'],{'promptCredits':123,'flowCredits':None})
        text=json.dumps(snapshot)+_build_summary_text(snapshot)
        for secret in ['Private Identity','private@example.invalid','PrivatePlan','PrivateTier']:self.assertNotIn(secret,text)
        self.assertNotIn('Private Identity',_build_summary_text({'ok':True,'account':{'name':'Private Identity','planName':'PrivatePlan'}}))

    def test_redirects_never_reach_another_origin_with_csrf(self):
        captured=[];status=[302]
        class Sink(BaseHTTPRequestHandler):
            def do_GET(self):
                captured.append(self.headers.get('x-codeium-csrf-token'));self.send_response(200);self.end_headers();self.wfile.write(b'{"userStatus":{}}')
            def do_POST(self):self.do_GET()
            def log_message(self,*args):pass
        sink=ThreadingHTTPServer(('127.0.0.1',0),Sink)
        class Redirect(BaseHTTPRequestHandler):
            # def do_POST(self):self.send_response(status[0]);self.send_header('Location',f'http://localhost:{sink.server_port}/target');self.end_headers()  # old: 未消费请求体就关闭连接会在 Windows 上偶发连接重置
            # [FIX 2026.11.30] 测试服务器完整消费请求后返回重定向，避免未读请求体造成 RST 干扰安全断言。
            def do_POST(self):
                self.rfile.read(int(self.headers.get('Content-Length','0')))
                self.send_response(status[0]);self.send_header('Location',f'http://localhost:{sink.server_port}/target');self.send_header('Content-Length','0');self.end_headers()
            def log_message(self,*args):pass
        redirect=ThreadingHTTPServer(('127.0.0.1',0),Redirect)
        threads=[threading.Thread(target=s.serve_forever,daemon=True) for s in (sink,redirect)]
        for thread in threads:thread.start()
        try:
            for code in [301,302,303,307,308]:
                status[0]=code
                with self.subTest(code=code),self.assertRaises(urllib.error.HTTPError):quota._status(f'127.0.0.1:{redirect.server_port}','fixture-csrf-only')
            self.assertEqual(captured,[])
        finally:
            for server in (sink,redirect):server.shutdown();server.server_close()
            for thread in threads:thread.join(timeout=2)

class SignatureTests(unittest.TestCase):
    def setUp(self):
        data=json.loads(Path(__file__).with_name('signature-fixture.json').read_text(encoding='utf-8'))
        self.modulus=int(data['modulus'],16);self.payload=base64.b64decode(data['payload']);self.signature=data['signature'].encode()

    def test_accepts_valid_node_crypto_signature(self):
        updater._verify_signature(self.payload,self.signature,self.modulus)

    def test_rejects_tampering_missing_signature_and_wrong_key(self):
        with self.assertRaises(ValueError):updater._verify_signature(self.payload+b' ',self.signature,self.modulus)
        for invalid in [b'',b'not-base64!',base64.b64encode(b'\x00'*384),base64.b64encode(b'\xff'*384)]:
            with self.subTest(signature=invalid[:15]),self.assertRaises(ValueError):updater._verify_signature(self.payload,invalid,self.modulus)
        with self.assertRaises(ValueError):updater._verify_signature(self.payload,self.signature)

    def test_remote_manifest_is_verified_before_json_is_used(self):
        verify=updater._verify_signature
        with patch.object(updater,'_read',side_effect=[b'{"object":{"sha":"'+b'a'*40+b'"}}',self.payload,self.signature]),patch.object(updater,'_verify_signature',side_effect=lambda payload,sig:verify(payload,sig,self.modulus)) as verifier:
            commit,manifest=updater._remote_manifest()
            self.assertEqual(commit,'a'*40);self.assertEqual(manifest['version'],'9.0.0');verifier.assert_called_once()
        with patch.object(updater,'_read',side_effect=[b'{"object":{"sha":"'+b'a'*40+b'"}}',self.payload+b' ',self.signature]),patch.object(updater,'_verify_signature',side_effect=lambda payload,sig:verify(payload,sig,self.modulus)):
            with self.assertRaises(ValueError):updater._remote_manifest()

class RollbackTests(unittest.TestCase):
    setUp=test_updates.UpdateTests.setUp
    def test_new_file_and_pending_file_are_quarantined_on_failure(self):
        payloads,manifest=fixture();name='assets/gemini-bust-v99.png';payloads[name]=b'fixture image';manifest['files']={name:hashlib.sha256(payloads[name]).hexdigest(),**manifest['files']}
        replace=updater.os.replace;calls=[]
        def fail_once(source,target):
            calls.append(target)
            if len(calls)==3:raise PermissionError('fixture failure')
            return replace(source,target)
        with patch.object(updater.os,'replace',side_effect=fail_once):
            with self.assertRaises(PermissionError):updater.apply_manifest(self.root,self.data,COMMIT,manifest,payloads.__getitem__)
        self.assertFalse((self.root/name).exists());self.assertFalse(list(self.root.rglob('*.pending')))
        self.assertEqual(updater.current_version(self.root),'1.3.1');self.assertEqual((self.root/'server.py').read_bytes(),b'# original code')
        quarantined=list((self.data/'updates'/COMMIT).glob('failed-*/'+name));self.assertEqual(len(quarantined),1);self.assertEqual(quarantined[0].read_bytes(),payloads[name])

    def test_receipt_failure_rolls_back_version_and_preserves_old_receipt(self):
        payloads,manifest=fixture();receipt=self.data/'installed-update.json';receipt.write_bytes(b'old receipt')
        replace=updater.os.replace
        def fail_receipt(source,target):
            if Path(target)==receipt:raise PermissionError('fixture receipt failure')
            return replace(source,target)
        with patch.object(updater.os,'replace',side_effect=fail_receipt):
            with self.assertRaises(PermissionError):updater.apply_manifest(self.root,self.data,COMMIT,manifest,payloads.__getitem__)
        self.assertEqual(updater.current_version(self.root),'1.3.1');self.assertEqual(receipt.read_bytes(),b'old receipt')
        self.assertFalse(list(self.root.rglob('*.pending')))

if __name__=='__main__':unittest.main()
