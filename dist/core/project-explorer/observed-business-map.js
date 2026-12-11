function fail() { throw Error('project-business-map-rejected'); }
function data(v, keys) {
    if (!v || typeof v !== 'object' || Array.isArray(v) || Object.keys(v).sort().join(',') !== keys)
        return fail();
    return v;
}
function id(v) {
    return typeof v === 'string' && /^[a-z][a-z0-9-]{0,47}$/u.test(v) ? v : fail();
}
/** 把宿主的业务归类绑定到已核对的状态节点；归类仍是声明，不推断整个项目覆盖率。 */
export function prepareObservedBusinessMap(checkpoint, artifactId, input) {
    if (!/^sha256:[a-f0-9]{64}$/u.test(artifactId))
        return fail();
    const body = data(input, 'features,version');
    if (body.version !== 1 || !Array.isArray(body.features) || body.features.length > 48)
        return fail();
    const stateById = new Map(checkpoint.states.map(s => [s.stateId, s]));
    const seen = new Set(), covered = new Set();
    const features = body.features.map(raw => {
        const f = data(raw, 'anchors,featureId,moduleId');
        const featureId = id(f.featureId), moduleId = id(f.moduleId);
        if (seen.has(featureId) || !Array.isArray(f.anchors) || f.anchors.length < 1 || f.anchors.length > 16)
            return fail();
        seen.add(featureId);
        const unique = new Set();
        const anchors = f.anchors.map(a => {
            const ref = data(a, 'controlId,stateId');
            if (typeof ref.stateId !== 'string' || typeof ref.controlId !== 'string')
                return fail();
            const state = stateById.get(ref.stateId);
            const key = ref.stateId + '/' + ref.controlId;
            if (!state || !state.controls.includes(ref.controlId) || unique.has(key))
                return fail();
            unique.add(key);
            covered.add(state.stateId);
            return { stateId: state.stateId, controlId: ref.controlId, routeId: state.routeId,
                locator: 'state:' + state.stateId, sourceDigest: artifactId, basis: 'unattested-observation' };
        });
        return { featureId, moduleId, anchors, businessMeaning: 'host-classification-not-confirmed',
            expectation: 'unknown', approval: 'not-granted' };
    });
    return { version: 1, sourceDigest: artifactId, features,
        observedStates: stateById.size, mappedStates: covered.size,
        unmappedObservedStates: checkpoint.states.filter(s => !covered.has(s.stateId)).map(s => s.stateId),
        totalSystemCoverage: 'unknown', readyForFormalExecution: false, executed: 0, passed: 0 };
}
