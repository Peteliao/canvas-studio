import { describe, expect, it } from 'vitest';
import { decodeSvgDataUrl, parsePathData, parseSvgMarkup, svgArcToCubic } from '../src/svg-parse';
import { pickChromeRepresentative } from '../src/selection-chrome-core';
import { qrMatrix, qrSvgMarkup } from '../src/qr-core';
import type { CanvasElement } from '../src/types';
import type { QrPathNode } from '../src/qr-core';

const sampleCubic = (a: QrPathNode, b: QrPathNode, t: number): [number, number] => {
    const c1x = a.ox ?? a.x, c1y = a.oy ?? a.y, c2x = b.ix ?? b.x, c2y = b.iy ?? b.y;
    const m = 1 - t;
    return [m * m * m * a.x + 3 * m * m * t * c1x + 3 * m * t * t * c2x + t * t * t * b.x,
        m * m * m * a.y + 3 * m * m * t * c1y + 3 * m * t * t * c2y + t * t * t * b.y];
};

describe('SVG path 解析与圆弧转三次贝塞尔', () => {
    it('支持 M/L/H/V/C/S/Q/T/Z 与相对命令、紧凑写法', () => {
        const rings = parsePathData('M10 10h20v20L10 30z M50 50c10 0 20 10 30 10s10-10 20-10');
        expect(rings).toHaveLength(2);
        expect(rings[0].closed).toBe(true);
        expect(rings[0].nodes).toHaveLength(4);
        expect(rings[0].nodes[1]).toMatchObject({ x: 30, y: 10 });
        expect(rings[0].nodes[2]).toMatchObject({ x: 30, y: 30 });
        expect(rings[1].closed).toBe(false);
        expect(rings[1].nodes).toHaveLength(3);
        // S 命令自动反射上一段控制柄：c2=(70,60) 关于终点 (80,60) 反射为 (90,60)
        expect(rings[1].nodes[1].ox).toBeCloseTo(90);
        expect(rings[1].nodes[1].oy).toBeCloseTo(60);
        expect(rings[1].nodes[2].ix).toBeCloseTo(90);
        expect(rings[1].nodes[2].iy).toBeCloseTo(50);
    });

    it('A 圆弧命令按 κ=4/3·tan(θ/4) 精确转为三次贝塞尔节点', () => {
        // 四分之一圆：R=40，控制柄偏移 κ·R ≈ 22.127
        const quarter = svgArcToCubic(40, 0, 40, 40, 0, 0, 1, 0, 40);
        expect(quarter).toHaveLength(2);
        const k = 4 / 3 * Math.tan(Math.PI / 8) * 40;
        expect(Math.abs(quarter[0].ox! - 40)).toBeLessThan(1e-6);
        expect(Math.abs(quarter[0].oy! - k)).toBeLessThan(1e-6);
        let maxErr = 0;
        for (let s = 0; s <= 40; s++) {
            const [px, py] = sampleCubic(quarter[0], quarter[1], s / 40);
            maxErr = Math.max(maxErr, Math.abs(Math.hypot(px, py) - 40));
        }
        expect(maxErr).toBeLessThan(40 * 0.001);

        // 半圆 2 段、整圆 4 段；整圆首尾闭合
        const semi = svgArcToCubic(50, 0, 50, 50, 0, 0, 1, -50, 0);
        expect(semi).toHaveLength(3);
        const full = parsePathData('M 100 50 A 50 50 0 1 1 100 150 A 50 50 0 1 1 100 50');
        expect(full.length).toBeGreaterThanOrEqual(1);
        // 两个半圆各 2 段 → 5 个节点
        expect(full[0].nodes.length).toBe(5);
    });

    it('解析混合 SVG：viewBox / 样式继承 / transform / 渐变首色 / 跳过不支持标签', () => {
        const svg = `<?xml version="1.0" encoding="UTF-8"?>
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100" width="400" height="200">
          <defs><linearGradient id="g1"><stop offset="0%" stop-color="#ff8800"/><stop offset="100%" stop-color="#0000ff"/></linearGradient></defs>
          <g fill="url(#g1)" stroke="#123456" stroke-width="2" transform="translate(10,5)">
            <rect x="0" y="0" width="40" height="20" rx="6"/>
            <circle cx="80" cy="40" r="15" fill="none"/>
            <path d="M120 20 L160 20 L160 60 Z" fill-rule="evenodd"/>
          </g>
          <g transform="rotate(90 50 50)"><line x1="0" y1="0" x2="20" y2="0"/></g>
          <polygon points="0,0 10,0 10,10"/>
          <text x="5" y="5">ignored</text>
          <image href="data:image/png;base64,AAA"/>
        </svg>`;
        const res = parseSvgMarkup(svg);
        expect(res.viewBox).toEqual({ x: 0, y: 0, w: 200, h: 100 });
        expect(res.width).toBe(400);
        expect(res.height).toBe(200);
        expect(res.skipped).toBe(3); // defs + text + image
        expect(res.primitives).toHaveLength(5);
        const rect = res.primitives.find(p => p.kind === 'rect')!;
        expect(rect.fill?.toLowerCase()).toBe('#ff8800'); // 渐变回退首色标
        expect(rect.stroke).toBe('#123456');
        expect(rect.strokeWidth).toBe(2);
        expect(rect.rect).toMatchObject({ x: 10, y: 5, w: 40, h: 20, rx: 6, ry: 6 });
        const circle = res.primitives.find(p => p.kind === 'ellipse')!;
        expect(circle.fill).toBeNull(); // fill="none"
        expect(circle.circle).toMatchObject({ cx: 90, cy: 45, rx: 15, ry: 15 });
        const path = res.primitives.find(p => p.kind === 'path' && p.rings?.length) !;
        expect(path.fillRule).toBe('evenodd');
        expect(path.rings![0].nodes[0]).toMatchObject({ x: 130, y: 25 });
        const line = res.primitives.find(p => p.kind === 'line')!;
        // rotate(90 50 50)：(0,0)→(100,0)，(20,0)→(100,20)
        expect(line.line!.x1).toBeCloseTo(100);
        expect(line.line!.y1).toBeCloseTo(0);
        expect(line.line!.y2).toBeCloseTo(20);
    });

    it('能完整解析真实二维码 SVG（qrSvgMarkup）且坐标无 NaN', () => {
        const m = qrMatrix('svg ungroup test')!;
        const svg = qrSvgMarkup(m, '#112233', 3);
        const res = parseSvgMarkup(svg);
        // 背景 rect（直角转路径）+ 单条含全部 160 个模块的复合 path
        const path = res.primitives.find(p => p.rings && p.rings.length > 50)!;
        expect(path).toBeTruthy();
        expect(path.rings!.length).toBeGreaterThan(50);
        for (const p of res.primitives) {
            for (const r of p.rings || []) {
                for (const n of r.nodes) {
                    for (const v of [n.x, n.y, n.ix, n.iy, n.ox, n.oy]) expect(Number.isFinite(v)).toBe(true);
                }
            }
        }
    });

    it('decodeSvgDataUrl 支持 base64 与 URL 编码', () => {
        const svg = '<svg xmlns="http://www.w3.org/2000/svg"><circle cx="1" cy="2" r="3"/></svg>';
        const uri = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
        const b64 = 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(svg)));
        expect(decodeSvgDataUrl(uri)).toBe(svg);
        expect(decodeSvgDataUrl(b64)).toBe(svg);
        expect(decodeSvgDataUrl('data:image/png;base64,AAA')).toBeNull();
    });
});

describe('多选代表元素选择（避免密集节点）', () => {
    const el = (id: string, x: number, y: number, w: number, h: number): CanvasElement =>
        ({ id, type: 'rect', x, y, w, h, rotation: 0, skewX: 0, skewY: 0, locked: false }) as CanvasElement;
    const getEl = (els: CanvasElement[]) => (id: string): CanvasElement | null => els.find(e => e.id === id) || null;
    const getAABB = (e: CanvasElement) => ({ left: e.x, top: e.y, right: e.x + e.w, bottom: e.y + e.h, w: e.w, h: e.h, cx: e.x + e.w / 2, cy: e.y + e.h / 2 });
    const pick = (els: CanvasElement[], box: { left: number; top: number; right: number; bottom: number; w: number; h: number; cx: number; cy: number } | null) =>
        pickChromeRepresentative(els.map(e => e.id), getEl(els), getAABB, box);

    it('优先选择与整体选区贴合的背景底板作为唯一手柄承载者', () => {
        const els = [
            el('bg', 0, 0, 300, 300),
            el('dot1', 80, 80, 10, 10),
            el('dot2', 200, 200, 10, 10),
            el('cap', 120, 60, 20, 8)
        ];
        const box = { left: 0, top: 0, right: 300, bottom: 300, w: 300, h: 300, cx: 150, cy: 150 };
        expect(pick(els, box)).toBe('bg');
    });

    it('无贴合底板时选面积最大且未锁定的元素', () => {
        const els = [el('small', 0, 0, 10, 10), el('big', 30, 30, 50, 50), el('locked', 0, 0, 200, 200)];
        els[2].locked = true;
        const box = { left: 0, top: 0, right: 200, bottom: 200, w: 200, h: 200, cx: 100, cy: 100 };
        expect(pick(els, box)).toBe('big');
    });

    it('单选时直接返回自身', () => {
        const els = [el('only', 5, 5, 20, 20)];
        expect(pickChromeRepresentative(['only'], getEl(els), getAABB, null)).toBe('only');
    });
});
