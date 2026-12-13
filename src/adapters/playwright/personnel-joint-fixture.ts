import {createHash} from 'node:crypto';
import {isJointPersonnelMode,type JointPersonnelMode} from '../../core/ui-reference/personnel-scenario.js';

const css='*{box-sizing:border-box}body{margin:12px}main label{display:block}input[type=search]{appearance:none;width:240px;height:40px;padding:4px 14px 4px 10px;font:16px Arial}main ul{width:360px;height:112px;padding:0 16px 0 24px;font:15px Arial;margin:8px 0}@media(max-width:1024px){input[type=search]{width:208px}main ul{width:320px}}@media(max-width:600px){input[type=search]{width:176px}main ul{width:280px}}';
const correct="const box=document.querySelector('input');box.addEventListener('input',()=>{for(const li of document.querySelectorAll('li'))li.hidden=!li.textContent.includes(box.value);});";
const broken="const box=document.querySelector('input');box.addEventListener('input',()=>{for(const li of document.querySelectorAll('li'))li.hidden=false;});";
const h=(s:string|Buffer,format:'hex'|'base64')=>createHash('sha256').update(s).digest(format);
function source(mode:JointPersonnelMode){
  const code=mode==='joint-business-fault'||mode==='joint-double-fault'?broken:correct;
  const style=css+(mode==='joint-ui-fault'||mode==='joint-double-fault'?'input[type=search]{padding-left:22px}main ul{font-size:19px}':'');
  // 恢复版修订标记仅为区分字节；不向通用执行器提供场景答案。
  const rev=mode==='joint-recovery'?'2':'1';
  return Buffer.from(`<!doctype html><html lang="zh"><meta charset="utf-8"><meta name="fixture-revision" content="${rev}"><meta http-equiv="Content-Security-Policy" content="default-src 'none';script-src 'sha256-${h(code,'base64')}';style-src 'sha256-${h(style,'base64')}';form-action 'none';base-uri 'none';connect-src 'none'"><style>${style}</style><title>人员目录</title><main><label>人员查询<input type="search" autocomplete="off"></label><ul aria-label="查询结果"><li>合成甲</li><li>合成乙</li><li>合成丙</li></ul></main><script>${code}</script></html>`);
}
// 独立固化的五份原始目标字节；任何修改须作为新版本审核。
const pins:Readonly<Record<JointPersonnelMode,string>>={
  "joint-normal": "22bd8844b34030f99f64d14859b4adf45287772baab4312d9fdd42c47904c96c",
  "joint-business-fault": "e9b54954209ab9fcf4b2e1d33e54895231883aa92e7d3ac6b5005e50de22b10f",
  "joint-ui-fault": "436527e273c2c95e264c7b6f5ecd50af05b4628aefdeb0576d969e5dfc73b386",
  "joint-double-fault": "b1c728ed8e6d828354c817a4ea3fb62a5dd199ea6ab4d743786eefa75da863ac",
  "joint-recovery": "2a91f3bfa0be9e74a185983116760febe365926554b0d93718890624b101465b"
};
export function ownedPersonnelScenarioBytes(mode:JointPersonnelMode){
  if(!isJointPersonnelMode(mode))throw Error('unknown-owned-personnel-scenario');
  const bytes=source(mode);
  if(h(bytes,'hex')!==pins[mode])throw Error('owned-personnel-scenario-drift');
  return bytes;
}
