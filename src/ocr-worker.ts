/* PP-OCRv6 ONNX Web Worker：仅 WASM 后端，推理与会话生命周期完全在后台线程 */
/// <reference lib="webworker" />
import * as ort from 'onnxruntime-web/wasm';
import {
    buildDetTensorCHW, buildRecTensorCHW, computeDetResize, ctcDecodeReal, dbPostProcess,
    mapBoostBoxesToOrig, nmsBoxes, prepareBottomTinyBoostRoi, tinyBoostDetParams,
    warpPerspectiveBilinearPixels
} from './ocr-core';
import type { OcrBox, OcrDetParams, OcrRecItem, OcrRecParams, OcrTier } from './ocr-core';

export type OcrWorkerRequest =
    | { type: 'init'; wasmPaths: string }
    | { type: 'loadTier'; tier: OcrTier; det: ArrayBuffer; rec: ArrayBuffer; dict: string }
    | { type: 'release' }
    | { type: 'detect'; reqId: number; rgba: Uint8ClampedArray; width: number; height: number; detParams: OcrDetParams }
    | { type: 'recognize'; reqId: number; rgba: Uint8ClampedArray; width: number; height: number; boxes: OcrBox[]; recParams: OcrRecParams; dict: string[] }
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
    // 小字与底部边缘 2× 增强重检：独立低阈值补检后经包含度感知 NMS 合并去重
    let boostCount = 0;
    if (p.tiny_boost) {
        const roi = prepareBottomTinyBoostRoi(rgba, origW, origH);
        if (roi) {
            const boosted = await runDetTile(roi.rgba, roi.width, roi.height, 0, tinyBoostDetParams(p));
            const mapped = mapBoostBoxesToOrig(boosted.boxes, roi);
            boostCount = mapped.length;
            rawBoxes.push(...mapped);
            post({ type: 'progress', stage: 'det', current: tiles.length + 1, total: tiles.length + 1 });
        }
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

async function handleRecognize(msg: Extract<OcrWorkerRequest, { type: 'recognize' }>): Promise<void> {
    const { reqId, rgba, width, height, boxes, recParams, dict } = msg;
    if (!recSession) throw new Error('请先加载 rec.onnx 模型');
    const items: OcrRecItem[] = [];
    const runOne = async (warp: ReturnType<typeof warpPerspectiveBilinearPixels>) => {
        const chw = buildRecTensorCHW(warp.rgba, warp.width, warp.height);
        const tensor = new ort.Tensor('float32', chw, [1, 3, 48, warp.width]);
        const out = await recSession!.run({ [recSession!.inputNames[0]]: tensor });
        const result = out[recSession!.outputNames[0]];
        const dims = result.dims;
        const T = dims.length >= 3 ? dims[1] : warp.T;
        const C = dims.length >= 3 ? dims[2] : dict.length + 2;
        return ctcDecodeReal(result.data as Float32Array, T, C, dict, recParams.decoder);
    };
    for (let i = 0; i < boxes.length; i++) {
        const b = boxes[i];
        const prefDir = b.forcedDir || 'auto';
        let warp = warpPerspectiveBilinearPixels(rgba, width, height, b.unclipQuad, 48, 2400, recParams.vert_ratio, prefDir);
        let decoded = await runOne(warp);
        // 竖排双方向自动择优：首个 CCW 置信度 ≥0.88 且非空则早退，仅低置信度/空结果跑 CW
        if (warp.rotated && prefDir === 'auto' && (decoded.score < 0.88 || !decoded.text.trim())) {
            const warpCW = warpPerspectiveBilinearPixels(rgba, width, height, b.unclipQuad, 48, 2400, recParams.vert_ratio, 'cw');
            const decCW = await runOne(warpCW);
            if (decCW.score > decoded.score + 0.02 || (!decoded.text.trim() && decCW.text.trim())) {
                warp = warpCW;
                decoded = decCW;
            }
        }
        items.push({
            ...b, detScore: b.score,
            recW: warp.width, T: warp.T, rotated: warp.rotated, orientLabel: warp.orientLabel,
            cropRgba: warp.rgba, cropW: warp.width, cropH: warp.height,
            text: decoded.text, score: decoded.score, geoScore: decoded.geoScore, chars: decoded.chars,
            dropped: decoded.score < recParams.drop_score
        });
        if (boxes.length > 4 || i % 2 === 0) post({ type: 'progress', stage: 'rec', current: i + 1, total: boxes.length });
    }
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
