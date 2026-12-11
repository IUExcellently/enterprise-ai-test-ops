// 离线审查宿主实际对探索模型暴露的工具清单，不接受原始工具参数或启动命令。
import { preflightChromeExplorationArtifact } from './offline.js';
const expected = ['observe_structure', 'inspect_control', 'propose_navigation'];
const base = { connected: false, started: false, executable: false, authorization: 'none', formal: false };
/** 审核方独立提供包 pin。工具清单是外部声明；即使完全吻合也不能证明运行期权限收敛。 */
export function inspectChromeMcpBridge(pin, proposal, archive, inventory) {
    const artifact = preflightChromeExplorationArtifact(pin, proposal, archive);
    const blocked = (reason) => ({ ...base, status: 'blocked', reason, artifact });
    if (!inventory || typeof inventory !== 'object' || Array.isArray(inventory) ||
        Reflect.ownKeys(inventory).length !== 3)
        return blocked('invalid-inventory');
    const props = Object.getOwnPropertyDescriptors(inventory);
    if (!['version', 'exposure', 'tools'].every(k => props[k]?.enumerable && 'value' in props[k]))
        return blocked('invalid-inventory');
    const { version, exposure, tools } = inventory;
    if (version !== 1 || !Array.isArray(tools) || tools.length > 64 || Object.keys(tools).length !== tools.length)
        return blocked('invalid-inventory');
    if (exposure !== 'mediated')
        return blocked('no-mediated-boundary');
    const names = new Set();
    for (let i = 0; i < tools.length; i++) {
        const p = Object.getOwnPropertyDescriptor(tools, i);
        if (!p || !('value' in p) || typeof p.value !== 'string' || !expected.some(n => n === p.value))
            return blocked('unexpected-tool');
        if (names.has(p.value))
            return blocked('duplicate-tool');
        names.add(p.value);
    }
    if (!expected.every(n => names.has(n)))
        return blocked('incomplete-surface');
    return { ...base, status: 'pending-runtime-verification', reason: 'declared-surface-only', artifact,
        requiredRuntimeChecks: ['independent-dedicated-session', 'no-direct-host-tools', 'actual-network-enforcement', 'permission-per-operation', 'cleanup'] };
}
