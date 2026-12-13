import {createHash} from 'node:crypto';

export type NavTarget='semantic-menu'|'semantic-tree';
/** 第一方固定工程目录。不从页面内容、待测项目或 MCP 调用参数接收信任根。 */
const catalog = {
  'semantic-menu': {
    digest:'9134023064d3fd19afab96d16582287e8ee9e56e8c48d5a069f251176a786e29',
    grants:[['menuitem','运营中心'],['menuitem','知识目录'],['button','资料详情'],['tab','基本信息'],['tab','历史记录']],
  },
  'semantic-tree': {
    digest:'47fdb950b9ce0598068eb54f93b62cb451f3c0e070298ef84da92e57a0a3f7af',
    grants:[['treeitem','教学资源'],['treeitem','课程分类'],['button','课程抽屉'],['tab','摘要'],['tab','修订记录']],
  },
} as const;
/** 在浏览器启动前核对实际字节；同名异角色不会获得旧控件的权限。 */
export function bindNavigationPolicy(target:NavTarget, bytes:Uint8Array){
  const targetDigest=createHash('sha256').update(bytes).digest('hex');
  if(!Object.hasOwn(catalog,target)||catalog[target].digest!==targetDigest)throw Error('lab-navigation-target-drift');
  const entry=catalog[target];
  return Object.freeze({targetDigest,permits:(role:string,name:string)=>entry.grants.some(([r,n])=>role===r&&name===n)});
}
