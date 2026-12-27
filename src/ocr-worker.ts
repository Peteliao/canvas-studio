/* PP-OCRv6 ONNX Web Worker：仅 WASM 后端，推理与会话生命周期完全在后台线程 */
/// <reference lib="webworker" />
import * as ort from 'onnxruntime-web/wasm';
import {
    buildDetTensorCHW, buildRecBatchTensor, buildRecTensorCHW, computeDetResize, ctcDecodeReal, dbPostProcess, groupRecBatches,
    findBottomUncoveredInk, mapBoostBoxesToOrig, nmsBoxes, prepareBottomTinyBoostRoi, tinyBoostDetParams,
    warpPerspectiveBilinearPixels
} from './ocr-core';
import type { CtcDecoder, OcrBox, OcrDetParams, OcrRecItem, OcrRecParams, OcrTier } from './ocr-core';

export type OcrWorkerRequest =
    | { type: 'init'; wasmPaths: string }
    | { type: 'loadTier'; tier: OcrTier; det: ArrayBuffer; rec: ArrayBuffer; dict: string }
    | { type: 'release' }
    | { type: 'detect'; reqId: number; rgba: Uint8ClampedArray; width: number; height: number; detParams: OcrDetParams }
    | { type: 'recognize'; reqId: number; rgba?: Uint8ClampedArray; width?: number; height?: number; useCachedImage?: boolean; boxes: OcrBox[]; recParams: OcrRecParams; dict: string[] }
    | { type: 'repost'; reqId: number; detParams: OcrDetParams; origW: number; offsetY?: number };

export type OcrWorkerResponse =
    | { type: 'ready' }
    | { type: 'tierReady'; tier: OcrTier; dictLen: number }
    | { type: 'progress'; stage: 'det' | 'rec'; current: number; total: number }
    | {
        type: 'detDone'; reqId: number;
        probMap: Float32Array; padW: number; padH: number; resizeW: number; resizeH: number;
        scaleX: number; scaleY: number; boxes: OcrBox[];
        funnel: { cc: number; sizeOk: number; scoreOk: number; final: number };
        tiles: number; boostCount: number;
    }
    | { type: 'recDone'; reqId: number; items: OcrRecItem[] }
    | { type: 'repostDone'; reqId: number; boxes: OcrBox[]; funnel: { cc: number; sizeOk: number; scoreOk: number; final: number } }
    | { type: 'error'; message: string; reqId?: number };

let detSession: ort.InferenceSession | null = null;
let recSession: ort.InferenceSession | null = null;
let activeTier: OcrTier | null = null;
let lastDet: { probMap: Float32Array; probW: number; probH: number; scaleX: number; scaleY: number; origW: number } | null = null;
// Worker 常驻当前源图，后续 recognize / 单框重识不再跨线程重复拷贝整图
let cachedImage: { rgba: Uint8ClampedArray; width: number; height: number } | null = null;

function post(msg: OcrWorkerResponse, transfer?: Transferable[]): void {
    (self as unknown as DedicatedWorkerGlobalScope).postMessage(msg, transfer || []);
}

async function releaseSessions(): Promise<void> {
    const old = [detSession, recSession];
    detSession = null;
    recSession = null;
    activeTier = null;
    lastDet = null;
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

async function runDetTile(
    tileRgba: Uint8ClampedArray, tw: number, th: number, offsetY: number, p: OcrDetParams
): Promise<{
    probMap: Float32Array; probW: number; probH: number;
    resizeW: number; resizeH: number; scaleX: number; scaleY: number;
    boxes: OcrBox[]; funnel: { cc: number; sizeOk: number; scoreOk: number; final: number };
}> {
    if (!detSession) throw new Error('检测模型会话未初始化');
    const { resizeW, resizeH, padW, padH, scaleX, scaleY } = computeDetResize(tw, th, p.limit_side_len);
    const chw = buildDetTensorCHW(tileRgba, tw, th, padW, padH, resizeW, resizeH);
    const tensor = new ort.Tensor('float32', chw, [1, 3, padH, padW]);
    const out = await detSession.run({ [detSession.inputNames[0]]: tensor });
    const result = out[detSession.outputNames[0]];
    const dims = result.dims;
    const probH = dims.length >= 4 ? dims[2] : padH;
    const probW = dims.length >= 4 ? dims[3] : padW;
    const probMap = Float32Array.from(result.data as Float32Array);
    const db = dbPostProcess(probMap, probW, probH, p, scaleX, scaleY, tw, offsetY);
    return { probMap, probW, probH, resizeW, resizeH, scaleX, scaleY, boxes: db.boxes, funnel: db.funnel };
}

async function handleDetect(msg: Extract<OcrWorkerRequest, { type: 'detect' }>): Promise<void> {
    const { reqId, rgba, width: origW, height: origH, detParams: p } = msg;
    if (!detSession) throw new Error('请先加载 det.onnx 模型');
    cachedImage = { rgba, width: origW, height: origH };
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
        }
        post({ type: 'progress', stage: 'det', current: tiles.length + 1, total: tiles.length + 1 });
    }
    const boxes = nmsBoxes(rawBoxes, p.nms_iou).map((b, i) => ({ ...b, id: i + 1 }));
    funnel.final = boxes.length;
    const f = first!;
    lastDet = { probMap: f.probMap, probW: f.probW, probH: f.probH, scaleX: f.scaleX, scaleY: f.scaleY, origW };
    post({
        type: 'detDone', reqId,
        probMap: f.probMap, padW: f.probW, padH: f.probH, resizeW: f.resizeW, resizeH: f.resizeH,
        scaleX: f.scaleX, scaleY: f.scaleY, boxes, funnel, tiles: tiles.length, boostCount
    }, [f.probMap.buffer]);
}

type RecWarp = ReturnType<typeof warpPerspectiveBilinearPixels>;
type RecDecoded = ReturnType<typeof ctcDecodeReal>;
type RecSample = { warp: RecWarp; validT: number };

/** 一次 ONNX 推理多条文本行；按各自有效时间步截断尾部补白帧；批量不受支持时自动降级逐条 */
async function runRecBatch(samples: RecSample[], dict: string[], decoder: CtcDecoder): Promise<RecDecoded[]> {
    const runOne = async (s: RecSample): Promise<RecDecoded> => {
        const w = s.warp;
        const tensor = new ort.Tensor('float32', buildRecTensorCHW(w.rgba, w.width, w.height), [1, 3, 48, w.width]);
        const out = await recSession!.run({ [recSession!.inputNames[0]]: tensor });
        const result = out[recSession!.outputNames[0]];
        const dims = result.dims;
        const T = Math.min(dims.length >= 3 ? dims[1] : w.T, s.validT);
        const C = dims.length >= 3 ? dims[2] : dict.length + 2;
        return ctcDecodeReal(result.data as Float32Array, T, C, dict, decoder);
    };
    if (samples.length === 1) return [await runOne(samples[0])];
    const warps = samples.map(s => s.warp);
    try {
        const batch = buildRecBatchTensor(warps.map(w => ({ chw: buildRecTensorCHW(w.rgba, w.width, w.height), width: w.width })), 48);
        const tensor = new ort.Tensor('float32', batch.data, [batch.n, 3, batch.h, batch.w]);
        const out = await recSession!.run({ [recSession!.inputNames[0]]: tensor });
        const result = out[recSession!.outputNames[0]];
        const dims = result.dims;
        const T = dims.length >= 3 ? dims[1] : warps[0].T;
        const C = dims.length >= 3 ? dims[2] : dict.length + 2;
        const data = result.data as Float32Array;
        const stride = T * C;
        if (data.length < warps.length * stride) throw new Error('批量输出尺寸不符');
        return samples.map((s, i) =>
            ctcDecodeReal(data.subarray(i * stride, (i + 1) * stride), Math.min(T, s.validT), C, dict, decoder));
    } catch {
        const out: RecDecoded[] = [];
        for (const s of samples) out.push(await runOne(s));
        return out;
    }
}

async function handleRecognize(msg: Extract<OcrWorkerRequest, { type: 'recognize' }>): Promise<void> {
    const { reqId, boxes, recParams, dict } = msg;
    if (!recSession) throw new Error('请先加载 rec.onnx 模型');
    const source = msg.useCachedImage && cachedImage
        ? cachedImage
        : (msg.rgba && msg.width && msg.height ? { rgba: msg.rgba, width: msg.width, height: msg.height } : null);
    if (!source) throw new Error('识别源图缺失，请先执行检测');
    if (!msg.useCachedImage) cachedImage = source;
    const { rgba, width, height } = source;
    const warps: RecWarp[] = boxes.map(b =>
        warpPerspectiveBilinearPixels(rgba, width, height, b.unclipQuad, 48, 2400, recParams.vert_ratio, b.forcedDir || 'auto'));
    const decoded: (RecDecoded | null)[] = new Array(boxes.length).fill(null);
    const indices = warps.map((_, i) => i);
    let done = 0;
    const firstBatches = groupRecBatches(warps);
    for (const batch of firstBatches) {
        const samples = batch.map(i => ({ warp: warps[i], validT: Math.min(4096, warps[i].T + 2) }));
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
    const cwWarps = retries.map(i => warpPerspectiveBilinearPixels(rgba, width, height, boxes[i].unclipQuad, 48, 2400, recParams.vert_ratio, 'cw'));
    for (const batch of groupRecBatches(cwWarps)) {
        const samples = batch.map(j => ({ warp: cwWarps[j], validT: Math.min(4096, cwWarps[j].T + 2) }));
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
    }
    const items: OcrRecItem[] = indices.map(i => {
        const b = boxes[i], warp = warps[i], d = decoded[i]!;
        return {
            ...b, detScore: b.score,
            recW: warp.width, T: warp.T, rotated: warp.rotated, orientLabel: warp.orientLabel,
            cropRgba: warp.rgba, cropW: warp.width, cropH: warp.height,
            text: d.text, score: d.score, geoScore: d.geoScore, chars: d.chars,
            dropped: d.score < recParams.drop_score
        };
    });
    post({ type: 'recDone', reqId, items });
}

function handleRepost(msg: Extract<OcrWorkerRequest, { type: 'repost' }>): void {
    if (!lastDet) throw new Error('尚无首轮概率图，无法复用重算');
    const db = dbPostProcess(
        lastDet.probMap, lastDet.probW, lastDet.probH, msg.detParams,
        lastDet.scaleX, lastDet.scaleY, msg.origW, msg.offsetY || 0
    );
    post({ type: 'repostDone', reqId: msg.reqId, boxes: db.boxes, funnel: db.funnel });
}

self.onmessage = async (e: MessageEvent<OcrWorkerRequest>) => {
    const msg = e.data;
    try {
        if (msg.type === 'init') {
            ort.env.wasm.wasmPaths = msg.wasmPaths;
            ort.env.wasm.numThreads = 1; // 无需 COOP/COEP，普通静态服务器即可离线运行
            post({ type: 'ready' });
            return;
        }
        if (msg.type === 'release') {
            await releaseSessions();
            cachedImage = null;
            post({ type: 'tierReady', tier: 'tiny', dictLen: 0 });
            return;
        }
        if (msg.type === 'loadTier') {
            // 切换档位时先释放旧 WASM 会话，防止内存叠加 OOM
            await releaseSessions();
            const ortOpts: ort.InferenceSession.SessionOptions = {
                executionProviders: ['wasm'],
                graphOptimizationLevel: 'all',
                executionMode: 'sequential'
            };
            const det = await ort.InferenceSession.create(msg.det, ortOpts);
            try {
                const rec = await ort.InferenceSession.create(msg.rec, ortOpts);
                detSession = det;
                recSession = rec;
                activeTier = msg.tier;
                const dict = msg.dict.replace(/\r/g, '').split('\n');
                if (dict[dict.length - 1] === '') dict.pop();
                post({ type: 'tierReady', tier: activeTier, dictLen: dict.length });
            } catch (err) {
                await det.release();
                throw err;
            }
            return;
        }
        if (msg.type === 'detect') await handleDetect(msg);
        else if (msg.type === 'recognize') await handleRecognize(msg);
        else if (msg.type === 'repost') handleRepost(msg);
    } catch (err) {
        post({ type: 'error', message: (err as Error).message || String(err), reqId: 'reqId' in msg ? msg.reqId : undefined });
    }
};
