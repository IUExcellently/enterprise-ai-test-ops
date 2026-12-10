import { symlinkSync } from 'node:fs';

// junction 仅用于真实目录；普通 Windows 用户通常无需符号链接权限。
export function directoryLink(target: string, path: string): void {
  symlinkSync(target, path, process.platform === 'win32' ? 'junction' : 'dir');
}

// 仅跳过权限受限的文件链接断言，其他平台、其他错误一律抛出。
export function fileLink(ctx: { skip: (reason: string) => void }, target: string, path: string): void {
  try {
    symlinkSync(target, path, 'file');
  } catch (error) {
    if (process.platform !== 'win32' || !(error instanceof Error) || !('code' in error) || error.code !== 'EPERM') throw error;
    ctx.skip('Windows 普通用户无文件符号链接权限（EPERM）；本项未验证');
  }
}
