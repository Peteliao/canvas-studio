import { describe, expect, it } from 'vitest';
import { installFakeDom } from './fake-dom';
import '../src/state';
import {
    analyzeCadDrawing, cadAnnotationHitCount, exportCadToDXF, exportCadToSVG,
    isRectEdgeLine, parseCadAnnotations, type OcrCadTextItem
} from '../src/ocr-cad-core';
import { classifyDocumentScene, DEFAULT_POST_PARAMS, postProcessOcr, type OcrRecItem } from '../src/ocr-core';

installFakeDom();
const { buildCadCanvasElements } = await import('../src/ocr');

const W = 400, H = 300;

function makeRgba(): Uint8ClampedArray {
    const a = new Uint8ClampedArray(W * H * 4);
    a.fill(255);
    for (let i = 3; i < a.length; i += 4) a[i] = 255;
    return a;
}

function setInk(a: Uint8ClampedArray, x: number, y: number, color = 15): void {
    const ix = Math.round(x), iy = Math.round(y);
    if (ix < 0 || ix >= W || iy < 0 || iy >= H) return;
    const i = (iy * W + ix) * 4;
    a[i] = color; a[i + 1] = color; a[i + 2] = color; a[i + 3] = 255;
}

function drawLineInk(a: Uint8ClampedArray, x1: number, y1: number, x2: number, y2: number, thickness = 2): void {
    const steps = Math.max(1, Math.ceil(Math.hypot(x2 - x1, y2 - y1) * 2));
    for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        const x = x1 + (x2 - x1) * t, y = y1 + (y2 - y1) * t;
        for (let dy = 0; dy < thickness; dy++) {
            for (let dx = 0; dx < thickness; dx++) setInk(a, x + dx, y + dy);
        }
    }
}

function drawDashedH(a: Uint8ClampedArray, x1: number, x2: number, y: number): void {
    for (let x = x1; x < x2; x++) {
        if (Math.floor((x - x1) / 12) % 2 === 0) drawLineInk(a, x, y, x + 1, y, 2);
    }
}

/** 合成带实线外框、内矩形、虚线中心线、圆、45° 倒角与 30° 加强筋的 CAD 栅格 */
function cadRgba(): Uint8ClampedArray {
    const a = makeRgba();
    // 外框 + 内凹腔矩形
    drawLineInk(a, 40, 40, 360, 40);
    drawLineInk(a, 40, 260, 360, 260);
    drawLineInk(a, 40, 40, 40, 260);
    drawLineInk(a, 360, 40, 360, 260);
    drawLineInk(a, 120, 110, 280, 110);
    drawLineInk(a, 120, 190, 280, 190);
    drawLineInk(a, 120, 110, 120, 190);
    drawLineInk(a, 280, 110, 280, 190);
    // 虚线中心线（与圆分离，避免连通域粘连）
    drawDashedH(a, 60, 340, 225);
    // 圆孔 r=30
    for (let deg = 0; deg < 360; deg += 0.5) {
        const r = deg * Math.PI / 180;
        drawLineInk(a, 200 + 30 * Math.cos(r), 150 + 30 * Math.sin(r), 200 + 30 * Math.cos(r), 150 + 30 * Math.sin(r), 2);
    }
    // 45° 倒角与 30° 加强筋
    drawLineInk(a, 60, 90, 100, 50);
    drawLineInk(a, 290, 75, 342, 105);
    return a;
}

const cadItems: OcrCadTextItem[] = [
    { origIdx: 0, text: 'Ø48 H7', normText: 'Ø48 H7', rx0: 240, ry0: 130, rx1: 290, ry1: 148, rcx: 265, rcy: 139, h: 16, angle: 0, unclipQuad: [[240, 130], [290, 130], [290, 148], [240, 148]] },
    { origIdx: 1, text: 'C2×45°', normText: 'C2×45°', rx0: 50, ry0: 100, rx1: 100, ry1: 118, rcx: 75, rcy: 109, h: 16, angle: -0.2, unclipQuad: [[50, 100], [100, 100], [100, 118], [50, 118]] },
    { origIdx: 2, text: '180.0 ±0.05', normText: '180.0 ±0.05', rx0: 150, ry0: 10, rx1: 230, ry1: 28, rcx: 190, rcy: 19, h: 16, angle: 0, unclipQuad: [[150, 10], [230, 10], [230, 28], [150, 28]] },
    { origIdx: 3, text: 'Ra 1.6', normText: 'Ra 1.6', rx0: 300, ry0: 270, rx1: 350, ry1: 288, rcx: 325, rcy: 279, h: 16, angle: 0, unclipQuad: [[300, 270], [350, 270], [350, 288], [300, 288]] }
];

function makeOcrRecItem(over: Partial<OcrRecItem> & { id: number }): OcrRecItem {
    const quad: OcrRecItem['unclipQuad'] = [[0, 0], [60, 0], [60, 18], [0, 18]];
    return {
        detScore: 0.95, recW: 64, T: 8, rotated: false,
        rawQuad: quad, unclipQuad: quad, area: 1080, w: 60, h: 18, angle: 0,
        cropRgba: new Uint8ClampedArray(64 * 48 * 4), cropW: 64, cropH: 48,
        text: '', score: 0.95, geoScore: 0.95, chars: [], dropped: false,
        ...over
    };
}

describe('OCR CAD 矢量化与导出（纯算法）', () => {
    it('提取 H/V 实线、虚线、矩形、圆，并通过粗粒度 Hough 补全 30°/45° 斜线', () => {
        const cad = analyzeCadDrawing(cadRgba(), W, H, cadItems);
        expect(cad.isDarkBg).toBe(false);
        expect(cad.solidCount).toBeGreaterThanOrEqual(8);
        expect(cad.dashedCount).toBeGreaterThanOrEqual(1);
        expect(cad.diagCount).toBeGreaterThanOrEqual(2);
        // 线段真实方向角：135° 倒角与 30° 加强筋
        expect(cad.lines.filter(l => l.kind === 'D').map(l => l.angleDeg)).toEqual(expect.arrayContaining([135, 30]));
        expect(cad.rects.length).toBeGreaterThanOrEqual(1);
        expect(cad.circles.length).toBeGreaterThanOrEqual(1);
        expect(cad.circles[0].r).toBeGreaterThan(24);
        expect(cad.circles[0].r).toBeLessThan(36);
        expect(cad.diagCount).toBe(cad.lines.filter(l => l.kind === 'D').length);
    });

    it('OCR 文字框像素被抠除，不会误判为 CAD 线段', () => {
        const a = makeRgba();
        // 在标注框内画一条足够长的横线，若无掩膜会被检测为实线
        drawLineInk(a, 80, 100, 300, 100);
        const mask = [{ origIdx: 0, text: '180.0', normText: '180.0', rx0: 70, ry0: 90, rx1: 310, ry1: 112, rcx: 190, rcy: 101 }];
        const cad = analyzeCadDrawing(a, W, H, mask);
        expect(cad.lines.length).toBe(0);
    });

    it('解析工程标注并关联到最近图元（含斜线与圆）', () => {
        expect(cadAnnotationHitCount('Ø48 H7 C2×45° Ra 1.6 DWG: CAD-2026-088')).toBeGreaterThanOrEqual(4);
        const annos = parseCadAnnotations(cadItems);
        expect(annos.map(a => a.type)).toEqual(expect.arrayContaining(['DIA', 'CHAMFER', 'TOL', 'ROUGH']));
        const cad = analyzeCadDrawing(cadRgba(), W, H, cadItems);
        expect(cad.annotations.length).toBeGreaterThanOrEqual(3);
        expect(cad.links.length).toBeGreaterThanOrEqual(2);
        expect(cad.annotations.some(a => a.linkedTo)).toBe(true);
    });

    it('导出 AutoCAD R12 DXF：Y 轴翻转、DASHED 线型、5 图层、文字高度与旋转角', () => {
        const cad = analyzeCadDrawing(cadRgba(), W, H, cadItems);
        const dxf = exportCadToDXF(cad, cadItems, H);
        const lines = dxf.split('\r\n');
        expect(lines).toContain('AC1009');
        expect(lines).toContain('DASHED');
        for (const layer of ['OUTLINE', 'CENTER_DASH', 'CIRCLES', 'RECTS', 'TEXT']) expect(lines).toContain(layer);
        expect(lines).toContain('LINE');
        expect(lines).toContain('CIRCLE');
        expect(lines).toContain('TEXT');
        // 文本 (240,148) 在 origH=300 下 Y 应为 152.00，同时保留字高与旋转角
        const txtEntities: string[][] = [];
        for (let i = lines.indexOf('ENTITIES'); i < lines.length - 1; i++) {
            if (lines[i] === '0' && lines[i + 1] === 'TEXT') {
                const end = lines.findIndex((v, j) => j > i + 1 && v === '0');
                txtEntities.push(lines.slice(i, end < 0 ? lines.length : end));
            }
        }
        expect(txtEntities.length).toBe(4);
        const first = txtEntities[0];
        expect(first[first.indexOf('10') + 1]).toBe('240.00');
        expect(first[first.indexOf('20') + 1]).toBe('152.00');
        expect(first[first.indexOf('40') + 1]).toBe('14.00');
        expect(first[first.indexOf('50') + 1]).toBe('0.0');
        expect(first[first.indexOf('1') + 1]).toBe('Ø48 H7');
        expect(txtEntities.some(t => t[t.indexOf('50') + 1] === '11.5')).toBe(true);
        expect(dxf.trimEnd().endsWith('EOF')).toBe(true);
    });

    it('导出分层矢量 SVG：<g id="lines"> / rects / circles / text', () => {
        const cad = analyzeCadDrawing(cadRgba(), W, H, cadItems);
        const svg = exportCadToSVG(cad, cadItems, W, H);
        for (const id of ['lines', 'rects', 'circles', 'text']) expect(svg).toContain(`<g id="${id}">`);
        expect(svg).toContain('stroke-dasharray="10,5,3,5"');
        expect(svg).toContain('<circle ');
        expect(svg).toContain('Ø48 H7');
        expect(svg).toContain('viewBox="0 0 400 300"');
    });

    it('智能场景将工程图纸路由到 CAD 标签页', () => {
        const post = postProcessOcr([], W, H, DEFAULT_POST_PARAMS, 'small');
        const withCadText = { ...post, plainText: 'Ø48 H7  C2×45° Ra 1.6 180.0 ±0.05 DWG: CAD-2026-088' };
        const scene = classifyDocumentScene(cadRgba(), W, H, withCadText);
        expect(scene.id).toBe('cad');
        expect(scene.reason).toContain('工程标注');
    });

    it('导入画布生成原生可编辑线/矩形/圆/文字并统一成组，解组后可逐个编辑', async () => {
        const cad = analyzeCadDrawing(cadRgba(), W, H, cadItems);
        const items = cadItems.map((c, i) => makeOcrRecItem({ id: i + 1, ...c, text: c.text ?? '', unclipQuad: c.unclipQuad as OcrRecItem['unclipQuad'] }));
        const els = buildCadCanvasElements(cad, items, {
            mapPt: (x, y) => [100 + x * 2, 50 + y * 2], scale: 2, zIndex: 5
        });
        expect(els.length).toBeGreaterThan(cad.lines.length + cad.rects.length + cad.circles.length);
        const gid = els[0].groupId;
        expect(gid).toBeTruthy();
        expect(els.every(e => e.groupId === gid && e.zIndex === 5)).toBe(true);
        expect(els.some(e => e.type === 'line' && e.line?.style === 'dashed')).toBe(true);
        expect(els.some(e => e.type === 'line' && (e.rotation === 30 || e.rotation === 45 || Math.abs(Math.abs(e.rotation) - 135) < 1))).toBe(true);
        expect(els.some(e => e.type === 'rect' && e.stroke.style === 'solid')).toBe(true);
        expect(els.some(e => e.type === 'circle' && e.w === e.h)).toBe(true);
        const textEls = els.filter(e => e.type === 'text');
        expect(textEls.length).toBe(4);
        expect(textEls.some(e => e.text?.runs[0].text === 'Ø48 H7')).toBe(true);
        // 坐标映射 + 默认枢轴保证线段端点落在目标世界位置
        const solid = els.find(e => e.type === 'line' && e.line?.style === 'solid')!;
        expect(solid.x).toBeGreaterThanOrEqual(100);
        expect(solid.w).toBeGreaterThan(0);
        // 解组：清除共享 groupId 后各元素可独立编辑
        els.forEach(e => { e.groupId = null; });
        expect(els.every(e => e.groupId === null)).toBe(true);
    });

    it('标注关联使用点到线段最近垂距，长线端点附近也可关联', () => {
        const a = makeRgba();
        drawLineInk(a, 20, 150, 380, 150, 2);
        const items: OcrCadTextItem[] = [
            { origIdx: 0, text: '100', normText: '100', rx0: 340, ry0: 132, rx1: 360, ry1: 148, rcx: 350, rcy: 140, h: 16, angle: 0, unclipQuad: [[340, 132], [360, 132], [360, 148], [340, 148]] }
        ];
        const cad = analyzeCadDrawing(a, W, H, items);
        expect(cad.annotations.length).toBeGreaterThanOrEqual(1);
        expect(cad.links.length).toBeGreaterThanOrEqual(1);
        expect(cad.annotations[0].linkedTo).toContain('水平');
        // 链接端点应落在标注附近的线段最近点，而非线段中点
        expect(cad.links[0].tx).toBeGreaterThan(300);
    });

    it('中心线穿越圆孔时仍可检出圆', () => {
        const a = makeRgba();
        for (let deg = 0; deg < 360; deg += 0.5) {
            const r = deg * Math.PI / 180;
            drawLineInk(a, 200 + 30 * Math.cos(r), 150 + 30 * Math.sin(r), 200 + 30 * Math.cos(r), 150 + 30 * Math.sin(r), 2);
        }
        drawLineInk(a, 80, 150, 320, 150, 2);
        const cad = analyzeCadDrawing(a, W, H, []);
        expect(cad.circles.length).toBeGreaterThanOrEqual(1);
        expect(cad.circles[0].r).toBeGreaterThan(24);
        expect(cad.circles[0].r).toBeLessThan(36);
    });

    it('导出 SVG 文本带与 DXF 50 组码对齐的旋转角', () => {
        const cad = analyzeCadDrawing(cadRgba(), W, H, cadItems);
        const svg = exportCadToSVG(cad, cadItems, W, H);
        expect(svg).toContain('transform="rotate(11.5 ');
    });

    it('导出 DXF/SVG 与导入画布不重复输出已闭合矩形的 4 条边', () => {
        const cad = analyzeCadDrawing(cadRgba(), W, H, cadItems);
        const expectedLines = cad.lines.filter(ln => !isRectEdgeLine(ln, cad.rects));
        expect(expectedLines.length).toBeLessThan(cad.lines.length);
        const dxf = exportCadToDXF(cad, cadItems, H);
        const dxfLines = dxf.split('\r\n');
        const lineCount = dxfLines.filter((v, i, arr) => v === '0' && arr[i + 1] === 'LINE').length;
        // DXF 中矩形 4 条边仅由 RECTS 图层各输出一次，OUTLINE/CENTER_DASH 不再重复输出
        expect(lineCount).toBe(expectedLines.length + cad.rects.length * 4);
        const svg = exportCadToSVG(cad, cadItems, W, H);
        expect((svg.match(/<line /g) || []).length).toBe(expectedLines.length);
        const items = cadItems.map((c, i) => makeOcrRecItem({ id: i + 1, ...c, text: c.text ?? '', unclipQuad: c.unclipQuad as OcrRecItem['unclipQuad'] }));
        const els = buildCadCanvasElements(cad, items, {
            mapPt: (x, y) => [100 + x * 2, 50 + y * 2], scale: 2, zIndex: 5, dedupeRectEdges: true
        });
        expect(els.filter(e => e.type === 'line').length).toBe(expectedLines.length);
    });

    it('短弧/近直线不会被 Kasa 圆拟合误判为圆', () => {
        const a = makeRgba();
        for (let deg = 10; deg <= 50; deg += 0.5) {
            const r = deg * Math.PI / 180;
            drawLineInk(a, 200 + 60 * Math.cos(r), 150 + 60 * Math.sin(r), 200 + 60 * Math.cos(r), 150 + 60 * Math.sin(r), 2);
        }
        const cad = analyzeCadDrawing(a, W, H, []);
        expect(cad.circles.length).toBe(0);
    });
});


