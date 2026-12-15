"""本机测试浏览器的固定断言与来源策略，无需真实站点。"""
import copy
import json
import unittest

from chrome_devtools_batch import run_observation_plan, validate_observation_plan


def result(text):
    return {'content': [{'type': 'text', 'text': text}]}


class Observe(unittest.TestCase):
    def setUp(self):
        self.origin = 'http://127.0.0.1:8038'
        self.url = self.origin + '/fixture'
        self.plan = {'version': 2, 'page': {'id': 2, 'origin': self.origin, 'path': '/fixture'},
                     'steps': [
                         {'id': 'name', 'op': 'assert-accessible-name', 'selector': '#label', 'equals': 'Expected'},
                         {'id': 'width', 'op': 'assert-css-metric', 'selector': '#card',
                          'metric': 'width', 'equals': 120, 'tolerance': .5},
                     ]}
        self.unique = True
        self.name = 'Expected'
        self.selected_list = []
        self.calls = []

    def tool(self, tool, arguments):
        self.calls.append((tool, arguments))
        if tool == 'list_pages':
            url = self.selected_list.pop(0) if self.selected_list else self.url
            return result('## Pages\n1: about:blank\n2: ' + url + ' [selected]')
        if tool == 'take_snapshot':
            return result('## Latest page snapshot\nuid=2_1 heading ' + json.dumps(self.name) + ' level="1"')
        if tool == 'evaluate_script':
            if 'querySelectorAll' in arguments['function'] and 'getComputedStyle' not in arguments['function']:
                payload = {'unique': self.unique}
            else:
                payload = {'width': 120.25, 'height': 26, 'fontSize': 16, 'lineHeight': None}
            return result('## Script result\n' + chr(96)*3 + 'json\n' + json.dumps(payload) + '\n' + chr(96)*3)
        raise AssertionError('Unexpected tool: ' + tool)

    def test_pass_without_raw_values(self):
        output = run_observation_plan(self.plan, set(), self.tool, 9222)
        self.assertEqual(output['status'], 'passed')
        self.assertEqual(output['writesAttempted'], 0)
        self.assertNotIn('Expected', str(output))
        self.assertNotIn(self.url, str(output))
        self.assertEqual(len(output['planSha256']), 64)

    def test_mismatch_and_duplicate(self):
        self.name = 'Not expected'
        self.assertEqual(run_observation_plan(self.plan, set(), self.tool)['steps'][0]['status'], 'failed')
        self.unique = False
        self.calls.clear()
        self.assertEqual(run_observation_plan(self.plan, set(), self.tool)['steps'][0]['status'], 'blocked')
        self.assertNotIn('take_snapshot', [x[0] for x in self.calls])

    def test_navigation_change_blocks(self):
        self.selected_list = [self.url, self.origin + '/other']
        self.assertEqual(run_observation_plan(self.plan, set(), self.tool)['steps'][0]['status'], 'blocked')

    def test_sensitive_url_or_arbitrary_code_rejected(self):
        for value in ('https://example.invalid', 'http://127.0.0.1:9222'):
            unsafe = copy.deepcopy(self.plan)
            unsafe['page']['origin'] = value
            with self.assertRaises(RuntimeError):
                validate_observation_plan(unsafe, set(), 9222)
        unsafe = copy.deepcopy(self.plan)
        unsafe['steps'][0]['function'] = 'bad'
        with self.assertRaises(RuntimeError):
            validate_observation_plan(unsafe, set())
        self.url += '?token=not-returned'
        result = run_observation_plan(self.plan, set(), self.tool)
        self.assertEqual(result['status'], 'blocked')
        self.assertNotIn('not-returned', str(result))


if __name__ == '__main__':
    unittest.main()
