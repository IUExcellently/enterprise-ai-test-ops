"""本机人工授权工程会话中的确定性页面观察；不产生业务写入或正式证据。"""
from hashlib import sha256
import json
import re
from urllib.parse import urlsplit

SELECTOR = re.compile(r'(?:#[A-Za-z_][\w-]{0,79}|\[data-testid="[A-Za-z0-9_.:-]{1,80}"\])', re.ASCII)
PATH = re.compile(r'/[A-Za-z0-9._~/-]{0,255}')
PAGE_LINE = re.compile(r'^(\d+): ([^\s]+)(?: \[selected\])?$', re.MULTILINE)
ACCESSIBLE_NAME = re.compile(r'^\s*(?:uid=[0-9_]+\s+)?[A-Za-z][A-Za-z0-9_-]*\s+("(?:[^"\\]|\\.)*")(?:\s|$)')
MAX_STEPS = 20
MAX_SNAPSHOT = 64_000

GEOMETRY_METRICS = {'width', 'height', 'fontSize', 'lineHeight'}
METRICS_FUNCTION = """() => {
  const nodes = document.querySelectorAll(%s);
  if (nodes.length !== 1) return null;
  const el = nodes[0], box = el.getBoundingClientRect(), style = getComputedStyle(el);
  if (style.display === 'none' || style.visibility !== 'visible' || !box.width || !box.height)
    return null;
  const px = value => /^\d+(?:\.\d+)?px$/.test(value) ? Number.parseFloat(value) : null;
  return {width:box.width,height:box.height,fontSize:px(style.fontSize),lineHeight:px(style.lineHeight)};
}"""


def script_result(result):
    text = content_text(result)
    match = re.search(r"\x60\x60\x60json\s*(\{[^\n]+\})\s*\x60\x60\x60", text)
    if not match:
        raise RuntimeError('未取得受控页面标量')
    return json.loads(match[1])


def ensure_unique(tool, page, selector):
    literal = json.dumps(selector, ensure_ascii=True)
    result = tool('evaluate_script', {'pageId': page['id'],
                                      'function': '() => ({unique:document.querySelectorAll('
                                                  + literal + ').length === 1})'})
    if script_result(result) != {'unique': True}:
        raise RuntimeError('目标根节点不唯一或不可确定')


def read_metric(tool, page, step):
    # 唯一可变化部分是验证后序列化的单元素选择器；不接受函数、HTML、属性采集或 DOM 原文。
    selector_literal = json.dumps(step['selector'], ensure_ascii=True)
    result = tool('evaluate_script', {'pageId': page['id'],
                                     'function': METRICS_FUNCTION % selector_literal})
    metrics = script_result(result)
    if type(metrics) is not dict or set(metrics) != GEOMETRY_METRICS:
        raise RuntimeError('几何指标结构不匹配')
    actual = metrics[step['metric']]
    if type(actual) not in (int, float) or not 0 < actual <= 10000:
        raise RuntimeError('目标指标未确定')
    return abs(actual - step['equals']) <= step['tolerance']


# 已知配置变化也可能触发业务页面事件，不能借此当作无副作用操作。
LEGACY_EFFECTS = {
    'list_pages': 'read', 'take_snapshot': 'read',
    'select_page': 'session-control',
    'emulate': 'environment-change', 'resize_page': 'environment-change',
    'new_page': 'navigation', 'navigate_page': 'navigation', 'close_page': 'session-mutation',
    'hover': 'unknown', 'press_key': 'unknown',
    'fill': 'potential-write', 'fill_form': 'potential-write', 'click': 'potential-write',
}


def content_text(result):
    blocks = result.get('content')
    if (result.get('isError') or not isinstance(blocks, list) or len(blocks) != 1
            or not isinstance(blocks[0], dict) or blocks[0].get('type') != 'text'
            or not isinstance(blocks[0].get('text'), str)
            or len(blocks[0]['text']) > MAX_SNAPSHOT):
        raise RuntimeError('未取得受控页面观察结果')
    return blocks[0]['text']


def resolve_page_url(result, page_id):
    pages = [(int(match[1]), match[2]) for match in PAGE_LINE.finditer(content_text(result))]
    matches = [url for ident, url in pages if ident == page_id]
    if len(matches) != 1:
        raise RuntimeError('页面编号不存在或有歧义')
    return matches[0]


def safe_origin(url):
    split = urlsplit(url)
    if split.scheme not in ('http', 'https') or not split.hostname or split.username or split.password:
        raise RuntimeError('页面不属于可核验的 HTTP 来源')
    port = split.port
    if (split.scheme, port) in (('http', 80), ('https', 443)):
        port = None
    host = split.hostname if ':' not in split.hostname else '[' + split.hostname + ']'
    return f'{split.scheme}://{host}' + (f':{port}' if port is not None else '')


def validate_observation_plan(plan, origins, debug_port=None):
    if (type(plan) is not dict or set(plan) != {'version', 'page', 'steps'}
            or type(plan['version']) is not int or plan['version'] != 2):
        raise RuntimeError('无效的 V2 页面观察计划')
    page, steps = plan['page'], plan['steps']
    if (type(page) is not dict or set(page) != {'id', 'origin', 'path'}
            or type(page['id']) is not int or not 1 <= page['id'] <= 10**8
            or type(page['origin']) is not str or type(page['path']) is not str
            or not PATH.fullmatch(page['path'])
            or any(part in ('.', '..') for part in page['path'].split('/'))
            or '//' in page['path']):
        raise RuntimeError('必须明确绑定顶层页面编号、来源和路径')
    try:
        origin = safe_origin(page['origin'])
        approval = {safe_origin(item) for item in origins}
    except (ValueError, RuntimeError):
        raise RuntimeError('无效的观察来源') from None
    parsed = urlsplit(origin)
    loopback = parsed.hostname == '127.0.0.1' and parsed.port is not None
    if (origin != page['origin'] or not (loopback or origin in approval)
            or (debug_port is not None and parsed.port == debug_port and parsed.hostname in ('127.0.0.1', 'localhost', '::1'))):
        raise RuntimeError('观察来源未进入本机会话范围')
    if type(steps) is not list or not 1 <= len(steps) <= MAX_STEPS:
        raise RuntimeError('每份观察计划必须包含 1 到 20 条断言')
    for item in steps:
        if (type(item) is not dict or not {'id', 'op', 'selector', 'equals'} <= item.keys()
                or type(item['id']) is not str or not re.fullmatch(r'[A-Za-z0-9_.:-]{1,64}', item['id'])
                or type(item['selector']) is not str or not SELECTOR.fullmatch(item['selector'])):
            raise RuntimeError('观察断言需要唯一编号和受限选择器')
        if item['op'] == 'assert-accessible-name':
            if (set(item) != {'id', 'op', 'selector', 'equals'} or type(item['equals']) is not str
                    or not 1 <= len(item['equals']) <= 160
                    or any(ord(character) < 32 for character in item['equals'])):
                raise RuntimeError('无效的可访问性名称断言')
        elif item['op'] == 'assert-css-metric':
            if (set(item) != {'id', 'op', 'selector', 'metric', 'equals', 'tolerance'}
                    or type(item['metric']) is not str or item['metric'] not in GEOMETRY_METRICS
                    or type(item['equals']) not in (int, float) or not 0 < item['equals'] <= 10000
                    or type(item['tolerance']) not in (int, float) or not 0 <= item['tolerance'] <= 2):
                raise RuntimeError('只接受固定几何/字体标量及最多 2 CSS 像素容差')
        else:
            raise RuntimeError('只接受固定只读断言，不接受写入或脚本')
    if len({item['id'] for item in steps}) != len(steps):
        raise RuntimeError('断言编号不能重复')
    return page, steps


def assert_bound(tool, page):
    actual = resolve_page_url(tool('list_pages', {}), page['id'])
    parsed = urlsplit(actual)
    if (safe_origin(actual) != page['origin'] or (parsed.path or '/') != page['path']
            or parsed.query or parsed.fragment):
        raise RuntimeError('页面来源或路径已变化，或含查询参数/片段')


def observed_names(result):
    text = content_text(result)
    names = []
    for line in text.splitlines():
        m = ACCESSIBLE_NAME.match(line)
        if not m:
            if re.match(r'^\s*uid=[0-9_]+\s+', line) and not names:
                raise RuntimeError('目标根节点缺少可访问性名称')
            continue
        try:
            name = json.loads(m[1])
        except ValueError:
            raise RuntimeError('无法解码可访问性名称') from None
        names.append(name)
    if not names:
        raise RuntimeError('目标不可见、无名称或无法定位')
    return names


def run_observation_plan(plan, origins, tool, debug_port=None):
    page, steps = validate_observation_plan(plan, origins, debug_port)
    rows = []
    for step in steps:
        try:
            assert_bound(tool, page)
            if step['op'] == 'assert-css-metric':
                matches = read_metric(tool, page, step)
                mismatch = 'css-metric-mismatch'
            else:
                ensure_unique(tool, page, step['selector'])
                value = tool('take_snapshot', {'pageId': page['id'], 'selector': step['selector']})
                # 首个可访问节点是 scoped snapshot 的根，不拿后代文案充当其名称。
                matches = observed_names(value)[0] == step['equals']
                mismatch = 'accessible-name-mismatch'
            assert_bound(tool, page)
            rows.append({'id': step['id'], 'status': 'passed' if matches else 'failed',
                         'reason': None if matches else mismatch})
        except (ValueError, RuntimeError, OSError):
            rows.append({'id': step['id'], 'status': 'blocked', 'reason': 'target-or-observation-unavailable'})
    disposition = ('blocked' if any(x['status'] == 'blocked' for x in rows)
                   else 'failed' if any(x['status'] == 'failed' for x in rows) else 'passed')
    digest = sha256(json.dumps(plan, sort_keys=True, ensure_ascii=False,
                               separators=(',', ':')).encode()).hexdigest()
    return {'version': 2, 'mode': 'local-engineering-observation', 'planSha256': digest,
            'status': disposition, 'steps': rows, 'writesAttempted': 0}
