import { describe, expect, it } from 'vitest';
import { CODABAR_PATTERNS, buildBarcodeScene, type BarcodeFormat } from '../src/barcode-core';
import { detectBarcodeRegions, decodeRunPattern, vectorizeBarcodeRegion } from '../src/barcode-vectorize';

/** 把 buildBarcodeScene 的 1/0 位串光栅化为 RGBA，可指定旋转角、扩墨与「偶段（黑条）随机宽度噪点」 */
function rasterizeBarcode(
    format: BarcodeFormat,
    value: string,
    opts: { angleDeg?: number; X?: number; barH?: number; inkSpread?: number; evenRunJitter?: number } = {}
): { data: Uint8ClampedArray; width: number; height: number; built: ReturnType<typeof buildBarcodeScene> } {
    const angleDeg = opts.angleDeg ?? 0;
    const X = opts.X ?? 3;
    const barH = opts.barH ?? 80;
    const inkSpread = opts.inkSpread ?? 0;
    const evenRunJitter = opts.evenRunJitter ?? 0;
    const built = buildBarcodeScene({ format, value, showText: false, quietZoneModules: 10 });
    const bits = built.bits;
    const pad = 10;
    const W = Math.ceil(bits.length * X) + pad * 2;
    const H = barH + pad * 2;
    const gray = new Float32Array(W * H).fill(255);
    // 逐段（黑条 / 白空）绘制，evenRunJitter 仅作用于偶数段（黑条）宽度，模拟编码器扩墨抖动
    let run = 0;
    for (let i = 0; i < bits.length;) {
        let j = i;
        while (j + 1 < bits.length && bits[j + 1] === bits[i]) j++;
        if (bits[i] === '1') {
            let seed = 1000 + run * 37;
            const rnd = (): number => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
            const jitter = evenRunJitter > 0 ? (rnd() * 2 - 1) * evenRunJitter : 0;
            const bx0 = pad + i * X - inkSpread / 2 - jitter / 2;
            const bx1 = pad + (j + 1) * X + inkSpread / 2 + jitter / 2;
            for (let y = pad; y < pad + barH; y++) {
                for (let x = Math.floor(bx0); x < Math.ceil(bx1); x++) {
                    if (x < 0 || x >= W) continue;
                    const cov = Math.max(0, Math.min(x + 1, bx1) - Math.max(x, bx0));
                    if (cov > 0) gray[y * W + x] = gray[y * W + x] * (1 - cov) + 24 * cov;
                }
            }
        }
        run++;
        i = j + 1;
    }
    const rad = angleDeg * Math.PI / 180, ca = Math.cos(rad), sa = Math.sin(rad);
    const outW = Math.ceil(W * Math.abs(ca) + H * Math.abs(sa)) + 8;
    const outH = Math.ceil(W * Math.abs(sa) + H * Math.abs(ca)) + 8;
    const rgba = new Uint8ClampedArray(outW * outH * 4);
    const sample = (x: number, y: number): number => {
        if (x < 0 || x > W - 1 || y < 0 || y > H - 1) return 255;
        const x0 = Math.floor(x), y0 = Math.floor(y), x1 = Math.min(W - 1, x0 + 1), y1 = Math.min(H - 1, y0 + 1);
        const fx = x - x0, fy = y - y0;
        return (gray[y0 * W + x0] * (1 - fx) + gray[y0 * W + x1] * fx) * (1 - fy) +
            (gray[y1 * W + x0] * (1 - fx) + gray[y1 * W + x1] * fx) * fy;
    };
    for (let y = 0; y < outH; y++) for (let x = 0; x < outW; x++) {
        const lx = x - outW / 2, ly = y - outH / 2;
        const sx = W / 2 + lx * ca + ly * sa, sy = H / 2 - lx * sa + ly * ca;
        const v = Math.round(sample(sx, sy));
        const i = (y * outW + x) * 4;
        rgba[i] = v; rgba[i + 1] = v; rgba[i + 2] = v; rgba[i + 3] = 255;
    }
    return { data: rgba, width: outW, height: outH, built };
}

function detectAndVectorize(
    img: { data: Uint8ClampedArray; width: number; height: number }
): ReturnType<typeof vectorizeBarcodeRegion> & { regionAngle: number } {
    const regions = detectBarcodeRegions(img.data, img.width, img.height);
    expect(regions.length).toBeGreaterThanOrEqual(1);
    const r = regions[0];
    const box = { x: Math.max(0, r.x - 2), y: Math.max(0, r.y - 2), w: r.w + 4, h: r.h + 4 };
    const res = vectorizeBarcodeRegion(img.data, img.width, img.height, box, { angle: r.angle });
    return { ...res, regionAngle: r.angle ?? 0 };
}

describe('一维条码补丁闭环回归', () => {
    it('(a) CODE-39 生成→识别闭环：条空奇偶交替不再生成实心黑块', () => {
        expect(CODABAR_PATTERNS['A']).toBeTruthy();
        const built = buildBarcodeScene({ format: 'CODE-39', value: 'ABC-123', showText: false, quietZoneModules: 10 });
        const raw = built.bits.slice(10, -10);
        // '*'（nwnnwnwnn）转位串：1 000 1 0 111 0 111 0 1 = 100010111011101 + 字符间窄空 0
        expect(raw.startsWith('1000101110111010')).toBe(true);
        expect(raw.includes('0')).toBe(true);
        // 每字符内部同时含黑条与白空，且黑条数远大于 1（不是整块实心黑块）
        expect(built.barsCount).toBeGreaterThan(10);

        const img = rasterizeBarcode('CODE-39', 'ABC-123');
        const res = detectAndVectorize(img);
        expect(res.ok).toBe(true);
        expect(res.engine).toBe('decode');
        expect(res.format).toBe('CODE-39');
        expect(res.value).toBe('ABC-123');
        expect(res.scene.primitives.filter(p => p.kind === 'rect').length).toBeGreaterThan(10);
    }, 60000);

    it('(b) CODE-128：+20° 斜拍 / +68° 竖放 / 180° 倒放 + 偶段噪点均可解码', () => {
        const skew = detectAndVectorize(rasterizeBarcode('CODE-128', 'Hello-128', { angleDeg: 20 }));
        expect(skew.ok).toBe(true);
        expect(skew.engine).toBe('decode');
        expect(skew.format).toBe('CODE-128');
        expect(skew.value).toBe('Hello-128');
        expect(Math.abs(skew.regionAngle - 20)).toBeLessThan(5);

        const vertical = detectAndVectorize(rasterizeBarcode('CODE-128', 'Hello-128', { angleDeg: 68 }));
        expect(vertical.ok).toBe(true);
        expect(vertical.engine).toBe('decode');
        expect(vertical.format).toBe('CODE-128');
        expect(vertical.value).toBe('Hello-128');
        expect(Math.abs(vertical.regionAngle - 68)).toBeLessThan(5);

        const flipped = detectAndVectorize(rasterizeBarcode('CODE-128', 'Hello-128', { angleDeg: 180, evenRunJitter: 0.9 }));
        expect(flipped.ok).toBe(true);
        expect(flipped.engine).toBe('decode');
        expect(flipped.format).toBe('CODE-128');
        expect(flipped.value).toBe('Hello-128');
        // 全局 runsToBits 兜底同样保留整串反转能力（180° 倒放基础）
        const base = rasterizeBarcode('CODE-128', 'Hello-128').built;
        const runs: number[] = [];
        for (let i = 0; i < base.bits.length;) {
            let j = i;
            while (j + 1 < base.bits.length && base.bits[j + 1] === base.bits[i]) j++;
            runs.push((j - i + 1) * 3);
            i = j + 1;
        }
        expect(decodeRunPattern(runs.slice().reverse())).toBeNull(); // 以白空开头不属于标准扫描起点
        expect(decodeRunPattern(runs.slice(1, -1).reverse())).toMatchObject({ format: 'CODE-128', value: 'Hello-128' });
    }, 60000);

    it('(c) ITF-14 / CODABAR / EAN-13 生成→识别闭环', () => {
        const itfBuilt = buildBarcodeScene({ format: 'ITF-14', value: '0001234567890', showText: false });
        expect(itfBuilt.checkDigit).toBe('5');
        const itf = detectAndVectorize(rasterizeBarcode('ITF-14', '0001234567890'));
        expect(itf.ok).toBe(true);
        expect(itf.engine).toBe('decode');
        expect(itf.format).toBe('ITF-14');
        expect(itf.value).toBe('0001234567890');
        expect(itf.checkDigit).toBe('5');

        const codabar = detectAndVectorize(rasterizeBarcode('CODABAR', '123456789'));
        expect(codabar.ok).toBe(true);
        expect(codabar.engine).toBe('decode');
        expect(codabar.format).toBe('CODABAR');
        expect(codabar.value).toBe('A123456789A');

        const eanBuilt = buildBarcodeScene({ format: 'EAN-13', value: '590123412345', showText: false });
        expect(eanBuilt.checkDigit).toBe('7');
        const ean = detectAndVectorize(rasterizeBarcode('EAN-13', '590123412345'));
        expect(ean.ok).toBe(true);
        expect(ean.engine).toBe('decode');
        expect(ean.format).toBe('EAN-13');
        expect(ean.value).toBe('590123412345');
        expect(ean.checkDigit).toBe('7');
    }, 60000);
});
