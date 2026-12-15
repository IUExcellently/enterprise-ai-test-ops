"""设备库负向约束与合成输入测试。"""
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

import chrome_devices as devices


class DeviceTests(unittest.TestCase):
    def test_schema(self):
        base = devices.BUILTINS[0]
        for patch in ({'dpr': False}, {'width': 0}, {'height': 8192}, {'userAgent': 'Mozilla/5.0 x\ny'},
                      {'id': '../../project'}, {'orientation': 'landscape'}, {'function': 'noop'},
                      {'dpr': float('nan')}, {'touch': 'true'}):
            with self.subTest(patch=patch), self.assertRaises(RuntimeError):
                devices.validate({**base, **patch})

    def test_no_overrides(self):
        with TemporaryDirectory() as folder:
            path = Path(folder) / 'devices.json'
            path.write_text(json.dumps(devices.BUILTINS))
            with self.assertRaises(RuntimeError):
                devices.catalog(path)

    def test_no_untrusted_script(self):
        with self.assertRaises(RuntimeError):
            devices.handle({'cmd': 'device-observe', 'pageId': 2, 'function': 'noop'}, None, set(), 9222, None)

    def test_pending_blocks_device_change(self):
        with self.assertRaises(RuntimeError):
            devices.handle({'cmd': 'device-reset', 'pageId': 2}, None, set(), 9222, {'id': 'pending'})

    def test_page_scope(self):
        class Fake:
            def tool(self, name):
                self.last = name
                return {'content': [{'type':'text', 'text': '## Pages\n1: http://127.0.0.1:9222/json\n2: https://example.test/'}]}
        for page in (1, 2, 3):
            with self.assertRaises(RuntimeError):
                devices.page_allowed(Fake(), page, set(), 9222)

    def test_dont_emit_unexpected_fields(self):
        with self.assertRaises(RuntimeError):
            devices.checked_metrics({'unexpected': 'discard'})


if __name__ == '__main__':
    unittest.main()
