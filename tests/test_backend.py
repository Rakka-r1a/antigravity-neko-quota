"""额度、设置及真实 stdio 协议的隔离回归，不访问真实账号。"""
import datetime as dt
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from unittest.mock import patch

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
from quota_backend import normalize_status, _local_address, _read_snapshot, _mac_antigravity_server_path
from desktop import worker

RESET='2030-01-01T00:00:00Z'
def fixture():
    return {'userStatus':{'name':'Fixture Identity','userTier':{'name':'FixtureTier'},'cascadeModelConfigData':{'clientModelConfigs':[
        {'label':'Gemini','quotaInfo':{'resetTime':RESET}},
        {'label':'Claude','quotaInfo':{'remainingFraction':1,'resetTime':RESET}},
        {'label':'Invalid','quotaInfo':{'remainingFraction':'NaN'}},
        {'label':'Missing','quotaInfo':{}}]},'planStatus':{'planInfo':{'planName':'FixturePlan'},'availablePromptCredits':500}}}


def summary_fixture():
    return {"response": {"groups": [
        {"buckets": [
            {"bucketId": "gemini-weekly", "window": "weekly", "remainingFraction": .64, "resetTime": RESET},
            {"bucketId": "gemini-5h", "window": "5h", "remainingFraction": .4205, "resetTime": "2030-01-02T00:00:00Z"},
        ]},
        {"buckets": [
            {"bucketId": "3p-weekly", "window": "weekly", "remainingFraction": .92, "resetTime": RESET},
            {"bucketId": "3p-5h", "window": "5h", "remainingFraction": .81, "resetTime": RESET},
        ]},
    ]}}

class BackendTests(unittest.TestCase):
    def test_mac_daemon_accepts_antigravity_images_only(self):
        for image in [
            "/Applications/Antigravity.app/Contents/Resources/bin/agy",
            "/Applications/Antigravity IDE.app/Contents/Resources/app/language_server_macos_arm",
        ]:
            self.assertTrue(_mac_antigravity_server_path(image))
        for image in ["/Applications/Other.app/Contents/MacOS/agy",
                      "/Applications/Antigravity.app/Contents/MacOS/Other",
                      "Antigravity.app/Contents/MacOS/language_server_macos"]:
            self.assertFalse(_mac_antigravity_server_path(image))

    def test_mac_window_tracking_prefers_foreground_host_and_ignores_other_layers(self):
        def window(pid, layer, x, width):
            return {"kCGWindowOwnerPID": pid, "kCGWindowLayer": layer,
                    "kCGWindowBounds": {"X": x, "Y": 0, "Width": width, "Height": 700}}
        windows = [window(3, 0, 0, 800), window(2, 2, -10, 800), window(2, 0, -20, 100),
                   window(1, 0, 0, 900), window(2, 0, -1200, 800)]
        snapshot = worker._mac_select_window(windows, {1, 2}, 2)
        self.assertEqual(snapshot["rect"], {"x": -1200, "y": 0, "width": 800, "height": 700})
        self.assertTrue(snapshot["active"])
        self.assertFalse(worker._mac_select_window(windows, {1, 2}, 3)["active"])
        self.assertFalse(worker._mac_select_window([], {1, 2}, 2)["visible"])

    def test_legacy_model_quota_is_explicit_and_does_not_invent_windows(self):
        with patch('quota_backend._quota_rpc',side_effect=[OSError(),fixture()]):
            result=_read_snapshot('127.0.0.1:1','fixture')
        self.assertEqual(result['quotaSource'],'legacy')
        self.assertTrue(all('window' not in row for row in result['groups']))

    def test_partial_summary_never_fills_missing_windows_from_model_values(self):
        data=summary_fixture()
        gemini,third_party=data['response']['groups']
        gemini['buckets'][0]['remainingFraction']=0
        gemini['buckets'][1]['disabled']=True
        third_party['buckets'][0].pop('remainingFraction')
        third_party['buckets'][1]['window']='weekly'
        with patch('quota_backend._quota_rpc',side_effect=[data,fixture()]):
            result=_read_snapshot('127.0.0.1:1','fixture')
        self.assertEqual(result['quotaSource'],'summary')
        self.assertEqual([(r['title'],r['window'],r['remainingPercent']) for r in result['groups']],[('Gemini','weekly',0)])

    def test_protobuf_zero_and_invalid_values(self):
        result=normalize_status(fixture())
        self.assertEqual([m['remainingPercent'] for m in result['models']],[0,100])
        self.assertEqual(result['account']['promptCredits'],500)
        self.assertTrue(all(g['grouping']=='same-values' for g in result['groups']))

    def test_range_is_clamped(self):
        data=fixture();configs=data['userStatus']['cascadeModelConfigData']['clientModelConfigs']
        configs[0]['quotaInfo']['remainingFraction']=-1;configs[1]['quotaInfo']['remainingFraction']=2
        self.assertEqual([m['remainingPercent'] for m in normalize_status(data)['models']],[0,100])

    def test_only_loopback_endpoints(self):
        for address in ['127.0.0.1:1234','http://localhost:1234','http://[::1]:1234']:
            self.assertTrue(_local_address(address).startswith('http://'))
        for address in ['https://example.com:443','file:///local','http://127.0.0.1','http://user:pass@localhost:1234']:
            with self.assertRaises(ValueError):_local_address(address)

    def test_setting_validation_and_preservation(self):
        with tempfile.TemporaryDirectory() as temp,patch.object(worker,'DATA',Path(temp)):
            state=worker.save_state({'scale':1.4,'bubbleScale':2.5,'sound':False,'volume':.25,'token':'never-save'})
            self.assertNotIn('token',state)
            changed=worker.save_state({'scale':True,'bubbleScale':9,'sound':True})
            self.assertEqual(changed['scale'],1.4);self.assertEqual(changed['bubbleScale'],2.5)
            self.assertTrue(changed['sound']);self.assertEqual(worker.load_state(),changed)

    def test_stdio_protocol_and_resource(self):
        class Handler(BaseHTTPRequestHandler):
            def do_POST(self):
                if self.headers.get('x-codeium-csrf-token')!='fixture-token':self.send_error(403);return
                self.rfile.read(int(self.headers.get('Content-Length','0')))
                result=summary_fixture() if self.path.endswith('/RetrieveUserQuotaSummary') else fixture()
                data=json.dumps(result).encode();self.send_response(200);self.end_headers();self.wfile.write(data)
            def log_message(self,*args):pass
        http=ThreadingHTTPServer(('127.0.0.1',0),Handler)
        thread=threading.Thread(target=http.serve_forever,daemon=True);thread.start()
        try:
            with tempfile.TemporaryDirectory() as data:
                env=os.environ.copy();env.update(NEKO_DISABLE_DESKTOP='1',NEKO_PYTHON=sys.executable,PLUGIN_DATA=data,ANTIGRAVITY_LS_ADDRESS=f'127.0.0.1:{http.server_port}',ANTIGRAVITY_CSRF_TOKEN='fixture-token')
                requests=[{'jsonrpc':'2.0','id':1,'method':'initialize','params':{}},
                    {'jsonrpc':'2.0','method':'notifications/initialized'},
                    {'jsonrpc':'2.0','id':2,'method':'tools/list'},
                    {'jsonrpc':'2.0','id':3,'method':'resources/read','params':{'uri':'ui://neko-quota/app.html'}},
                    {'jsonrpc':'2.0','id':4,'method':'tools/call','params':{'name':'refresh_quota'}},
                    {'jsonrpc':'2.0','id':5,'method':'tools/call','params':{'name':'save_widget_settings','arguments':{'settings':{'scale':1.4}}}},
                    {'jsonrpc':'2.0','id':6,'method':'tools/call','params':{'name':'get_widget_settings'}}]
                config=json.loads((ROOT/'mcp_config.json').read_text(encoding='utf-8'))['mcpServers']['neko_quota']
                node=shutil.which(config['command'])
                command=[node,*[arg.replace('${PLUGIN_ROOT}',str(ROOT)) for arg in config['args']]] if node else [sys.executable,str(ROOT/'server.py')]
                result=subprocess.run(command,input='\n'.join(map(json.dumps,requests))+'\n',text=True,encoding='utf-8',capture_output=True,env=env,timeout=15)
                self.assertEqual(result.returncode,0,result.stderr)
                responses={msg['id']:msg for msg in map(json.loads,result.stdout.splitlines())}
                self.assertEqual(len(responses),6);self.assertEqual(responses[1]['result']['serverInfo']['version'],json.loads((ROOT/'package.json').read_text(encoding='utf-8'))['version'])
                self.assertEqual(len(responses[2]['result']['tools']),6)
                html=responses[3]['result']['contents'][0]['text'];self.assertIn('data:audio/wav;base64,',html);self.assertNotIn('__CHARACTER_DATA_URI__',html)
                snapshot=responses[4]['result']['structuredContent'];self.assertTrue(snapshot['ok']);self.assertEqual(snapshot['models'][0]['remainingPercent'],0)
                self.assertEqual(snapshot['quotaSource'],'summary')
                self.assertEqual([(g['title'],g['window'],g['remainingPercent']) for g in snapshot['groups']],[
                    ('Gemini','5h',42),('Gemini','weekly',64),('Claude / GPT','5h',81),('Claude / GPT','weekly',92)])
                self.assertIn('Claude / GPT · 每周',responses[4]['result']['content'][0]['text'])
                self.assertNotIn('fixture-token',json.dumps(responses))
                for identity in ['Fixture Identity','FixturePlan','FixtureTier']:
                    self.assertNotIn(identity,json.dumps(responses))
                self.assertEqual(responses[6]['result']['structuredContent']['scale'],1.4)
        finally:http.shutdown();http.server_close();thread.join(timeout=2)

if __name__=='__main__':unittest.main()
