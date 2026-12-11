/**
 * 受限 XLSX 只读入口。Python 只解析内存里的 ZIP / XML，不提取文件或计算公式。
 * 解释器为可选本机依赖，不因导入失败而安装软件或改用宏运行器。
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { isAbsolute, resolve } from 'node:path';

import { XLSX_READER } from './reader.js';

export interface SourceSheet {
  name: string;
  rows: { row: number; values: string[] }[];
  /** 合并区域只记录，不把左上格的业务预期静默复制给其他行。 */
  merges: string[];
}

export function readXlsx(bytes: Uint8Array, trustedSystemPython = false): readonly SourceSheet[] {
  if (!bytes.length || bytes.length > 4 * 1024 * 1024) throw new Error('xlsx-size-rejected');
  const configured = process.env.TESTOPS_XLSX_PYTHON;
  const windows = process.platform === 'win32';
  const candidates = trustedSystemPython ? (process.platform === 'darwin' ? ['/usr/bin/python3'] : []) : configured ? [configured] : windows
    ? [resolve(process.env.SystemRoot ?? 'C:\\Windows', 'py.exe')]
    : ['/opt/homebrew/bin/python3', '/usr/local/bin/python3', '/usr/bin/python3'];
  const binary = candidates.find(path => isAbsolute(path) && existsSync(path));
  if (!binary) throw new Error('xlsx-python-unavailable');
  const launcher = windows && /[\\/]py\.exe$/i.test(binary);
  const env: Record<string, string> = {};
  if (windows && process.env.SystemRoot) env.SystemRoot = process.env.SystemRoot;
  const res = spawnSync(binary, [...(launcher ? ['-3'] : []), '-I', '-S', '-B', '-c', XLSX_READER], {
    input: bytes, env, timeout: 8000, maxBuffer: 12 * 1024 * 1024,
    windowsHide: true, shell: false, killSignal: 'SIGKILL',
  });
  if (res.error || res.status !== 0) throw new Error('xlsx-read-rejected');
  // 固定程序的 stdout 只含经策略校验、限额及标准 JSON 转义的工作表数据。
  return JSON.parse(res.stdout.toString('utf8')) as SourceSheet[];
}
