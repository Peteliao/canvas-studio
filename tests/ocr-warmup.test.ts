import { describe, expect, it, vi } from 'vitest';
import { addFakeElement, installFakeDom, resetFakeDom } from './fake-dom';

vi.mock('../src/render', () => ({ renderAll: () => {} }));
vi.mock('../src/panel', () => ({ updateUI: () => {} }));
vi.mock('../src/history', () => ({ commit: () => {} }));
vi.mock('../src/selection', () => ({ setSelection: () => {} }));

installFakeDom();
addFakeElement('toast');

const ocrMod = await import('../src/ocr');
const { __ocrTest, activateOcrTier, openOcrModal, warmOcrEngine } = ocrMod;
const S = __ocrTest.state;

const BACKEND = { det: 'wasm', rec: 'wasm', gpuAdapter: false, forceWasm: false } as const;

interface WorkerController {
    Worker: new () => unknown;
    messages: Array<Record<string, unknown>>;
    failNextLoadTier: boolean;
    activeLoadTier: number;
    maxConcurrentLoadTier: number;
    instances: unknown[];
}

function installFakeWorker(): WorkerController {
    const ctrl: WorkerController = {
        Worker: class FakeWorker {} as unknown as new () => unknown,
        messages: [],
        failNextLoadTier: false,
        activeLoadTier: 0,
        maxConcurrentLoadTier: 0,
        instances: []
    };
    class FakeWorker {
        onmessage: ((e: { data: unknown }) => void) | null = null;
        onerror: ((e: unknown) => void) | null = null;
        constructor() { ctrl.instances.push(this); }
        postMessage(msg: Record<string, unknown>): void {
            ctrl.messages.push(msg);
            const send = (data: unknown, delay = 2): void => { setTimeout(() => this.onmessage?.({ data }), delay); };
            switch (msg.type) {
                case 'init':
                    send({ type: 'ready', reqId: msg.reqId });
                    break;
                case 'loadTier':
                    ctrl.activeLoadTier++;
                    ctrl.maxConcurrentLoadTier = Math.max(ctrl.maxConcurrentLoadTier, ctrl.activeLoadTier);
                    setTimeout(() => {
                        ctrl.activeLoadTier--;
                        if (ctrl.failNextLoadTier) {
                            ctrl.failNextLoadTier = false;
                            this.onmessage?.({ data: { type: 'error', message: '模拟 loadTier 失败', reqId: msg.reqId } });
                        } else {
                            this.onmessage?.({ data: { type: 'tierReady', reqId: msg.reqId, tier: msg.tier, dictLen: 200, backend: BACKEND } });
                        }
                    }, 12);
                    break;
                case 'detect':
                    send({
                        type: 'detDone', reqId: msg.reqId, probMap: new Float32Array(4), padW: 2, padH: 2,
                        resizeW: 2, resizeH: 2, scaleX: 1, scaleY: 1, boxes: [],
                        funnel: { cc: 0, sizeOk: 0, scoreOk: 0, final: 0 }, tiles: 1, boostCount: 0
                    });
                    break;
                case 'recognize':
                    send({ type: 'recDone', reqId: msg.reqId, items: [] });
                    break;
                case 'repost':
                    send({ type: 'repostDone', reqId: msg.reqId, boxes: [], funnel: { cc: 0, sizeOk: 0, scoreOk: 0, final: 0 } });
                    break;
                case 'release':
                    send({ type: 'released', reqId: msg.reqId, backend: BACKEND });
                    break;
                case 'getCrop':
                    send({ type: 'cropDone', reqId: msg.reqId, rgba: new Uint8ClampedArray(4), width: 1, height: 1 });
                    break;
            }
        }
    }
    ctrl.Worker = FakeWorker as unknown as new () => unknown;
    return ctrl;
}

function installFakeFetch(): () => void {
    const origFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.endsWith('/index.json') || url.endsWith('.manifest.json')) {
            return new Response('', { status: 404, headers: { 'content-type': 'text/html' } });
        }
        if (init?.method === 'HEAD') {
            return new Response(null, { status: 200, headers: { 'content-type': 'application/octet-stream', 'content-length': '4096' } });
        }
        if (url.endsWith('.txt')) {
            return new Response('字'.repeat(200), { status: 200, headers: { 'content-type': 'text/plain' } });
        }
        const bytes = new Uint8Array(2048).fill(1);
        return new Response(bytes, { status: 200, headers: { 'content-type': 'application/octet-stream', 'content-length': String(bytes.byteLength) } });
    }) as typeof fetch;
    return () => { globalThis.fetch = origFetch; };
}

function withTimeout<T>(p: Promise<T>, ms = 2000): Promise<T> {
    return new Promise<T>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Promise 悬挂超时')), ms);
        p.then(
            v => { clearTimeout(timer); resolve(v); },
            e => { clearTimeout(timer); reject(e); }
        );
    });
}

function resetOcrState(): void {
    S.open = false;
    S.srcCanvas = { width: 100, height: 100 } as HTMLCanvasElement;
    S.srcRgba = new Uint8ClampedArray(100 * 100 * 4).fill(255);
    S.rec.items = [];
    S.det = {
        probMap: null, padW: 0, padH: 0, resizeW: 0, resizeH: 0, scaleX: 1, scaleY: 1, boxes: [],
        funnel: { cc: 0, sizeOk: 0, scoreOk: 0, final: 0 }, tiles: 1
    };
    S.post = null;
    S.paragraphs = [];
    S.cad = null;
    S.logs = [];
    S.busy = false;
    S.afterBusyQueue = [];
    S.sampleId = 'receipt';
    S.sourceElId = null;
    S.sourceAssetId = null;
    S.selectedIdx = -1;
    S.autoRoutePending = false;
    S.recursiveEnabled = false;
    S.manualScene = null;
    S.autoScene = null;
    S.tierMode = 'manual';
    S.tier = 'tiny';
    S.activeStage = null;
}

async function withFakeEnv(fn: (ctrl: WorkerController) => Promise<void>): Promise<void> {
    const ctrl = installFakeWorker();
    const restoreFetch = installFakeFetch();
    const g = globalThis as { Worker?: unknown };
    const origWorker = g.Worker;
    const origBaseUri = (document as unknown as { baseURI?: string }).baseURI;
    g.Worker = ctrl.Worker;
    (document as unknown as { baseURI: string }).baseURI = 'http://localhost/';
    try {
        await fn(ctrl);
    } finally {
        g.Worker = origWorker;
        if (origBaseUri !== undefined) (document as unknown as { baseURI: string }).baseURI = origBaseUri;
        restoreFetch();
        __ocrTest.clearWorkerForTest();
    }
}

describe('OCR 并发去重与后台预热', () => {
    it('并发连续调用 activateOcrTier(tiny) 只初始化一次且全部正常 resolve', async () => {
        resetOcrState();
        resetFakeDom(['toast', 'ocrModelStatus']);
        __ocrTest.clearWorkerForTest();
        __ocrTest.resetCachesForTest();
        await withFakeEnv(async ctrl => {
            const results = await withTimeout(Promise.all([
                activateOcrTier('tiny'), activateOcrTier('tiny'), activateOcrTier('tiny')
            ]));
            expect(results).toEqual([true, true, true]);
            expect(ctrl.messages.filter(m => m.type === 'init')).toHaveLength(1);
            expect(ctrl.messages.filter(m => m.type === 'loadTier')).toHaveLength(1);
            expect(ctrl.maxConcurrentLoadTier).toBe(1);
            expect(__ocrTest.getActiveTier()).toBe('tiny');
            expect(__ocrTest.getActiveDictLen()).toBeGreaterThan(0);
        });
    });

    it('并发切换 tiny / small 档位时 loadTier 串行执行、只 init 一次且无悬挂', async () => {
        resetOcrState();
        resetFakeDom(['toast', 'ocrModelStatus']);
        __ocrTest.clearWorkerForTest();
        __ocrTest.resetCachesForTest();
        await withFakeEnv(async ctrl => {
            const results = await withTimeout(Promise.all([activateOcrTier('tiny'), activateOcrTier('small')]));
            expect(results).toEqual([true, true]);
            expect(ctrl.messages.filter(m => m.type === 'init')).toHaveLength(1);
            const loads = ctrl.messages.filter(m => m.type === 'loadTier');
            expect(loads.map(m => m.tier).sort()).toEqual(['small', 'tiny']);
            expect(ctrl.maxConcurrentLoadTier).toBe(1);
            expect(__ocrTest.getActiveTier()).toBe(loads[loads.length - 1].tier);
        });
    });

    it('loadTier 异常带 reqId 回传并复位状态，不悬挂且可重试成功', async () => {
        resetOcrState();
        resetFakeDom(['toast', 'ocrModelStatus']);
        __ocrTest.clearWorkerForTest();
        __ocrTest.resetCachesForTest();
        await withFakeEnv(async ctrl => {
            ctrl.failNextLoadTier = true;
            await expect(withTimeout(activateOcrTier('tiny'))).rejects.toThrow('模拟 loadTier 失败');
            expect(__ocrTest.getActiveTier()).toBeNull();
            expect(document.getElementById('ocrModelStatus')?.textContent || '').not.toContain('正在初始化');
            expect(await withTimeout(activateOcrTier('tiny'))).toBe(true);
            expect(__ocrTest.getActiveTier()).toBe('tiny');
        });
    });

    it('后台预热后打开弹窗命中已就绪会话，零重建直出；已有结果重开不重跑', async () => {
        resetOcrState();
        resetFakeDom(['toast', 'ocrModal', 'ocrModelStatus']);
        __ocrTest.clearWorkerForTest();
        __ocrTest.resetCachesForTest();
        await withFakeEnv(async ctrl => {
            await withTimeout(warmOcrEngine());
            expect(ctrl.messages.filter(m => m.type === 'init')).toHaveLength(1);
            expect(ctrl.messages.filter(m => m.type === 'loadTier')).toHaveLength(1);
            expect(__ocrTest.getActiveTier()).toBe('tiny');

            const beforeOpen = ctrl.messages.length;
            openOcrModal();
            await withTimeout(__ocrTest.whenOcrIdle());
            // 预热后打开弹窗直接命中已就绪 Tiny 会话：不再重建 loadTier
            expect(ctrl.messages.slice(beforeOpen).filter(m => m.type === 'loadTier')).toHaveLength(0);
            expect(ctrl.messages.slice(beforeOpen).filter(m => m.type === 'init')).toHaveLength(0);
            expect(ctrl.messages.filter(m => m.type === 'detect')).toHaveLength(1);
            expect(S.post).not.toBeNull();

            // 关闭后重开：已有有效识别结果，不重复重跑流水线
            const detectBeforeReopen = ctrl.messages.filter(m => m.type === 'detect').length;
            S.open = false;
            openOcrModal();
            await new Promise(r => setTimeout(r, 30));
            expect(ctrl.messages.filter(m => m.type === 'detect')).toHaveLength(detectBeforeReopen);
            expect(ctrl.messages.filter(m => m.type === 'loadTier')).toHaveLength(1);
        });
    });
});
