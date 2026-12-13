import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { canonicalJson, isValidAssetId } from '../../core/assets/index.js';
import { digestUiFidelityReference } from '../../core/ui-reference/fidelity.js';
import { withFixedDocument } from './synthetic-fixed-document.js';
const sizes = { desktop: { width: 1440, height: 900 }, tablet: { width: 768, height: 1024 }, mobile: { width: 390, height: 844 } };
const ids = ['stage', 'panel', 'caption', 'action', 'navigation', 'search', 'form', 'list'];
const hash = (v) => 'sha256:' + createHash('sha256').update(v).digest('hex');
const css = '*{box-sizing:border-box}html{color-scheme:light;font:16px/24px Arial,sans-serif}body{margin:0}main{padding:32px;display:grid;gap:16px}section{display:flex;gap:12px;align-items:center;padding:12px 16px;border:1px solid #aab;border-radius:8px;background:#fff}h2{margin:0;font:600 18px/24px Arial,sans-serif}button{margin-left:auto;font:600 16px/24px Arial,sans-serif;color:#fff;background:#2356ab;padding:8px 16px;border:1px solid #124;border-radius:6px}@media(max-width:600px){main{padding:12px}section{gap:8px}}';
const html = (side, extra = '') => {
    const key = (id) => 'data-' + side + '="' + id + '"';
    return Buffer.from('<!doctype html><html lang="zh-CN"><meta charset="UTF-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\';style-src \'unsafe-inline\';base-uri \'none\'"><style>' + css + extra + '</style><main ' + key('stage') + '><nav ' + key('navigation') + '>首页 / 申请管理</nav><div role="search" ' + key('search') + '><label>筛选 <input type="search"></label></div><form ' + key('form') + '><section ' + key('panel') + '><h2 ' + key('caption') + '>申请资料</h2><button type="button" ' + key('action') + '>确认申请</button></section></form><ul ' + key('list') + '><li>示例申请</li></ul></main></html>');
};
const original = html('reference');
const actual = { normal: html('actual'), fault: html('actual', 'button{background:#a12222;border-radius:0;padding-left:24px} @media(max-width:600px){section{min-width:500px}h2{width:20px;white-space:nowrap;overflow:hidden}}'), recovery: html('actual', '/* 已撤销异常样式 */') };
function check(v) { if (!v)
    throw Error('合成 UI 观测参数或映射不匹配'); }
const loader = createRequire(import.meta.url);
async function read(side, bytes, v, signal, pixels, approvedClip) {
    check(v === 'desktop' || v === 'tablet' || v === 'mobile');
    return withFixedDocument(bytes, signal, async (page, browser, _initial, boundary) => {
        await page.setViewportSize(sizes[v]);
        await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
        boundary();
        const snapshot = await page.evaluate(({ side, ids }) => {
            const w = globalThis;
            const values = [];
            for (const id of ids) {
                const selectors = { stage: 'main', panel: 'form section', caption: 'form section h2', action: 'form section button[type="button"]', navigation: 'nav', search: '[role="search"]', form: 'form', list: 'main ul' };
                const matches = w.document.querySelectorAll(selectors[id]);
                if (matches.length !== 1) {
                    if (side === 'reference')
                        throw Error('参考映射非唯一');
                    continue;
                }
                const e = matches[0], r = e.getBoundingClientRect(), s = w.getComputedStyle(e), style = (k) => s.getPropertyValue(k);
                const add = (metric, actual) => values.push({ actualId: id, metric, actual });
                for (const key of ['x', 'y', 'width', 'height'])
                    add(key, r[key]);
                for (const key of ['font-size', 'line-height', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left', 'margin-top', 'margin-right', 'margin-bottom', 'margin-left', 'row-gap', 'column-gap']) {
                    const val = style(key);
                    if (/^-?[\d.]+px$/.test(val))
                        add(key, parseFloat(val));
                }
                for (const key of ['top-left', 'top-right', 'bottom-left', 'bottom-right'])
                    add(('radius-' + key), parseFloat(style('border-' + key + '-radius')));
                for (const key of ['top', 'right', 'bottom', 'left'])
                    add(('border-' + key), [style('border-' + key + '-width'), style('border-' + key + '-style'), style('border-' + key + '-color')].join(' '));
                for (const key of ['display', 'font-family', 'color'])
                    add(key, style(key));
                add('font-weight', Number(style('font-weight')));
                add('background', style('background-color'));
                add('shadow', style('box-shadow'));
                add('alignment', style('align-items'));
                add('visibility', r.width > 0 && r.height > 0 && style('visibility') === 'visible' && style('display') !== 'none');
                if (id === 'stage') {
                    add('overflow', Math.max(0, w.document.documentElement.scrollWidth - w.innerWidth));
                    add('breakpoint', w.matchMedia('(max-width:600px)').matches ? 'narrow' : w.matchMedia('(max-width:1024px)').matches ? 'tablet' : 'wide');
                }
                if (id === 'caption')
                    add('truncation', e.scrollWidth > e.clientWidth && ['hidden', 'clip'].includes(style('overflow-x')));
                if (id === 'action') {
                    const left = Math.max(0, r.x), top = Math.max(0, r.y), right = Math.min(w.innerWidth, r.x + r.width), bottom = Math.min(w.innerHeight, r.y + r.height);
                    add('out-of-viewport', r.x < 0 || r.y < 0 || r.x + r.width > w.innerWidth || r.y + r.height > w.innerHeight);
                    // 完全处于视口外不能进行命中测试，不将其误报为另一个元素遮挡。
                    if (right > left && bottom > top) {
                        const hit = w.document.elementFromPoint((left + right) / 2, (top + bottom) / 2);
                        if (hit)
                            add('occlusion', !e.contains(hit));
                    }
                }
            }
            return { values, width: w.innerWidth, height: w.innerHeight, dpr: w.devicePixelRatio, language: w.document.documentElement.lang, scrollX: w.scrollX, scrollY: w.scrollY, scale: w.visualViewport.scale, light: w.matchMedia('(prefers-color-scheme:light)').matches, reduce: w.matchMedia('(prefers-reduced-motion:reduce)').matches };
        }, { side, ids });
        boundary();
        check(snapshot.width === sizes[v].width && snapshot.height === sizes[v].height && snapshot.light && snapshot.reduce && snapshot.dpr === 1 && snapshot.scale === 1);
        const context = { render: { width: snapshot.width, height: snapshot.height, dpr: snapshot.dpr, language: snapshot.language, state: 'ready', browser, dataRevision: 'synthetic-form-v1', fontRevision: 'system-arial-v1', motion: 'reduce', scrollX: snapshot.scrollX, scrollY: snapshot.scrollY }, theme: 'light', scale: snapshot.scale, page: 'application', scenario: 'ready' };
        let raster, clip;
        if (pixels) {
            // 固定使用参考按钮矩形作为两个页面的同一坐标系，绝不截图后再追随移动的控件。
            const box = approvedClip ?? await page.locator('[data-reference="action"]').boundingBox();
            check(box);
            clip = { x: Math.floor(box.x), y: Math.floor(box.y), width: Math.ceil(box.width), height: Math.ceil(box.height) };
            check(clip.x >= 0 && clip.y >= 0 && clip.width > 0 && clip.height > 0 && clip.width <= 256 && clip.height <= 96 && clip.x + clip.width <= snapshot.width && clip.y + clip.height <= snapshot.height);
            const bytes = await page.screenshot({ type: 'png', clip, animations: 'disabled', caret: 'hide', scale: 'css' });
            try {
                check(bytes.length <= 128 * 1024 && bytes.readUInt32BE(16) === clip.width && bytes.readUInt32BE(20) === clip.height);
                const codec = loader('playwright-core/lib/utilsBundle');
                raster = codec.PNG.sync.read(bytes);
                check(raster.width === clip.width && raster.height === clip.height && raster.data.length === clip.width * clip.height * 4);
            }
            finally {
                bytes.fill(0);
            }
        }
        return { context, values: snapshot.values, raster, clip };
    });
}
/** 仅访问固定参考；返回待签草案，不授予批准。 */
async function prepare(viewport, signal, pixels) {
    const r = await read('reference', original, viewport, signal, pixels);
    if (r.raster)
        r.values.push({ actualId: 'action', metric: 'pixel-difference', actual: 0 });
    const reference = { protocol: 'ui-fidelity-reference/v1', id: 'application-reference-' + viewport, revision: 'synthetic-reference-v1' + (r.raster ? ':' + hash(r.raster.data) : ''), kind: 'static-document', sourceId: 'builtin-application-reference', sourceDigest: hash(original), context: r.context,
        targets: ids.map(id => ({ component: id, actualId: id, mapping: 'reviewed-exact', rules: r.values.filter(v => v.actualId === id).map(v => ({ metric: v.metric, expected: v.actual, tolerance: 0, severity: 'major' })) })) };
    return { reference, original: Buffer.from(original), raster: r.raster, clip: r.clip };
}
export async function captureUiFidelityReference(viewport, signal = AbortSignal.timeout(20000), options = {}) {
    const { reference, original, raster } = await prepare(viewport, signal, options.pixels === true);
    raster?.data.fill(0);
    return { reference, original };
}
/** 紧闭输入范围：无 URL、HTML、脚本、选择器、图片或外部状态入口。 */
export async function captureUiFidelityLab(mode, viewport, runId, signal = AbortSignal.timeout(35000), options = {}) {
    check(mode === 'normal' || mode === 'fault' || mode === 'recovery');
    check(isValidAssetId('TestRun', runId));
    const ref = await prepare(viewport, signal, options.pixels === true);
    try {
        if (options.expectedReferenceDigest !== undefined)
            check(options.expectedReferenceDigest === digestUiFidelityReference(ref.reference, ref.original));
        const r = await read('actual', actual[mode], viewport, signal, options.pixels === true, ref.clip);
        try {
            let pixelSummary;
            if (ref.raster && r.raster && ref.clip) {
                const a = ref.raster.data, b = r.raster.data;
                check(a.length === b.length);
                let different = 0;
                let minX = ref.clip.width, minY = ref.clip.height, maxX = -1, maxY = -1;
                for (let i = 0; i < a.length; i += 4) {
                    if (a.readUInt32BE(i) === b.readUInt32BE(i))
                        continue;
                    different++;
                    const x = (i / 4) % ref.clip.width, y = Math.floor(i / 4 / ref.clip.width);
                    minX = Math.min(minX, x);
                    minY = Math.min(minY, y);
                    maxX = Math.max(maxX, x);
                    maxY = Math.max(maxY, y);
                }
                // 差异矩形使用裁剪区域内的局部 CSS 像素坐标；一致时无差异区域。
                const differenceBounds = different ? { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 } : null;
                pixelSummary = { component: 'action', clip: ref.clip, expectedDigest: hash(a), actualDigest: hash(b), different, differenceBounds };
                r.values.push({ actualId: 'action', metric: 'pixel-difference', actual: different });
            }
            const observation = { protocol: 'ui-fidelity-observation/v1', runId, context: r.context, values: r.values };
            const diagnostics = r.values.filter(v => ['overflow', 'truncation', 'occlusion', 'out-of-viewport', 'breakpoint'].includes(v.metric));
            return { reference: ref.reference, original: ref.original, observation, observationBytes: Buffer.from(canonicalJson(observation)), actualSourceDigest: hash(actual[mode]), diagnostics, networkRequests: 0, pixelSummary };
        }
        finally {
            r.raster?.data.fill(0);
        }
    }
    finally {
        ref.raster?.data.fill(0);
    }
}
/** 只渲染严格清单编译出的惰性文档；来源固定为原始清单，产物摘要绑定到版本。 */
export async function captureStaticUiContentReference(bytes, viewport, signal = AbortSignal.timeout(20000)) {
    check(Object.hasOwn(sizes, viewport));
    const { compileStaticUiContent } = await import('../../core/ui-reference/static-content.js');
    const original = Buffer.from(bytes), draft = compileStaticUiContent(original), size = sizes[viewport];
    return withFixedDocument(draft.document, signal, async (page, browser, _initial, boundary) => {
        await page.setViewportSize(size);
        await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
        const snap = await page.evaluate(() => {
            const w = globalThis;
            const nodes = Array.from(w.document.querySelectorAll('[data-component]')).map(e => {
                const r = e.getBoundingClientRect(), s = w.getComputedStyle(e);
                return { id: e.getAttribute('data-component'), x: r.x, y: r.y, width: r.width, height: r.height, color: s.getPropertyValue('color'), display: s.getPropertyValue('display') };
            });
            return { nodes, width: w.innerWidth, height: w.innerHeight, dpr: w.devicePixelRatio, scale: w.visualViewport.scale, language: w.document.documentElement.lang, scrollX: w.scrollX, scrollY: w.scrollY };
        });
        boundary();
        check(snap.width === size.width && snap.height === size.height && snap.dpr === 1 && snap.scale === 1 && snap.nodes.length === draft.componentIds.length);
        const reference = { protocol: 'ui-fidelity-reference/v1', id: 'static-content-' + viewport, revision: draft.documentDigest, kind: 'static-document', sourceId: 'static-ui-content-v1', sourceDigest: draft.originalDigest, context: { render: { ...size, dpr: snap.dpr, language: snap.language, state: 'ready', browser, dataRevision: draft.originalDigest, fontRevision: 'browser-default', motion: 'reduce', scrollX: snap.scrollX, scrollY: snap.scrollY }, theme: 'light', scale: snap.scale, page: 'static-content', scenario: 'ready' }, targets: snap.nodes.map((n, i) => {
                check(n.id && n.id === draft.componentIds[i]);
                return { component: n.id, actualId: n.id, mapping: 'unmapped', rules: ['x', 'y', 'width', 'height', 'color', 'display'].map(metric => ({ metric, expected: n[metric], tolerance: 0, severity: 'major' })) };
            }) };
        return { reference, original, documentDigest: draft.documentDigest, referenceDigest: digestUiFidelityReference(reference, original), status: 'draft', networkRequests: 0 };
    });
}
