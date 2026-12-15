#!/usr/bin/env python3
"""用两个本机合成页验证同一 Chrome/MCP 会话、移动模拟和对账。"""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import re
import runpy
import sys
import threading
import time

BASE = Path(__file__).resolve().parent
SESSION = runpy.run_path(str(BASE / 'chrome-devtools-session.py'))
ENDPOINT = SESSION['socket_path'](Path.home() / '.testops-chrome-dev')
request = SESSION['request']


def smoke():
    nonce = str(time.time_ns())
    revision = '/verify-' + nonce
    html = b'''<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
<h1>Local TestOps session smoke</h1><p id="metric"></p><script>
const update=()=>{document.getElementById('metric').textContent=
  ['W'+innerWidth,'H'+innerHeight,'D'+devicePixelRatio,('ontouchstart' in window)?'TOUCH':'MOUSE',
  navigator.userAgent.includes('iPhone')?'IPHONE':'DESKTOP'].join(' ');}
update();addEventListener('resize',update);setInterval(update,100);
</script>'''

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            if self.path not in (revision + '/pc', revision + '/mobile'):
                self.send_error(404)
                return
            self.send_response(200)
            self.send_header('Content-Type', 'text/html; charset=utf-8')
            self.end_headers()
            self.wfile.write(html)

        def log_message(self, *_):
            pass

    def call(cmd, **data):
        return request(ENDPOINT, {'cmd': cmd, **data})

    def batch(*items):
        results = call('batch', calls=list(items))
        assert len(results) == len(items)
        assert not any(item.get('isError') for item in results), results
        return [' '.join(c['text'] for c in item['content'] if c['type'] == 'text')
                for item in results]

    def step(tool, args, label=None):
        value = {'tool': tool, 'args': args}
        if label:
            value['operationId'] = 'smoke-' + nonce + '-' + label
        return value

    def resolve(label):
        return call('resolve', id='smoke-' + nonce + '-' + label, outcome='confirmed')

    def expect_rejected(item, fragment):
        try:
            call('batch', calls=[item])
        except RuntimeError as err:
            assert fragment in str(err), err
        else:
            raise AssertionError('没有拒绝预期的负向请求')

    def pages():
        return batch(step('list_pages', {}))[0]

    def snapshot(page):
        return batch(step('take_snapshot', {'pageId': page}))[0]

    with ThreadingHTTPServer(('127.0.0.1', 0), Handler) as server:
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            before = call('status')
            assert before['pendingOperation'] is None
            assert before['mcpAlive'] and before['address'] == '127.0.0.1'
            url = 'http://127.0.0.1:' + str(server.server_port) + revision
            expect_rejected(step('navigate_page', {'pageId': 1, 'url': 'https://invalid.example',
                                                   'initScript': 'guard-test'}, 'reject'), '禁止')
            expect_rejected(step('navigate_page', {'pageId': 1, 'url': 'https://invalid.example'},
                                 'reject-origin'), '来源')
            ids = []
            for mode in ('pc', 'mobile'):
                item = step('new_page', {'url': url + '/' + mode}, 'open-' + mode)
                batch(item)
                match = re.search(r'(?m)^(\d+):\s+' + re.escape(url + '/' + mode) + r'(?:\s|$)', pages())
                assert match, '未找到刚打开的合成页'
                ids.append(int(match[1]))
                assert 'Local TestOps session smoke' in snapshot(ids[-1])
                expect_rejected(item, '待对账')
                resolve('open-' + mode)
                expect_rejected(item, '已使用')
            pc, mobile = ids
            batch(step('emulate', {'pageId': mobile, 'viewport': '375x667x2,mobile,touch',
                                   'userAgent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) '
                                                'AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148'},
                       'mobile-size'))
            for _ in range(20):
                mobile_text = snapshot(mobile)
                if 'W375 H667 D2 TOUCH IPHONE' in mobile_text:
                    break
                time.sleep(.15)
            assert 'W375 H667 D2 TOUCH IPHONE' in mobile_text, mobile_text
            resolve('mobile-size')
            assert 'DESKTOP' in snapshot(pc) and 'MOUSE' in snapshot(pc)
            for name, page in zip(('pc', 'mobile'), ids):
                batch(step('select_page', {'pageId': page}))
                assert 'Local TestOps session smoke' in snapshot(page)
                assert 'selected' in pages()
            during = call('status')
            assert (before['chromePid'], before['mcpPid']) == (during['chromePid'], during['mcpPid'])
            for page in ids:
                label = 'close-' + str(page)
                batch(step('close_page', {'pageId': page}, label))
                assert not re.search(r'(?m)^' + str(page) + ':', pages())
                resolve(label)
            after = call('status')
            assert after['pendingOperation'] is None
            assert (after['chromePid'], after['mcpPid']) == (before['chromePid'], before['mcpPid'])
            print('PASS: desktop, mobile 375x667/DPR2/touch/iPhone UA, stable Chrome/MCP PIDs, '
                  'unapproved URL/arguments/duplicate rejected, synthetic tabs closed only, no pending operation')
            print('Chrome PID:', after['chromePid'], 'MCP PID:', after['mcpPid'])
        finally:
            server.shutdown()
            thread.join(timeout=3)


if __name__ == '__main__':
    sys.exit(smoke())
