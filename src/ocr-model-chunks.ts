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
    /** 分片级进度（已完成分片数 / 总分片数） */
    onProgress?: (loaded: number, total: number) => void;
    /** 字节级进度（已下载字节 / 总字节），由 ReadableStream 流式读取驱动 */
    onByteProgress?: (loaded: number, total: number) => void;
    /** 可选取消信号 */
    signal?: AbortSignal;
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

/** 读取一次全局模型索引（列出启用分片的模型）；缺失时返回 null，调用方回退逐模型探测清单。
 *  仅缓存“成功解析的有效索引”与确定的 404/HTML 缺失；网络异常、非 404 失败等瞬时错误会清理缓存以便重试。 */
export function fetchOcrModelIndex(resolveUrl: (rel: string) => string, fetchImpl?: typeof fetch): Promise<OcrModelIndex | null> {
    const url = resolveUrl('./ocr/models/index.json');
    if (indexCache && indexCache.url === url) return indexCache.promise;
    const fetchFn = fetchImpl || fetch;
    let promise!: Promise<OcrModelIndex | null>;
    let cacheable: boolean | null = null;
    const settleCacheable = (ok: boolean): void => {
        cacheable = ok;
        if (!ok && indexCache?.url === url && indexCache.promise === promise) indexCache = null;
    };
    promise = (async (): Promise<OcrModelIndex | null> => {
        try {
            const resp = await fetchFn(url);
            if (!resp.ok) {
                // 404 视为确定不存在，可缓存；5xx/429 等瞬时失败清理缓存，下次调用重试
                settleCacheable(resp.status === 404);
                return null;
            }
            if (isHtmlResponse(resp)) { settleCacheable(true); return null; }
            let raw: unknown;
            try { raw = await resp.json(); } catch { settleCacheable(false); return null; }
            if (!raw || typeof raw !== 'object') { settleCacheable(true); return null; }
            const m = raw as Record<string, unknown>;
            if (m.format !== 'canvas-studio-ocr-models-v1' || !Array.isArray(m.chunked)) { settleCacheable(true); return null; }
            return { format: m.format, chunked: m.chunked.filter((s): s is string => typeof s === 'string') };
        } catch {
            settleCacheable(false);
            return null;
        }
    })();
    indexCache = { url, promise };
    // fetchImpl 同步抛错时异步体已在赋值前执行完毕，需补一次清理
    if (cacheable === false) indexCache = null;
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

/** 校验并拼接所有分片；长度不符时抛错；每片拷贝后立即释放引用以降低合并内存峰值 */
export function concatArrayBuffers(parts: ArrayBuffer[], expectedSize: number): ArrayBuffer {
    const total = parts.reduce((sum, p) => sum + p.byteLength, 0);
    if (total !== expectedSize) throw new Error(`模型分片长度不符：期望 ${expectedSize} 字节，实际 ${total} 字节`);
    const out = new Uint8Array(expectedSize);
    let offset = 0;
    for (let i = 0; i < parts.length; i++) {
        const p = parts[i];
        out.set(new Uint8Array(p), offset);
        offset += p.byteLength;
        // 释放已拷贝分片引用，避免 parts + merged 同时常驻
        parts[i] = new ArrayBuffer(0);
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
    let bytesDone = 0;
    const concurrency = Math.max(1, Math.min(opts.concurrency ?? 3, manifest.chunks.length));
    const abortError = (): Error => {
        const e = new Error('模型下载已取消');
        e.name = 'AbortError';
        return e;
    };
    const fetchChunk = async (idx: number): Promise<ArrayBuffer> => {
        const url = opts.resolveUrl(chunkUrl(opts.basePath, manifest.chunks[idx]));
        let lastErr: unknown = null;
        for (let attempt = 0; attempt < 3; attempt++) {
            let retryable = true;
            try {
                if (opts.signal?.aborted) throw abortError();
                const resp = await fetchFn(url, opts.signal ? { signal: opts.signal } : undefined);
                if (!resp.ok || isHtmlResponse(resp)) {
                    // 4xx（404/403 等）为确定性失败，不重试；5xx/429 视为瞬时错误短退避重试
                    retryable = resp.status >= 500 || resp.status === 429;
                    throw new Error(`模型分片 ${idx + 1}/${manifest.chunks.length} 下载失败`);
                }
                const body = resp.body;
                if (body && typeof body.getReader === 'function') {
                    const reader = body.getReader();
                    const chunks: Uint8Array[] = [];
                    let received = 0;
                    for (;;) {
                        const { done, value } = await reader.read();
                        if (done) break;
                        if (value) {
                            chunks.push(value);
                            received += value.byteLength;
                            opts.onByteProgress?.(bytesDone + received, manifest.size);
                        }
                    }
                    const mergedChunk = new Uint8Array(received);
                    let off = 0;
                    for (const c of chunks) { mergedChunk.set(c, off); off += c.byteLength; }
                    if (received === 0) throw new Error(`模型分片 ${idx + 1}/${manifest.chunks.length} 为空`);
                    bytesDone += received;
                    opts.onByteProgress?.(bytesDone, manifest.size);
                    return mergedChunk.buffer;
                }
                const buf = await resp.arrayBuffer();
                if (buf.byteLength === 0) throw new Error(`模型分片 ${idx + 1}/${manifest.chunks.length} 为空`);
                bytesDone += buf.byteLength;
                opts.onByteProgress?.(bytesDone, manifest.size);
                return buf;
            } catch (err) {
                lastErr = err;
                if (opts.signal?.aborted) throw abortError();
                if (!retryable || attempt >= 2) break;
                await new Promise(r => setTimeout(r, 200 * (attempt + 1)));
            }
        }
        throw lastErr instanceof Error ? lastErr : new Error(`模型分片 ${idx + 1}/${manifest.chunks.length} 下载失败`);
    };
    const worker = async (): Promise<void> => {
        while (next < manifest.chunks.length) {
            const idx = next++;
            const buf = await fetchChunk(idx);
            parts[idx] = buf;
            loaded++;
            opts.onProgress?.(loaded, manifest.chunks.length);
        }
    };
    await Promise.all(Array.from({ length: concurrency }, () => worker()));
    const merged = concatArrayBuffers(parts, manifest.size);
    parts.length = 0;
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
            const lenHeader = resp.headers.get('content-length');
            // 缺失 Content-Length（gzip/br 传输或 CORS 未暴露）时不能直接判不存在；仅显式 '0' 判 false
            if (lenHeader === null) return true;
            return Number(lenHeader) > 0;
        }));
        return checks.every(Boolean);
    } catch { return false; }
}
