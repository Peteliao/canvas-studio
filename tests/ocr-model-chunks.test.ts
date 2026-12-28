import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
    chunkUrl, chunkedModelExists, clearOcrModelIndexCache, concatArrayBuffers,
    fetchChunkedModel, fetchOcrModelIndex, normalizeModelRel, OCR_CHUNK_FORMAT,
    parseOcrChunkManifest, sha256Hex
} from '../src/ocr-model-chunks';

function makeManifest(chunks: string[], size: number, sha256: string) {
    return { format: OCR_CHUNK_FORMAT, size, chunkSize: 32, chunks, sha256 };
}

function mockFetch(files: Map<string, { body?: Uint8Array; html?: boolean; status?: number; length?: number }>): typeof fetch {
    return (async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const entry = files.get(url);
        const status = entry?.status ?? (entry ? 200 : 404);
        const headers = new Headers({ 'content-type': entry?.html ? 'text/html; charset=utf-8' : 'application/octet-stream' });
        if (entry?.body) headers.set('content-length', String(entry.length ?? Math.max(entry.body.byteLength, 1)));
        const body = init?.method === 'HEAD' ? null : (entry?.body ? new Uint8Array(entry.body) : '');
        return new Response(body, { status, headers });
    }) as typeof fetch;
}

const resolveUrl = (rel: string) => `https://example.test/${rel.replace(/^\.\//, '')}`;

describe('OCR 大模型分片下载与合并', () => {
    it('解析清单并拒绝非法字段', () => {
        const sha = createHash('sha256').update('abc').digest('hex');
        const valid = makeManifest(['det.onnx.part01', 'det.onnx.part02'], 3, sha);
        expect(parseOcrChunkManifest(valid)).toEqual({ ...valid, sha256: sha });
        expect(parseOcrChunkManifest({ ...valid, format: 'other' })).toBeNull();
        expect(parseOcrChunkManifest({ ...valid, size: 0 })).toBeNull();
        expect(parseOcrChunkManifest({ ...valid, size: Number.MAX_SAFE_INTEGER + 1 })).toBeNull();
        expect(parseOcrChunkManifest({ ...valid, sha256: 'bad' })).toBeNull();
        expect(parseOcrChunkManifest({ ...valid, chunks: ['../evil'] })).toBeNull();
        expect(parseOcrChunkManifest({ ...valid, chunks: [] })).toBeNull();
        expect(chunkUrl('./ocr/models/medium/det.onnx', 'det.onnx.part01')).toBe('./ocr/models/medium/det.onnx.part01');
    });

    it('按序拼接分片并校验总长度', () => {
        const a = new Uint8Array([1, 2, 3]).buffer;
        const b = new Uint8Array([4, 5]).buffer;
        expect([...new Uint8Array(concatArrayBuffers([a, b], 5))]).toEqual([1, 2, 3, 4, 5]);
        expect(() => concatArrayBuffers([a, b], 6)).toThrow(/长度不符/);
    });

    it('并行下载分片、校验 SHA-256 并返回合并结果', async () => {
        const data = new Uint8Array(64).map((_, i) => i);
        const sha = createHash('sha256').update(data).digest('hex');
        const manifest = makeManifest(['det.onnx.part01', 'det.onnx.part02'], 64, sha);
        const files = new Map([
            [resolveUrl('./ocr/models/medium/det.onnx.manifest.json'), { body: new TextEncoder().encode(JSON.stringify(manifest)) }],
            [resolveUrl('./ocr/models/medium/det.onnx.part01'), { body: data.slice(0, 32) }],
            [resolveUrl('./ocr/models/medium/det.onnx.part02'), { body: data.slice(32) }]
        ]);
        const progress: number[] = [];
        let inFlight = 0;
        let maxInFlight = 0;
        const fetchImpl: typeof fetch = (async (input, init) => {
            inFlight++;
            maxInFlight = Math.max(maxInFlight, inFlight);
            try { return await mockFetch(files)(input, init); }
            finally { inFlight--; }
        }) as typeof fetch;
        const result = await fetchChunkedModel({
            basePath: './ocr/models/medium/det.onnx', resolveUrl, fetchImpl,
            concurrency: 2, onProgress: loaded => progress.push(loaded)
        });
        expect(result).not.toBeNull();
        expect([...new Uint8Array(result!)]).toEqual([...data]);
        expect(await sha256Hex(result!)).toBe(sha);
        expect(progress).toEqual([1, 2]);
        expect(maxInFlight).toBeLessThanOrEqual(2);
    });

    it('清单缺失或返回 404 HTML 时回退单文件', async () => {
        const files = new Map([
            [resolveUrl('./ocr/models/tiny/det.onnx.manifest.json'), { status: 404, html: true }]
        ]);
        expect(await fetchChunkedModel({ basePath: './ocr/models/tiny/det.onnx', resolveUrl, fetchImpl: mockFetch(files) })).toBeNull();
        expect(await chunkedModelExists({ basePath: './ocr/models/tiny/det.onnx', resolveUrl, fetchImpl: mockFetch(files) })).toBe(false);
    });

    it('分片缺失或校验和不符时抛错', async () => {
        const sha = createHash('sha256').update('xx').digest('hex');
        const manifest = makeManifest(['det.onnx.part01', 'det.onnx.part02'], 4, sha);
        const baseUrl = resolveUrl('./ocr/models/medium/det.onnx');
        const files = new Map([
            [`${baseUrl}.manifest.json`, { body: new TextEncoder().encode(JSON.stringify(manifest)) }],
            [`${baseUrl}.part01`, { body: new Uint8Array([1, 2]) }]
        ]);
        await expect(fetchChunkedModel({ basePath: './ocr/models/medium/det.onnx', resolveUrl, fetchImpl: mockFetch(files) }))
            .rejects.toThrow(/下载失败/);
        files.set(`${baseUrl}.part02`, { body: new Uint8Array([3, 4]) });
        await expect(fetchChunkedModel({ basePath: './ocr/models/medium/det.onnx', resolveUrl, fetchImpl: mockFetch(files) }))
            .rejects.toThrow(/SHA-256/);
    });

    it('全部分片存在时才判定档位可用', async () => {
        const sha = createHash('sha256').update('ab').digest('hex');
        const manifest = makeManifest(['det.onnx.part01', 'det.onnx.part02'], 2, sha);
        const baseUrl = resolveUrl('./ocr/models/medium/det.onnx');
        const files = new Map([
            [`${baseUrl}.manifest.json`, { body: new TextEncoder().encode(JSON.stringify(manifest)) }],
            [`${baseUrl}.part01`, { body: new Uint8Array([1]) }],
            [`${baseUrl}.part02`, { body: new Uint8Array([2]) }]
        ]);
        expect(await chunkedModelExists({ basePath: './ocr/models/medium/det.onnx', resolveUrl, fetchImpl: mockFetch(files) })).toBe(true);
        files.delete(`${baseUrl}.part02`);
        expect(await chunkedModelExists({ basePath: './ocr/models/medium/det.onnx', resolveUrl, fetchImpl: mockFetch(files) })).toBe(false);
    });

    it('模型索引声明仅 medium 分片时，tiny/small 不再探测清单（消除 404）', async () => {
        clearOcrModelIndexCache();
        const indexUrl = 'https://indexed.test/ocr/models/index.json';
        const requested: string[] = [];
        const resolve = (rel: string) => `https://indexed.test/${rel.replace(/^\.\//, '')}`;
        const fetchImpl = ((input: RequestInfo | URL) => {
            const url = String(input);
            requested.push(url);
            if (url === indexUrl) {
                return Promise.resolve(new Response(JSON.stringify({
                    format: 'canvas-studio-ocr-models-v1', chunked: ['medium/det.onnx', 'medium/rec.onnx']
                }), { status: 200, headers: { 'content-type': 'application/json' } }));
            }
            return Promise.resolve(new Response('', { status: 404, headers: { 'content-type': 'text/html' } }));
        }) as typeof fetch;
        expect(normalizeModelRel('./ocr/models/medium/det.onnx')).toBe('medium/det.onnx');
        expect(await fetchOcrModelIndex(resolve, fetchImpl)).toEqual({
            format: 'canvas-studio-ocr-models-v1', chunked: ['medium/det.onnx', 'medium/rec.onnx']
        });
        expect(await fetchChunkedModel({ basePath: './ocr/models/tiny/det.onnx', resolveUrl: resolve, fetchImpl })).toBeNull();
        expect(await chunkedModelExists({ basePath: './ocr/models/small/rec.onnx', resolveUrl: resolve, fetchImpl })).toBe(false);
        expect(requested).toEqual([indexUrl]); // 索引命中后不再请求不存在的 .manifest.json
        clearOcrModelIndexCache();
    });

    it('仓库内置模型索引与磁盘分片状态一致（FP16 优化后可转为单文件）', () => {
        const modelsDir = fileURLToPath(new URL('../public/ocr/models/', import.meta.url));
        const index = JSON.parse(readFileSync(join(modelsDir, 'index.json'), 'utf8'));
        expect(index.format).toBe('canvas-studio-ocr-models-v1');
        const expected = ['medium/det.onnx', 'medium/rec.onnx'].filter(rel =>
            existsSync(join(modelsDir, `${rel}.manifest.json`)));
        expect(index.chunked).toEqual(expected);
    });

    it('仓库内置 medium 模型完整（单文件或分片）、均小于 50MiB 且分片可还原', () => {
        const modelsDir = fileURLToPath(new URL('../public/ocr/models/', import.meta.url));
        for (const name of ['det.onnx', 'rec.onnx']) {
            const path = join(modelsDir, 'medium', name);
            if (!existsSync(`${path}.manifest.json`)) {
                expect(existsSync(path)).toBe(true);
                expect(readFileSync(path).byteLength).toBeLessThan(50 * 1024 * 1024);
                continue;
            }
            const manifest = parseOcrChunkManifest(JSON.parse(readFileSync(`${path}.manifest.json`, 'utf8')));
            expect(manifest).not.toBeNull();
            const parts = manifest!.chunks.map(chunk => {
                const p = join(dirname(path), chunk);
                expect(existsSync(p)).toBe(true);
                const buf = readFileSync(p);
                expect(buf.byteLength).toBeLessThan(50 * 1024 * 1024);
                return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
            });
            const merged = concatArrayBuffers(parts, manifest!.size);
            expect(createHash('sha256').update(Buffer.from(merged)).digest('hex')).toBe(manifest!.sha256);
        }
    });

    it('索引瞬时失败（5xx/网络异常）不永久锁死缓存，下次调用可重试', async () => {
        clearOcrModelIndexCache();
        const indexUrl = 'https://retry.test/ocr/models/index.json';
        const resolve = (rel: string) => `https://retry.test/${rel.replace(/^\.\//, '')}`;
        let calls = 0;
        const fetchImpl = (async (input: RequestInfo | URL) => {
            calls++;
            if (String(input) === indexUrl) {
                if (calls === 1) return new Response('', { status: 500, headers: { 'content-type': 'text/plain' } });
                return new Response(JSON.stringify({ format: 'canvas-studio-ocr-models-v1', chunked: ['medium/det.onnx'] }), {
                    status: 200, headers: { 'content-type': 'application/json' }
                });
            }
            return new Response('', { status: 404, headers: { 'content-type': 'text/html' } });
        }) as typeof fetch;
        expect(await fetchOcrModelIndex(resolve, fetchImpl)).toBeNull();
        expect(await fetchOcrModelIndex(resolve, fetchImpl)).toEqual({
            format: 'canvas-studio-ocr-models-v1', chunked: ['medium/det.onnx']
        });
        expect(calls).toBe(2);

        // 网络异常同样清理缓存，下一次可成功重试
        clearOcrModelIndexCache();
        let netCalls = 0;
        const flaky = (async (input: RequestInfo | URL) => {
            netCalls++;
            if (String(input) === indexUrl) {
                if (netCalls === 1) throw new Error('network down');
                return new Response(JSON.stringify({ format: 'canvas-studio-ocr-models-v1', chunked: [] }), {
                    status: 200, headers: { 'content-type': 'application/json' }
                });
            }
            return new Response('', { status: 404 });
        }) as typeof fetch;
        expect(await fetchOcrModelIndex(resolve, flaky)).toBeNull();
        expect(await fetchOcrModelIndex(resolve, flaky)).toEqual({ format: 'canvas-studio-ocr-models-v1', chunked: [] });
        expect(netCalls).toBe(2);
        clearOcrModelIndexCache();
    });

    it('分片 HEAD 缺少 Content-Length 时仍判定存在，显式为 0 才判不存在', async () => {
        const sha = createHash('sha256').update('ab').digest('hex');
        const manifest = makeManifest(['det.onnx.part01', 'det.onnx.part02'], 2, sha);
        const baseUrl = resolveUrl('./ocr/models/medium/det.onnx');
        const manifestBody = new TextEncoder().encode(JSON.stringify(manifest));
        const makeFetch = (lengthHeader?: string): typeof fetch => (async (input: RequestInfo | URL, init?: RequestInit) => {
            const url = String(input);
            if (url.endsWith('/index.json')) return new Response('', { status: 404, headers: { 'content-type': 'text/html' } });
            if (url.endsWith('.manifest.json')) {
                return new Response(manifestBody, { status: 200, headers: { 'content-type': 'application/json' } });
            }
            const headers = new Headers({ 'content-type': 'application/octet-stream' });
            if (lengthHeader !== undefined) headers.set('content-length', lengthHeader);
            return new Response(init?.method === 'HEAD' ? null : new Uint8Array([1]), { status: 200, headers });
        }) as typeof fetch;
        clearOcrModelIndexCache();
        expect(await chunkedModelExists({ basePath: './ocr/models/medium/det.onnx', resolveUrl, fetchImpl: makeFetch(undefined) })).toBe(true);
        expect(await chunkedModelExists({ basePath: './ocr/models/medium/det.onnx', resolveUrl, fetchImpl: makeFetch('0') })).toBe(false);
        clearOcrModelIndexCache();
    });
});

