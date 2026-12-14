import { withFixedDocument } from '../playwright/synthetic-fixed-document.js';
import { analyzeRuntimeStructure } from './index.js';
// 仅用于现有禁网工程夹具。内存中完整树仅限下方固定页面，不开放业务页或宿主传参。
// 样式提示只表示自身有可见布局，不能证明无遮挡、可点击或业务正确。
export async function probeFixedRuntimeStructure() {
    if (arguments.length || process.env.TESTOPS_RUNTIME_HINTS_FIXTURE !== '1')
        throw Error('runtime-fixture-disabled');
    const html = Buffer.from(`<button>Go</button><input><script>
    const b=document.querySelector('button'),i=document.querySelector('input');
    b.addEventListener('click',()=>{});b.addEventListener('mouseenter',()=>{});
    for(const type of ['blur','input','change'])i.addEventListener(type,()=>{});
  </script>`);
    return withFixedDocument(html, AbortSignal.timeout(12000), async (page, _version, _viewport, boundary) => {
        boundary();
        const session = await page.context().newCDPSession(page);
        try {
            const { root } = await session.send('DOM.getDocument', { depth: -1 });
            const { object } = await session.send('DOM.resolveNode', { nodeId: root.nodeId });
            if (!object.objectId)
                throw Error('missing-document');
            const [{ listeners }, { nodes }, layout] = await Promise.all([
                session.send('DOMDebugger.getEventListeners', { objectId: object.objectId, depth: -1, pierce: false }),
                session.send('Accessibility.getFullAXTree', {}),
                session.send('DOMSnapshot.captureSnapshot', { computedStyles: ['visibility', 'opacity'] })
            ]);
            const doc = layout.documents[0];
            if (!doc || layout.documents.length !== 1)
                throw Error('unexpected-frame');
            const painted = new Set();
            for (const [i, index] of doc.layout.nodeIndex.entries()) {
                const id = doc.nodes.backendNodeId?.[index], bounds = doc.layout.bounds[i], styles = doc.layout.styles[i];
                if (id && bounds && styles && (bounds[2] ?? 0) > 0 && (bounds[3] ?? 0) > 0 &&
                    layout.strings[styles[0] ?? -1] === 'visible' && Number(layout.strings[styles[1] ?? -1]) > 0)
                    painted.add(id);
            }
            const body = root.children?.find(n => n.nodeName === 'HTML')?.children?.find(n => n.nodeName === 'BODY');
            const controls = body?.children?.filter(n => ['BUTTON', 'INPUT'].includes(n.nodeName)).map(n => ({
                node: n.backendNodeId, tag: n.localName, role: nodes.find(ax => ax.backendDOMNodeId === n.backendNodeId)?.role?.value,
                visible: painted.has(n.backendNodeId), enabled: !n.attributes?.includes('disabled'), listeners: listeners.filter(l => l.backendNodeId === n.backendNodeId).map(l => l.type)
            }));
            boundary();
            return analyzeRuntimeStructure({ version: 1, controls, resources: [], sourceMapCount: 0 });
        }
        finally {
            await session.detach();
        }
    });
}
