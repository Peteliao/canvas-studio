/* PP-OCRv6 ONNX Web Worker：WebGPU 优先 + WASM 自动兜底，推理与会话生命周期完全在后台线程 */
/// <reference lib="webworker" />
import * as ort from 'onnxruntime-web/webgpu';
import {
    buildDetTensorCHW, buildRecBatchTensor, buildRecTensorCHW, computeDetResize, ctcDecodeReal, dbPostProcess, groupRecBatches,
    findBottomUncoveredInk, mapBoostBoxesToOrig, nmsBoxes, prepareBottomTinyBoostRoi, recBucketWidth,
    shouldAcceptWebGpuAdapter, tinyBoostDetParams, warpPerspectiveBilinearPixels
} from './ocr-core';
import type { CtcDecoder, OcrBox, OcrDetParams, OcrRecItem, OcrRecParams, OcrTier,
    TinyBoostRoi, WebGpuAdapterInfoLike, WebGpuAdapterLike } from './ocr-core';

export type OcrBackend = 'webgpu' | 'wasm';
export interface OcrBackendStatus {
    det: OcrBackend;
    rec: OcrBackend;
    gpuAdapter: boolean;
    forceWasm: boolean;
}

export type OcrWorkerRequest =
    | { type: 'init'; reqId?: number; wasmPaths: string; forceWasm?: boolean }
    | { type: 'loadTier'; reqId?: number; tier: OcrTier; det: ArrayBuffer; rec: ArrayBuffer; dict: string; forceWasm?: boolean }
    | { type: 'release'; reqId?: number }
    | { type: 'detect'; reqId: number; rgba: Uint8ClampedArray; width: number; height: number; detParams: OcrDetParams }
    | { type: 'recognize'; reqId: number; rgba?: Uint8ClampedArray; width?: number; height?: number; useCachedImage?: boolean; boxes: OcrBox[]; recParams: OcrRecParams; dict?: string[]; includeCrops?: boolean }
    | { type: 'getCrop'; reqId: number; box: OcrBox; vertRatio: number }
    | { type: 'repost'; reqId: number; detParams: OcrDetParams; origW: number; offsetY?: number };

export type OcrWorkerResponse =
    | { type: 'ready'; reqId?: number }
    | { type: 'tierReady'; reqId?: number; tier: OcrTier; dictLen: number; backend: OcrBackendStatus }
    | { type: 'released'; reqId?: number; backend: OcrBackendStatus }
    | { type: 'backendChanged'; backend: OcrBackendStatus }
    | { type: 'progress'; stage: 'det' | 'rec'; current: number; total: number }
    | {
        type: 'detDone'; reqId: number;
        probMap: Float32Array; padW: number; padH: number; resizeW: number; resizeH: number;
        scaleX: number; scaleY: number; boxes: OcrBox[];
        funnel: { cc: number; sizeOk: number; scoreOk: number; final: number };
        tiles: number; boostCount: number;
    }
    | { type: 'recDone'; reqId: number; items: OcrRecItem[] }
    | { type: 'cropDone'; reqId: number; rgba: Uint8ClampedArray; width: number; height: number }
    | { type: 'repostDone'; reqId: number; boxes: OcrBox[]; funnel: { cc: number; sizeOk: number; scoreOk: number; final: number } }
    | { type: 'error'; message: string; reqId?: number };

let detSession: ort.InferenceSession | null = null;
let recSession: ort.InferenceSession | null = null;
// 保留当前档位原始模型缓冲引用（零拷贝），用于 WebGPU 运行期异常时静默重建 WASM 会话
let detBuffer: ArrayBuffer | null = null;
let recBuffer: ArrayBuffer | null = null;
let activeTier: OcrTier | null = null;
// Worker 常驻当前档位字典，recognize 不再每次跨线程克隆 18k+ 字符串数组
let activeDict: string[] = [];
// 批量推理能力锁存：模型不支持动态 batch>1 时降级逐条，避免后续每批重复失败重试
let supportsBatch = true;

interface CachedDetTile {
    probMap: Float32Array; probW: number; probH: number;
    scaleX: number; scaleY: number; origW: number; tileH: number; offsetY: number;
}
interface CachedBoostTile {
    probMap: Float32Array; probW: number; probH: number;
    scaleX: number; scaleY: number;
    roi: TinyBoostRoi;
}
// 缓存本次 detect 全部切片与 tiny_boost ROI 的概率图，repost 调参时可完整复算并合并 NMS
// 内存上限：最多缓存 32 个切片（覆盖 16000px 超高图），超出时仅缓存前 32 片
const MAX_CACHED_DET_TILES = 32;
let lastDetTiles: CachedDetTile[] = [];
let lastBoostTile: CachedBoostTile | null = null;
// Worker 常驻当前源图，后续 recognize / 单框重识不再跨线程重复拷贝整图
let cachedImage: { rgba: Uint8ClampedArray; width: number; height: number } | null = null;

const backendState: OcrBackendStatus = { det: 'wasm', rec: 'wasm', gpuAdapter: false, forceWasm: false };
// 一旦某个会话的 WebGPU 路径失败即锁定该档位该会话，防止反复重试失败路径
const webgpuFallbackUsed: { det: boolean; rec: boolean } = { det: false, rec: false };

/** 安全释放 ORT Tensor（WebGPU 下释放 GPU buffer，WASM 下归还堆内存） */
function disposeTensor(t: { dispose?: () => void } | null | undefined): void {
    try { if (t && typeof t.dispose === 'function') t.dispose(); } catch { /* 已释放或后端不支持则忽略 */ }
}

function post(msg: OcrWorkerResponse, transfer?: Transferable[]): void {
    (self as unknown as DedicatedWorkerGlobalScope).postMessage(msg, transfer || []);
}

interface GpuAdapterWithInfo extends WebGpuAdapterLike {
    requestAdapterInfo?: () => WebGpuAdapterInfoLike | Promise<WebGpuAdapterInfoLike>;
}
interface GpuLike {
    requestAdapter: (options?: { powerPreference?: 'low-power' | 'high-performance' }) => Promise<GpuAdapterWithInfo | null>;
}

/**
 * 真硬件适配器探测：必须成功拿到 high-performance Adapter，且排除 fallback 与软件模拟适配器
 * （SwiftShader / WARP / llvmpipe 等在软件渲染下推理可能慢约 20 倍，果断回退 WASM）。
 */
async function detectWebGpuAdapter(): Promise<boolean> {
    try {
        const nav = self.navigator as Navigator & { gpu?: GpuLike };
        if (!nav || !('gpu' in nav) || !nav.gpu || typeof nav.gpu.requestAdapter !== 'function') return false;
        const adapter = await nav.gpu.requestAdapter({ powerPreference: 'high-performance' });
        if (!adapter || adapter.isFallbackAdapter === true) return false;
        let info = adapter.info;
        if (!info && typeof adapter.requestAdapterInfo === 'function') {
            try { info = await adapter.requestAdapterInfo(); } catch { /* 旧版接口不可用则按无信息继续 */ }
        }
        return shouldAcceptWebGpuAdapter(adapter, info);
    } catch { return false; }
}

async function createSession(buffer: ArrayBuffer, backend: OcrBackend): Promise<ort.InferenceSession> {
    const opts: ort.InferenceSession.SessionOptions = {
        executionProviders: [backend],
        graphOptimizationLevel: 'all',
        executionMode: 'sequential'
    };
    return ort.InferenceSession.create(buffer, opts);
}

/** 轻量预热：在 loadTier 阶段即暴露算子不支持 / 设备丢失等 WebGPU 异常；
 *  WebGPU 使用最小实际桶（det 320×320、rec 48×64）避免编译废弃 Shader；WASM 保持 64×64 轻量预热 */
async function warmupSession(session: ort.InferenceSession, kind: 'det' | 'rec', backend: OcrBackend): Promise<void> {
    const dims = kind === 'det'
        ? (backend === 'webgpu' ? [1, 3, 320, 320] : [1, 3, 64, 64])
        : [1, 3, 48, 64];
    const size = dims[1] * dims[2] * dims[3];
    const tensor = new ort.Tensor('float32', new Float32Array(size).fill(1), dims);
    try {
        await session.run({ [session.inputNames[0]]: tensor });
    } finally {
        disposeTensor(tensor);
    }
}

/** 按 det / rec 独立创建会话：WebGPU 优先，create 或预热失败即静默降级重建 WASM */
async function createTierSession(buffer: ArrayBuffer, kind: 'det' | 'rec'): Promise<ort.InferenceSession> {
    if (backendState.gpuAdapter && !backendState.forceWasm && !webgpuFallbackUsed[kind]) {
        let gpuSession: ort.InferenceSession | null = null;
        try {
            gpuSession = await createSession(buffer, 'webgpu');
            await warmupSession(gpuSession, kind, 'webgpu');
            backendState[kind] = 'webgpu';
            return gpuSession;
        } catch {
            webgpuFallbackUsed[kind] = true;
            if (gpuSession) { try { await gpuSession.release(); } catch { /* 已损坏则忽略 */ } }
        }
    }
    const wasmSession = await createSession(buffer, 'wasm');
    await warmupSession(wasmSession, kind, 'wasm');
    backendState[kind] = 'wasm';
    return wasmSession;
}

/** 统一执行入口：首次实际 run() 遇 WebGPU 异常时释放损坏会话并重建 WASM 重试一次 */
async function runWithFallback<T>(kind: 'det' | 'rec', fn: (session: ort.InferenceSession) => Promise<T>): Promise<T> {
    const session = kind === 'det' ? detSession : recSession;
    if (!session) throw new Error(kind === 'det' ? '检测模型会话未初始化' : '识别模型会话未初始化');
    try {
        return await fn(session);
    } catch (err) {
        if (backendState[kind] !== 'webgpu' || webgpuFallbackUsed[kind]) throw err;
        webgpuFallbackUsed[kind] = true;
        const buffer = kind === 'det' ? detBuffer : recBuffer;
        try { await session.release(); } catch { /* 损坏会话释放失败则忽略 */ }
        if (kind === 'det') detSession = null; else recSession = null;
        if (!buffer) throw err;
        let rebuilt: ort.InferenceSession | null = null;
        try {
            rebuilt = await createSession(buffer, 'wasm');
            await warmupSession(rebuilt, kind, 'wasm');
            backendState[kind] = 'wasm';
            if (kind === 'det') detSession = rebuilt; else recSession = rebuilt;
            post({ type: 'backendChanged', backend: { ...backendState } });
            return await fn(rebuilt);
        } catch (rebuildErr) {
            if (rebuilt) { try { await rebuilt.release(); } catch { /* ignore */ } }
            throw new Error(`WebGPU 降级 WASM 失败：${(rebuildErr as Error).message || String(rebuildErr)}`);
        }
    }
}

async function releaseSessions(): Promise<void> {
    const old = [detSession, recSession];
    detSession = null;
    recSession = null;
    detBuffer = null;
    recBuffer = null;
    activeTier = null;
    activeDict = [];
    lastDetTiles = [];
    lastBoostTile = null;
    supportsBatch = true;
    for (const s of old) {
        if (s) {
            try { await s.release(); } catch { /* 已释放则忽略 */ }
        }
    }
}

function cropRgba(rgba: Uint8ClampedArray, sw: number, x: number, y: number, w: number, h: number): Uint8ClampedArray {
    const out = new Uint8ClampedArray(w * h * 4);
    for (let row = 0; row < h; row++) {
        const src = ((y + row) * sw + x) * 4;
        out.set(rgba.subarray(src, src + w * 4), row * w * 4);
    }
    return out;
}

/** 采样单框 ROI 外接矩形边缘中位色作为透视矫正越界填充背景（局部背景，避免整图边缘色在多底色图误用） */
function estimateBoxBgColor(
    rgba: Uint8ClampedArray, sw: number, sh: number, quad: readonly (readonly [number, number])[]
): [number, number, number] {
    if (!quad.length) return [255, 255, 255];
    let minX = sw, minY = sh, maxX = 0, maxY = 0;
    for (const [px, py] of quad) {
        if (px < minX) minX = px;
        if (py < minY) minY = py;
        if (px > maxX) maxX = px;
        if (py > maxY) maxY = py;
    }
    const x0 = Math.max(0, Math.min(sw - 1, Math.floor(minX) - 2));
    const y0 = Math.max(0, Math.min(sh - 1, Math.floor(minY) - 2));
    const x1 = Math.max(0, Math.min(sw - 1, Math.ceil(maxX) + 2));
    const y1 = Math.max(0, Math.min(sh - 1, Math.ceil(maxY) + 2));
    const rs: number[] = [], gs: number[] = [], bs: number[] = [];
    const sample = (x: number, y: number): void => {
        const i = (y * sw + x) * 4;
        rs.push(rgba[i]); gs.push(rgba[i + 1]); bs.push(rgba[i + 2]);
    };
    const stepX = Math.max(1, Math.floor((x1 - x0 + 1) / 24));
    const stepY = Math.max(1, Math.floor((y1 - y0 + 1) / 24));
    for (let x = x0; x <= x1; x += stepX) { sample(x, y0); sample(x, y1); }
    for (let y = y0; y <= y1; y += stepY) { sample(x0, y); sample(x1, y); }
    if (!rs.length) return [255, 255, 255];
    const med = (a: number[]): number => { a.sort((p, q) => p - q); return a[Math.floor(a.length / 2)] ?? 255; };
    return [med(rs), med(gs), med(bs)];
}

/** 估算单行右侧 padding 归一化值：浅底返回 1，深色底返回采样背景归一化值避免强黑白阶跃 */
function estimateRowPadValue(rgba: Uint8ClampedArray, w: number, h: number): number {
    const pts: [number, number][] = [[0, 0], [w - 1, 0], [0, h - 1], [w - 1, h - 1]];
    const lums = pts.map(([x, y]) => {
        const i = ((Math.min(h - 1, y) * w) + Math.min(w - 1, x)) * 4;
        return 0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2];
    }).sort((a, b) => a - b);
    const med = (lums[1] + lums[2]) / 2;
    return med < 128 ? (med / 255 - 0.5) / 0.5 : 1;
}

async function runDetTile(
    tileRgba: Uint8ClampedArray, tw: number, th: number, offsetY: number, p: OcrDetParams
): Promise<{
    probMap: Float32Array; probW: number; probH: number;
    resizeW: number; resizeH: number; scaleX: number; scaleY: number;
    boxes: OcrBox[]; funnel: { cc: number; sizeOk: number; scoreOk: number; final: number };
}> {
    if (!detSession) throw new Error('检测模型会话未初始化');
    // WebGPU 模式启用离散尺寸分桶，避免每次截图尺寸不同触发 Shader 重编译
    const { resizeW, resizeH, padW, padH, scaleX, scaleY } = computeDetResize(tw, th, p.limit_side_len, backendState.det === 'webgpu');
    const chw = buildDetTensorCHW(tileRgba, tw, th, padW, padH, resizeW, resizeH);
    const tensor = new ort.Tensor('float32', chw, [1, 3, padH, padW]);
    let result: ort.Tensor | null = null;
    try {
        result = await runWithFallback('det', async s => {
            const out = await s.run({ [s.inputNames[0]]: tensor });
            return out[s.outputNames[0]];
        });
        const dims = result.dims;
        const probH = dims.length >= 4 ? dims[2] : padH;
        const probW = dims.length >= 4 ? dims[3] : padW;
        const probMap = Float32Array.from(result.data as Float32Array);
        const db = dbPostProcess(probMap, probW, probH, p, scaleX, scaleY, tw, offsetY, 1, offsetY + th);
        return { probMap, probW, probH, resizeW, resizeH, scaleX, scaleY, boxes: db.boxes, funnel: db.funnel };
    } finally {
        disposeTensor(tensor);
        disposeTensor(result);
    }
}

async function handleDetect(msg: Extract<OcrWorkerRequest, { type: 'detect' }>): Promise<void> {
    const { reqId, rgba, width: origW, height: origH, detParams: p } = msg;
    if (!detSession) throw new Error('请先加载 det.onnx 模型');
    cachedImage = { rgba, width: origW, height: origH };
    lastDetTiles = [];
    lastBoostTile = null;
    const aspect = origH / Math.max(1, origW);
    const useTiling = aspect > 2.4 && origH > p.limit_side_len;
    const tiles: { y: number; h: number }[] = [];
    if (useTiling) {
        const tileH = Math.min(p.limit_side_len, Math.max(480, Math.round(origW * 1.45)));
        const overlap = Math.min(180, Math.round(tileH * 0.18));
        const stride = Math.max(120, tileH - overlap);
        for (let y = 0; y < origH; y += stride) {
            const h = Math.min(tileH, origH - y);
            tiles.push({ y, h });
            if (y + h >= origH) break;
        }
    } else tiles.push({ y: 0, h: origH });

    let first: Awaited<ReturnType<typeof runDetTile>> | null = null;
    const rawBoxes: OcrBox[] = [];
    const funnel = { cc: 0, sizeOk: 0, scoreOk: 0, final: 0 };
    for (let i = 0; i < tiles.length; i++) {
        const { y, h } = tiles[i];
        const tileRgba = y === 0 && h === origH ? rgba : cropRgba(rgba, origW, 0, y, origW, h);
        const res = await runDetTile(tileRgba, origW, h, y, p);
        if (!first) first = res;
        if (i < MAX_CACHED_DET_TILES) {
            lastDetTiles.push({
                probMap: res.probMap, probW: res.probW, probH: res.probH,
                scaleX: res.scaleX, scaleY: res.scaleY, origW, tileH: h, offsetY: y
            });
        }
        rawBoxes.push(...res.boxes);
        funnel.cc += res.funnel.cc; funnel.sizeOk += res.funnel.sizeOk; funnel.scoreOk += res.funnel.scoreOk;
        post({ type: 'progress', stage: 'det', current: i + 1, total: tiles.length });
    }
    // 小字与底部边缘 2× 增强重检：先跳过空白底部，仅裁取未被首轮覆盖的墨迹区，零精度损失
    let boostCount = 0;
    if (p.tiny_boost) {
        const inkBounds = findBottomUncoveredInk(rgba, origW, origH, rawBoxes);
        const roi = inkBounds ? prepareBottomTinyBoostRoi(rgba, origW, origH, 16, inkBounds) : null;
        if (roi) {
            const boosted = await runDetTile(roi.rgba, roi.width, roi.height, 0, tinyBoostDetParams(p));
            const mapped = mapBoostBoxesToOrig(boosted.boxes, roi);
            boostCount = mapped.length;
            rawBoxes.push(...mapped);
            // 缓存 ROI 概率图供 repost 参数迭代复用（不保留 ROI 像素副本以节省内存）
            lastBoostTile = {
                probMap: boosted.probMap, probW: boosted.probW, probH: boosted.probH,
                scaleX: boosted.scaleX, scaleY: boosted.scaleY,
                roi: { ...roi, rgba: new Uint8ClampedArray(0) }
            };
        }
        post({ type: 'progress', stage: 'det', current: tiles.length + 1, total: tiles.length + 1 });
    }
    const boxes = nmsBoxes(rawBoxes, p.nms_iou).map((b, i) => ({ ...b, id: i + 1 }));
    funnel.final = boxes.length;
    const f = first!;
    // 主线程可视化副本与 Worker 缓存分离：Transferable 会 detach 原缓冲，绝不能直接移交缓存中的 probMap
    const probForMain = f.probMap.slice();
    post({
        type: 'detDone', reqId,
        probMap: probForMain, padW: f.probW, padH: f.probH, resizeW: f.resizeW, resizeH: f.resizeH,
        scaleX: f.scaleX, scaleY: f.scaleY, boxes, funnel, tiles: tiles.length, boostCount
    }, [probForMain.buffer]);
}

type RecWarp = ReturnType<typeof warpPerspectiveBilinearPixels>;
type RecDecoded = ReturnType<typeof ctcDecodeReal>;
type RecSample = { warp: RecWarp };

/** 一次 ONNX 推理多条文本行；按实际输入宽度比例截断尾部补白帧；批量不受支持时自动降级逐条 */
async function runRecBatch(samples: RecSample[], dict: string[], decoder: CtcDecoder): Promise<RecDecoded[]> {
    const bucketed = backendState.rec === 'webgpu';
    const padValues = samples.map(s => estimateRowPadValue(s.warp.rgba, s.warp.width, s.warp.height));
    const inferOne = async (tensor: ort.Tensor): Promise<ort.Tensor> =>
        runWithFallback('rec', async s => {
            const out = await s.run({ [s.inputNames[0]]: tensor });
            return out[s.outputNames[0]];
        });
    // 按输入宽度比例截断有效时间步，不硬编码 stride=8（兼容 stride=4 模型输出）
    const validSteps = (outT: number, inputW: number, s: RecSample): number =>
        Math.min(outT, Math.ceil(outT * (s.warp.width / Math.max(1, inputW))) + 1);
    const runOne = async (s: RecSample, idx: number, preChw?: Float32Array): Promise<RecDecoded> => {
        const w = s.warp;
        const bucketW = bucketed ? recBucketWidth(w.width) : w.width;
        // WebGPU 分桶直接写入目标桶宽度缓冲，避免 chw → buildRecBatchTensor 二次分配拷贝
        const data = bucketed
            ? buildRecTensorCHW(w.rgba, w.width, w.height, bucketW, padValues[idx])
            : (preChw || buildRecTensorCHW(w.rgba, w.width, w.height));
        const tensor = new ort.Tensor('float32', data, [1, 3, 48, bucketW]);
        let result: ort.Tensor | null = null;
        try {
            result = await inferOne(tensor);
            const outDims = result.dims;
            const outT = outDims.length >= 3 ? outDims[1] : w.T;
            const T = Math.min(outT, validSteps(outT, bucketW, s));
            const C = outDims.length >= 3 ? outDims[2] : dict.length + 2;
            return ctcDecodeReal(result.data as Float32Array, T, C, dict, decoder);
        } finally {
            disposeTensor(tensor);
            disposeTensor(result);
        }
    };
    if (samples.length === 1) return [await runOne(samples[0], 0)];
    const warps = samples.map(s => s.warp);
    // 进入批量前统一预计算 CHW，批量失败降级逐条时直接复用
    const chws = warps.map(w => buildRecTensorCHW(w.rgba, w.width, w.height));
    if (!supportsBatch) {
        const out: RecDecoded[] = [];
        for (let i = 0; i < samples.length; i++) out.push(await runOne(samples[i], i, chws[i]));
        return out;
    }
    try {
        const bucketWidth = bucketed ? recBucketWidth(Math.max(...warps.map(w => w.width))) : undefined;
        const batch = buildRecBatchTensor(
            warps.map((w, i) => ({ chw: chws[i], width: w.width, padValue: padValues[i] })), 48, bucketWidth
        );
        const tensor = new ort.Tensor('float32', batch.data, [batch.n, 3, batch.h, batch.w]);
        let result: ort.Tensor | null = null;
        try {
            result = await inferOne(tensor);
            const dims = result.dims;
            const outT = dims.length >= 3 ? dims[1] : warps[0].T;
            const C = dims.length >= 3 ? dims[2] : dict.length + 2;
            const data = result.data as Float32Array;
            const stride = outT * C;
            if (data.length < warps.length * stride) throw new Error('批量输出尺寸不符');
            return samples.map((s, i) =>
                ctcDecodeReal(data.subarray(i * stride, (i + 1) * stride),
                    Math.min(outT, validSteps(outT, batch.w, s)), C, dict, decoder));
        } finally {
            disposeTensor(tensor);
            disposeTensor(result);
        }
    } catch (err) {
        const msg = String((err as Error)?.message || err);
        // 仅当错误特征指向“模型不支持动态 batch”时锁存关闭批量；设备丢失 / OOM 保留批量能力
        if (!/device|memory|oom|lost|allocation|out of/i.test(msg)
            && /batch|dim|shape|size|input|unsupported|not support|invalid/i.test(msg)) {
            supportsBatch = false;
        }
        const out: RecDecoded[] = [];
        for (let i = 0; i < samples.length; i++) out.push(await runOne(samples[i], i, chws[i]));
        return out;
    }
}

async function handleRecognize(msg: Extract<OcrWorkerRequest, { type: 'recognize' }>): Promise<void> {
    const { reqId, boxes, recParams } = msg;
    if (!recSession) throw new Error('请先加载 rec.onnx 模型');
    const dict = activeDict.length ? activeDict : (msg.dict || []);
    if (!dict.length) throw new Error('识别字典未加载，请重新加载模型档位');
    const source = msg.useCachedImage && cachedImage
        ? cachedImage
        : (msg.rgba && msg.width && msg.height ? { rgba: msg.rgba, width: msg.width, height: msg.height } : null);
    if (!source) throw new Error('识别源图缺失，请先执行检测');
    if (!msg.useCachedImage) cachedImage = source;
    const { rgba, width, height } = source;
    // 每个文本框独立采样其 ROI 边缘背景色，避免多底色图像整图边缘色污染局部填充
    const bgColors = boxes.map(b => estimateBoxBgColor(rgba, width, height, b.unclipQuad));
    const warps: RecWarp[] = boxes.map((b, i) =>
        warpPerspectiveBilinearPixels(rgba, width, height, b.unclipQuad, 48, 2400, recParams.vert_ratio, b.forcedDir || 'auto', bgColors[i]));
    const decoded: (RecDecoded | null)[] = new Array(boxes.length).fill(null);
    const indices = warps.map((_, i) => i);
    let done = 0;
    const bucketed = backendState.rec === 'webgpu';
    const firstBatches = groupRecBatches(warps, bucketed);
    for (const batch of firstBatches) {
        const samples = batch.map(i => ({ warp: warps[i] }));
        const res = await runRecBatch(samples, dict, recParams.decoder);
        batch.forEach((i, j) => { decoded[i] = res[j]; });
        done += batch.length;
        if (boxes.length > 4 || done === boxes.length) post({ type: 'progress', stage: 'rec', current: done, total: boxes.length });
    }
    // 竖排双方向自动择优：仅低置信度/空结果补跑 CW，同样按宽度分桶批量推理
    const retries = indices.filter(i => {
        const d = decoded[i]!;
        return warps[i].rotated && (boxes[i].forcedDir || 'auto') === 'auto' && (d.score < 0.88 || !d.text.trim());
    });
    const cwWarps = retries.map(i => warpPerspectiveBilinearPixels(rgba, width, height, boxes[i].unclipQuad, 48, 2400, recParams.vert_ratio, 'cw', bgColors[i]));
    const cwBatches = groupRecBatches(cwWarps, bucketed);
    let retryDone = 0;
    for (const batch of cwBatches) {
        const samples = batch.map(j => ({ warp: cwWarps[j] }));
        const res = await runRecBatch(samples, dict, recParams.decoder);
        batch.forEach((j, k) => {
            const i = retries[j];
            const prev = decoded[i]!;
            const cand = res[k];
            if (cand.score > prev.score + 0.02 || (!prev.text.trim() && cand.text.trim())) {
                warps[i] = cwWarps[j];
                decoded[i] = cand;
            }
        });
        retryDone += batch.length;
        post({ type: 'progress', stage: 'rec', current: retryDone, total: retries.length });
    }
    const includeCrops = !!msg.includeCrops;
    const items: OcrRecItem[] = indices.map(i => {
        const b = boxes[i], warp = warps[i], d = decoded[i]!;
        return {
            ...b, detScore: b.score,
            recW: warp.width, T: warp.T, rotated: warp.rotated, orientLabel: warp.orientLabel,
            cropRgba: includeCrops ? warp.rgba : new Uint8ClampedArray(0),
            cropW: warp.width, cropH: warp.height,
            text: d.text, score: d.score, geoScore: d.geoScore, chars: d.chars,
            dropped: d.score < recParams.drop_score
        };
    });
    if (includeCrops) {
        // 各 cropRgba.buffer 去重后放入 Transferable 列表，避免结构化克隆大像素数组
        const seen = new Set<ArrayBufferLike>();
        const transfer: Transferable[] = [];
        for (const it of items) {
            const buf = it.cropRgba.buffer;
            if (!seen.has(buf)) { seen.add(buf); transfer.push(buf as ArrayBuffer); }
        }
        post({ type: 'recDone', reqId, items }, transfer);
    } else {
        post({ type: 'recDone', reqId, items });
    }
}

function handleGetCrop(msg: Extract<OcrWorkerRequest, { type: 'getCrop' }>): void {
    if (!cachedImage) throw new Error('识别源图缺失，请先执行检测');
    const { rgba, width, height } = cachedImage;
    const bgColor = estimateBoxBgColor(rgba, width, height, msg.box.unclipQuad);
    const warp = warpPerspectiveBilinearPixels(rgba, width, height, msg.box.unclipQuad, 48, 2400, msg.vertRatio, msg.box.forcedDir || 'auto', bgColor);
    post({ type: 'cropDone', reqId: msg.reqId, rgba: warp.rgba, width: warp.width, height: warp.height }, [warp.rgba.buffer as ArrayBuffer]);
}

function handleRepost(msg: Extract<OcrWorkerRequest, { type: 'repost' }>): void {
    if (!lastDetTiles.length) throw new Error('尚无首轮概率图，无法复用重算');
    const p = msg.detParams;
    const raw: OcrBox[] = [];
    const funnel = { cc: 0, sizeOk: 0, scoreOk: 0, final: 0 };
    for (const t of lastDetTiles) {
        const db = dbPostProcess(
            t.probMap, t.probW, t.probH, p,
            t.scaleX, t.scaleY, t.origW, t.offsetY, 1, t.offsetY + t.tileH
        );
        raw.push(...db.boxes);
        funnel.cc += db.funnel.cc; funnel.sizeOk += db.funnel.sizeOk; funnel.scoreOk += db.funnel.scoreOk;
    }
    if (lastBoostTile && p.tiny_boost) {
        const b = lastBoostTile;
        const bp = tinyBoostDetParams(p);
        const db = dbPostProcess(
            b.probMap, b.probW, b.probH, bp,
            b.scaleX, b.scaleY, b.roi.width, 0, 1, b.roi.height
        );
        raw.push(...mapBoostBoxesToOrig(db.boxes, b.roi));
        funnel.cc += db.funnel.cc; funnel.sizeOk += db.funnel.sizeOk; funnel.scoreOk += db.funnel.scoreOk;
    }
    const boxes = nmsBoxes(raw, p.nms_iou).map((b, i) => ({ ...b, id: i + 1 }));
    funnel.final = boxes.length;
    post({ type: 'repostDone', reqId: msg.reqId, boxes, funnel });
}

async function handleWorkerMessage(msg: OcrWorkerRequest): Promise<void> {
    try {
        if (msg.type === 'init') {
            ort.env.wasm.wasmPaths = msg.wasmPaths;
            // 仅跨源隔离（COOP/COEP）页面启用多线程 WASM，普通静态服务器安全保持单线程
            const hw = (self as unknown as { navigator?: { hardwareConcurrency?: number } }).navigator?.hardwareConcurrency || 2;
            ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, Math.max(1, hw)) : 1;
            if (msg.forceWasm !== undefined) backendState.forceWasm = msg.forceWasm;
            post({ type: 'ready', reqId: msg.reqId });
            return;
        }
        if (msg.type === 'release') {
            await releaseSessions();
            cachedImage = null;
            backendState.det = 'wasm';
            backendState.rec = 'wasm';
            post({ type: 'released', reqId: msg.reqId, backend: { ...backendState } });
            return;
        }
        if (msg.type === 'loadTier') {
            try {
                // 切换档位或强制后端时先释放旧会话，防止内存叠加 OOM
                await releaseSessions();
                if (msg.forceWasm !== undefined) backendState.forceWasm = msg.forceWasm;
                backendState.gpuAdapter = backendState.forceWasm ? false : await detectWebGpuAdapter();
                webgpuFallbackUsed.det = false;
                webgpuFallbackUsed.rec = false;
                detBuffer = msg.det;
                recBuffer = msg.rec;
                const det = await createTierSession(detBuffer, 'det');
                detSession = det;
                const rec = await createTierSession(recBuffer, 'rec');
                recSession = rec;
                activeTier = msg.tier;
                const dict = msg.dict.replace(/\r/g, '').split('\n');
                if (dict[dict.length - 1] === '') dict.pop();
                activeDict = dict;
                // WASM 会话内部已拷贝权重，释放冗余模型缓冲避免双份常驻内存
                if (backendState.det === 'wasm') detBuffer = null;
                if (backendState.rec === 'wasm') recBuffer = null;
                if (msg.forceWasm === true) { detBuffer = null; recBuffer = null; }
                post({ type: 'tierReady', reqId: msg.reqId, tier: activeTier, dictLen: activeDict.length, backend: { ...backendState } });
            } catch (err) {
                // 任意创建/预热异常：释放半初始化会话并复位全部状态，确保主线程收到带 reqId 的错误而非悬挂
                try { await releaseSessions(); } catch { /* ignore */ }
                cachedImage = null;
                backendState.det = 'wasm';
                backendState.rec = 'wasm';
                backendState.gpuAdapter = false;
                webgpuFallbackUsed.det = false;
                webgpuFallbackUsed.rec = false;
                throw err;
            }
            return;
        }
        if (msg.type === 'detect') await handleDetect(msg);
        else if (msg.type === 'recognize') await handleRecognize(msg);
        else if (msg.type === 'getCrop') handleGetCrop(msg);
        else if (msg.type === 'repost') handleRepost(msg);
    } catch (err) {
        post({ type: 'error', message: (err as Error).message || String(err), reqId: 'reqId' in msg ? msg.reqId : undefined });
    }
}

// Worker 消息串行队列：旧图 detect/recognize 与切档 loadTier 绝不交错执行，避免共享会话状态被并发污染
let messageQueue: Promise<void> = Promise.resolve();
self.onmessage = (e: MessageEvent<OcrWorkerRequest>) => {
    const msg = e.data;
    messageQueue = messageQueue.then(() => handleWorkerMessage(msg));
};
