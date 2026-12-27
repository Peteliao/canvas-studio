/* 资源二进制与内容哈希：不依赖 DOM 存储，供 IndexedDB 与项目包共用 */

const BASE64_RE = /^data:([^;,]+)?(;charset=[^;,]+)?;base64,([\s\S]*)$/i;
const PLAIN_RE = /^data:([^;,]*)?(;charset=[^;,]+)?,([\s\S]*)$/i;

export interface DecodedDataURL { bytes: Uint8Array; mime: string; base64: string; }

/** 百分号编码的 data URL 载荷（如 SVG 的 charset=utf-8 格式）按 UTF-8 解为字节 */
function percentDecodeBytes(payload: string): Uint8Array {
    const out: number[] = [];
    const enc = new TextEncoder();
    for (let i = 0; i < payload.length; i++) {
        const hex = payload[i] === '%' ? payload.slice(i + 1, i + 3) : '';
        if (/^[0-9a-fA-F]{2}$/.test(hex)) {
            out.push(parseInt(hex, 16));
            i += 2;
        } else {
            for (const b of enc.encode(payload[i])) out.push(b);
        }
    }
    return new Uint8Array(out);
}

function bytesToBase64(bytes: Uint8Array): string {
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
        binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
}

export function decodeDataURL(dataURL: string): DecodedDataURL {
    const m = BASE64_RE.exec(dataURL);
    if (m) {
        const base64 = m[3].replace(/\s+/g, '');
        const binary = atob(base64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
        return { bytes, mime: m[1] || 'application/octet-stream', base64 };
    }
    const p = PLAIN_RE.exec(dataURL);
    if (!p) throw new Error('资源不是有效的 data URL');
    const bytes = percentDecodeBytes(p[3]);
    return { bytes, mime: p[1] || 'text/plain', base64: bytesToBase64(bytes) };
}

export function encodeDataURL(bytes: Uint8Array, mime: string): string {
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
        binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
    }
    return `data:${mime || 'application/octet-stream'};base64,${btoa(binary)}`;
}

function toHex(buffer: ArrayBuffer): string {
    return Array.from(new Uint8Array(buffer), b => b.toString(16).padStart(2, '0')).join('');
}

/** 非安全上下文下 crypto.subtle 不可用时使用的双 32 位回退哈希（仅用于去重，不作为安全校验） */
function fallbackHash(bytes: Uint8Array): string {
    let a = 0x811c9dc5, b = 0x01000193;
    for (const byte of bytes) {
        a = Math.imul(a ^ byte, 0x01000193) >>> 0;
        b = Math.imul(b + byte, 0x85ebca6b) >>> 0;
        b = ((b << 13) | (b >>> 19)) >>> 0;
    }
    return a.toString(16).padStart(8, '0') + b.toString(16).padStart(8, '0');
}

export async function hashBytes(bytes: Uint8Array): Promise<string> {
    if (globalThis.crypto?.subtle) {
        try { return toHex(await globalThis.crypto.subtle.digest('SHA-256', bytes as BufferSource)); }
        catch { /* 回退到非加密哈希，保证功能不中断 */ }
    }
    return fallbackHash(bytes);
}

export async function hashDataURL(dataURL: string): Promise<string> {
    return hashBytes(decodeDataURL(dataURL).bytes);
}

const MIME_EXT: Record<string, string> = {
    'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp',
    'image/svg+xml': 'svg', 'image/bmp': 'bmp', 'image/x-icon': 'ico', 'image/avif': 'avif'
};

export function assetExtension(dataURLOrMime: string): string {
    const mime = dataURLOrMime.startsWith('data:')
        ? (BASE64_RE.exec(dataURLOrMime)?.[1] || PLAIN_RE.exec(dataURLOrMime)?.[1] || 'application/octet-stream')
        : dataURLOrMime;
    return MIME_EXT[mime.toLowerCase()] || 'bin';
}

export function extensionMime(ext: string): string {
    const found = Object.entries(MIME_EXT).find(([, value]) => value === ext.toLowerCase());
    return found ? found[0] : 'application/octet-stream';
}
