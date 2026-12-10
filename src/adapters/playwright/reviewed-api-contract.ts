// 合成预约观测协议：允许输出有限个结构化字段，不接受页面、响应或脚本给出的描述文字。
export const MAX_REQUESTS = 32;
export const MAX_ASSERTIONS = 160;
export const REASONS = ['ok','assertion','source','target','network','shape','response-limit','count-limit','script','no-observations','child'] as const;
export type Reason = typeof REASONS[number];
export interface RequestFact {
  method:'GET'|'POST'|'DELETE'; route:'availability'|'bookings'|'booking';
  status:number; remaining:number|null; qty:number|null; durationMs:number;
}
export interface AssertionFact {
  kind:'equal'|'match'; request:number; passed:boolean; actual:number|null; expected:number|null;
}
export interface BookingReceipt {
  version:1; scriptSHA256:string; outcome:'passed'|'assertion-failed'|'incomplete'; reason:Reason;
  requests:RequestFact[]; assertions:AssertionFact[];
}
export function emptyReceipt(scriptSHA256:string,reason:Reason):BookingReceipt {
  return {version:1,scriptSHA256,outcome:'incomplete',reason,requests:[],assertions:[]};
}
export function bookingOrigin(s:string) {
  if (!/^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}\/?$/.test(s)) throw new Error('target');
  const origin=new URL(s).origin;
  if (origin!==s.replace(/\/$/,'')) throw new Error('target');
  return origin;
}
export function safeNumber(x:unknown):number|null {
  return typeof x==='number' && [0,1,2,3,200,201,204,400,404,409,413,422].includes(x)?x:null;
}
const obj=(x:unknown):x is Record<string,unknown>=>typeof x==='object' && x!==null && !Array.isArray(x);
const keys=(x:Record<string,unknown>,ks:string[])=>Object.keys(x).length===ks.length && ks.every(k=>Object.hasOwn(x,k));
const integer=(x:unknown,low:number,high:number):x is number=>typeof x==='number' && Number.isInteger(x)&&x>=low&&x<=high;
export function validReceipt(x:unknown,sha:string):x is BookingReceipt {
  if(!obj(x)||!keys(x,['version','scriptSHA256','outcome','reason','requests','assertions'])||x.version!==1||x.scriptSHA256!==sha||
    !REASONS.some(r=>r===x.reason)||!Array.isArray(x.requests)||!Array.isArray(x.assertions)||x.requests.length>MAX_REQUESTS||x.assertions.length>MAX_ASSERTIONS)return false;
  const requests:unknown[]=x.requests, assertions:unknown[]=x.assertions;
  if(!requests.every(r=>obj(r)&&keys(r,['method','route','status','remaining','qty','durationMs'])&&
    ((r.method==='GET'&&r.route==='availability')||(r.method==='POST'&&r.route==='bookings')||(r.method==='DELETE'&&r.route==='booking'))&&
    integer(r.status,100,599)&&integer(r.durationMs,0,60000)&&(r.remaining===null||integer(r.remaining,0,2))&&(r.qty===null||integer(r.qty,0,3))))return false;
  if(!assertions.every(a=>obj(a)&&keys(a,['kind','request','passed','actual','expected'])&&
    (a.kind==='match'||a.kind==='equal')&&integer(a.request,0,requests.length)&&typeof a.passed==='boolean'&&
    (a.actual===null||safeNumber(a.actual)!==null)&&(a.expected===null||safeNumber(a.expected)!==null)))return false;
  const failed=assertions.some(a=>obj(a)&&!a.passed);
  return (x.outcome==='passed'&&x.reason==='ok'&&!!requests.length&&!!assertions.length&&!failed)||
    (x.outcome==='assertion-failed'&&x.reason==='assertion'&&failed)||
    (x.outcome==='incomplete'&&x.reason!=='ok'&&x.reason!=='assertion');
}
