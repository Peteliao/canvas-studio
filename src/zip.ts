/* 轻量 ZIP 读写（仅 store 无压缩）：项目包 .cstudio / .zip 不引入第三方依赖 */

export interface ZipEntry { name: string; data: Uint8Array; }

let crcTable: Uint32Array | null = null;
function getCrcTable(): Uint32Array {
    if (crcTable) return crcTable;
    const table = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
        let c = i;
        for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        table[i] = c >>> 0;
    }
    crcTable = table;
    return table;
}
export function crc32(bytes: Uint8Array): number {
    const table = getCrcTable();
    let c = 0xffffffff;
    for (const byte of bytes) c = table[(c ^ byte) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
}

const LOCAL_SIG = 0x04034b50;
const CENTRAL_SIG = 0x02014b50;
const EOCD_SIG = 0x06054b50;
const FLAGS = 0x0800; // UTF-8 文件名

export function createZip(entries: readonly ZipEntry[]): Uint8Array {
    const encoder = new TextEncoder();
    const prepared = entries.map(entry => ({
        name: encoder.encode(entry.name),
        data: entry.data,
        crc: crc32(entry.data),
        offset: 0
    }));
    const localSize = prepared.reduce((sum, e) => sum + 30 + e.name.length + e.data.length, 0);
    const centralSize = prepared.reduce((sum, e) => sum + 46 + e.name.length, 0);
    const out = new Uint8Array(localSize + centralSize + 22);
    const view = new DataView(out.buffer);
    let pos = 0;
    for (const e of prepared) {
        e.offset = pos;
        view.setUint32(pos, LOCAL_SIG, true);
        view.setUint16(pos + 4, 20, true);
        view.setUint16(pos + 6, FLAGS, true);
        view.setUint16(pos + 8, 0, true);
        view.setUint16(pos + 10, 0, true);
        view.setUint16(pos + 12, 0, true);
        view.setUint32(pos + 14, e.crc, true);
        view.setUint32(pos + 18, e.data.length, true);
        view.setUint32(pos + 22, e.data.length, true);
        view.setUint16(pos + 26, e.name.length, true);
        view.setUint16(pos + 28, 0, true);
        out.set(e.name, pos + 30);
        out.set(e.data, pos + 30 + e.name.length);
        pos += 30 + e.name.length + e.data.length;
    }
    const centralStart = pos;
    for (const e of prepared) {
        view.setUint32(pos, CENTRAL_SIG, true);
        view.setUint16(pos + 4, 20, true);
        view.setUint16(pos + 6, 20, true);
        view.setUint16(pos + 8, FLAGS, true);
        view.setUint16(pos + 10, 0, true);
        view.setUint16(pos + 12, 0, true);
        view.setUint16(pos + 14, 0, true);
        view.setUint32(pos + 16, e.crc, true);
        view.setUint32(pos + 20, e.data.length, true);
        view.setUint32(pos + 24, e.data.length, true);
        view.setUint16(pos + 28, e.name.length, true);
        view.setUint16(pos + 30, 0, true);
        view.setUint16(pos + 32, 0, true);
        view.setUint16(pos + 34, 0, true);
        view.setUint16(pos + 36, 0, true);
        view.setUint32(pos + 38, 0, true);
        view.setUint32(pos + 42, e.offset, true);
        out.set(e.name, pos + 46);
        pos += 46 + e.name.length;
    }
    view.setUint32(pos, EOCD_SIG, true);
    view.setUint16(pos + 4, 0, true);
    view.setUint16(pos + 6, 0, true);
    view.setUint16(pos + 8, prepared.length, true);
    view.setUint16(pos + 10, prepared.length, true);
    view.setUint32(pos + 12, centralSize, true);
    view.setUint32(pos + 16, centralStart, true);
    view.setUint16(pos + 20, 0, true);
    return out;
}

export function readZip(bytes: Uint8Array): Map<string, Uint8Array> {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let eocd = -1;
    const min = Math.max(0, bytes.length - 65557);
    for (let i = bytes.length - 22; i >= min; i--) {
        if (view.getUint32(i, true) === EOCD_SIG) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('不是有效的项目包（缺少 ZIP 目录）');
    const count = view.getUint16(eocd + 10, true);
    let pos = view.getUint32(eocd + 16, true);
    const out = new Map<string, Uint8Array>();
    const decoder = new TextDecoder();
    for (let i = 0; i < count; i++) {
        if (pos + 46 > bytes.length || view.getUint32(pos, true) !== CENTRAL_SIG) throw new Error('项目包目录损坏');
        const method = view.getUint16(pos + 10, true);
        const size = view.getUint32(pos + 24, true);
        const nameLen = view.getUint16(pos + 28, true);
        const extraLen = view.getUint16(pos + 30, true);
        const commentLen = view.getUint16(pos + 32, true);
        const local = view.getUint32(pos + 42, true);
        if (method !== 0) throw new Error('项目包使用了不支持的压缩方式');
        if (local + 30 > bytes.length || view.getUint32(local, true) !== LOCAL_SIG) throw new Error('项目包文件头损坏');
        const localNameLen = view.getUint16(local + 26, true);
        const localExtraLen = view.getUint16(local + 28, true);
        const start = local + 30 + localNameLen + localExtraLen;
        if (start + size > bytes.length) throw new Error('项目包内容不完整');
        const name = decoder.decode(bytes.subarray(pos + 46, pos + 46 + nameLen));
        out.set(name, bytes.slice(start, start + size));
        pos += 46 + nameLen + extraLen + commentLen;
    }
    return out;
}

export function isZipBytes(bytes: Uint8Array): boolean {
    return bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b
        && (bytes[2] === 0x03 || bytes[2] === 0x05 || bytes[2] === 0x07);
}
