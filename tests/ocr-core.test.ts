import { describe, expect, it } from 'vitest';
import '../src/state';
import {
    bucketSize, computeDetResize, computeInverseHomography, convexHull, CTC_CLASSES, ctcDecodeReal,
    dbPostProcess, DET_BUCKET_SIZES, REC_WIDTH_BUCKETS, recBucketWidth,
    isSoftwareWebGpuAdapter, shouldAcceptWebGpuAdapter,
    clusterIntoLines, detectColumnsXYCut, DICT_LEN, eraseTextRegions, extractEntities,
    minAreaRect, polygonArea, postProcessOcr, sampleTextStyle, unclipPolygon,
    DEFAULT_DET_PARAMS, DEFAULT_POST_PARAMS, mapBoostBoxesToOrig, prepareBottomTinyBoostRoi,
    tinyBoostDetParams, warpPerspectiveBilinearPixels, clusterCoords1D, detectTableGridLinesPixels,
    recognizeTableStructure, classifyDocumentScene, SCENE_META, buildHybridDocument,
    buildRecBatchTensor, analyzeImageComplexityPixels, groupRecBatches, buildDetTensorCHW,
    buildRecTensorCHW, pointInQuad, clusterBoxesToParagraphs, findBottomUncoveredInk,
    boxScoreFast, connectedComponents8, preClassifyImagePixels
} from '../src/ocr-core';
import type { OcrBox, OcrChar, OcrPostResult, OcrRecItem, Pair, Quad } from '../src/ocr-core';
import { cadAnnotationHitCount } from '../src/ocr-cad-core';

function makeLogits(T: number, C: number, seq: number[]): Float32Array {
    const out = new Float32Array(T * C);
    for (let t = 0; t < T; t++) {
        out.fill(-8, t * C, (t + 1) * C);
        const idx = seq[t] ?? 0;
        out[t * C + idx] = 8;
    }
    return out;
}

function makeItem(id: number, rx0: number, ry0: number, rx1: number, ry1: number, text: string): OcrRecItem {
    const quad: Quad = [[rx0, ry0], [rx1, ry0], [rx1, ry1], [rx0, ry1]];
    return {
        id, rawQuad: quad, unclipQuad: quad, area: (rx1 - rx0) * (ry1 - ry0),
        w: rx1 - rx0, h: ry1 - ry0, angle: 0, detScore: 0.95, recW: 64, T: 8,
        rotated: false, cropRgba: new Uint8ClampedArray(64 * 48 * 4), cropW: 64, cropH: 48,
        text, score: 0.95, geoScore: 0.95, chars: [], dropped: false, normText: text,
        rx0, ry0, rx1, ry1, rectW: rx1 - rx0, rectH: ry1 - ry0,
        rcx: (rx0 + rx1) / 2, rcy: (ry0 + ry1) / 2
    };
}

describe('ocr-core pure algorithms (DOM-free)', () => {
    it('computeDetResize aligns to multiple of 32 and pads', () => {
        const r = computeDetResize(1000, 700, 960);
        expect(r.resizeW).toBe(960);
        expect(r.resizeH).toBe(672);
        expect(r.padW).toBe(960); // 960 / 32 = 30
        expect(r.padH).toBe(672); // 672 / 32 = 21
        expect(r.padW % 32).toBe(0);
        expect(r.padH % 32).toBe(0);
        expect(r.scaleX).toBeCloseTo(1000 / 960, 6);
        expect(r.scaleY).toBeCloseTo(700 / 672, 6);
        const s = computeDetResize(100, 50, 960);
        expect(s.padW).toBe(128);
        expect(s.padH).toBe(64);
    });

    it('convexHull / minAreaRect / unclipPolygon handle rotated rectangles', () => {
        const pts: Pair[] = [[10, 10], [110, 10], [110, 30], [10, 30], [50, 20], [60, 15]];
        const hull = convexHull(pts);
        expect(hull.length).toBe(4);
        const rect = minAreaRect(hull);
        expect(rect.width).toBeCloseTo(100, 2);
        expect(rect.height).toBeCloseTo(20, 2);
        expect(rect.area).toBeCloseTo(2000, 1);
        const un = unclipPolygon(rect.quad, 1.5);
        expect(polygonArea(un)).toBeGreaterThan(polygonArea(rect.quad));
        // 结果仍为顺时针 4 点
        expect(un.length).toBe(4);
    });

    it('computeInverseHomography maps destination corners to source quad', () => {
        const quad: Quad = [[10, 20], [110, 25], [105, 65], [5, 60]];
        const H = computeInverseHomography(100, 40, quad);
        const map = (x: number, y: number): Pair => {
            const d = H[6] * x + H[7] * y + H[8];
            return [(H[0] * x + H[1] * y + H[2]) / d, (H[3] * x + H[4] * y + H[5]) / d];
        };
        expect(map(0, 0)[0]).toBeCloseTo(10, 4);
        expect(map(0, 0)[1]).toBeCloseTo(20, 4);
        expect(map(100, 0)[0]).toBeCloseTo(110, 4);
        expect(map(100, 40)[1]).toBeCloseTo(65, 4);
        expect(map(0, 40)[0]).toBeCloseTo(5, 4);
    });

    it('CTC greedy & prefix beam respect blank=0, dict=1..18708, space=18709', () => {
        expect(DICT_LEN).toBe(18708);
        expect(CTC_CLASSES).toBe(18710);
        const dict = Array.from({ length: DICT_LEN }, (_, i) => String.fromCharCode(0x4e00 + i));
        const seq = [0, 1, 1, 0, 18709, 0, 18708, 0];
        const logits = makeLogits(seq.length, CTC_CLASSES, seq);
        const expected = dict[0] + ' ' + dict[DICT_LEN - 1];
        const greedy = ctcDecodeReal(logits, seq.length, CTC_CLASSES, dict, 'greedy');
        expect(greedy.text).toBe(expected);
        expect(greedy.score).toBeGreaterThan(0.99);
        expect(greedy.chars.map(c => c.ch).join('')).toBe(expected);
        for (const mode of ['beam3', 'beam5'] as const) {
            const beam = ctcDecodeReal(logits, seq.length, CTC_CLASSES, dict, mode);
            expect(beam.text).toBe(expected);
            expect(beam.score).toBeGreaterThan(0.9);
        }
    });

    it('detectColumnsXYCut finds vertical gutter between two columns', () => {
        const items: OcrRecItem[] = [];
        for (let row = 0; row < 4; row++) {
            items.push(makeItem(row * 2 + 1, 40, 100 + row * 30, 300, 122 + row * 30, `Left column line ${row}`));
            items.push(makeItem(row * 2 + 2, 500, 100 + row * 30, 760, 122 + row * 30, `Right column line ${row}`));
        }
        const res = detectColumnsXYCut(items, 800, 1.8);
        expect(res.dividers.length).toBe(1);
        expect(res.dividers[0]).toBeGreaterThan(300);
        expect(res.dividers[0]).toBeLessThan(500);
        expect(res.groups.length).toBe(2);
        expect(res.groups[0].map(i => i.text)).toEqual(['Left column line 0', 'Left column line 1', 'Left column line 2', 'Left column line 3']);
        expect(res.groups[1].map(i => i.text)).toEqual(['Right column line 0', 'Right column line 1', 'Right column line 2', 'Right column line 3']);
    });

    it('clusterIntoLines groups overlapping Y boxes sorted left to right', () => {
        const items = [
            makeItem(1, 200, 10, 260, 30, 'B'),
            makeItem(2, 20, 12, 100, 30, 'A'),
            makeItem(3, 20, 60, 100, 80, 'C')
        ];
        const lines = clusterIntoLines(items, 0.45);
        expect(lines.length).toBe(2);
        expect(lines[0].items.map(i => i.text)).toEqual(['A', 'B']);
        expect(lines[1].items.map(i => i.text)).toEqual(['C']);
    });

    it('extractEntities detects structured entities and redacts them', () => {
        const text = '联系邮箱 sample@example.invalid，电话 000-0000-0000，金额 ¥1,280.00，日期 2026-01-01，地址 https://example.invalid/verify';
        const { entities, redacted } = extractEntities(text);
        const types = entities.map(e => e.type);
        expect(types).toContain('EMAIL');
        expect(types).toContain('PHONE');
        expect(types).toContain('AMOUNT');
        expect(types).toContain('DATE');
        expect(types).toContain('URL');
        expect(redacted).not.toContain('sample@example.invalid');
        expect(redacted).not.toContain('000-0000-0000');
        expect(redacted).not.toContain('¥1,280.00');
        expect(redacted).toContain('[EMAIL_');
    });

    it('sampleTextStyle extracts dominant text color and surrounding background', () => {
        const sw = 60, sh = 30;
        const rgba = new Uint8ClampedArray(sw * sh * 4);
        for (let i = 0; i < sw * sh; i++) {
            rgba[i * 4] = 250; rgba[i * 4 + 1] = 250; rgba[i * 4 + 2] = 250; rgba[i * 4 + 3] = 255;
        }
        for (let y = 8; y < 22; y++) {
            for (let x = 12; x < 48; x++) {
                const i = (y * sw + x) * 4;
                rgba[i] = 16; rgba[i + 1] = 20; rgba[i + 2] = 30;
            }
        }
        const style = sampleTextStyle(rgba, sw, sh, [[12, 8], [48, 8], [48, 22], [12, 22]]);
        expect(style.bgColor).toBe('#fafafa');
        expect(style.textColor).toBe('#10141e');
        expect(style.fontWeight).toBe(700);
        expect(style.inkDensity).toBeGreaterThan(0.9);
        expect(style.fontSize).toBeGreaterThan(8);
    });

    it('eraseTextRegions fills text quad with sampled background', () => {
        const sw = 60, sh = 30;
        const rgba = new Uint8ClampedArray(sw * sh * 4);
        for (let i = 0; i < sw * sh; i++) {
            rgba[i * 4] = 240; rgba[i * 4 + 1] = 240; rgba[i * 4 + 2] = 240; rgba[i * 4 + 3] = 255;
        }
        for (let y = 10; y < 20; y++) for (let x = 15; x < 45; x++) {
            const i = (y * sw + x) * 4;
            rgba[i] = 0; rgba[i + 1] = 0; rgba[i + 2] = 0;
        }
        const out = eraseTextRegions(rgba, sw, sh, [[[15, 10], [45, 10], [45, 20], [15, 20]]]);
        const center = (15 * sw + 30) * 4;
        expect(out[center]).toBeGreaterThan(235);
        expect(out[center + 1]).toBeGreaterThan(235);
        expect(out[center + 2]).toBeGreaterThan(235);
    });

    it('bottom tiny-text boost ROI uses 2x upscale + white border and maps boxes back', () => {
        const sw = 400, sh = 200;
        const rgba = new Uint8ClampedArray(sw * sh * 4);
        rgba.fill(255);
        // faint gray footnote near bottom edge
        for (let y = 185; y < 198; y++) for (let x = 20; x < 380; x++) {
            const i = (y * sw + x) * 4;
            rgba[i] = 210; rgba[i + 1] = 210; rgba[i + 2] = 210; rgba[i + 3] = 255;
        }
        const roi = prepareBottomTinyBoostRoi(rgba, sw, sh);
        expect(roi).not.toBeNull();
        const r = roi!;
        expect(r.roiTop).toBe(176);
        expect(r.pad).toBe(16);
        expect(r.scale).toBeGreaterThanOrEqual(1.5);
        expect(r.width).toBe(Math.round(sw * r.scale) + 32);
        expect(r.height).toBe(Math.round(24 * r.scale) + 32);
        // white border
        expect(Array.from(r.rgba.slice(0, 4))).toEqual([255, 255, 255, 255]);
        // 对比度拉伸以 185 为轴：浅灰背景更白、较暗墨迹更深
        const tp = tinyBoostDetParams(DEFAULT_DET_PARAMS);
        expect(tp.min_size).toBe(3);
        expect(tp.thresh).toBeLessThan(DEFAULT_DET_PARAMS.thresh);
        expect(tp.box_thresh).toBeLessThan(DEFAULT_DET_PARAMS.box_thresh);
        expect(tp.unclip_ratio).toBeGreaterThanOrEqual(1.85);
        expect(tp.limit_side_len).toBeGreaterThanOrEqual(1600);
        const mapped = mapBoostBoxesToOrig([makeItem(1, 16, 16, 16 + 300 * r.scale, 16 + 10 * r.scale, 'footnote')], r);
        expect(mapped.length).toBe(1);
        expect(mapped[0].tinyBoosted).toBe(true);
        expect(mapped[0].unclipQuad[0][0]).toBeCloseTo(0, 1);
        expect(mapped[0].unclipQuad[0][1]).toBeCloseTo(176, 1);
        expect(mapped[0].w).toBeCloseTo(300, 1);
        // 过窄碎框被过滤
        expect(mapBoostBoxesToOrig([makeItem(2, 10, 10, 15, 20, 'x')], r).length).toBe(0);
    });

    it('warpPerspectiveBilinearPixels keeps 2400px width headroom for ultra-wide lines', () => {
        const sw = 2400, sh = 48;
        const rgba = new Uint8ClampedArray(sw * sh * 4);
        rgba.fill(255);
        const quad: Quad = [[0, 0], [2200, 0], [2200, 28], [0, 28]];
        const warp = warpPerspectiveBilinearPixels(rgba, sw, sh, quad);
        expect(warp.width).toBeGreaterThan(640);
        expect(warp.width).toBeLessThanOrEqual(2400);
        expect(warp.T).toBe(Math.floor((warp.width + 3) / 8));
    });

    it('warp reads only the quad ROI and preserves exact pixel content', () => {
        const sw = 720, sh = 580;
        const rgba = new Uint8ClampedArray(sw * sh * 4);
        rgba.fill(255);
        for (let y = 100; y < 140; y++) for (let x = 120; x < 300; x++) {
            const i = (y * sw + x) * 4;
            rgba[i] = 0; rgba[i + 1] = 0; rgba[i + 2] = 0; rgba[i + 3] = 255;
        }
        const quad: Quad = [[120, 100], [300, 100], [300, 140], [120, 140]];
        const warp = warpPerspectiveBilinearPixels(rgba, sw, sh, quad, 48, 2400, 1.5, 'auto');
        let dark = 0;
        for (let i = 0; i < warp.rgba.length; i += 4) if (warp.rgba[i] < 100) dark++;
        expect(dark).toBe(warp.width * warp.height);
    });

    it('vertical warp supports CCW/CW/180° directions and horizontal padding', () => {
        const sw = 100, sh = 160;
        const rgba = new Uint8ClampedArray(sw * sh * 4);
        rgba.fill(255);
        // vertical dark stripe near left edge of vertical quad
        for (let y = 20; y < 140; y++) for (let x = 30; x < 42; x++) {
            const i = (y * sw + x) * 4;
            rgba[i] = 0; rgba[i + 1] = 0; rgba[i + 2] = 0; rgba[i + 3] = 255;
        }
        const vertical: Quad = [[28, 10], [50, 10], [50, 150], [28, 150]];
        const ccw = warpPerspectiveBilinearPixels(rgba, sw, sh, vertical, 48, 2400, 1.5, 'auto');
        const cw = warpPerspectiveBilinearPixels(rgba, sw, sh, vertical, 48, 2400, 1.5, 'cw');
        expect(ccw.rotated).toBe(true);
        expect(ccw.orientLabel).toBe('ccw');
        expect(cw.orientLabel).toBe('cw');
        expect(ccw.width).toBeGreaterThan(48);
        expect(cw.width).toBe(ccw.width);
        // 双向输出确实不同（左右/上下方向相反）
        let diff = 0;
        for (let i = 0; i < ccw.rgba.length; i += 4) if (ccw.rgba[i] !== cw.rgba[i]) diff++;
        expect(diff).toBeGreaterThan(100);
        const none = warpPerspectiveBilinearPixels(rgba, sw, sh, vertical, 48, 2400, 1.5, 'none');
        expect(none.rotated).toBe(false);
        expect(none.orientLabel).toBe('normal');
        const horiz: Quad = [[10, 10], [90, 10], [90, 30], [10, 30]];
        const flipped = warpPerspectiveBilinearPixels(rgba, sw, sh, horiz, 48, 2400, 1.5, 'flip180');
        expect(flipped.orientLabel).toBe('flip180');
        expect(flipped.rotated).toBe(false);
    });

    it('detects bordered table grid and merges footer colSpan with CSV/Markdown output', () => {
        expect(clusterCoords1D([10, 12, 11, 50, 52, 49], 5)).toEqual([11, 50.333333333333336]);
        const sw = 820, sh = 520;
        const rgba = new Uint8ClampedArray(sw * sh * 4);
        rgba.fill(255);
        const dark = (x: number, y: number) => {
            const i = (y * sw + x) * 4;
            rgba[i] = 30; rgba[i + 1] = 40; rgba[i + 2] = 50; rgba[i + 3] = 255;
        };
        const rowYs = [108, 150, 198, 246, 294, 342, 390, 436];
        const colXs = [50, 120, 350, 470, 550, 655, 770];
        for (const y of rowYs) for (let x = 50; x <= 770; x++) dark(x, y);
        for (let ci = 0; ci < colXs.length; ci++) {
            const endY = (ci > 0 && ci < 5) ? 390 : 436;
            for (let y = 108; y <= endY; y++) dark(colXs[ci], y);
        }
        const lines = detectTableGridLinesPixels(rgba, sw, sh);
        expect(lines.hLines.length).toBeGreaterThanOrEqual(7);
        expect(lines.vLines.length).toBeGreaterThanOrEqual(6);
        const cellItem = (origIdx: number, cx: number, cy: number, text: string): OcrRecItem => {
            const it = makeItem(origIdx + 1, cx - 20, cy - 8, cx + 20, cy + 8, text);
            it.normText = text; it.origIdx = origIdx; return it;
        };
        const items = [
            cellItem(0, 85, 129, '序号'), cellItem(1, 235, 129, '名称'), cellItem(2, 620, 129, '金额'),
            cellItem(3, 85, 174, '01'), cellItem(4, 235, 174, '设备A'), cellItem(5, 620, 174, '¥100.00'),
            cellItem(6, 235, 413, '合计金额'), cellItem(7, 710, 413, '¥100.00')
        ];
        const table = recognizeTableStructure(rgba, sw, sh, items);
        expect(table).not.toBeNull();
        const t = table!;
        expect(t.method).toBe('bordered');
        expect(t.csvText.startsWith('\uFEFF')).toBe(true);
        expect(t.csvText).toContain('¥100.00');
        expect(t.mdTable).toContain('| --- |');
        expect(t.mdTable).toContain('| 合计金额');
        const footer = t.matrix[t.nRows - 1];
        expect(footer[0].colSpan).toBe(t.nCols - 1);
        expect(footer.slice(1, -1).every(c => c.hidden)).toBe(true);
    });

    it('falls back to projection-based borderless table detection', () => {
        const items: OcrRecItem[] = [];
        const make = (idx: number, x0: number, y0: number, text: string): OcrRecItem => {
            const it = makeItem(idx + 1, x0, y0, x0 + 60, y0 + 18, text);
            it.normText = text; it.origIdx = idx; return it;
        };
        for (let r = 0; r < 3; r++) {
            items.push(make(items.length, 30, 40 + r * 40, `A${r}`));
            items.push(make(items.length, 160, 40 + r * 40, `B${r}`));
        }
        const table = recognizeTableStructure(undefined, 400, 220, items);
        expect(table).not.toBeNull();
        expect(table!.method).toBe('borderless');
        expect(table!.nCols).toBeGreaterThanOrEqual(2);
        expect(table!.csvText).toContain('"A0"');
    });

    it('postProcessOcr produces reading order, paragraphs and JSON', () => {
        const items = [
            makeItem(1, 40, 20, 160, 42, 'Hello'),
            makeItem(2, 170, 20, 280, 42, 'World'),
            makeItem(3, 40, 80, 160, 102, 'Second line')
        ];
        const post = postProcessOcr(items, 800, 200, DEFAULT_POST_PARAMS, 'small');
        expect(post.orderedItems.length).toBe(3);
        expect(post.plainText).toContain('Hello');
        expect(post.plainText).toContain('World');
        expect(post.jsonText).toContain('PP-OCRv6_small');
        expect(post.paragraphs.length).toBeGreaterThan(0);
    });

    it('buildHybridDocument merges free text above/below a table in Y reading order', () => {
        const table: NonNullable<ReturnType<typeof recognizeTableStructure>> = {
            method: 'bordered', nRows: 3, nCols: 2, rowYs: [100, 140, 180, 220], colXs: [50, 250, 450],
            matrix: [], csvText: '', mdTable: '| A | B |\n| --- | --- |\n| 1 | 2 |', filledCount: 4
        };
        const title = makeItem(1, 50, 20, 300, 45, '示例表格标题');
        const note = makeItem(2, 50, 250, 300, 272, '备注: 已脱敏');
        const orderedItems = [title, note];
        const lines = [
            { groupIndex: 0, isNewPara: false, isNewCol: false, colLabel: '', entries: [{ id: 1, origIdx: 0, order: 1, text: '示例表格标题', score: 0.95, dropped: false }] },
            { groupIndex: 0, isNewPara: true, isNewCol: false, colLabel: '', entries: [{ id: 2, origIdx: 1, order: 2, text: '备注: 已脱敏', score: 0.95, dropped: false }] }
        ];
        const hybrid = buildHybridDocument(lines, table, orderedItems);
        expect(hybrid.blocks.map(b => b.type)).toEqual(['text', 'table', 'text']);
        expect(hybrid.markdown.startsWith('示例表格标题')).toBe(true);
        expect(hybrid.markdown).toContain('| A | B |');
        expect(hybrid.markdown.trim().endsWith('备注: 已脱敏')).toBe(true);
        const noTable = buildHybridDocument(lines, null, orderedItems);
        expect(noTable.blocks.map(b => b.type)).toEqual(['text']);
        expect(noTable.markdown).toContain('示例表格标题');
    });

    it('classifyDocumentScene routes table, receipt, twocol, skew, industrial and longpage presets', () => {
        const white = (w: number, h: number): Uint8ClampedArray => {
            const a = new Uint8ClampedArray(w * h * 4);
            a.fill(255);
            return a;
        };
        const green = (w: number, h: number): Uint8ClampedArray => {
            const a = new Uint8ClampedArray(w * h * 4);
            for (let i = 0; i < a.length; i += 4) { a[i] = 20; a[i + 1] = 83; a[i + 2] = 45; a[i + 3] = 255; }
            return a;
        };
        const basePost = (): OcrPostResult => postProcessOcr([], 800, 600, DEFAULT_POST_PARAMS, 'small');
        const withFields = (o: Partial<OcrPostResult>): OcrPostResult => ({ ...basePost(), ...o });

        const table = classifyDocumentScene(white(800, 600), 800, 600, withFields({
            tableResult: { method: 'bordered', nRows: 7, nCols: 6, rowYs: [], colXs: [], matrix: [], csvText: '', mdTable: '', filledCount: 20 }
        }));
        expect(table.id).toBe('table');
        expect(SCENE_META[table.id].outTab).toBe('table');
        expect(SCENE_META[table.id].showTable).toBe(true);

        const receipt = classifyDocumentScene(white(720, 580), 720, 580, withFields({
            plainText: '发票 合计 金额 ¥100.00 开票 购买方',
            entities: [{ type: 'AMOUNT', value: '¥100.00', tag: '[AMOUNT_0]' }]
        }));
        expect(receipt.id).toBe('receipt');
        expect(SCENE_META[receipt.id].quickMode).toBe('list');

        const twocol = classifyDocumentScene(white(800, 600), 800, 600, withFields({
            colDividers: [400], plainText: 'arxiv abstract architecture post-processing'
        }));
        expect(twocol.id).toBe('twocol');
        expect(SCENE_META[twocol.id].outTab).toBe('md');
        expect(SCENE_META[twocol.id].quickMode).toBe('full');

        const skew = classifyDocumentScene(white(600, 400), 600, 400, withFields({ skewDeg: 8.5 }));
        expect(skew.id).toBe('skew');

        const industrial = classifyDocumentScene(green(760, 480), 760, 480, withFields({
            plainText: 'MODEL: V6-EDGE-960M LOT: TEST-0001 QC-PASS'
        }));
        expect(industrial.id).toBe('industrial');

        const longpage = classifyDocumentScene(white(600, 1600), 600, 1600, withFields({ plainText: '普通文本内容' }));
        expect(longpage.id).toBe('longpage');
        expect(SCENE_META[longpage.id].quickMode).toBe('full');

        const general = classifyDocumentScene(white(800, 600), 800, 600, withFields({ plainText: '普通文本内容' }));
        expect(general.id).toBe('general');
        expect(general.conf).toBeGreaterThanOrEqual(0.45);
        expect([SCENE_META.table.label, SCENE_META.receipt.label, SCENE_META.twocol.label,
            SCENE_META.skew.label, SCENE_META.industrial.label]).toEqual(
            ['表格报表', '商业发票', '双栏论文', '倾斜名片', '工业 PCB']);
    });
});

describe('WebGPU 离散尺寸分桶（零精度损失）', () => {
    it('det 分桶对齐到固定档位，scaleX/scaleY 与未分桶严格一致', () => {
        const plain = computeDetResize(1000, 700, 960);
        const bucket = computeDetResize(1000, 700, 960, true);
        expect(bucket.resizeW).toBe(plain.resizeW);
        expect(bucket.resizeH).toBe(plain.resizeH);
        expect(bucket.scaleX).toBe(plain.scaleX);
        expect(bucket.scaleY).toBe(plain.scaleY);
        expect(DET_BUCKET_SIZES).toContain(bucket.padW);
        expect(DET_BUCKET_SIZES).toContain(bucket.padH);
        expect(bucket.padW).toBeGreaterThanOrEqual(bucket.resizeW);
        expect(bucket.padH).toBeGreaterThanOrEqual(bucket.resizeH);
        const isBucket = (v: number): boolean => (DET_BUCKET_SIZES as readonly number[]).includes(v) || v % 64 === 0;
        for (const [w, h] of [[1280, 720], [800, 600], [1920, 1080], [300, 2000]]) {
            const r = computeDetResize(w, h, 960, true);
            expect(isBucket(r.padW)).toBe(true);
            expect(isBucket(r.padH)).toBe(true);
            expect(r.padW).toBeGreaterThanOrEqual(r.resizeW);
            expect(r.padH).toBeGreaterThanOrEqual(r.resizeH);
        }
    });

    it('分桶补白后 dbPostProcess 坐标还原与未分桶完全一致（0 误差）', () => {
        const origW = 1000, origH = 700, limit = 960;
        const plain = computeDetResize(origW, origH, limit, false);
        const bucket = computeDetResize(origW, origH, limit, true);
        const probA = new Float32Array(plain.padW * plain.padH);
        const probB = new Float32Array(bucket.padW * bucket.padH);
        for (let y = 30; y < 50; y++) {
            for (let x = 20; x < 120; x++) {
                probA[y * plain.padW + x] = 1;
                probB[y * bucket.padW + x] = 1;
            }
        }
        const resA = dbPostProcess(probA, plain.padW, plain.padH, DEFAULT_DET_PARAMS, plain.scaleX, plain.scaleY, origW);
        const resB = dbPostProcess(probB, bucket.padW, bucket.padH, DEFAULT_DET_PARAMS, bucket.scaleX, bucket.scaleY, origW);
        expect(resB.boxes.length).toBe(resA.boxes.length);
        expect(resB.boxes.length).toBeGreaterThan(0);
        for (let i = 0; i < resA.boxes.length; i++) {
            expect(resB.boxes[i].rawQuad).toEqual(resA.boxes[i].rawQuad);
            expect(resB.boxes[i].unclipQuad).toEqual(resA.boxes[i].unclipQuad);
        }
    });

    it('rec 宽度分桶组批与右侧白色 padding 行为正确', () => {
        expect(recBucketWidth(50)).toBe(64);
        expect(recBucketWidth(130)).toBe(192);
        expect(recBucketWidth(2400)).toBe(2400);
        expect(bucketSize(2500, REC_WIDTH_BUCKETS, 64)).toBe(2560);
        const widths = [60, 70, 65, 80, 130, 190, 900, 950];
        const batches = groupRecBatches(widths.map(width => ({ width })), true);
        const flat = batches.flat();
        expect(flat.length).toBe(widths.length);
        expect(new Set(flat).size).toBe(widths.length);
        for (const batch of batches) {
            expect(new Set(batch.map(i => recBucketWidth(widths[i]))).size).toBe(1);
        }
        const a = new Float32Array(3 * 2 * 2).fill(0.25);
        const padded = buildRecBatchTensor([{ chw: a, width: 2 }], 2, 64);
        expect(padded.w).toBe(64);
        expect(padded.data.length).toBe(3 * 2 * 64);
        for (let c = 0; c < 3; c++) {
            for (let r = 0; r < 2; r++) {
                expect(padded.data[c * 128 + r * 64]).toBeCloseTo(0.25);
                expect(padded.data[c * 128 + r * 64 + 1]).toBeCloseTo(0.25);
                expect(padded.data[c * 128 + r * 64 + 2]).toBe(1);
                expect(padded.data[c * 128 + r * 64 + 63]).toBe(1);
            }
        }
    });
});

describe('WebGPU 硬件适配器过滤（拒绝软件模拟）', () => {
    it('拒绝 fallback 与 SwiftShader / WARP / llvmpipe 等软件适配器，接受真实硬件', () => {
        expect(shouldAcceptWebGpuAdapter(null)).toBe(false);
        expect(shouldAcceptWebGpuAdapter({ isFallbackAdapter: true, info: { vendor: 'nvidia' } })).toBe(false);
        expect(isSoftwareWebGpuAdapter({
            vendor: 'google', architecture: 'swiftshader', description: 'SwiftShader Device (Subzero)', device: ''
        })).toBe(true);
        expect(isSoftwareWebGpuAdapter({ vendor: 'microsoft', description: 'Microsoft Basic Render Driver (WARP)' })).toBe(true);
        expect(isSoftwareWebGpuAdapter({ description: 'llvmpipe (LLVM 15.0.7)' })).toBe(true);
        expect(isSoftwareWebGpuAdapter({ device: 'Virtual CPU Render' })).toBe(true);
        expect(shouldAcceptWebGpuAdapter({ info: { description: 'SwiftShader Device' } })).toBe(false);
        expect(shouldAcceptWebGpuAdapter({
            info: { vendor: 'nvidia', architecture: 'ada', description: 'NVIDIA GeForce RTX 4080', device: 'gpu' }
        })).toBe(true);
        expect(shouldAcceptWebGpuAdapter({ info: { vendor: 'intel', description: 'Intel(R) Iris(R) Xe Graphics' } })).toBe(true);
        expect(isSoftwareWebGpuAdapter(null)).toBe(false);
    });
});

describe('OCR 批量识别与智能档位速度优化', () => {
    it('buildRecBatchTensor 正确拼接变长 CHW 行并以白色补齐', () => {
        const a = new Float32Array(3 * 2 * 2);
        const b = new Float32Array(3 * 2 * 4);
        a.fill(0.25); b.fill(-0.5);
        const batch = buildRecBatchTensor([{ chw: a, width: 2 }, { chw: b, width: 4 }], 2);
        expect(batch.n).toBe(2);
        expect(batch.h).toBe(2);
        expect(batch.w).toBe(4);
        expect(batch.data.length).toBe(2 * 3 * 2 * 4);
        // 第 1 行占前 2 列，后 2 列为白色补齐（1）
        for (let c = 0; c < 3; c++) {
            for (let r = 0; r < 2; r++) {
                expect(batch.data[c * 8 + r * 4]).toBeCloseTo(0.25);
                expect(batch.data[c * 8 + r * 4 + 1]).toBeCloseTo(0.25);
                expect(batch.data[c * 8 + r * 4 + 2]).toBe(1);
                expect(batch.data[c * 8 + r * 4 + 3]).toBe(1);
                expect(batch.data[24 + c * 8 + r * 4 + 3]).toBeCloseTo(-0.5);
            }
        }
    });

    it('普通尺寸图像不再误判为 Medium 档', () => {
        const white = (w: number, h: number) => new Uint8ClampedArray(w * h * 4).fill(255);
        expect(analyzeImageComplexityPixels(white(760, 540), 760, 540).tier).toBe('tiny');
        expect(analyzeImageComplexityPixels(white(2000, 1500), 2000, 1500).tier).toBe('medium');
    });
});

describe('全链路性能优化的精度等价性', () => {
    it('宽/窄混合行分桶排序后不混批且可完整还原原始顺序', () => {
        const widths = [60, 70, 65, 80, 72, 900, 950, 58, 62, 88, 76, 68, 910, 64, 74, 82];
        const items = widths.map(width => ({ width }));
        const batches = groupRecBatches(items);
        const flat = batches.flat();
        expect(flat.length).toBe(widths.length);
        expect(new Set(flat).size).toBe(widths.length);
        for (const batch of batches) {
            const ws = batch.map(i => widths[i]);
            expect(ws.length).toBeLessThanOrEqual(12);
            expect(Math.max(...ws)).toBeLessThanOrEqual(Math.min(...ws) * 1.5);
            expect(Math.max(...ws) * ws.length).toBeLessThanOrEqual(48 * 3200);
        }
        // 宽行（>=900）单独成批，不与窄行混批
        expect(batches.some(b => b.every(i => widths[i] >= 900))).toBe(true);
        // 按原序写回
        const decoded = new Array<string>(widths.length);
        batches.forEach(batch => batch.forEach((i, j) => { decoded[i] = `w${widths[i]}-${j}`; }));
        expect(decoded.every(Boolean)).toBe(true);
    });

    it('CTC greedy 零分配 argmax 与原生 topK 排序结果 100% 一致（概率与 logits）', () => {
        const dict = ['A', 'B', '中', '文'];
        const C = dict.length + 2;
        const T = 14;
        const refProbsAt = (logits: Float32Array | number[], offset: number, probNormalized: boolean): [number, number] => {
            if (probNormalized) {
                let best = 0, bp = logits[offset];
                for (let c = 1; c < C; c++) if (logits[offset + c] > bp) { bp = logits[offset + c]; best = c; }
                return [best, bp];
            }
            let maxV = -Infinity;
            for (let c = 0; c < C; c++) if (logits[offset + c] > maxV) maxV = logits[offset + c];
            let expSum = 0;
            for (let c = 0; c < C; c++) expSum += Math.exp(logits[offset + c] - maxV);
            let best = 0, bp = -1;
            for (let c = 0; c < C; c++) {
                const pr = Math.exp(logits[offset + c] - maxV) / (expSum || 1);
                if (pr > bp) { bp = pr; best = c; }
            }
            return [best, bp];
        };
        const refDecode = (logits: Float32Array): ReturnType<typeof ctcDecodeReal> => {
            let probNormalized = true;
            for (let t = 0; t < Math.min(T, 3); t++) {
                let sum = 0;
                for (let c = 0; c < C; c++) {
                    const v = logits[t * C + c];
                    if (!Number.isFinite(v) || v < 0 || v > 1.0001) { probNormalized = false; break; }
                    sum += v;
                }
                if (!probNormalized || Math.abs(sum - 1) > 0.05) { probNormalized = false; break; }
            }
            let prev = -1;
            const chars: OcrChar[] = [];
            let sumP = 0, logSum = 0;
            for (let t = 0; t < T; t++) {
                const [maxIdx, prob] = refProbsAt(logits, t * C, probNormalized);
                if (maxIdx !== 0 && maxIdx !== prev) {
                    const ch = maxIdx === C - 1 ? ' ' : (dict[maxIdx - 1] ?? '');
                    if (ch !== '') { chars.push({ ch, t, prob }); sumP += prob; logSum += Math.log(Math.max(prob, 1e-7)); }
                }
                prev = maxIdx;
            }
            const n = chars.length;
            return { text: chars.map(c => c.ch).join(''), score: n > 0 ? sumP / n : 0, geoScore: n > 0 ? Math.exp(logSum / n) : 0, chars };
        };
        // 构造含 blank、重复字符、非 blank 的帧序列
        const raw = new Float32Array(T * C);
        const pattern = [0, 1, 1, 3, 0, 4, 2, 2, 0, 5, 3, 0, 1, 0];
        for (let t = 0; t < T; t++) {
            for (let c = 0; c < C; c++) raw[t * C + c] = c === pattern[t] ? 4.2 + (t % 3) * 0.1 : (c * 0.13 + t * 0.02);
        }
        const normalized = new Float32Array(T * C);
        for (let t = 0; t < T; t++) {
            let maxV = -Infinity, sum = 0;
            for (let c = 0; c < C; c++) { maxV = Math.max(maxV, raw[t * C + c]); }
            for (let c = 0; c < C; c++) { normalized[t * C + c] = Math.exp(raw[t * C + c] - maxV); sum += normalized[t * C + c]; }
            for (let c = 0; c < C; c++) normalized[t * C + c] /= sum;
        }
        for (const data of [raw, normalized]) {
            const got = ctcDecodeReal(data, T, C, dict, 'greedy');
            const exp = refDecode(data);
            expect(got.text).toBe(exp.text);
            expect(got.score).toBeCloseTo(exp.score, 12);
            expect(got.geoScore).toBeCloseTo(exp.geoScore, 12);
            expect(got.chars.map(c => `${c.ch}@${c.t}`)).toEqual(exp.chars.map(c => `${c.ch}@${c.t}`));
            got.chars.forEach((c, i) => expect(c.prob).toBeCloseTo(exp.chars[i].prob, 12));
        }
    });

    it('CHW 归一化 LUT 与原始逐像素公式误差 <= 1e-5', () => {
        const rgba = new Uint8ClampedArray(16 * 12 * 4);
        for (let i = 0; i < rgba.length; i++) rgba[i] = (i * 37 + 13) % 256;
        const rec = buildRecTensorCHW(rgba, 16, 12);
        const hw = 16 * 12;
        for (let i = 0; i < hw; i++) {
            expect(Math.abs(rec[i] - (rgba[i * 4 + 2] / 255 - 0.5) / 0.5)).toBeLessThanOrEqual(1e-5);
            expect(Math.abs(rec[hw + i] - (rgba[i * 4 + 1] / 255 - 0.5) / 0.5)).toBeLessThanOrEqual(1e-5);
            expect(Math.abs(rec[2 * hw + i] - (rgba[i * 4] / 255 - 0.5) / 0.5)).toBeLessThanOrEqual(1e-5);
        }
        const det = buildDetTensorCHW(rgba, 16, 12, 32, 32, 16, 12);
        const mean = [0.485, 0.456, 0.406], std = [0.229, 0.224, 0.225];
        let maxErr = 0;
        for (let y = 0; y < 32; y++) {
            for (let x = 0; x < 32; x++) {
                const di = y * 32 + x;
                const outside = x >= 16 || y >= 12;
                const si = (Math.min(11, y) * 16 + Math.min(15, x)) * 4;
                const vals = [
                    ((outside ? 1 : rgba[si + 2] / 255) - mean[0]) / std[0],
                    ((outside ? 1 : rgba[si + 1] / 255) - mean[1]) / std[1],
                    ((outside ? 1 : rgba[si] / 255) - mean[2]) / std[2]
                ];
                maxErr = Math.max(maxErr,
                    Math.abs(det[di] - vals[0]), Math.abs(det[1024 + di] - vals[1]), Math.abs(det[2048 + di] - vals[2]));
            }
        }
        expect(maxErr).toBeLessThanOrEqual(1e-5);
    });

    it('直方图中位数与原排序中位数无偏差（<= 1 色阶），且复用 post 不再二次计算', () => {
        const w = 40, h = 30;
        const rgba = new Uint8ClampedArray(w * h * 4);
        for (let i = 0; i < w * h; i++) {
            const v = (i * 17) % 256;
            rgba[i * 4] = v; rgba[i * 4 + 1] = 255 - v; rgba[i * 4 + 2] = (i * 7) % 256; rgba[i * 4 + 3] = 255;
        }
        const quad: Quad = [[5, 5], [35, 5], [35, 25], [5, 25]];
        const style = sampleTextStyle(rgba, w, h, quad);
        const bgVals: number[] = [];
        for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
                const i = (y * w + x) * 4;
                if (pointInQuad(x, y, quad)) continue;
                bgVals.push(rgba[i]);
            }
        }
        const naiveMedian = (arr: number[]): number => arr.slice().sort((a, b) => a - b)[Math.floor(arr.length / 2)];
        const expBg = naiveMedian(bgVals);
        expect(parseInt(style.bgColor.slice(1, 3), 16)).toBeLessThanOrEqual(expBg + 1);
        expect(parseInt(style.bgColor.slice(1, 3), 16)).toBeGreaterThanOrEqual(expBg - 1);
        // 传入 postOverride 时直接复用，不按 pp 重算
        const item = {
            id: 1, text: 'ＡＢ', score: 0.9, geoScore: 0.9, angle: 0,
            unclipQuad: quad, rawQuad: quad, w: 30, h: 20, area: 600, detScore: 0.9,
            recW: 30, T: 4, rotated: false, cropRgba: new Uint8ClampedArray(4), cropW: 1, cropH: 1,
            chars: [], dropped: false
        } as unknown as OcrRecItem;
        const pp: OcrPostParams = { ...DEFAULT_POST_PARAMS, norm_fullwidth: true };
        const postNoNorm = postProcessOcr([item], w, h, { ...pp, norm_fullwidth: false }, 'small', true);
        const paras = clusterBoxesToParagraphs([item], w, h, pp, undefined, postNoNorm);
        expect(paras[0].text).toContain('ＡＢ'); // 若重算 postProcessOcr 会变成半角 AB
    });

    it('tiny_boost 空白底部跳过与轴对齐快速评分等价', () => {
        const w = 200, h = 200;
        const blank = new Uint8ClampedArray(w * h * 4).fill(255);
        expect(findBottomUncoveredInk(blank, w, h, [])).toBeNull();
        // 底部放黑色墨迹，且未被首轮框覆盖
        const ink = new Uint8ClampedArray(blank);
        for (let y = 182; y < 190; y++) for (let x = 40; x < 120; x++) {
            const i = (y * w + x) * 4;
            ink[i] = ink[i + 1] = ink[i + 2] = 0;
        }
        const bounds = findBottomUncoveredInk(ink, w, h, []);
        expect(bounds).not.toBeNull();
        expect(bounds!.x0).toBeLessThanOrEqual(40);
        expect(bounds!.x1).toBeGreaterThanOrEqual(120);
        // 用首轮框覆盖墨迹后应跳过
        const coverBox = {
            unclipQuad: [[36, 178], [124, 178], [124, 194], [36, 194]]
        } as OcrBox;
        expect(findBottomUncoveredInk(ink, w, h, [coverBox])).toBeNull();
        // 轴对齐框快速扫描线与 pointInQuad 参考实现一致
        const prob = new Float32Array(10 * 10);
        for (let i = 0; i < prob.length; i++) prob[i] = (i * 13) % 17 / 17;
        const quad: Quad = [[2, 3], [8, 3], [8, 6], [2, 6]];
        let sum = 0, count = 0;
        for (let y = 3; y <= 6; y++) for (let x = 2; x <= 8; x++) { sum += prob[y * 10 + x]; count++; }
        expect(boxScoreFast(prob, 10, 10, quad)).toBeCloseTo(sum / count, 12);
        // 连通域单数组队列与预期数量一致
        const bin = new Uint8Array(10 * 10);
        for (let y = 2; y <= 5; y++) for (let x = 2; x <= 5; x++) bin[y * 10 + x] = 1;
        expect(connectedComponents8(bin, 10, 10)).toHaveLength(1);
        expect(connectedComponents8(bin, 10, 10)[0].count).toBe(16);
    });
});

describe('真实中英文场景识别与视觉预判', () => {
    const white = (w: number, h: number): Uint8ClampedArray => new Uint8ClampedArray(w * h * 4).fill(255);
    const solid = (w: number, h: number, r: number, g: number, b: number): Uint8ClampedArray => {
        const a = new Uint8ClampedArray(w * h * 4);
        for (let i = 0; i < a.length; i += 4) { a[i] = r; a[i + 1] = g; a[i + 2] = b; a[i + 3] = 255; }
        return a;
    };
    const drawLine = (rgba: Uint8ClampedArray, w: number, x0: number, y0: number, x1: number, y1: number,
        color: [number, number, number]): void => {
        const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
        for (let i = 0; i <= steps; i++) {
            const x = Math.round(x0 + (x1 - x0) * i / Math.max(1, steps));
            const y = Math.round(y0 + (y1 - y0) * i / Math.max(1, steps));
            const p = (y * w + x) * 4;
            rgba[p] = color[0]; rgba[p + 1] = color[1]; rgba[p + 2] = color[2];
        }
    };
    const makeItems = (lines: string[], w: number, h: number, angle = 0): OcrRecItem[] =>
        lines.map((text, i) => {
            const y = Math.round(20 + i * Math.min(40, (h - 40) / Math.max(1, lines.length)));
            const x = 30, bw = Math.min(w - 60, Math.max(40, text.length * 12)), bh = 22;
            const quad: Quad = [[x, y], [x + bw, y], [x + bw, y + bh], [x, y + bh]];
            return {
                id: i + 1, text, normText: text, score: 0.95, geoScore: 0.95, angle,
                unclipQuad: quad, rawQuad: quad, w: bw, h: bh, area: bw * bh, detScore: 0.95,
                recW: bw, T: 4, rotated: false, cropRgba: new Uint8ClampedArray(4), cropW: 1, cropH: 1,
                chars: [], dropped: false
            } as unknown as OcrRecItem;
        });
    const postOf = (rgba: Uint8ClampedArray, w: number, h: number, lines: string[],
        extra: Partial<OcrPostResult> = {}, angle = 0): OcrPostResult =>
        ({ ...postProcessOcr(makeItems(lines, w, h, angle), w, h, DEFAULT_POST_PARAMS, 'small', true, rgba), ...extra });

    it('带浅灰边框的中文增值税发票判为 receipt，不误判 table', () => {
        const w = 720, h = 560;
        const rgba = white(w, h);
        const gray: [number, number, number] = [203, 213, 225]; // #cbd5e1
        for (let y = 80; y <= 480; y += 80) drawLine(rgba, w, 40, y, 680, y, gray);
        for (let x = 40; x <= 680; x += 160) drawLine(rgba, w, x, 80, x, 480, gray);
        const lines = [
            '增值税电子普通发票', '购买方名称：杭州智绘科技有限公司', '纳税人识别号：91330100MA2XXXXX12',
            '价税合计（大写）壹仟贰佰元整', '开票日期：2026-12-27', '校验码：12345 67890 11223',
            '金额 ¥1060.00 税额 ¥60.00', '销售方：某某信息有限公司', '备注：NO.INV-20261227'
        ];
        const post = postOf(rgba, w, h, lines);
        expect(post.entities.some(e => e.type === 'AMOUNT')).toBe(true);
        expect(classifyDocumentScene(rgba, w, h, post).id).toBe('receipt');
    });

    it('端正中文名片与倾斜名片均判为 skew，歪拍发票仍判 receipt', () => {
        const w = 600, h = 360;
        const rgba = white(w, h);
        const card = [
            '张伟  产品总监', '杭州智绘科技有限公司', '电话：13800138000',
            '邮箱：zhangwei@zhihui.cn', '地址：杭州市西湖区文三路 100 号', '官网：https://www.zhihui.cn'
        ];
        expect(classifyDocumentScene(rgba, w, h, postOf(rgba, w, h, card)).id).toBe('skew');
        expect(classifyDocumentScene(rgba, w, h, postOf(rgba, w, h, card, {}, 6.5)).id).toBe('skew');
        const tiltedReceipt = [
            '增值税普通发票', '购买方：杭州某某有限公司', '价税合计 ¥980.00',
            '开票日期：2026-12-27', '电话：13800138000', '邮箱：finance@example.com'
        ];
        expect(classifyDocumentScene(rgba, w, h, postOf(rgba, w, h, tiltedReceipt, {}, 7.2)).id).toBe('receipt');
    });

    it('中文双栏学术论文（不含 Demo 英文词）判为 twocol', () => {
        const w = 800, h = 600;
        const rgba = white(w, h);
        const lines = [
            '摘要：本文提出一种基于深度学习的文档版面分析方法',
            '关键词：目标检测；文本识别；多栏排版；公式抽取',
            '引言：随着数字化进程加快，自动识别技术成为研究热点',
            '结论：实验结果表明，改进后的特征提取模块显著提升鲁棒性',
            '参考文献：[1] 张三. 中文文档分析综述. 计算机学报, 2025',
            '方法：采用双栏布局与行聚类策略完成阅读顺序重建'
        ];
        const post = postOf(rgba, w, h, lines, { colDividers: [400] });
        expect(classifyDocumentScene(rgba, w, h, post).id).toBe('twocol');
    });

    it('浅灰边框 Excel 截图可检出网格线且判为 table', () => {
        const w = 800, h = 600;
        const rgba = white(w, h);
        const gray: [number, number, number] = [203, 213, 225];
        for (let y = 100; y <= 400; y += 60) drawLine(rgba, w, 60, y, 740, y, gray);
        for (let x = 60; x <= 740; x += 136) drawLine(rgba, w, x, 100, x, 400, gray);
        const grid = detectTableGridLinesPixels(rgba, w, h);
        expect(grid.hLines.length).toBeGreaterThanOrEqual(3);
        expect(grid.vLines.length).toBeGreaterThanOrEqual(3);
        const cells = [
            ['序号', '名称', '单价', '数量', '金额'],
            ['1', '内六角螺丝', '2.50', '10', '25.00'],
            ['2', '铝合金支架', '18.00', '4', '72.00'],
            ['3', '橡胶垫片', '0.80', '50', '40.00']
        ];
        const rowYs = [100, 160, 220, 280, 340, 400], colXs = [60, 196, 332, 468, 604, 740];
        const cellItems: OcrRecItem[] = [];
        let cid = 1;
        for (let r = 0; r < 4; r++) for (let c = 0; c < 5; c++) {
            const text = cells[r][c];
            const x = colXs[c] + 20, y = rowYs[r] + 22, bw = Math.min(100, text.length * 12), bh = 20;
            const quad: Quad = [[x, y], [x + bw, y], [x + bw, y + bh], [x, y + bh]];
            cellItems.push({
                id: cid++, text, normText: text, score: 0.95, geoScore: 0.95, angle: 0,
                unclipQuad: quad, rawQuad: quad, w: bw, h: bh, area: bw * bh, detScore: 0.95,
                recW: bw, T: 4, rotated: false, cropRgba: new Uint8ClampedArray(4), cropW: 1, cropH: 1,
                chars: [], dropped: false
            } as unknown as OcrRecItem);
        }
        const post: OcrPostResult = {
            ...postProcessOcr(cellItems, w, h, DEFAULT_POST_PARAMS, 'small', true, rgba)
        };
        expect(post.tableResult?.method).toBe('bordered');
        expect(classifyDocumentScene(rgba, w, h, post).id).toBe('table');
    });

    it('工业铭牌 / PCB 判为 industrial，普通暗色文章不误判', () => {
        const w = 760, h = 480;
        const pcb = solid(w, h, 20, 83, 45);
        const lines = [
            'MODEL: V6-EDGE-960M', 'LOT: 2026-12-A01', 'INPUT: DC 12V 2A',
            'SN: PCB-88421', '额定功率 24W 电压 12V', '出厂合格 CE RoHS'
        ];
        expect(classifyDocumentScene(pcb, w, h, postOf(pcb, w, h, lines)).id).toBe('industrial');
        const darkArticle = solid(w, h, 20, 22, 28);
        const article = [
            '首先需要理解整个系统在复杂场景下的运行机制与边界条件',
            '通过大量实验数据可以观察到不同参数组合对最终结果的影响',
            '本文从数据采集、特征变换与后处理三个层面展开详细讨论'
        ];
        expect(classifyDocumentScene(darkArticle, w, h, postOf(darkArticle, w, h, article)).id).not.toBe('industrial');
    });

    it('工程图纸（含 Ø / C2×45° / 比例 / 长直线）判为 cad', () => {
        const w = 800, h = 600;
        const rgba = white(w, h);
        const dark: [number, number, number] = [30, 30, 30];
        for (let y = 60; y <= 540; y += 160) drawLine(rgba, w, 40, y, 760, y, dark);
        for (let x = 40; x <= 760; x += 240) drawLine(rgba, w, x, 60, x, 540, dark);
        const lines = [
            'Ø20±0.05', 'C2×45°', '比例 1:2', '图号 DWG-1024',
            'Ra 3.2', '剖面 A-A', '公差 ±0.1', '技术要求：未注倒角 C1'
        ];
        const post = postOf(rgba, w, h, lines);
        expect(classifyDocumentScene(rgba, w, h, post).id).toBe('cad');
        // 预判阶段应毫秒级给出 CAD 线稿初判（取 20 次热态均值，放宽阈值兼容 GitHub Actions 2 核并行抖动）
        preClassifyImagePixels(rgba, w, h);
        const t0 = performance.now();
        let pre = preClassifyImagePixels(rgba, w, h);
        for (let i = 0; i < 19; i++) pre = preClassifyImagePixels(rgba, w, h);
        const avgMs = (performance.now() - t0) / 20;
        expect(pre.id).toBe('cad');
        expect(avgMs).toBeLessThan(20);
    });
});

describe('阶段一~三回归测试（P0 Bug 修复与算法精进）', () => {
    it('extractEntities 完整匹配无千分位大额金额，不残留截断尾数', () => {
        const { entities, redacted } = extractEntities('金额 ¥1060.00 税额 ¥60.00 另付 ¥100');
        const amounts = entities.filter(e => e.type === 'AMOUNT').map(e => e.value);
        expect(amounts).toContain('¥1060.00');
        expect(amounts).toContain('¥60.00');
        expect(redacted).not.toContain('0.00');
        expect(redacted).not.toContain('¥106');
        // YYYY/MM/DD 与 YYYY.MM.DD 不被误判为电话
        const dates = extractEntities('日期 2026/01/02 与 2026.01.03 以及 2026-01-04');
        expect(dates.entities.some(e => e.type === 'PHONE')).toBe(false);
    });

    it('warpPerspectiveBilinearPixels 竖排框 flip180 保持原始长宽比', () => {
        const sw = 100, sh = 160;
        const rgba = new Uint8ClampedArray(sw * sh * 4).fill(255);
        const vertical: Quad = [[28, 10], [50, 10], [50, 150], [28, 150]];
        const flip = warpPerspectiveBilinearPixels(rgba, sw, sh, vertical, 48, 2400, 1.5, 'flip180');
        expect(flip.rotated).toBe(false);
        expect(flip.orientLabel).toBe('flip180');
        expect(flip.width).toBeLessThanOrEqual(48);
        expect(flip.width).toBe(32);
    });

    it('groupRecBatches 单批总宽度预算 <= 3200，宽行单独成批', () => {
        const widths = [2400, 2400, 60, 70, 80];
        const batches = groupRecBatches(widths.map(width => ({ width })));
        for (const b of batches) {
            const ws = b.map(i => widths[i]);
            expect(Math.max(...ws) * ws.length).toBeLessThanOrEqual(3200);
        }
        expect(batches.filter(b => b.some(i => widths[i] === 2400)).every(b => b.length === 1)).toBe(true);
        const narrow = Array.from({ length: 12 }, () => ({ width: 100 }));
        expect(groupRecBatches(narrow).length).toBe(1);
    });

    it('detectColumnsXYCut 识别 4-6% 窄沟槽双栏并保留中/底部通栏标题阅读顺序', () => {
        const items: OcrRecItem[] = [];
        let id = 1;
        items.push(makeItem(id++, 40, 20, 760, 48, 'Paper Title Full Width'));
        for (let r = 0; r < 4; r++) {
            items.push(makeItem(id++, 40, 80 + r * 28, 380, 100 + r * 28, `Left column body line ${r}`));
            items.push(makeItem(id++, 420, 80 + r * 28, 760, 100 + r * 28, `Right column body line ${r}`));
        }
        items.push(makeItem(id++, 40, 300, 760, 328, 'Section Heading Full Width'));
        for (let r = 0; r < 2; r++) {
            items.push(makeItem(id++, 40, 360 + r * 28, 380, 380 + r * 28, `Left lower line ${r}`));
            items.push(makeItem(id++, 420, 360 + r * 28, 760, 380 + r * 28, `Right lower line ${r}`));
        }
        items.push(makeItem(id++, 40, 520, 760, 548, 'Footer Note Full Width'));
        const res = detectColumnsXYCut(items, 800, 1.8);
        expect(res.dividers.length).toBe(1);
        expect(res.dividers[0]).toBeGreaterThan(380);
        expect(res.dividers[0]).toBeLessThan(420);
        expect(res.groups.length).toBe(7);
        expect(res.meta?.map(m => m.kind)).toEqual(['span', 'column', 'column', 'span', 'column', 'column', 'span']);
        expect(res.groups[0][0].text).toContain('Paper Title');
        expect(res.groups[3][0].text).toContain('Section Heading');
        expect(res.groups[6][0].text).toContain('Footer Note');
        expect(res.groups[1].map(i => i.text)).toEqual([0, 1, 2, 3].map(r => `Left column body line ${r}`));
        expect(res.groups[2].map(i => i.text)).toEqual([0, 1, 2, 3].map(r => `Right column body line ${r}`));
    });

    it('buildDetTensorCHW 面积平均下采样保留 1px 细线', () => {
        const sw = 8, sh = 8;
        const rgba = new Uint8ClampedArray(sw * sh * 4).fill(255);
        for (let x = 0; x < sw; x++) {
            const i = (3 * sw + x) * 4;
            rgba[i] = 0; rgba[i + 1] = 0; rgba[i + 2] = 0;
        }
        const det = buildDetTensorCHW(rgba, sw, sh, 4, 4, 4, 4);
        let minVal = Infinity;
        for (let i = 0; i < 16; i++) minVal = Math.min(minVal, det[i], det[16 + i], det[32 + i]);
        expect(minVal).toBeLessThan(1.6);
    });

    it('buildHybridDocument 中文 smartJoin、段落空行与栏标题', () => {
        const lines = [
            { groupIndex: 0, isNewPara: false, isNewCol: true, colLabel: '第 1 栏', entries: [{ id: 1, origIdx: 0, order: 1, text: '中文', score: 0.9, dropped: false }] },
            { groupIndex: 0, isNewPara: false, isNewCol: false, colLabel: '第 1 栏', entries: [{ id: 2, origIdx: 1, order: 2, text: '续行', score: 0.9, dropped: false }] },
            { groupIndex: 0, isNewPara: true, isNewCol: false, colLabel: '第 1 栏', entries: [{ id: 3, origIdx: 2, order: 3, text: 'English', score: 0.9, dropped: false }] },
            { groupIndex: 0, isNewPara: false, isNewCol: false, colLabel: '第 1 栏', entries: [{ id: 4, origIdx: 3, order: 4, text: 'next', score: 0.9, dropped: false }] }
        ];
        const { markdown } = buildHybridDocument(lines, null, []);
        expect(markdown).toContain('### 第 1 栏');
        expect(markdown).toContain('中文续行');
        expect(markdown).toContain('中文续行\n\nEnglish next');
    });

    it('ctcDecodeReal beam 代理对字符不重复、合并时保留最佳路径概率', () => {
        const dict = ['𠀀', 'A'];
        const C = dict.length + 2;
        const seq = [0, 1, 1, 0];
        const logits = makeLogits(seq.length, C, seq);
        for (const mode of ['beam3', 'beam5'] as const) {
            const res = ctcDecodeReal(logits, seq.length, C, dict, mode);
            expect(res.text).toBe('𠀀');
        }
        // 高概率路径 A(t0)->blank(t1) 应覆盖低概率路径 blank(t0)->A(t1) 的 chars
        const dictA = ['A'];
        const CA = 3;
        const probs = new Float32Array(2 * CA);
        probs[0] = 0.55; probs[1] = 0.45; probs[2] = 0;   // t0: blank .55, A .45
        probs[3] = 0.85; probs[4] = 0.15; probs[5] = 0;   // t1: blank .85, A .15
        const beam = ctcDecodeReal(probs, 2, CA, dictA, 'beam3');
        expect(beam.text).toBe('A');
        expect(beam.chars[0].t).toBe(0);
    });

    it('connectedComponents8 超上限按面积保留大图元而非扫描序早退', () => {
        const w = 20, h = 20;
        const bin = new Uint8Array(w * h);
        for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) bin[y * w + x] = 1; // count 16
        for (let y = 10; y < 18; y++) for (let x = 10; x < 18; x++) bin[y * w + x] = 1; // count 64
        const comps = connectedComponents8(bin, w, h, 1);
        expect(comps.length).toBe(1);
        expect(comps[0].count).toBe(64);
    });

    it('cadAnnotationHitCount 不误判 PCB 位号与普通短文本', () => {
        expect(cadAnnotationHitCount('R1 C2 M3 R2 C1 M4')).toBe(0);
        expect(cadAnnotationHitCount('r 5 普通文本')).toBe(0);
        expect(cadAnnotationHitCount('Ø48 H7 C2×45° Ra 1.6 4-M6')).toBeGreaterThanOrEqual(4);
    });

    it('detectColumnsXYCut 不对“左品名右金额”发票/票据误分栏', () => {
        const items: OcrRecItem[] = [];
        let id = 1;
        for (let r = 0; r < 4; r++) {
            items.push(makeItem(id++, 30, 60 + r * 28, 410, 82 + r * 28, `商品名称第${r}项`));
            items.push(makeItem(id++, 620, 60 + r * 28, 700, 82 + r * 28, `¥${100 + r}.00`));
        }
        const res = detectColumnsXYCut(items, 760, 1.8);
        expect(res.dividers.length).toBe(0);
        expect(res.groups.length).toBe(1);
    });
});

