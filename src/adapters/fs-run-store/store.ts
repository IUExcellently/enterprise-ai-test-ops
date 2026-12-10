// 运行目录的文件系统实现（spec "运行目录与运行快照""证据采集""证据完整性"，design D6、D7）。
// 规则：运行目录独占创建；除运行清单的状态更新外，所有文件只新建不覆盖；证据摘要根据写入后的实际文件计算。
import { chmodSync, constants, copyFileSync, lstatSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, sep } from 'node:path';
import type { Evidence } from '../../core/assets/index.js';
import { redactText, type EvidencePlan } from '../../core/run/index.js';
import { hashFile } from '../fs-asset-source/index.js';

const DIR_MODE = 0o700;
const FILE_MODE = 0o600;
/** 需要脱敏的文本附件上限：超过时不采集，而不是原样保存未脱敏内容。 */
const MAX_TEXT_ATTACHMENT = 5 * 1024 * 1024;

export class RunDirectoryExistsError extends Error {}

/** 证据写入失败：不中断整个运行，作为问题报告并使运行结果为失败。 */
export interface EvidenceProblem {
  readonly evidenceId: string;
  readonly message: string;
}

export class RunStore {
  readonly dir: string;

  private constructor(dir: string) {
    this.dir = dir;
  }

  /** 独占创建运行目录：目录已存在时失败，不覆盖、不合并。 */
  static create(runsDir: string, runId: string): RunStore {
    mkdirSync(runsDir, { recursive: true, mode: DIR_MODE });
    const dir = join(runsDir, runId);
    try {
      mkdirSync(dir, { mode: DIR_MODE });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') throw new RunDirectoryExistsError(`运行目录已存在：${dir}`);
      throw error;
    }
    return new RunStore(dir);
  }

  private target(relative: string): string {
    const abs = join(this.dir, ...relative.split('/'));
    mkdirSync(dirname(abs), { recursive: true, mode: DIR_MODE });
    return abs;
  }

  /** 新建文件；文件已存在时失败（flag wx）。 */
  writeNew(relative: string, content: string): void {
    writeFileSync(this.target(relative), content, { flag: 'wx', mode: FILE_MODE });
  }

  /** 原样复制快照文件；目标已存在时失败。 */
  copyNew(source: string, relative: string): void {
    const abs = this.target(relative);
    copyFileSync(source, abs, constants.COPYFILE_EXCL);
    chmodSync(abs, FILE_MODE);
  }

  /** 运行清单的状态更新：写临时文件再改名，读者不会看到写了一半的文件。 */
  replace(relative: string, content: string): void {
    const abs = this.target(relative);
    const tmp = `${abs}.tmp-${process.pid}`;
    writeFileSync(tmp, content, { flag: 'wx', mode: FILE_MODE });
    renameSync(tmp, abs);
  }

  /**
   * 写入一份证据并返回带大小与摘要的元数据。
   * 文件型证据只接受位于 allowedRoot（Playwright 输出目录）内的普通文件：附件路径来自用户进程，不可信，
   * 不能借此把运行目录外的任意文件复制进证据。
   */
  storeEvidence(plan: EvidencePlan, allowedRoot: string): Evidence | EvidenceProblem {
    const { source, ...meta } = plan;
    const abs = this.target(meta.location.path);
    try {
      if (source.kind === 'text') {
        writeFileSync(abs, source.text, { flag: 'wx', mode: FILE_MODE });
        return { ...meta, ...hashFile(abs) };
      }
      const stats = lstatSync(source.path);
      if (!stats.isFile()) return { evidenceId: meta.id, message: '附件不是普通文件，未采集' };
      const root = realpathSync(allowedRoot);
      if (!realpathSync(source.path).startsWith(root + sep)) return { evidenceId: meta.id, message: '附件位于 Playwright 输出目录之外，未采集' };
      if (source.kind === 'redact-file') {
        if (stats.size > MAX_TEXT_ATTACHMENT) return { evidenceId: meta.id, message: `文本附件超过 ${MAX_TEXT_ATTACHMENT} 字节，无法脱敏，未采集` };
        writeFileSync(abs, redactText(readFileSync(source.path, 'utf8'), source.secrets), { flag: 'wx', mode: FILE_MODE });
        return { ...meta, ...hashFile(abs) };
      }
      const before = hashFile(source.path);
      copyFileSync(source.path, abs, constants.COPYFILE_EXCL);
      chmodSync(abs, FILE_MODE);
      // 写入后重新读取核对：摘要必须来自运行目录中的实际文件
      const after = hashFile(abs);
      if (after.digest !== before.digest || after.size !== before.size) {
        rmSync(abs, { force: true });
        return { evidenceId: meta.id, message: '复制后的证据文件摘要与源文件不一致' };
      }
      return { ...meta, ...after };
    } catch (error) {
      return { evidenceId: meta.id, message: `证据写入失败：${(error as NodeJS.ErrnoException).code ?? String(error)}` };
    }
  }

  remove(relative: string): void {
    rmSync(join(this.dir, ...relative.split('/')), { recursive: true, force: true });
  }
}
