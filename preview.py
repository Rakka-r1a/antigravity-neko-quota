"""只绑定本机的外观预览；演示数据使用独立地址并在界面明确标注。"""
from __future__ import annotations
import datetime as dt
import json
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit
from quota_backend import fetch_quota_snapshot_v2, normalize_status


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.headers.get('Sec-Fetch-Site') == 'cross-site':
            self.send_error(403)
            return
        path = urlsplit(self.path).path
        if path in ('/', '/preview'):
            # data = (Path(__file__).parent / 'ui/app-v2.html').read_bytes()  # old: V1.2
            data = (Path(__file__).parent / 'ui/app-v3.html').read_bytes()  # [FIX 2026.11.28] 预览使用最终安装的 V1.3 页面。
            content_type = 'text/html; charset=utf-8'
        elif path == '/__neko_snapshot':
            data = json.dumps(fetch_quota_snapshot_v2(), ensure_ascii=False).encode('utf-8')
            content_type = 'application/json; charset=utf-8'
        elif path == '/__neko_demo':
            reset = (dt.datetime.now(dt.timezone.utc) + dt.timedelta(days=6, hours=17)).isoformat()
            data = json.dumps(normalize_status({'userStatus': {'planStatus': {'availablePromptCredits':500,'availableFlowCredits':100}, 'cascadeModelConfigData': {'clientModelConfigs': [
                {'label':'Gemini Pro','quotaInfo':{'remainingFraction':.215,'resetTime':reset}},
                {'label':'Gemini Flash','quotaInfo':{'remainingFraction':.215,'resetTime':reset}},
                {'label':'Claude','quotaInfo':{'remainingFraction':1,'resetTime':reset}},
                {'label':'GPT','quotaInfo':{'remainingFraction':1,'resetTime':reset}},
            ]}}}), ensure_ascii=False).encode('utf-8')
            content_type = 'application/json; charset=utf-8'
        else:
            self.send_error(404)
            return
        self.send_response(200)
        self.send_header('Content-Type',content_type)
        self.send_header('Content-Length',str(len(data)))
        self.send_header('Cache-Control','no-store')
        self.send_header('X-Content-Type-Options','nosniff')
        self.end_headers()
        self.wfile.write(data)

    def log_message(self, *_args):
        pass


if __name__ == '__main__':
    server = ThreadingHTTPServer(('127.0.0.1',0),Handler)
    print(f'PREVIEW_URL=http://127.0.0.1:{server.server_port}/',flush=True)
    server.serve_forever()
