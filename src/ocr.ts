/* Canvas Studio · PP-OCRv6 三段式 OCR 工作台与画布融合（纯本地离线） */
import { state } from './state';
import { buildElement, makeFill, makeLine, makeStroke, nextZIndex, selectedEls } from './model';
import { setSelection } from './selection';
import { elementLocalToWorld } from './geometry';
import { commit } from './history';
import { renderAll } from './render';
import { updateUI } from './panel';
import { createTable, normalizeRatios } from './table-core';
import { analyzeCadDrawing, cadAnnotationHitCount, cadStrongAnnotationCount, exportCadToDXF, exportCadToSVG, isRectEdgeLine } from './ocr-cad-core';
import type { OcrCadResult } from './ocr-cad-core';
import { round2, uid } from './utils';
import type { OcrTableCell, OcrTableResult } from './ocr-core';
import type { TableSpec } from './types';
import { putAsset } from './db';
import { OCR_NO_PRELOAD_KEY } from './constants';
import { loadImage, toast } from './utils';
import {
    analyzeImageComplexityPixels, bboxOfQuad, classifyDocumentScene, clusterBoxesToParagraphs,
    DEFAULT_DET_PARAMS, DEFAULT_POST_PARAMS, DEFAULT_REC_PARAMS, eraseTextRegions,
    evaluatePipelineQuality, postProcessOcr, preClassifyImagePixels, sampleTextStyle, SCENE_META, TIER_INFO, toHalfWidth
} from './ocr-core';
import type { OcrSceneId, PreClassifyResult } from './ocr-core';
import type {
    OcrBox, OcrDetParams, OcrParagraphRegion, OcrPostParams, OcrPostResult,
    OcrRecItem, OcrRecParams, OcrSceneResult, OcrTier, OcrVisualStyle
} from './ocr-core';
import type { OcrBackendStatus, OcrWorkerRequest, OcrWorkerResponse } from './ocr-worker';
import { chunkedModelExists, fetchChunkedModel } from './ocr-model-chunks';
import { openCanvasImagePicker } from './canvas-image-picker';
import type { CanvasElement } from './types';
import type { Pair, Quad } from './ocr-core';

const DB_NAME = 'canvas-studio-ocr';
const DB_STORE = 'models';
// Small / Medium 切为 FP16 权重后隔离旧 FP32 本地缓存，避免与新版清单混淆
const MODEL_CACHE_VER = 'fp16-v2';
// Small / Medium 共用同一份 ppocrv6_dict.txt，共享缓存键避免重复存储两份字典
const modelCacheKey = (tier: OcrTier, kind: ModelKind): string =>
    kind === 'dict' && tier !== 'tiny' ? `shared:dict:${MODEL_CACHE_VER}` : `${tier}:${kind}:${MODEL_CACHE_VER}`;
const modelResolveKey = (tier: OcrTier, kind: ModelKind): string =>
    kind === 'dict' && tier !== 'tiny' ? 'shared:dict' : `${tier}:${kind}`;
type ModelKind = 'det' | 'rec' | 'dict';
type ModelSource = 'builtin' | 'cache' | 'mounted';

interface OcrWorkState {
    open: boolean;
    srcCanvas: HTMLCanvasElement;
    sourceElId: string | null; // 来自画布的 image 元素
    sourceAssetId: string | null;
    sampleId: string;
    tierMode: 'auto' | 'manual';
    tier: OcrTier;
    autoReason: string;
    autoScene: OcrSceneResult | null;
    preScene: PreClassifyResult | null;
    manualScene: OcrSceneId | null;
    sceneMs: number;
    autoRoutePending: boolean;
    activeStage: 1 | 2 | 3 | null;
    activeLayer: 'raw' | 'prob' | 'binary';
    outTab: 'text' | 'md' | 'redact' | 'table' | 'csv' | 'json' | 'cad';
    quickMode: 'list' | 'full';
    quickSearch: string;
    zoom: number;
    selectedIdx: number;
    showPoly: boolean;
    showUnclip: boolean;
    showOrder: boolean;
    showCols: boolean;
    showTable: boolean;
    showCad: boolean;
    cadLayerRequested: boolean;
    cad: OcrCadResult | null;
    mergeParagraphs: boolean;
    recursiveEnabled: boolean;
    detParams: OcrDetParams;
    recParams: OcrRecParams;
    postParams: OcrPostParams;
    det: {
        probMap: Float32Array | null; padW: number; padH: number; resizeW: number; resizeH: number;
        scaleX: number; scaleY: number; boxes: OcrBox[];
        funnel: { cc: number; sizeOk: number; scoreOk: number; final: number }; tiles: number;
    };
    // 源图 RGBA 缓存：setSourceCanvas 时提取一次，跨预判/选档/检测/后处理/CAD 复用
    srcRgba: Uint8ClampedArray | null;
    rec: { items: OcrRecItem[] };
    post: OcrPostResult | null;
    paragraphs: OcrParagraphRegion[];
    logs: string[];
    busy: boolean;
    afterBusyQueue: Array<() => void>;
    modelStatus: string;
    mounted: Partial<Record<OcrTier, { det?: ArrayBuffer; rec?: ArrayBuffer }>>;
    iterJ: number;
    regionSelect: boolean;
}

const initialBlankCanvas = document.createElement('canvas');
initialBlankCanvas.width = 0;
initialBlankCanvas.height = 0;

const w: OcrWorkState = {
    open: false, srcCanvas: initialBlankCanvas,
    sourceElId: null, sourceAssetId: null, sampleId: 'receipt',
    tierMode: 'auto', tier: 'small', autoReason: '', autoScene: null, preScene: null,
    manualScene: null, sceneMs: 0, autoRoutePending: true,
    activeStage: null, activeLayer: 'raw',
    outTab: 'text', quickMode: 'list', quickSearch: '', zoom: 1, selectedIdx: -1,
    showPoly: false, showUnclip: true, showOrder: true, showCols: true, showTable: true,
    showCad: true, cadLayerRequested: false, cad: null,
    mergeParagraphs: false, recursiveEnabled: true,
    detParams: { ...DEFAULT_DET_PARAMS }, recParams: { ...DEFAULT_REC_PARAMS }, postParams: { ...DEFAULT_POST_PARAMS },
    det: { probMap: null, padW: 0, padH: 0, resizeW: 0, resizeH: 0, scaleX: 1, scaleY: 1, boxes: [], funnel: { cc: 0, sizeOk: 0, scoreOk: 0, final: 0 }, tiles: 1 },
    srcRgba: null,
    rec: { items: [] }, post: null, paragraphs: [], logs: [], busy: false, afterBusyQueue: [],
    modelStatus: '未加载模型', mounted: {}, iterJ: 0, regionSelect: false
};

let worker: Worker | null = null;
let workerReady = false;
let backendStatus: OcrBackendStatus | null = null;
let forceWasm = false;
try { forceWasm = localStorage.getItem('canvas-studio-ocr-force-wasm') === '1'; } catch { /* 隐私模式忽略 */ }
let activeTier: OcrTier | null = null;
let activeDict: string[] = [];
let reqSeq = 1;
let pipelineRunId = 0; // 最新任务令牌：切换源图后旧管线后续阶段自动作废
let pipelineSeq = 0; // 递增运行版本号：抢占式丢弃旧任务后续阶段
type PendingEntry = { resolve: (v: OcrWorkerResponse) => void; reject: (e: Error) => void };
let pending = new Map<number, PendingEntry>();
let controlReqIds: number[] = [];
// 控制消息（init / loadTier / release）并发去重与串行化：绝不同时创建/覆盖会话
let inFlightInit: Promise<void> | null = null;
const inFlightTiers = new Map<OcrTier, Promise<boolean>>();
let controlChain: Promise<unknown> = Promise.resolve();
let warmPromise: Promise<void> | null = null;
let warmScheduled = false;
let regionCleanup: (() => void) | null = null;
// 概率图/二值图离屏渲染缓存：避免点击选框或缩放时反复遍历百万像素
let probPreviewCache: {
    probMap: Float32Array; layer: 'prob' | 'binary'; thresh: number;
    padW: number; padH: number; resizeW: number; resizeH: number; canvas: HTMLCanvasElement;
} | null = null;

const resUrl = (rel: string): string => new URL(rel, document.baseURI).href;
const elById = <T extends HTMLElement = HTMLElement>(id: string): T | null => document.getElementById(id) as T | null;
const esc = (s: string): string => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** 当前识别结果中的全部表格区块（兼容只有单个 tableResult 的旧数据） */
function allOcrTables(): OcrTableResult[] {
    const list = w.post?.tableResults;
    if (list && list.length) return list;
    return w.post?.tableResult ? [w.post.tableResult] : [];
}

function log(msg: string): void {
    w.logs.unshift(`[${new Date().toLocaleTimeString('zh-CN', { hour12: false })}] ${msg}`);
    if (w.logs.length > 30) w.logs.pop();
}

function setStatus(msg: string): void {
    w.modelStatus = msg;
    const n = elById('ocrModelStatus');
    if (n) n.textContent = msg;
}

/** 将 worker 回传的实际后端状态转为工作台可读标签 */
function backendLabel(s: OcrBackendStatus | null): string {
    if (!s) return '后端待探测';
    if (s.forceWasm) return 'WASM 强制';
    if (s.det === 'webgpu' && s.rec === 'webgpu') return 'WebGPU 加速';
    if (s.det === 'webgpu' || s.rec === 'webgpu') return `混合加速 (det ${s.det} / rec ${s.rec})`;
    return s.gpuAdapter ? 'WASM 兜底' : 'WASM 离线';
}

function updateBackendDisplay(): void {
    const badge = elById('ocrBackendBadge');
    if (badge) badge.textContent = backendLabel(backendStatus);
    const btn = elById<HTMLButtonElement>('ocrForceWasmBtn');
    if (btn) {
        btn.classList.toggle('active', forceWasm);
        btn.textContent = forceWasm ? '恢复 WebGPU' : '强制 WASM';
    }
}

// ---------------------------------------------------------------------------
// 1. IndexedDB / OPFS 永久模型缓存
// ---------------------------------------------------------------------------
let dbPromise: Promise<IDBDatabase> | null = null;
function openOcrDb(): Promise<IDBDatabase> {
    if (dbPromise) return dbPromise;
    if (typeof indexedDB === 'undefined') return Promise.reject(new Error('IndexedDB 不可用'));
    dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = () => {
            const db = req.result;
            if (!db.objectStoreNames.contains(DB_STORE)) db.createObjectStore(DB_STORE);
        };
        req.onsuccess = () => {
            const db = req.result;
            // 连接被浏览器关闭或版本变更时重置单例，下次操作自动重连
            db.onclose = () => { if (dbPromise) dbPromise = null; };
            db.onversionchange = () => { try { db.close(); } catch { /* ignore */ } dbPromise = null; };
            resolve(db);
        };
        req.onerror = () => reject(req.error || new Error('IndexedDB 打开失败'));
    });
    dbPromise.catch(() => { dbPromise = null; });
    return dbPromise;
}

async function dbGetModel(key: string): Promise<ArrayBuffer | string | null> {
    try {
        const db = await openOcrDb();
        return await new Promise((resolve, reject) => {
            const tx = db.transaction(DB_STORE, 'readonly');
            const req = tx.objectStore(DB_STORE).get(key);
            req.onsuccess = () => resolve(req.result ?? null);
            req.onerror = () => reject(req.error);
        });
    } catch { return null; }
}

async function dbPutModel(key: string, value: ArrayBuffer | string): Promise<void> {
    const db = await openOcrDb();
    await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(DB_STORE, 'readwrite');
        tx.objectStore(DB_STORE).put(value, key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
    });
}

const opfsFileName = (key: string): string => key.replace(/[^a-zA-Z0-9_.-]/g, '_');

/** OPFS 优先单写；返回是否写入成功，失败时由调用方回退 IndexedDB */
async function opfsPutModel(key: string, value: ArrayBuffer | string): Promise<boolean> {
    try {
        const root = await navigator.storage?.getDirectory?.();
        if (!root) return false;
        const dir = await root.getDirectoryHandle('ocr-models', { create: true });
        const file = await dir.getFileHandle(opfsFileName(key), { create: true });
        const writable = await file.createWritable();
        await writable.write(value);
        await writable.close();
        return true;
    } catch { return false; }
}

async function opfsGetModel(key: string): Promise<ArrayBuffer | string | null> {
    try {
        const root = await navigator.storage?.getDirectory?.();
        if (!root) return null;
        const dir = await root.getDirectoryHandle('ocr-models');
        const file = await dir.getFileHandle(opfsFileName(key));
        const blob = await file.getFile();
        return key.split(':')[1] === 'dict' ? await blob.text() : await blob.arrayBuffer();
    } catch { return null; }
}

/** 零内存占用探测：OPFS getFileHandle(create:false) / IndexedDB count(key) */
async function opfsHasModel(key: string): Promise<boolean> {
    try {
        const root = await navigator.storage?.getDirectory?.();
        if (!root) return false;
        const dir = await root.getDirectoryHandle('ocr-models');
        const file = await dir.getFileHandle(opfsFileName(key));
        const blob = await file.getFile();
        return blob.size > (key.split(':')[1] === 'dict' ? 100 : 1024);
    } catch { return false; }
}

async function dbHasModel(key: string): Promise<boolean> {
    try {
        const db = await openOcrDb();
        return await new Promise<boolean>((resolve, reject) => {
            const req = db.transaction(DB_STORE, 'readonly').objectStore(DB_STORE).count(key);
            req.onsuccess = () => resolve(req.result > 0);
            req.onerror = () => reject(req.error);
        });
    } catch { return false; }
}

function isUsableModelData(data: ArrayBuffer | string): boolean {
    return typeof data === 'string' ? data.length > 100 : data.byteLength > 1024;
}

/** 删除指定缓存键（OPFS + IndexedDB），用于自愈损坏/空缓存 */
function purgeCacheKey(key: string): void {
    void (async () => {
        try {
            const root = await navigator.storage?.getDirectory?.();
            if (root) {
                const dir = await root.getDirectoryHandle('ocr-models');
                await dir.removeEntry(opfsFileName(key));
            }
        } catch { /* ignore */ }
        try {
            const db = await openOcrDb();
            await new Promise<void>((resolve, reject) => {
                const tx = db.transaction(DB_STORE, 'readwrite');
                tx.objectStore(DB_STORE).delete(key);
                tx.oncomplete = () => resolve();
                tx.onerror = () => reject(tx.error);
            });
        } catch { /* ignore */ }
    })();
}

/** 清理无版本后缀的旧 FP32 缓存，避免新版 FP16 清单与旧缓存同时占用磁盘 */
function purgeLegacyModelCache(tier: OcrTier, kind: ModelKind): void {
    purgeCacheKey(`${tier}:${kind}`);
}

// ---------------------------------------------------------------------------
// 1b. 存储空间统计与按档位释放（不影响画布已画内容）
// ---------------------------------------------------------------------------
export interface OcrCacheStats {
    totalBytes: number;
    tiers: { tiny: number; small: number; medium: number; shared: number };
}

type OcrCacheBucket = OcrTier | 'shared' | 'other';
function classifyOcrCacheKey(key: string, opfs = false): OcrCacheBucket {
    const sep = opfs ? '_' : ':';
    if (key.startsWith('shared' + sep + 'dict')) return 'shared';
    if (key.startsWith('tiny' + sep)) return 'tiny';
    if (key.startsWith('small' + sep)) return 'small';
    if (key.startsWith('medium' + sep)) return 'medium';
    return 'other';
}

async function opfsModelEntries(): Promise<{ name: string; size: number }[]> {
    try {
        const root = await navigator.storage?.getDirectory?.();
        if (!root) return [];
        const dir = await root.getDirectoryHandle('ocr-models') as unknown as {
            entries(): AsyncIterableIterator<[string, FileSystemHandle]>;
        };
        const out: { name: string; size: number }[] = [];
        for await (const [name, handle] of dir.entries()) {
            if (handle.kind === 'file') out.push({ name, size: (await (handle as FileSystemFileHandle).getFile()).size });
        }
        return out;
    } catch { return []; }
}

async function idbModelEntries(): Promise<{ key: string; size: number }[]> {
    try {
        const db = await openOcrDb();
        return await new Promise(resolve => {
            const out: { key: string; size: number }[] = [];
            const tx = db.transaction(DB_STORE, 'readonly');
            const req = tx.objectStore(DB_STORE).openCursor();
            req.onsuccess = () => {
                const cursor = req.result;
                if (!cursor) { resolve(out); return; }
                const val = cursor.value;
                const size = typeof val === 'string' ? val.length * 2 : (val instanceof ArrayBuffer ? val.byteLength : 0);
                out.push({ key: String(cursor.key), size });
                cursor.continue();
            };
            req.onerror = () => resolve([]);
        });
    } catch { return []; }
}

/** 统计 IndexedDB + OPFS 中 OCR 离线模型占用（含旧版 FP32 残留） */
export async function getOcrCacheStats(): Promise<OcrCacheStats> {
    const [idbEntries, opfsEntries] = await Promise.all([idbModelEntries(), opfsModelEntries()]);
    const tiers: OcrCacheStats['tiers'] = { tiny: 0, small: 0, medium: 0, shared: 0 };
    let totalBytes = 0;
    for (const e of idbEntries) {
        const bucket = classifyOcrCacheKey(e.key);
        if (bucket !== 'other') { tiers[bucket] += e.size; totalBytes += e.size; }
    }
    for (const e of opfsEntries) {
        const bucket = classifyOcrCacheKey(e.name, true);
        if (bucket !== 'other') { tiers[bucket] += e.size; totalBytes += e.size; }
    }
    return { totalBytes, tiers };
}

/** 按档位释放 OCR 模型离线缓存（Tiny / Small / Medium 独立清理，不影响已画内容） */
export async function clearOcrTierCache(tier: OcrTier): Promise<number> {
    const [idbEntries, opfsEntries] = await Promise.all([idbModelEntries(), opfsModelEntries()]);
    const matches = (key: string, opfs: boolean): boolean => classifyOcrCacheKey(key, opfs) === tier;
    const idbKeys = idbEntries.filter(e => matches(e.key, false)).map(e => e.key);
    const opfsNames = opfsEntries.filter(e => matches(e.name, true)).map(e => e.name);
    let freed = idbEntries.filter(e => idbKeys.includes(e.key)).reduce((s, e) => s + e.size, 0)
        + opfsEntries.filter(e => opfsNames.includes(e.name)).reduce((s, e) => s + e.size, 0);

    // Small / Medium 共享字典：仅当另一个非 Tiny 档位不再持有 det/rec 缓存时才回收
    const other = tier === 'small' ? 'medium' : tier === 'medium' ? 'small' : null;
    if (other) {
        const otherAlive = (idbEntries.some(e => e.key.startsWith(other + ':') && !idbKeys.includes(e.key))
            || opfsEntries.some(e => e.name.startsWith(other + '_') && !opfsNames.includes(e.name)));
        if (!otherAlive) {
            const sharedIds = idbEntries.filter(e => classifyOcrCacheKey(e.key) === 'shared').map(e => e.key);
            const sharedNames = opfsEntries.filter(e => classifyOcrCacheKey(e.name, true) === 'shared').map(e => e.name);
            freed += idbEntries.filter(e => sharedIds.includes(e.key)).reduce((s, e) => s + e.size, 0)
                + opfsEntries.filter(e => sharedNames.includes(e.name)).reduce((s, e) => s + e.size, 0);
            const delIds = sharedIds;
            const delNames = sharedNames;
            if (delIds.length) {
                try {
                    const db = await openOcrDb();
                    await new Promise<void>((resolve, reject) => {
                        const tx = db.transaction(DB_STORE, 'readwrite');
                        for (const k of delIds) tx.objectStore(DB_STORE).delete(k);
                        tx.oncomplete = () => resolve();
                        tx.onerror = () => reject(tx.error);
                    });
                } catch { /* ignore */ }
            }
            if (delNames.length) {
                try {
                    const root = await navigator.storage?.getDirectory?.();
                    if (root) {
                        const dir = await root.getDirectoryHandle('ocr-models');
                        for (const name of delNames) await dir.removeEntry(name).catch(() => undefined);
                    }
                } catch { /* ignore */ }
            }
        }
    }
    if (idbKeys.length) {
        try {
            const db = await openOcrDb();
            await new Promise<void>((resolve, reject) => {
                const tx = db.transaction(DB_STORE, 'readwrite');
                for (const k of idbKeys) tx.objectStore(DB_STORE).delete(k);
                tx.oncomplete = () => resolve();
                tx.onerror = () => reject(tx.error);
            });
        } catch { /* ignore */ }
    }
    if (opfsNames.length) {
        try {
            const root = await navigator.storage?.getDirectory?.();
            if (root) {
                const dir = await root.getDirectoryHandle('ocr-models');
                for (const name of opfsNames) await dir.removeEntry(name).catch(() => undefined);
            }
        } catch { /* ignore */ }
    }
    delete w.mounted[tier];
    availTiersPromise = null;
    updateModelStatus();
    try { localStorage.setItem(OCR_NO_PRELOAD_KEY, '1'); } catch { /* 隐私模式忽略 */ }
    return freed;
}

export async function saveOcrModel(tier: OcrTier, kind: ModelKind, data: ArrayBuffer | string, mount = false): Promise<void> {
    const key = modelCacheKey(tier, kind);
    if (!isUsableModelData(data)) {
        // 数据已被 Transferable detach 或下载为空时，绝不写入损坏缓存
        purgeCacheKey(key);
        return;
    }
    if (!await opfsPutModel(key, data)) await dbPutModel(key, data);
    purgeLegacyModelCache(tier, kind);
    // 仅本地挂载的模型常驻 w.mounted；内置下载缓冲可零拷贝 Transferable 移交 Worker
    if (mount && kind !== 'dict') {
        const m = w.mounted[tier] || (w.mounted[tier] = {});
        m[kind] = data as ArrayBuffer;
    }
    availTiersPromise = null;
    updateModelStatus();
}

async function readCachedModel(tier: OcrTier, kind: ModelKind): Promise<ArrayBuffer | string | null> {
    const key = modelCacheKey(tier, kind);
    const cached = (await opfsGetModel(key)) || (await dbGetModel(key));
    if (cached && isUsableModelData(cached)) return cached;
    if (cached) purgeCacheKey(key);
    return null;
}

async function cachedModelExists(tier: OcrTier, kind: ModelKind): Promise<boolean> {
    const key = modelCacheKey(tier, kind);
    return (await opfsHasModel(key)) || (await dbHasModel(key));
}

/** 档位是否已在本地就绪（已挂载或完整缓存），不把静态内置可下载等同于已就绪 */
async function isTierLocallyReady(tier: OcrTier): Promise<boolean> {
    // 已预热激活的会话直接视为就绪，避免打开弹窗时误降级到其他档位重建会话
    if (activeTier === tier && activeDict.length > 0) return true;
    const mounted = w.mounted[tier];
    if (mounted?.det && mounted?.rec) return true;
    const cached = await Promise.all((['det', 'rec', 'dict'] as ModelKind[]).map(k => cachedModelExists(tier, k)));
    return cached.every(Boolean);
}

// 在途模型下载去重：预下载与弹窗激活并发触发同一模型时共享同一 Promise，避免重复下载
const inFlightModels = new Map<string, Promise<{ data: ArrayBuffer | string; source: ModelSource } | null>>();

/** 已挂载 → IndexedDB/OPFS 缓存 → 静态内置（优先分片清单）；内置下载成功即持久化，刷新 / Ctrl+F5 不重复下载 */
async function resolveModel(tier: OcrTier, kind: ModelKind): Promise<{ data: ArrayBuffer | string; source: ModelSource } | null> {
    const mounted = kind !== 'dict' ? w.mounted[tier]?.[kind] : undefined;
    if (mounted) return { data: mounted, source: 'mounted' };
    const key = modelResolveKey(tier, kind);
    const inflight = inFlightModels.get(key);
    if (inflight) return inflight;
    const task = resolveModelUncached(tier, kind).finally(() => {
        if (inFlightModels.get(key) === task) inFlightModels.delete(key);
    });
    inFlightModels.set(key, task);
    return task;
}

async function resolveModelUncached(tier: OcrTier, kind: ModelKind): Promise<{ data: ArrayBuffer | string; source: ModelSource } | null> {
    const cached = await readCachedModel(tier, kind);
    if (cached) return { data: cached, source: 'cache' };
    const path = kind === 'dict'
        ? (tier === 'tiny' ? './ocr/models/tiny/dict.txt' : './ocr/ppocrv6_dict.txt')
        : `./ocr/models/${tier}/${kind}.onnx`;
    try {
        if (kind !== 'dict') {
            const merged = await fetchChunkedModel({
                basePath: path,
                resolveUrl: resUrl,
                onProgress: (loaded, total) => setStatus(`正在下载 ${TIER_INFO[tier].label} ${kind === 'det' ? '检测' : '识别'}模型分片 ${loaded}/${total}…`),
                onByteProgress: (loaded, total) => {
                    if (total > 0) setStatus(`正在下载 ${TIER_INFO[tier].label} ${kind === 'det' ? '检测' : '识别'}模型 ${(loaded / 1048576).toFixed(1)}/${(total / 1048576).toFixed(1)} MB…`);
                }
            });
            if (merged && merged.byteLength > 1024) {
                // 克隆后缓存并等待落盘：原 ArrayBuffer 将 Transferable 移交 Worker，避免 detach 导致缓存写空；
                // 同时保证 resolveModel 返回后缓存已可读，后台预热不会因写入未完成而误判模型未就绪
                await saveOcrModel(tier, kind, merged.slice()).catch(() => {});
                return { data: merged, source: 'builtin' };
            }
        }
        const resp = await fetch(resUrl(path));
        if (resp.ok) {
            const ct = resp.headers.get('content-type') || '';
            if (!ct.includes('text/html')) {
                const data: ArrayBuffer | string = kind === 'dict' ? await resp.text() : await resp.arrayBuffer();
                if (kind === 'dict' ? (data as string).length > 100 : (data as ArrayBuffer).byteLength > 1024) {
                    await saveOcrModel(tier, kind, typeof data === 'string' ? data : data.slice()).catch(() => {});
                    return { data, source: 'builtin' };
                }
            }
        }
    } catch (err) { log(`[模型] 静态/分片加载失败：${(err as Error).message}`); }
    return null;
}

async function staticModelExists(rel: string): Promise<boolean> {
    if (await chunkedModelExists({ basePath: rel, resolveUrl: resUrl })) return true;
    try {
        const r = await fetch(resUrl(rel), { method: 'HEAD' });
        if (!r.ok) return false;
        const ct = r.headers.get('content-type') || '';
        if (ct.includes('text/html')) return false;
        const lenHeader = r.headers.get('content-length');
        // 缺失 Content-Length（gzip/br 传输或 CORS 未暴露）时不能判不存在；仅显式给出时校验体积
        if (lenHeader === null) return true;
        return Number(lenHeader) > 1024;
    } catch { return false; }
}

let availTiersPromise: Promise<OcrTier[]> | null = null;

export async function availableTiers(): Promise<OcrTier[]> {
    if (!availTiersPromise) availTiersPromise = detectAvailableTiers();
    return availTiersPromise;
}

async function detectAvailableTiers(): Promise<OcrTier[]> {
    // 手动档位优先校验；三档并行探测，先零内存查缓存，命中即跳过网络 HEAD
    const tiers: OcrTier[] = w.tierMode === 'manual'
        ? [w.tier, ...(['tiny', 'small', 'medium'] as OcrTier[]).filter(t => t !== w.tier)]
        : ['tiny', 'small', 'medium'];
    const check = async (t: OcrTier, kind: ModelKind): Promise<boolean> => {
        if (await cachedModelExists(t, kind)) return true;
        const rel = kind === 'dict'
            ? (t === 'tiny' ? './ocr/models/tiny/dict.txt' : './ocr/ppocrv6_dict.txt')
            : `./ocr/models/${t}/${kind}.onnx`;
        return staticModelExists(rel);
    };
    const results = await Promise.all(tiers.map(async t => {
        const [detOk, recOk, dictOk] = await Promise.all([check(t, 'det'), check(t, 'rec'), check(t, 'dict')]);
        return detOk && recOk && dictOk ? t : null;
    }));
    return results.filter((t): t is OcrTier => t !== null);
}

function updateModelStatus(): void {
    const badge = elById('ocrTierBadge');
    if (badge) {
        const info = TIER_INFO[w.tier];
        badge.textContent = `${w.tierMode === 'auto' ? '智能' : '手动'} · ${info.label} (${info.languages}, ${info.weights})`;
    }
    const tierBtns = document.querySelectorAll<HTMLElement>('#ocrModal .ocr-tier-btn');
    tierBtns.forEach(b => b.classList.toggle('active',
        (w.tierMode === 'auto' && b.dataset.tier === 'auto') || (w.tierMode === 'manual' && b.dataset.tier === w.tier)));
    const eraseBtn = elById<HTMLButtonElement>('ocrEraseImportBtn');
    if (eraseBtn) eraseBtn.disabled = !w.sourceElId || !w.rec.items.length;
    const overlayBtn = elById<HTMLButtonElement>('ocrOverlayImportBtn');
    if (overlayBtn) overlayBtn.disabled = !w.rec.items.length;
    const tableBtn = elById<HTMLButtonElement>('ocrTableImportBtn');
    if (tableBtn) tableBtn.disabled = !w.post?.tableResult;
    const cadBtn = elById<HTMLButtonElement>('ocrCadImportBtn');
    if (cadBtn) cadBtn.disabled = !w.cad || (!w.cad.lines.length && !w.cad.rects.length && !w.cad.circles.length && !w.rec.items.length);
    if (preloadNote && !activeTier) setStatus(preloadNote);
}

let preloadStarted = false;
let preloadNote = '';

/** 浏览器空闲时后台静默预热 Worker + Tiny 会话（不阻塞画布交互；Small/Medium 仍按需加载） */
function scheduleIdleOcrWarm(): void {
    if (warmScheduled || warmPromise) return;
    warmScheduled = true;
    const run = (): void => { warmScheduled = false; void warmOcrEngine(); };
    const ric = (window as unknown as {
        requestIdleCallback?: (cb: () => void, opts?: { timeout?: number }) => number;
    }).requestIdleCallback;
    if (typeof ric === 'function') {
        try { ric(run, { timeout: 4000 }); return; } catch { /* 回退 setTimeout */ }
    }
    window.setTimeout(run, 1800);
}

/** 轻量预热 OCR 引擎：编译 asyncify.wasm、探测 WebGPU/WASM 并预创建 Tiny 会话；已有会话时不重复重建 */
export function warmOcrEngine(): Promise<void> {
    if (warmPromise) return warmPromise;
    if (workerReady && activeTier) return Promise.resolve();
    const task = (async () => {
        try {
            await initWorker();
            if (!activeTier) {
                const ok = await activateOcrTier('tiny');
                if (!ok) warmPromise = null;
            }
        } catch (err) {
            warmPromise = null;
            log(`[预热] OCR 引擎后台预热失败：${(err as Error).message || String(err)}`);
        }
    })();
    warmPromise = task;
    return task;
}

/** 打开网页后后台自动下载 Tiny / Small 常用档位，已缓存的跳过；不阻塞首屏与编辑 */
export function preloadDefaultOcrModels(): void {
    if (typeof window === 'undefined' || typeof navigator === 'undefined') return;
    try { if (localStorage.getItem(OCR_NO_PRELOAD_KEY) === '1') return; } catch { /* 隐私模式忽略 */ }
    const conn = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
    if (preloadStarted || navigator.onLine === false || conn?.saveData) return;
    preloadStarted = true;
    const kinds: ModelKind[] = ['det', 'rec', 'dict'];
    void (async () => {
        // 先确保轻量 Tiny 1.5M 缓存就绪，空闲时静默预热 Worker + Tiny 会话（打开弹窗 0 等待）；随后继续后台预下载 Small
        for (const tier of ['tiny', 'small'] as OcrTier[]) {
            try {
                // 零内存探测已缓存文件，避免把 30MB+ 模型读进内存
                const cached = await Promise.all(kinds.map(k => cachedModelExists(tier, k)));
                let ready = cached.every(Boolean);
                if (!ready) {
                    preloadNote = `后台下载 ${TIER_INFO[tier].label} 模型…`;
                    updateModelStatus();
                    const resolved = await Promise.all(kinds.map(async (k, i) => {
                        if (cached[i]) return true;
                        const model = await resolveModel(tier, k);
                        return !!model;
                    }));
                    ready = resolved.every(Boolean);
                }
                if (tier === 'tiny' && ready) scheduleIdleOcrWarm();
            } catch { /* 后台预下载失败不影响手动识别 */ }
        }
        preloadNote = '';
        if (!activeTier) setStatus('内置模型已就绪 · Small');
        updateModelStatus();
    })();
}

if (typeof window !== 'undefined' && typeof navigator !== 'undefined') {
    window.setTimeout(() => {
        preloadDefaultOcrModels();
        // 鼠标悬停左侧 OCR 入口即轻量预热 Worker 与 Tiny 会话（兜底 preload 未完成/被禁用的场景）
        const bindHoverWarm = (node: HTMLElement | null): void => {
            if (!node) return;
            node.addEventListener('pointerenter', () => { void warmOcrEngine(); }, { passive: true });
        };
        bindHoverWarm(document.getElementById('railOcr'));
        document.querySelectorAll<HTMLElement>('[data-act="openOcr"]').forEach(node => bindHoverWarm(node));
    }, 600);
}

// ---------------------------------------------------------------------------
// 2. Worker 客户端与档位激活
// ---------------------------------------------------------------------------
function takePending(reqId?: number): PendingEntry | undefined {
    if (reqId !== undefined) {
        const p = pending.get(reqId);
        if (!p) return undefined;
        pending.delete(reqId);
        const i = controlReqIds.indexOf(reqId);
        if (i >= 0) controlReqIds.splice(i, 1);
        return p;
    }
    // 兼容未回传 reqId 的旧 Worker 响应：按 FIFO 匹配控制请求
    while (controlReqIds.length) {
        const id = controlReqIds.shift()!;
        const p = pending.get(id);
        if (p) { pending.delete(id); return p; }
    }
    return undefined;
}

function ensureWorker(): Worker {
    if (worker) return worker;
    const wk = new Worker(new URL('./ocr-worker.ts', import.meta.url), { type: 'module' });
    worker = wk;
    wk.onmessage = (e: MessageEvent<OcrWorkerResponse>) => {
        const msg = e.data;
        if (msg.type === 'progress') {
            const bar = elById<HTMLDivElement>('ocrProgressBar');
            const txt = elById('ocrProgressText');
            if (bar) bar.style.width = `${Math.round(msg.current / Math.max(1, msg.total) * 100)}%`;
            if (txt) txt.textContent = `${msg.stage === 'det' ? '检测切片' : '识别文本框'} ${msg.current}/${msg.total}`;
            return;
        }
        if (msg.type === 'error') {
            const p = takePending(msg.reqId);
            if (p) p.reject(new Error(msg.message));
            else toast(`OCR 引擎错误：${msg.message}`, 'error');
            return;
        }
        if (msg.type === 'backendChanged') {
            backendStatus = msg.backend;
            updateBackendDisplay();
            if (activeTier) {
                setStatus(`就绪 · ${TIER_INFO[activeTier].label}（${TIER_INFO[activeTier].weights}）· ${backendLabel(backendStatus)} · ${activeDict.length} 字字典`);
            }
            log(`[后端] 自动降级为 ${backendLabel(backendStatus)}（det ${msg.backend.det} / rec ${msg.backend.rec}）`);
            return;
        }
        if (msg.type === 'released') {
            backendStatus = msg.backend;
            updateBackendDisplay();
            takePending(msg.reqId)?.resolve(msg);
            return;
        }
        if (msg.type === 'ready' || msg.type === 'tierReady') {
            if (msg.type === 'tierReady') {
                backendStatus = msg.backend;
                updateBackendDisplay();
            }
            takePending(msg.reqId)?.resolve(msg);
            return;
        }
        if ('reqId' in msg) takePending(msg.reqId)?.resolve(msg);
    };
    wk.onerror = e => {
        const message = e.message || 'OCR Worker 异常';
        toast(`OCR Worker 异常：${message}`, 'error');
        const err = new Error(message);
        const entries = Array.from(pending.values());
        pending.clear();
        controlReqIds = [];
        entries.forEach(p => p.reject(err));
        workerReady = false;
        inFlightInit = null;
        inFlightTiers.clear();
        activeTier = null;
        activeDict = [];
        backendStatus = null;
        updateBackendDisplay();
        try { wk.terminate(); } catch { /* ignore */ }
        if (worker === wk) worker = null;
    };
    return wk;
}

function sendWorker<T extends OcrWorkerResponse>(msg: OcrWorkerRequest, transfer?: Transferable[]): Promise<T> {
    const wk = ensureWorker();
    const isControl = msg.type === 'init' || msg.type === 'loadTier' || msg.type === 'release';
    const givenId = (msg as { reqId?: number }).reqId;
    const reqId = typeof givenId === 'number' ? givenId : reqSeq++;
    const payload = (isControl ? { ...msg, reqId } : msg) as OcrWorkerRequest;
    return new Promise<T>((resolve, reject) => {
        pending.set(reqId, { resolve: v => resolve(v as T), reject });
        if (isControl) controlReqIds.push(reqId);
        try {
            wk.postMessage(payload, transfer || []);
        } catch (err) {
            takePending(reqId);
            reject(err as Error);
        }
    });
}

async function initWorker(): Promise<void> {
    if (workerReady) return;
    if (inFlightInit) return inFlightInit;
    const wk = ensureWorker();
    let task!: Promise<void>;
    task = (async () => {
        try {
            await sendWorker({ type: 'init', wasmPaths: resUrl('./ort/'), forceWasm });
            workerReady = true;
        } catch (err) {
            workerReady = false;
            activeTier = null;
            activeDict = [];
            backendStatus = null;
            updateBackendDisplay();
            // 初始化失败的 Worker 不再复用：终止并释放，下次调用自动重建，绝不卡在「正在初始化…」
            if (worker === wk) worker = null;
            try { wk.terminate(); } catch { /* ignore */ }
            throw err;
        } finally {
            if (inFlightInit === task) inFlightInit = null;
        }
    })();
    inFlightInit = task;
    return task;
}

/** 控制消息串行链：loadTier / release 绝不在 Worker 中交错执行 */
function enqueueControl<T>(fn: () => Promise<T>): Promise<T> {
    const run = controlChain.then(fn, fn);
    controlChain = run.then(() => undefined, () => undefined);
    return run;
}

/** 仅激活指定档位的一对 det/rec 会话；同档位并发调用共享同一 Promise，切换时 Worker 内部先 release() 旧会话 */
export async function activateOcrTier(tier: OcrTier): Promise<boolean> {
    const inflight = inFlightTiers.get(tier);
    if (inflight) return inflight;
    let task!: Promise<boolean>;
    task = (async (): Promise<boolean> => {
        try {
            const [, models] = await Promise.all([
                initWorker(),
                Promise.all([resolveModel(tier, 'det'), resolveModel(tier, 'rec'), resolveModel(tier, 'dict')])
            ]);
            const [det, rec, dict] = models;
            if (!det || !rec || !dict) {
                setStatus(`缺少 ${TIER_INFO[tier].label} 模型，请点击「挂载模型」`);
                return false;
            }
            setStatus(`正在初始化 ${TIER_INFO[tier].label}（${TIER_INFO[tier].weights}）推理会话…`);
            const detBuf = det.data as ArrayBuffer, recBuf = rec.data as ArrayBuffer;
            const transfer = det.source !== 'mounted' && rec.source !== 'mounted' ? [detBuf, recBuf] : undefined;
            return await enqueueControl(async () => {
                try {
                    await sendWorker({
                        type: 'loadTier', tier, det: detBuf, rec: recBuf, dict: dict.data as string, forceWasm
                    }, transfer);
                } catch (err) {
                    // Worker 侧已释放半初始化会话并复位；主线程同步复位，避免残留旧档位状态
                    activeTier = null;
                    activeDict = [];
                    throw err;
                }
                activeTier = tier;
                activeDict = (dict.data as string).replace(/\r/g, '').split('\n').filter(Boolean);
                const label = backendLabel(backendStatus);
                setStatus(`就绪 · ${TIER_INFO[tier].label}（${TIER_INFO[tier].weights}）· ${label} · ${activeDict.length} 字字典（${det.source === 'builtin' ? '内置' : '本地缓存'}）`);
                log(`[模型] 激活 ${TIER_INFO[tier].label}（${TIER_INFO[tier].weights} 权重，${activeDict.length} 字，${label}：det ${backendStatus?.det || 'wasm'} / rec ${backendStatus?.rec || 'wasm'}）`);
                updateModelStatus();
                return true;
            });
        } catch (err) {
            const msg = (err as Error).message || String(err);
            activeTier = null;
            activeDict = [];
            setStatus(`初始化 ${TIER_INFO[tier].label} 失败：${msg}`);
            log(`[错误] 激活 ${TIER_INFO[tier].label} 失败：${msg}`);
            throw err;
        } finally {
            if (inFlightTiers.get(tier) === task) inFlightTiers.delete(tier);
        }
    })();
    inFlightTiers.set(tier, task);
    return task;
}

/** 调试/兼容场景：手动切换强制 WASM 与 WebGPU 优先，并重建当前档位会话 */
async function toggleForceWasm(): Promise<void> {
    forceWasm = !forceWasm;
    try { localStorage.setItem('canvas-studio-ocr-force-wasm', forceWasm ? '1' : '0'); } catch { /* 隐私模式忽略 */ }
    updateBackendDisplay();
    log(`[后端] 用户切换为 ${forceWasm ? '强制 WASM' : 'WebGPU 优先 + WASM 兜底'}`);
    if (activeTier) {
        setStatus(`正在切换推理后端（${forceWasm ? '强制 WASM' : 'WebGPU 优先'}）…`);
        await activateOcrTier(activeTier);
    }
}

async function pickTierForImage(): Promise<OcrTier | null> {
    const rgba = getCanvasRgba();
    const info = analyzeImageComplexityPixels(rgba, w.srcCanvas.width, w.srcCanvas.height);
    const order: OcrTier[] = ['tiny', 'small', 'medium'];
    const byDist = order.slice().sort((a, b) => Math.abs(order.indexOf(a) - order.indexOf(info.tier)) - Math.abs(order.indexOf(b) - order.indexOf(info.tier)));
    const avail = await availableTiers();
    // 智能档只在 Tiny / Small 间选择以保证交互速度；Medium 34.5M 仅手动选择时加载
    let picked: OcrTier = w.tierMode === 'manual' ? w.tier : (info.tier === 'tiny' ? 'tiny' : 'small');
    // 后台仅预下载 Small：auto 模式下 tiny 未缓存/挂载时直接选 Small，避免低复杂度图额外触发 Tiny 下载
    if (w.tierMode !== 'manual' && picked === 'tiny' && !(await isTierLocallyReady('tiny'))) {
        picked = 'small';
    }
    w.autoReason = info.reason;
    if (avail.includes(picked)) {
        w.tier = picked;
        // 档位一旦确定立即同步刷新胶囊与状态文字，避免左上角档位与右侧状态文案错位
        updateModelStatus();
        return picked;
    }
    const fallback = byDist.find(t => avail.includes(t)) || null;
    if (fallback && fallback !== picked) {
        toast(`推荐 ${TIER_INFO[picked].label} 缺失，已自动降级到 ${TIER_INFO[fallback].label}`, 'info');
        log(`[Auto] ${info.reason} → 推荐 ${picked}，本地可用 ${fallback}`);
    }
    w.tier = fallback || picked;
    updateModelStatus();
    return fallback;
}

// ---------------------------------------------------------------------------
// 3. 内置 4 张样本画布
// ---------------------------------------------------------------------------
export const OCR_SAMPLES = [
    { id: 'receipt', label: '商业发票' },
    { id: 'twocol', label: '双栏论文' },
    { id: 'skew', label: '倾斜名片' },
    { id: 'pcb', label: '工业 PCB' },
    { id: 'table', label: '表格报表' },
    { id: 'cad', label: 'CAD工程图纸' }
] as const;

interface SampleGt { text: string; quad: Quad; confBase: number; }

function generateSample(sampleId: string): { canvas: HTMLCanvasElement; gt: SampleGt[] } {
    const c = document.createElement('canvas');
    const gt: SampleGt[] = [];
    let cw = 760, ch = 540;
    const drawTextGT = (ctx: CanvasRenderingContext2D, text: string, x: number, y: number, font: string,
        color = '#111827', align: CanvasTextAlign = 'left', angle = 0): void => {
        ctx.save();
        ctx.font = font;
        ctx.fillStyle = color;
        ctx.textAlign = align;
        ctx.textBaseline = 'top';
        const m = ctx.measureText(text);
        const pxSize = Number((font.match(/(\d+)px/) || [0, 20])[1]);
        const tw = m.width, th = pxSize * 1.18;
        let ox = x;
        if (align === 'center') ox = x - tw / 2;
        if (align === 'right') ox = x - tw;
        if (angle !== 0) {
            ctx.translate(x, y); ctx.rotate(angle); ctx.fillText(text, 0, 0);
            const cs = Math.cos(angle), sn = Math.sin(angle);
            const pts = [[0, 0], [tw, 0], [tw, th], [0, th]].map(([px, py]) => [x + px * cs - py * sn, y + px * sn + py * cs] as Pair) as Quad;
            gt.push({ text, quad: pts, confBase: 0.94 });
        } else {
            ctx.fillText(text, x, y);
            gt.push({ text, quad: [[ox, y], [ox + tw, y], [ox + tw, y + th], [ox, y + th]], confBase: 0.95 });
        }
        ctx.restore();
    };
    if (sampleId === 'receipt') {
        cw = 720; ch = 580; c.width = cw; c.height = ch;
        const ctx = c.getContext('2d')!;
        ctx.fillStyle = '#eef2f6'; ctx.fillRect(0, 0, cw, ch);
        ctx.fillStyle = '#ffffff'; ctx.shadowColor = 'rgba(15,23,42,0.10)'; ctx.shadowBlur = 18; ctx.shadowOffsetY = 6;
        ctx.fillRect(90, 28, 540, 524); ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
        ctx.strokeStyle = '#cbd5e1'; ctx.lineWidth = 1; ctx.strokeRect(90, 28, 540, 524);
        ctx.fillStyle = '#eff6ff'; ctx.fillRect(91, 29, 538, 66);
        drawTextGT(ctx, '示例票据（OCR 测试样本）', 360, 44, 'bold 24px Inter, sans-serif', '#1e3a8a', 'center');
        drawTextGT(ctx, 'NO. TEST-0001', 120, 114, '600 15px monospace', '#334155');
        drawTextGT(ctx, '开票日期: 2026-01-01', 600, 114, '15px Inter, sans-serif', '#334155', 'right');
        ctx.strokeStyle = '#cbd5e1'; ctx.beginPath(); ctx.moveTo(120, 144); ctx.lineTo(600, 144); ctx.stroke();
        drawTextGT(ctx, '购买方: 某单位（已脱敏）', 120, 160, '16px Inter, sans-serif', '#0f172a');
        drawTextGT(ctx, '联系邮箱: user@example.invalid', 120, 192, '15px Inter, sans-serif', '#1e293b');
        drawTextGT(ctx, '联系电话: 000-0000-0000', 120, 224, '15px Inter, sans-serif', '#1e293b');
        ctx.fillStyle = '#f8fafc'; ctx.fillRect(118, 266, 484, 30);
        drawTextGT(ctx, '货物或服务名称', 126, 272, 'bold 14px Inter, sans-serif', '#475569');
        drawTextGT(ctx, '金额 (CNY)', 592, 272, 'bold 14px Inter, sans-serif', '#475569', 'right');
        drawTextGT(ctx, 'PP-OCRv6 推理加速服务', 126, 314, '15px Inter, sans-serif', '#0f172a');
        drawTextGT(ctx, '¥1,280.00', 592, 314, '600 15px monospace', '#0f172a', 'right');
        drawTextGT(ctx, 'ONNX 边缘端算力节点 x2', 126, 352, '15px Inter, sans-serif', '#0f172a');
        drawTextGT(ctx, '¥640.50', 592, 352, '600 15px monospace', '#0f172a', 'right');
        drawTextGT(ctx, '多语言字典定制包', 126, 390, '15px Inter, sans-serif', '#0f172a');
        drawTextGT(ctx, '¥300.00', 592, 390, '600 15px monospace', '#0f172a', 'right');
        ctx.strokeStyle = '#94a3b8'; ctx.setLineDash([5, 4]); ctx.beginPath(); ctx.moveTo(120, 428); ctx.lineTo(600, 428); ctx.stroke(); ctx.setLineDash([]);
        drawTextGT(ctx, '价税合计（小写）', 126, 446, 'bold 17px Inter, sans-serif', '#0f172a');
        drawTextGT(ctx, '¥2,220.50', 592, 444, 'bold 20px monospace', '#1d4ed8', 'right');
        drawTextGT(ctx, '验真地址: https://example.invalid/verify', 126, 496, '13px monospace', '#64748b');
        ctx.strokeStyle = 'rgba(220,38,38,0.45)'; ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.arc(540, 492, 34, 0, Math.PI * 2); ctx.stroke();
        drawTextGT(ctx, '示例印章', 514, 483, 'bold 14px Inter, sans-serif', 'rgba(220,38,38,0.55)');
        gt[gt.length - 1].confBase = 0.44;
    } else if (sampleId === 'twocol') {
        cw = 820; ch = 540; c.width = cw; c.height = ch;
        const ctx = c.getContext('2d')!;
        ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, cw, ch);
        drawTextGT(ctx, 'PP-OCRv6 Architecture Notes', 410, 28, 'bold 24px Inter, sans-serif', '#0f172a', 'center');
        drawTextGT(ctx, 'Unified 1.5M - 34.5M Text Detection & Recognition', 410, 62, '14px Inter, sans-serif', '#475569', 'center');
        const left: [string, number, string][] = [
            ['1. Backbone & Neck', 110, 'bold 17px Inter, sans-serif'],
            ['LCNetV4 replaces legacy blocks', 144, '15px Inter, sans-serif'],
            ['with lightweight reparam-', 174, '15px Inter, sans-serif'],
            ['eterized depthwise kernels.', 204, '15px Inter, sans-serif'],
            ['On Intel Xeon CPUs, medium', 256, '15px Inter, sans-serif'],
            ['achieves 86.2% det H-mean', 286, '15px Inter, sans-serif'],
            ['and 83.2% rec accuracy.', 316, '15px Inter, sans-serif'],
            ['Supports 50 languages in', 368, '15px Inter, sans-serif'],
            ['one unified 18710-class', 398, '15px Inter, sans-serif'],
            ['CTC recognition head.', 428, '15px Inter, sans-serif']
        ];
        left.forEach(([t, y, f], i) => drawTextGT(ctx, t, 42, y, f, i === 0 ? '#1e3a8a' : '#1e293b'));
        const right: [string, number, string][] = [
            ['2. Post-Processing', 110, 'bold 17px Inter, sans-serif'],
            ['XY-Cut detects column gutters', 144, '15px Inter, sans-serif'],
            ['before Y-overlap line sorting.', 174, '15px Inter, sans-serif'],
            ['This prevents cross-column', 204, '15px Inter, sans-serif'],
            ['reading order corruption.', 234, '15px Inter, sans-serif'],
            ['Hyphenated tokens split across', 286, '15px Inter, sans-serif'],
            ['lines can be merged automat-', 316, '15px Inter, sans-serif'],
            ['ically during reconstruction.', 346, '15px Inter, sans-serif'],
            ['Ref: example.invalid/paper', 404, '14px monospace'],
            ['Release Date: 2026-01-01', 434, '14px monospace']
        ];
        right.forEach(([t, y, f], i) => drawTextGT(ctx, t, 455, y, f, i === 0 ? '#1e3a8a' : (i >= 8 ? '#475569' : '#1e293b')));
        ctx.fillStyle = '#f8fafc'; ctx.fillRect(408, 106, 4, 360);
    } else if (sampleId === 'skew') {
        cw = 740; ch = 500; c.width = cw; c.height = ch;
        const ctx = c.getContext('2d')!;
        ctx.fillStyle = '#e2e8f0'; ctx.fillRect(0, 0, cw, ch);
        const ang = -0.14;
        ctx.save(); ctx.translate(370, 250); ctx.rotate(ang);
        ctx.fillStyle = '#ffffff'; ctx.shadowColor = 'rgba(15,23,42,0.18)'; ctx.shadowBlur = 24; ctx.shadowOffsetY = 10;
        ctx.fillRect(-260, -145, 520, 290); ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
        ctx.fillStyle = '#1d4ed8'; ctx.fillRect(-260, -145, 14, 290); ctx.restore();
        drawTextGT(ctx, '示 例 姓 名  /  Sample User', 155, 168, 'bold 26px Inter, sans-serif', '#0f172a', 'left', ang);
        drawTextGT(ctx, '示例职位（OCR 测试）', 162, 214, '17px Inter, sans-serif', '#2563eb', 'left', ang);
        drawTextGT(ctx, 'Tel: 000-0000-0000', 171, 268, '16px monospace', '#334155', 'left', ang);
        drawTextGT(ctx, 'Email: sample@example.invalid', 177, 304, '16px monospace', '#334155', 'left', ang);
        drawTextGT(ctx, 'https://example.invalid/ocr', 183, 340, '15px monospace', '#475569', 'left', ang);
        drawTextGT(ctx, '示例地址（已脱敏）', 189, 376, '15px Inter, sans-serif', '#475569', 'left', ang);
    } else if (sampleId === 'pcb') {
        cw = 760; ch = 480; c.width = cw; c.height = ch;
        const ctx = c.getContext('2d')!;
        ctx.fillStyle = '#14532d'; ctx.fillRect(0, 0, cw, ch);
        ctx.strokeStyle = 'rgba(134,239,172,0.18)'; ctx.lineWidth = 3;
        for (let i = 0; i < 12; i++) {
            ctx.beginPath(); ctx.moveTo(0, 40 * i); ctx.lineTo(220, 40 * i); ctx.lineTo(280, 40 * i + 25); ctx.lineTo(cw, 40 * i + 25); ctx.stroke();
        }
        ctx.fillStyle = '#f8fafc'; ctx.fillRect(85, 65, 590, 340);
        ctx.strokeStyle = '#334155'; ctx.lineWidth = 3; ctx.strokeRect(85, 65, 590, 340);
        drawTextGT(ctx, 'INDUSTRIAL CONTROLLER PCB', 115, 92, 'bold 21px monospace', '#0f172a');
        drawTextGT(ctx, 'MODEL: V6-EDGE-960M', 115, 140, 'bold 24px monospace', '#1d4ed8');
        drawTextGT(ctx, 'LOT: TEST-0001', 115, 190, '600 18px monospace', '#0f172a');
        drawTextGT(ctx, 'INPUT: DC 24V / 2.5A', 115, 232, '600 18px monospace', '#0f172a');
        drawTextGT(ctx, 'MFG DATE: 2026-01-01', 115, 274, '600 18px monospace', '#0f172a');
        drawTextGT(ctx, 'SN: ＡＢＣ－００００－００００', 115, 316, '600 18px monospace', '#334155');
        drawTextGT(ctx, 'QC-PASS', 610, 128, 'bold 18px monospace', '#15803d', 'left', Math.PI / 2);
    } else if (sampleId === 'table') {
        cw = 820; ch = 520; c.width = cw; c.height = ch;
        const ctx = c.getContext('2d')!;
        ctx.fillStyle = '#f8fafc'; ctx.fillRect(0, 0, cw, ch);
        ctx.fillStyle = '#ffffff'; ctx.fillRect(28, 22, cw - 56, ch - 44);
        ctx.strokeStyle = '#cbd5e1'; ctx.lineWidth = 1; ctx.strokeRect(28, 22, cw - 56, ch - 44);
        drawTextGT(ctx, '示例表格 · 采购明细（脱敏）', 410, 42, 'bold 21px Inter, sans-serif', '#0f172a', 'center');
        drawTextGT(ctx, '制表日期: 2026-01-01', 54, 78, '12px Inter, sans-serif', '#64748b');
        drawTextGT(ctx, '币种: CNY', 766, 78, '12px Inter, sans-serif', '#64748b', 'right');
        const tx = 50, ty = 108;
        const colWs = [70, 230, 120, 80, 105, 115];
        const rowHs = [42, 48, 48, 48, 48, 48, 46];
        const colXs = [tx]; colWs.forEach(v => colXs.push(colXs[colXs.length - 1] + v));
        const rowYs = [ty]; rowHs.forEach(v => rowYs.push(rowYs[rowYs.length - 1] + v));
        ctx.fillStyle = '#eff6ff'; ctx.fillRect(tx, rowYs[0], 720, rowHs[0]);
        for (let r = 1; r < 6; r++) if (r % 2 === 0) { ctx.fillStyle = '#f8fafc'; ctx.fillRect(tx, rowYs[r], 720, rowHs[r]); }
        ctx.fillStyle = '#f1f5f9'; ctx.fillRect(tx, rowYs[6], 720, rowHs[6]);
        ctx.strokeStyle = '#334155'; ctx.lineWidth = 1.6;
        for (let r = 0; r <= rowHs.length; r++) {
            ctx.beginPath(); ctx.moveTo(tx, rowYs[r]); ctx.lineTo(tx + 720, rowYs[r]); ctx.stroke();
        }
        for (let ci = 0; ci < colXs.length; ci++) {
            const endY = (ci > 0 && ci < 5) ? rowYs[6] : rowYs[7];
            ctx.beginPath(); ctx.moveTo(colXs[ci], ty); ctx.lineTo(colXs[ci], endY); ctx.stroke();
        }
        const headers = ['序号', '设备 / 物料名称', '规格型号', '数量', '单价', '小计金额'];
        headers.forEach((txt, ci) => drawTextGT(ctx, txt, (colXs[ci] + colXs[ci + 1]) / 2, rowYs[0] + 12,
            'bold 14px Inter, sans-serif', '#1e3a8a', 'center'));
        const rows = [
            ['01', '示例设备 A', 'TEST-TINY-1.5M', '12', '¥680.00', '¥8,160.00'],
            ['02', '示例模组 B', 'TEST-IND-S7', '6', '¥1,250.00', '¥7,500.00'],
            ['03', '示例相机 C', 'CAM-TEST-4K', '4', '¥920.00', '¥3,680.00'],
            ['04', '示例交换机 D', 'SW-TEST-8P', '3', '¥540.00', '¥1,620.00'],
            ['05', '示例许可 E', 'LIC-TEST-34M', '1', '¥2,400.00', '¥2,400.00']
        ];
        rows.forEach((rData, ri) => rData.forEach((txt, ci) => {
            const yMid = rowYs[ri + 1] + 16;
            const align: CanvasTextAlign = ci === 1 ? 'left' : (ci >= 4 ? 'right' : 'center');
            const x = ci === 1 ? colXs[ci] + 12 : (ci >= 4 ? colXs[ci + 1] - 12 : (colXs[ci] + colXs[ci + 1]) / 2);
            drawTextGT(ctx, txt, x, yMid, (ci === 0 || ci >= 2) ? '14px monospace' : '14px Inter, sans-serif', '#0f172a', align);
        }));
        drawTextGT(ctx, '合计金额（示例）', colXs[0] + 16, rowYs[6] + 14, 'bold 14px Inter, sans-serif', '#1e293b', 'left');
        drawTextGT(ctx, '¥23,360.00', colXs[6] - 12, rowYs[6] + 14, 'bold 15px monospace', '#1d4ed8', 'right');
        drawTextGT(ctx, '备注: 验收通过后 15 个工作日内结算', 54, 456, '12px Inter, sans-serif', '#64748b');
    } else if (sampleId === 'cad') {
        cw = 840; ch = 560; c.width = cw; c.height = ch;
        const ctx = c.getContext('2d')!;
        ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, cw, ch);
        // 淡蓝图网格与外框
        ctx.strokeStyle = '#eef2f7'; ctx.lineWidth = 1;
        for (let gx = 20; gx < cw; gx += 40) { ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, ch); ctx.stroke(); }
        for (let gy = 20; gy < ch; gy += 40) { ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(cw, gy); ctx.stroke(); }
        ctx.strokeStyle = '#0f172a'; ctx.lineWidth = 2.5; ctx.strokeRect(24, 24, cw - 48, ch - 48);
        // 法兰盘主体与内凹腔矩形
        ctx.strokeStyle = '#0f172a'; ctx.lineWidth = 2.4; ctx.strokeRect(140, 120, 420, 260);
        ctx.lineWidth = 1.8; ctx.strokeRect(230, 175, 240, 150);
        // 中心线 / 虚线
        ctx.save(); ctx.strokeStyle = '#334155'; ctx.lineWidth = 1.3; ctx.setLineDash([12, 6, 3, 6]);
        ctx.beginPath(); ctx.moveTo(105, 250); ctx.lineTo(595, 250); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(350, 95); ctx.lineTo(350, 415); ctx.stroke();
        ctx.restore();
        // 主孔 + 4 个安装孔
        ctx.strokeStyle = '#0f172a'; ctx.lineWidth = 2.4;
        ctx.beginPath(); ctx.arc(350, 250, 46, 0, Math.PI * 2); ctx.stroke();
        ctx.lineWidth = 2.0;
        for (const [hx, hy] of [[185, 165], [515, 165], [185, 335], [515, 335]]) {
            ctx.beginPath(); ctx.arc(hx, hy, 18, 0, Math.PI * 2); ctx.stroke();
        }
        // 45° 倒角 / 加强筋斜线
        ctx.lineWidth = 2.0;
        ctx.beginPath(); ctx.moveTo(140, 165); ctx.lineTo(185, 120); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(515, 120); ctx.lineTo(560, 165); ctx.stroke();
        // 尺寸界线
        ctx.strokeStyle = '#475569'; ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.moveTo(140, 120); ctx.lineTo(140, 72); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(560, 120); ctx.lineTo(560, 72); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(140, 82); ctx.lineTo(560, 82); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(560, 120); ctx.lineTo(620, 120); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(560, 380); ctx.lineTo(620, 380); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(608, 120); ctx.lineTo(608, 380); ctx.stroke();
        // 工程标注与标题栏
        drawTextGT(ctx, '180.0 ±0.05', 350, 58, 'bold 14px monospace', '#0f172a', 'center');
        drawTextGT(ctx, '110.0', 636, 240, 'bold 14px monospace', '#0f172a');
        drawTextGT(ctx, 'Ø48 H7', 404, 200, 'bold 13px monospace', '#1d4ed8');
        drawTextGT(ctx, '4-Ø12 / M6', 148, 396, 'bold 13px monospace', '#0f172a');
        drawTextGT(ctx, 'C2×45°', 78, 118, '12px monospace', '#334155');
        drawTextGT(ctx, 'Ra 1.6', 488, 198, '12px monospace', '#334155');
        drawTextGT(ctx, 'R18.0', 482, 344, '12px monospace', '#334155');
        ctx.strokeStyle = '#0f172a'; ctx.lineWidth = 1.8;
        ctx.strokeRect(560, 444, 256, 92);
        ctx.beginPath(); ctx.moveTo(560, 476); ctx.lineTo(816, 476); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(560, 506); ctx.lineTo(816, 506); ctx.stroke();
        drawTextGT(ctx, 'FLANGE-V6', 572, 452, 'bold 13px Inter, sans-serif', '#0f172a');
        drawTextGT(ctx, 'AL6061-T6  SCALE 1:2', 572, 484, '12px monospace', '#334155');
        drawTextGT(ctx, 'DWG: CAD-2026-088 REV A', 572, 513, '12px monospace', '#334155');
    }
    return { canvas: c, gt };
}

/** 递增管线版本号并释放 busy 占用：旧样张/旧图后续阶段立即作废，新图无需等待 whenOcrIdle() */
function invalidateOcrPipeline(): void {
    pipelineSeq++;
    pipelineRunId++;
    if (w.busy) {
        w.busy = false;
        const busyBtn = elById<HTMLButtonElement>('ocrRunBtn');
        if (busyBtn) busyBtn.disabled = false;
    }
}

function setSourceCanvas(canvas: HTMLCanvasElement, opts: { sampleId?: string; sourceElId?: string | null; sourceAssetId?: string | null } = {}): void {
    invalidateOcrPipeline();
    w.srcCanvas = canvas;
    w.activeLayer = 'raw';
    w.sampleId = opts.sampleId || '';
    w.sourceElId = opts.sourceElId ?? null;
    w.sourceAssetId = opts.sourceAssetId ?? null;
    w.selectedIdx = -1;
    w.zoom = 1;
    w.det.probMap = null;
    w.det.boxes = [];
    w.rec.items = [];
    w.post = null;
    w.paragraphs = [];
    w.cad = null;
    cadCache = null;
    w.srcRgba = null;
    probPreviewCache = null;
    w.autoScene = null;
    w.manualScene = null;
    w.sceneMs = 0;
    w.cadLayerRequested = false;
    w.autoRoutePending = true;
    // 上传瞬间毫秒级视觉预判：在 ONNX 检测开始前即给出初判类型
    try {
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (ctx && canvas.width && canvas.height) {
            const rgba = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
            w.srcRgba = rgba;
            w.preScene = preClassifyImagePixels(rgba, canvas.width, canvas.height);
        } else w.preScene = null;
    } catch { w.preScene = null; }
    showSceneBadge();
    updateModelStatus();
    // 立即同步绘制一次源图，弹窗打开瞬间即出图，消灭白屏等待
    drawOcrPreview();
}

/** 毫秒级预判结果即时展示在场景徽章 */
function showSceneBadge(): void {
    const badge = elById('ocrSceneBadge');
    if (!badge) return;
    const sc = w.autoScene;
    const pre = w.preScene;
    if (sc) {
        const parts: string[] = [];
        const pr = w.post;
        if (pr) {
            const textCount = pr.hybridBlocks.filter(b => b.type === 'text').reduce((s, b) => s + (b.lines?.length || 0), 0);
            if (textCount) parts.push(`${textCount} 行文字`);
            if (pr.tableResult) {
                const n = pr.tableResults?.length || 1;
                parts.push(n > 1 ? `${n} 个表格` : `表格 ${pr.tableResult.nRows}×${pr.tableResult.nCols}`);
            }
            if (pr.colDividers.length) parts.push(`${pr.colDividers.length + 1} 栏`);
            if (w.det.tiles > 1) parts.push(`${w.det.tiles} 段长图`);
        }
        if (w.cad && (w.cad.lines.length || w.cad.rects.length || w.cad.circles.length)) {
            parts.push(`CAD ${w.cad.solidCount}实线/${w.cad.circles.length}圆/${w.cad.rects.length}框`);
        }
        const label = document.createElement('span');
        label.className = 'ocr-scene-label';
        label.textContent = `智能识别: ${sc.label} (${Math.round(sc.conf * 100)}%)`;
        const meta = document.createElement('span');
        meta.className = 'ocr-scene-meta';
        meta.textContent = ` · ${sc.reason}${w.sceneMs > 0 ? ` · ${w.sceneMs.toFixed(1)}ms` : ''}${parts.length ? ` · ${parts.join(' · ')}` : ''}`;
        label.appendChild(meta);
        const conf = document.createElement('span');
        conf.className = 'ocr-scene-conf';
        conf.textContent = w.manualScene ? '手动指定' : '自动';
        badge.textContent = '';
        badge.append(label, conf);
    } else if (pre) {
        const label = document.createElement('span');
        label.className = 'ocr-scene-label';
        label.textContent = `预判中 · 初判 ${pre.label} (${Math.round(pre.conf * 100)}%)`;
        const meta = document.createElement('span');
        meta.className = 'ocr-scene-meta';
        meta.textContent = ` · ${pre.hint} · ${pre.ms.toFixed(1)}ms`;
        label.appendChild(meta);
        const conf = document.createElement('span');
        conf.className = 'ocr-scene-conf';
        conf.textContent = '待识别';
        badge.textContent = '';
        badge.append(label, conf);
    } else {
        badge.textContent = '';
        const span = document.createElement('span');
        span.textContent = '混合版面: 待解析';
        badge.append(span);
    }
    document.querySelectorAll<HTMLElement>('#ocrSceneSwitch .ocr-scene-chip').forEach(btn => {
        const id = btn.dataset.scene;
        btn.classList.toggle('active', id === (w.manualScene || 'auto') || (!w.manualScene && id === 'auto'));
    });
}

/** 智能场景自动预设路由：仅在新图片载入时应用，手动切换标签不被覆盖 */
function applySceneRecommendation(scene: OcrSceneResult | null): void {
    if (!scene) return;
    const preset = SCENE_META[scene.id];
    if (!preset) return;
    w.outTab = preset.outTab;
    w.quickMode = preset.quickMode;
    w.showTable = preset.showTable;
    w.showCad = preset.showCad ?? false;
    const chk = elById<HTMLInputElement>('chkOcrTable');
    if (chk) chk.checked = preset.showTable;
    const cadChk = elById<HTMLInputElement>('chkOcrCad');
    if (cadChk) cadChk.checked = w.showCad;
    if (preset.activeStage) w.activeStage = preset.activeStage;
}

function whenOcrIdle(): Promise<void> {
    if (!w.busy) return Promise.resolve();
    return new Promise(resolve => { w.afterBusyQueue.push(resolve); });
}

/** 推理结束后按入队顺序排空等待回调 */
function drainAfterBusyQueue(): void {
    const queue = w.afterBusyQueue.splice(0);
    for (const next of queue) {
        try { next(); } catch { /* 单个回调失败不阻塞后续排队任务 */ }
    }
}

export function loadOcrSample(sampleId: string): void {
    if (!w.open) showOcrModal();
    const { canvas } = generateSample(sampleId);
    // setSourceCanvas 递增 pipelineSeq 并立即同步绘制预览，旧样张管线后续阶段自动作废
    setSourceCanvas(canvas, { sampleId });
    drawOcrPreview();
    document.querySelectorAll<HTMLElement>('#ocrModal .ocr-sample-btn').forEach(b => b.classList.toggle('active', b.dataset.sample === sampleId));
    void runOcrPipeline().then(() => {
        // 仅当当前仍是该样张时才覆盖输出标签与阶段（防止连续切换样张时过期回调覆盖新结果）
        if (w.sampleId !== sampleId) return;
        if (sampleId === 'table' && w.post?.tableResult) {
            w.outTab = 'table';
            w.quickMode = 'full';
            renderOcrWorkbench();
        } else if (sampleId === 'cad' && w.cad) {
            w.outTab = 'cad';
            w.activeStage = 3;
            w.showCad = true;
            const cadChk = elById<HTMLInputElement>('chkOcrCad');
            if (cadChk) cadChk.checked = true;
            renderOcrWorkbench();
        }
    });
}

export async function loadOcrImage(file: File): Promise<void> {
    if (!file.type.startsWith('image/')) return;
    if (!w.open) openOcrModal();
    // 立即抢占旧样张/旧图管线（无需等待 whenOcrIdle），解码完成即开始识别新图
    invalidateOcrPipeline();
    try {
        // 优先 createImageBitmap 直接解码（避免 base64 膨胀）；失败时回退 objectURL 并在 finally 释放
        let bitmap: ImageBitmap | null = null;
        let source: CanvasImageSource | null = null;
        let natW = 0, natH = 0;
        if (typeof createImageBitmap === 'function') {
            try {
                bitmap = await createImageBitmap(file);
                source = bitmap;
                natW = bitmap.width; natH = bitmap.height;
            } catch { bitmap = null; }
        }
        if (!bitmap) {
            const url = URL.createObjectURL(file);
            try {
                const img = await loadImage(url);
                source = img;
                natW = img.naturalWidth; natH = img.naturalHeight;
            } finally {
                URL.revokeObjectURL(url);
            }
        }
        try {
            const scaleRaw = Math.min(1, 1600 / Math.max(natW, natH));
            const aspect = natH / Math.max(1, natW);
            const scale = aspect > 2.4 ? Math.min(1, 960 / natW) : scaleRaw;
            const c = document.createElement('canvas');
            c.width = Math.max(32, Math.round(natW * scale));
            c.height = Math.max(32, Math.min(16000, Math.round(natH * scale)));
            c.getContext('2d')!.drawImage(source!, 0, 0, c.width, c.height);
            setSourceCanvas(c);
            drawOcrPreview();
        } finally {
            bitmap?.close();
        }
        document.querySelectorAll<HTMLElement>('#ocrModal .ocr-sample-btn').forEach(b => b.classList.remove('active'));
        await runOcrPipeline();
        toast('图片已载入 OCR 工作台', 'success');
    } catch (err) { toast((err as Error).message, 'error'); }
}

/** 把画布上一个 image 元素（按 crop 归一化区域裁切）载入 OCR 工作台 */
async function loadOcrCanvasImageEl(imgEl: CanvasElement): Promise<void> {
    const ref = imgEl.image;
    if (!ref) return;
    // 抢占旧样张/旧图管线，马上载入用户选中的画布图片
    invalidateOcrPipeline();
    const url = state.assets[ref.assetId] || state.assets[ref.originalAssetId];
    if (!url) { toast('未找到图片资源', 'error'); return; }
    try {
        const img = await loadImage(url);
        lastLoadedUrl = url; lastLoadedImg = img;
        const crop = ref.crop;
        const sx = crop ? Math.round(crop.x * img.naturalWidth) : 0;
        const sy = crop ? Math.round(crop.y * img.naturalHeight) : 0;
        const sw = crop ? Math.max(1, Math.round(crop.w * img.naturalWidth)) : img.naturalWidth;
        const sh = crop ? Math.max(1, Math.round(crop.h * img.naturalHeight)) : img.naturalHeight;
        const scale = Math.min(1, 1600 / Math.max(sw, sh));
        const c = document.createElement('canvas');
        c.width = Math.max(32, Math.round(sw * scale));
        c.height = Math.max(32, Math.round(sh * scale));
        c.getContext('2d')!.drawImage(img, sx, sy, sw, sh, 0, 0, c.width, c.height);
        // 先写入选中图片源再打开模态窗，避免 openOcrModal 首次打开时先加载默认样张抢占 busy
        setSourceCanvas(c, { sourceElId: imgEl.id, sourceAssetId: ref.assetId });
        document.querySelectorAll<HTMLElement>('#ocrModal .ocr-sample-btn').forEach(b => b.classList.remove('active'));
        if (!w.open) showOcrModal(); else renderOcrWorkbench();
        drawOcrPreview();
        log(`[画布] 载入图片「${imgEl.name}」${crop ? '（已按 crop 区域裁切）' : ''}`);
        await runOcrPipeline();
    } catch { toast('载入画布图片失败', 'error'); }
}

/** 打开画布图片选择弹窗，列出当前文档所有图片元素供点选 */
export function openOcrCanvasImagePicker(): void {
    openCanvasImagePicker(el => { void loadOcrCanvasImageEl(el); },
        '点击缩略图将对应图片（若已裁剪则按 crop 区域）载入 OCR 工作台识别。');
}

/** 已单选图片则直接识别，否则弹窗让用户从画布图片中选择 */
export async function loadOcrFromSelectedImage(): Promise<void> {
    const sel = selectedEls();
    const imgEl = sel.length === 1 && sel[0].type === 'image' && sel[0].image ? sel[0] : null;
    if (imgEl) { await loadOcrCanvasImageEl(imgEl); return; }
    openOcrCanvasImagePicker();
}

// ---------------------------------------------------------------------------
// 4. 三段式流水线（Worker 推理 + 零冗余递归迭代）
// ---------------------------------------------------------------------------
/** 源图 RGBA 缓存：优先复用 setSourceCanvas 提取的像素，避免多次 getImageData */
function getCanvasRgba(): Uint8ClampedArray {
    const need = w.srcCanvas.width * w.srcCanvas.height * 4;
    if (w.srcRgba && w.srcRgba.length === need) return w.srcRgba;
    const rgba = w.srcCanvas.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, w.srcCanvas.width, w.srcCanvas.height).data;
    w.srcRgba = rgba;
    return rgba;
}

async function runStage1Detection(rgba: Uint8ClampedArray, isStale?: () => boolean): Promise<void> {
    const id = reqSeq++;
    // Transferable 会 detach 传入缓冲，必须切片发送，保护主线程缓存的 srcRgba
    const copy = rgba.slice();
    const r = await sendWorker<Extract<OcrWorkerResponse, { type: 'detDone' }>>(
        { type: 'detect', reqId: id, rgba: copy, width: w.srcCanvas.width, height: w.srcCanvas.height, detParams: w.detParams },
        [copy.buffer]
    );
    if (isStale?.()) return;
    w.det = {
        probMap: r.probMap, padW: r.padW, padH: r.padH, resizeW: r.resizeW, resizeH: r.resizeH,
        scaleX: r.scaleX, scaleY: r.scaleY, boxes: r.boxes, funnel: r.funnel, tiles: r.tiles
    };
    log(`[Det] ${w.srcCanvas.width}×${w.srcCanvas.height} → pad ${r.padW}×${r.padH}，连通域 ${r.funnel.cc} → 最终 ${r.boxes.length} 框`);
    if (r.boostCount > 0) log(`[小字增强] 底部边缘 2× ROI 补充候选 ${r.boostCount} 框`);
}

/** 复用首轮 probMap 重新执行 DBNet 后处理，不再次运行 det.onnx */
async function runZeroRedundantRepost(origW: number, params: OcrDetParams = w.detParams, isStale?: () => boolean): Promise<OcrBox[]> {
    const id = reqSeq++;
    const r = await sendWorker<Extract<OcrWorkerResponse, { type: 'repostDone' }>>(
        { type: 'repost', reqId: id, detParams: params, origW }
    );
    if (isStale?.()) return r.boxes;
    w.det.boxes = r.boxes;
    w.det.funnel = r.funnel;
    log(`[Iter] 复用首轮 probMap 调整阈值 → ${r.boxes.length} 框（未重跑 det.onnx）`);
    return r.boxes;
}

function quadAlmostEqual(a: readonly Pair[], b: readonly Pair[]): boolean {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
        if (Math.abs(a[i][0] - b[i][0]) > 0.5 || Math.abs(a[i][1] - b[i][1]) > 0.5) return false;
    }
    return true;
}

/** 轴对齐包围盒 IoU（用于 repost 后按几何复用识别结果，而非依赖可能重排的 box.id） */
function quadIoU(a: readonly Pair[], b: readonly Pair[]): number {
    const ba = bboxOfQuad(a), bb = bboxOfQuad(b);
    const ix0 = Math.max(ba.x0, bb.x0), iy0 = Math.max(ba.y0, bb.y0);
    const ix1 = Math.min(ba.x1, bb.x1), iy1 = Math.min(ba.y1, bb.y1);
    const iw = Math.max(0, ix1 - ix0), ih = Math.max(0, iy1 - iy0);
    const inter = iw * ih;
    if (inter <= 0) return 0;
    const union = ba.w * ba.h + bb.w * bb.h - inter;
    return union > 0 ? inter / union : 0;
}

/** 检测后处理参数变化：复用 probMap 重算框，按坐标/IoU 匹配旧识别结果，仅对新增/几何变化框增量重跑识别 */
async function rerunDetParams(): Promise<void> {
    if (!w.srcCanvas.width || !w.det.probMap || !worker) { await runOcrPipeline(); return; }
    try {
        const boxes = await runZeroRedundantRepost(w.srcCanvas.width);
        const prevItems = w.rec.items;
        const usedPrev = new Set<number>();
        const matchedPrev = new Map<number, OcrRecItem>();
        const changed: OcrBox[] = [];
        for (const b of boxes) {
            let bestIdx = -1;
            let bestScore = 0;
            for (let i = 0; i < prevItems.length; i++) {
                if (usedPrev.has(i)) continue;
                const prev = prevItems[i];
                if (quadAlmostEqual(prev.unclipQuad, b.unclipQuad)) { bestIdx = i; bestScore = 2; break; }
                const iou = quadIoU(prev.unclipQuad, b.unclipQuad);
                if (iou > bestScore) { bestScore = iou; bestIdx = i; }
            }
            if (bestIdx >= 0 && (bestScore === 2 || bestScore >= 0.85)) {
                usedPrev.add(bestIdx);
                matchedPrev.set(b.id, prevItems[bestIdx]);
            } else {
                changed.push(b);
            }
        }
        const recByBoxId = new Map<number, OcrRecItem>();
        if (changed.length) {
            const id = reqSeq++;
            const r = await sendWorker<Extract<OcrWorkerResponse, { type: 'recDone' }>>(
                { type: 'recognize', reqId: id, useCachedImage: true, boxes: changed, recParams: w.recParams }
            );
            r.items.forEach(it => recByBoxId.set(it.id, it));
        }
        w.rec.items = boxes.map(b => {
            const prev = matchedPrev.get(b.id);
            if (prev) return { ...prev, ...b } as OcrRecItem;
            return recByBoxId.get(b.id) || null;
        }).filter((it): it is OcrRecItem => !!it);
        log(`[Iter] 参数增量更新：${matchedPrev.size} 框复用、${changed.length} 框重识别`);
        runStage3();
    } catch (err) {
        toast(`参数调整失败：${(err as Error).message}`, 'error');
        await runOcrPipeline();
    }
}

async function runStage2Recognition(boxes: OcrBox[], reuseMap = new Map<number, OcrRecItem>(), isStale?: () => boolean): Promise<void> {
    if (!boxes.length) { if (!isStale?.()) w.rec.items = []; return; }
    const id = reqSeq++;
    const r = await sendWorker<Extract<OcrWorkerResponse, { type: 'recDone' }>>(
        { type: 'recognize', reqId: id, useCachedImage: true, boxes, recParams: w.recParams }
    );
    if (isStale?.()) return;
    const byId = new Map(r.items.map(it => [it.id, it]));
    const merged = boxes.map(b => {
        const hit = byId.get(b.id);
        if (hit) {
            if (reuseMap.has(b.id)) {
                const prev = reuseMap.get(b.id)!;
                hit.cropRgba = prev.cropRgba; hit.cropW = prev.cropW; hit.cropH = prev.cropH;
            }
            return hit;
        }
        return reuseMap.get(b.id) || null;
    }).filter((it): it is OcrRecItem => !!it);
    w.rec.items = merged;
    const kept = merged.filter(x => !x.dropped).length;
    log(`[Rec] 识别 ${r.items.length} 框，通过阈值 ${kept}/${r.items.length}`);
    merged.filter(x => x.orientLabel === 'cw').slice(0, 4).forEach(x =>
        log(`[Rec 竖排择优] 框 #${x.id} 自动选用 ↺90° CW (${(x.score * 100).toFixed(1)}%)`));
}

/** 仅对单个文本框重跑局部矫正与 CTC 解码（翻转重识用，避免全图重识别） */
async function rerunSingleOcrBox(boxId: number): Promise<boolean> {
    const box = w.det.boxes.find(b => b.id === boxId);
    const idx = w.rec.items.findIndex(it => it.id === boxId);
    if (!box || idx < 0) return false;
    const id = reqSeq++;
    const r = await sendWorker<Extract<OcrWorkerResponse, { type: 'recDone' }>>(
        { type: 'recognize', reqId: id, useCachedImage: true, boxes: [box], recParams: w.recParams }
    );
    const hit = r.items[0];
    if (!hit) return false;
    w.rec.items[idx] = hit;
    log(`[Rec 单框重识] 框 #${boxId} → ${hit.text || '(空)'} (${(hit.score * 100).toFixed(1)}%)`);
    return true;
}

let cadCache: { key: string; result: OcrCadResult | null } | null = null;

function currentCadKey(sw: number, sh: number): string {
    return `${w.sampleId}|${w.sourceElId}|${sw}x${sh}|${w.rec.items.length}|${w.rec.items.map(it => it.id).join(',')}`;
}

/** CAD 矢量化按需计算并按源图/识别结果缓存；Stage3 参数变化不触发重算 */
function computeCadIfNeeded(rgba: Uint8ClampedArray, sw: number, sh: number, post: ReturnType<typeof postProcessOcr>, force = false): void {
    const key = currentCadKey(sw, sh);
    if (!force && cadCache?.key === key) { w.cad = cadCache.result; return; }
    const cadText = post.orderedItems.map(it => it.normText || it.text).join('\n');
    const strongHits = cadStrongAnnotationCount(cadText);
    const annoHits = cadAnnotationHitCount(cadText);
    // 仅在强工程特征（直径/公差/粗糙度/比例/图号）或 ≥2 处常规工程标注时自动运行 CAD 矢量化，降低普通文本误触发
    const wanted = force || w.autoScene?.id === 'cad' || w.outTab === 'cad' || w.cadLayerRequested
        || strongHits >= 1 || annoHits >= 2;
    if (!wanted) { w.cad = null; return; }
    const result = post.orderedItems.length || w.rec.items.length
        ? analyzeCadDrawing(rgba, sw, sh, post.orderedItems.length ? post.orderedItems : w.rec.items)
        : null;
    cadCache = { key, result };
    w.cad = result;
}

/** 用户手动切到 CAD 标签或导入/导出 CAD 时确保矢量结果已就绪 */
function ensureCadComputed(): void {
    if (!w.srcCanvas.width || !w.srcCanvas.height || !w.post) return;
    computeCadIfNeeded(getCanvasRgba(), w.srcCanvas.width, w.srcCanvas.height, w.post, true);
}

function runStage3(): void {
    const sw = w.srcCanvas.width, sh = w.srcCanvas.height;
    const rgba = getCanvasRgba();
    w.rec.items.forEach((it, idx) => {
        it.origIdx = idx;
        // 按最新舍弃阈值重算过滤标记，保证 Stage 2 面板滑块即时生效
        it.dropped = it.score < w.recParams.drop_score;
    });
    const post = postProcessOcr(w.rec.items, sw, sh, w.postParams, w.tier, true, rgba);
    // 为每个有效框采样视觉属性（文字主色 / 底色 / 字号 / 字重）
    for (const it of w.rec.items) {
        it.visual = sampleTextStyle(rgba, sw, sh, it.unclipQuad);
    }
    w.post = post;
    w.paragraphs = clusterBoxesToParagraphs(w.rec.items, sw, sh, w.postParams, rgba, post);
    const tScene = performance.now();
    if (w.manualScene) {
        const id = w.manualScene;
        const scores = Object.fromEntries((Object.keys(SCENE_META) as OcrSceneId[]).map(k => [k, k === id ? 1 : 0])) as Record<OcrSceneId, number>;
        w.autoScene = { id, label: SCENE_META[id].label, conf: 1, reason: '手动切换', scores };
    } else {
        w.autoScene = classifyDocumentScene(rgba, sw, sh, post);
    }
    w.sceneMs = performance.now() - tScene;
    log(`[智能场景] 识别为「${w.autoScene.label}」(${Math.round(w.autoScene.conf * 100)}% · ${w.autoScene.reason} · ${w.sceneMs.toFixed(1)}ms)`);
    computeCadIfNeeded(rgba, sw, sh, post);
    if (w.selectedIdx < 0 || w.selectedIdx >= w.rec.items.length) w.selectedIdx = w.rec.items.length ? 0 : -1;
    renderOcrWorkbench();
}

export async function runOcrPipeline(): Promise<void> {
    if (!w.srcCanvas.width || !w.srcCanvas.height) return;
    // 每次运行递增版本号：旧任务（如默认样张）在任意 await 后检测到 stale 即丢弃后续阶段，不阻塞新图
    const seq = ++pipelineSeq;
    const stale = (): boolean => seq !== pipelineSeq;
    pipelineRunId++;
    w.busy = true;
    const busyBtn = elById<HTMLButtonElement>('ocrRunBtn');
    if (busyBtn) busyBtn.disabled = true;
    const bar = elById<HTMLDivElement>('ocrProgressBar');
    if (bar) bar.style.width = '0%';
    const t0 = performance.now();
    try {
        const wanted = w.tierMode === 'manual' ? w.tier : await pickTierForImage();
        if (stale()) return;
        if (!wanted) {
            setStatus('未找到可用模型，请点击「挂载模型」选择 det.onnx / rec.onnx');
            toast('尚无可用的 PP-OCRv6 .onnx 模型，请点击「挂载模型」', 'error');
            renderOcrWorkbench();
            return;
        }
        if (activeTier !== wanted || !activeDict.length) {
            const ok = await activateOcrTier(wanted);
            if (stale()) return;
            if (!ok) { renderOcrWorkbench(); return; }
        }
        const rgba = getCanvasRgba();
        await runStage1Detection(rgba, stale);
        if (stale()) return;
        await runStage2Recognition(w.det.boxes, new Map(), stale);
        if (stale()) return;
        w.iterJ = evaluatePipelineQuality(w.rec.items).J;

        // 零冗余自迭代：仅复用首轮 probMap 调整 DBNet 后处理参数，并只重识别受影响框
        // 使用局部临时参数，绝不永久改写用户的 w.detParams 设定
        if (w.recursiveEnabled && w.rec.items.length < 3) {
            const iterParams: OcrDetParams = {
                ...w.detParams,
                thresh: Math.max(0.14, Number((w.detParams.thresh - 0.06).toFixed(2))),
                box_thresh: Math.max(0.28, Number((w.detParams.box_thresh - 0.08).toFixed(2))),
                use_dilation: true
            };
            const prevById = new Map(w.rec.items.map(it => [it.id, it]));
            const boxes = await runZeroRedundantRepost(w.srcCanvas.width, iterParams, stale);
            if (stale()) return;
            const changed = boxes.filter(b => !prevById.has(b.id));
            if (changed.length) {
                const recCopy = new Map(prevById);
                const id = reqSeq++;
                const r = await sendWorker<Extract<OcrWorkerResponse, { type: 'recDone' }>>(
                    { type: 'recognize', reqId: id, useCachedImage: true, boxes: changed, recParams: w.recParams }
                );
                if (stale()) return;
                r.items.forEach(it => recCopy.set(it.id, it));
                w.rec.items = boxes.map(b => recCopy.get(b.id)).filter((it): it is OcrRecItem => !!it);
            }
            w.iterJ = evaluatePipelineQuality(w.rec.items).J;
        }
        runStage3();
        if (w.autoRoutePending) {
            applySceneRecommendation(w.autoScene);
            w.autoRoutePending = false;
            renderOcrWorkbench();
        }
        const txt = elById('ocrProgressText');
        const kept = w.rec.items.filter(i => !i.dropped).length;
        const ms = Math.round(performance.now() - t0);
        if (txt) txt.textContent = `识别完成 · ${kept} 行 · ${(ms / 1000).toFixed(1)}s`;
        log(`[性能] ${TIER_INFO[w.tier].label} 全流程 ${ms} ms，${kept} 行`);
    } catch (err) {
        // 被新图/新样张抢占的旧任务静默退出，不弹出过期错误
        if (stale()) return;
        toast(`OCR 推理失败：${(err as Error).message}`, 'error');
        log(`[错误] ${(err as Error).message}`);
        renderOcrWorkbench();
    } finally {
        // 仅最新任务拥有 busy 复位权，避免过期任务 finally 误清新任务状态
        if (seq === pipelineSeq) {
            w.busy = false;
            if (busyBtn) busyBtn.disabled = false;
            drainAfterBusyQueue();
        }
    }
}

// ---------------------------------------------------------------------------
// 5. 工作台 UI 渲染
// ---------------------------------------------------------------------------
/** 仅展示工作台模态窗（不自动加载样张/启动识别），供已有明确图片源的入口复用 */
function showOcrModal(): void {
    w.open = true;
    const modal = elById('ocrModal');
    if (modal) modal.style.display = 'flex';
    bindOcrEventsOnce();
    updateModelStatus();
    renderOcrWorkbench();
}

export function openOcrModal(): void {
    showOcrModal();
    // 首次加载与 w.sampleId 初始值及 index.html 默认 active 样张保持一致（receipt）
    if (!w.srcCanvas.width) {
        loadOcrSample(w.sampleId || 'receipt');
    } else if (!w.post) {
        // 已有源图但尚未产出识别结果（如上次被抢占/关闭）才补跑
        void runOcrPipeline();
    }
    // 已有有效识别结果时仅展示既有画面与结果，不重复重跑 runOcrPipeline()
    drawOcrPreview();
}

export function closeOcrModal(): void {
    w.open = false;
    const modal = elById('ocrModal');
    if (modal) modal.style.display = 'none';
    if (regionCleanup) { regionCleanup(); regionCleanup = null; }
}

function drawOcrPreview(): void {
    const canvas = elById<HTMLCanvasElement>('ocrMainCanvas');
    if (!canvas) return;
    const sw = w.srcCanvas.width, sh = w.srcCanvas.height;
    if (!sw || !sh) return;
    // 仅在尺寸变化时重建 backing store，避免每次选中/缩放都重新分配整幅画布
    if (canvas.width !== sw || canvas.height !== sh) {
        canvas.width = sw; canvas.height = sh;
    } else {
        canvas.getContext('2d')!.clearRect(0, 0, sw, sh);
    }
    const ctx = canvas.getContext('2d')!;
    if (w.activeLayer === 'raw') {
        ctx.drawImage(w.srcCanvas, 0, 0);
    } else if (w.det.probMap) {
        const layer = w.activeLayer === 'prob' ? 'prob' : 'binary';
        let tmp: HTMLCanvasElement;
        const cache = probPreviewCache;
        if (cache && cache.probMap === w.det.probMap && cache.layer === layer
            && cache.thresh === w.detParams.thresh && cache.padW === w.det.padW && cache.padH === w.det.padH
            && cache.resizeW === w.det.resizeW && cache.resizeH === w.det.resizeH) {
            tmp = cache.canvas;
        } else {
            tmp = document.createElement('canvas');
            tmp.width = w.det.padW; tmp.height = w.det.padH;
            const tctx = tmp.getContext('2d')!;
            const img = tctx.createImageData(w.det.padW, w.det.padH);
            const d = img.data;
            if (layer === 'prob' && w.det.probMap) {
                for (let i = 0; i < w.det.probMap.length; i++) {
                    const v = Math.max(0, Math.min(1, w.det.probMap[i]));
                    d[i * 4] = Math.round(Math.min(255, Math.max(0, (v - 0.35) * 420)));
                    d[i * 4 + 1] = Math.round(v < 0.5 ? v * 460 : (1 - v) * 460);
                    d[i * 4 + 2] = Math.round(Math.max(30, (1 - v * 1.4) * 235));
                    d[i * 4 + 3] = 255;
                }
            } else {
                for (let i = 0; i < w.det.probMap.length; i++) {
                    const v = w.det.probMap[i] > w.detParams.thresh ? 255 : 18;
                    d[i * 4] = v; d[i * 4 + 1] = v; d[i * 4 + 2] = v; d[i * 4 + 3] = 255;
                }
            }
            tctx.putImageData(img, 0, 0);
            probPreviewCache = {
                probMap: w.det.probMap, layer, thresh: w.detParams.thresh,
                padW: w.det.padW, padH: w.det.padH, resizeW: w.det.resizeW, resizeH: w.det.resizeH, canvas: tmp
            };
        }
        ctx.drawImage(tmp, 0, 0, w.det.resizeW, w.det.resizeH, 0, 0, sw, sh);
        if (w.det.tiles > 1) {
            // 长图多切片场景：概率图仅来自第 1 切片，明确提示避免误以为整图概率
            ctx.save();
            ctx.fillStyle = 'rgba(15,23,42,.72)';
            const hint = `多切片长图：当前概率图仅显示第 1/${w.det.tiles} 切片`;
            ctx.font = 'bold 14px Inter, sans-serif';
            const tw = ctx.measureText(hint).width;
            ctx.fillRect(10, 10, tw + 20, 28);
            ctx.fillStyle = '#ffffff';
            ctx.textBaseline = 'middle';
            ctx.fillText(hint, 20, 24);
            ctx.restore();
        }
    }
    if (w.showTable && w.activeLayer === 'raw' && w.post) {
        const tables = allOcrTables();
        if (tables.length) {
            ctx.save();
            for (const tb of tables) {
                ctx.strokeStyle = 'rgba(13,148,136,.85)'; ctx.lineWidth = 2;
                // 有线表按实际线段绘制（含分段竖线与跨行合并留白），无线表仍按整行/整列投影线绘制
                const hSegs = tb.hSegments || [], vSegs = tb.vSegments || [];
                if (hSegs.length) {
                    for (const s of hSegs) { ctx.beginPath(); ctx.moveTo(s.start, s.pos); ctx.lineTo(s.end, s.pos); ctx.stroke(); }
                } else {
                    tb.rowYs.forEach(y => { ctx.beginPath(); ctx.moveTo(tb.colXs[0], y); ctx.lineTo(tb.colXs[tb.nCols], y); ctx.stroke(); });
                }
                if (vSegs.length) {
                    for (const s of vSegs) { ctx.beginPath(); ctx.moveTo(s.pos, s.start); ctx.lineTo(s.pos, s.end); ctx.stroke(); }
                } else {
                    tb.colXs.forEach(x => { ctx.beginPath(); ctx.moveTo(x, tb.rowYs[0]); ctx.lineTo(x, tb.rowYs[tb.nRows]); ctx.stroke(); });
                }
                tb.rowYs.forEach((y, ri) => {
                    if (ri < tb.nRows) {
                        const cy = (y + tb.rowYs[ri + 1]) / 2;
                        ctx.fillStyle = 'rgba(13,148,136,.9)';
                        ctx.fillRect(Math.max(0, tb.colXs[0] - 24), cy - 8, 21, 16);
                        ctx.fillStyle = '#fff'; ctx.font = 'bold 10px monospace'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
                        ctx.fillText(`R${ri + 1}`, Math.max(10.5, tb.colXs[0] - 13.5), cy);
                    }
                });
                tb.colXs.forEach((x, ci) => {
                    if (ci < tb.nCols) {
                        const cx = (x + tb.colXs[ci + 1]) / 2;
                        ctx.fillStyle = 'rgba(13,148,136,.9)';
                        ctx.fillRect(cx - 11, Math.max(0, tb.rowYs[0] - 19), 22, 16);
                        ctx.fillStyle = '#fff'; ctx.font = 'bold 10px monospace'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
                        ctx.fillText(`C${ci + 1}`, cx, Math.max(8, tb.rowYs[0] - 11));
                    }
                });
            }
            ctx.restore();
        }
    }
    if (w.showCad && w.activeLayer === 'raw' && w.cad) {
        const cad = w.cad;
        ctx.save();
        for (const ln of cad.lines) {
            ctx.beginPath(); ctx.moveTo(ln.x1, ln.y1); ctx.lineTo(ln.x2, ln.y2);
            ctx.strokeStyle = ln.style === 'dashed' ? 'rgba(217,119,6,.78)' : 'rgba(6,182,212,.62)';
            ctx.lineWidth = ln.style === 'dashed' ? 1.8 : 1.5;
            ctx.setLineDash(ln.style === 'dashed' ? [7, 5] : []);
            ctx.stroke();
        }
        ctx.setLineDash([]);
        ctx.strokeStyle = 'rgba(16,185,129,.85)'; ctx.lineWidth = 2;
        for (const r of cad.rects) ctx.strokeRect(r.x, r.y, r.w, r.h);
        for (const cir of cad.circles) {
            ctx.beginPath(); ctx.arc(cir.cx, cir.cy, cir.r, 0, Math.PI * 2);
            ctx.strokeStyle = 'rgba(225,29,72,.88)'; ctx.lineWidth = 2.2; ctx.stroke();
            ctx.fillStyle = 'rgba(225,29,72,.9)';
            ctx.beginPath(); ctx.arc(cir.cx, cir.cy, 2.5, 0, Math.PI * 2); ctx.fill();
        }
        ctx.strokeStyle = 'rgba(124,58,237,.75)'; ctx.lineWidth = 1.4; ctx.setLineDash([4, 3]);
        for (const lk of cad.links) {
            ctx.beginPath(); ctx.moveTo(lk.ax, lk.ay); ctx.lineTo(lk.tx, lk.ty); ctx.stroke();
        }
        ctx.restore();
    }
    if (w.showCols && w.post?.colDividers.length) {
        ctx.save(); ctx.strokeStyle = 'rgba(16,185,129,.85)'; ctx.lineWidth = 2; ctx.setLineDash([8, 6]);
        for (const dx of w.post.colDividers) { ctx.beginPath(); ctx.moveTo(dx, 0); ctx.lineTo(dx, sh); ctx.stroke(); }
        ctx.restore();
    }
    const orderMap = new Map(w.post?.orderedItems.map(it => [it.id, it.order]) || []);
    w.rec.items.forEach((it, idx) => {
        const sel = idx === w.selectedIdx;
        if (w.showPoly) {
            ctx.save(); ctx.beginPath();
            it.rawQuad.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
            ctx.closePath(); ctx.strokeStyle = 'rgba(245,158,11,.9)'; ctx.lineWidth = 1.5; ctx.setLineDash([4, 3]); ctx.stroke(); ctx.restore();
        }
        if (w.showUnclip || sel) {
            ctx.save(); ctx.beginPath();
            it.unclipQuad.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
            ctx.closePath();
            ctx.fillStyle = sel ? 'rgba(37,99,235,.20)' : (it.dropped ? 'rgba(148,163,184,.16)' : 'rgba(16,185,129,.10)');
            ctx.strokeStyle = sel ? '#2563eb' : (it.dropped ? '#94a3b8' : '#059669');
            ctx.lineWidth = sel ? 3 : 1.75; ctx.fill(); ctx.stroke(); ctx.restore();
        }
        const order = orderMap.get(it.id);
        if (w.showOrder && order) {
            const [bx, by] = it.unclipQuad[0];
            ctx.save(); ctx.fillStyle = sel ? '#2563eb' : '#7c3aed';
            ctx.beginPath(); ctx.roundRect(bx - 2, by - 16, order >= 10 ? 22 : 16, 15, 4); ctx.fill();
            ctx.fillStyle = '#fff'; ctx.font = 'bold 10px monospace'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
            ctx.fillText(String(order), bx + (order >= 10 ? 9 : 6), by - 8.5); ctx.restore();
        }
    });
    // 按视口宽度等比铺满显示（不裁切左右边），zoom 相对适配宽度缩放
    const vpEl = elById('ocrViewport');
    const availW = Math.max(120, (vpEl?.clientWidth || 640) - 28);
    const dispW = Math.round(availW * w.zoom);
    const dispH = Math.round(sh * (dispW / sw));
    canvas.style.width = `${dispW}px`;
    canvas.style.height = `${dispH}px`;
    const meta = elById('ocrCanvasMeta');
    if (meta) {
        const tileHint = w.det.tiles > 1 && w.activeLayer !== 'raw' ? ' · 概率图仅首切片' : '';
        meta.textContent = `${sw}×${sh} → pad ${w.det.padW}×${w.det.padH} · ${Math.round(w.zoom * 100)}%${tileHint}`;
    }
}

function renderOcrInspector(): void {
    const it = w.rec.items[w.selectedIdx];
    const badge = elById('ocrSelBadge');
    const txt = elById('ocrSelText');
    const scores = elById('ocrSelScores');
    const strip = elById('ocrSelChars');
    const crop = elById<HTMLCanvasElement>('ocrSelCrop');
    if (!badge || !txt || !scores || !strip || !crop) return;
    if (!it) {
        badge.textContent = '点击画布或列表中的文本框';
        elById('ocrFlipBoxBtn')?.classList.add('hidden');
        txt.textContent = '—'; scores.textContent = ''; strip.textContent = '';
        crop.width = 1; crop.height = 1;
        return;
    }
    const oriTxt = it.orientLabel === 'cw' ? ' · 竖排↺90°CW'
        : it.orientLabel === 'ccw' ? ' · 竖排↻90°CCW'
        : it.orientLabel === 'flip180' ? ' · 已翻转180°' : '';
    badge.textContent = `框 #${it.id}${oriTxt}${it.dropped ? ' · 已过滤' : ''}`;
    const flipBtn = elById<HTMLButtonElement>('ocrFlipBoxBtn');
    if (flipBtn) flipBtn.classList.remove('hidden');
    txt.textContent = it.text || '(空)';
    scores.textContent = `均值 ${(it.score * 100).toFixed(1)}% · 几何 ${(it.geoScore * 100).toFixed(1)}% · 倾角 ${(it.angle * 180 / Math.PI).toFixed(1)}°`;
    strip.textContent = '';
    it.chars.slice(0, 48).forEach(c => {
        const s = document.createElement('span');
        s.className = `ocr-char-chip ${c.prob >= 0.85 ? 'hi' : c.prob >= 0.55 ? 'mid' : 'lo'}`;
        s.title = `t=${c.t} · ${(c.prob * 100).toFixed(1)}%`;
        s.textContent = `${c.ch === ' ' ? '␣' : c.ch} ${Math.round(c.prob * 100)}`;
        strip.appendChild(s);
    });
    // 仅当阶段 02 面板展开时才绘制切片缩略图；裁剪数据按需向 Worker 请求（避免 recDone 全量克隆）
    if (w.activeStage === 2) {
        if (it.cropRgba && it.cropRgba.length >= it.cropW * it.cropH * 4 && it.cropW > 0 && it.cropH > 0) {
            crop.width = it.cropW; crop.height = it.cropH;
            const cropCtx = crop.getContext('2d')!;
            const cropImg = cropCtx.createImageData(it.cropW, it.cropH);
            cropImg.data.set(it.cropRgba);
            cropCtx.putImageData(cropImg, 0, 0);
        } else {
            crop.width = 1; crop.height = 1;
            void requestOcrCrop(it);
        }
    }
}

const cropPending = new Set<OcrRecItem>();

/** 按需向 Worker 请求单个文本框的矫正切片（复用 Worker 内存中的源图，零全量传输） */
async function requestOcrCrop(it: OcrRecItem): Promise<void> {
    if (cropPending.has(it) || typeof Worker === 'undefined' || !worker) return;
    const box = w.det.boxes.find(b => b.id === it.id);
    if (!box) return;
    const runToken = pipelineRunId;
    cropPending.add(it);
    try {
        const id = reqSeq++;
        const r = await sendWorker<Extract<OcrWorkerResponse, { type: 'cropDone' }>>(
            { type: 'getCrop', reqId: id, box, vertRatio: w.recParams.vert_ratio }
        );
        // 过期校验：切图 / 重算框 / 重新识别后旧回传直接丢弃，防止写入过期 item 或渲染错位
        if (runToken !== pipelineRunId || !w.rec.items.includes(it) || !w.det.boxes.includes(box)) return;
        if (r.width <= 0 || r.height <= 0 || r.rgba.length < r.width * r.height * 4) return;
        it.cropRgba = r.rgba; it.cropW = r.width; it.cropH = r.height;
        if (w.open && w.activeStage === 2 && w.selectedIdx >= 0 && w.rec.items[w.selectedIdx] === it) renderOcrInspector();
    } catch { /* 切片按需加载失败时保持占位 */ }
    finally { cropPending.delete(it); }
}

/** 阶段 03 · CAD 矢量统计卡片、工程标注↔图元关联列表与 DXF / SVG 一键导出 */
function renderOcrCadPanel(cadWrap: HTMLElement): void {
    const cad = w.cad;
    if (!cad || (!cad.lines.length && !cad.rects.length && !cad.circles.length && !cad.annotations.length)) {
        cadWrap.innerHTML = '<div class="ocr-empty-hint">未提取到 CAD 矢量图元，可点击「CAD工程图纸」样张体验</div>';
        return;
    }
    const stats = [
        { k: 'solid', n: cad.solidCount, label: '实线' },
        { k: 'dashed', n: cad.dashedCount, label: '虚/中心' },
        { k: 'diag', n: cad.diagCount, label: '斜线' },
        { k: 'circles', n: cad.circles.length, label: '圆/弧' },
        { k: 'rects', n: cad.rects.length, label: '矩形' }
    ];
    const annosHtml = cad.annotations.length
        ? cad.annotations.map(a => `<button type="button" class="ocr-cad-anno" data-cad-idx="${a.origIdx}"><span><span class="ocr-cad-anno-tag">${esc(a.label)}</span><span class="ocr-cad-anno-val">${esc(a.value)}</span></span><span class="ocr-cad-anno-link" title="${esc(a.linkedTo || '未关联')}">${esc(a.linkedTo || '未关联')}</span></button>`).join('')
        : '<div class="ocr-empty-hint">未识别到工程尺寸标注</div>';
    cadWrap.innerHTML = `
        <div class="ocr-cad-head">
            <div class="ocr-cad-stats">${stats.map(s => `<div class="ocr-cad-stat" data-k="${s.k}"><b>${s.n}</b><span>${s.label}</span></div>`).join('')}</div>
            <div class="ocr-cad-actions">
                <button type="button" class="ocr-cad-btn dxf" id="ocrExportDxfBtn" title="导出标准 AutoCAD R12 DXF（Y 轴翻转 + 5 图层 + DASHED 线型）">⬇ 导出 DXF</button>
                <button type="button" class="ocr-cad-btn svg" id="ocrExportSvgBtn" title="导出分层矢量 SVG，可直接拖入矢量设计软件">⬇ 导出 SVG</button>
                <button type="button" class="ocr-cad-btn canvas" id="ocrCadCardImportBtn" title="导入为原生可编辑矢量元素，Ctrl+Shift+G 解组后可逐个编辑">导入画布</button>
            </div>
        </div>
        <div class="ocr-cad-list">
            <div class="ocr-cad-list-head"><span>工程标注与图元关联 (${cad.annotations.length})</span><span>${cad.isDarkBg ? '暗底图纸(已反相)' : '浅底图纸'}</span></div>
            ${annosHtml}
        </div>`;
    cadWrap.querySelectorAll<HTMLElement>('[data-cad-idx]').forEach(btn => {
        btn.addEventListener('click', () => focusOcrBox(Number(btn.dataset.cadIdx)));
    });
    elById('ocrExportDxfBtn')?.addEventListener('click', downloadCadDxf);
    elById('ocrExportSvgBtn')?.addEventListener('click', downloadCadSvg);
    elById('ocrCadCardImportBtn')?.addEventListener('click', () => importOcrCadToCanvas());
}

function cadTextItems(): OcrRecItem[] {
    return w.post?.orderedItems.length ? w.post.orderedItems : w.rec.items;
}

function downloadCadFile(content: string, ext: 'dxf' | 'svg', mime: string): void {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = `ppocrv6_${w.sampleId || 'image'}_vector.${ext}`;
    a.click();
    // 延迟释放，避免部分浏览器在下载启动前即失效
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadCadDxf(): void {
    ensureCadComputed();
    if (!w.cad) { toast('当前图片未提取到 CAD 矢量图元', 'error'); return; }
    downloadCadFile(exportCadToDXF(w.cad, cadTextItems(), w.srcCanvas.height), 'dxf', 'application/dxf');
    toast('已导出标准 AutoCAD R12 DXF 图层文件', 'success');
}

export function downloadCadSvg(): void {
    ensureCadComputed();
    if (!w.cad) { toast('当前图片未提取到 CAD 矢量图元', 'error'); return; }
    downloadCadFile(exportCadToSVG(w.cad, cadTextItems(), w.srcCanvas.width, w.srcCanvas.height), 'svg', 'image/svg+xml;charset=utf-8');
    toast('已导出分层 SVG 矢量文件', 'success');
}

function renderOcrResults(): void {
    const list = elById('ocrQuickList');
    const full = elById('ocrQuickFull');
    if (!list || !full) return;
    const query = w.quickSearch.trim().toLowerCase();
    const orderLookup = new Map((w.post?.orderedItems || []).map(o => [o.id, o.order]));
    const ordered = w.rec.items.map((it, idx) => ({ it, idx, order: orderLookup.get(it.id) ?? 9999 }))
        .sort((a, b) => a.order - b.order || a.idx - b.idx);
    const filtered = query ? ordered.filter(x => (x.it.text || '').toLowerCase().includes(query)) : ordered;
    const count = elById('ocrQuickCount');
    if (count) count.textContent = query ? `${filtered.length}/${ordered.length} 行` : `${ordered.length} 行`;
    list.textContent = '';
    for (const { it, idx, order } of filtered) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `ocr-quick-row ${idx === w.selectedIdx ? 'active' : ''} ${it.dropped ? 'dropped' : ''}`;
        btn.dataset.idx = String(idx);
        const oriTag = it.orientLabel === 'cw' ? ' · ↺90°CW'
            : it.orientLabel === 'ccw' ? ' · ↻90°CCW'
            : it.orientLabel === 'flip180' ? ' · 180°' : '';
        btn.innerHTML = `<span class="ocr-order-badge">${order < 9999 ? order : '·'}</span><span class="ocr-quick-body"><span class="ocr-quick-text">${esc(it.text || '(空)')}</span><span class="ocr-quick-meta">${(it.score * 100).toFixed(1)}%${oriTag}${it.dropped ? ' · 已过滤' : ''}${it.visual ? ` · ${it.visual.textColor}` : ''}</span></span>`;
        list.appendChild(btn);
    }
    list.classList.toggle('hidden', w.quickMode !== 'list');
    full.classList.toggle('hidden', w.quickMode !== 'full');
    if (w.quickMode === 'full') {
        full.textContent = '';
        if (w.post && !query) {
            const renderLines = (lines: typeof w.post.structuredLines): void => {
                for (const ln of lines) {
                    if (ln.isNewCol && ln.colLabel) {
                        const h = document.createElement('div');
                        h.className = 'ocr-col-label'; h.textContent = ln.colLabel;
                        full.appendChild(h);
                    }
                    const row = document.createElement('div');
                    row.className = `ocr-full-line ${ln.isNewPara ? 'para' : ''}`;
                    for (const en of ln.entries) {
                        const sp = document.createElement('span');
                        sp.className = `ocr-full-span ${en.origIdx === w.selectedIdx ? 'active' : ''}`;
                        sp.dataset.idx = String(en.origIdx);
                        sp.title = `#${en.order} · ${(en.score * 100).toFixed(1)}%`;
                        sp.textContent = en.text || '';
                        row.appendChild(sp);
                    }
                    full.appendChild(row);
                }
            };
            const blocks = w.post.hybridBlocks.length ? w.post.hybridBlocks : [{ type: 'text' as const, lines: w.post.structuredLines }];
            for (const blk of blocks) {
                if (blk.type === 'table' && blk.table) {
                    const tr = blk.table;
                    const wrap = document.createElement('div');
                    wrap.className = 'ocr-full-table';
                    const cap = document.createElement('div');
                    cap.className = 'ocr-full-table-cap';
                    cap.textContent = `内嵌表格 · ${tr.method === 'bordered' ? '有线网格' : '投影网格'} · ${tr.nRows}×${tr.nCols}`;
                    wrap.appendChild(cap);
                    const table = document.createElement('table');
                    table.className = 'ocr-full-table-grid';
                    const tbody = document.createElement('tbody');
                    tr.matrix.forEach((row, ri) => {
                        const trEl = document.createElement('tr');
                        const isHead = ri < (tr.headerRows ?? 0);
                        row.filter(c => !c.hidden).forEach(c => {
                            const cell = document.createElement(isHead ? 'th' : 'td');
                            if (c.colSpan > 1) cell.colSpan = c.colSpan;
                            if ((c.rowSpan || 1) > 1) cell.rowSpan = c.rowSpan!;
                            cell.textContent = c.text || '';
                            if (c.origIdx >= 0) {
                                cell.dataset.idx = String(c.origIdx);
                                cell.classList.add('ocr-full-cell');
                                if (c.origIdx === w.selectedIdx) cell.classList.add('active');
                            }
                            trEl.appendChild(cell);
                        });
                        tbody.appendChild(trEl);
                    });
                    table.appendChild(tbody);
                    wrap.appendChild(table);
                    full.appendChild(wrap);
                } else if (blk.lines) renderLines(blk.lines);
            }
        } else {
            for (const { it, idx } of filtered) {
                const row = document.createElement('div');
                row.className = 'ocr-full-line';
                const sp = document.createElement('span');
                sp.className = `ocr-full-span ${idx === w.selectedIdx ? 'active' : ''}`;
                sp.dataset.idx = String(idx);
                sp.textContent = it.text || '';
                row.appendChild(sp); full.appendChild(row);
            }
        }
    }
    const ent = elById('ocrEntityChips');
    if (ent) {
        ent.textContent = '';
        (w.post?.entities || []).forEach(e => {
            const b = document.createElement('button');
            b.type = 'button'; b.className = 'ocr-entity-chip'; b.dataset.val = e.value;
            b.innerHTML = `<b>${esc(e.type)}</b>: ${esc(e.value)}`;
            ent.appendChild(b);
        });
    }
    const out = elById<HTMLPreElement>('ocrOutputPre');
    const tableWrap = elById('ocrTableWrap');
    const cadWrap = elById('ocrCadWrap');
    if (w.outTab === 'cad' && cadWrap) {
        tableWrap?.classList.add('hidden');
        out?.classList.add('hidden');
        cadWrap.classList.remove('hidden');
        renderOcrCadPanel(cadWrap);
    } else {
        cadWrap?.classList.add('hidden');
        if (w.outTab === 'table' && tableWrap) {
            tableWrap.classList.remove('hidden');
            out?.classList.add('hidden');
            const tables = allOcrTables();
            if (!tables.length) {
                tableWrap.innerHTML = '<div class="ocr-empty-hint">当前图片未检测到结构化表格，可点击「表格报表」样本体验</div>';
            } else {
                tableWrap.innerHTML = tables.map((tr, ti) => {
                    const rowsHtml = tr.matrix.map((row, ri) => {
                        const isHead = ri < (tr.headerRows ?? 0);
                        const cellsHtml = row.filter(c => !c.hidden).map(c => {
                            const tag = isHead ? 'th' : 'td';
                            const spanAttr = (c.colSpan > 1 ? ` colspan="${c.colSpan}"` : '')
                                + ((c.rowSpan || 1) > 1 ? ` rowspan="${c.rowSpan}"` : '');
                            const clickCls = c.origIdx >= 0 ? 'ocr-table-cell clickable' : 'ocr-table-cell';
                            return `<${tag}${spanAttr} data-cell-idx="${c.origIdx}" class="${clickCls} ${isHead ? 'head' : ''}">${esc(c.text || '')}</${tag}>`;
                        }).join('');
                        return `<tr>${cellsHtml}</tr>`;
                    }).join('');
                    const cap = tables.length > 1 ? `表格 ${ti + 1}/${tables.length} · ` : '';
                    return `<div class="ocr-table-meta"><span>${cap}识别方式: ${tr.method === 'bordered' ? '形态学线检测 (有线表)' : '投影聚类 (无线表)'}</span><span>${tr.nRows} 行 × ${tr.nCols} 列 · 点击单元格跳转</span></div><table class="ocr-table">${rowsHtml}</table>`;
                }).join('');
                tableWrap.querySelectorAll<HTMLElement>('[data-cell-idx]').forEach(td => {
                    td.addEventListener('click', () => focusOcrBox(Number(td.dataset.cellIdx)));
                });
            }
        } else {
            tableWrap?.classList.add('hidden');
            out?.classList.remove('hidden');
            if (out) {
                const tables = allOcrTables();
                out.textContent = w.outTab === 'text' ? (w.post?.plainText || '(无文本)')
                    : w.outTab === 'md' ? (w.post?.markdown || '(无内容)')
                    : w.outTab === 'csv' ? (tables.length ? tables.map(t => t.csvText.replace(/^\uFEFF/, '')).join('\n\n') : '(未检测到表格)')
                    : w.outTab === 'redact' ? (w.post?.redactedText || '(无内容)')
                    : (w.post?.jsonText || '{}');
            }
        }
    }
    const detStat = elById('ocrDetStat');
    if (detStat) detStat.textContent = `${w.det.boxes.length} 框 · ${w.det.funnel.cc} 连通域${w.det.tiles > 1 ? ` · ${w.det.tiles} 切片` : ''}`;
    const recStat = elById('ocrRecStat');
    if (recStat) recStat.textContent = `${w.rec.items.filter(i => !i.dropped).length}/${w.rec.items.length}`;
    const postStat = elById('ocrPostStat');
    if (postStat) {
        const base = `${w.post?.paragraphs.length || 0} 段 · ${(w.post?.colDividers.length || 0) + 1} 栏`;
        const cad = w.cad;
        postStat.textContent = cad ? `${base} · CAD ${cad.solidCount}线/${cad.diagCount}斜/${cad.circles.length}圆/${cad.rects.length}框` : base;
    }
    const logBox = elById('ocrLogBox');
    if (logBox) logBox.textContent = w.logs.join('\n');
    showSceneBadge();
}

export function renderOcrWorkbench(): void {
    if (!w.open) return;
    updateModelStatus();
    drawOcrPreview();
    renderOcrInspector();
    renderOcrResults();
    const panels = elById('ocrStagePanels');
    if (panels) panels.classList.toggle('hidden', w.activeStage === null);
    document.querySelectorAll<HTMLElement>('#ocrModal .ocr-stage-tab').forEach(b => b.classList.toggle('active', Number(b.dataset.stage) === w.activeStage));
    document.querySelectorAll<HTMLElement>('#ocrModal .ocr-stage-panel').forEach(p => p.classList.toggle('hidden', Number(p.dataset.stage) !== w.activeStage));
    document.querySelectorAll<HTMLElement>('#ocrModal .ocr-layer-btn').forEach(b => b.classList.toggle('active', b.dataset.layer === w.activeLayer));
    document.querySelectorAll<HTMLElement>('#ocrModal .ocr-out-tab').forEach(b => b.classList.toggle('active', b.dataset.out === w.outTab));
    document.querySelectorAll<HTMLElement>('#ocrModal .ocr-quick-mode[data-mode]').forEach(b => b.classList.toggle('active', b.dataset.mode === w.quickMode));
}

// ---------------------------------------------------------------------------
// 6. 三种画布导入模式与导出
// ---------------------------------------------------------------------------
function sourceMapping(): { imgEl: CanvasElement; natW: number; natH: number; sx: number; sy: number; sw: number; sh: number } | null {
    if (!w.sourceElId) return null;
    const imgEl = state.model.elements.find(e => e.id === w.sourceElId && e.type === 'image');
    const url = imgEl?.image ? (state.assets[imgEl.image.assetId] || state.assets[imgEl.image.originalAssetId]) : null;
    if (!imgEl || !imgEl.image || !url) return null;
    const cached = imgEl.image;
    // 同步读取尺寸需借助已缓存图片；调用处先 loadImage 保证缓存
    const img = loadImageCachedSync(url);
    if (!img) return null;
    const crop = cached.crop;
    return {
        imgEl, natW: img.naturalWidth, natH: img.naturalHeight,
        sx: crop ? crop.x * img.naturalWidth : 0,
        sy: crop ? crop.y * img.naturalHeight : 0,
        sw: crop ? crop.w * img.naturalWidth : img.naturalWidth,
        sh: crop ? crop.h * img.naturalHeight : img.naturalHeight
    };
}

// 轻量缓存，避免 mapping 里重复异步
let lastLoadedUrl = '';
let lastLoadedImg: HTMLImageElement | null = null;
function loadImageCachedSync(url: string): HTMLImageElement | null {
    return url === lastLoadedUrl ? lastLoadedImg : null;
}

/** OCR 图像素 → 画布世界坐标的实际比例（同时考虑 crop 与图片元素显示尺寸 imgEl.w / natW） */
function ocrToCanvasScale(map: NonNullable<ReturnType<typeof sourceMapping>>): { scaleX: number; scaleY: number; scale: number } {
    const srcW = Math.max(1, w.srcCanvas.width), srcH = Math.max(1, w.srcCanvas.height);
    const scaleX = (map.sw / srcW) * (map.imgEl.w / Math.max(1, map.natW));
    const scaleY = (map.sh / srcH) * (map.imgEl.h / Math.max(1, map.natH));
    return { scaleX, scaleY, scale: Math.sqrt(Math.max(1e-6, scaleX * scaleY)) };
}

/** 框坐标（OCR 工作画布）→ 画布世界坐标四点 */
function boxToWorldQuad(quad: readonly Pair[], map: ReturnType<typeof sourceMapping>): Quad | null {
    if (!map) return null;
    const toLocal = (px: number, py: number): Pair => {
        const ox = map.sx + px / w.srcCanvas.width * map.sw;
        const oy = map.sy + py / w.srcCanvas.height * map.sh;
        return [ox / map.natW * map.imgEl.w, oy / map.natH * map.imgEl.h];
    };
    return quad.map(([x, y]) => {
        const [lx, ly] = toLocal(x, y);
        const p = elementLocalToWorld(map.imgEl, lx, ly);
        return [p.x, p.y] as Pair;
    }) as Quad;
}

function createTextEl(quad: Quad, text: string, visual: OcrVisualStyle, zIndex: number): CanvasElement {
    const q0 = quad[0];
    const angle = Math.atan2(quad[1][1] - q0[1], quad[1][0] - q0[0]) * 180 / Math.PI;
    const fontFamily = /[\u4e00-\u9fff]/.test(text) ? '"Noto Sans SC", "Microsoft YaHei", sans-serif' : 'Inter, "Noto Sans", sans-serif';
    const fontSize = visual.fontSize;
    const pad = Math.max(2, fontSize * 0.12);
    // 无旋转/小角度：以 quad[0] 为左上锚点，用相邻边欧氏长度还原真实宽高，避免旋转后 bbox 失真；
    // 大角度（>=45°）兜底回退轴对齐 bbox 且不旋转，保持原有行为
    const rotatable = Math.abs(angle) < 45;
    const edgeW = Math.hypot(quad[1][0] - q0[0], quad[1][1] - q0[1]);
    const edgeH = Math.hypot(quad[3][0] - q0[0], quad[3][1] - q0[1]);
    const bb = rotatable ? null : bboxOfQuad(quad);
    const el = buildElement('text', rotatable ? q0[0] : bb!.x0, rotatable ? q0[1] : bb!.y0);
    el.w = Math.max(20, (rotatable ? edgeW : bb!.w) + pad * 2);
    el.h = Math.max(fontSize * 1.3, (rotatable ? edgeH : bb!.h) + pad * 2);
    el.rotation = rotatable ? angle : 0;
    el.pivotX = 0; el.pivotY = 0;
    el.zIndex = zIndex;
    el.fill = makeFill({ mode: 'solid', color: visual.textColor, enabled: true });
    el.text = {
        runs: [{ text, bold: visual.fontWeight >= 700, italic: false, underline: false, color: visual.textColor }],
        fontSize, fontFamily, fontWeight: visual.fontWeight,
        lineHeight: 1.2, lineSpacing: 0, letterSpacing: 0, paraSpacing: 0, indent: 0,
        align: 'left', sizeMode: 'fixed'
    };
    el.name = `OCR · ${text.slice(0, 18)}`;
    return el;
}

/** 导入方式 1：叠加原生可编辑文本图层（逐行 / 段落合并） */
export function importOcrTextOverlay(): void {
    const keep = w.rec.items.filter(it => !it.dropped && it.text.trim());
    if (!keep.length) { toast('没有可导入的识别内容', 'error'); return; }
    const map = sourceMapping();
    const scale = map ? ocrToCanvasScale(map).scale : 1;
    const baseZ = map ? map.imgEl.zIndex : nextZIndex();
    const created: CanvasElement[] = [];
    if (w.mergeParagraphs && map) {
        for (const para of w.paragraphs) {
            if (!para.text.trim()) continue;
            const q = boxToWorldQuad(para.quad, map);
            if (!q) continue;
            const visual = { ...para.visual, fontSize: Math.max(8, Math.round(para.visual.fontSize * scale)) };
            created.push(createTextEl(q, para.text, visual, baseZ + created.length + 0.001));
        }
    } else {
        for (const it of keep) {
            const q = map ? boxToWorldQuad(it.unclipQuad, map) : it.unclipQuad;
            if (!q) continue;
            const visual: OcrVisualStyle = it.visual || { textColor: '#111827', bgColor: '#ffffff', fontSize: 16, fontWeight: 400, inkDensity: 0.2 };
            created.push(createTextEl(q, toHalfWidth(it.text), { ...visual, fontSize: Math.max(8, Math.round(visual.fontSize * scale)) }, baseZ + created.length + 0.001));
        }
    }
    if (!created.length) { toast('坐标映射失败，请重新从画布图片载入', 'error'); return; }
    created.forEach((e, i) => { e.zIndex = baseZ + (i + 1) * 1e-3; });
    state.model.elements.push(...created);
    sanitizeTextZ(created);
    setSelection(created.map(e => e.id));
    renderAll(); updateUI(); commit();
    toast(`已叠加 ${created.length} 个原生可编辑文本图层，Ctrl+Z 可整体撤销`, 'success');
}

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

/** 兼容旧数据/手写结果：未携带 headerRows 时按首行通栏标题或明显更深的底色推断表头 */
function resolveHeaderRows(tr: OcrTableResult): number {
    if (tr.headerRows !== undefined) return Math.max(0, Math.min(tr.nRows, Math.round(tr.headerRows)));
    if (tr.nRows < 2) return 0;
    const visible0 = (tr.matrix[0] || []).filter(c => !c.hidden);
    if (tr.nCols >= 2 && visible0.length === 1 && (visible0[0].colSpan || 1) >= tr.nCols && visible0[0].text) return 1;
    const lumOf = (c: OcrTableCell): number => {
        const m = c.bgColor ? /^#([0-9a-fA-F]{2})([0-9a-fA-F]{2})([0-9a-fA-F]{2})$/.exec(c.bgColor) : null;
        return m ? 0.299 * parseInt(m[1], 16) + 0.587 * parseInt(m[2], 16) + 0.114 * parseInt(m[3], 16) : 255;
    };
    const rowLum = (ri: number): number => {
        const lums = (tr.matrix[ri] || []).filter(c => !c.hidden).map(lumOf).sort((a, b) => a - b);
        return lums.length ? lums[Math.floor(lums.length / 2)] : 255;
    };
    const rest: number[] = [];
    for (let r = 1; r < tr.nRows; r++) rest.push(rowLum(r));
    rest.sort((a, b) => a - b);
    return rest.length && rest[Math.floor(rest.length / 2)] - rowLum(0) >= 12 ? 1 : 0;
}

/** OCR 表格结构 → 原生可编辑 TableSpec（保留列宽/行高占比、rowSpan/colSpan 合并、底色与表头） */
export function ocrTableToSpec(tr: OcrTableResult, visual: OcrVisualStyle): TableSpec {
    const spec = createTable(tr.nRows, tr.nCols, tr.method === 'bordered' ? 'grid' : 'minimal');
    // createTable 会把行列夹到 MAX_TABLE_ROWS / MAX_TABLE_COLS；按实际规格裁剪，避免越界访问
    const rows = Math.min(tr.nRows, spec.rows), cols = Math.min(tr.nCols, spec.cols);
    const colDelta: number[] = [], rowDelta: number[] = [];
    for (let c = 0; c < cols; c++) colDelta.push(Math.max(1, tr.colXs[c + 1] - tr.colXs[c]));
    for (let r = 0; r < rows; r++) rowDelta.push(Math.max(1, tr.rowYs[r + 1] - tr.rowYs[r]));
    spec.colWidths = normalizeRatios(colDelta, cols);
    spec.rowHeights = normalizeRatios(rowDelta, rows);
    // 表头不再硬编码为 1：仅当首行为通栏标题、底色明显更深或字高显著更大时才设为表头
    spec.headerRows = Math.min(rows, resolveHeaderRows(tr));
    spec.fontSize = Math.max(11, Math.min(36, Math.round(visual.fontSize)));
    spec.cellPadding = Math.max(4, Math.min(12, Math.round(spec.fontSize * 0.4)));
    spec.textColor = visual.textColor || '#1f2937';
    spec.headerBg = tr.method === 'bordered' ? '#f1f5f9' : '#ffffff';
    spec.headerTextColor = '#0f172a';
    spec.borderColor = tr.method === 'bordered' ? '#64748b' : '#cbd5e1';
    spec.borderWidth = 1;
    const allText = tr.matrix.map(r => r.map(c => c.text).join('')).join('');
    spec.fontFamily = /[\u4e00-\u9fff]/.test(allText)
        ? '"Noto Sans SC", "Microsoft YaHei", sans-serif' : 'Inter, "Noto Sans", sans-serif';
    // 先落锚点单元格的 rowSpan/colSpan/底色/文字，并同步标记被覆盖格；再兜底修复旧数据里仅有 hidden 标记的覆盖格
    for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
            const oc = tr.matrix[r]?.[c];
            const cell = spec.cells[r]?.[c];
            if (!oc || !cell || oc.hidden) continue;
            const rowSpan = Math.max(1, Math.min(rows - r, Math.round(oc.rowSpan || 1)));
            const colSpan = Math.max(1, Math.min(cols - c, Math.round(oc.colSpan || 1)));
            cell.rowSpan = rowSpan;
            cell.colSpan = colSpan;
            if (oc.bgColor && HEX_COLOR_RE.test(oc.bgColor)) cell.bgColor = oc.bgColor;
            const text = toHalfWidth(oc.text || '').trim();
            cell.runs = text ? [{ text, bold: false, italic: false, underline: false, color: '' }] : [];
            for (let rr = r; rr < r + rowSpan; rr++) {
                for (let cc = c; cc < c + colSpan; cc++) {
                    if (rr === r && cc === c) continue;
                    const covered = spec.cells[rr]?.[cc];
                    if (!covered) continue;
                    covered.mergedBy = [r, c];
                    covered.rowSpan = 1;
                    covered.colSpan = 1;
                    covered.runs = [];
                }
            }
        }
    }
    // 旧版无线表仅用 hidden 标记覆盖格：按同排左侧 / 同列上方最近的锚点补齐 mergedBy
    for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
            const oc = tr.matrix[r]?.[c];
            const cell = spec.cells[r]?.[c];
            if (!oc || !cell || !oc.hidden || cell.mergedBy) continue;
            let fixed = false;
            for (let cc = c - 1; cc >= 0 && !fixed; cc--) {
                const a = spec.cells[r][cc];
                if (a.mergedBy || (a.colSpan || 1) <= 1) continue;
                if (cc + a.colSpan > c) { cell.mergedBy = [r, cc]; fixed = true; }
            }
            for (let rr = r - 1; rr >= 0 && !fixed; rr--) {
                const a = spec.cells[rr][c];
                if (a.mergedBy || (a.rowSpan || 1) <= 1) continue;
                if (rr + a.rowSpan > r) { cell.mergedBy = [rr, c]; fixed = true; }
            }
            cell.runs = [];
        }
    }
    return spec;
}

function medianOcrVisual(): OcrVisualStyle {
    const items = w.rec.items.filter(it => it.visual && !it.dropped);
    const sizes = items.map(it => it.visual!.fontSize).sort((a, b) => a - b);
    const counts = new Map<string, number>();
    items.forEach(it => {
        const c = it.visual!.textColor;
        if (/^#[0-9a-fA-F]{6}$/.test(c)) counts.set(c, (counts.get(c) || 0) + 1);
    });
    let textColor = '#1f2937', best = 0;
    counts.forEach((n, c) => { if (n > best) { best = n; textColor = c; } });
    return {
        textColor, bgColor: '#ffffff',
        fontSize: sizes.length ? sizes[Math.floor(sizes.length / 2)] : 14,
        fontWeight: 400, inkDensity: 0.2
    };
}

/** 导入方式 4：将 OCR 混合版面整体导入——原生可编辑表格（可多张）+ 表格外全部文字层，Ctrl+Z 整体撤销 */
export function importOcrTableOverlay(): void {
    const tables = allOcrTables();
    if (!tables.length) { toast('当前图片未检测到结构化表格，可点击「表格报表」样本体验', 'error'); return; }
    const map = sourceMapping();
    // 所有表格外框的并集：作为非画布导入的定位基准（单表时即表格外框）
    const ux0 = Math.min(...tables.map(t => t.colXs[0])), uy0 = Math.min(...tables.map(t => t.rowYs[0]));
    const ux1 = Math.max(...tables.map(t => t.colXs[t.nCols])), uy1 = Math.max(...tables.map(t => t.rowYs[t.nRows]));
    const unionW = Math.max(1, ux1 - ux0), unionH = Math.max(1, uy1 - uy0);
    const unionQuad: Quad = [[ux0, uy0], [ux1, uy0], [ux1, uy1], [ux0, uy1]];
    let x = 0, y = 0, width = 0, height = 0, fontScale = 1;
    const mapQuadToWorld = (q: Quad): Quad | null => {
        if (map) return boxToWorldQuad(q, map);
        // 非画布图片：整图与表格共用同一等比缩放，表外文字位置/字号严格跟随表格外框
        return q.map(([px, py]) => [x + (px - ux0) * fontScale, y + (py - uy0) * fontScale] as Pair) as Quad;
    };
    if (map) {
        const quad = boxToWorldQuad(unionQuad, map);
        if (!quad) { toast('坐标映射失败，请重新从画布图片载入', 'error'); return; }
        const xs = quad.map(p => p[0]), ys = quad.map(p => p[1]);
        x = Math.min(...xs); y = Math.min(...ys);
        width = Math.max(40, Math.max(...xs) - x);
        height = Math.max(40, Math.max(...ys) - y);
        fontScale = ocrToCanvasScale(map).scale;
    } else {
        const fitW = Math.min(state.model.canvas.w * 0.82, 960);
        let s = Math.min(fitW / unionW, (state.model.canvas.h * 0.7) / unionH);
        if (unionH * s < 80) s = Math.min(fitW / unionW, 80 / unionH);
        s = Math.max(1e-4, s);
        width = unionW * s;
        height = unionH * s;
        x = (state.model.canvas.w - width) / 2;
        y = (state.model.canvas.h - height) / 2;
        fontScale = s;
    }
    const visual = medianOcrVisual();
    const baseZ = map ? map.imgEl.zIndex : nextZIndex();
    const created: CanvasElement[] = [];
    for (const tr of tables) {
        const tx0 = tr.colXs[0], ty0 = tr.rowYs[0], tx1 = tr.colXs[tr.nCols], ty1 = tr.rowYs[tr.nRows];
        const quad = map
            ? boxToWorldQuad([[tx0, ty0], [tx1, ty0], [tx1, ty1], [tx0, ty1]], map)
            : mapQuadToWorld([[tx0, ty0], [tx1, ty0], [tx1, ty1], [tx0, ty1]]);
        if (!quad) { toast('坐标映射失败，请重新从画布图片载入', 'error'); return; }
        const xs = quad.map(p => p[0]), ys = quad.map(p => p[1]);
        const ex = Math.min(...xs), ey = Math.min(...ys);
        const ew = Math.max(40, Math.max(...xs) - ex), eh = Math.max(40, Math.max(...ys) - ey);
        const spec = ocrTableToSpec(tr, { ...visual, fontSize: Math.round(visual.fontSize * fontScale) });
        const el = buildElement('table', Math.round(ex * 100) / 100, Math.round(ey * 100) / 100);
        el.w = Math.round(ew * 100) / 100;
        el.h = Math.round(eh * 100) / 100;
        el.table = spec;
        el.fill = makeFill({ mode: 'solid', color: '#ffffff', enabled: true });
        el.zIndex = baseZ + 1;
        el.name = `OCR · 表格 ${tr.nRows}×${tr.nCols}`;
        created.push(el);
    }

    // 表格外文字（标题 / 日期 / 备注等）：按独立 OCR 框还原，不按段落合并，
    // 避免不同列的表单标签被拼成一段，也避免旧逻辑 some(...) 误删整段
    const tableItemIdx = new Set<number>();
    for (const tr of tables) tr.matrix.forEach(row => row.forEach(c => { if (c.origIdx >= 0) tableItemIdx.add(c.origIdx); }));
    // postProcessOcr 是纯函数，不会把 rcx/rcy 回写到 w.rec.items；优先从后处理结果按 origIdx 取坐标
    const postByOrigIdx = new Map<number, OcrRecItem>();
    (w.post?.orderedItems || []).forEach(o => { if (o.origIdx !== undefined) postByOrigIdx.set(o.origIdx, o); });
    const outside: { idx: number; it: OcrRecItem; order: number }[] = [];
    for (let idx = 0; idx < w.rec.items.length; idx++) {
        const it = w.rec.items[idx];
        if (it.dropped || !(it.text || '').trim() || tableItemIdx.has(idx)) continue;
        const postIt = postByOrigIdx.get(idx);
        let cx: number, cy: number;
        if (postIt && postIt.rcx !== undefined && postIt.rcy !== undefined) {
            cx = postIt.rcx; cy = postIt.rcy;
        } else {
            const bb = bboxOfQuad(it.unclipQuad);
            cx = (bb.x0 + bb.x1) * 0.5; cy = (bb.y0 + bb.y1) * 0.5;
        }
        // 中心落在任一表格外框内（含残余未入矩阵的项）一律不重复还原为表外文字
        const inTable = tables.some(tr => {
            const tx0 = tr.colXs[0], ty0 = tr.rowYs[0], tx1 = tr.colXs[tr.nCols], ty1 = tr.rowYs[tr.nRows];
            return cx >= tx0 - 4 && cx <= tx1 + 4 && cy >= ty0 - 4 && cy <= ty1 + 4;
        });
        if (inTable) continue;
        outside.push({ idx, it, order: postIt?.order ?? idx });
    }
    outside.sort((a, b) => a.order - b.order || a.idx - b.idx);
    for (const { it } of outside) {
        const q = mapQuadToWorld(it.unclipQuad as Quad);
        if (!q) continue;
        const iv = it.visual || visual;
        const pv: OcrVisualStyle = { ...iv, fontSize: Math.max(8, Math.round(iv.fontSize * fontScale)) };
        created.push(createTextEl(q, toHalfWidth(it.text || ''), pv, baseZ + 1));
    }
    state.model.elements.push(...created);
    sanitizeTextZ(created);
    setSelection(created.map(e => e.id));
    renderAll(); updateUI(); commit();
    const tableDesc = tables.length === 1 ? `${tables[0].nRows} 行 × ${tables[0].nCols} 列` : `${tables.length} 张`;
    toast(`已导入 ${tableDesc}原生可编辑表格及 ${created.length - tables.length} 处表格外文字，Ctrl+Z 可整体撤销`, 'success');
}

function sanitizeTextZ(created: CanvasElement[]): void {
    // 保持与整数字段兼容：仅调整本次新增元素到现有最大层级之上，不改动历史导入元素
    if (!created.length) return;
    const createdSet = new Set(created);
    const max = state.model.elements.reduce((m, e) => (createdSet.has(e) ? m : Math.max(m, e.zIndex)), 0);
    created.forEach(e => { e.zIndex = max + 1; });
}

export interface CadImportOptions {
    /** OCR 工作图像素坐标 → 画布世界坐标 */
    mapPt: (x: number, y: number) => Pair;
    /** 世界单位 / OCR 图像素 */
    scale: number;
    zIndex: number;
    groupId?: string;
    /** 跳过与闭合矩形边重合的重复线段（默认 false 保持兼容，导入画布路径启用） */
    dedupeRectEdges?: boolean;
}

/**
 * CAD 矢量结果 → Canvas Studio 原生可编辑元素：
 * 线段（实线/虚线/斜线）、闭合矩形、圆、OCR 工程标注文字；
 * 全部共享一个 groupId，导入后 Ctrl+Shift+G 一次解组即可逐个编辑形状与文字。
 */
export function buildCadCanvasElements(
    cad: OcrCadResult, ocrItems: readonly OcrRecItem[], opts: CadImportOptions
): CanvasElement[] {
    const gid = opts.groupId || uid('cad');
    const lineW = Math.max(1, Math.min(4, 1.8 * opts.scale));
    const created: CanvasElement[] = [];
    const attach = (el: CanvasElement): void => {
        el.groupId = gid;
        el.zIndex = opts.zIndex;
        created.push(el);
    };

    for (const ln of cad.lines) {
        if (opts.dedupeRectEdges && isRectEdgeLine(ln, cad.rects)) continue;
        const p1 = opts.mapPt(ln.x1, ln.y1), p2 = opts.mapPt(ln.x2, ln.y2);
        const dx = p2[0] - p1[0], dy = p2[1] - p1[1];
        const len = Math.hypot(dx, dy);
        if (len < 1) continue;
        const angle = Math.atan2(dy, dx) * 180 / Math.PI;
        const el = buildElement('line', round2(p1[0]), round2(p1[1] - lineW / 2));
        el.w = round2(len); el.h = round2(lineW);
        el.rotation = angle; el.pivotX = 0; el.pivotY = 0.5;
        el.line = makeLine({
            style: ln.style === 'dashed' ? 'dashed' : 'solid',
            width: lineW, color: ln.style === 'dashed' ? '#d97706' : '#0f172a', wavyAmp: 5
        });
        el.fill = makeFill({ mode: 'solid', color: '#0f172a', enabled: false });
        const dir = ln.kind === 'D' ? `斜线 ${ln.angleDeg}°` : ln.kind === 'H' ? '水平' : '垂直';
        el.name = `CAD · ${dir}${ln.style === 'dashed' ? '虚线' : '实线'}`;
        attach(el);
    }

    for (const r of cad.rects) {
        const a = opts.mapPt(r.x, r.y), b = opts.mapPt(r.x + r.w, r.y + r.h);
        const x = Math.min(a[0], b[0]), y = Math.min(a[1], b[1]);
        const w = Math.abs(b[0] - a[0]), h = Math.abs(b[1] - a[1]);
        if (w < 2 || h < 2) continue;
        const el = buildElement('rect', round2(x), round2(y));
        el.w = round2(w); el.h = round2(h);
        el.fill = makeFill({ mode: 'solid', color: '#ffffff', enabled: false });
        el.stroke = makeStroke({ color: '#059669', width: lineW, style: 'solid', align: 'center' });
        el.name = 'CAD · 闭合矩形';
        attach(el);
    }

    for (const cir of cad.circles) {
        const c = opts.mapPt(cir.cx, cir.cy);
        const r = Math.max(1, cir.r * opts.scale);
        const el = buildElement('circle', round2(c[0] - r), round2(c[1] - r));
        el.w = round2(r * 2); el.h = round2(r * 2);
        el.fill = makeFill({ mode: 'solid', color: '#ffffff', enabled: false });
        el.stroke = makeStroke({ color: '#e11d48', width: lineW, style: 'solid', align: 'center' });
        el.name = 'CAD · 圆孔';
        attach(el);
    }

    for (const it of ocrItems) {
        if (it.dropped) continue;
        const text = toHalfWidth(it.normText || it.text || '').trim();
        if (!text) continue;
        const quad = it.unclipQuad.map(([x, y]) => opts.mapPt(x, y)) as Quad;
        const visual: OcrVisualStyle = it.visual || {
            textColor: cad.isDarkBg ? '#f8fafc' : '#1e293b',
            bgColor: '#ffffff', fontSize: Math.max(10, (it.h || 14) * 0.85),
            fontWeight: 400, inkDensity: 0.2
        };
        const fontSize = Math.max(8, Math.round(visual.fontSize * opts.scale));
        const el = createTextEl(quad, text, { ...visual, fontSize }, opts.zIndex);
        el.name = `CAD · ${text.slice(0, 18)}`;
        attach(el);
    }
    return created;
}

/** 导入方式 5：将 CAD 识别结果完整导入为原生可编辑矢量元素（Ctrl+Shift+G 解组编辑） */
export function importOcrCadToCanvas(): void {
    ensureCadComputed();
    const cad = w.cad;
    if (!cad) { toast('当前图片未提取到 CAD 矢量图元', 'error'); return; }
    const map = sourceMapping();
    const srcW = Math.max(1, w.srcCanvas.width), srcH = Math.max(1, w.srcCanvas.height);
    let mapPt: (x: number, y: number) => Pair;
    let scale: number;
    let baseZ: number;
    if (map) {
        scale = ocrToCanvasScale(map).scale;
        mapPt = (x, y) => {
            const ox = map.sx + x / srcW * map.sw;
            const oy = map.sy + y / srcH * map.sh;
            const p = elementLocalToWorld(map.imgEl, ox / map.natW * map.imgEl.w, oy / map.natH * map.imgEl.h);
            return [p.x, p.y];
        };
        baseZ = map.imgEl.zIndex;
    } else {
        const fit = Math.min(state.model.canvas.w * 0.9 / srcW, state.model.canvas.h * 0.9 / srcH, 1.5);
        scale = fit;
        const ox = (state.model.canvas.w - srcW * fit) / 2;
        const oy = (state.model.canvas.h - srcH * fit) / 2;
        mapPt = (x, y) => [ox + x * fit, oy + y * fit];
        baseZ = nextZIndex() - 1;
    }
    const created = buildCadCanvasElements(cad, cadTextItems(), { mapPt, scale, zIndex: baseZ + 1, dedupeRectEdges: true });
    if (!created.length) { toast('没有可导入的 CAD 图元', 'error'); return; }
    state.model.elements.push(...created);
    setSelection(created.map(e => e.id));
    renderAll(); updateUI(); commit();
    toast(`已导入 ${created.length} 个原生可编辑 CAD 元素（${cad.diagCount} 斜线 · ${cad.rects.length} 矩形 · ${cad.circles.length} 圆 · ${cad.annotations.length} 标注），Ctrl+Shift+G 解组后可逐个编辑文字与形状`, 'success');
}

/** 导入方式 2：原图擦字并原位替换文本（仅画布选中的 image 元素） */
export async function importOcrEraseAndReplace(): Promise<void> {
    const keep = w.rec.items.filter(it => !it.dropped && it.text.trim());
    if (!w.sourceElId || !keep.length) { toast('请先从画布选中一张图片并完成识别', 'error'); return; }
    if (!lastLoadedImg || !lastLoadedUrl) { toast('原图资源未就绪，请重新载入', 'error'); return; }
    const map = sourceMapping();
    if (!map) { toast('未找到原图元素', 'error'); return; }
    const img = lastLoadedImg;
    const c = document.createElement('canvas');
    c.width = img.naturalWidth; c.height = img.naturalHeight;
    c.getContext('2d')!.drawImage(img, 0, 0);
    const sx = map.sx, sy = map.sy, sScaleX = map.sw / w.srcCanvas.width, sScaleY = map.sh / w.srcCanvas.height;
    const quads = keep.map(it => it.unclipQuad.map(([x, y]) => [
        sx + x * sScaleX, sy + y * sScaleY
    ] as Pair) as Quad);
    const ctx = c.getContext('2d', { willReadFrequently: true })!;
    const erased = eraseTextRegions(ctx.getImageData(0, 0, c.width, c.height).data, c.width, c.height, quads);
    const outImg = ctx.createImageData(c.width, c.height);
    outImg.data.set(erased);
    ctx.putImageData(outImg, 0, 0);
    const newAssetId = `ocr_erased_${Date.now().toString(36)}`;
    const ok = await putAsset(newAssetId, c.toDataURL('image/png'));
    if (!ok) toast('擦字底图已写入内存，IndexedDB 持久化可能受限', 'info');
    const el = map.imgEl;
    el.image = {
        ...el.image!, assetId: newAssetId,
        originalAssetId: el.image!.originalAssetId || el.image!.assetId
    };
    // 在原图上方生成原生文本图层（字号按 crop 与元素显示尺寸统一缩放）
    const created: CanvasElement[] = [];
    const textScale = ocrToCanvasScale(map).scale;
    for (const it of keep) {
        const q = boxToWorldQuad(it.unclipQuad, map);
        if (!q) continue;
        const visual: OcrVisualStyle = it.visual || { textColor: '#111827', bgColor: '#ffffff', fontSize: 16, fontWeight: 400, inkDensity: 0.2 };
        const scaledVisual = { ...visual, fontSize: Math.max(8, Math.round(visual.fontSize * textScale)) };
        const te = createTextEl(q, toHalfWidth(it.text), scaledVisual, el.zIndex + created.length + 1);
        created.push(te);
    }
    created.forEach(te => { te.zIndex = el.zIndex + 1; });
    state.model.elements.push(...created);
    setSelection([el.id, ...created.map(e => e.id)]);
    renderAll(); updateUI(); commit();
    toast(`已擦除原图文字并替换 ${created.length} 个原生文本层，Ctrl+Z 一键还原`, 'success');
}

export function ocrOutputText(tab: OcrWorkState['outTab']): string {
    if (!w.post) return '';
    const tables = allOcrTables();
    return tab === 'cad' ? w.post.plainText
        : tab === 'text' ? w.post.plainText
        : tab === 'md' ? w.post.markdown
        : tab === 'csv' ? tables.map(t => t.csvText.replace(/^\uFEFF/, '')).join('\n\n')
        : tab === 'table' ? tables.map(t => t.csvText).join('\n\n')
        : tab === 'redact' ? w.post.redactedText : w.post.jsonText;
}

export async function copyOcrText(tab: OcrWorkState['outTab'] = w.outTab): Promise<void> {
    const text = ocrOutputText(tab);
    if (!text) { toast('暂无可复制文本', 'error'); return; }
    try { await navigator.clipboard.writeText(text); }
    catch {
        const ta = document.createElement('textarea');
        ta.value = text; document.body.appendChild(ta); ta.select();
        document.execCommand('copy'); ta.remove();
    }
    toast('已复制识别文本', 'success');
}

export function downloadOcrText(tab: OcrWorkState['outTab'] = w.outTab): void {
    const text = ocrOutputText(tab);
    if (!text) { toast('暂无可导出文本', 'error'); return; }
    const ext = tab === 'json' ? 'json' : tab === 'md' ? 'md'
        : tab === 'csv' || tab === 'table' ? 'csv' : 'txt';
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = `ocr_${w.sampleId || 'image'}_${tab}.${ext}`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast(`已导出 .${ext} 文件`, 'success');
}

/** 将画布 DOM 子节点（canvas / img / svg / 背景图 / 文本层）按选区裁剪绘制到目标画布 */
async function drawCanvasNodeInto(
    octx: CanvasRenderingContext2D, node: HTMLElement, nr: DOMRect,
    sx: number, sy: number, sw: number, sh: number, destX: number, destY: number
): Promise<void> {
    if (nr.width <= 0 || nr.height <= 0) return;
    const baseX = destX - sx, baseY = destY - sy;
    octx.save();
    octx.beginPath();
    octx.rect(destX, destY, sw, sh);
    octx.clip();
    // 1) <canvas> 子节点（如文本描边画布、曲线画布等）
    const canvases: HTMLCanvasElement[] = [];
    if (node.tagName === 'CANVAS') canvases.push(node as unknown as HTMLCanvasElement);
    node.querySelectorAll<HTMLCanvasElement>('canvas').forEach(c => canvases.push(c));
    for (const cv of canvases) {
        if (!cv.width || !cv.height) continue;
        octx.drawImage(cv, sx / nr.width * cv.width, sy / nr.height * cv.height,
            sw / nr.width * cv.width, sh / nr.height * cv.height, destX, destY, sw, sh);
    }
    // 2) <img> 子节点
    const imgs: HTMLImageElement[] = [];
    if (node.tagName === 'IMG') imgs.push(node as unknown as HTMLImageElement);
    node.querySelectorAll<HTMLImageElement>('img').forEach(im => imgs.push(im));
    for (const im of imgs) {
        if (!im.complete || !im.naturalWidth || !im.naturalHeight) continue;
        octx.drawImage(im, sx / nr.width * im.naturalWidth, sy / nr.height * im.naturalHeight,
            sw / nr.width * im.naturalWidth, sh / nr.height * im.naturalHeight, destX, destY, sw, sh);
    }
    // 3) SVG 子节点：序列化为 data URL 后经 Image 绘制
    if (typeof XMLSerializer !== 'undefined') {
        const svgs: SVGSVGElement[] = [];
        if (node.tagName === 'SVG') svgs.push(node as unknown as SVGSVGElement);
        node.querySelectorAll<SVGSVGElement>('svg').forEach(s => svgs.push(s));
        for (const svg of svgs) {
            try {
                const xml = new XMLSerializer().serializeToString(svg);
                if (!xml) continue;
                const blob = new Blob([xml], { type: 'image/svg+xml;charset=utf-8' });
                const url = URL.createObjectURL(blob);
                try {
                    const img = await loadImage(url);
                    if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                        octx.drawImage(img, sx / nr.width * img.naturalWidth, sy / nr.height * img.naturalHeight,
                            sw / nr.width * img.naturalWidth, sh / nr.height * img.naturalHeight, destX, destY, sw, sh);
                    }
                } finally { URL.revokeObjectURL(url); }
            } catch { /* 单个 SVG 失败不影响其他节点 */ }
        }
    }
    // 4) CSS background-image（render.ts 中图片元素通过 .shape-layer 背景图渲染）
    const bgTargets: HTMLElement[] = [node];
    node.querySelectorAll<HTMLElement>('.shape-layer, .clip-inner').forEach(t => bgTargets.push(t));
    for (const t of bgTargets) {
        const bg = t.style?.backgroundImage || '';
        if (!bg || bg === 'none') continue;
        const m = /url\(["']?(.*?)["']?\)/.exec(bg);
        if (!m || !m[1]) continue;
        try {
            const img = await loadImage(m[1]);
            if (!img.naturalWidth || !img.naturalHeight) continue;
            octx.drawImage(img, sx / nr.width * img.naturalWidth, sy / nr.height * img.naturalHeight,
                sw / nr.width * img.naturalWidth, sh / nr.height * img.naturalHeight, destX, destY, sw, sh);
        } catch { /* ignore */ }
    }
    // 5) 文本层近似绘制（DOM 文本无法直接栅格化，按计算样式逐段 fillText 还原）
    const textLayers: HTMLElement[] = [];
    node.querySelectorAll<HTMLElement>('.text-content').forEach(t => textLayers.push(t));
    for (const tc of textLayers) {
        const cs = typeof getComputedStyle === 'function' ? getComputedStyle(tc) : null;
        if (!cs) continue;
        const fontSize = parseFloat(cs.fontSize || '') || 16;
        const lh = parseFloat(cs.lineHeight || '') || fontSize * 1.2;
        octx.font = `${cs.fontWeight || '400'} ${fontSize}px ${cs.fontFamily || 'sans-serif'}`;
        octx.fillStyle = cs.color && cs.color !== 'transparent' ? cs.color : '#111827';
        octx.textBaseline = 'top';
        const paras = Array.from(tc.children).filter(n => /^(DIV|P|LI|H[1-6])$/.test(n.tagName)) as HTMLElement[];
        const units = paras.length ? paras : [tc];
        let yy = baseY;
        for (const p of units) {
            const txt = (p.textContent || '').replace(/\u200B/g, '');
            if (txt.trim()) octx.fillText(txt, baseX, yy);
            yy += lh;
        }
    }
    octx.restore();
}

/** 画布拖框局部区域截图识别 */
export function startOcrRegionCapture(): void {
    closeOcrModal();
    if (regionCleanup) { regionCleanup(); regionCleanup = null; }
    const stage = elById('stage');
    const canvas = elById('canvas');
    if (!stage || !canvas) return;
    const box = document.createElement('div');
    box.className = 'ocr-region-marquee';
    stage.appendChild(box);
    let x0 = 0, y0 = 0, active = false;
    const onDown = (e: PointerEvent) => {
        if (e.button !== 0) return;
        e.preventDefault(); e.stopPropagation();
        const r = stage.getBoundingClientRect();
        x0 = e.clientX - r.left; y0 = e.clientY - r.top;
        active = true;
        box.style.display = 'block';
        box.style.left = `${x0}px`; box.style.top = `${y0}px`; box.style.width = '0px'; box.style.height = '0px';
    };
    const onMove = (e: PointerEvent) => {
        if (!active) return;
        e.preventDefault(); e.stopPropagation();
        const r = stage.getBoundingClientRect();
        const x1 = e.clientX - r.left, y1 = e.clientY - r.top;
        box.style.left = `${Math.min(x0, x1)}px`; box.style.top = `${Math.min(y0, y1)}px`;
        box.style.width = `${Math.abs(x1 - x0)}px`; box.style.height = `${Math.abs(y1 - y0)}px`;
    };
    const onUp = (e: PointerEvent) => {
        if (!active) return;
        active = false;
        const r = stage.getBoundingClientRect();
        const x1 = e.clientX - r.left, y1 = e.clientY - r.top;
        const l = Math.min(x0, x1), t = Math.min(y0, y1), bw = Math.abs(x1 - x0), bh = Math.abs(y1 - y0);
        cleanup();
        if (bw < 20 || bh < 20) return;
        // 从渲染后的画布节点抓取选区（保持滚动与缩放后的真实像素）
        void (async () => {
            const srcNodes = Array.from(canvas.children) as HTMLElement[];
            const out = document.createElement('canvas');
            out.width = Math.round(bw); out.height = Math.round(bh);
            const octx = out.getContext('2d')!;
            octx.fillStyle = '#ffffff'; octx.fillRect(0, 0, out.width, out.height);
            const tasks: Promise<void>[] = [];
            for (const node of srcNodes) {
                const nr = node.getBoundingClientRect();
                if (nr.width <= 0 || nr.height <= 0) continue;
                const dx = nr.left - r.left, dy = nr.top - r.top;
                // 节点内源偏移（选区左/上边界超出节点时截断）
                const sx = Math.max(0, l - dx), sy = Math.max(0, t - dy);
                // 源宽高同时受节点右下边界与选区右下边界截断
                const sw = Math.min(nr.width - sx, (l + bw) - (dx + sx));
                const sh = Math.min(nr.height - sy, (t + bh) - (dy + sy));
                if (sw <= 0 || sh <= 0) continue;
                // 目标位置：节点左上角相对选区左上角的偏移（向左/上越界时贴齐 0）
                const destX = Math.max(0, dx - l), destY = Math.max(0, dy - t);
                tasks.push(drawCanvasNodeInto(octx, node, nr, sx, sy, sw, sh, destX, destY));
            }
            await Promise.all(tasks);
            if (!w.open) showOcrModal();
            setSourceCanvas(out);
            drawOcrPreview();
            void runOcrPipeline();
            toast('已截取选区并载入 OCR 工作台', 'success');
        })();
    };
    const onKey = (ev: KeyboardEvent) => { if (ev.key === 'Escape') cleanup(); };
    function cleanup(): void {
        stage!.removeEventListener('pointerdown', onDown, true);
        window.removeEventListener('pointermove', onMove, true);
        window.removeEventListener('pointerup', onUp, true);
        window.removeEventListener('keydown', onKey, true);
        box.remove();
        regionCleanup = null;
    }
    stage.addEventListener('pointerdown', onDown, true);
    window.addEventListener('pointermove', onMove, true);
    window.addEventListener('pointerup', onUp, true);
    window.addEventListener('keydown', onKey, true);
    regionCleanup = cleanup;
    toast('在画布上拖拽框选要识别的局部区域（Esc 取消）', 'info');
}

// ---------------------------------------------------------------------------
// 7. 事件绑定与本地模型挂载
// ---------------------------------------------------------------------------
let eventsBound = false;

function bindOcrEventsOnce(): void {
    if (eventsBound) return;
    eventsBound = true;
    const modal = elById('ocrModal');
    if (!modal) return;
    // 使用 window.resize 而非 ResizeObserver：避免画布尺寸变化引发观察器回调循环告警
    let resizeTimer = 0;
    window.addEventListener('resize', () => {
        if (!w.open) return;
        clearTimeout(resizeTimer);
        resizeTimer = window.setTimeout(() => drawOcrPreview(), 120);
    });
    modal.addEventListener('click', e => {
        if (e.target === modal) closeOcrModal();
    });

    // 推理后端切换（强制 WASM / WebGPU 优先）
    updateBackendDisplay();
    elById('ocrForceWasmBtn')?.addEventListener('click', () => void toggleForceWasm());

    // 档位切换
    modal.querySelectorAll<HTMLElement>('.ocr-tier-btn').forEach(btn => {
        btn.addEventListener('click', async () => {
            const t = btn.dataset.tier!;
            if (t === 'auto') { w.tierMode = 'auto'; await pickTierForImage(); }
            else { w.tierMode = 'manual'; w.tier = t as OcrTier; }
            log(`[档位] ${w.tierMode === 'auto' ? '智能' : '手动'} → ${TIER_INFO[w.tier].label}`);
            updateModelStatus();
            await runOcrPipeline();
        });
    });
    modal.querySelectorAll<HTMLElement>('.ocr-sample-btn').forEach(btn => {
        btn.addEventListener('click', () => loadOcrSample(btn.dataset.sample!));
    });
    elById('ocrRunBtn')?.addEventListener('click', () => void runOcrPipeline());
    elById('ocrUploadBtn')?.addEventListener('click', () => elById<HTMLInputElement>('ocrFileInput')?.click());
    elById<HTMLInputElement>('ocrFileInput')?.addEventListener('change', e => {
        const f = (e.target as HTMLInputElement).files?.[0];
        if (f) void loadOcrImage(f);
        (e.target as HTMLInputElement).value = '';
    });
    elById('ocrFromCanvasBtn')?.addEventListener('click', () => void loadOcrFromSelectedImage());
    elById('ocrRegionBtn')?.addEventListener('click', () => startOcrRegionCapture());
    elById('ocrOverlayImportBtn')?.addEventListener('click', () => importOcrTextOverlay());
    elById('ocrTableImportBtn')?.addEventListener('click', () => importOcrTableOverlay());
    elById('ocrEraseImportBtn')?.addEventListener('click', () => void importOcrEraseAndReplace());
    elById('ocrCadImportBtn')?.addEventListener('click', () => importOcrCadToCanvas());
    elById('ocrFlipBoxBtn')?.addEventListener('click', async () => {
        const it = w.rec.items[w.selectedIdx];
        const box = w.det.boxes.find(b => b.id === it?.id);
        if (!it || !box) return;
        box.forcedDir = it.rotated
            ? (it.orientLabel === 'cw' ? 'ccw' : 'cw')
            : (it.orientLabel === 'flip180' ? 'none' : 'flip180');
        await rerunSingleOcrBox(box.id);
        runStage3();
        toast(`已翻转框 #${box.id} 方向并重新识别`, 'success');
    });
    elById('ocrCopyBtn')?.addEventListener('click', () => void copyOcrText());
    elById('ocrDownloadBtn')?.addEventListener('click', () => downloadOcrText());
    elById('ocrMergeParas')?.addEventListener('change', e => { w.mergeParagraphs = (e.target as HTMLInputElement).checked; });
    elById('ocrRecursive')?.addEventListener('change', e => { w.recursiveEnabled = (e.target as HTMLInputElement).checked; });

    // 风琴折叠：默认全部收起，点击展开对应阶段，再次点击收起，把空间让给识别结果
    modal.querySelectorAll<HTMLElement>('.ocr-stage-tab').forEach(btn => {
        btn.addEventListener('click', () => {
            const stage = Number(btn.dataset.stage) as 1 | 2 | 3;
            w.activeStage = w.activeStage === stage ? null : stage;
            renderOcrWorkbench();
        });
    });
    modal.querySelectorAll<HTMLElement>('.ocr-layer-btn').forEach(btn => {
        btn.addEventListener('click', () => { w.activeLayer = btn.dataset.layer as typeof w.activeLayer; renderOcrWorkbench(); });
    });
    modal.querySelectorAll<HTMLElement>('.ocr-out-tab').forEach(btn => {
        btn.addEventListener('click', () => {
            w.outTab = btn.dataset.out as typeof w.outTab;
            if (w.outTab === 'cad') ensureCadComputed();
            renderOcrWorkbench();
        });
    });
    modal.querySelectorAll<HTMLElement>('.ocr-quick-mode[data-mode]').forEach(btn => {
        btn.addEventListener('click', () => { w.quickMode = btn.dataset.mode as typeof w.quickMode; renderOcrWorkbench(); });
    });
    ['chkOcrPoly', 'chkOcrUnclip', 'chkOcrOrder', 'chkOcrCols', 'chkOcrTable', 'chkOcrCad'].forEach(id => {
        elById<HTMLInputElement>(id)?.addEventListener('change', () => {
            w.showPoly = !!elById<HTMLInputElement>('chkOcrPoly')?.checked;
            w.showUnclip = !!elById<HTMLInputElement>('chkOcrUnclip')?.checked;
            w.showOrder = !!elById<HTMLInputElement>('chkOcrOrder')?.checked;
            w.showCols = !!elById<HTMLInputElement>('chkOcrCols')?.checked;
            w.showTable = !!elById<HTMLInputElement>('chkOcrTable')?.checked;
            w.showCad = !!elById<HTMLInputElement>('chkOcrCad')?.checked;
            if (w.showCad) {
                w.cadLayerRequested = true;
                if (w.post) ensureCadComputed();
            }
            drawOcrPreview();
        });
    });
    // 场景手动切换胶囊：仅重排 Stage3 并更新预览，不重跑 ONNX 检测与识别
    modal.querySelectorAll<HTMLElement>('#ocrSceneSwitch .ocr-scene-chip').forEach(btn => {
        btn.addEventListener('click', () => {
            const target = btn.dataset.scene;
            if (!target || !w.post) return;
            w.manualScene = target === 'auto' ? null : target as OcrSceneId;
            if (w.manualScene === 'cad') w.cadLayerRequested = true;
            if (w.autoScene) applySceneRecommendation(w.autoScene);
            runStage3();
        });
    });
    elById('ocrZoomIn')?.addEventListener('click', () => { w.zoom = Math.min(2.5, w.zoom + 0.2); drawOcrPreview(); });
    elById('ocrZoomOut')?.addEventListener('click', () => { w.zoom = Math.max(0.4, w.zoom - 0.2); drawOcrPreview(); });
    elById<HTMLInputElement>('ocrSearch')?.addEventListener('input', e => { w.quickSearch = (e.target as HTMLInputElement).value; renderOcrResults(); });

    // 检测结果点击选择 / 快速列表双向定位
    elById('ocrMainCanvas')?.addEventListener('click', e => {
        const cv = e.currentTarget as HTMLCanvasElement;
        const r = cv.getBoundingClientRect();
        const x = (e.clientX - r.left) / r.width * cv.width;
        const y = (e.clientY - r.top) / r.height * cv.height;
        const hit = w.rec.items.findIndex(it => pointInQuadSimple(x, y, it.unclipQuad));
        if (hit >= 0) focusOcrBox(hit, false);
    });
    elById('ocrQuickList')?.addEventListener('click', e => {
        const row = (e.target as Element).closest<HTMLElement>('[data-idx]');
        if (row) focusOcrBox(Number(row.dataset.idx));
    });
    elById('ocrQuickFull')?.addEventListener('click', e => {
        const row = (e.target as Element).closest<HTMLElement>('[data-idx]');
        if (row) focusOcrBox(Number(row.dataset.idx));
    });
    elById('ocrEntityChips')?.addEventListener('click', e => {
        const chip = (e.target as Element).closest<HTMLElement>('[data-val]');
        if (!chip) return;
        const val = chip.dataset.val || '';
        const hit = w.rec.items.findIndex(it => (it.text || '').includes(val) || toHalfWidth(it.text || '').includes(val));
        if (hit >= 0) focusOcrBox(hit);
    });

    // 三阶段参数滑块
    const bindRange = (id: string, valId: string, apply: (v: number) => void, rerunDet = false, onChange?: () => void) => {
        const input = elById<HTMLInputElement>(id);
        if (!input) return;
        input.addEventListener('input', () => {
            const v = Number(input.value);
            const lbl = elById(valId);
            if (lbl) lbl.textContent = v.toFixed(id === 'ocrParamLimit' || id.includes('Side') || id.includes('Size') ? 0 : 2);
            apply(v);
        });
        input.addEventListener('change', () => {
            if (onChange) onChange();
            else if (rerunDet) void runOcrPipeline();
            else runStage3();
        });
    };
    bindRange('ocrParamLimit', 'ocrValLimit', v => { w.detParams.limit_side_len = v; }, true);
    bindRange('ocrParamThresh', 'ocrValThresh', v => { w.detParams.thresh = v; }, false, () => void rerunDetParams());
    bindRange('ocrParamBoxThresh', 'ocrValBoxThresh', v => { w.detParams.box_thresh = v; }, false, () => void rerunDetParams());
    bindRange('ocrParamUnclip', 'ocrValUnclip', v => { w.detParams.unclip_ratio = v; }, false, () => void rerunDetParams());
    bindRange('ocrParamNms', 'ocrValNms', v => { w.detParams.nms_iou = v; }, false, () => void rerunDetParams());
    elById<HTMLInputElement>('ocrParamDilation')?.addEventListener('change', e => {
        w.detParams.use_dilation = (e.target as HTMLInputElement).checked; void rerunDetParams();
    });
    elById<HTMLInputElement>('ocrParamTinyBoost')?.addEventListener('change', e => {
        w.detParams.tiny_boost = (e.target as HTMLInputElement).checked; void runOcrPipeline();
    });
    bindRange('ocrParamDrop', 'ocrValDrop', v => { w.recParams.drop_score = v; });
    // 竖排比例变化影响透视矫正方向判定，需重跑 Stage 2 识别再进入 Stage 3
    bindRange('ocrParamVert', 'ocrValVert', v => { w.recParams.vert_ratio = v; }, false, () => {
        void (async () => {
            if (w.det.boxes.length) await runStage2Recognition(w.det.boxes);
            runStage3();
        })();
    });
    elById<HTMLSelectElement>('ocrParamDecoder')?.addEventListener('change', e => {
        w.recParams.decoder = (e.target as HTMLSelectElement).value as typeof w.recParams.decoder;
        void runOcrPipeline();
    });
    elById<HTMLInputElement>('ocrOptDeskew')?.addEventListener('change', e => { w.postParams.deskew = (e.target as HTMLInputElement).checked; runStage3(); });
    elById<HTMLInputElement>('ocrOptXycut')?.addEventListener('change', e => { w.postParams.xycut = (e.target as HTMLInputElement).checked; runStage3(); });
    elById<HTMLInputElement>('ocrOptHyphen')?.addEventListener('change', e => { w.postParams.merge_hyphen = (e.target as HTMLInputElement).checked; runStage3(); });
    elById<HTMLInputElement>('ocrOptHalfwidth')?.addEventListener('change', e => { w.postParams.norm_fullwidth = (e.target as HTMLInputElement).checked; runStage3(); });

    // 本地模型挂载（永久保存到 IndexedDB/OPFS）
    elById('ocrMountBtn')?.addEventListener('click', () => {
        const picker = elById<HTMLInputElement>('ocrMountInput');
        if (picker) picker.multiple = true, picker.click();
    });
    elById<HTMLInputElement>('ocrMountInput')?.addEventListener('change', async e => {
        const files = Array.from((e.target as HTMLInputElement).files || []);
        (e.target as HTMLInputElement).value = '';
        if (!files.length) return;
        const tier = w.tier;
        let saved = 0;
        for (const f of files) {
            if (f.name.toLowerCase().endsWith('.onnx')) {
                const isDet = /det/i.test(f.name);
                await saveOcrModel(tier, isDet ? 'det' : 'rec', await f.arrayBuffer(), true);
                saved++;
            } else if (f.name.toLowerCase().includes('dict') || f.name.toLowerCase().endsWith('.txt')) {
                const text = await f.text();
                // 仅保存到当前档位（Small/Medium 共享 ppocrv6_dict.txt 缓存键）；
                // 不再无条件覆盖 tiny:dict（Tiny 为 49 语言且字典不同，覆盖会导致 Tiny 异常）
                await saveOcrModel(tier, 'dict', text);
                saved++;
            }
        }
        if (saved) {
            toast(`已将 ${saved} 个文件持久化保存到本地缓存，永久离线可用`, 'success');
            await runOcrPipeline();
        } else toast('未识别到 .onnx 或字典文件', 'error');
    });
    elById('ocrReleaseBtn')?.addEventListener('click', async () => {
        if (workerReady) await sendWorker({ type: 'release' });
        activeTier = null; activeDict = [];
        warmPromise = null;
        setStatus('已释放推理会话内存（WebGPU / WASM）');
        toast('已释放 OCR 模型会话', 'info');
    });

    // 拖拽 / Ctrl+V 粘贴截图
    const vp = elById('ocrViewport');
    if (vp) {
        vp.addEventListener('dragover', ev => { ev.preventDefault(); });
        vp.addEventListener('drop', ev => {
            ev.preventDefault();
            const f = ev.dataTransfer?.files?.[0];
            if (f) void loadOcrImage(f);
        });
    }
    document.addEventListener('paste', ev => {
        if (!w.open) return;
        const items = ev.clipboardData?.items;
        if (!items) return;
        for (const it of Array.from(items)) {
            if (it.type.startsWith('image/')) {
                const f = it.getAsFile();
                if (f) { ev.preventDefault(); void loadOcrImage(f); }
                break;
            }
        }
    });
}

function pointInQuadSimple(px: number, py: number, q: readonly Pair[]): boolean {
    let inside = false;
    for (let i = 0, j = q.length - 1; i < q.length; j = i++) {
        const [xi, yi] = q[i], [xj, yj] = q[j];
        if (((yi > py) !== (yj > py)) && (px < (xj - xi) * (py - yi) / ((yj - yi) || 1e-9) + xi)) inside = !inside;
    }
    return inside;
}

function scrollQuickTo(idx: number): void {
    const row = elById<HTMLElement>('ocrQuickList')?.querySelector<HTMLElement>(`[data-idx="${idx}"]`);
    if (row) row.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

/** 点击右侧结果时：若对应文本框不在左侧可视范围，自动平滑滚动到该框居中 */
function scrollOcrCanvasToBox(idx: number): void {
    const vp = elById<HTMLDivElement>('ocrViewport');
    const cv = elById<HTMLCanvasElement>('ocrMainCanvas');
    const it = w.rec.items[idx];
    if (!vp || !cv || !it || !w.srcCanvas.width || !w.srcCanvas.height) return;
    const sx = cv.clientWidth / w.srcCanvas.width;
    const sy = cv.clientHeight / w.srcCanvas.height;
    const bb = bboxOfQuad(it.unclipQuad);
    const cx = (bb.x0 + bb.x1) / 2 * sx;
    const cy = (bb.y0 + bb.y1) / 2 * sy;
    const bw = Math.max(24, bb.w * sx), bh = Math.max(24, bb.h * sy);
    const pad = 12; // 与 .ocr-viewport padding 保持一致
    const canvasLeft = Math.max(pad, (vp.clientWidth - cv.clientWidth) / 2);
    const boxL = canvasLeft + cx - bw / 2, boxR = canvasLeft + cx + bw / 2;
    const boxT = pad + cy - bh / 2, boxB = pad + cy + bh / 2;
    const margin = Math.min(60, vp.clientHeight * 0.1);
    const inView = boxL >= vp.scrollLeft + margin && boxR <= vp.scrollLeft + vp.clientWidth - margin
        && boxT >= vp.scrollTop + margin && boxB <= vp.scrollTop + vp.clientHeight - margin;
    if (inView) return;
    const left = Math.max(0, canvasLeft + cx - vp.clientWidth / 2);
    const top = Math.max(0, pad + cy - vp.clientHeight / 2);
    vp.scrollTo({ left, top, behavior: 'smooth' });
}

/** 统一聚焦某个识别框：选中高亮 + 右侧列表定位 + 左侧画布按需自动滚动 */
function focusOcrBox(idx: number, scrollCanvas = true): void {
    if (idx < 0 || idx >= w.rec.items.length) return;
    const prev = w.selectedIdx;
    w.selectedIdx = idx;
    // 增量切换选中态，不重建整棵列表与表格 DOM
    if (prev !== idx) {
        elById('ocrQuickList')?.querySelectorAll<HTMLElement>('.ocr-quick-row').forEach(el => {
            el.classList.toggle('active', Number(el.dataset.idx) === idx);
        });
        const quickFull = elById('ocrQuickFull');
        quickFull?.querySelectorAll<HTMLElement>('.ocr-full-span').forEach(el => {
            el.classList.toggle('active', Number(el.dataset.idx) === idx);
        });
        quickFull?.querySelectorAll<HTMLElement>('.ocr-full-cell').forEach(el => {
            el.classList.toggle('active', Number(el.dataset.idx) === idx);
        });
    }
    drawOcrPreview();
    renderOcrInspector();
    scrollQuickTo(idx);
    if (scrollCanvas) scrollOcrCanvasToBox(idx);
}

/** 暴露给入口/动作层使用的缓存引用设置 */
export function primeOcrImageCache(url: string, img: HTMLImageElement): void {
    lastLoadedUrl = url; lastLoadedImg = img;
}

/** 仅用于单元测试的内部句柄（不参与生产逻辑） */
export const __ocrTest = {
    state: w,
    runStage3,
    whenOcrIdle,
    drainAfterBusyQueue,
    focusOcrBox,
    sanitizeTextZ,
    sourceMapping,
    ocrToCanvasScale,
    createTextEl,
    bindOcrEventsOnce,
    initWorker,
    rerunDetParams,
    clearEventsBoundForTest(): void { eventsBound = false; },
    clearWorkerForTest(): void {
        worker = null; workerReady = false; activeTier = null; activeDict = [];
        backendStatus = null; pending.clear(); controlReqIds = [];
        inFlightInit = null; inFlightTiers.clear(); controlChain = Promise.resolve();
        warmPromise = null; warmScheduled = false;
    },
    getActiveTier: (): OcrTier | null => activeTier,
    getActiveDictLen: (): number => activeDict.length,
    resetCachesForTest(): void {
        inFlightModels.clear(); availTiersPromise = null; probPreviewCache = null;
        cropPending.clear(); cadCache = null;
    }
};
