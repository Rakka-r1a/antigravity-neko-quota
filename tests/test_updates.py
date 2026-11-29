"""在隔离安装目录验收更新的下载校验、应用、恢复与 Git 保护。"""
import hashlib
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import update_backend as updater

COMMIT="a"*40

def fixture():
    payloads={"package.json":b'{"version":"1.4.0"}',"server.py":b"# new code", "ui/app-v3.html":b"<html>new UI</html>"}
    return payloads,{"version":"1.4.0","files":{name:hashlib.sha256(data).hexdigest() for name,data in payloads.items()}}

class UpdateTests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory();self.addCleanup(self.temp.cleanup)
        self.root=Path(self.temp.name)/"plugin";self.root.mkdir();(self.root/"ui").mkdir()
        self.data=Path(self.temp.name)/"data";self.data.mkdir()
        (self.root/"package.json").write_text('{"version":"1.3.1"}')
        (self.root/"server.py").write_bytes(b"# original code")
        (self.root/"ui/app-v3.html").write_bytes(b"<html>old UI</html>")
        (self.data/"desktop-state.json").write_bytes(b'{"scale":1.4}')

    def test_apply_verified_files_and_preserve_settings_and_previous_files(self):
        payloads,manifest=fixture()
        result=updater.apply_manifest(self.root,self.data,COMMIT,manifest,payloads.__getitem__)
        self.assertTrue(result["installed"])
        self.assertEqual(updater.current_version(self.root),"1.4.0")
        self.assertEqual((self.root/"server.py").read_bytes(),payloads["server.py"])
        self.assertEqual((self.data/"desktop-state.json").read_bytes(),b'{"scale":1.4}')
        self.assertEqual((self.data/"updates"/COMMIT/"previous/server.py").read_bytes(),b"# original code")
        self.assertFalse(list(Path(self.temp.name).rglob("*.zip")))

    def test_bad_hash_never_modifies_installation(self):
        payloads,manifest=fixture();payloads["server.py"]=b"corrupted"
        with self.assertRaises(ValueError):updater.apply_manifest(self.root,self.data,COMMIT,manifest,payloads.__getitem__)
        self.assertEqual(updater.current_version(self.root),"1.3.1")
        self.assertEqual((self.root/"server.py").read_bytes(),b"# original code")

    def test_rejects_traversal_and_unknown_files(self):
        for name in ["../outside.py","assets/../../outside.py",".git/config","desktop-state.json","node_modules/x.js","assets/file.exe"]:
            payloads,manifest=fixture();manifest["files"][name]="a"*64
            with self.assertRaises(ValueError):updater.validate_manifest(manifest)

    def test_source_checkout_never_applies(self):
        (self.root/".git").mkdir();payloads,manifest=fixture()
        result=updater.apply_manifest(self.root,self.data,COMMIT,manifest,lambda _:self.fail("源码目录不应下载"))
        self.assertFalse(result["canInstall"]);self.assertEqual(updater.current_version(self.root),"1.3.1")

    def test_mid_apply_failure_restores_original_files(self):
        payloads,manifest=fixture();original=updater.os.replace;calls=[]
        def fail_once(source,target):
            calls.append(target)
            if len(calls)==2:raise PermissionError("fixture failure")
            return original(source,target)
        with patch.object(updater.os,"replace",side_effect=fail_once):
            with self.assertRaises(PermissionError):updater.apply_manifest(self.root,self.data,COMMIT,manifest,payloads.__getitem__)
        self.assertEqual(updater.current_version(self.root),"1.3.1")
        self.assertEqual((self.root/"server.py").read_bytes(),b"# original code")
        self.assertEqual((self.root/"ui/app-v3.html").read_bytes(),b"<html>old UI</html>")

    def test_network_check_reports_actual_remote_version_and_git_hint(self):
        _,manifest=fixture()
        with patch.object(updater,"_remote_manifest",return_value=(COMMIT,manifest)):
            result=updater.check_update(self.root);self.assertTrue(result["available"]);self.assertTrue(result["canInstall"])
            (self.root/".git").mkdir();result=updater.check_update(self.root)
            self.assertFalse(result["canInstall"]);self.assertIn("git pull",result["message"])

if __name__=="__main__":unittest.main()
