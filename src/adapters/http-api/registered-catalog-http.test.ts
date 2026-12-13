import { describe,expect,it } from 'vitest';
import { courseCatalogBytes } from './course-catalog.js';
import { prepareRegisteredCatalog } from './registered-catalog-http.js';

type Fixture={catalog:Record<string,unknown>[];rows:{values:Record<string,unknown>}[]};
describe('登记目录的无网络准入',()=>{
  it('冻结课程步骤、摘要与断言数',()=>{
    expect(prepareRegisteredCatalog(courseCatalogBytes())).toMatchObject({id:'course-catalog',maxRequests:2,
      stepIds:['list','detail'],
      stepExpectations:[{id:'list',assertions:2},{id:'detail',assertions:2}]});
  });
  it('不接受指定地址、额外方法与缺失数据行',()=>{
    const data=JSON.parse(courseCatalogBytes().toString()) as Fixture;
    for(const d of [{...data,url:'local'},{...data,catalog:[{...data.catalog[0],method:'GET'},data.catalog[1]]},
      {...data,rows:data.rows.slice(0,1)},{...data,rows:[data.rows[0],{...data.rows[1],status:302}]}]){
      expect(()=>prepareRegisteredCatalog(Buffer.from(JSON.stringify(d)))).toThrow();
    }
  });
  it('预期值不改变服务端数据；不符合有限值域的行不准入',()=>{
    const data=JSON.parse(courseCatalogBytes().toString()) as Fixture;
    data.rows[1]!.values['/enrollable']=false;
    expect(prepareRegisteredCatalog(Buffer.from(JSON.stringify(data))).digest).not.toBe(prepareRegisteredCatalog(courseCatalogBytes()).digest);
    data.rows[1]!.values['/enrollable']='true';
    expect(()=>prepareRegisteredCatalog(Buffer.from(JSON.stringify(data)))).toThrow();
  });
});
