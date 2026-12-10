import type { Evidence, TestStatus } from '../assets/index.js';

const OBSERVATION = 'Playwright 附件 declarative-web-observations（已按规则脱敏）';
const FAILURE = 'Playwright 附件 approved-web-failure';
type WebRunRow = {configuration:string;executionId:string;attempt:number;status:TestStatus};

const digestOk = (d: string) => /^sha256:[0-9a-f]{64}$/u.test(d);
const validSize = (size:number,limit:number) => Number.isSafeInteger(size) && size>0 && size<=limit;

/** 给正式门禁接线用。调用方必须先独立校验附件实际字节，并核对结构化观测内容。 */
export function checkWebViewportEvidence(
  runId:string,
  configurations:readonly string[],
  rows:readonly WebRunRow[],
  verifiedEvidence:readonly Evidence[],
) {
  const sameMatrix = configurations.length>0 && new Set(configurations).size===configurations.length &&
    rows.length===configurations.length && new Set(rows.map(row=>row.executionId)).size===rows.length;
  const claims=configurations.map(configuration=>{
    const matches=rows.filter(row=>row.configuration===configuration);
    const row=matches.length===1?matches[0]:undefined;
    if(!row || !Number.isSafeInteger(row.attempt) || row.attempt<1) return {configuration,status:'Not Run' as const,
      observation:'missing' as const,failureScreenshot:'not-required' as const,ready:false};
    const sameAttempt=verifiedEvidence.filter(ev=>ev.run.id===runId && ev.execution?.id===row.executionId && ev.attempt===row.attempt);
    const receipts=sameAttempt.filter(ev=>ev.description===OBSERVATION);
    const observation=receipts.length===1 && receipts.every(ev=>{
      return ev.mediaType==='application/json' && ev.type==='other' && ev.nature==='derived' && ev.classification==='confidential' &&
        ev.redaction.status==='redacted' && digestOk(ev.digest) && validSize(ev.size,64*1024);
    })?'verified-metadata':'missing';
    const screenshots=sameAttempt.filter(ev=>ev.description===FAILURE);
    const failureScreenshot=row.status!=='Failed'?'not-required':
      screenshots.length===1 && screenshots.every(ev=>ev.mediaType==='image/png' && ev.type==='screenshot' && ev.nature==='raw' &&
        ev.redaction.status==='unredacted' && ev.classification==='confidential' && digestOk(ev.digest) &&
        validSize(ev.size,8*1024*1024))?'verified-metadata':'missing';
    return {configuration,status:row.status,observation,failureScreenshot,ready:row.status==='Passed' && observation==='verified-metadata'};
  });
  return {eligible:sameMatrix && claims.every(row=>row.ready),claims};
}
