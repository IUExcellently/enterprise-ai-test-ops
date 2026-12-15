"""仅供专用开发测试会话使用。所有设备均为 Chrome 程序化模拟，不是真机。"""
import json
import math
import os
import re
import stat
from urllib.parse import urlsplit

from chrome_devtools_batch import resolve_page_url, safe_origin

IOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
ANDROID = 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36'
PC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36'
DEFAULTS = ['iphone-6s', 'iphone-6-plus']


def preset(name, width, height, dpr, ua=IOS, mobile=True):
    return dict(id=name, width=width, height=height, dpr=dpr, mobile=mobile,
                touch=mobile, userAgent=ua, orientation='landscape' if width > height else 'portrait')


BUILTINS = [
    preset('iphone-se', 375, 667, 2), preset('iphone-6s', 375, 667, 2),
    preset('iphone-6-plus', 414, 736, 3), preset('iphone-15', 393, 852, 3),
    preset('pixel-7', 412, 915, 2.625, ANDROID),
    preset('ipad', 768, 1024, 2, IOS.replace('iPhone; CPU iPhone', 'iPad; CPU')),
    preset('desktop', 1440, 900, 1, PC, False)
]


def valid_ua(value):
    return isinstance(value, str) and bool(re.fullmatch(r'Mozilla/5\.0 [ -~]{1,300}', value))


def validate(device):
    if (not isinstance(device, dict) or device.keys() != BUILTINS[0].keys()
            or not isinstance(device['id'], str)
            or not re.fullmatch('[a-z][a-z0-9-]{0,47}', device['id'])
            or not all(type(device[k]) is int and 240 <= device[k] <= 4096 for k in ('width', 'height'))
            or type(device['dpr']) not in (int, float) or not 0.5 <= device['dpr'] <= 4
            or device['width'] * device['height'] * device['dpr'] ** 2 > 32_000_000
            or not all(type(device[k]) is bool for k in ('mobile', 'touch'))
            or not valid_ua(device['userAgent'])
            or device['orientation'] != ('landscape' if device['width'] > device['height'] else 'portrait')):
        raise RuntimeError('设备定义无效：检查设备 ID、尺寸、方向、DPR、触控与 UA')
    return device


def catalog(path=None):
    result = {d['id']: d for d in BUILTINS}
    if path is not None:
        fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
        with os.fdopen(fd, 'rb') as f:
            if not stat.S_ISREG(os.fstat(fd).st_mode):
                raise RuntimeError('自定义设备库必须是普通 JSON 文件')
            data = f.read(65537)
        if len(data) > 65536:
            raise RuntimeError('自定义设备库超过 64 KiB')
        rows = json.loads(data)
        if not isinstance(rows, list) or not 1 <= len(rows) <= 64:
            raise RuntimeError('设备库必须是 1 至 64 项 JSON 数组')
        for row in rows:
            name = validate(row)['id']
            if name in result:
                raise RuntimeError('不可覆盖内置设备或重复设备 ID')
            result[name] = row
    return result


def options(parser):
    for name in ('devices', 'device-apply', 'device-reset', 'device-observe'):
        p = parser.add_parser(name)
        if name != 'devices':
            p.add_argument('page_id', type=int)
        if name == 'device-apply':
            p.add_argument('device_id')
        if name in ('devices', 'device-apply'):
            p.add_argument('--custom')


def arguments(device, page):
    view = '{width}x{height}x{dpr}'.format(**device)
    for tag in ('mobile', 'touch', 'landscape'):
        if device['orientation'] == tag or device.get(tag) is True:
            view += ',' + tag
    return dict(pageId=page, viewport=view, userAgent=device['userAgent'])


# 固定函数不接收外部脚本、DOM 内容、URL、凭据或存储值。
METRICS = """() => ({
 width:window.innerWidth,height:window.innerHeight,dpr:window.devicePixelRatio,
 userAgent:navigator.userAgent,touch:navigator.maxTouchPoints>0,
 touchPoints:navigator.maxTouchPoints,visualWidth:visualViewport?.width??null,
 visualHeight:visualViewport?.height??null,visualScale:visualViewport?.scale??null,
 portrait:matchMedia('(orientation: portrait)').matches,
 coarse:matchMedia('(pointer: coarse)').matches,hover:matchMedia('(hover: hover)').matches,
 narrow:matchMedia('(max-width: 480px)').matches,
 screenOrientation:screen.orientation?.type??null
})"""


def checked_metrics(data):
    nums = {'width', 'height', 'dpr', 'touchPoints', 'visualWidth', 'visualHeight', 'visualScale'}
    flags = {'touch', 'portrait', 'coarse', 'hover', 'narrow'}
    if (not isinstance(data, dict) or data.keys() != nums | flags | {'userAgent', 'screenOrientation'}
            or not valid_ua(data['userAgent'])
            or not all(type(data[k]) is bool for k in flags)
            or not all(type(data[k]) in (float, int) and 0 <= data[k] <= 100000 for k in nums)
            or data['screenOrientation'] not in ('portrait-primary', 'portrait-secondary',
                                                  'landscape-primary', 'landscape-secondary', None)):
        raise RuntimeError('设备页面指标不完整或类型不符，不能判定')
    return data


def readback(broker, page):
    reply = broker.tool('evaluate_script', {'pageId': page, 'function': METRICS})
    for block in reply.get('content', []):
        match = re.search(r'```json\s*(\{[^\n]+\})\s*```', block.get('text', ''))
        if match and not reply.get('isError'):
            return checked_metrics(json.loads(match[1]))
    raise RuntimeError('无法读取 Chrome 页面环境，不作通过结论')


def page_allowed(broker, page, origins, port):
    url = resolve_page_url(broker.tool('list_pages'), page)
    if url == 'about:blank':
        return url
    origin = safe_origin(url)
    target = urlsplit(origin)
    if target.hostname == '127.0.0.1' and target.port == port:
        raise RuntimeError('调试端口不能作为目标页面')
    if origin in {safe_origin(item) for item in origins} or (target.hostname == '127.0.0.1' and target.port):
        return url
    raise RuntimeError('未找到获准的目标页面，不能设置或读取设备')


def handle(req, broker, origins, port, pending):
    page = req.get('pageId')
    key = req['cmd']
    expected_keys = {'cmd', 'pageId', 'device'} if key == 'device-apply' else {'cmd', 'pageId'}
    if set(req) != expected_keys:
        raise RuntimeError('设备测量不接受额外参数')
    if type(page) is not int or page < 1 or (pending and key != 'device-observe'):
        raise RuntimeError('页面 ID 无效或有操作待对账')
    current = page_allowed(broker, page, origins, port)
    device = validate(req.get('device')) if key == 'device-apply' else None
    if key != 'device-observe':
        params = arguments(device, page) if device else {'pageId': page}
        if broker.tool('emulate', params).get('isError'):
            raise RuntimeError('设备设置未确认，检查目标页后再处理')
    observed = readback(broker, page)
    if page_allowed(broker, page, origins, port) != current:
        raise RuntimeError('测量期间页面已变化，结果不可判定')
    result = dict(pageId=page, mode='programmatic', observed=observed)
    if device:
        mismatches = [k for k in ('width', 'height', 'userAgent', 'touch') if observed[k] != device[k]]
        if not math.isclose(observed['dpr'], device['dpr'], abs_tol=.001):
            mismatches.append('dpr')
        if (observed['portrait'] != (device['orientation'] == 'portrait')
                or not (observed['screenOrientation'] or '').startswith(device['orientation'] + '-')):
            mismatches.append('orientation')
        if (observed['touchPoints'] > 0) != device['touch']:
            mismatches.append('touchPoints')
        if (not math.isclose(observed['visualWidth'], device['width'], abs_tol=1)
                or not math.isclose(observed['visualHeight'], device['height'], abs_tol=1)
                or not math.isclose(observed['visualScale'], 1, abs_tol=.001)):
            mismatches.append('visualViewport')
        if observed['narrow'] != (device['width'] <= 480):
            mismatches.append('mediaWidth')
        result.update(deviceId=device['id'], matches=not mismatches, mismatches=mismatches)
    return result
