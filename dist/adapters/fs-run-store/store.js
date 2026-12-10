// 运行目录的文件系统实现（spec "运行目录与运行快照""证据采集""证据完整性"，design D6、D7）。
// 规则：运行目录独占创建；除运行清单的状态更新外，所有文件只新建不覆盖；证据摘要根据写入后的实际文件计算。
import { createHash } from 'node:crypto';
import { closeSync, fstatSync, openSync, readSync, chmodSync, constants, copyFileSync, lstatSync, mkdirSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { evidenceAdmission } from '../../core/evidence-budget/index.js';
import { redactText } from '../../core/run/index.js';
import { hashFile } from '../fs-asset-source/index.js';
const DIR_MODE = 0o700;
const FILE_MODE = 0o600;
/** 需要脱敏的文本附件上限：超过时不采集，而不是原样保存未脱敏内容。 */
const MAX_TEXT_ATTACHMENT = 5 * 1024 * 1024;
export class RunDirectoryExistsError extends Error {
}
export class RunStore {
    dir;
    storedBytes = 0;
    constructor(dir) {
        this.dir = dir;
    }
    /** 独占创建运行目录：目录已存在时失败，不覆盖、不合并。 */
    static create(runsDir, runId) {
        mkdirSync(runsDir, { recursive: true, mode: DIR_MODE });
        const dir = join(runsDir, runId);
        try {
            mkdirSync(dir, { mode: DIR_MODE });
        }
        catch (error) {
            if (error.code === 'EEXIST')
                throw new RunDirectoryExistsError(`运行目录已存在：${dir}`);
            throw error;
        }
        return new RunStore(dir);
    }
    target(relative) {
        const abs = join(this.dir, ...relative.split('/'));
        mkdirSync(dirname(abs), { recursive: true, mode: DIR_MODE });
        return abs;
    }
    /** 新建文件；文件已存在时失败（flag wx）。 */
    writeNew(relative, content) {
        writeFileSync(this.target(relative), content, { flag: 'wx', mode: FILE_MODE });
    }
    /** 原样复制快照文件；目标已存在时失败。 */
    copyNew(source, relative) {
        const abs = this.target(relative);
        copyFileSync(source, abs, constants.COPYFILE_EXCL);
        chmodSync(abs, FILE_MODE);
    }
    /** 运行清单的状态更新：写临时文件再改名，读者不会看到写了一半的文件。 */
    replace(relative, content) {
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
    storeEvidence(plan, allowedRoot, acceptBytes) {
        const { source, ...meta } = plan;
        const check = (size) => evidenceAdmission(meta.type, size, this.storedBytes);
        const reject = (message) => ({ evidenceId: meta.id, message });
        try {
            let content;
            if (source.kind === 'text') {
                if (acceptBytes)
                    return reject('正式 Web 不接受内联日志或未知来源');
                content = source.text;
            }
            else {
                const stats = lstatSync(source.path);
                if (!stats.isFile())
                    return reject('附件不是普通文件，未采集');
                if (acceptBytes && stats.nlink !== 1)
                    return reject('正式 Web 附件不是独立文件，未采集');
                const root = realpathSync(allowedRoot);
                const sourceReal = realpathSync(source.path);
                if (!sourceReal.startsWith(root + sep))
                    return reject('附件位于 Playwright 输出目录之外，未采集');
                if (acceptBytes && sourceReal !== join(root, relative(resolve(allowedRoot), resolve(source.path))))
                    return reject('正式 Web 附件路径发生重定向，未采集');
                const fd = openSync(source.path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
                try {
                    const opened = fstatSync(fd);
                    if (!opened.isFile() || opened.dev !== stats.dev || opened.ino !== stats.ino)
                        return reject('附件发生变化，未采集');
                    const issue = check(opened.size);
                    if (issue)
                        return reject(issue);
                    if (source.kind === 'redact-file' && opened.size > MAX_TEXT_ATTACHMENT)
                        return reject('文本附件超过脱敏上限，未采集');
                    // 按已核实的长度读取，不会因源文件追加而复制超额内容。
                    const data = Buffer.alloc(opened.size);
                    let pos = 0;
                    while (pos < data.length) {
                        const n = readSync(fd, data, pos, data.length - pos, null);
                        if (!n)
                            return reject('附件读取时发生变化，未采集');
                        pos += n;
                    }
                    const end = fstatSync(fd);
                    if (end.size !== opened.size || end.mtimeMs !== opened.mtimeMs || end.ctimeMs !== opened.ctimeMs)
                        return reject('附件读取时发生变化，未采集');
                    if (acceptBytes && (!acceptBytes(data) || opened.nlink !== 1))
                        return reject('附件内容不符合正式 Web 白名单，未采集');
                    content = source.kind === 'redact-file' ? redactText(data.toString('utf8'), source.secrets) : data;
                }
                finally {
                    closeSync(fd);
                }
            }
            const size = Buffer.byteLength(content);
            const issue = check(size);
            if (issue)
                return reject(issue);
            const abs = this.target(meta.location.path);
            const digest = 'sha256:' + createHash('sha256').update(content).digest('hex');
            // 保守记账：成功独占创建后即按拟写字节扣减，意外写入错误不会放大后续预算。
            const out = openSync(abs, 'wx', FILE_MODE);
            this.storedBytes += size;
            try {
                writeFileSync(out, content);
            }
            finally {
                closeSync(out);
            }
            const after = hashFile(abs);
            if (after.size !== size || after.digest !== digest)
                return reject('写入后的证据摘要与待采集内容不一致');
            return { ...meta, ...after };
        }
        catch (error) {
            const code = error.code;
            return reject('证据写入失败：' + (typeof code === 'string' && /^[A-Z_0-9]+$/.test(code) ? code : '未知错误'));
        }
    }
    remove(relative) {
        rmSync(join(this.dir, ...relative.split('/')), { recursive: true, force: true });
    }
}
