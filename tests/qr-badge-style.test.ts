import { describe, expect, it } from 'vitest';
import { QR_DEMO_URL, buildQrScene, qrMatrix, type QrMatrix } from '../src/qr-core';
import {
    analyzePixels, detectQrCenterBadge, rasterizeQrMatrix, sampleQrMatrixAnchored, vectorizeImage
} from '../src/qr-vectorize';

type RenderStyle = 'blocks' | 'rounded' | 'dots';

interface RenderOpts {
    mod?: number; pad?: number; style?: RenderStyle; dotScale?: number; radius?: number;
    /** 数据码点相对定位框网格的整体偏移（单位：模块），模拟缩放/像素对齐造成的亚像素错位 */
    shift?: number;
    fg?: [number, number, number];
    badge?: { halfFrac: number; whiteMix?: number; color?: [number, number, number]; plate?: 'dark' | 'white' } | null;
}

/** 合成常规 QR 像素图：支持方块 / 圆角 / 圆点码点、整体网格偏移与中心徽章 */
function renderQr(m: QrMatrix, o: RenderOpts = {}) {
    const mod = o.mod ?? 12, pad = o.pad ?? 40, style = o.style ?? 'blocks';
    const dotScale = o.dotScale ?? (style === 'dots' ? 0.7 : 0.82);
    const radius = o.radius ?? 0.15;
    const [fgR, fgG, fgB] = o.fg ?? [25, 25, 25];
    const N = m.size, W = N * mod + pad * 2;
    const d = new Uint8ClampedArray(W * W * 4);
    for (let i = 0; i < W * W; i++) { d[i * 4] = 255; d[i * 4 + 1] = 255; d[i * 4 + 2] = 255; d[i * 4 + 3] = 255; }
    const put = (x: number, y: number, r: number, g: number, b: number): void => {
        const ix = Math.floor(x), iy = Math.floor(y);
        if (ix < 0 || ix >= W || iy < 0 || iy >= W) return;
        const i = (iy * W + ix) * 4;
        d[i] = r; d[i + 1] = g; d[i + 2] = b;
    };
    const shift = (o.shift ?? 0) * mod;
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
        if (!m.cells[r][c]) continue;
        const x0 = pad + c * mod + shift, y0 = pad + r * mod + shift;
        const cx = x0 + mod / 2, cy = y0 + mod / 2;
        for (let y = 0; y < mod; y++) for (let x = 0; x < mod; x++) {
            const px = x0 + x + 0.5, py = y0 + y + 0.5;
            let inside: boolean;
            if (style === 'blocks') inside = true;
            else if (style === 'dots') inside = Math.hypot(px - cx, py - cy) <= (mod * dotScale) / 2;
            else {
                const half = (mod * dotScale) / 2, cr = half * 2 * radius;
                const dx = Math.abs(px - cx), dy = Math.abs(py - cy);
                const qx = dx - (half - cr), qy = dy - (half - cr);
                inside = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) <= cr;
            }
            if (inside) put(px, py, fgR, fgG, fgB);
        }
    }
    const b = o.badge;
    if (b) {
        const cx = W / 2, cy = W / 2, hw = W * b.halfFrac, rr = hw * 0.25;
        const [br, bg, bb] = b.color ?? [25, 25, 25];
        const wm = b.whiteMix ?? 0.3;
        for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
            const dx = x + 0.5 - cx, dy = y + 0.5 - cy;
            const qx = Math.abs(dx) - (hw - rr), qy = Math.abs(dy) - (hw - rr);
            if (Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) > rr) continue;
            if (b.plate === 'white') {
                const inIcon = Math.hypot(dx - hw * 0.1, dy + hw * 0.05) < hw * 0.42;
                put(x + 0.5, y + 0.5, ...(inIcon ? [br, bg, bb] : [255, 255, 255]));
                continue;
            }
            const bubble = Math.hypot(dx + hw * 0.15, dy + hw * 0.05) < hw * wm * 1.1 ||
                Math.hypot(dx - hw * 0.25, dy - hw * 0.2) < hw * wm * 0.9;
            put(x + 0.5, y + 0.5, ...(bubble ? [255, 255, 255] : [br, bg, bb]));
        }
    }
    return { data: d, width: W, height: W };
}

function moduleRatios(p: { kind: string; w?: number; r?: number }, pitch: number): number {
    return p.kind === 'rect' ? (p.w ?? 0) / pitch : ((p.r ?? 0) * 2) / pitch;
}

describe('码点样式自动识别与实测占格比（双向对称测量）', () => {
    it('圆角方块码点在数据网格整体偏移 0.09 模块时仍自动识别为圆角方块，且占格比不被偏移放大', () => {
        const m = qrMatrix(QR_DEMO_URL, 'M')!;
        const px = renderQr(m, { style: 'rounded', dotScale: 0.82, radius: 0.15, shift: 0.09 });
        const info = analyzePixels(px.data, px.width, px.height);
        const sampled = sampleQrMatrixAnchored(info, 0.5);
        expect(sampled.order).toBe(m.size);
        expect(sampled.detectedStyle).toBe('rounded');
        expect(Math.abs((sampled.measuredDotScale ?? 0) - 0.82)).toBeLessThan(0.06);
        expect(Math.abs((sampled.measuredRoundedRadius ?? 0) - 0.15)).toBeLessThan(0.1);

        const auto = vectorizeImage(info, { engine: 'qr', qrStyle: 'auto', logoMode: 'none', qrRedrawFinders: true });
        expect(auto.detail).toMatch(/圆角(间距)?\(自动\)/);
        const pitch = 512 / sampled.order;
        const rects = auto.scene.primitives.filter(p => p.kind === 'rect');
        expect(rects.length).toBeGreaterThan(50);
        const avgAuto = rects.reduce((s, p) => s + moduleRatios(p, pitch), 0) / rects.length;
        // 修复前单边射线会把采样偏移算进尺寸（实测约 0.99）；修复后与实测占格比一致，误差 < 0.03
        expect(Math.abs(avgAuto - (sampled.measuredDotScale ?? 0))).toBeLessThan(0.03);
        expect(avgAuto).toBeLessThan(0.9);

        // 手动指定圆点矩阵：沿用同一实测占格比，圆点直径不放大
        const dots = vectorizeImage(info, { engine: 'qr', qrStyle: 'dots', logoMode: 'none', qrRedrawFinders: true });
        expect(dots.detail).toContain('圆点矩阵');
        const circles = dots.scene.primitives.filter(p => p.kind === 'circle');
        expect(circles.length).toBeGreaterThan(50);
        const avgDots = circles.reduce((s, p) => s + moduleRatios(p, pitch), 0) / circles.length;
        expect(Math.abs(avgDots - (sampled.measuredDotScale ?? 0))).toBeLessThan(0.03);

        // 手动指定标准连通块：不再被自动改风格
        const blocks = vectorizeImage(info, { engine: 'qr', qrStyle: 'square', logoMode: 'none', qrRedrawFinders: true });
        expect(blocks.detail).toContain('标准方块');
        expect(blocks.scene.primitives.some(p => p.kind === 'rect' || p.kind === 'circle')).toBe(false);
    });

    it('标准方块码在自动模式下保持连通块，强制圆角/圆点时应保留白缝（占格比上限 0.94）', () => {
        const m = qrMatrix(QR_DEMO_URL, 'M')!;
        const px = rasterizeQrMatrix(m, 12, 40);
        const info = analyzePixels(px.data, px.width, px.height);
        const sampled = sampleQrMatrixAnchored(info, 0.5);
        expect(sampled.detectedStyle).toBe('square');
        const auto = vectorizeImage(info, { engine: 'qr', qrStyle: 'auto', logoMode: 'none', qrRedrawFinders: true });
        expect(auto.detail).toContain('标准方块');
        expect(auto.scene.primitives.every(p => p.kind === 'path')).toBe(true);
        const forced = vectorizeImage(info, { engine: 'qr', qrStyle: 'rounded', logoMode: 'none', qrRedrawFinders: true });
        const pitch = 512 / sampled.order;
        const w = forced.scene.primitives.find(p => p.kind === 'rect' && p.kind === 'rect');
        expect(w && w.kind === 'rect' ? moduleRatios(w, pitch) : 1).toBeLessThanOrEqual(0.941);
    });

    it('圆点码在自动模式下识别为圆点矩阵且占格比误差 < 0.08', () => {
        const m = qrMatrix(QR_DEMO_URL, 'M')!;
        const px = renderQr(m, { style: 'dots', dotScale: 0.7 });
        const info = analyzePixels(px.data, px.width, px.height);
        const sampled = sampleQrMatrixAnchored(info, 0.5);
        expect(sampled.detectedStyle).toBe('dots');
        expect(Math.abs((sampled.measuredDotScale ?? 0) - 0.7)).toBeLessThan(0.08);
        const auto = vectorizeImage(info, { engine: 'qr', qrStyle: 'auto', logoMode: 'none', qrRedrawFinders: true });
        expect(auto.detail).toContain('圆点矩阵(自动)');
    });
});

describe('中心 Logo 徽章检测（含黑白 / 同色徽章）', () => {
    it('黑白徽章（深色圆角底 + 白色图标）与白底徽章均判为有徽章', () => {
        const m = qrMatrix(QR_DEMO_URL, 'M')!;
        const bw = renderQr(m, { style: 'rounded', dotScale: 0.82, shift: 0.06, radius: 0.15, badge: { halfFrac: 0.11, whiteMix: 0.45 } });
        expect(detectQrCenterBadge(analyzePixels(bw.data, bw.width, bw.height), 0.5)).toBe(true);

        const plate = renderQr(m, { style: 'rounded', dotScale: 0.82, radius: 0.15, badge: { halfFrac: 0.11, plate: 'white' } });
        expect(detectQrCenterBadge(analyzePixels(plate.data, plate.width, plate.height), 0.5)).toBe(true);

        const coloredBadge = renderQr(m, { style: 'blocks', badge: { halfFrac: 0.11, whiteMix: 0.3, color: [22, 119, 255] } });
        expect(detectQrCenterBadge(analyzePixels(coloredBadge.data, coloredBadge.width, coloredBadge.height), 0.5)).toBe(true);
    });

    it('无徽章的普通码（方块 / 圆角 / 圆点 / 纯彩色 / 大版本居中校正图形）不误判为有徽章', () => {
        const m = qrMatrix(QR_DEMO_URL, 'M')!;
        for (const o of [
            { style: 'blocks' as const },
            { style: 'rounded' as const, dotScale: 0.82, radius: 0.15, shift: 0.09 },
            { style: 'dots' as const, dotScale: 0.7 },
            { style: 'rounded' as const, dotScale: 0.82, radius: 0.15, fg: [112, 103, 202] as [number, number, number] }
        ]) {
            const px = renderQr(m, o);
            expect(detectQrCenterBadge(analyzePixels(px.data, px.width, px.height), 0.5)).toBe(false);
        }
        // 高版本（N≥49）居中位置含 5×5 校正图形，不能当作黑白徽章
        const big = qrMatrix('y'.repeat(120), 'M')!;
        const px = renderQr(big, { style: 'blocks' });
        expect(detectQrCenterBadge(analyzePixels(px.data, px.width, px.height), 0.5)).toBe(false);
    });
});

describe('生成二维码：圆角方块 / 圆点矩阵默认占格比', () => {
    it('未显式指定 dotScale 时默认 0.82，码点不至于挤成一片', () => {
        const rounded = buildQrScene({ text: QR_DEMO_URL, style: 'rounded' })!;
        const pitch = (512 - 24 * 2) / rounded.matrix.size;
        const r = rounded.scene.primitives.find(p => p.kind === 'rect');
        expect(r && r.kind === 'rect' ? (r.w) / pitch : 0).toBeCloseTo(0.82, 2);
        const dots = buildQrScene({ text: QR_DEMO_URL, style: 'dots' })!;
        const c = dots.scene.primitives.find(p => p.kind === 'circle');
        expect(c && c.kind === 'circle' ? (c.r * 2) / pitch : 0).toBeCloseTo(0.82, 2);
    });
});
