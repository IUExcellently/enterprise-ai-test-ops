import { spawnSync } from 'node:child_process';
import { mkdtempSync,rmSync,writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect,it } from 'vitest';

it('真实 Web CLI 对多路由草案只生成预审；旧格式无范围文件时拒绝',()=>{
  const root=mkdtempSync(join(tmpdir(),'testops-web-scenario-'));
  try{
    const b=fileURLToPath(new URL('../../../bin/testops.js',import.meta.url)),plan=join(root,'plan.json'),scope=join(root,'scope.json');
    writeFileSync(plan,JSON.stringify({scenarioVersion:1,steps:[{op:'navigate',path:'/list'},
      {op:'expect-no-horizontal-overflow',toleranceCssPx:0}]}));
    writeFileSync(scope,JSON.stringify({scopeVersion:1,routes:[{method:'GET',path:'/list',redirect:null}]}));
    const args=[plan,'--target','http://127.0.0.1:43971/list','--viewport','375x900','--json'];
    // 无任何页服务或网络权限仍成功，说明该入口只审阅所给字节。
    const review=spawnSync(process.execPath,[b,'web-plan-review',...args,'--scenario-scope',scope],{encoding:'utf8'});
    expect(review.status,review.stderr).toBe(0);
    expect(JSON.parse(review.stdout)).toMatchObject({executed:false,browserStarted:false,executionAuthorized:false,
      operations:[{op:'navigate'},{op:'expect-no-horizontal-overflow'}]});
    const legacy=spawnSync(process.execPath,[b,'web-plan-review',...args],{encoding:'utf8'});
    expect(legacy.status).toBe(1);
    expect(JSON.parse(legacy.stdout)).toMatchObject({executed:false,browserStarted:false,authorization:'not-granted'});
  }finally{rmSync(root,{recursive:true,force:true});}
});
