import {createHash} from 'node:crypto';
export type DispatchMode='normal'|'fault'|'recovery';
/** 同一发布资产中的封闭资料。故障版只移除 required；恢复版与正常版字节相同。 */
export function dispatchFixtureBytes(mode:DispatchMode):Buffer {
  if(!['normal','fault','recovery'].includes(mode))throw Error('dispatch-fixture-mode');
  const script="document.querySelector('select').onchange=e=>{const show=e.target.selectedIndex===1;document.querySelector('section').hidden=!show;document.querySelector('input').required="+(mode==='fault'?'false':'show')+";};";
  const csp="default-src 'none'; script-src 'sha256-"+createHash('sha256').update(script).digest('base64')+"'; base-uri 'none'; form-action 'none'; connect-src 'none'";
  return Buffer.from('<!doctype html><meta charset=utf-8><meta http-equiv="Content-Security-Policy" content="'+csp+'"><label for="kind">交接方式</label><select id="kind"><option>自取</option><option>配送</option></select><section hidden><label for="addr">配送地点</label><input id="addr"></section><script>'+script+'</script>');
}
