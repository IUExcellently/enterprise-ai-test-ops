// 违规样例：a 与 b 相互导入
import { b } from './b.js';

export const a = (): string => b();
