"""额度、设置及真实 stdio 协议的隔离回归，不访问真实账号。"""
import datetime as dt
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from unittest.mock import patch

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
from quota_backend import normalize_status, _local_address
from desktop import worker

RESET='2030-01-01T00:00:00Z'
def fixture():
    return {'userStatus':{'name':'Fixture Identity','userTier':{'name':'FixtureTier'},'cascadeModelConfigData':{'clientModelConfigs':[
        {'label':'Gemini','quotaInfo':{'resetTime':RESET}},
        {'label':'Claude','quotaInfo':{'remainingFraction':1,'resetTime':RESET}},
        {'label':'Invalid','quotaInfo':{'remainingFraction':'NaN'}},
        {'label':'Missing','quotaInfo':{}}]},'planStatus':{'planInfo':{'planName':'FixturePlan'},'availablePromptCredits':500}}}

class BackendTests(unittest.TestCase):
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
                data=json.dumps(fixture()).encode();self.send_response(200);self.end_headers();self.wfile.write(data)
            def log_message(self,*args):pass
        http=ThreadingHTTPServer(('127.0.0.1',0),Handler)
        thread=threading.Thread(target=http.serve_forever,daemon=True);thread.start()
        try:
            with tempfile.TemporaryDirectory() as data:
                env=os.environ.copy();env.update(NEKO_DISABLE_DESKTOP='1',PLUGIN_DATA=data,ANTIGRAVITY_LS_ADDRESS=f'127.0.0.1:{http.server_port}',ANTIGRAVITY_CSRF_TOKEN='fixture-token')
                requests=[{'jsonrpc':'2.0','id':1,'method':'initialize','params':{}},
                    {'jsonrpc':'2.0','method':'notifications/initialized'},
                    {'jsonrpc':'2.0','id':2,'method':'tools/list'},
                    {'jsonrpc':'2.0','id':3,'method':'resources/read','params':{'uri':'ui://neko-quota/app.html'}},
                    {'jsonrpc':'2.0','id':4,'method':'tools/call','params':{'name':'refresh_quota'}},
                    {'jsonrpc':'2.0','id':5,'method':'tools/call','params':{'name':'save_widget_settings','arguments':{'settings':{'scale':1.4}}}},
                    {'jsonrpc':'2.0','id':6,'method':'tools/call','params':{'name':'get_widget_settings'}}]
                result=subprocess.run([sys.executable,str(ROOT/'server.py')],input='\n'.join(map(json.dumps,requests))+'\n',text=True,encoding='utf-8',capture_output=True,env=env,timeout=15)
                self.assertEqual(result.returncode,0,result.stderr)
                responses={msg['id']:msg for msg in map(json.loads,result.stdout.splitlines())}
                self.assertEqual(len(responses),6);self.assertEqual(responses[1]['result']['serverInfo']['version'],json.loads((ROOT/'package.json').read_text(encoding='utf-8'))['version'])
                self.assertEqual(len(responses[2]['result']['tools']),6)
                html=responses[3]['result']['contents'][0]['text'];self.assertIn('data:audio/wav;base64,',html);self.assertNotIn('__CHARACTER_DATA_URI__',html)
                snapshot=responses[4]['result']['structuredContent'];self.assertTrue(snapshot['ok']);self.assertEqual(snapshot['models'][0]['remainingPercent'],0)
                self.assertNotIn('fixture-token',json.dumps(responses))
                for identity in ['Fixture Identity','FixturePlan','FixtureTier']:
                    self.assertNotIn(identity,json.dumps(responses))
                self.assertEqual(responses[6]['result']['structuredContent']['scale'],1.4)
        finally:http.shutdown();http.server_close();thread.join(timeout=2)

if __name__=='__main__':unittest.main()
