// 独立合成业务数据；执行器不按课程、会议室或工单名称分支。
export function courseCatalogBytes() {
    return Buffer.from(JSON.stringify({
        version: 1, id: 'course-catalog',
        catalog: [
            { id: 'courses', input: null, fields: { '/courseId': { values: ['c1'] } } },
            { id: 'course', input: { values: ['c1'] }, fields: { '/enrollable': { values: [true, false] } } },
        ],
        plan: { id: 'course-review', steps: [
                { id: 'list', operation: 'courses', needs: [], argument: null, expectStatus: 200, assertions: [{ pointer: '/courseId', equals: 'c1' }] },
                { id: 'detail', operation: 'course', needs: ['list'], argument: { from: 'list', pointer: '/courseId' }, expectStatus: 200, assertions: [{ pointer: '/enrollable', equals: true }] },
            ] },
        rows: [
            { operation: 'courses', argument: null, status: 200, values: { '/courseId': 'c1' } },
            { operation: 'course', argument: 'c1', status: 200, values: { '/enrollable': true } },
        ],
    }));
}
