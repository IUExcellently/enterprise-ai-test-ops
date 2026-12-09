// @ts-check
// 每个用例在临时目录中搭建一个最小的"合格仓库"，再按场景破坏其中一处，验证检查结果。
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  checkAdrs,
  checkAgentsEntry,
  checkOpenspecConfig,
  checkRoadmap,
  checkTopics,
  MAX_CONTEXT_BYTES,
  REQUIRED_TOPICS,
  runGovernanceChecks,
} from './governance.mjs';

/** @type {string} */
let root;

/**
 * @param {string} rel
 * @param {string} content
 */
function write(rel, content) {
  const p = join(root, rel);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, content, 'utf8');
}

/**
 * @param {string} id
 * @param {{ status?: string, successor?: string, omit?: string }} [opts]
 */
function adr(id, opts = {}) {
  const sections = ['背景', '决策', '备选方案', '取舍与后果']
    .filter((s) => s !== opts.omit)
    .map((s) => `## ${s}\n\n${s}内容。\n`)
    .join('\n');
  const successor = opts.successor ? `- 替代者：${opts.successor}\n` : '';
  return `# ${id}: 示例决策\n\n- 状态：${opts.status ?? 'Accepted'}\n- 日期：2026-12-08\n${successor}\n${sections}`;
}

const VALID_CONFIG = `schema: spec-driven
context: |
  规范文档：docs/standards/00-vision-and-scope.md
  路线图：docs/roadmap.md
rules:
  proposal: [a]
  specs: [a]
  design: [a]
  tasks: [a]
`;

const VALID_AGENTS = `# AGENTS.md

## 语言约定

中文。

## 统一验证

运行 \`npm run verify\`，OpenSpec 变更在 \`openspec/changes/\`。

## 禁止事项摘要

见 \`docs/standards/12-forbidden.md\`，规范目录 \`docs/standards/\`。
`;

/** 搭建一个所有检查都应通过的最小仓库。 */
function scaffoldValidRepo() {
  /** @type {Map<string, string[]>} */
  const byFile = new Map();
  for (const t of REQUIRED_TOPICS) byFile.set(t.file, [...(byFile.get(t.file) ?? []), t.heading]);
  for (const [file, headings] of byFile) {
    write(file, `# 标题\n\n${headings.map((h) => `## ${h}\n\n${h}的内容。\n`).join('\n')}`);
  }
  write('docs/adr/template.md', '# ADR-NNNN: 模板\n');
  write('docs/adr/0001-a.md', adr('ADR-0001'));
  write('docs/roadmap.md', '# 路线图\n\n| Change | 状态 | 依赖 |\n|---|---|---|\n| first-change | in-progress | - |\n| later-change | planned | first-change |\n');
  mkdirSync(join(root, 'openspec/changes/first-change'), { recursive: true });
  mkdirSync(join(root, 'openspec/changes/archive'), { recursive: true });
  write('openspec/config.yaml', VALID_CONFIG);
  write('AGENTS.md', VALID_AGENTS);
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'aitestops-gov-'));
  scaffoldValidRepo();
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('规范完整性检查：基线', () => {
  it('最小合格仓库没有任何问题', () => {
    const r = runGovernanceChecks(root);
    expect(r.issues).toEqual([]);
    expect(r.ok).toBe(true);
    expect(r.topicCount).toBe(17);
  });
});

describe('需求：项目级规范覆盖必需主题', () => {
  it('场景：全部主题齐备', () => {
    expect(checkTopics(root)).toEqual([]);
  });

  it('场景：缺少某个主题 —— 指明主题标识和预期文件', () => {
    write('docs/standards/05-evidence-and-data.md', '# 证据与数据\n\n## 证据规范\n\n\n## 数据规范\n\n数据内容。\n');
    const issues = checkTopics(root);
    expect(issues).toHaveLength(1);
    expect(issues[0]?.message).toContain('evidence');
    expect(issues[0]?.message).toContain('docs/standards/05-evidence-and-data.md');
  });

  it('主题所在文件不存在时同样报告', () => {
    rmSync(join(root, 'docs/standards/12-forbidden.md'));
    expect(checkTopics(root).map((i) => i.message).join('\n')).toContain('forbidden');
  });
});

describe('需求：架构决策记录格式统一', () => {
  it('场景：ADR 字段完整', () => {
    expect(checkAdrs(root)).toEqual([]);
  });

  it('缺少章节或状态非法时报告', () => {
    write('docs/adr/0002-b.md', adr('ADR-0002', { status: 'Done', omit: '备选方案' }));
    const text = checkAdrs(root).map((i) => i.message).join('\n');
    expect(text).toContain('ADR-0002');
    expect(text).toContain('Done');
    expect(text).toContain('备选方案');
  });

  it('场景：被替代的 ADR 缺少后继', () => {
    write('docs/adr/0002-b.md', adr('ADR-0002', { status: 'Superseded' }));
    write('docs/adr/0003-c.md', adr('ADR-0003', { status: 'Superseded', successor: 'ADR-0099' }));
    const text = checkAdrs(root).map((i) => i.message).join('\n');
    expect(text).toContain('ADR-0002');
    expect(text).toContain('未用');
    expect(text).toContain('ADR-0099 不存在');
  });

  it('被替代的 ADR 指向存在的后继时通过', () => {
    write('docs/adr/0002-b.md', adr('ADR-0002', { status: 'Superseded', successor: 'ADR-0001' }));
    expect(checkAdrs(root)).toEqual([]);
  });

  it('场景：ADR 编号重复 —— 列出冲突文件', () => {
    write('docs/adr/0001-dup.md', adr('ADR-0001'));
    const issues = checkAdrs(root);
    expect(issues).toHaveLength(1);
    expect(issues[0]?.message).toContain('docs/adr/0001-a.md');
    expect(issues[0]?.message).toContain('docs/adr/0001-dup.md');
  });
});

describe('需求：产品路线图与 OpenSpec 状态一致', () => {
  it('场景：路线图状态与实际一致', () => {
    expect(checkRoadmap(root)).toEqual([]);
  });

  it('场景：路线图声称已归档但实际未归档', () => {
    write('docs/roadmap.md', '| Change | 状态 |\n|---|---|\n| first-change | in-progress |\n| ghost-change | archived |\n');
    const issues = checkRoadmap(root);
    expect(issues).toHaveLength(1);
    expect(issues[0]?.message).toContain('ghost-change');
    expect(issues[0]?.message).toContain('实际：planned');
  });

  it('带日期前缀的归档目录被识别为 archived', () => {
    mkdirSync(join(root, 'openspec/changes/archive/2026-12-08-old-change'), { recursive: true });
    write('docs/roadmap.md', '| Change | 状态 |\n|---|---|\n| first-change | in-progress |\n| old-change | archived |\n');
    expect(checkRoadmap(root)).toEqual([]);
  });

  it('标为 in-progress 但活动变更不存在时报告', () => {
    rmSync(join(root, 'openspec/changes/first-change'), { recursive: true });
    expect(checkRoadmap(root)[0]?.message).toContain('first-change');
  });

  it('非法状态值被报告', () => {
    write('docs/roadmap.md', '| Change | 状态 |\n|---|---|\n| first-change | done |\n');
    expect(checkRoadmap(root)[0]?.message).toContain('"done" 不合法');
  });
});

describe('需求：OpenSpec 项目上下文指向项目规范', () => {
  it('合格配置通过', () => {
    expect(checkOpenspecConfig(root)).toEqual([]);
  });

  it('场景：上下文长度超限 —— 输出实际字节数和上限', () => {
    const big = '中'.repeat(Math.ceil(MAX_CONTEXT_BYTES / 3) + 10);
    write('openspec/config.yaml', VALID_CONFIG.replace('  路线图：docs/roadmap.md', `  路线图：docs/roadmap.md\n  ${big}`));
    const msg = checkOpenspecConfig(root).map((i) => i.message).join('\n');
    expect(msg).toMatch(/context 字段为 \d+ 字节/);
    expect(msg).toContain(String(MAX_CONTEXT_BYTES));
  });

  it('场景：上下文引用的规范文件不存在 —— 列出失效路径', () => {
    write('openspec/config.yaml', VALID_CONFIG.replace('docs/roadmap.md', 'docs/missing-roadmap.md'));
    expect(checkOpenspecConfig(root)[0]?.message).toContain('docs/missing-roadmap.md');
  });

  it('缺少某个产出物规则时报告', () => {
    write('openspec/config.yaml', VALID_CONFIG.replace('  design: [a]\n', ''));
    expect(checkOpenspecConfig(root)[0]?.message).toContain('rules.design');
  });
});

describe('需求：面向 AI 开发工具的统一入口', () => {
  it('场景：AI 工具获取约束 —— 引用路径全部存在', () => {
    expect(checkAgentsEntry(root)).toEqual([]);
  });

  it('引用不存在的路径时报告', () => {
    write('AGENTS.md', `${VALID_AGENTS}\n另见 \`docs/standards/99-nope.md\`。\n`);
    expect(checkAgentsEntry(root)[0]?.message).toContain('docs/standards/99-nope.md');
  });

  it('缺少统一验证命令时报告', () => {
    write('AGENTS.md', VALID_AGENTS.replace('npm run verify', 'npm test'));
    expect(checkAgentsEntry(root)[0]?.message).toContain('npm run verify');
  });
});

describe('需求：规范完整性检查可独立运行', () => {
  it('场景：多处问题一次报告', () => {
    rmSync(join(root, 'docs/standards/04-security.md'));
    write('docs/adr/0002-b.md', adr('ADR-0002', { status: 'Unknown' }));
    const r = runGovernanceChecks(root);
    expect(r.ok).toBe(false);
    const checks = r.issues.map((i) => i.check);
    expect(checks).toContain('topics');
    expect(checks).toContain('adr');
  });

  it('CRLF 换行的文件同样能被解析', () => {
    write('docs/adr/0002-b.md', adr('ADR-0002').replace(/\n/g, '\r\n'));
    expect(checkAdrs(root)).toEqual([]);
  });
});
