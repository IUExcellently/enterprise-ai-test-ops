import {defineConfig} from 'vite';
export default defineConfig({
  publicDir:false,
  build:{outDir:'public/build',emptyOutDir:true,sourcemap:false,assetsInlineLimit:0},
});
