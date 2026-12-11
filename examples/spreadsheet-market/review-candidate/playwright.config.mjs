// 仅供独立人工审核的合成工作器配置。不能用于真实企业环境。
import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir:'.',
  testMatch:'selection.spec.mjs',
  workers:1,
  retries:0,
  timeout:25000,
  use:{trace:'off',video:'off',screenshot:'off'},
  projects:[
    {name:'desktop',use:{viewport:{width:1440,height:900}}},
    {name:'mobile',use:{viewport:{width:390,height:844}}},
  ],
});
