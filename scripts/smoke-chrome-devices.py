"""专用临时会话，仅访问本机合成页面。"""
import json
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import re
import socket
import subprocess
import sys
import tempfile
import threading
import time

import chrome_devices as devices


class Page(BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200)
        self.send_header('Content-Type', 'text/html')
        self.end_headers()
        if self.path == '/no-meta':
            self.wfile.write(b'<h1>No viewport meta</h1>')
            return
        self.wfile.write(b'<meta name="viewport" content="width=device-width,initial-scale=1">'
                         b'<h1 id="title">Device smoke</h1>'
                         b'<p id="card" style="width:120px;height:24px;font-size:16px;line-height:24px">Example</p>'
                         b'<p data-testid="repeat">Same</p><p data-testid="repeat">Same</p>')

    def log_message(self, *_):
        pass


def smoke():
    with tempfile.TemporaryDirectory(prefix='testops-devices-') as folder, ThreadingHTTPServer(('127.0.0.1', 0), Page) as server:
        with socket.socket() as sock:
            sock.bind(('127.0.0.1', 0))
            port = sock.getsockname()[1]
        threading.Thread(target=server.serve_forever, daemon=True).start()
        root = Path(folder)
        cli = Path(__file__).with_name('chrome-devtools-session.py')

        def run(*args):
            return json.loads(subprocess.check_output([sys.executable, '-B', str(cli), '--state', folder, *map(str, args)]))

        def batch(call):
            plan = root / 'calls.json'
            plan.write_text(json.dumps([call]))
            result = run('batch', plan)[0]
            assert not result.get('isError'), result
            return result['content'][0]['text']

        initial = run('start', '--port', port)
        try:
            pages = []
            for name in ('pc', 'mobile', 'no-meta'):
                url = 'http://127.0.0.1:' + str(server.server_port) + '/' + name
                batch({'tool':'new_page', 'operationId':name, 'args':{'url':url}})
                rows = batch({'tool':'list_pages'})
                page = int(re.search(r'(?m)^(\d+): ' + re.escape(url), rows)[1])
                pages.append(page)
                if run('status')['pendingOperation']:
                    run('resolve', name, 'confirmed')
            pc, mobile, no_meta = pages
            # V2 只输出断言状态，不输出原始观测数据。
            plan_file = root / 'observe-v2.json'
            plan = {'version': 2, 'page': {'id': pc, 'origin': 'http://127.0.0.1:' + str(server.server_port),
                                           'path': '/pc'}, 'steps': [
                {'id':'heading','op':'assert-accessible-name','selector':'#title','equals':'Device smoke'},
                {'id':'width','op':'assert-css-metric','selector':'#card','metric':'width','equals':120,'tolerance':0},
                {'id':'font','op':'assert-css-metric','selector':'#card','metric':'fontSize','equals':16,'tolerance':0},
                {'id':'wrong','op':'assert-css-metric','selector':'#card','metric':'height','equals':25,'tolerance':0},
                {'id':'duplicate','op':'assert-accessible-name','selector':'[data-testid="repeat"]','equals':'Same'},
            ]}
            plan_file.write_text(json.dumps(plan))
            output = run('batch', plan_file, '--v2-only')
            assert [row['status'] for row in output['steps']] == ['passed','passed','passed','failed','blocked'], output
            assert output['writesAttempted'] == 0 and 'Device smoke' not in str(output)
            print('PASS: V2 bounded text, geometry/font, real mismatch and duplicate block', flush=True)

            assert initial['brokerProtocol'] == 2
            assert run('start', '--port', port)['reused']
            before = run('device-observe', pc)['observed']
            custom = root / 'library.json'
            custom.write_text(json.dumps([devices.preset('custom-wide', 736, 414, 3)]))
            for device in devices.catalog(custom):
                r = run('device-apply', mobile, device, '--custom', custom)
                obs = r['observed']
                print(device, obs['width'], obs['height'], obs['dpr'], obs['touch'], obs['screenOrientation'], r['mismatches'], flush=True)
                assert r['matches'] and obs['visualWidth'] == obs['width'] and obs['visualHeight'] == obs['height'], r
            mismatch = run('device-apply', no_meta, 'iphone-6s')
            assert not mismatch['matches'] and 'visualViewport' in mismatch['mismatches'], mismatch
            assert run('device-observe', pc)['observed'] == before
            restored = run('device-reset', mobile)['observed']
            assert restored['userAgent'] == before['userAgent'] and restored['touch'] == before['touch'], restored
            after = run('status')
            assert all(initial[k] == after[k] for k in ('mcpPid','chromePid'))
            assert not after['pendingOperation']
            print('PASS: 7 presets + custom landscape, PC isolation, reset, session reuse')
        finally:
            run('shutdown')
            server.shutdown()
            time.sleep(1)


if __name__ == '__main__':
    smoke()
