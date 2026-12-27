/* 轻量 ZIP 读写：写入仅 store（无压缩）；读取支持 store 与 deflate（浏览器原生解压），带 CRC、大小与条目上限 */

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
/** 防御损坏/恶意构造的 ZIP：限制条目数与总展开体积，并校验 CRC */
const MAX_ZIP_ENTRIES = 10000;
const MAX_ZIP_TOTAL_BYTES = 512 * 1024 * 1024;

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

interface ZipHeader {
    name: string;
    method: number;
    flags: number;
    expectedCrc: number;
    compSize: number;
    uncompSize: number;
    start: number;
    localCompSize: number;
}

function parseZipHeaders(bytes: Uint8Array): ZipHeader[] {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let eocd = -1;
    const min = Math.max(0, bytes.length - 65557);
    for (let i = bytes.length - 22; i >= min; i--) {
        if (view.getUint32(i, true) === EOCD_SIG) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('不是有效的项目包（缺少 ZIP 目录）');
    const count = view.getUint16(eocd + 10, true);
    const eocdOffset = view.getUint32(eocd + 16, true);
    if (count === 0xffff || eocdOffset === 0xffffffff) throw new Error('暂不支持 ZIP64 格式的项目包，请重新用标准 ZIP 导出');
    if (count > MAX_ZIP_ENTRIES) throw new Error('项目包条目数量超出上限');
    let pos = eocdOffset;
    const headers: ZipHeader[] = [];
    const decoder = new TextDecoder();
    let totalUncomp = 0;
    for (let i = 0; i < count; i++) {
        if (pos + 46 > bytes.length || view.getUint32(pos, true) !== CENTRAL_SIG) throw new Error('项目包目录损坏');
        const method = view.getUint16(pos + 10, true);
        const flags = view.getUint16(pos + 8, true);
        const expectedCrc = view.getUint32(pos + 16, true);
        const compSize = view.getUint32(pos + 20, true);
        const uncompSize = view.getUint32(pos + 24, true);
        const nameLen = view.getUint16(pos + 28, true);
        const extraLen = view.getUint16(pos + 30, true);
        const commentLen = view.getUint16(pos + 32, true);
        const local = view.getUint32(pos + 42, true);
        if (flags & 1) throw new Error('项目包已加密，无法读取');
        if (compSize === 0xffffffff || uncompSize === 0xffffffff || local === 0xffffffff) throw new Error('暂不支持 ZIP64 格式的项目包，请重新用标准 ZIP 导出');
        if (method !== 0 && method !== 8) throw new Error('项目包使用了不支持的压缩方式');
        if (local + 30 > bytes.length || view.getUint32(local, true) !== LOCAL_SIG) throw new Error('项目包文件头损坏');
        const localNameLen = view.getUint16(local + 26, true);
        const localExtraLen = view.getUint16(local + 28, true);
        const localCompSize = view.getUint32(local + 18, true);
        const start = local + 30 + localNameLen + localExtraLen;
        if (start + compSize > bytes.length) throw new Error('项目包内容不完整');
        totalUncomp += uncompSize;
        if (totalUncomp > MAX_ZIP_TOTAL_BYTES) throw new Error('项目包解压体积超出上限');
        headers.push({
            name: decoder.decode(bytes.subarray(pos + 46, pos + 46 + nameLen)),
            method, flags, expectedCrc, compSize, uncompSize, start, localCompSize
        });
        pos += 46 + nameLen + extraLen + commentLen;
    }
    return headers;
}

function storePayload(bytes: Uint8Array, h: ZipHeader): Uint8Array {
    const useDescriptor = (h.flags & 8) !== 0;
    if (h.compSize !== h.uncompSize || (!useDescriptor && h.localCompSize !== h.compSize)) throw new Error('项目包内容不完整');
    const data = bytes.slice(h.start, h.start + h.compSize);
    if (crc32(data) !== h.expectedCrc) throw new Error('项目包校验失败（CRC 不匹配）');
    return data;
}

export function readZip(bytes: Uint8Array): Map<string, Uint8Array> {
    const headers = parseZipHeaders(bytes);
    const out = new Map<string, Uint8Array>();
    for (const h of headers) {
        if (h.method !== 0) throw new Error('项目包使用了 deflate 压缩，请通过文件导入入口读取');
        out.set(h.name, storePayload(bytes, h));
    }
    return out;
}

/** 流式解压并实时累计字节数：一旦超过声明的 uncompSize 或剩余总预算立即 cancel，防止 ZIP 炸弹耗尽内存 */
async function inflateBounded(bytes: Uint8Array, h: ZipHeader, remainingBudget: number): Promise<Uint8Array> {
    if (typeof DecompressionStream === 'undefined') throw new Error('当前浏览器不支持解压 deflate 格式的项目包');
    const cap = Math.min(h.uncompSize, remainingBudget);
    const stream = new Blob([bytes.slice(h.start, h.start + h.compSize)]).stream()
        .pipeThrough(new DecompressionStream('deflate-raw'));
    const reader = stream.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
        for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            if (value && value.byteLength) {
                total += value.byteLength;
                if (total > cap) {
                    await reader.cancel().catch(() => { /* 已中止 */ });
                    throw new Error('项目包解压体积超出声明或上限，已中止读取');
                }
                chunks.push(value);
            }
        }
    } finally {
        reader.releaseLock();
    }
    const data = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) { data.set(chunk, offset); offset += chunk.byteLength; }
    if (data.length !== h.uncompSize || crc32(data) !== h.expectedCrc) throw new Error('项目包解压后校验失败');
    return data;
}

/** 支持 store（0）与 deflate（8，浏览器原生 DecompressionStream）的 ZIP 读取 */
export async function readZipAsync(bytes: Uint8Array): Promise<Map<string, Uint8Array>> {
    const headers = parseZipHeaders(bytes);
    const out = new Map<string, Uint8Array>();
    let remainingBudget = MAX_ZIP_TOTAL_BYTES;
    for (const h of headers) {
        const data = h.method === 0 ? storePayload(bytes, h) : await inflateBounded(bytes, h, remainingBudget);
        remainingBudget -= data.byteLength;
        if (remainingBudget < 0) throw new Error('项目包解压体积超出上限');
        out.set(h.name, data);
    }
    return out;
}

export function isZipBytes(bytes: Uint8Array): boolean {
    return bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b
        && (bytes[2] === 0x03 || bytes[2] === 0x05 || bytes[2] === 0x07);
}
