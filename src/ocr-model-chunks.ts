/* OCR 大模型分片下载与合并：规避 GitHub 单文件 50MB 建议体积限制 */

export const OCR_CHUNK_FORMAT = 'canvas-studio-ocr-chunks-v1';
export const OCR_CHUNK_SIZE = 32 * 1024 * 1024;

export interface OcrChunkManifest {
    format: string;
    size: number;
    chunkSize: number;
    chunks: string[];
    sha256: string;
}

export interface ChunkFetchOptions {
    /** 单文件路径，例如 './ocr/models/medium/det.onnx' */
    basePath: string;
    resolveUrl: (rel: string) => string;
    fetchImpl?: typeof fetch;
    concurrency?: number;
    onProgress?: (loaded: number, total: number) => void;
}

export interface OcrModelIndex {
    format: string;
    chunked: string[];
}

let indexCache: { url: string; promise: Promise<OcrModelIndex | null> } | null = null;

export function clearOcrModelIndexCache(): void {
    indexCache = null;
}

/** 相对路径归一化为 'medium/det.onnx' 形式，用于匹配模型索引 */
export function normalizeModelRel(basePath: string): string {
    return basePath.replace(/\\/g, '/').replace(/^(?:\.\/)?ocr\/models\//, '').replace(/^\.\//, '');
}

/** 读取一次全局模型索引（列出启用分片的模型）；缺失时返回 null，调用方回退逐模型探测清单 */
export function fetchOcrModelIndex(resolveUrl: (rel: string) => string, fetchImpl?: typeof fetch): Promise<OcrModelIndex | null> {
    const url = resolveUrl('./ocr/models/index.json');
    if (indexCache && indexCache.url === url) return indexCache.promise;
    const fetchFn = fetchImpl || fetch;
    const promise = (async (): Promise<OcrModelIndex | null> => {
        try {
            const resp = await fetchFn(url);
            if (!resp.ok || isHtmlResponse(resp)) return null;
            const raw = await resp.json();
            if (!raw || typeof raw !== 'object') return null;
            const m = raw as Record<string, unknown>;
            if (m.format !== 'canvas-studio-ocr-models-v1' || !Array.isArray(m.chunked)) return null;
            return { format: m.format, chunked: m.chunked.filter((s): s is string => typeof s === 'string') };
        } catch { return null; }
    })();
    indexCache = { url, promise };
    return promise;
}

/** 索引存在且当前模型未列入分片时，直接判定为单文件，避免无意义的清单 404 */
async function shouldProbeManifest(opts: ChunkFetchOptions): Promise<boolean> {
    const index = await fetchOcrModelIndex(opts.resolveUrl, opts.fetchImpl);
    if (!index) return true;
    return index.chunked.includes(normalizeModelRel(opts.basePath));
}

export function parseOcrChunkManifest(raw: unknown): OcrChunkManifest | null {
    if (!raw || typeof raw !== 'object') return null;
    const m = raw as Record<string, unknown>;
    if (m.format !== OCR_CHUNK_FORMAT) return null;
    if (typeof m.size !== 'number' || !Number.isSafeInteger(m.size) || m.size <= 0) return null;
    if (typeof m.chunkSize !== 'number' || !Number.isSafeInteger(m.chunkSize) || m.chunkSize <= 0) return null;
    if (typeof m.sha256 !== 'string' || !/^[0-9a-f]{64}$/i.test(m.sha256)) return null;
    if (!Array.isArray(m.chunks) || !m.chunks.length || m.chunks.length > 64) return null;
    if (!m.chunks.every(c => typeof c === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(c) && !c.includes('..'))) return null;
    return {
        format: m.format, size: m.size, chunkSize: m.chunkSize,
        chunks: m.chunks as string[], sha256: m.sha256.toLowerCase()
    };
}

export function isHtmlResponse(resp: Response): boolean {
    return (resp.headers.get('content-type') || '').toLowerCase().includes('text/html');
}

export function chunkUrl(basePath: string, chunkName: string): string {
    return basePath.replace(/[^/]*$/, '') + chunkName;
}

/** 校验并拼接所有分片；长度不符时抛错 */
export function concatArrayBuffers(parts: ArrayBuffer[], expectedSize: number): ArrayBuffer {
    const total = parts.reduce((sum, p) => sum + p.byteLength, 0);
    if (total !== expectedSize) throw new Error(`模型分片长度不符：期望 ${expectedSize} 字节，实际 ${total} 字节`);
    const out = new Uint8Array(expectedSize);
    let offset = 0;
    for (const p of parts) {
        out.set(new Uint8Array(p), offset);
        offset += p.byteLength;
    }
    return out.buffer;
}

/** 不支持 WebCrypto 的环境（如非安全上下文 HTTP）返回 null，跳过校验 */
export async function sha256Hex(data: ArrayBuffer): Promise<string | null> {
    try {
        const digest = await globalThis.crypto?.subtle?.digest('SHA-256', data);
        if (!digest) return null;
        return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
    } catch { return null; }
}

async function fetchManifest(opts: ChunkFetchOptions): Promise<OcrChunkManifest | null> {
    const fetchFn = opts.fetchImpl || fetch;
    try {
        const resp = await fetchFn(opts.resolveUrl(`${opts.basePath}.manifest.json`));
        if (!resp.ok || isHtmlResponse(resp)) return null;
        let raw: unknown;
        try { raw = await resp.json(); } catch { return null; }
        return parseOcrChunkManifest(raw);
    } catch { return null; }
}

/** 存在有效分片清单时并行下载、校验 SHA-256 并返回合并后的 ArrayBuffer；否则返回 null（回退单文件） */
export async function fetchChunkedModel(opts: ChunkFetchOptions): Promise<ArrayBuffer | null> {
    if (!await shouldProbeManifest(opts)) return null;
    const manifest = await fetchManifest(opts);
    if (!manifest) return null;
    const fetchFn = opts.fetchImpl || fetch;
    const parts = new Array<ArrayBuffer>(manifest.chunks.length);
    let next = 0;
    let loaded = 0;
    const concurrency = Math.max(1, Math.min(opts.concurrency ?? 3, manifest.chunks.length));
    const worker = async (): Promise<void> => {
        while (next < manifest.chunks.length) {
            const idx = next++;
            const resp = await fetchFn(opts.resolveUrl(chunkUrl(opts.basePath, manifest.chunks[idx])));
            if (!resp.ok || isHtmlResponse(resp)) throw new Error(`模型分片 ${idx + 1}/${manifest.chunks.length} 下载失败`);
            const buf = await resp.arrayBuffer();
            if (buf.byteLength === 0) throw new Error(`模型分片 ${idx + 1}/${manifest.chunks.length} 为空`);
            parts[idx] = buf;
            loaded++;
            opts.onProgress?.(loaded, manifest.chunks.length);
        }
    };
    await Promise.all(Array.from({ length: concurrency }, () => worker()));
    const merged = concatArrayBuffers(parts, manifest.size);
    const actual = await sha256Hex(merged);
    if (actual && actual !== manifest.sha256) throw new Error('模型分片 SHA-256 校验失败，请重试或挂载本地模型');
    return merged;
}

/** 检测分片清单及其全部分片是否可访问（用于档位可用性判断） */
export async function chunkedModelExists(opts: ChunkFetchOptions): Promise<boolean> {
    if (!await shouldProbeManifest(opts)) return false;
    const manifest = await fetchManifest(opts);
    if (!manifest) return false;
    const fetchFn = opts.fetchImpl || fetch;
    try {
        const checks = await Promise.all(manifest.chunks.map(async name => {
            const resp = await fetchFn(opts.resolveUrl(chunkUrl(opts.basePath, name)), { method: 'HEAD' });
            if (!resp.ok || isHtmlResponse(resp)) return false;
            return Number(resp.headers.get('content-length') || '0') > 0;
        }));
        return checks.every(Boolean);
    } catch { return false; }
}
