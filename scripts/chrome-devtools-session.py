#!/usr/bin/env python3
"""本机开发测试专用 Chrome/MCP 会话；不是正式运行工作器。"""
import argparse
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import selectors
import signal
import socket
import stat
import subprocess
import sys
import time
import urllib.request
from urllib.parse import urlsplit

from chrome_devtools_batch import LEGACY_EFFECTS, run_observation_plan

CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
NO_PROXY = urllib.request.build_opener(urllib.request.ProxyHandler({}))
MAX = 2_000_000
TIMEOUT = 35
BROKER_PROTOCOL = 2
READ_ONLY = {'list_pages', 'take_snapshot', 'select_page'}
SCOPED_ACTIONS = {'new_page', 'navigate_page', 'click', 'fill', 'fill_form', 'hover',
                  'press_key', 'emulate', 'resize_page', 'close_page'}
FIELDS = {
    'list_pages': set(), 'take_snapshot': {'pageId', 'selector'},
    'select_page': {'pageId', 'bringToFront'},
    'new_page': {'url', 'background'}, 'navigate_page': {'pageId', 'url', 'type'},
    'close_page': {'pageId'}, 'click': {'pageId', 'uid'}, 'fill': {'pageId', 'uid', 'value'},
    'fill_form': {'pageId', 'elements'}, 'hover': {'pageId', 'uid'},
    'press_key': {'pageId', 'key'}, 'emulate': {'pageId', 'viewport', 'userAgent'},
    'resize_page': {'pageId', 'width', 'height'},
}


def allowed_url(url, origins, debug_port=None):
    if url == 'about:blank':
        return True
    target = urlsplit(url)
    if target.scheme not in ('http', 'https') or not target.hostname or target.username or target.password:
        return False
    if debug_port is not None and target.port == debug_port and target.hostname in ('127.0.0.1', 'localhost', '::1'):
        return False
    if target.hostname == '127.0.0.1' and target.port:
        return True
    return target.scheme + '://' + target.netloc in origins


def validate_call(call, origins, debug_port=None):
    tool, args = call.get('tool'), call.get('args', {})
    if tool not in FIELDS or not isinstance(args, dict) or not args.keys() <= FIELDS[tool]:
        raise RuntimeError('禁止未登记的工具或参数')
    if tool != 'list_pages' and tool != 'new_page' and (
            type(args.get('pageId')) is not int or args['pageId'] < 1):
        raise RuntimeError('必须明确指定已核对的页面编号')
    if tool in ('new_page', 'navigate_page') and (not isinstance(args.get('url'), str)
            or not allowed_url(args['url'], origins, debug_port) or args.get('type', 'url') != 'url'):
        raise RuntimeError('目标 URL 不在显式批准的来源内')
    if tool in SCOPED_ACTIONS and not re.fullmatch(r'[A-Za-z0-9_.:-]{1,64}', call.get('operationId', '')):
        raise RuntimeError('交互步骤需要独立操作编号；编号不等于批准')


def line(file):
    raw = file.readline(MAX + 1)
    if not raw or len(raw) > MAX or not raw.endswith(b'\n'):
        raise RuntimeError('连接中断或消息过大；不要重发未知结果的操作')
    return json.loads(raw)


def send(file, value):
    raw = json.dumps(value, ensure_ascii=False).encode() + b'\n'
    if len(raw) > MAX:
        raise RuntimeError('消息超过限制')
    file.write(raw)
    file.flush()


def private_dir(path):
    path.mkdir(mode=0o700, parents=True, exist_ok=True)
    s = path.lstat()
    if not stat.S_ISDIR(s.st_mode) or s.st_uid != os.getuid() or s.st_mode & 0o077:
        raise RuntimeError('会话目录必须由本人持有且权限为 0700')
    return path


def write_state(path, data):
    fd = os.open(path.with_suffix('.tmp'), os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
    with os.fdopen(fd, 'w') as file:
        json.dump(data, file, ensure_ascii=False)
        file.flush()
        os.fsync(file.fileno())
    os.replace(path.with_suffix('.tmp'), path)
    directory = os.open(path.parent, os.O_RDONLY)
    try:
        os.fsync(directory)
    finally:
        os.close(directory)


def read_state(path):
    if not path.exists():
        return None
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW)
    with os.fdopen(fd) as file:
        return json.load(file)


def listeners(port):
    r = subprocess.run(['/usr/sbin/lsof', '-nP', '-iTCP:' + str(port), '-sTCP:LISTEN', '-Fpnc'],
                       capture_output=True, text=True, timeout=5)
    if r.returncode not in (0, 1) or r.stderr.strip():
        raise RuntimeError('无法核实调试端口监听进程')
    pid, result = None, set()
    for item in r.stdout.splitlines():
        if item.startswith('p'):
            pid = int(item[1:])
        elif item.startswith('n') and pid:
            result.add((pid, item[1:]))
    return result


def launch_flags(profile, port):
    return [CHROME, '--user-data-dir=' + str(profile),
            '--remote-debugging-address=127.0.0.1', '--remote-debugging-port=' + str(port),
            '--no-first-run', '--no-default-browser-check', 'about:blank']


def browser_identity(port):
    url = 'http://127.0.0.1:' + str(port)
    with NO_PROXY.open(url + '/json/version', timeout=2) as r:
        data = json.loads(r.read(65537))
    m = re.fullmatch(r'ws://127\.0\.0\.1:' + str(port) + r'/devtools/browser/([0-9a-f-]+)',
                     data.get('webSocketDebuggerUrl', ''))
    if not m or not data.get('Browser', '').startswith('Chrome/'):
        raise RuntimeError('CDP 未返回预期的本机 Chrome 标识')
    return data['Browser'], hashlib.sha256(m[1].encode()).hexdigest()


def process_start(pid):
    return subprocess.run(['/bin/ps', '-p', str(pid), '-o', 'lstart='],
                          text=True, capture_output=True, timeout=5).stdout.strip()


def ensure_chrome(directory, profile, port):
    path = directory / 'chrome.json'
    saved = read_state(path)
    bound = listeners(port)
    address = '127.0.0.1:' + str(port)
    if bound:
        if not saved or saved.get('port') != port or bound != {(saved['pid'], address)}:
            raise RuntimeError('端口被占用，或不是本工具登记的本机 Chrome；不会接管')
        if not saved['started'] or process_start(saved['pid']) != saved['started']:
            raise RuntimeError('监听进程与已登记的启动身份不符')
        version, fingerprint = browser_identity(port)
        if fingerprint != saved['fingerprint']:
            raise RuntimeError('调试会话标识已变；不会接管未知实例')
        return {**saved, 'version': version}
    if saved and saved.get('started') and process_start(saved['pid']) == saved['started']:
        raise RuntimeError('原专用 Chrome 仍运行但端口不可用；不再启动第二个实例')
    process = subprocess.Popen(launch_flags(profile, port), stdin=subprocess.DEVNULL,
                               stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                               start_new_session=True)
    try:
        for _ in range(60):
            if process.poll() is not None:
                raise RuntimeError('专用 Chrome 启动后退出；检查 Profile 是否已被占用')
            bound = listeners(port)
            if bound == {(process.pid, address)}:
                try:
                    version, fingerprint = browser_identity(port)
                except (ValueError, OSError):
                    time.sleep(.25)
                    continue
                started = process_start(process.pid)
                if not started:
                    raise RuntimeError('不能确认 Chrome 启动身份')
                state = {'pid': process.pid, 'port': port, 'started': started,
                         'version': version, 'fingerprint': fingerprint}
                write_state(path, state)
                return state
            if bound:
                raise RuntimeError('调试端口不只监听本机，或监听进程不符')
            time.sleep(.25)
        raise RuntimeError('在有效时间内未等到本机 Chrome CDP')
    except BaseException:
        if process.poll() is None:
            process.terminate()
        raise


class Mcp:
    def __init__(self, node, entry, port):
        env = {k: v for k, v in os.environ.items()
               if k.lower() not in ('http_proxy', 'https_proxy', 'all_proxy', 'no_proxy', 'node_options')}
        self.process = subprocess.Popen([node, str(entry), '--browserUrl',
                                         'http://127.0.0.1:' + str(port),
                                         '--no-usage-statistics', '--no-performance-crux'],
                                        stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                        stderr=subprocess.DEVNULL, bufsize=0, env=env)
        self.id = 0
        self.buffer = bytearray()
        try:
            self.rpc('initialize', {'protocolVersion': '2024-11-05', 'capabilities': {},
                                    'clientInfo': {'name': 'testops-local-browser', 'version': '0.1'}})
            send(self.process.stdin, {'jsonrpc': '2.0', 'method': 'notifications/initialized'})
        except BaseException:
            self.stop()
            raise

    def stop(self):
        if self.process.poll() is None:
            self.process.terminate()
            try:
                self.process.wait(timeout=3)
            except subprocess.TimeoutExpired:
                self.process.kill()
                self.process.wait()
        self.process.stdin.close()
        self.process.stdout.close()

    def rpc(self, method, params):
        self.id += 1
        send(self.process.stdin, {'jsonrpc': '2.0', 'id': self.id, 'method': method, 'params': params})
        deadline = time.monotonic() + TIMEOUT
        with selectors.DefaultSelector() as selector:
            selector.register(self.process.stdout, selectors.EVENT_READ)
            while time.monotonic() < deadline:
                while b'\n' in self.buffer:
                    raw, _, rest = self.buffer.partition(b'\n')
                    self.buffer[:] = rest
                    response = json.loads(raw)
                    if response.get('id') == self.id:
                        if 'error' in response:
                            raise RuntimeError('MCP 返回协议错误；不会自动重试')
                        return response['result']
                if not selector.select(max(0, deadline - time.monotonic())):
                    break
                data = os.read(self.process.stdout.fileno(), 65536)
                if not data or len(self.buffer) + len(data) > MAX:
                    break
                self.buffer.extend(data)
        raise RuntimeError('MCP 超时或断开；不重放；先核对原页面与业务流水')

    def tool(self, name, arguments=None):
        return self.rpc('tools/call', {'name': name, 'arguments': arguments or {}})


def verify_package(entry, node):
    entry = entry.resolve(strict=True)
    package = next((p / 'package.json' for p in entry.parents
                    if p.name == 'chrome-devtools-mcp' and (p / 'package.json').is_file()), None)
    if not package or json.loads(package.read_text()).get('name') != 'chrome-devtools-mcp':
        raise RuntimeError('请选择已核验来源的官方 chrome-devtools-mcp 入口')
    metadata = json.loads(package.read_text())
    version = metadata.get('version')
    executable = metadata.get('bin', {}).get('chrome-devtools-mcp', '')
    if not executable or entry != (package.parent / executable).resolve():
        raise RuntimeError('MCP 路径不是该包声明的官方入口')
    result = subprocess.run([node, str(entry), '--help'], text=True, capture_output=True, timeout=10)
    if result.returncode or '--browserUrl' not in result.stdout:
        raise RuntimeError('本地 MCP 未通过 --browserUrl 检查')
    return entry, version


def socket_path(directory):
    # macOS AF_UNIX 路径有长度限制。目录只允许当前用户访问。
    root = private_dir(Path('/tmp') / ('testops-cdp-' + str(os.getuid())))
    suffix = hashlib.sha256(os.fsencode(directory)).hexdigest()[:16]
    return root / (suffix + '.sock')


def serve(args, directory, endpoint):
    entry, version = verify_package(Path(args.mcp_entry), args.node)
    origins = set(args.allow_origin)
    for origin in origins:
        parsed = urlsplit(origin)
        if (parsed.scheme not in ('http', 'https') or not parsed.hostname
                or parsed.username or parsed.password or parsed.path or parsed.query or parsed.fragment):
            raise RuntimeError('允许来源只接受协议、主机与可选端口')
    lock = os.open(directory / 'session.lock', os.O_CREAT | os.O_RDWR | os.O_NOFOLLOW, 0o600)
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        raise RuntimeError('会话已经在运行；使用已有会话')
    signal.signal(signal.SIGTERM, lambda *_: (_ for _ in ()).throw(KeyboardInterrupt()))
    profile = private_dir(directory / 'ChromeProfile')
    chrome = ensure_chrome(directory, profile, args.port)
    broker = None
    pending_file = directory / 'operation.json'
    receipts = private_dir(directory / 'reconciled')
    def check_browser():
        if listeners(args.port) != {(chrome['pid'], '127.0.0.1:' + str(args.port))}:
            raise RuntimeError('原 Chrome 调试监听不再有效；停止当前批次')
        if browser_identity(args.port)[1] != chrome['fingerprint']:
            raise RuntimeError('Chrome 调试身份变化；停止当前批次')
    try:
        broker = Mcp(args.node, entry, args.port)
        if broker.tool('list_pages').get('isError'):
            raise RuntimeError('MCP 已握手，但无法读取专用 Chrome 页面')
        endpoint.unlink(missing_ok=True)
        with socket.socket(socket.AF_UNIX) as server:
            server.bind(str(endpoint))
            endpoint.chmod(0o600)
            server.listen(4)
            stop = False
            while not stop:
                conn, _ = server.accept()
                with conn, conn.makefile('rwb') as stream:
                    conn.settimeout(TIMEOUT + 5)
                    try:
                        req = line(stream)
                        key = req.get('cmd')
                        pending = read_state(pending_file)
                        if key == 'status':
                            result = {'brokerProtocol': BROKER_PROTOCOL, 'chromePid': chrome['pid'], 'chrome': chrome['version'],
                                      'mcpPid': broker.process.pid, 'mcpVersion': version,
                                      'address': '127.0.0.1', 'port': chrome['port'],
                                      'mcpAlive': broker.process.poll() is None,
                                      'allowedOrigins': sorted(origins), 'pendingOperation': pending}
                        elif key in ('stop', 'shutdown'):
                            if key == 'shutdown':
                                check_browser()
                                if process_start(chrome['pid']) != chrome['started']:
                                    raise RuntimeError('Chrome 进程身份改变，不关闭')
                                os.kill(chrome['pid'], signal.SIGTERM)
                            stop, result = True, {'stopped': 'mcp', 'chromeRemainsOpen': key == 'stop'}
                        elif key == 'resolve':
                            if not pending or pending['id'] != req.get('id'):
                                raise RuntimeError('没有匹配的待对账操作')
                            if req.get('outcome') not in ('confirmed', 'not_applied', 'cancelled'):
                                raise RuntimeError('必须先核实业务状态')
                            write_state(receipts / (pending['id'] + '.json'),
                                        {**pending, 'outcome': req['outcome']})
                            pending_file.unlink()
                            result = {'resolved': req['id']}
                        elif key in ('device-apply', 'device-observe', 'device-reset'):
                            import chrome_devices
                            check_browser()
                            result = chrome_devices.handle(req, broker, origins, args.port, pending)
                        elif key == 'tools':
                            result = broker.rpc('tools/list', {})
                        elif key == 'batch' and isinstance(req.get('calls'), dict):
                            check_browser()
                            result = run_observation_plan(req['calls'], origins, broker.tool, args.port)
                        elif key == 'batch':
                            calls = req.get('calls')
                            if not isinstance(calls, list) or not 1 <= len(calls) <= 24:
                                raise RuntimeError('批次必须包含 1 到 24 步')
                            for call in calls:
                                validate_call(call, origins, args.port)
                            actions = [call for call in calls if call['tool'] in SCOPED_ACTIONS]
                            if len(actions) > 1:
                                raise RuntimeError('每次最多一次可能产生副作用的操作；后续可带只读断言')
                            if actions and (pending or (receipts / (actions[0]['operationId'] + '.json')).exists()):
                                raise RuntimeError('有待对账或已使用的操作号；不重放')
                            check_browser()
                            result = []
                            for call in calls:
                                tool = call['tool']
                                if tool in SCOPED_ACTIONS:
                                    if pending:
                                        raise RuntimeError('有未对账交互；先核对，不重复执行')
                                    pending = {'id': call['operationId'], 'tool': tool,
                                               'effect': LEGACY_EFFECTS[tool]}
                                    write_state(pending_file, pending)
                                observed = broker.tool(tool, call.get('args'))
                                result.append(observed)
                                # 交互返回不等于业务成功。批内允许读回，再由调用方对账。
                                if observed.get('isError'):
                                    break
                        else:
                            raise RuntimeError('不支持的会话操作')
                        send(stream, {'ok': True, 'result': result})
                    except (OSError, ValueError, RuntimeError, TypeError, AttributeError) as exc:
                        try:
                            # 不回显可能包含地址或内容的底层错误。
                            message = str(exc) if type(exc) is RuntimeError else '会话请求失败；不自动重试'
                            send(stream, {'ok': False, 'error': message})
                        except OSError:
                            pass
    finally:
        endpoint.unlink(missing_ok=True)
        if broker:
            broker.stop()
        os.close(lock)


def request(endpoint, payload):
    with socket.socket(socket.AF_UNIX) as conn:
        conn.settimeout(TIMEOUT * 24 + 10)
        conn.connect(str(endpoint))
        with conn.makefile('rwb') as stream:
            send(stream, payload)
            response = line(stream)
    if not response.get('ok'):
        raise RuntimeError(response.get('error', '会话请求失败'))
    return response['result']


def discover_entry():
    # 只发现用户已安装的锁定版本，不联网安装、不用 latest。
    matches = sorted(Path.home().glob(
        '.npm/_npx/*/node_modules/chrome-devtools-mcp/package.json'))
    for package in matches:
        try:
            config = json.loads(package.read_text())
            if config['name'] == 'chrome-devtools-mcp' and config['version'] == '1.16.0':
                return package.parent / config['bin']['chrome-devtools-mcp']
        except (OSError, ValueError, KeyError, TypeError):
            continue
    raise RuntimeError('未找到已验证的 1.16.0；请安装批准版本或提供 --mcp-entry')


def start(args, directory, endpoint):
    try:
        data = request(endpoint, {'cmd': 'status'})
        if data.get('brokerProtocol') != BROKER_PROTOCOL:
            raise RuntimeError('会话版本不匹配；先核对待处理操作，再 stop / start，保留专用 Chrome')
        if (not data['mcpAlive'] or data['port'] != args.port
                or (args.allow_origin and set(args.allow_origin) != set(data.get('allowedOrigins', [])))):
            raise RuntimeError('现有会话不是预期状态，先检查 status；不创建第二个')
        return {**data, 'reused': True}
    except (FileNotFoundError, ConnectionRefusedError):
        pass
    entry = args.mcp_entry or discover_entry()
    argv = [sys.executable, '-B', str(Path(__file__).resolve()), '--state', str(directory),
            'serve', '--mcp-entry', str(entry), '--node', args.node, '--port', str(args.port)]
    for origin in args.allow_origin:
        argv.extend(['--allow-origin', origin])
    fd = os.open(directory / 'supervisor.log', os.O_CREAT | os.O_WRONLY | os.O_APPEND | os.O_NOFOLLOW, 0o600)
    try:
        process = subprocess.Popen(argv, stdin=subprocess.DEVNULL, stdout=fd, stderr=fd,
                                   start_new_session=True)
    finally:
        os.close(fd)
    for _ in range(120):
        try:
            data = request(endpoint, {'cmd': 'status'})
            if (data.get('brokerProtocol') == BROKER_PROTOCOL and data['mcpAlive'] and data['port'] == args.port
                    and set(args.allow_origin) == set(data.get('allowedOrigins', []))):
                return {**data, 'reused': False}
            raise RuntimeError('现有会话状态冲突')
        except (FileNotFoundError, ConnectionRefusedError):
            if process.poll() is not None:
                break
            time.sleep(.25)
    raise RuntimeError('会话未就绪；检查专用会话目录内的 supervisor.log，不回退到 autoConnect')


def main():
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--state', type=Path, default=Path.home() / '.testops-chrome-dev')
    sub = parser.add_subparsers(dest='command', required=True)
    for command in ('start', 'serve'):
        s = sub.add_parser(command)
        s.add_argument('--mcp-entry', required=command == 'serve')
        s.add_argument('--node', default='node')
        s.add_argument('--allow-origin', action='append', default=[])
        s.add_argument('--port', type=int, default=9222, choices=range(1024, 65536), metavar='PORT')
    for name in ('status', 'tools', 'stop', 'shutdown'):
        sub.add_parser(name)
    b = sub.add_parser('batch')
    b.add_argument('plan', type=Path)
    b.add_argument('--v2-only', action='store_true')
    a = sub.add_parser('resolve')
    a.add_argument('id')
    a.add_argument('outcome', choices=('confirmed', 'not_applied', 'cancelled'))
    import chrome_devices
    chrome_devices.options(sub)
    args = parser.parse_args()
    if args.command == 'devices':
        print(json.dumps({'devices': list(chrome_devices.catalog(args.custom).values()),
                          'defaults': chrome_devices.DEFAULTS}))
        return
    directory = private_dir(args.state.expanduser().absolute())
    endpoint = socket_path(directory)
    if args.command == 'serve':
        serve(args, directory, endpoint)
        return
    if args.command == 'start':
        print(json.dumps(start(args, directory, endpoint), ensure_ascii=False))
        return
    payload = {'cmd': args.command}
    if args.command.startswith('device-'):
        payload['pageId'] = args.page_id
        if args.command == 'device-apply':
            device = chrome_devices.catalog(args.custom).get(args.device_id)
            if not device:
                raise RuntimeError('未找到该设备')
            payload['device'] = device
    if args.command == 'batch':
        if args.plan.stat().st_size > MAX:
            raise RuntimeError('批次文件过大')
        payload['calls'] = json.loads(args.plan.read_text())
        if args.v2_only and not isinstance(payload['calls'], dict):
            raise RuntimeError('标准 CLI 只接受只读 V2 计划，不接入旧 MCP 工具数组')
    if args.command == 'resolve':
        payload.update(id=args.id, outcome=args.outcome)
    print(json.dumps(request(endpoint, payload), ensure_ascii=False))


if __name__ == '__main__':
    try:
        main()
    except KeyboardInterrupt:
        pass
    except (RuntimeError, OSError, ValueError) as error:
        sys.exit(str(error))
