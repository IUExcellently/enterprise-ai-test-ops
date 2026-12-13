import { describe, expect, it } from 'vitest';
import { reviewOfflineAssetPolicy } from './asset-policy-audit.js';
const bytes = (v: unknown) => Buffer.from(JSON.stringify(v));
const lock = bytes({lockfileVersion:3,packages:{'':{},'node_modules/private-sample':{
  version:'1.2.3',license:'MIT',integrity:'sha512-'+Buffer.alloc(64).toString('base64'),resolved:'sensitive-local-reference'
},'node_modules/other':{},'node_modules/linked':{link:true}}});
const policy = bytes({version:1,controls:{uploadByteLimit:2048, downloadExpirySeconds:0, privateStorage:false}});
describe('离线依赖与文件策略声明审查', () => {
  it('只输出汇总，关联原始字节，未检查的安全属性不授予通过', () => {
    const report = reviewOfflineAssetPolicy(lock,policy);
    expect(report.inventory).toEqual({thirdPartyRecords:2,localOrLinkedRecords:1,missingExactVersion:1,missingStrongIntegrity:1,missingLicenseDeclaration:1});
    expect(JSON.stringify(report)).not.toMatch(/sensitive-local-reference|private-sample/);
    expect(report.fileControls).toContainEqual({control:'uploadByteLimit',status:'declared'});
    expect(report.fileControls).toContainEqual({control:'downloadExpirySeconds',status:'needs-review'});
    expect(report.fileControls).toContainEqual({control:'downloadOwnershipCheck',status:'unknown'});
    expect(report.formalEvidence).toBe(false);
    expect(reviewOfflineAssetPolicy(lock,Buffer.concat([policy,Buffer.from(' ')])).policyDigest).not.toBe(report.policyDigest);
  });
  it.each([Buffer.from('{"version":1,"controls":{},"controls":{}}'), bytes({version:1,controls:{extra:true}}),
    bytes({version:1,controls:{uploadByteLimit:-1}}),bytes({version:1,controls:{privateStorage:1}}),Buffer.alloc(4097)])('拒绝非契约输入', bad => expect(() => reviewOfflineAssetPolicy(lock,bad)).toThrow());
  it('拒绝不支持的锁文件，不处理依赖脚本', () => {
    expect(() => reviewOfflineAssetPolicy(bytes({lockfileVersion:2,packages:{}}),policy)).toThrow();
  });
});
