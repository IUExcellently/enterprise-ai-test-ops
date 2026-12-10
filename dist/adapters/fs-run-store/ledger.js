import { closeSync, constants, fstatSync, openSync, readSync } from 'node:fs';
import { LEDGER_MAX_BYTES } from '../../core/assets/index.js';
/** 仅打开显式选择的本地普通文件；锁定句柄并限制读取字节数，不访问外部服务。 */
export function readLocalLedger(file) {
    const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
        const st = fstatSync(fd);
        if (!st.isFile() || st.size > LEDGER_MAX_BYTES)
            throw new Error('ledger-not-regular-or-too-large');
        const buf = Buffer.alloc(Math.min(st.size + 1, LEDGER_MAX_BYTES + 1));
        let total = 0;
        while (total < buf.length) {
            const n = readSync(fd, buf, total, buf.length - total, null);
            if (n === 0)
                break;
            total += n;
        }
        if (total !== st.size)
            throw new Error('ledger-changed-while-reading');
        return buf.subarray(0, total);
    }
    finally {
        closeSync(fd);
    }
}
