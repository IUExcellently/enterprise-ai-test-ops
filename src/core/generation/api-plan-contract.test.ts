import { readFileSync } from 'node:fs';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { describe, expect, it } from 'vitest';
import { reviewApiPlan } from './api-plan.js';

const file = new URL('../../../contracts/api-plan.schema.json',import.meta.url);
const schema = JSON.parse(readFileSync(file,'utf8')) as { $id: string };
const validate = new Ajv2020({strict:true}).compile(schema);
const step = {id:'Check1',path:'/a-b/test_1',expect:{status:200}};
const plan = {version:1,target:'http://127.0.0.1:1024/',steps:[step]};
const withStep = (patch:Record<string,unknown>) => ({...plan,steps:[{...step,...patch}]});
const scalar = (value:unknown) => withStep({expect:{status:200,json:{field:'available',value}}});
const wire = (value: unknown) => Buffer.from(JSON.stringify(value));
const sizes = (n:number) => Array.from({length:n},(_,i)=>({...step,id:'s'+i}));

describe('公开 API 计划 v1：纯内存契约对照，不发送请求',()=>{
  it('固定离线版本标识',()=>expect(schema.$id).toBe('urn:ai-testops:contract:api-plan:1'));

  it('OpenSpec 所附会议室示例同时符合 Schema 与预览契约',()=>{
    const bytes = readFileSync(new URL('../../../openspec/changes/archive/2026-12-10-add-declarative-api-plans/rooms-example.json',import.meta.url));
    const value:unknown = JSON.parse(bytes.toString('utf8'));
    expect(validate(value)).toBe(true);
    expect(reviewApiPlan(bytes).plan.version).toBe(1);
  });

  const cases: [string, unknown, boolean][] = [
    ['最小计划',plan,true],['仅根路径',withStep({path:'/'}),true],
    ['版本不接受字符串',{...plan,version:'1'},false],['未知版本',{...plan,version:2},false],
    ['拒绝计划扩展',{...plan,note:'x'},false],['拒绝显式方法',withStep({method:'GET'}),false],
    ['步骤下限',{...plan,steps:[]},false],['最多十六步',{...plan,steps:sizes(16)},true],
    ['拒绝十七步',{...plan,steps:sizes(17)},false],
    ['合法标识长度',withStep({id:'A'.repeat(64)}),true],['标识过长',withStep({id:'A'.repeat(65)}),false],
    ['保留标识',withStep({id:'constructor'}),false],['不可数字开头',withStep({id:'1a'}),false],
    ['合法分段上限',withStep({path:'/'+ 'a'.repeat(64)}),true],['拒绝超长分段',withStep({path:'/'+ 'a'.repeat(65)}),false],
    ['拒绝查询',withStep({path:'/rooms?x=1'}),false],['状态下限',withStep({expect:{status:100}}),true],
    ['状态上限',withStep({expect:{status:599}}),true],['拒绝非整数',withStep({expect:{status:200.5}}),false],
    ['拒绝未知断言字段',withStep({expect:{status:200,other:true}}),false],
    ['拒绝数组断言',scalar([1]),false],['拒绝对象断言',scalar({a:1}),false],
    ['允许小数',scalar(0.25),true],['允许负数安全界',scalar(-Number.MAX_SAFE_INTEGER),true],
    ['拒绝越界数',scalar(Number.MAX_SAFE_INTEGER+1),false],['允许空值',scalar(null),true],['允许布尔',scalar(true),true],
    ['ASCII 字节上限',scalar('a'.repeat(512)),true],['ASCII 超限',scalar('a'.repeat(513)),false],
    ['UTF-8 字节上限',scalar('😀'.repeat(128)),true],
    ['动态地址不可用',{...plan,target:'http://localhost:8080/'},false],
    ['非根地址',{...plan,target:'http://127.0.0.1:8080/api'},false],
    ['端口前导零',{...plan,target:'http://127.0.0.1:01024/'},false],
  ];
  for (const port of [1023,1024,1029,1099,1100,9999,10000,59999,60000,64999,65000,65499,65500,65529,65530,65535,65536,99999])
    cases.push(['端口 '+port,{...plan,target:'http://127.0.0.1:'+port+'/'},port>=1024 && port<=65535]);
  it.each(cases)('%s',(_name,input,ok)=>{
    expect(validate(input)).toBe(ok);
    if(ok) expect(()=>reviewApiPlan(wire(input))).not.toThrow();
    else expect(()=>reviewApiPlan(wire(input))).toThrow();
  });

  it('对象级结构检查不能替代原始字节和跨步骤约束',()=>{
    const ordinary = JSON.stringify(plan);
    const duplicateKey = Buffer.from(ordinary.replace('"version":1','"version":1,"version":1'));
    const duplicateIds = wire({...plan,steps:[step,{...step,path:'/another'}]});
    const overBytes = wire(scalar('😀'.repeat(129)));
    const padded = Buffer.from(ordinary.padEnd(16_385,' '));
    for (const raw of [duplicateKey,duplicateIds,overBytes,padded]) {
      const parsed:unknown=JSON.parse(raw.toString('utf8'));
      expect(validate(parsed)).toBe(true);
      expect(()=>reviewApiPlan(raw)).toThrow();
    }
    expect(()=>reviewApiPlan(Buffer.concat([Buffer.from([0xef,0xbb,0xbf]),wire(plan)]))).toThrow();
    expect(()=>reviewApiPlan(Buffer.from(ordinary.padEnd(16_384,' ')))).not.toThrow();
  });
});
