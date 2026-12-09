// @ts-check
// 规范完整性检查的纯逻辑部分：只读取传入根目录下的文件，不访问网络，便于用临时目录夹具测试。
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { parse as parseYaml } from 'yaml';

/**
 * @typedef {object} Issue
 * @property {string} check  检查项名称，例如 topics、adr、roadmap
 * @property {string} message
 */

/** OpenSpec 对 config.yaml 中 context 字段的上限（UTF-8 字节）。 */
export const MAX_CONTEXT_BYTES = 51_200;

/**
 * 必需主题清单：主题标识 -> 所在文件与二级标题文本。
 * 新增或移动规范章节时必须同步修改这里。
 */
export const REQUIRED_TOPICS = [
  { id: 'vision', name: '项目愿景', file: 'docs/standards/00-vision-and-scope.md', heading: '项目愿景' },
  { id: 'scope', name: '产品范围', file: 'docs/standards/00-vision-and-scope.md', heading: '产品范围' },
  { id: 'architecture', name: '架构原则', file: 'docs/standards/01-architecture-principles.md', heading: '架构原则' },
  { id: 'development', name: '开发规范', file: 'docs/standards/02-development.md', heading: '开发规范' },
  { id: 'testing', name: '测试规范', file: 'docs/standards/03-testing.md', heading: '测试规范' },
  { id: 'security', name: '安全规范', file: 'docs/standards/04-security.md', heading: '安全规范' },
  { id: 'evidence', name: '证据规范', file: 'docs/standards/05-evidence-and-data.md', heading: '证据规范' },
  { id: 'data', name: '数据规范', file: 'docs/standards/05-evidence-and-data.md', heading: '数据规范' },
  { id: 'api', name: 'API 规范', file: 'docs/standards/06-api-and-cli.md', heading: 'API 规范' },
  { id: 'skill', name: 'Skill 开发规范', file: 'docs/standards/07-skills-and-agents.md', heading: 'Skill 开发规范' },
  { id: 'agent', name: 'Agent 协作规范', file: 'docs/standards/07-skills-and-agents.md', heading: 'Agent 协作规范' },
  { id: 'install', name: '安装与分发规范', file: 'docs/standards/08-install-and-distribution.md', heading: '安装与分发规范' },
  { id: 'versioning', name: '版本管理规范', file: 'docs/standards/09-versioning-and-extension.md', heading: '版本管理规范' },
  { id: 'extension', name: '扩展开发规范', file: 'docs/standards/09-versioning-and-extension.md', heading: '扩展开发规范' },
  { id: 'documentation', name: '文档规范', file: 'docs/standards/10-documentation.md', heading: '文档规范' },
  { id: 'quality-gates', name: '质量门禁', file: 'docs/standards/11-quality-gates.md', heading: '质量门禁' },
  { id: 'forbidden', name: '禁止事项', file: 'docs/standards/12-forbidden.md', heading: '禁止事项' },
];

const ADR_STATUSES = ['Proposed', 'Accepted', 'Superseded', 'Deprecated'];
const ADR_SECTIONS = ['背景', '决策', '备选方案', '取舍与后果'];
const ROADMAP_STATUSES = ['planned', 'in-progress', 'archived'];
const ARTIFACT_RULES = ['proposal', 'specs', 'design', 'tasks'];

/**
 * 读取文本文件并统一换行符，避免 Windows 检出时 CRLF 影响解析。
 * @param {string} path
 */
function readText(path) {
  return readFileSync(path, 'utf8').replace(/\r\n/g, '\n');
}

/**
 * 提取某个二级标题下的正文（到下一个二级标题为止），标题不存在时返回 undefined。
 * @param {string} markdown
 * @param {string} heading
 */
export function sectionBody(markdown, heading) {
  const lines = markdown.split('\n');
  const start = lines.findIndex((l) => l.trim() === `## ${heading}`);
  if (start === -1) return undefined;
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((l) => /^##\s/.test(l));
  return (end === -1 ? rest : rest.slice(0, end)).join('\n').trim();
}

/**
 * @param {string} root
 * @returns {Issue[]}
 */
export function checkTopics(root) {
  /** @type {Issue[]} */
  const issues = [];
  for (const t of REQUIRED_TOPICS) {
    const path = join(root, t.file);
    const body = existsSync(path) ? sectionBody(readText(path), t.heading) : undefined;
    if (!body) {
      issues.push({
        check: 'topics',
        message: `缺少必需主题 "${t.name}"（标识 ${t.id}）：预期在 ${t.file} 的二级标题 "## ${t.heading}" 下有非空内容`,
      });
    }
  }
  return issues;
}

/**
 * @typedef {object} ParsedAdr
 * @property {string} file
 * @property {string | undefined} id  例如 ADR-0001
 * @property {string | undefined} status
 * @property {string | undefined} date
 * @property {string | undefined} supersededBy
 * @property {string[]} missingSections
 */

/**
 * @param {string} file
 * @param {string} markdown
 * @returns {ParsedAdr}
 */
export function parseAdr(file, markdown) {
  const title = /^#\s+(ADR-\d{4})\s*[:：]\s*\S/m.exec(markdown);
  const status = /^-\s*状态\s*[:：]\s*(\S+)/m.exec(markdown);
  const date = /^-\s*日期\s*[:：]\s*(\d{4}-\d{2}-\d{2})\s*$/m.exec(markdown);
  const successor = /^-\s*替代者\s*[:：]\s*(ADR-\d{4})/m.exec(markdown);
  return {
    file,
    id: title?.[1],
    status: status?.[1],
    date: date?.[1],
    supersededBy: successor?.[1],
    missingSections: ADR_SECTIONS.filter((s) => !sectionBody(markdown, s)),
  };
}

/**
 * @param {string} root
 * @returns {Issue[]}
 */
export function checkAdrs(root) {
  const dir = join(root, 'docs/adr');
  if (!existsSync(dir)) return [{ check: 'adr', message: '缺少架构决策记录目录 docs/adr/' }];

  const files = readdirSync(dir)
    .filter((f) => f.endsWith('.md') && f !== 'template.md' && f.toLowerCase() !== 'readme.md')
    .sort();
  if (files.length === 0) return [{ check: 'adr', message: 'docs/adr/ 下没有任何 ADR' }];

  const adrs = files.map((f) => parseAdr(`docs/adr/${f}`, readText(join(dir, f))));
  /** @type {Issue[]} */
  const issues = [];
  /** @type {Map<string, string[]>} */
  const byId = new Map();

  for (const a of adrs) {
    const label = a.id ?? a.file;
    if (!a.id) issues.push({ check: 'adr', message: `${a.file}：缺少形如 "# ADR-0001: 标题" 的编号与标题` });
    if (!a.status || !ADR_STATUSES.includes(a.status)) {
      issues.push({
        check: 'adr',
        message: `${label}（${a.file}）：状态 "${a.status ?? '缺失'}" 不合法，应为 ${ADR_STATUSES.join('、')} 之一`,
      });
    }
    if (!a.date) issues.push({ check: 'adr', message: `${label}（${a.file}）：缺少格式为 YYYY-MM-DD 的日期` });
    for (const s of a.missingSections) {
      issues.push({ check: 'adr', message: `${label}（${a.file}）：缺少或为空的章节 "## ${s}"` });
    }
    if (a.id) byId.set(a.id, [...(byId.get(a.id) ?? []), a.file]);
  }

  for (const [id, list] of byId) {
    if (list.length > 1) issues.push({ check: 'adr', message: `ADR 编号 ${id} 重复：${list.join('、')}` });
  }

  for (const a of adrs.filter((x) => x.status === 'Superseded')) {
    const label = a.id ?? a.file;
    if (!a.supersededBy) {
      issues.push({ check: 'adr', message: `${label}（${a.file}）：状态为 Superseded，但未用 "- 替代者：ADR-NNNN" 指明替代者` });
    } else if (!byId.has(a.supersededBy)) {
      issues.push({ check: 'adr', message: `${label}（${a.file}）：指明的替代者 ${a.supersededBy} 不存在` });
    }
  }
  return issues;
}

/**
 * 解析路线图中表头含 "Change" 与 "状态" 的表格。
 * @param {string} markdown
 * @returns {{ name: string, status: string }[]}
 */
export function parseRoadmap(markdown) {
  const lines = markdown.split('\n');
  const headerIdx = lines.findIndex((l) => /^\|\s*Change\s*\|\s*状态\s*\|/.test(l.trim()));
  if (headerIdx === -1) return [];
  /** @type {{ name: string, status: string }[]} */
  const rows = [];
  for (const line of lines.slice(headerIdx + 2)) {
    if (!line.trim().startsWith('|')) break;
    const cells = line.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
    if (cells[0]) rows.push({ name: cells[0].replace(/`/g, ''), status: cells[1] ?? '' });
  }
  return rows;
}

/**
 * @param {string} root
 * @returns {Issue[]}
 */
export function checkRoadmap(root) {
  const path = join(root, 'docs/roadmap.md');
  if (!existsSync(path)) return [{ check: 'roadmap', message: '缺少产品路线图 docs/roadmap.md' }];
  const rows = parseRoadmap(readText(path));
  if (rows.length === 0) {
    return [{ check: 'roadmap', message: 'docs/roadmap.md 中没有找到表头为 "| Change | 状态 | ..." 的 Change 列表' }];
  }

  const changesDir = join(root, 'openspec/changes');
  const archiveDir = join(changesDir, 'archive');
  const archived = existsSync(archiveDir) ? readdirSync(archiveDir) : [];
  /** @param {string} name */
  const isActive = (name) => {
    const p = join(changesDir, name);
    return name !== 'archive' && existsSync(p) && statSync(p).isDirectory();
  };
  // OpenSpec 归档目录带日期前缀：YYYY-MM-DD-<name>
  /** @param {string} name */
  const isArchived = (name) => archived.some((d) => d === name || d.endsWith(`-${name}`));
  /** @param {string} name */
  const actual = (name) => (isActive(name) ? 'in-progress' : isArchived(name) ? 'archived' : 'planned');

  /** @type {Issue[]} */
  const issues = [];
  for (const r of rows) {
    if (!ROADMAP_STATUSES.includes(r.status)) {
      issues.push({ check: 'roadmap', message: `${r.name}：状态 "${r.status}" 不合法，应为 ${ROADMAP_STATUSES.join('、')} 之一` });
      continue;
    }
    if (r.status === 'in-progress' && !isActive(r.name)) {
      issues.push({ check: 'roadmap', message: `${r.name}：路线图标为 in-progress，但 openspec/changes/ 中不存在该活动变更（实际：${actual(r.name)}）` });
    }
    if (r.status === 'archived' && !isArchived(r.name)) {
      issues.push({ check: 'roadmap', message: `${r.name}：路线图标为 archived，但 openspec/changes/archive/ 中不存在该变更（实际：${actual(r.name)}）` });
    }
    if (r.status === 'planned' && actual(r.name) !== 'planned') {
      issues.push({ check: 'roadmap', message: `${r.name}：路线图标为 planned，但该变更实际状态为 ${actual(r.name)}` });
    }
  }
  return issues;
}

/** 上下文与 AI 入口中被视为仓库路径的前缀。 */
const PATH_ROOTS = ['docs', 'openspec', 'src', 'scripts', 'bin', '.github'];

/**
 * 从文本中提取以已知目录开头的仓库相对路径，例如 docs/adr/template.md。
 * @param {string} text
 * @returns {string[]}
 */
export function extractRepoPaths(text) {
  const re = new RegExp(`(?<![\\w./-])((?:${PATH_ROOTS.map((r) => r.replace('.', '\\.')).join('|')})/[A-Za-z0-9._/-]*)`, 'g');
  /** @type {Set<string>} */
  const found = new Set();
  for (const m of text.matchAll(re)) {
    const p = (m[1] ?? '').replace(/[.,;:]+$/, '');
    if (p) found.add(p);
  }
  return [...found];
}

/**
 * @param {string} root
 * @returns {Issue[]}
 */
export function checkOpenspecConfig(root) {
  const path = join(root, 'openspec/config.yaml');
  if (!existsSync(path)) return [{ check: 'openspec-config', message: '缺少 openspec/config.yaml' }];

  /** @type {unknown} */
  let parsed;
  try {
    parsed = parseYaml(readText(path));
  } catch (error) {
    return [{ check: 'openspec-config', message: `openspec/config.yaml 不是合法 YAML：${String(error)}` }];
  }
  const config = /** @type {{ context?: unknown, rules?: Record<string, unknown> } | null} */ (parsed);

  /** @type {Issue[]} */
  const issues = [];
  const context = config?.context;
  if (typeof context !== 'string' || context.trim() === '') {
    issues.push({ check: 'openspec-config', message: 'openspec/config.yaml 缺少字符串类型的 context 字段' });
  } else {
    const bytes = Buffer.byteLength(context, 'utf8');
    if (bytes > MAX_CONTEXT_BYTES) {
      issues.push({ check: 'openspec-config', message: `context 字段为 ${bytes} 字节，超过上限 ${MAX_CONTEXT_BYTES} 字节` });
    }
    const missing = extractRepoPaths(context).filter((p) => !existsSync(join(root, p)));
    if (missing.length > 0) {
      issues.push({ check: 'openspec-config', message: `context 引用的路径不存在：${missing.join('、')}` });
    }
    if (!context.includes('docs/standards/')) {
      issues.push({ check: 'openspec-config', message: 'context 中没有指向规范文档目录 docs/standards/' });
    }
  }

  for (const id of ARTIFACT_RULES) {
    const r = config?.rules?.[id];
    if (!Array.isArray(r) || r.length === 0) {
      issues.push({ check: 'openspec-config', message: `rules.${id} 缺失或为空` });
    }
  }
  return issues;
}

/**
 * @param {string} root
 * @returns {Issue[]}
 */
export function checkAgentsEntry(root) {
  const path = join(root, 'AGENTS.md');
  if (!existsSync(path)) return [{ check: 'agents', message: '缺少面向 AI 开发工具的入口文件 AGENTS.md' }];
  const text = readText(path);

  /** @type {Issue[]} */
  const issues = [];
  /** @type {[RegExp, string][]} */
  const required = [
    [/^##\s.*语言/m, '语言约定章节'],
    [/^##\s.*禁止/m, '禁止事项摘要章节'],
    [/npm run verify/, '统一验证命令 npm run verify'],
    [/openspec/i, 'OpenSpec 工作流入口'],
    [/docs\/standards\//, '规范文档位置 docs/standards/'],
  ];
  for (const [re, what] of required) {
    if (!re.test(text)) issues.push({ check: 'agents', message: `AGENTS.md 缺少${what}` });
  }

  // 反引号中的仓库路径必须存在
  const quoted = [...text.matchAll(/`([^`\s]+)`/g)].map((m) => m[1] ?? '').join('\n');
  const missing = extractRepoPaths(quoted).filter((p) => !existsSync(join(root, p)));
  if (missing.length > 0) issues.push({ check: 'agents', message: `AGENTS.md 引用的路径不存在：${missing.join('、')}` });
  return issues;
}

/**
 * 运行全部检查并汇总，不在第一个问题处停止。
 * @param {string} root
 */
export function runGovernanceChecks(root) {
  const checks = [checkTopics, checkAdrs, checkRoadmap, checkOpenspecConfig, checkAgentsEntry];
  const issues = checks.flatMap((c) => c(root));
  return { issues, ok: issues.length === 0, topicCount: REQUIRED_TOPICS.length };
}
