// @ts-check
import { posix } from 'node:path';

/** 校验消费包内 Markdown 行内文件引用；外部 HTTPS 文档不当作本地文件。
 * @param {string[]} files @param {(p:string)=>string} read */
export function checkPackageDocs(files, read) {
  const paths = new Set(files);
  const errors = [];
  for (const file of files.filter((p) => p.endsWith('.md'))) {
    const markdown = read(file).replace(/^```[^\n]*\n[\s\S]*?^```\s*$/gm, '');
    for (const m of markdown.matchAll(/\]\(([^\s)]+)\)/g)) {
      const href = m[1] ?? '';
      if (/^https:\/\//i.test(href) || href.startsWith('#')) continue;
      const local = href.split('#')[0] ?? '';
      const resolved = posix.normalize(posix.join(posix.dirname(file), local));
      if (!local || local.startsWith('/') || !paths.has(resolved)) errors.push(file + ' → ' + href);
    }
  }
  return errors;
}
