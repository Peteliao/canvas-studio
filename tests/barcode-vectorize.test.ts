import { describe, expect, it } from 'vitest';
import { buildBarcodeScene } from '../src/barcode-core';
import { detectBarcodeRegions, fitModuleWidthAndInkSpread, vectorizeBarcodeRegion } from '../src/barcode-vectorize';
import { createSamplePosterPixels, detectAllCodesPixels } from '../src/qr-vectorize';

const sampleGray = (d: Float32Array, w: number, h: number, x: number, y: number): number => {
    if (x < 0 || x > w - 1 || y < 0 || y > h - 1) return 255;
    const x0 = Math.floor(x), y0 = Math.floor(y), x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1);
    const fx = x - x0, fy = y - y0;
    return (d[y0 * w + x0] * (1 - fx) + d[y0 * w + x1] * fx) * (1 - fy) +
        (d[y1 * w + x0] * (1 - fx) + d[y1 * w + x1] * fx) * fy;
};

/** 光栅化 EAN-13：含 12° 旋转、轻微阴影渐变、下方 HRI 数字行、模拟扩墨 δ=0.8px */
function makeBarcodePixels(value: string, angleDeg = 12, inkSpread = 0.8, X = 4, barH = 100) {
    const built = buildBarcodeScene({ format: 'EAN-13', value, showText: false, quietZoneModules: 10 });
    const bits = built.bits.slice(10, -10);
    const pad = 24, hriH = 18;
    const W = Math.ceil(bits.length * X) + pad * 2, H = barH + hriH + pad * 2;
    const gray = new Float32Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) gray[y * W + x] = 255 - 26 * (x / W);
    let x = pad;
    for (let i = 0; i < bits.length; i++) {
        if (bits[i] !== '1') { x += X; continue; }
        let j = i;
        while (j + 1 < bits.length && bits[j + 1] === '1') j++;
        const bw = (j - i + 1) * X + inkSpread;
        const isGuard = built.guard.slice(i, j + 1).some(Boolean);
        const bx0 = x - inkSpread / 2, bx1 = x + bw - inkSpread / 2;
        for (let yy = pad; yy < pad + barH + (isGuard ? 8 : 0); yy++) {
            for (let xx = Math.floor(bx0); xx < Math.ceil(bx1); xx++) {
                const cov = Math.max(0, Math.min(xx + 1, bx1) - Math.max(xx, bx0));
                if (xx >= 0 && xx < W && yy >= 0 && yy < H) gray[yy * W + xx] = gray[yy * W + xx] * (1 - cov) + 24 * cov;
            }
        }
        x += (j - i + 1) * X;
        i = j;
    }
    for (let gx = pad + 14; gx < W - pad - 14; gx += 9) {
        for (let yy = pad + barH + 10; yy < pad + barH + 16; yy++) {
            for (let dx = 0; dx < 3; dx++) gray[yy * W + gx + dx] = 24;
        }
    }
    const rad = angleDeg * Math.PI / 180, ca = Math.cos(rad), sa = Math.sin(rad);
    const outW = Math.ceil(W * Math.abs(ca) + H * Math.abs(sa)) + 8;
    const outH = Math.ceil(W * Math.abs(sa) + H * Math.abs(ca)) + 8;
    const rgba = new Uint8ClampedArray(outW * outH * 4);
    for (let y = 0; y < outH; y++) for (let x = 0; x < outW; x++) {
        const lx = x - outW / 2, ly = y - outH / 2;
        const sx = W / 2 + lx * ca + ly * sa, sy = H / 2 - lx * sa + ly * ca;
        const v = Math.round(sampleGray(gray, W, H, sx, sy));
        const i = (y * outW + x) * 4;
        rgba[i] = v; rgba[i + 1] = v; rgba[i + 2] = v; rgba[i + 3] = 255;
    }
    return { data: rgba, width: outW, height: outH, build: built };
}

describe('Phase 3C：图片条码检测与双引擎重建', () => {
    it('12° 旋转 + 阴影渐变 + HRI + 扩墨 δ=0.8px：多码检测命中 barcode 并精确解码重建', () => {
        const px = makeBarcodePixels('590123412345', 12, 0.8, 4, 100);
        const regions = detectBarcodeRegions(px.data, px.width, px.height);
        expect(regions.length).toBeGreaterThanOrEqual(1);
        expect(regions[0].type).toBe('barcode');
        const box = { x: Math.max(0, regions[0].x - 2), y: Math.max(0, regions[0].y - 2), w: regions[0].w + 4, h: regions[0].h + 4 };
        const res = vectorizeBarcodeRegion(px.data, px.width, px.height, box, { showText: true });
        expect(res.engine).toBe('decode');
        expect(res.format).toBe('EAN-13');
        expect(res.value).toBe('590123412345');
        expect(Math.abs(Math.abs(res.angle) - 12)).toBeLessThan(2);
        expect(res.scene.primitives.some(p => p.kind === 'text')).toBe(true);
    });

    it('未知制式波形走 (X, δ) 联合最小二乘量化兜底', () => {
        const runs = [6.2, 3.2, 9.1, 3.1, 6.1, 6.2, 3.2, 9.2, 3.1, 6.1, 3.2, 3.1, 6.1, 9.1, 3.1, 6.2];
        const fit = fitModuleWidthAndInkSpread(runs);
        expect(fit.X).toBeGreaterThan(2.5);
        expect(fit.X).toBeLessThan(3.6);
        expect(fit.bits.length).toBeGreaterThan(20);
        expect(fit.rmse).toBeLessThan(0.8);
    });

    it('条码 + 太阳码 + 常规二维码同图：三者均检出且不重叠', () => {
        const poster = createSamplePosterPixels();
        const bar = makeBarcodePixels('590123412345', 0, 0.5, 2, 56);
        const W = poster.width, H = poster.height + bar.height;
        const data = new Uint8ClampedArray(W * H * 4);
        for (let i = 0; i < data.length; i += 4) { data[i] = 255; data[i + 1] = 255; data[i + 2] = 255; data[i + 3] = 255; }
        for (let y = 0; y < poster.height; y++) for (let x = 0; x < W; x++) {
            const si = (y * W + x) * 4;
            data[si] = poster.data[si]; data[si + 1] = poster.data[si + 1]; data[si + 2] = poster.data[si + 2];
        }
        const bx = Math.round((W - bar.width) / 2), by = poster.height + 20;
        for (let y = 0; y < bar.height; y++) for (let x = 0; x < bar.width; x++) {
            if (bx + x >= W || by + y >= H) continue;
            const si = (y * bar.width + x) * 4, di = ((by + y) * W + bx + x) * 4;
            data[di] = bar.data[si]; data[di + 1] = bar.data[si + 1]; data[di + 2] = bar.data[si + 2];
        }
        const codes = detectAllCodesPixels(data, W, H);
        const types = new Set(codes.map(c => c.type));
        expect(types.has('qr')).toBe(true);
        expect(types.has('wxacode')).toBe(true);
        expect(types.has('barcode')).toBe(true);
        const overlaps = codes.some((a, i) => codes.some((b, j) => i < j &&
            Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) *
            Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)) > 0.3 * Math.min(a.w * a.h, b.w * b.h)));
        expect(overlaps).toBe(false);
    });
});
