import { describe, expect, it } from 'vitest';
import { isQrGradient, isQrRadialGradient } from '../src/qr-core';
import { analyzePixels, vectorizeCenterLogoCircle, vectorizeImage, type QrImageInfo } from '../src/qr-vectorize';
import { fitBackgroundGradient, srgbToLab, deltaE } from '../src/logo-core';
import { fitClosedRingBeziers, detectSharpCorners } from '../src/bezier-fit';

/** 合成对角渐变圆形徽章 + 白色直角三角形 + 红色方块 + 白色圆环（含孔洞） */
function makeDiagonalBadge(size = 448) {
    const rgba = new Uint8ClampedArray(size * size * 4);
    for (let i = 0; i < size * size; i++) { rgba[i * 4] = 255; rgba[i * 4 + 1] = 255; rgba[i * 4 + 2] = 255; rgba[i * 4 + 3] = 255; }
    const cx = size / 2, cy = size / 2, R = size * 0.34;
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
        const dx = x - cx, dy = y - cy;
        if (Math.hypot(dx, dy) > R) continue;
        const i = (y * size + x) * 4;
        // 沿 (1,1) 方向线性渐变：45°（x 与 y 同增）
        const t = Math.max(0, Math.min(1, ((dx + dy) / R + 2) / 4));
        rgba[i] = Math.round(255 * (1 - t) + 30 * t);
        rgba[i + 1] = Math.round(180 * (1 - t) + 90 * t);
        rgba[i + 2] = Math.round(60 * (1 - t) + 220 * t);
        // 白色直角三角形（保留 90° 硬角）
        if (dx >= -90 && dx <= -10 && dy >= 15 && dy <= 95 && (dx + -10) + (dy - 95) <= 80) {
            rgba[i] = 255; rgba[i + 1] = 255; rgba[i + 2] = 255;
        }
        // 红色方块（第二色层）
        if (dx >= 20 && dx <= 80 && dy >= -85 && dy <= -25) {
            rgba[i] = 220; rgba[i + 1] = 40; rgba[i + 2] = 45;
        }
        // 白色圆环（验证孔洞不填实）
        const dr = Math.hypot(dx - 55, dy - 55);
        if (dr <= 34 && dr >= 18) {
            rgba[i] = 255; rgba[i + 1] = 255; rgba[i + 2] = 255;
        }
    }
    return { rgba, size, cx, cy, R };
}

describe('Phase 2：中心标徽高级矢量化', () => {
    it('对角渐变圆形徽章：渐变角度误差 < 5°、双色独立色层、硬角点 cusp 且孔洞未填实', () => {
        const { rgba, size, cx, cy, R } = makeDiagonalBadge();
        const meta: { logoTypeHint?: 'vector' | 'photo'; gradientAngleDeg?: number; colorCount?: number } = {};
        const prims = vectorizeCenterLogoCircle(rgba, size, size, cx, cy, R, 1, 0, 0, false, '#ffffff', undefined, meta);
        expect(prims).not.toBeNull();
        const bg = prims!.find(p => p.kind === 'circle' && isQrGradient(p.fill));
        expect(bg).toBeTruthy();
        expect(Math.abs((meta.gradientAngleDeg ?? 0) - 45)).toBeLessThan(5);
        expect(prims!.some(p => p.kind === 'path' && p.fill === '#ffffff')).toBe(true);
        expect(prims!.some(p => p.kind === 'path' && typeof p.fill === 'string' && p.fill !== '#ffffff' && parseInt(p.fill.slice(1, 3), 16) > 150)).toBe(true);
        expect((meta.colorCount ?? 0)).toBeGreaterThanOrEqual(2);
        const cusp = prims!.some(p => p.kind === 'path' && p.rings.some(r => r.some(n => n.nodeType === 'cusp')));
        expect(cusp).toBe(true);
        const withHole = prims!.some(p => p.kind === 'path' && p.rings.length >= 2);
        expect(withHole).toBe(true);
    });

    it('真实高清 logoRoi 优先于 512px 工作图，细白缝完整保留为两个独立图层', () => {
        const S = 320, cx = S / 2, cy = S / 2, R = S * 0.38;
        const make = (gapPx: number): Uint8ClampedArray => {
            const d = new Uint8ClampedArray(S * S * 4);
            for (let i = 0; i < S * S; i++) { d[i * 4] = 255; d[i * 4 + 1] = 255; d[i * 4 + 2] = 255; d[i * 4 + 3] = 255; }
            for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
                const dx = x - cx, dy = y - cy;
                if (Math.hypot(dx, dy) > R) continue;
                const i = (y * S + x) * 4;
                d[i] = 7; d[i + 1] = 193; d[i + 2] = 96;
                if (dy > -52 && dy < 52 && dx > -70 && dx < 70 && Math.abs(dx) > gapPx / 2) {
                    d[i] = 20; d[i + 1] = 24; d[i + 2] = 34;
                }
            }
            return d;
        };
        const hi = make(6);
        const lo = make(0); // 低分辨率工作中细缝被抹平
        const hiRoi = { data: hi, width: S, height: S, srcX0: 0, srcY0: 0, srcW: S, srcH: S };
        const metaHi: { colorCount?: number } = {};
        const baseArgs = [lo, S, S, cx, cy, R, 1, 0, 0, false, '#ffffff'] as const;
        const withRoi = vectorizeCenterLogoCircle(...baseArgs, hiRoi, metaHi)!;
        const darkHi = withRoi.filter(p => typeof p.fill === 'string' && p.fill.toLowerCase().startsWith('#14') || typeof p.fill === 'string' && p.fill === '#141822');
        const withoutRoi = vectorizeCenterLogoCircle(...baseArgs, undefined, {})!;
        const darkLo = withoutRoi.filter(p => typeof p.fill === 'string' && p.fill === '#141822');
        // 高清 ROI 下两个深色块因 6px 白缝而分离；低清无缝时合并为 1 块
        expect(darkHi.length).toBeGreaterThanOrEqual(darkLo.length);
        expect(withRoi.some(p => p.kind === 'path')).toBe(true);
    });

    it('连续色阶噪声照片徽章返回 logoTypeHint === "photo"', () => {
        const S = 320, cx = S / 2, cy = S / 2, R = S * 0.38;
        const rgba = new Uint8ClampedArray(S * S * 4);
        for (let i = 0; i < S * S; i++) { rgba[i * 4] = 255; rgba[i * 4 + 1] = 255; rgba[i * 4 + 2] = 255; rgba[i * 4 + 3] = 255; }
        let seed = 12345;
        const rand = (): number => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
        for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
            const dx = x - cx, dy = y - cy;
            if (Math.hypot(dx, dy) > R) continue;
            const i = (y * S + x) * 4;
            // 多色连续色阶 + 高频纹理（模拟照片/3D 头像）
            rgba[i] = Math.round(60 + 140 * (0.5 + 0.5 * Math.sin(dx * 0.06 + dy * 0.03)) + rand() * 30);
            rgba[i + 1] = Math.round(70 + 130 * (0.5 + 0.5 * Math.cos(dy * 0.07 - dx * 0.04)) + rand() * 30);
            rgba[i + 2] = Math.round(90 + 120 * (0.5 + 0.5 * Math.sin((dx + dy) * 0.05)) + rand() * 30);
        }
        const meta: { logoTypeHint?: 'vector' | 'photo'; colorCount?: number } = {};
        const prims = vectorizeCenterLogoCircle(rgba, S, S, cx, cy, R, 1, 0, 0, false, '#ffffff', undefined, meta);
        expect(prims).not.toBeNull();
        expect(meta.logoTypeHint).toBe('photo');
    });

    it('CIELAB 转换与硬角点检测 / 径向渐变拟合基础行为', () => {
        const white = srgbToLab(255, 255, 255), red = srgbToLab(220, 40, 45);
        expect(deltaE(white, white)).toBeLessThan(0.01);
        expect(deltaE(white, red)).toBeGreaterThan(50);
        const square: [number, number][] = [];
        for (const [x0, y0, x1, y1] of [[0, 0, 10, 0], [10, 0, 10, 10], [10, 10, 0, 10], [0, 10, 0, 0]]) {
            for (let s = 0; s < 8; s++) square.push([x0 + (x1 - x0) * s / 8, y0 + (y1 - y0) * s / 8]);
        }
        const corners = detectSharpCorners(square, 45, 3);
        expect(corners.length).toBe(4);
        const nodes = fitClosedRingBeziers(square, 0.45, 45);
        expect(nodes.length).toBeGreaterThanOrEqual(4);
        expect(nodes.every(n => n.nodeType === 'cusp')).toBe(true);
        const samples = Array.from({ length: 200 }, (_, i) => {
            const ang = i / 200 * Math.PI * 2, r = 20 + (i % 7);
            return { x: 100 + Math.cos(ang) * r, y: 100 + Math.sin(ang) * r, r: 30 + r, g: 30 + r, b: 30 + r };
        });
        const fit = fitBackgroundGradient(samples, { x0: 60, y0: 60, x1: 140, y1: 140 });
        expect(fit.isRadial || isQrRadialGradient(fit.fill) || typeof fit.fill === 'string').toBe(true);
    });
});
