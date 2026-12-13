// 工程夹具：按操作和有限输入登记响应，不接受远程目标，不产生正式运行或采证许可。
import { runBoundReadWorkflow, type ReadWorkflow, type RegisteredReadOperation } from './bound-read-workflow.js';

type Atom = string | number | boolean;
export interface RegisteredFixtureRow {
  readonly operation: string;
  readonly argument: Atom | null;
  readonly status: number;
  readonly values: Readonly<Record<string, Atom>>;
}
const reject = (): never => { throw new Error('只读合成夹具的登记行与操作契约不一致'); };
const key = (operation: string, argument: Atom | null) => JSON.stringify([operation, argument]);
const object = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);

/** 同一组预期断言可以对不同独立数据集运行；只有登记的有限输入才能取到响应。 */
export function compileRegisteredFixtureResponses(
  catalog: readonly RegisteredReadOperation[], rows: readonly RegisteredFixtureRow[],
) {
  if (!Array.isArray(catalog) || !catalog.length || catalog.length > 32 ||
      !Array.isArray(rows) || !rows.length || rows.length > 256) return reject();
  const operations = new Map<string, RegisteredReadOperation>((catalog as readonly RegisteredReadOperation[]).map(op => [op.id, op]));
  const responses = new Map<string, { status: number; body: Record<string, unknown> }>();
  for (const row of rows as readonly RegisteredFixtureRow[]) {
    if (!object(row) || Object.keys(row).length !== 4 ||
        !['operation','argument','status','values'].every(k => Object.hasOwn(row,k))) return reject();
    const op = operations.get(row.operation);
    if (!op || (op.input === null ? row.argument !== null : row.argument === null || !op.input.values.includes(row.argument)) ||
        !Number.isInteger(row.status) || row.status < 200 || row.status > 599 || !object(row.values)) return reject();
    const id = key(row.operation, row.argument);
    const pointers = Object.keys(op.fields);
    if (responses.has(id) || pointers.length > 32 || Object.keys(row.values).length !== pointers.length) return reject();
    const body: Record<string,unknown> = Object.create(null) as Record<string,unknown>;
    for (const p of pointers) {
      if (!/^(?:\/[A-Za-z][A-Za-z0-9_]{0,30}){1,4}$/.test(p) || !Object.hasOwn(row.values,p)) return reject();
      const value = row.values[p];
      if (value === undefined || !op.fields[p]!.values.includes(value)) return reject();
      const parts = p.slice(1).split('/');
      if (parts.some(part => ['constructor','prototype','__proto__'].includes(part))) return reject();
      let node = body;
      for (const part of parts.slice(0,-1)) {
        if (!Object.hasOwn(node,part)) node[part] = Object.create(null);
        const child = node[part];
        if (!object(child)) return reject();
        node = child;
      }
      const last = parts.at(-1)!;
      if (Object.hasOwn(node,last)) return reject();
      node[last] = value;
    }
    responses.set(id, {status:row.status,body});
  }
  // 缺行表示夹具不完整，不伪造成 404 或有效业务失败；预检先于任何调度。
  for (const op of operations.values()) {
    const args = op.input === null ? [null] : op.input.values;
    if (args.length > 32 || args.some(arg => !responses.has(key(op.id,arg)))) return reject();
  }
  return (operation:string, argument:Atom|null) => structuredClone(responses.get(key(operation,argument)) ?? reject());
}

export async function runRegisteredFixtureRead(
  plan: ReadWorkflow, catalog: readonly RegisteredReadOperation[], rows: readonly RegisteredFixtureRow[],
) {
  const respond = compileRegisteredFixtureResponses(catalog,rows);
  return runBoundReadWorkflow(plan,catalog,(op,arg)=>Promise.resolve(respond(op,arg)));
}
