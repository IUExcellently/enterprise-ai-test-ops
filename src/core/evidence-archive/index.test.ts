import { describe, expect, it } from 'vitest';
import { archiveFingerprint, assessArchiveFacts } from './index.js';

const hash = 'sha256:' + 'a'.repeat(64);
const a = { path: 'files/a.png', size: 0, digest: hash };
const b = { ...a, path: 'source.json', size: 12 };
const doc = { version: 1, runId: 'run-' + '0'.repeat(26), sourceDigest: hash, entries: [a, b] };
const bytes = (v: unknown) => Buffer.from(JSON.stringify(v));
const raw = bytes(doc), expected = archiveFingerprint(raw);

describe('合成归档清单纯规则', () => {
  it('顺序无关，独立快照缺失不算成功', () => {
    expect(archiveFingerprint(bytes({ ...doc, entries: [b, a] }))).toBe(expected);
    expect(assessArchiveFacts(raw, expected, [b, a])).toBe('matched');
    expect(assessArchiveFacts(raw, null, [a, b])).toBe('unknown');
    expect(assessArchiveFacts(raw, expected, null)).toBe('unknown');
  });
  it('独立摘要、实测字节数、实测内容或完整集合不符即拒绝', () => {
    for (const inventory of [[a], [a, b, { ...a, path: 'extra' }], [a, { ...b, size: 13 }],
      [a, { ...b, digest: hash.replaceAll('a', 'b') }], [a, a]]) expect(assessArchiveFacts(raw, expected, inventory)).toBe('rejected');
    expect(assessArchiveFacts(bytes({ ...doc, sourceDigest: 'sha256:' + 'b'.repeat(64) }), expected, [a, b])).toBe('rejected');
  });
  it('拒绝歧义、文件目录碰撞、非法摘要与容量', () => {
    for (const path of ['../x', '/x', 'a\\b', 'C:x', 'aux.log', 'x.', 'a//b', 'x\n', 'FILES/a.png', 'files', 'files/a.png/z', 'Files/b']) {
      expect(() => archiveFingerprint(bytes({ ...doc, entries: [a, { ...b, path }] }))).toThrow();
    }
    for (const patch of [{ size: -1 }, { size: 1.5 }, { size: 2 ** 26 }, { digest: hash.toUpperCase() }]) {
      expect(() => archiveFingerprint(bytes({ ...doc, entries: [{ ...a, ...patch }] }))).toThrow();
    }
    expect(() => archiveFingerprint(Buffer.from(raw.toString().replace('{', '{"version":1,')))).toThrow();
    expect(() => archiveFingerprint(Buffer.alloc(131073))).toThrow();
  });
});

it('v2 只接受绑定到本次运行的清单，版本例外不扩散到其它路径及 v1', () => {
  const run = {...a,path:doc.runId+'.json'}, snap = {...b,path:'snapshot/req-login@1.yaml'};
  const v2 = {...doc,version:2,entries:[run,snap]}, fp = archiveFingerprint(bytes(v2));
  expect(assessArchiveFacts(bytes(v2),fp,[snap,run])).toBe('matched');
  expect(()=>archiveFingerprint(bytes({...v2,version:1}))).toThrow();
  expect(()=>archiveFingerprint(bytes({...v2,sourceDigest:'sha256:'+'b'.repeat(64)}))).toThrow();
  for (const path of ['run.json','run-'+'1'.repeat(26)+'.json','snapshot/req-login@01.yaml','snapshot/unknown@1.yaml',
    'snapshot/req-login@1.txt','snapshot/req-login@1.yaml/other','web-scenario-binding.txt','artifacts/exe-'+'0'.repeat(26)+'/a@1.png']) {
    expect(()=>archiveFingerprint(bytes({...v2,entries:[run,{...snap,path}]}))).toThrow();
  }
});

it('v2 绑定头与受限旁车双向必需；通用 v1 不接受新头',()=>{
  const run={...a,path:doc.runId+'.json'}, side={...a,path:'web-scenario-binding.txt',size:120};
  const v2={...doc,version:2,bindingDigest:hash,entries:[run,side]};
  const fp=archiveFingerprint(bytes(v2));
  expect(assessArchiveFacts(bytes(v2),fp,[side,run])).toBe('matched');
  for(const patch of [{version:1},{entries:[run]},{bindingDigest:'sha256:'+'b'.repeat(64)},
    {entries:[run,{...side,size:2049}]},{entries:[run,{...side,path:'other-binding.txt'}]}])
    expect(()=>archiveFingerprint(bytes({...v2,...patch}))).toThrow();
});
