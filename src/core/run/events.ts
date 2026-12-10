// Reporter 事件流的契约（design D2）。事件由运行在用户 Playwright 进程中的 Reporter 写出，
// 那个进程同时执行用户脚本，因此事件内容一律视为不可信输入：逐行解析、逐字段校验，不合格的行丢弃并计数。

export interface ProjectInfo {
  readonly name: string;
  readonly browserName?: string;
  readonly viewport?: { readonly width: number; readonly height: number };
  readonly isMobile?: boolean;
}

export interface ListedTest {
  readonly id: string;
  readonly title: string;
  readonly tags: readonly string[];
  readonly project: string;
  /** 测试文件的绝对路径，由适配层转换为相对路径。 */
  readonly file: string;
}

export interface ReportedStep {
  readonly title: string;
  readonly category: 'test.step' | 'expect';
  readonly error?: string;
  readonly steps: readonly ReportedStep[];
}

export interface ReportedAttachment {
  readonly name: string;
  readonly contentType: string;
  readonly path: string;
}

export interface ReportedResult {
  readonly retry: number;
  readonly status: 'passed' | 'failed' | 'timedOut' | 'skipped' | 'interrupted';
  readonly startTime: string;
  readonly duration: number;
  readonly errors: readonly string[];
  readonly attachments: readonly ReportedAttachment[];
  /** 不携带正文的被拒附件或输出计数，仅由正式 Web Reporter 填写。 */
  readonly deniedEvidence?: number;
  readonly stdout: string;
  readonly stderr: string;
  readonly steps: readonly ReportedStep[];
  readonly annotations: readonly { readonly type: string; readonly description?: string }[];
}

export type ReporterEvent =
  | { readonly type: 'begin'; readonly playwrightVersion: string; readonly projects: readonly ProjectInfo[]; readonly tests: readonly ListedTest[] }
  | { readonly type: 'testEnd'; readonly testId: string; readonly result: ReportedResult }
  | { readonly type: 'error'; readonly message: string }
  | { readonly type: 'end'; readonly status: string };

/** 事件格式版本：Reporter 与解析方必须一致。 */
export const REPORTER_EVENT_VERSION = 1;

const MAX_TEXT = 200_000;
const RESULT_STATUSES = ['passed', 'failed', 'timedOut', 'skipped', 'interrupted'] as const;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown, max = MAX_TEXT): string | undefined => (typeof v === 'string' && v.length <= max ? v : undefined);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

function parseStep(v: unknown, depth: number): ReportedStep | undefined {
  if (!isObj(v) || depth > 32) return undefined;
  const title = str(v['title'], 10_000);
  const category = v['category'];
  if (title === undefined || (category !== 'test.step' && category !== 'expect')) return undefined;
  const error = str(v['error']);
  const steps = arr(v['steps']).map((s) => parseStep(s, depth + 1)).filter((s): s is ReportedStep => s !== undefined);
  return { title, category, ...(error === undefined ? {} : { error }), steps };
}

function parseResult(v: unknown): ReportedResult | undefined {
  if (!isObj(v)) return undefined;
  const status = RESULT_STATUSES.find((s) => s === v['status']);
  const retry = v['retry'];
  const duration = v['duration'];
  const startTime = str(v['startTime'], 64);
  if (!status || typeof retry !== 'number' || !Number.isInteger(retry) || retry < 0 || typeof duration !== 'number' || duration < 0) return undefined;
  if (startTime === undefined || Number.isNaN(Date.parse(startTime))) return undefined;
  const rawAttachments=arr(v['attachments']);
  const attachments = rawAttachments.flatMap((a): ReportedAttachment[] => {
    if (!isObj(a)) return [];
    const name = str(a['name'], 500);
    const contentType = str(a['contentType'], 200);
    const path = str(a['path'], 4096);
    return name !== undefined && contentType !== undefined && path !== undefined ? [{ name, contentType, path }] : [];
  });
  const denied=v['deniedEvidence'];
  const deniedEvidence=(typeof denied==='number' && Number.isSafeInteger(denied) && denied>0 ? Math.min(denied,10000) : 0)
    + rawAttachments.length-attachments.length;
  return {
    retry,
    status,
    startTime,
    duration,
    errors: arr(v['errors']).flatMap((e) => (typeof e === 'string' ? [e.slice(0, MAX_TEXT)] : [])),
    attachments,
    ...(deniedEvidence?{deniedEvidence}:{}),
    stdout: (str(v['stdout'], 10 * MAX_TEXT) ?? '').slice(0, MAX_TEXT),
    stderr: (str(v['stderr'], 10 * MAX_TEXT) ?? '').slice(0, MAX_TEXT),
    steps: arr(v['steps']).map((s) => parseStep(s, 0)).filter((s): s is ReportedStep => s !== undefined),
    annotations: arr(v['annotations']).flatMap((a) => {
      if (!isObj(a)) return [];
      const type = str(a['type'], 200);
      const description = str(a['description'], 2000);
      return type === undefined ? [] : [{ type, ...(description === undefined ? {} : { description }) }];
    }),
  };
}

function parseEvent(v: unknown): ReporterEvent | undefined {
  if (!isObj(v) || v['v'] !== REPORTER_EVENT_VERSION) return undefined;
  switch (v['type']) {
    case 'begin': {
      const playwrightVersion = str(v['playwrightVersion'], 64) ?? 'unknown';
      const projects = arr(v['projects']).flatMap((p): ProjectInfo[] => {
        if (!isObj(p)) return [];
        const name = str(p['name'], 200);
        if (name === undefined) return [];
        const vp = p['viewport'];
        const viewport =
          isObj(vp) && Number.isInteger(vp['width']) && Number.isInteger(vp['height'])
            ? { width: vp['width'] as number, height: vp['height'] as number }
            : undefined;
        const browserName = str(p['browserName'], 64);
        return [
          {
            name,
            ...(browserName === undefined ? {} : { browserName }),
            ...(viewport === undefined ? {} : { viewport }),
            ...(p['isMobile'] === true ? { isMobile: true } : {}),
          },
        ];
      });
      const tests = arr(v['tests']).flatMap((t): ListedTest[] => {
        if (!isObj(t)) return [];
        const id = str(t['id'], 500);
        const title = str(t['title'], 10_000);
        const project = str(t['project'], 200);
        const file = str(t['file'], 4096);
        if (id === undefined || title === undefined || project === undefined || file === undefined) return [];
        return [{ id, title, project, file, tags: arr(t['tags']).flatMap((x) => (typeof x === 'string' ? [x.replace(/^@/, '')] : [])) }];
      });
      return { type: 'begin', playwrightVersion, projects, tests };
    }
    case 'testEnd': {
      const testId = str(v['testId'], 500);
      const result = parseResult(v['result']);
      return testId !== undefined && result ? { type: 'testEnd', testId, result } : undefined;
    }
    case 'error':
      return { type: 'error', message: str(v['message']) ?? '未知错误' };
    case 'end':
      return typeof v['status'] === 'string' && ['passed', 'failed', 'interrupted', 'timedout'].includes(v['status']) ? { type: 'end', status: v['status'] } : undefined;
    default:
      return undefined;
  }
}

/** 解析 Reporter 写出的事件文本（每行一个 JSON）。最后一行不完整（进程被终止）时丢弃并计入 rejected。 */
export function parseReporterEvents(text: string): { events: ReporterEvent[]; rejected: number } {
  const events: ReporterEvent[] = [];
  let rejected = 0;
  for (const line of text.split('\n')) {
    if (line.trim() === '') continue;
    let value: unknown;
    try {
      value = JSON.parse(line);
    } catch {
      rejected += 1;
      continue;
    }
    const event = parseEvent(value);
    if (event) events.push(event);
    else rejected += 1;
  }
  return { events, rejected };
}

/** 全局错误或协议/进程终结不一致时，已观察到的用例仍可报告，但整次运行不可作为完成的正式运行。 */
export function engineAbortReason(events: readonly ReporterEvent[], rejected: number, code: number | null, signal: string | null, planned: ReadonlySet<string>): string | undefined {
  if (events.some(e => e.type === 'error')) return 'Playwright 报告全局错误';
  if (rejected) return 'Reporter 事件不完整或无法解析';
  if (events[0]?.type !== 'begin' || events.filter(e => e.type === 'begin').length !== 1) return 'Reporter 缺少唯一的开始事件';
  const end = events.at(-1);
  if (end?.type !== 'end' || events.filter(e => e.type === 'end').length !== 1) return 'Reporter 缺少唯一且有效的终结事件';
  if (signal !== null || code === null) return 'Playwright 进程非正常退出';
  if (end.status === 'passed' && code === 0) return;
  if (end.status === 'failed' && code === 1) {
    const final = new Map<string, ReportedResult>();
    for (const e of events) if (e.type === 'testEnd' && planned.has(e.testId)) final.set(e.testId, e.result);
    if ([...final.values()].some(r => r.status === 'failed' || r.status === 'timedOut')) return;
  }
  return `Playwright 终结状态 ${end.status} 与退出码 ${code} 未形成可核验的测试结论`;
}
