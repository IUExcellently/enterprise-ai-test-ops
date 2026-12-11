import { lstatSync, readdirSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
/** 扫描受控目录元数据；不读取未知文件内容，不回显文件名。 */
export function strictStageHasUnexpected(root, allowed) {
    try {
        if (realpathSync(root) !== root || !lstatSync(root).isDirectory())
            return true;
        const visited = new Set();
        let count = 0;
        const scan = (dir, depth) => {
            if (depth > 4)
                return true;
            for (const item of readdirSync(dir, { withFileTypes: true })) {
                if (++count > 64)
                    return true;
                const file = join(dir, item.name);
                if (item.isDirectory()) {
                    if (scan(file, depth + 1))
                        return true;
                }
                else {
                    if (!item.isFile() || !allowed.has(file) || lstatSync(file).nlink !== 1)
                        return true;
                    visited.add(file);
                }
            }
            return false;
        };
        return scan(root, 0) || visited.size !== allowed.size;
    }
    catch {
        return true;
    }
}
