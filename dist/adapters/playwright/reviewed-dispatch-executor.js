import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { lstat, readdir, realpath } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { basename, dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { canonicalJson } from '../../core/assets/digest.js';
import { oldTarget, reviewedFixtureBytes } from './reviewed-dispatch-assets.js';
import {} from './reviewed-dispatch-assets.js';
import { resolveReviewedViewport } from '../../core/project-explorer/reviewed-viewport.js';
export const dispatchChrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
export const dispatchWrapper = "#!/bin/sh\nexec /usr/bin/sandbox-exec -p '(version 1) (allow default) (deny network* (local ip \"*:*\") (remote ip \"*:*\") )' '" + dispatchChrome + "' \"$@\"\n";
export const dispatchArgs = ['--disable-background-networking', '--disable-component-update', '--disable-sync'];
export const dispatchHash = (b) => 'sha256:' + createHash('sha256').update(b).digest('hex');
async function fileHash(path) {
    const file = await lstat(path);
    if (!file.isFile() || file.size > 1024 * 1024 * 1024)
        throw Error('dispatch-component-invalid');
    const h = createHash('sha256');
    for await (const chunk of createReadStream(path)) {
        if (!Buffer.isBuffer(chunk))
            throw Error('dispatch-component-stream');
        h.update(chunk);
    }
    const end = await lstat(path);
    if (file.ino !== end.ino || file.dev !== end.dev || file.mtimeMs !== end.mtimeMs || file.size !== end.size)
        throw Error('dispatch-component-changed');
    return 'sha256:' + h.digest('hex');
}
async function walk(root, match, prefix = '') {
    const result = [];
    for (const ent of await readdir(join(root, prefix), { withFileTypes: true })) {
        const rel = join(prefix, ent.name);
        if (ent.isDirectory())
            result.push(...await walk(root, match, rel));
        else if (match(rel)) {
            if (!ent.isFile())
                throw Error('dispatch-component-not-regular');
            result.push(rel);
        }
    }
    return result.sort();
}
/** 固定工程信任：读取实际源码或构建入口、Core 包、Node、Chrome 主组件及启动策略。不是生产系统信任根。 */
export async function inspectReviewedDispatchExecutor(mode, target = oldTarget, viewportId = 'desktop-1280x720') {
    if (process.platform !== 'darwin')
        throw Error('dispatch-macos-required');
    const here = fileURLToPath(import.meta.url), ext = extname(here);
    const root = dirname(dirname(dirname(here))), pw = dirname(createRequire(import.meta.url).resolve('playwright-core/package.json'));
    const chromeVersionDir = await realpath(join(dirname(dirname(dispatchChrome)), 'Frameworks/Google Chrome Framework.framework/Versions/Current'));
    const components = [];
    const add = async (name, path) => { components.push({ name, digest: await fileHash(path) }); };
    for (const file of await walk(root, s => s.endsWith(ext) && !s.endsWith('.d.ts') && !s.includes('.test.') && !s.includes('__fixtures__')))
        await add('product/' + file, join(root, file));
    for (const file of await walk(pw, s => /\.(?:js|cjs|mjs|json|node|wasm)$/.test(s)))
        await add('playwright/' + file, join(pw, file));
    await add('node', await realpath(process.execPath));
    await add('sandbox-exec', '/usr/bin/sandbox-exec');
    await add('chrome', dispatchChrome);
    await add('chrome-framework', join(chromeVersionDir, 'Google Chrome Framework'));
    for (const where of ['Libraries', 'Helpers'])
        for (const file of await walk(join(chromeVersionDir, where), s => s.endsWith('.dylib') || s.includes('/Contents/MacOS/Google Chrome Helper') || s === 'chrome_crashpad_handler')) {
            await add('chrome/' + where + '/' + file, join(chromeVersionDir, where, file));
        }
    const manifest = { version: 1, assetKind: ext === '.ts' ? 'source-engineering' : 'installed-js', mode, documentDigest: dispatchHash(reviewedFixtureBytes(mode, target)),
        chromeVersion: basename(chromeVersionDir), components, policy: { wrapperDigest: dispatchHash(dispatchWrapper), args: dispatchArgs,
            target, role: 'synthetic-guest', viewport: resolveReviewedViewport(viewportId, target, 6), evidence: 'structured-observation-only',
            frame: 'trusted-fixed-data-only', os: 'macos-deny-ip', untrustedPageSandbox: false, formalProduction: false } };
    return { executorDigest: dispatchHash(canonicalJson(manifest)), manifest };
}
