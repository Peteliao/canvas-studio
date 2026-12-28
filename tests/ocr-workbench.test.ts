import { describe, expect, it, vi } from 'vitest';
import { addFakeElement, FakeElement, installFakeDom, resetFakeDom } from './fake-dom';

vi.mock('../src/render', () => ({ renderAll: () => {} }));
vi.mock('../src/panel', () => ({ updateUI: () => {} }));
vi.mock('../src/history', () => ({ commit: () => {} }));
vi.mock('../src/selection', () => ({ setSelection: () => {} }));

installFakeDom();
addFakeElement('toast');

const { state } = await import('../src/state');
const ocrMod = await import('../src/ocr');
const {
    __ocrTest, ocrOutputText, importOcrTableOverlay, importOcrTextOverlay,
    buildCadCanvasElements, primeOcrImageCache, runOcrPipeline
} = ocrMod;

const S = __ocrTest.state;

function makeRecItem(over: Record<string, unknown> & { id: number }): Record<string, unknown> {
    const quad = (over.unclipQuad as number[][]) ?? [[10, 10], [110, 10], [110, 30], [10, 30]];
    return {
        id: over.id, rawQuad: quad, unclipQuad: quad, score: 0.9, area: 2000, w: 100, h: 20, angle: 0,
        detScore: 0.9, recW: 64, T: 8, rotated: false, cropRgba: new Uint8ClampedArray(0), cropW: 64, cropH: 48,
        text: 'text', geoScore: 0.9, chars: [], dropped: false,
        ...over
    };
}

function resetOcrState(): void {
    S.open = false;
    S.srcCanvas = { width: 200, height: 100 } as HTMLCanvasElement;
    S.srcRgba = new Uint8ClampedArray(200 * 100 * 4).fill(255);
    S.rec.items = [];
    S.det = { probMap: null, padW: 0, padH: 0, resizeW: 0, resizeH: 0, scaleX: 1, scaleY: 1, boxes: [], funnel: { cc: 0, sizeOk: 0, scoreOk: 0, final: 0 }, tiles: 1 };
    S.post = null;
    S.paragraphs = [];
    S.cad = null;
    S.logs = [];
    S.busy = false;
    S.afterBusyQueue = [];
    S.recParams = { ...S.recParams, drop_score: 0.5, vert_ratio: 1.5, decoder: 'greedy', show_dropped: true };
    S.detParams = { ...S.detParams, limit_side_len: 960, thresh: 0.30, box_thresh: 0.60, unclip_ratio: 1.50, min_size: 6, nms_iou: 0.45, use_dilation: true, max_candidates: 1000, tiny_boost: true };
    S.postParams = { ...S.postParams, deskew: true, xycut: true, merge_hyphen: true, norm_fullwidth: true, line_overlap: 0.45, col_gap: 1.8 };
    S.sampleId = 'receipt';
    S.sourceElId = null;
    S.sourceAssetId = null;
    S.selectedIdx = -1;
    S.autoRoutePending = false;
    S.recursiveEnabled = true;
    S.manualScene = null;
    S.autoScene = null;
    S.tierMode = 'manual';
    S.tier = 'small';
    S.activeStage = null;
    state.model.elements = [];
    state.assets = {};
}

describe('OCR 工作台回归测试（fake DOM）', () => {
    it('ocrParamDrop 调节后 Stage 3 即时重算 dropped', () => {
        resetOcrState();
        resetFakeDom(['ocrModal', 'ocrParamDrop', 'ocrValDrop', 'toast']);
        __ocrTest.clearEventsBoundForTest();
        __ocrTest.bindOcrEventsOnce();
        S.rec.items = [
            makeRecItem({ id: 1, score: 0.3, text: 'low', dropped: true }),
            makeRecItem({ id: 2, score: 0.8, text: 'high', dropped: false })
        ] as never;
        const drop = document.getElementById('ocrParamDrop') as FakeElement;
        drop.value = '0.2';
        drop.emit('input');
        drop.emit('change');
        expect(S.recParams.drop_score).toBe(0.2);
        expect(S.rec.items.every(it => !it.dropped)).toBe(true);
        expect(document.getElementById('ocrValDrop')!.textContent).toBe('0.20');
    });

    it('importOcrTableOverlay 通过后处理坐标排除未入矩阵的表内残余项', () => {
        resetOcrState();
        resetFakeDom(['toast']);
        S.rec.items = [
            makeRecItem({ id: 1, text: 'cell1', origIdx: 0 }),
            makeRecItem({ id: 2, text: 'residual', origIdx: 1, unclipQuad: [[120, 120], [180, 120], [180, 140], [120, 140]] }),
            makeRecItem({ id: 3, text: 'outside title', origIdx: 2, unclipQuad: [[10, 10], [120, 10], [120, 30], [10, 30]] })
        ] as never;
        const tr = {
            method: 'bordered', nRows: 2, nCols: 2, rowYs: [100, 150, 200], colXs: [50, 250, 450],
            matrix: [
                [
                    { text: 'cell1', origIdx: 0, row: 0, col: 0, colSpan: 1, hidden: false },
                    { text: '', origIdx: -1, row: 0, col: 1, colSpan: 1, hidden: false }
                ],
                [
                    { text: '', origIdx: -1, row: 1, col: 0, colSpan: 1, hidden: false },
                    { text: '', origIdx: -1, row: 1, col: 1, colSpan: 1, hidden: false }
                ]
            ],
            csvText: '', mdTable: '', filledCount: 1
        };
        S.post = {
            skewDeg: 0, columns: [], colDividers: [], tableResult: tr, orderedItems: [
                makeRecItem({ id: 1, origIdx: 0, rcx: 150, rcy: 125 }),
                makeRecItem({ id: 2, origIdx: 1, rcx: 150, rcy: 130 }),
                makeRecItem({ id: 3, origIdx: 2, rcx: 65, rcy: 20 })
            ],
            paragraphs: [], structuredLines: [], hybridBlocks: [], entities: [], plainText: '', markdown: '', redactedText: '', jsonText: '{}'
        } as never;
        const visual = { textColor: '#111827', bgColor: '#ffffff', fontSize: 14, fontWeight: 400, inkDensity: 0.2 };
        S.paragraphs = [
            { text: 'residual', quad: [[120, 120], [180, 120], [180, 140], [120, 140]], bbox: { x0: 120, y0: 120, x1: 180, y1: 140 }, angle: 0, visual, itemIndices: [1] },
            { text: 'outside title', quad: [[10, 10], [120, 10], [120, 30], [10, 30]], bbox: { x0: 10, y0: 10, x1: 120, y1: 30 }, angle: 0, visual, itemIndices: [2] }
        ];
        importOcrTableOverlay();
        const names = state.model.elements.map(e => e.name);
        expect(names.some(n => n.startsWith('OCR · 表格'))).toBe(true);
        expect(names.some(n => n.includes('outside title'))).toBe(true);
        expect(names.some(n => n.includes('residual'))).toBe(false);
        expect(state.model.elements.length).toBe(2);
    });

    it('importOcrTableOverlay 按独立 OCR 框还原表外文字，非画布导入保持等比缩放对齐', () => {
        resetOcrState();
        resetFakeDom(['toast']);
        const visual = (fontSize: number) => ({ textColor: '#111827', bgColor: '#ffffff', fontSize, fontWeight: 400, inkDensity: 0.2 });
        S.rec.items = [
            makeRecItem({ id: 1, text: '姓名', origIdx: 0, unclipQuad: [[60, 105], [100, 105], [100, 125], [60, 125]], visual: visual(14) }),
            makeRecItem({ id: 2, text: '张三', origIdx: 1, unclipQuad: [[150, 105], [200, 105], [200, 125], [150, 125]], visual: visual(14) }),
            // 表格上方标题与下方备注（表外）
            makeRecItem({ id: 3, text: '个人信息表', origIdx: 2, unclipQuad: [[60, 40], [200, 40], [200, 62], [60, 62]], visual: visual(20) }),
            makeRecItem({ id: 4, text: '备注：仅用于登记', origIdx: 3, unclipQuad: [[60, 240], [220, 240], [220, 260], [60, 260]], visual: visual(16) })
        ] as never;
        const tr = {
            method: 'bordered', nRows: 2, nCols: 2, rowYs: [100, 150, 200], colXs: [50, 250, 450],
            headerRows: 0,
            matrix: [
                [
                    { text: '姓名', origIdx: 0, row: 0, col: 0, colSpan: 1, rowSpan: 1, hidden: false },
                    { text: '张三', origIdx: 1, row: 0, col: 1, colSpan: 1, rowSpan: 1, hidden: false }
                ],
                [
                    { text: '', origIdx: -1, row: 1, col: 0, colSpan: 1, rowSpan: 1, hidden: false },
                    { text: '', origIdx: -1, row: 1, col: 1, colSpan: 1, rowSpan: 1, hidden: false }
                ]
            ],
            csvText: '', mdTable: '', filledCount: 2
        };
        S.post = {
            skewDeg: 0, columns: [], colDividers: [], tableResult: tr, orderedItems: [
                makeRecItem({ id: 1, origIdx: 0, rcx: 80, rcy: 115, order: 2 }),
                makeRecItem({ id: 2, origIdx: 1, rcx: 175, rcy: 115, order: 3 }),
                makeRecItem({ id: 3, origIdx: 2, rcx: 130, rcy: 51, order: 1 }),
                makeRecItem({ id: 4, origIdx: 3, rcx: 140, rcy: 250, order: 4 })
            ],
            paragraphs: [], structuredLines: [], hybridBlocks: [], entities: [], plainText: '', markdown: '', redactedText: '', jsonText: '{}'
        } as never;
        S.paragraphs = []; // 即便段落列表为空，也应从独立 OCR 框还原表外文字
        importOcrTableOverlay();
        const tableEl = state.model.elements.find(e => e.type === 'table')!;
        const texts = state.model.elements.filter(e => e.type === 'text');
        // 表外文字保留半角化结果（toHalfWidth 将全角冒号转为半角）
        expect(texts.map(e => e.text!.runs[0].text)).toEqual(['个人信息表', '备注:仅用于登记']);
        // 表格保持像素宽高比 400:100 = 4:1（旧实现高度被画布限制时会被拉伸变形；宽高落盘保留 2 位小数）
        expect(tableEl.w / tableEl.h).toBeCloseTo(4, 2);
        const scale = tableEl.w / 400;
        const [title, note] = texts;
        // 表外文字与表格共用同一比例：标题在表格左上角上方 (40-100)*scale，备注在下方 (240-100)*scale
        expect(title.x - tableEl.x).toBeCloseTo((60 - 50) * scale, 1);
        expect(title.y - tableEl.y).toBeCloseTo((40 - 100) * scale, 1);
        expect(note.y - tableEl.y).toBeCloseTo((240 - 100) * scale, 1);
        expect(title.text!.fontSize).toBe(Math.max(8, Math.round(20 * scale)));
        expect(note.text!.fontSize).toBe(Math.max(8, Math.round(16 * scale)));
    });

    it('importOcrTableOverlay 支持一次导入多个表格区块，表外文字仅还原一次', () => {
        resetOcrState();
        resetFakeDom(['toast']);
        const visual = { textColor: '#111827', bgColor: '#ffffff', fontSize: 14, fontWeight: 400, inkDensity: 0.2 };
        const mkTable = (y0: number, idx: number) => ({
            method: 'bordered', nRows: 2, nCols: 2, rowYs: [y0, y0 + 30, y0 + 60], colXs: [50, 250, 450],
            headerRows: 0,
            matrix: [
                [
                    { text: `格${idx}`, origIdx: idx, row: 0, col: 0, colSpan: 1, rowSpan: 1, hidden: false },
                    { text: '', origIdx: -1, row: 0, col: 1, colSpan: 1, rowSpan: 1, hidden: false }
                ],
                [
                    { text: `格${idx + 1}`, origIdx: idx + 1, row: 1, col: 0, colSpan: 1, rowSpan: 1, hidden: false },
                    { text: '', origIdx: -1, row: 1, col: 1, colSpan: 1, rowSpan: 1, hidden: false }
                ]
            ],
            csvText: '', mdTable: '', filledCount: 2
        });
        S.rec.items = [
            makeRecItem({ id: 1, text: '格0', origIdx: 0, unclipQuad: [[60, 105], [140, 105], [140, 125], [60, 125]], visual }),
            makeRecItem({ id: 2, text: '格1', origIdx: 1, unclipQuad: [[60, 135], [140, 135], [140, 155], [60, 155]], visual }),
            makeRecItem({ id: 3, text: '格2', origIdx: 2, unclipQuad: [[60, 305], [140, 305], [140, 325], [60, 325]], visual }),
            makeRecItem({ id: 4, text: '格3', origIdx: 3, unclipQuad: [[60, 335], [140, 335], [140, 355], [60, 355]], visual }),
            makeRecItem({ id: 5, text: '两表之间的说明', origIdx: 4, unclipQuad: [[60, 220], [200, 220], [200, 240], [60, 240]], visual })
        ] as never;
        S.post = {
            skewDeg: 0, columns: [], colDividers: [],
            tableResult: mkTable(100, 0), tableResults: [mkTable(100, 0), mkTable(300, 2)],
            orderedItems: [
                makeRecItem({ id: 1, origIdx: 0, rcx: 100, rcy: 115, order: 1 }),
                makeRecItem({ id: 2, origIdx: 1, rcx: 100, rcy: 145, order: 2 }),
                makeRecItem({ id: 5, origIdx: 4, rcx: 130, rcy: 230, order: 3 }),
                makeRecItem({ id: 3, origIdx: 2, rcx: 100, rcy: 315, order: 4 }),
                makeRecItem({ id: 4, origIdx: 3, rcx: 100, rcy: 345, order: 5 })
            ],
            paragraphs: [], structuredLines: [], hybridBlocks: [], entities: [], plainText: '', markdown: '', redactedText: '', jsonText: '{}'
        } as never;
        S.paragraphs = [];
        importOcrTableOverlay();
        const tableEls = state.model.elements.filter(e => e.type === 'table');
        const textEls = state.model.elements.filter(e => e.type === 'text');
        expect(tableEls).toHaveLength(2);
        expect(textEls.map(e => e.text!.runs[0].text)).toEqual(['两表之间的说明']);
        // 两张表共用同一比例并保持原始相对位置：表二 y - 表一 y ≈ (300-100)*scale
        const scale = tableEls[0].w / 400;
        expect(tableEls[1].y - tableEls[0].y).toBeCloseTo((300 - 100) * scale, 1);
    });

    it('importOcrTextOverlay 与 buildCadCanvasElements 在 crop 与 imgEl.w !== natW 下比例正确', () => {
        resetOcrState();
        resetFakeDom(['toast']);
        const imgEl = {
            id: 'img1', type: 'image', name: 'img', x: 0, y: 0, w: 200, h: 100,
            rotation: 0, skewX: 0, skewY: 0, pivotX: 0.5, pivotY: 0.5, zIndex: 2,
            image: { assetId: 'a1', originalAssetId: 'a1', crop: { x: 0.5, y: 0.5, w: 0.5, h: 0.5 } }
        };
        state.model.elements = [imgEl as never];
        state.assets = { a1: 'data:image/png;base64,AAAA' };
        const fakeImg = { naturalWidth: 1000, naturalHeight: 800 } as HTMLImageElement;
        primeOcrImageCache('data:image/png;base64,AAAA', fakeImg);
        S.sourceElId = 'img1';
        S.sourceAssetId = 'a1';
        S.srcCanvas = { width: 500, height: 400 } as HTMLCanvasElement;
        S.rec.items = [
            makeRecItem({
                id: 1, text: 'Hi', unclipQuad: [[0, 0], [500, 0], [500, 40], [0, 40]],
                visual: { textColor: '#111827', bgColor: '#ffffff', fontSize: 100, fontWeight: 400, inkDensity: 0.2 }
            })
        ] as never;
        S.paragraphs = [];
        importOcrTextOverlay();
        const textEl = state.model.elements.find(e => e.type === 'text')!;
        expect(textEl.text!.fontSize).toBe(16);

        const map = __ocrTest.sourceMapping()!;
        const scale = __ocrTest.ocrToCanvasScale(map).scale;
        expect(scale).toBeCloseTo(Math.sqrt(0.2 * 0.125), 5);
        const cad = {
            isDarkBg: false, solidCount: 1, dashedCount: 0, diagCount: 0, annotations: [], links: [],
            lines: [{ kind: 'H', style: 'solid', x1: 0, y1: 0, x2: 100, y2: 0, len: 100, angleDeg: 0 }],
            rects: [], circles: [{ cx: 50, cy: 50, r: 20, circularity: 1 }]
        };
        const els = buildCadCanvasElements(cad as never, [
            makeRecItem({ id: 9, text: 'A', visual: { textColor: '#111', bgColor: '#fff', fontSize: 40, fontWeight: 400, inkDensity: 0.2 } })
        ] as never, { mapPt: (x, y) => [x * scale, y * scale], scale, zIndex: 1 });
        const line = els.find(e => e.type === 'line')!;
        expect(line.line!.width).toBeCloseTo(Math.max(1, Math.min(4, 1.8 * scale)), 5);
        const circle = els.find(e => e.type === 'circle')!;
        expect(circle.w).toBeCloseTo(2 * Math.max(1, 20 * scale), 1);
        const t = els.find(e => e.type === 'text')!;
        expect(t.text!.fontSize).toBe(Math.max(8, Math.round(40 * scale)));
    });

    it('createTextEl 以 quad[0] 为锚点并用相邻边欧氏长度计算真实宽高', () => {
        resetOcrState();
        const el = __ocrTest.createTextEl(
            [[10, 20], [110, 30], [100, 130], [0, 120]], 'Rot',
            { textColor: '#111111', bgColor: '#ffffff', fontSize: 20, fontWeight: 400, inkDensity: 0.2 }, 1
        );
        expect(el.x).toBeCloseTo(10, 5);
        expect(el.y).toBeCloseTo(20, 5);
        expect(el.rotation).toBeCloseTo(Math.atan2(10, 100) * 180 / Math.PI, 4);
        expect(el.w).toBeGreaterThanOrEqual(Math.hypot(100, 10));
        expect(el.h).toBeGreaterThanOrEqual(Math.hypot(10, 100));
    });

    it('sanitizeTextZ 仅调整本次新增元素层级，不改历史 OCR 元素', () => {
        resetOcrState();
        const oldEl = { id: 'old', name: 'OCR · old', zIndex: 5 } as never;
        state.model.elements = [oldEl];
        const created = [
            { id: 'new1', name: 'OCR · new1', zIndex: 1 } as never,
            { id: 'new2', name: 'CAD · x', zIndex: 1 } as never
        ];
        state.model.elements.push(...created);
        __ocrTest.sanitizeTextZ(created);
        expect((oldEl as { zIndex: number }).zIndex).toBe(5);
        expect(created.every(e => (e as { zIndex: number }).zIndex === 6)).toBe(true);
    });

    it('ocrOutputText(md) 与 w.post.markdown 完全一致', () => {
        resetOcrState();
        S.post = {
            markdown: '# 标题\n\n正文\n\n| A | B |\n| --- | --- |',
            tableResult: { mdTable: '| A | B |' }
        } as never;
        expect(ocrOutputText('md')).toBe('# 标题\n\n正文\n\n| A | B |\n| --- | --- |');
    });

    it('whenOcrIdle 并发多次调用均能 resolve', async () => {
        resetOcrState();
        S.busy = true;
        const p1 = __ocrTest.whenOcrIdle();
        const p2 = __ocrTest.whenOcrIdle();
        S.busy = false;
        __ocrTest.drainAfterBusyQueue();
        await expect(Promise.all([p1, p2])).resolves.toEqual([undefined, undefined]);
    });

    it('focusOcrBox 同步切换 #ocrQuickFull .ocr-full-cell 的 active 类', () => {
        resetOcrState();
        resetFakeDom(['toast', 'ocrQuickList', 'ocrQuickFull']);
        S.rec.items = [makeRecItem({ id: 1, text: 'a' }), makeRecItem({ id: 2, text: 'b' })] as never;
        const full = document.getElementById('ocrQuickFull') as FakeElement;
        const cell1 = new FakeElement('', 'td');
        cell1.dataset.idx = '0';
        cell1.className = 'ocr-full-cell active';
        const cell2 = new FakeElement('', 'td');
        cell2.dataset.idx = '1';
        cell2.className = 'ocr-full-cell';
        full.appendChild(cell1);
        full.appendChild(cell2);
        __ocrTest.focusOcrBox(1, false);
        expect(cell1.classList.contains('active')).toBe(false);
        expect(cell2.classList.contains('active')).toBe(true);
    });

    it('recursiveEnabled 自迭代仅使用局部参数，不永久改写 w.detParams', async () => {
        resetOcrState();
        resetFakeDom(['toast']);
        __ocrTest.resetCachesForTest();
        __ocrTest.clearWorkerForTest();
        const messages: Array<Record<string, unknown>> = [];
        class FakeWorker {
            onmessage: ((e: { data: unknown }) => void) | null = null;
            onerror: ((e: unknown) => void) | null = null;
            postMessage(msg: Record<string, unknown>): void {
                messages.push(msg);
                const send = (data: unknown): void => { queueMicrotask(() => this.onmessage?.({ data })); };
                switch (msg.type) {
                    case 'init': send({ type: 'ready' }); break;
                    case 'loadTier':
                        send({ type: 'tierReady', tier: msg.tier, dictLen: 200, backend: { det: 'wasm', rec: 'wasm', gpuAdapter: false, forceWasm: false } });
                        break;
                    case 'detect': {
                        const box = { id: 1, rawQuad: [[10, 10], [60, 10], [60, 30], [10, 30]], unclipQuad: [[10, 10], [60, 10], [60, 30], [10, 30]], score: 0.9, area: 1000, w: 50, h: 20, angle: 0 };
                        send({ type: 'detDone', reqId: msg.reqId, probMap: new Float32Array(4), padW: 2, padH: 2, resizeW: 2, resizeH: 2, scaleX: 1, scaleY: 1, boxes: [box], funnel: { cc: 1, sizeOk: 1, scoreOk: 1, final: 1 }, tiles: 1, boostCount: 0 });
                        break;
                    }
                    case 'recognize': {
                        const boxes = msg.boxes as Array<Record<string, unknown>>;
                        const items = boxes.map(b => ({
                            ...b, detScore: b.score, recW: 64, T: 8, rotated: false, orientLabel: 'normal',
                            cropRgba: new Uint8ClampedArray(0), cropW: 64, cropH: 48, text: 'hello', score: 0.9, geoScore: 0.9, chars: [], dropped: false
                        }));
                        send({ type: 'recDone', reqId: msg.reqId, items });
                        break;
                    }
                    case 'repost': {
                        const box = { id: 1, rawQuad: [[10, 10], [60, 10], [60, 30], [10, 30]], unclipQuad: [[10, 10], [60, 10], [60, 30], [10, 30]], score: 0.9, area: 1000, w: 50, h: 20, angle: 0 };
                        send({ type: 'repostDone', reqId: msg.reqId, boxes: [box], funnel: { cc: 1, sizeOk: 1, scoreOk: 1, final: 1 } });
                        break;
                    }
                    case 'release':
                        send({ type: 'released', backend: { det: 'wasm', rec: 'wasm', gpuAdapter: false, forceWasm: false } });
                        break;
                    case 'getCrop':
                        send({ type: 'cropDone', reqId: msg.reqId, rgba: new Uint8ClampedArray(4), width: 1, height: 1 });
                        break;
                }
            }
        }
        const origWorker = (globalThis as { Worker?: unknown }).Worker;
        const origFetch = globalThis.fetch;
        const fetchMock = (async (input: RequestInfo | URL, init?: RequestInit) => {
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
        (globalThis as { Worker?: unknown }).Worker = FakeWorker;
        globalThis.fetch = fetchMock;
        (document as unknown as { baseURI: string }).baseURI = 'http://localhost/';
        S.srcCanvas = { width: 100, height: 100 } as HTMLCanvasElement;
        S.srcRgba = new Uint8ClampedArray(100 * 100 * 4).fill(255);
        const before = { ...S.detParams };
        try {
            await runOcrPipeline();
        } finally {
            (globalThis as { Worker?: unknown }).Worker = origWorker;
            globalThis.fetch = origFetch;
            __ocrTest.clearWorkerForTest();
        }
        expect(S.detParams).toEqual(before);
        const repostMsg = messages.find(m => m.type === 'repost');
        expect(repostMsg).toBeTruthy();
        const sentParams = repostMsg!.detParams as Record<string, number>;
        expect(sentParams.thresh).toBeLessThan(before.thresh);
        expect(sentParams.box_thresh).toBeLessThan(before.box_thresh);
    });

    it('repost 增量重识别按坐标/IoU 复用结果，不依赖可能重排的 box.id', async () => {
        resetOcrState();
        resetFakeDom(['toast']);
        __ocrTest.clearWorkerForTest();
        const messages: Array<Record<string, unknown>> = [];
        const quadA = [[10, 10], [110, 10], [110, 30], [10, 30]];
        const quadB = [[10, 80], [110, 80], [110, 100], [10, 100]];
        class RepostWorker {
            onmessage: ((e: { data: unknown }) => void) | null = null;
            onerror: ((e: unknown) => void) | null = null;
            postMessage(msg: Record<string, unknown>): void {
                messages.push(msg);
                const send = (data: unknown): void => { queueMicrotask(() => this.onmessage?.({ data })); };
                if (msg.type === 'init') send({ type: 'ready' });
                else if (msg.type === 'repost') {
                    // 旧 boxA 被移除，旧 boxB 几何不变但 id 重排为 1
                    const boxB = { id: 1, rawQuad: quadB, unclipQuad: quadB, score: 0.9, area: 2000, w: 100, h: 20, angle: 0 };
                    send({ type: 'repostDone', reqId: msg.reqId, boxes: [boxB], funnel: { cc: 1, sizeOk: 1, scoreOk: 1, final: 1 } });
                } else if (msg.type === 'recognize') {
                    const boxes = msg.boxes as Array<Record<string, unknown>>;
                    send({
                        type: 'recDone', reqId: msg.reqId,
                        items: boxes.map(b => ({
                            ...b, detScore: b.score, recW: 64, T: 8, rotated: false, orientLabel: 'normal',
                            cropRgba: new Uint8ClampedArray(0), cropW: 64, cropH: 48, text: 'NEW', score: 0.9, geoScore: 0.9, chars: [], dropped: false
                        }))
                    });
                }
            }
        }
        const origWorker = (globalThis as { Worker?: unknown }).Worker;
        (globalThis as { Worker?: unknown }).Worker = RepostWorker;
        (document as unknown as { baseURI: string }).baseURI = 'http://localhost/';
        S.srcCanvas = { width: 200, height: 100 } as HTMLCanvasElement;
        S.srcRgba = new Uint8ClampedArray(200 * 100 * 4).fill(255);
        S.det.probMap = new Float32Array(4);
        S.det.boxes = [
            { id: 1, rawQuad: quadA, unclipQuad: quadA, score: 0.9, area: 2000, w: 100, h: 20, angle: 0 },
            { id: 2, rawQuad: quadB, unclipQuad: quadB, score: 0.9, area: 2000, w: 100, h: 20, angle: 0 }
        ] as never;
        S.rec.items = [
            makeRecItem({ id: 1, text: 'AAA', unclipQuad: quadA }),
            makeRecItem({ id: 2, text: 'BBB', unclipQuad: quadB })
        ] as never;
        try {
            await __ocrTest.initWorker();
            await __ocrTest.rerunDetParams();
        } finally {
            (globalThis as { Worker?: unknown }).Worker = origWorker;
            __ocrTest.clearWorkerForTest();
        }
        expect(messages.some(m => m.type === 'recognize')).toBe(false);
        expect(S.rec.items.length).toBe(1);
        expect(S.rec.items[0].id).toBe(1);
        expect(S.rec.items[0].text).toBe('BBB');
    });

    it('画布选中图片右键 OCR 入口打开工作台后自动以该图片进入识别流程', async () => {
        resetOcrState();
        resetFakeDom(['ocrModal', 'toast']);
        __ocrTest.resetCachesForTest();
        __ocrTest.clearWorkerForTest();
        __ocrTest.clearEventsBoundForTest();
        S.open = false;
        S.srcCanvas = { width: 0, height: 0 } as HTMLCanvasElement;
        S.srcRgba = null;
        S.recursiveEnabled = false;
        S.tierMode = 'manual';
        S.tier = 'small';
        const imgEl = {
            id: 'img1', type: 'image', name: '选中图片', x: 0, y: 0, w: 200, h: 100,
            rotation: 0, skewX: 0, skewY: 0, pivotX: 0.5, pivotY: 0.5, zIndex: 1,
            image: { assetId: 'selAsset', originalAssetId: 'selAsset', crop: { x: 0.5, y: 0.5, w: 0.5, h: 0.5 } }
        };
        state.model.elements = [imgEl as never];
        state.assets = { selAsset: 'data:image/png;base64,SELECTED' };
        state.selection = ['img1'];
        const messages: Array<Record<string, unknown>> = [];
        class FlowWorker {
            onmessage: ((e: { data: unknown }) => void) | null = null;
            onerror: ((e: unknown) => void) | null = null;
            postMessage(msg: Record<string, unknown>): void {
                messages.push(msg);
                const send = (data: unknown): void => { queueMicrotask(() => this.onmessage?.({ data })); };
                switch (msg.type) {
                    case 'init': send({ type: 'ready' }); break;
                    case 'loadTier':
                        send({ type: 'tierReady', tier: msg.tier, dictLen: 100, backend: { det: 'wasm', rec: 'wasm', gpuAdapter: false, forceWasm: false } });
                        break;
                    case 'detect':
                        send({ type: 'detDone', reqId: msg.reqId, probMap: new Float32Array(4), padW: 2, padH: 2, resizeW: 2, resizeH: 2, scaleX: 1, scaleY: 1, boxes: [], funnel: { cc: 0, sizeOk: 0, scoreOk: 0, final: 0 }, tiles: 1, boostCount: 0 });
                        break;
                    case 'recognize': send({ type: 'recDone', reqId: msg.reqId, items: [] }); break;
                    case 'repost': send({ type: 'repostDone', reqId: msg.reqId, boxes: [], funnel: { cc: 0, sizeOk: 0, scoreOk: 0, final: 0 } }); break;
                    case 'release': send({ type: 'released', backend: { det: 'wasm', rec: 'wasm', gpuAdapter: false, forceWasm: false } }); break;
                    case 'getCrop': send({ type: 'cropDone', reqId: msg.reqId, rgba: new Uint8ClampedArray(4), width: 1, height: 1 }); break;
                }
            }
        }
        const g = globalThis as { Worker?: unknown; fetch?: typeof fetch; Image?: unknown };
        const origWorker = g.Worker;
        const origFetch = globalThis.fetch;
        const origImage = g.Image;
        const origCreate = document.createElement;
        const fetchMock = (async (input: RequestInfo | URL, init?: RequestInit) => {
            const url = String(input);
            if (url.endsWith('/index.json') || url.endsWith('.manifest.json')) {
                return new Response('', { status: 404, headers: { 'content-type': 'text/html' } });
            }
            if (init?.method === 'HEAD') {
                return new Response(null, { status: 200, headers: { 'content-type': 'application/octet-stream', 'content-length': '4096' } });
            }
            if (url.endsWith('.txt')) return new Response('字'.repeat(200), { status: 200, headers: { 'content-type': 'text/plain' } });
            const bytes = new Uint8Array(2048).fill(1);
            return new Response(bytes, { status: 200, headers: { 'content-type': 'application/octet-stream', 'content-length': String(bytes.byteLength) } });
        }) as typeof fetch;
        g.Worker = FlowWorker;
        globalThis.fetch = fetchMock;
        g.Image = class {
            naturalWidth = 200;
            naturalHeight = 100;
            onload: (() => void) | null = null;
            onerror: (() => void) | null = null;
            set src(_v: string) { queueMicrotask(() => this.onload?.()); }
        };
        (document as unknown as { createElement: typeof document.createElement }).createElement = ((tag: string) => {
            const el = origCreate.call(document, tag) as FakeElement;
            if (String(tag).toLowerCase() === 'canvas') {
                el.getContext = () => ({
                    canvas: el,
                    getImageData: () => ({ data: new Uint8ClampedArray(Math.max(1, el.width * el.height * 4)).fill(255) }),
                    createImageData: (cw: number, ch: number) => ({ data: new Uint8ClampedArray(cw * ch * 4), width: cw, height: ch }),
                    putImageData() {}, drawImage() {}, clearRect() {}, fillRect() {}, beginPath() {}, moveTo() {}, lineTo() {},
                    stroke() {}, fill() {}, save() {}, restore() {}, fillText() {}, measureText: () => ({ width: 10 }),
                    setLineDash() {}, strokeRect() {}, closePath() {}, arc() {}, rect() {}, clip() {}, translate() {}, scale() {}, rotate() {}
                });
            }
            return el;
        }) as typeof document.createElement;
        (document as unknown as { baseURI: string }).baseURI = 'http://localhost/';
        try {
            await ocrMod.loadOcrFromSelectedImage();
        } finally {
            g.Worker = origWorker;
            globalThis.fetch = origFetch;
            g.Image = origImage;
            (document as unknown as { createElement: typeof document.createElement }).createElement = origCreate;
            __ocrTest.clearWorkerForTest();
        }
        expect(document.getElementById('ocrModal')!.style.display).toBe('flex');
        const detect = messages.find(m => m.type === 'detect');
        expect(detect).toBeTruthy();
        // crop 0.5 区域 → 100×50，而非默认样张 760×540
        expect(detect!.width).toBe(100);
        expect(detect!.height).toBe(50);
        expect(S.sourceElId).toBe('img1');
        expect(S.sampleId).toBe('');
        expect(messages.some(m => m.type === 'detect' && m.width === 760)).toBe(false);
    });
});


