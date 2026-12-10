// @ts-check
import { dirname, join } from 'node:path';
import { defineConfig } from '@playwright/test';
import { demoOrigin, profiles } from './context.mjs';
const report=process.env.TESTOPS_REPORTER_OUTPUT;
if (!report) throw new Error('该样例通过 testops run 执行，以便将截图与尝试关联');
const baseURL=demoOrigin(process.env.TESTOPS_BASE_URL);
export default defineConfig({
  testDir:'./tests',workers:1,retries:0,forbidOnly:true,timeout:12_000,updateSnapshots:'none',
  // 每次尝试使用核验过的字节副本，不让框架拥有对输入基线目录的写入路径。
  snapshotPathTemplate:join(dirname(report),'test-results','pixel-reference-staging','{projectName}','{arg}{ext}'),
  use:{baseURL,browserName:'chromium',deviceScaleFactor:1,colorScheme:'light',reducedMotion:'reduce',serviceWorkers:'block'},
  projects:profiles.map(p=>({name:p.name,use:{viewport:p.viewport}})),
});
