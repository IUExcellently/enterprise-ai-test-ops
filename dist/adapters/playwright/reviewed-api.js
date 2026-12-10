// 人工审核后的合成预约 API 原稿桥接；不执行发现阶段的代码，不是授权机制或代码沙箱。
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { closeSync, constants, fstatSync, lstatSync, openSync, readSync } from 'node:fs';
import { basename, isAbsolute } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { bookingOrigin, emptyReceipt, validReceipt } from './reviewed-api-contract.js';
export async function executeReviewedBookingApi(o) {
    if (!/^[a-f0-9]{64}$/.test(o.scriptSHA256))
        return emptyReceipt('', 'source');
    let origin;
    try {
        origin = bookingOrigin(o.origin);
    }
    catch {
        return emptyReceipt(o.scriptSHA256, 'target');
    }
    const timeout = o.timeoutMs ?? 15000;
    let body;
    try {
        if (!Number.isInteger(timeout) || timeout < 100 || timeout > 30000 || !isAbsolute(o.scriptPath) || basename(o.scriptPath) !== 'approved-api.mjs')
            throw Error();
        const before = lstatSync(o.scriptPath);
        if (!before.isFile() || before.nlink !== 1 || before.size < 1 || before.size > 65536)
            throw Error();
        const fd = openSync(o.scriptPath, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
        try {
            const start = fstatSync(fd);
            if (!start.isFile() || start.nlink !== 1 || start.dev !== before.dev || start.ino !== before.ino || start.size !== before.size)
                throw Error();
            body = Buffer.alloc(start.size);
            let pos = 0;
            while (pos < body.length) {
                const n = readSync(fd, body, pos, body.length - pos, null);
                if (!n)
                    throw Error();
                pos += n;
            }
            const end = fstatSync(fd);
            if (end.size !== start.size || end.ctimeMs !== start.ctimeMs || createHash('sha256').update(body).digest('hex') !== o.scriptSHA256)
                throw Error();
        }
        finally {
            closeSync(fd);
        }
    }
    catch {
        return emptyReceipt(o.scriptSHA256, 'source');
    }
    return new Promise(resolve => {
        const failed = () => resolve(emptyReceipt(o.scriptSHA256, 'child'));
        const child = spawn(process.execPath, [fileURLToPath(new URL('./reviewed-api-child.js', import.meta.url))], { env: { APP_ORIGIN: origin, TESTOPS_REVIEWED_API_SOURCE_SHA256: o.scriptSHA256 }, stdio: ['pipe', 'ignore', 'ignore', 'pipe'], windowsHide: true });
        let size = 0;
        const chunks = [];
        const pipe = child.stdio[3];
        let rejected = false;
        const terminate = () => { rejected = true; child.kill('SIGKILL'); };
        const timer = setTimeout(terminate, timeout);
        if (!pipe || !('read' in pipe)) {
            terminate();
        }
        else {
            pipe.on('data', (chunk) => { size += chunk.length; if (size > 65536) {
                terminate();
                return;
            } chunks.push(chunk); });
            pipe.on('error', terminate);
        }
        child.on('error', () => { clearTimeout(timer); failed(); });
        child.on('close', (code) => {
            clearTimeout(timer);
            if (code !== 0 || rejected) {
                failed();
                return;
            }
            try {
                const r = JSON.parse(Buffer.concat(chunks).toString('utf8'));
                resolve(validReceipt(r, o.scriptSHA256) ? r : emptyReceipt(o.scriptSHA256, 'child'));
            }
            catch {
                failed();
            }
        });
        if (!child.stdin) {
            terminate();
            return;
        }
        child.stdin.on('error', terminate);
        child.stdin.end(body);
    });
}
export function makeReviewedBookingTemplates(o) {
    if (!isAbsolute(o.adapterPath) || basename(o.adapterPath) !== 'reviewed-api.js' || !/^tc-[a-z0-9]+(?:-[a-z0-9]+)*$/.test(o.caseId))
        throw Error('桥接参数无效');
    const config = "export default { testDir: '.', testMatch: 'reviewed-api.spec.mjs', workers: 1, retries: 0, repeatEach: 1, projects: [{name:'reviewed-api'}] };\n";
    const wrapper = [
        "import { test,expect } from '@playwright/test';",
        "import { writeFileSync } from 'node:fs';",
        "import { fileURLToPath } from 'node:url';",
        'import { executeReviewedBookingApi } from ' + JSON.stringify(pathToFileURL(o.adapterPath).href) + ';',
        "test('审核后合成预约 API', {tag:" + JSON.stringify('@' + o.caseId) + "}, async ({}, info) => {",
        "  const receipt=await test.step('执行审核原稿并观测实际请求和断言',()=>executeReviewedBookingApi({scriptPath:fileURLToPath(new URL('./approved-api.mjs',import.meta.url)),scriptSHA256:process.env.TESTOPS_REVIEWED_API_SOURCE_SHA256??'',origin:process.env.TESTOPS_BASE_URL??''}));",
        "  const file=info.outputPath('reviewed-api-observations.json');",
        "  writeFileSync(file,JSON.stringify(receipt)+'\\n',{flag:'wx',mode:0o600});",
        "  await info.attach('reviewed-api-observations',{path:file,contentType:'application/json'});",
        "  if(receipt.outcome==='incomplete')throw new Error('API 观测不完整：'+receipt.reason);",
        "  for(const [i,a] of receipt.assertions.entries()){",
        "    await test.step('原稿断言 '+(i+1)+'；已完成请求数 '+a.request,async()=>{",
        "      if(a.kind==='equal'&&a.actual!==null&&a.expected!==null)expect(a.actual,'原稿数值断言，预期 '+a.expected).toBe(a.expected);",
        "      else expect(a.passed,'原稿受支持的严格断言应成立').toBe(true);",
        "    });",
        "  }",
        "});", ""
    ].join('\n');
    return { wrapper, config };
}
