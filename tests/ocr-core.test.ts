import { describe, expect, it } from 'vitest';
import '../src/state';
import {
    computeDetResize, computeInverseHomography, convexHull, CTC_CLASSES, ctcDecodeReal,
    clusterIntoLines, detectColumnsXYCut, DICT_LEN, eraseTextRegions, extractEntities,
    minAreaRect, polygonArea, postProcessOcr, sampleTextStyle, unclipPolygon,
    DEFAULT_DET_PARAMS, DEFAULT_POST_PARAMS, mapBoostBoxesToOrig, prepareBottomTinyBoostRoi,
    tinyBoostDetParams, warpPerspectiveBilinearPixels, clusterCoords1D, detectTableGridLinesPixels,
    recognizeTableStructure, classifyDocumentScene, SCENE_META, buildHybridDocument,
    buildRecBatchTensor, analyzeImageComplexityPixels
} from '../src/ocr-core';
import type { OcrPostResult, OcrRecItem, Pair, Quad } from '../src/ocr-core';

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
