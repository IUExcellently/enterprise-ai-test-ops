import {createHash} from 'node:crypto';
const script="document.querySelector('select').addEventListener('change',e=>{const slot=document.querySelector('section');slot.replaceChildren();if(e.target.value==='onsite'){const label=document.createElement('label');label.textContent='座位备注';const input=document.createElement('textarea');input.required=true;input.maxLength=12;label.append(input);slot.append(label)}})";
export const bookingFormBytes=()=>Buffer.from('<!doctype html><html lang="zh"><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'sha256-'+createHash('sha256').update(script).digest('base64')+'\'; form-action \'none\'; base-uri \'none\'"><main><h1>合成预约</h1><details><summary>会议预约</summary><label>预约名<input type="text" required maxlength="8"></label><label>参与方式<select><option value="remote">远程</option><option value="onsite">到场</option></select></label><section></section><label><input type="radio" name="time">上午</label><label><input type="radio" name="time">下午</label><label>席位数<input type="number" min="1" max="4"></label><label>资源<select multiple><option>白板</option><option>投影</option></select></label></details></main><script>'+script+'</script>');
export const nativePolicies={
  'workorder-form':{'工单甲':[],'加急':[],'说明':['合成说明'],'件数':[],'日期':[]},
  'booking-form':{'会议预约':[],'预约名':['合成预约'],'参与方式':['远程','到场'],'座位备注':['合成备注'],'上午':[],'下午':[],'席位数':['2'],'资源':[]},
} as const;
export type NativeTarget=keyof typeof nativePolicies;
