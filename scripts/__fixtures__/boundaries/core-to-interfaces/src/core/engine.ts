// 违规样例：核心层导入接入层
import { render } from '../interfaces/cli/render.js';

export const run = (): string => render('x');
