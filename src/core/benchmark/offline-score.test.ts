import { expect, it } from 'vitest';
import { commitBenchmarkOracle, scoreOfflineBenchmark } from './offline-score.js';

const itemIds=['sample-a','sample-b','sample-c','sample-d','sample-e','sample-f'];
const outcomes=['defect','defect','normal','normal','unknown'];
const oracle={schemaVersion:1,taskId:'fixture',salt:'ab'.repeat(32),answers:itemIds.map((itemId,i)=>({itemId,expected:['defect','normal','normal','defect','normal','defect'][i]}))};
const task={schemaVersion:1,taskId:'fixture',itemIds,oracleCommitment:commitBenchmarkOracle(oracle)};
const candidate={schemaVersion:1,taskId:'fixture',observations:outcomes.map((outcome,i)=>({itemId:itemIds[i],outcome}))};
it('保留分母和未知项，区分未运行、误报、已确认漏报',()=>{
 const result=scoreOfflineBenchmark(task,candidate,oracle);
 expect(result).toMatchObject({level:'deterministic-offline',total:6,truePositive:1,trueNegative:1,falsePositive:1,falseNegative:1,unknown:1,notRun:1,
 recall:{numerator:1,denominator:3,unknown:1},precision:{numerator:1,denominator:2},completion:{numerator:4,denominator:6,unknown:2},formalRun:false,autonomousModelScore:null});
});
it('空报告不是满分，零分母保持空值',()=>{
 const result=scoreOfflineBenchmark(task,{...candidate,observations:[]},oracle);
 expect(result.notRun).toBe(6);
 expect(result.precision.value).toBeNull();
 expect(result.completion.value).toBe(0);
});
it('答案篡改或跨任务候选被拒绝',()=>{
 expect(()=>scoreOfflineBenchmark(task,candidate,{...oracle,answers:[...oracle.answers].reverse()})).toThrow();
 expect(()=>scoreOfflineBenchmark(task,{...candidate,taskId:'other'},oracle)).toThrow();
});
it('禁止扩大或缩减分母，不接受重复、额外或带答案的候选项',()=>{
 for (const o of [[...candidate.observations,candidate.observations[0]], [{itemId:'extra',outcome:'normal'}],[{itemId:'sample-a',outcome:'normal',expected:'normal'}]]) {
   expect(()=>scoreOfflineBenchmark(task,{...candidate,observations:o},oracle)).toThrow();
 }
 const partial={...oracle,answers:oracle.answers.slice(1)};
 expect(()=>scoreOfflineBenchmark({...task,oracleCommitment:commitBenchmarkOracle(partial)},candidate,partial)).toThrow();
 expect(()=>scoreOfflineBenchmark({...task,answers:oracle.answers},candidate,oracle)).toThrow();
});
