// 项目约束而非通用 HTTP 解析器：仅支持明确列出的配置组合，其他输入不予判定。
export function evaluateDefensiveCachePolicy(classification, cacheControl) {
    const base = { scope: 'synthetic-cache-configuration', formalExecution: 'not-run', formalEvidence: false };
    const result = (verdict, reason) => ({ ...base, verdict, reason });
    if (!['sensitive', 'personal', 'public'].includes(String(typeof classification === 'string' ? classification : '')))
        return result('indeterminate', 'unknown-classification');
    if (typeof cacheControl !== 'string' || cacheControl.length > 256 || /[^\x20-\x7e]/u.test(cacheControl))
        return result('indeterminate', 'invalid-header');
    const tokens = cacheControl.toLowerCase().split(',').map(x => x.trim());
    const names = tokens.map(t => t.split('=')[0]);
    if (new Set(names).size !== names.length || tokens.some(t => !(/^(no-store|no-cache|private|public|max-age=(0|[1-9][0-9]{0,8}))$/u.test(t))))
        return result('indeterminate', 'unsupported-directives');
    if ((tokens.includes('private') && tokens.includes('public')) ||
        (tokens.includes('no-store') && tokens.some(t => t === 'public' || t.startsWith('max-age='))))
        return result('violates', 'conflicting-policy');
    if (tokens.includes('no-store'))
        return result('conforms', 'storage-disabled');
    if (classification === 'sensitive')
        return result('violates', 'no-store-required');
    if (classification === 'personal' && !tokens.includes('private'))
        return result('violates', 'private-required');
    return result('conforms', 'within-supported-policy');
}
