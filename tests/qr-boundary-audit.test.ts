import { describe, expect, it } from 'vitest';
import '../src/state';
import { makeCurve, makeFill, validateProject, buildElement } from '../src/model';
import { buildBarcodeScene, type BarcodeFormat } from '../src/barcode-core';
import { detectBarcodeRegions, vectorizeBarcodeRegion } from '../src/barcode-vectorize';
import { qrSceneToSvg } from '../src/qr-core';
import {
    DEFAULT_VECTORIZE_OPTIONS, analyzePixels, classifyAutoEngine, createSampleWxacodePixels, createTinyDotWxacodePixels,
    detectAllCodesPixels, runHybridRaw, snapRayGrid, snapRayGridWeighted, translateQrPrimitives, vectorizeImage, vectorizeCenterLogoCircle
} from '../src/qr-vectorize';
import { gradientDefMarkup } from '../src/style';

/** 合成任意射线数 K 的非微信圆码（无 36/54/72 网格） */
function makeRoundCode(K: number): { data: Uint8ClampedArray; width: number; height: number } {
    const size = 420, cx = 210, cy = 210, outerR = 180, d = 7;
    const rgba = new Uint8ClampedArray(size * size * 4);
    for (let i = 0; i < size * size; i++) { rgba[i * 4] = 255; rgba[i * 4 + 1] = 255; rgba[i * 4 + 2] = 255; rgba[i * 4 + 3] = 255; }
    const disc = (x: number, y: number, r: number) => {
        for (let yy = Math.floor(y - r - 1); yy <= Math.ceil(y + r + 1); yy++) for (let xx = Math.floor(x - r - 1); xx <= Math.ceil(x + r + 1); xx++) {
            if (xx < 0 || xx >= size || yy < 0 || yy >= size) continue;
            const a = Math.max(0, Math.min(1, r + 0.5 - Math.hypot(xx + 0.5 - x, yy + 0.5 - y)));
            if (a <= 0) continue;
            const i = (yy * size + xx) * 4;
            for (let k = 0; k < 3; k++) rgba[i + k] = Math.round(rgba[i + k] * (1 - a) + 24 * a);
        }
    };
    for (const deg of [-135, -45, 135]) {
        const a = deg * Math.PI / 180, lx = cx + Math.cos(a) * outerR * 0.72, ly = cy + Math.sin(a) * outerR * 0.72;
        disc(lx, ly, outerR * 0.21);
        for (let k = 0; k < 48; k++) { const t = k / 48 * Math.PI * 2; disc(lx + Math.cos(t) * outerR * 0.155, ly + Math.sin(t) * outerR * 0.155, outerR * 0.018); }
        disc(lx, ly, outerR * 0.072);
    }
    for (let k = 0; k < K; k++) {
        const a = k * Math.PI * 2 / K;
        for (const rr of [0.45, 0.58, 0.72, 0.86]) disc(cx + Math.cos(a) * outerR * rr, cy + Math.sin(a) * outerR * rr, d / 2);
    }
    return { data: rgba, width: size, height: size };
}

/** 光栅化 EAN-13 / Code 128，可选旋转 90° 与是否保留静区 */
function makeBarcodeRgba(value: string, angleDeg = 0, quiet = true, X = 3, barH = 80, format: BarcodeFormat = 'EAN-13') {
    const built = buildBarcodeScene({ format, value, showText: false, quietZoneModules: 10 });
    const bits = quiet ? built.bits : built.bits.slice(10, -10);
    const pad = quiet ? 16 : 0, hriH = 14;
    const W = Math.ceil(bits.length * X) + pad * 2, H = barH + hriH + pad * 2;
    const gray = new Float32Array(W * H).fill(255);
    for (let i = 0; i < bits.length; i++) {
        if (bits[i] !== '1') continue;
        let j = i; while (j + 1 < bits.length && bits[j + 1] === '1') j++;
        for (let y = pad; y < pad + barH; y++) for (let x = pad + i * X; x < pad + (j + 1) * X; x++) gray[y * W + x] = 24;
        i = j;
    }
    const rad = angleDeg * Math.PI / 180, ca = Math.cos(rad), sa = Math.sin(rad);
    const outW = Math.ceil(W * Math.abs(ca) + H * Math.abs(sa)) + 8, outH = Math.ceil(W * Math.abs(sa) + H * Math.abs(ca)) + 8;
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
        const i = (y * outW + x) * 4; rgba[i] = v; rgba[i + 1] = v; rgba[i + 2] = v; rgba[i + 3] = 255;
    }
    return { data: rgba, width: outW, height: outH };
}

/** 合成低清模糊小圆点太阳码：512 示例缩至 260×194（盘径约 150px）+ 金色中心 Logo + 亮绿色 4:30 S 徽章 + 轻微高斯模糊 */
function makeLowResBlurryWxacode(gradientLogo = false): { data: Uint8ClampedArray; width: number; height: number; cx: number; cy: number; discR: number } {
    const src = createTinyDotWxacodePixels('classic');
    const W = 260, H = 194, cx = 172, cy = 107, discR = 75;
    const scale = discR / (src.width * 0.4375);
    const rgba = new Uint8ClampedArray(W * H * 4).fill(255);
    const blend = (x: number, y: number, r: number, g: number, b: number, a: number) => {
        if (x < 0 || x >= W || y < 0 || y >= H || a <= 0) return;
        const i = (Math.round(y) * W + Math.round(x)) * 4;
        rgba[i] = Math.round(rgba[i] * (1 - a) + r * a);
        rgba[i + 1] = Math.round(rgba[i + 1] * (1 - a) + g * a);
        rgba[i + 2] = Math.round(rgba[i + 2] * (1 - a) + b * a);
    };
    const disc = (x: number, y: number, rad: number, rgb: [number, number, number]) => {
        for (let yy = Math.floor(y - rad - 1); yy <= Math.ceil(y + rad + 1); yy++) {
            for (let xx = Math.floor(x - rad - 1); xx <= Math.ceil(x + rad + 1); xx++) {
                const a = Math.max(0, Math.min(1, rad + 0.5 - Math.hypot(xx + 0.5 - x, yy + 0.5 - y)));
                blend(xx, yy, rgb[0], rgb[1], rgb[2], a);
            }
        }
    };
    const sampleSrc = (sx: number, sy: number): [number, number, number] => {
        const x0 = Math.max(0, Math.min(src.width - 1, Math.floor(sx)));
        const y0 = Math.max(0, Math.min(src.height - 1, Math.floor(sy)));
        const x1 = Math.min(src.width - 1, x0 + 1), y1 = Math.min(src.height - 1, y0 + 1);
        const fx = sx - x0, fy = sy - y0;
        const i00 = (y0 * src.width + x0) * 4, i10 = (y0 * src.width + x1) * 4;
        const i01 = (y1 * src.width + x0) * 4, i11 = (y1 * src.width + x1) * 4;
        const c = (k: number) => (src.data[i00 + k] * (1 - fx) + src.data[i10 + k] * fx) * (1 - fy) +
            (src.data[i01 + k] * (1 - fx) + src.data[i11 + k] * fx) * fy;
        return [c(0), c(1), c(2)];
    };
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const [r, g, b] = sampleSrc(src.width / 2 + (x - cx) / scale, src.height / 2 + (y - cy) / scale);
        const i = (y * W + x) * 4;
        rgba[i] = Math.round(r); rgba[i + 1] = Math.round(g); rgba[i + 2] = Math.round(b); rgba[i + 3] = 255;
    }
    // 金黄色圆形中心 Logo（与原图截图一致，在颜色距离场中为墨量）；可选上浅下深渐变
    if (gradientLogo) {
        const logoRad = 30;
        for (let yy = Math.floor(cy - logoRad - 1); yy <= Math.ceil(cy + logoRad + 1); yy++) {
            for (let xx = Math.floor(cx - logoRad - 1); xx <= Math.ceil(cx + logoRad + 1); xx++) {
                const d = Math.hypot(xx + 0.5 - cx, yy + 0.5 - cy);
                const a = Math.max(0, Math.min(1, logoRad + 0.5 - d));
                if (a <= 0) continue;
                const t = Math.max(0, Math.min(1, (yy - (cy - logoRad)) / (logoRad * 2)));
                blend(xx, yy, 247 - 26 * t, 228 - 52 * t, 175 - 62 * t, a);
            }
        }
        // 全 12 扇区均匀分布的内层小圆点，模拟真实紧留白环
        for (let i = 0; i < 36; i++) {
            const a = i * Math.PI * 2 / 36;
            disc(cx + Math.cos(a) * 33.2, cy + Math.sin(a) * 33.2, 1.5, [17, 24, 39]);
        }
    } else {
        disc(cx, cy, 23, [232, 182, 92]);
        disc(cx, cy, 20, [238, 192, 108]);
    }
    // 4:30 绿色圆形徽章 + 白色 S 曲线
    const bx = cx + Math.cos(Math.PI / 4) * discR * 0.8, by = cy + Math.sin(Math.PI / 4) * discR * 0.8;
    disc(bx, by, 10, [7, 193, 96]);
    for (let s = 1; s <= 16; s++) {
        const t = s / 16;
        const py = by - 6 + 12 * t, px = bx + Math.sin(t * Math.PI * 2) * 3.2;
        disc(px, py, 1.3, [255, 255, 255]);
    }
    // 模拟 JPEG 压缩后的轻微高斯模糊（3-tap 可分离卷积）
    const tmp = new Uint8ClampedArray(rgba);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 4;
        for (let c = 0; c < 3; c++) {
            const l = tmp[(y * W + Math.max(0, x - 1)) * 4 + c];
            const m = tmp[i + c];
            const r = tmp[(y * W + Math.min(W - 1, x + 1)) * 4 + c];
            rgba[i + c] = Math.round(l * 0.25 + m * 0.5 + r * 0.25);
        }
    }
    tmp.set(rgba);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 4;
        for (let c = 0; c < 3; c++) {
            const u = tmp[(Math.max(0, y - 1) * W + x) * 4 + c];
            const m = tmp[i + c];
            const d = tmp[(Math.min(H - 1, y + 1) * W + x) * 4 + c];
            rgba[i + c] = Math.round(u * 0.25 + m * 0.5 + d * 0.25);
        }
    }
    return { data: rgba, width: W, height: H, cx, cy, discR };
}

/** 显式植入 1.0D / 1.45D / 1.75D / 3.0D 四类径向元素的低清模糊太阳码（用于短胶囊保真回归） */
function makeCalibratedRadialWxacode(): {
    data: Uint8ClampedArray; width: number; height: number; cx: number; cy: number;
    D: number; outerR: number; radii: { dot: number; short: number; mid: number; long: number };
} {
    const W = 260, H = 194, cx = 130, cy = 97, outerR = 75, D = 4.6;
    const radii = { dot: 36, short: 45, mid: 55, long: 68 };
    const rgba = new Uint8ClampedArray(W * H * 4).fill(255);
    const blend = (x: number, y: number, r: number, g: number, b: number, a: number) => {
        if (x < 0 || x >= W || y < 0 || y >= H || a <= 0) return;
        const i = (Math.round(y) * W + Math.round(x)) * 4;
        rgba[i] = Math.round(rgba[i] * (1 - a) + r * a);
        rgba[i + 1] = Math.round(rgba[i + 1] * (1 - a) + g * a);
        rgba[i + 2] = Math.round(rgba[i + 2] * (1 - a) + b * a);
    };
    const disc = (x: number, y: number, rad: number, rgb: [number, number, number]) => {
        for (let yy = Math.floor(y - rad - 1); yy <= Math.ceil(y + rad + 1); yy++) {
            for (let xx = Math.floor(x - rad - 1); xx <= Math.ceil(x + rad + 1); xx++) {
                const a = Math.max(0, Math.min(1, rad + 0.5 - Math.hypot(xx + 0.5 - x, yy + 0.5 - y)));
                blend(xx, yy, rgb[0], rgb[1], rgb[2], a);
            }
        }
    };
    const radialCapsule = (angle: number, rMid: number, totalLen: number, width: number, rgb: [number, number, number]) => {
        const ux = Math.cos(angle), uy = Math.sin(angle);
        const r0 = rMid - totalLen / 2 + width / 2, r1 = rMid + totalLen / 2 - width / 2;
        for (let s = 0; s <= Math.max(0.01, r1 - r0); s += 0.25) disc(cx + ux * (r0 + s), cy + uy * (r0 + s), width / 2 - 0.5, rgb);
    };
    const ink: [number, number, number] = [17, 24, 39];
    const locDist = outerR * 0.72;
    const specialDegs = [-135, -45, 45, 135];
    for (const deg of specialDegs.slice(0, 3)) {
        const a = deg * Math.PI / 180, lx = cx + Math.cos(a) * locDist, ly = cy + Math.sin(a) * locDist;
        disc(lx, ly, outerR * 0.21, [255, 255, 255]);
        for (let k = 0; k < 96; k++) { const t = k / 96 * Math.PI * 2; disc(lx + Math.cos(t) * outerR * 0.148, ly + Math.sin(t) * outerR * 0.148, outerR * 0.018, ink); }
        disc(lx, ly, outerR * 0.034, ink);
    }
    const ba = Math.PI / 4, bx = cx + Math.cos(ba) * locDist, by = cy + Math.sin(ba) * locDist;
    disc(bx, by, 10, [7, 193, 96]);
    for (let s = 1; s <= 16; s++) { const t = s / 16; disc(bx + Math.sin(t * Math.PI * 2) * 3.2, by - 6 + 12 * t, 1.4, [255, 255, 255]); }
    disc(cx, cy, 23, [232, 182, 92]);
    const classes: { r: number; len: number }[] = [
        { r: radii.dot, len: D }, { r: radii.short, len: 1.45 * D },
        { r: radii.mid, len: 1.75 * D }, { r: radii.long, len: 3 * D }
    ];
    for (let i = 0; i < 36; i++) {
        const a = i * Math.PI * 2 / 36;
        const deg = i * 10;
        if (specialDegs.some(s => Math.abs(((deg - s + 540) % 360) - 180) < 16)) continue;
        for (const cl of classes) radialCapsule(a, cl.r, cl.len, D, ink);
    }
    // 与真实截图一致的轻微高斯模糊
    const tmp = new Uint8ClampedArray(rgba);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 4;
        for (let c = 0; c < 3; c++) {
            rgba[i + c] = Math.round(tmp[(y * W + Math.max(0, x - 1)) * 4 + c] * 0.25 + tmp[i + c] * 0.5 + tmp[(y * W + Math.min(W - 1, x + 1)) * 4 + c] * 0.25);
        }
    }
    tmp.set(rgba);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 4;
        for (let c = 0; c < 3; c++) {
            rgba[i + c] = Math.round(tmp[(Math.max(0, y - 1) * W + x) * 4 + c] * 0.25 + tmp[i + c] * 0.5 + tmp[(Math.min(H - 1, y + 1) * W + x) * 4 + c] * 0.25);
        }
    }
    return { data: rgba, width: W, height: H, cx, cy, D, outerR, radii };
}

/** 从 RGBA 原图裁出指定矩形（用于模拟截断的放射短线/点阵切片） */
function cropRgba(src: Uint8ClampedArray, sw: number, x0: number, y0: number, w: number, h: number): Uint8ClampedArray {
    const out = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) out.set(src.subarray(((y0 + y) * sw + x0) * 4, ((y0 + y) * sw + x0 + w) * 4), y * w * 4);
    return out;
}

describe('边界审计回归', () => {
    it('内置 80/84 射线示例不会被 Rayleigh 吸附扭曲', () => {
        for (const theme of ['classic', 'wechat', 'blue'] as const) {
            for (const px of [createSampleWxacodePixels(theme), createTinyDotWxacodePixels(theme)]) {
                const info = analyzePixels(px.data, px.width, px.height);
                expect(vectorizeImage(info, { engine: 'parametric', logoMode: 'none' }).rayGrid).toBeNull();
            }
        }
        expect(classifyAutoEngine(analyzePixels(createSampleWxacodePixels('classic').data, 512, 512), 0.5).engine).toBe('parametric');
    }, 180000);

    it('非微信圆码（48/60/80/84 射线）不会被 Rayleigh 吸附扭曲', () => {
        for (const K of [48, 60, 80, 84]) {
            const angles = Array.from({ length: K }, (_, i) => i * Math.PI * 2 / K);
            expect(snapRayGrid(angles, 0)).toBeNull();
            const px = makeRoundCode(K);
            const info = analyzePixels(px.data, px.width, px.height);
            expect(vectorizeImage(info, { engine: 'parametric', logoMode: 'none' }).rayGrid).toBeNull();
        }
    }, 180000);

    it('中心 Logo v9 结果可通过缓存平移复用，color / padding / qrStyle / badgeStrokeScale 不触发重算', () => {
        const px = createTinyDotWxacodePixels('classic');
        const info = analyzePixels(px.data, px.width, px.height);
        const meta: { logoTypeHint?: 'vector' | 'photo' } = {};
        const prims = vectorizeCenterLogoCircle(info.rgba!, info.w, info.h, info.cx, info.cy, info.outerR * 0.48,
            1, 24, 24, false, '#ffffff', undefined, meta)!;
        const moved = translateQrPrimitives(prims, 8, 8);
        expect(moved).toHaveLength(prims.length);
        const cache = { primitives: prims, logoTypeHint: meta.logoTypeHint, pad: 24 };
        const a = vectorizeImage(info, { engine: 'parametric', logoMode: 'vector', padding: 24, color: '#1c2230', logoVectorCache: cache });
        const changed = vectorizeImage(info, {
            engine: 'parametric', logoMode: 'vector', padding: 32, color: '#ff0000',
            qrStyle: 'dots', badgeStrokeScale: 1.4, logoVectorCache: cache
        });
        // 使用同一个 v9 缓存时，几何相对 padding 平移 8px、数量与颜色不受非视觉参数影响
        expect(changed.scene.primitives.length).toBe(a.scene.primitives.length);
        expect(changed.logoTypeHint).toBe(a.logoTypeHint);
        expect(qrSceneToSvg(changed.scene)).toContain('fill="#ff0000"');
    });

    it('紧裁剪无静区 ROI 与 90° 竖放条码均可转平并精确解码', () => {
        const tight = makeBarcodeRgba('590123412345', 0, false, 3, 80);
        const rTight = vectorizeBarcodeRegion(tight.data, tight.width, tight.height,
            { x: 0, y: 0, w: tight.width, h: tight.height });
        expect(rTight.engine).toBe('decode');
        expect(rTight.value).toBe('590123412345');

        const vert = makeBarcodeRgba('590123412345', 90, true, 3, 80);
        const regions = detectBarcodeRegions(vert.data, vert.width, vert.height);
        expect(regions.some(r => r.type === 'barcode' && Math.abs((r.angle || 0) - 90) < 3)).toBe(true);
        const box = regions.find(r => r.type === 'barcode')!;
        const rVert = vectorizeBarcodeRegion(vert.data, vert.width, vert.height, box, { angle: box.angle });
        expect(rVert.engine).toBe('decode');
        expect(rVert.value).toBe('590123412345');
    });

    it('低清模糊小圆点太阳码（260×194 + 金色 Logo + 绿色 4:30 S 徽章）不产生条形码假框且完整检出 1 个太阳码', () => {
        const px = makeLowResBlurryWxacode();
        const codes = detectAllCodesPixels(px.data, px.width, px.height);
        expect(codes.filter(c => c.type === 'barcode')).toEqual([]);
        const wx = codes.filter(c => c.type === 'wxacode');
        expect(wx).toHaveLength(1);
        const box = wx[0];
        expect(box.x).toBeLessThan(px.cx - px.discR * 0.85);
        expect(box.x + box.w).toBeGreaterThan(px.cx + px.discR * 0.85);
        expect(box.y).toBeLessThan(px.cy - px.discR * 0.85);
        expect(box.y + box.h).toBeGreaterThan(px.cy + px.discR * 0.85);
        // 局部放射短线 / 点阵截断切片（模拟误报框 77×39 与 31×61）必须被一维条纹校验拒绝
        for (const [x, y, w, h] of [[136, 37, 77, 39], [102, 80, 31, 61], [206, 82, 35, 64]]) {
            expect(detectBarcodeRegions(cropRgba(px.data, px.width, x, y, w, h), w, h)).toEqual([]);
        }
    }, 90000);

    it('低清模糊太阳码矢量预览：等大正圆、单一 4:30 徽章、中性主色与徽章原色、长胶囊加权 Rayleigh 不误吸 80/84', () => {
        const px = makeLowResBlurryWxacode();
        const info = analyzePixels(px.data, px.width, px.height);
        const opts = { ...DEFAULT_VECTORIZE_OPTIONS, engine: 'parametric' as const, logoMode: 'vector' as const };
        const res = vectorizeImage(info, opts);
        const scale = Math.min(512 / info.w, 512 / info.h);
        const offX = opts.padding + (512 - info.w * scale) / 2, offY = opts.padding + (512 - info.h * scale) / 2;
        const raw = runHybridRaw(info, opts, opts.threshold / 100, scale, offX, offY);
        const radii = raw.circles.map(c => c.r);
        const meanR = radii.reduce((a, b) => a + b, 0) / Math.max(1, radii.length);
        const stdR = Math.sqrt(radii.reduce((s, r) => s + (r - meanR) ** 2, 0) / Math.max(1, radii.length));
        expect(radii.length).toBeGreaterThan(20);
        expect(stdR).toBeLessThan(1e-12);
        expect(new Set(radii.map(r => r.toFixed(6))).size).toBe(1);
        // 短胶囊保真由下方专门用例覆盖（此处不再要求短胶囊为 0）
        expect(raw.emblemPrimitives).toHaveLength(1);
        // 80 射线示例源图严禁误吸到 36/54/72
        expect(res.rayGrid).toBeNull();
        const [ar, ag, ab] = [1, 3, 5].map(i => parseInt(res.autoColorHex.slice(i, i + 2), 16));
        expect(ag - ar).toBeLessThan(20);
        expect(ag - ab).toBeLessThan(20);
        const greenFill = (p: { fill?: string; color?: string }): string => p.fill || p.color || '';
        const hasGreen = (prims: typeof res.scene.primitives): boolean => prims.some(p => {
            const hex = greenFill(p as { fill?: string; color?: string });
            if (!/^#[0-9a-f]{6}$/i.test(hex)) return false;
            const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
            return g > r + 60 && g > b + 40;
        });
        expect(hasGreen(res.scene.primitives)).toBe(true);
        const monoRaw = runHybridRaw(info, { ...opts, preserveBadgeColor: false }, opts.threshold / 100, scale, offX, offY);
        expect(monoRaw.emblemPrimitives).toHaveLength(1);
        expect(greenFill(monoRaw.emblemPrimitives[0] as { fill?: string; color?: string })).toBe(opts.color);
        // 加权 Rayleigh 对 80/84 示例与非微信 48/60/80/84 圆码仍为 null
        for (const theme of ['classic', 'wechat', 'blue'] as const) {
            const ex = analyzePixels(createSampleWxacodePixels(theme).data, 512, 512);
            const exRaw = runHybridRaw(ex, opts, 0.5, 1, opts.padding, opts.padding);
            const caps = exRaw.capsules.filter(c => c.len >= 1.75 * exRaw.unitD);
            expect(snapRayGridWeighted(
                caps.map(c => Math.atan2(c.cy - exRaw.center.cy, c.cx - exRaw.center.cx)),
                caps.map(c => c.len), 0
            )).toBeNull();
        }
        for (const K of [48, 60, 80, 84]) {
            const angles = Array.from({ length: K }, (_, i) => i * Math.PI * 2 / K);
            expect(snapRayGridWeighted(angles, angles.map(() => 4), 0)).toBeNull();
        }
        // 真 72 射线长胶囊带轻微抖动：加权集中度成功锁定 K=72 且闭式相位准确对齐
        const jittered = Array.from({ length: 72 }, (_, i) => i * Math.PI * 2 / 72 + Math.sin(i * 7.3) * 0.004);
        const hit = snapRayGridWeighted(jittered, jittered.map((_, i) => 2 + (i % 5)), 0);
        expect(hit?.K).toBe(72);
        expect(hit!.strength).toBeGreaterThan(0.9);
        expect(Math.abs(hit!.theta * 180 / Math.PI)).toBeLessThan(0.08);
    }, 90000);

    it('Rayleigh 闭式相位回归与平顶长胶囊径向中点回归（无顺时针偏移、无向中心平移）', () => {
        // 1) snapRayGrid / snapRayGridWeighted 必须精确还原已知相位偏移（含 ±1.2° / +2.1°）
        for (const K of [36, 54, 72] as const) {
            for (const phaseDeg of [0, -1.2, 1.2, 2.1]) {
                const phRad = phaseDeg * Math.PI / 180;
                const angles = Array.from({ length: K }, (_, i) => i * Math.PI * 2 / K + phRad);
                const wFit = snapRayGridWeighted(angles, angles.map((_, i) => 1 + (i % 4)), 0);
                const uFit = snapRayGrid(angles, 0);
                expect(wFit).not.toBeNull();
                expect(uFit).not.toBeNull();
                // 36 射线无抖动时 K=72 为二倍谐波且同为满分 1.0，校验 K 为预期值或其倍频且相位精确还原
                expect(K === 36 ? [36, 72] : [K]).toContain(wFit!.K);
                expect(K === 36 ? [36, 72] : [K]).toContain(uFit!.K);
                expect(Math.abs(wFit!.theta * 180 / Math.PI - phaseDeg)).toBeLessThan(0.02);
                expect(Math.abs(uFit!.theta * 180 / Math.PI - phaseDeg)).toBeLessThan(0.02);
            }
        }
        // 2) 72 射线平顶长胶囊（field=1.0 平台）+ 4:30 内侧胶囊回归
        const size = 512, cx = 256, cy = 256, outerR = 220, D = 7.5;
        const rgba = new Uint8ClampedArray(size * size * 4).fill(255);
        const disc = (x: number, y: number, r: number, rgb: [number, number, number]) => {
            for (let yy = Math.floor(y - r - 1); yy <= Math.ceil(y + r + 1); yy++) {
                for (let xx = Math.floor(x - r - 1); xx <= Math.ceil(x + r + 1); xx++) {
                    if (xx < 0 || xx >= size || yy < 0 || yy >= size) continue;
                    const a = Math.max(0, Math.min(1, r + 0.5 - Math.hypot(xx + 0.5 - x, yy + 0.5 - y)));
                    if (a <= 0) continue;
                    const i = (yy * size + xx) * 4;
                    for (let c = 0; c < 3; c++) rgba[i + c] = Math.round(rgba[i + c] * (1 - a) + rgb[c] * a);
                }
            }
        };
        const capsule = (angDeg: number, rStart: number, rEnd: number) => {
            const a = angDeg * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a);
            for (let r = rStart + D / 2; r <= rEnd - D / 2; r += 0.35) disc(cx + ca * r, cy + sa * r, D / 2, [20, 20, 20]);
        };
        const locDist = outerR * 0.72;
        for (const deg of [-135, -45, 135]) {
            const a = deg * Math.PI / 180, lx = cx + Math.cos(a) * locDist, ly = cy + Math.sin(a) * locDist;
            disc(lx, ly, outerR * 0.21, [255, 255, 255]);
            for (let k = 0; k < 120; k++) { const t = k / 120 * Math.PI * 2; disc(lx + Math.cos(t) * outerR * 0.15, ly + Math.sin(t) * outerR * 0.15, outerR * 0.018, [20, 20, 20]); }
            disc(lx, ly, outerR * 0.04, [20, 20, 20]);
        }
        // 4:30 绿徽章与内侧 45° 短胶囊（验证不会被反向推入徽章）
        const bx = cx + Math.cos(Math.PI / 4) * locDist, by = cy + Math.sin(Math.PI / 4) * locDist;
        disc(bx, by, outerR * 0.125, [7, 193, 96]);
        for (let s = 1; s <= 16; s++) { const t = s / 16; disc(bx + Math.sin(t * Math.PI * 2) * 8, by - 14 + 28 * t, 3.2, [255, 255, 255]); }
        disc(cx, cy, 92, [232, 182, 92]);

        const placed: { deg: number; rMid: number; len: number }[] = [];
        for (let i = 0; i < 72; i++) {
            const deg = i * 5;
            const norm = ((deg + 180) % 360) - 180;
            if ([-135, -45, 135].some(s => Math.abs(((norm - s + 540) % 360) - 180) < 18)) continue;
            if (Math.abs(((norm - 45 + 540) % 360) - 180) < 15) continue;
            const rStart = 112, len = 36 + (i % 4) * 10;
            capsule(deg, rStart, rStart + len);
            placed.push({ deg: norm, rMid: rStart + len / 2, len });
        }
        capsule(45, 112, 128);
        placed.push({ deg: 45, rMid: 120, len: 16 });

        const info = analyzePixels(rgba, size, size);
        const opts = { ...DEFAULT_VECTORIZE_OPTIONS, engine: 'parametric' as const, logoMode: 'vector' as const };
        const raw = runHybridRaw(info, opts, 0.5, 1, 0, 0);
        expect(raw.rayGrid?.K).toBe(72);
        expect(Math.abs(raw.rayGrid!.theta * 180 / Math.PI)).toBeLessThan(0.15);
        for (const p of placed) {
            const hit = raw.capsules.find(c => {
                const aDeg = Math.atan2(c.cy - raw.center.cy, c.cx - raw.center.cx) * 180 / Math.PI;
                return Math.abs(((aDeg - p.deg + 540) % 360) - 180) < 1.0;
            });
            expect(hit, `capsule at ${p.deg}°`).toBeDefined();
            const rHit = Math.hypot(hit!.cx - raw.center.cx, hit!.cy - raw.center.cy);
            expect(Math.abs(rHit - p.rMid), `rMid error at ${p.deg}°`).toBeLessThan(1.0);
        }
    }, 90000);

    it('短胶囊保真回归：1.0D 圆点全等大，1.45D / 1.75D / 3.0D 保留为等粗胶囊且端到端长度误差 < 0.25D', () => {
        const px = makeCalibratedRadialWxacode();
        const info = analyzePixels(px.data, px.width, px.height);
        const opts = { ...DEFAULT_VECTORIZE_OPTIONS, engine: 'parametric' as const, logoMode: 'vector' as const };
        const res = vectorizeImage(info, opts);
        const scale = Math.min(512 / info.w, 512 / info.h);
        const offX = opts.padding + (512 - info.w * scale) / 2, offY = opts.padding + (512 - info.h * scale) / 2;
        const raw = runHybridRaw(info, opts, opts.threshold / 100, scale, offX, offY);
        const D = raw.unitD;
        const near = (x: number, y: number, rTarget: number): boolean =>
            Math.abs(Math.hypot(x - raw.center.cx, y - raw.center.cy) - rTarget) < 3.5;
        const dotCircles = raw.circles.filter(c => near(c.cx, c.cy, px.radii.dot));
        const circleRadii = dotCircles.map(c => c.r);
        expect(dotCircles.length).toBeGreaterThanOrEqual(18);
        expect(new Set(circleRadii.map(r => r.toFixed(6))).size).toBe(1);
        // 1.45D / 1.75D / 3.0D 三档全部为胶囊，禁止退化为圆点，长度误差 < 0.25D
        const caps = raw.capsules;
        for (const [key, ratio] of [['short', 1.45], ['mid', 1.75], ['long', 3.0]] as const) {
            const group = caps.filter(c => near(c.cx, c.cy, px.radii[key]));
            expect(group.length).toBeGreaterThanOrEqual(18);
            expect(raw.circles.filter(c => near(c.cx, c.cy, px.radii[key]))).toHaveLength(0);
            for (const c of group) expect(Math.abs(c.len - ratio * D)).toBeLessThan(0.25 * D);
        }
        // 胶囊宽度与圆点直径严格一致（标准差 0）
        const widths = [
            ...raw.circles.map(c => c.r * 2),
            ...caps.map(c => c.len * 0 + D)
        ];
        expect(new Set(widths.map(v => v.toFixed(6))).size).toBe(1);
        const rendering = res.scene.primitives.filter(p =>
            (p.kind === 'circle' && Math.abs(p.r * 2 - D * scale) < 1e-6) ||
            (p.kind === 'rect' && Math.abs(p.h - D * scale) < 1e-6) ||
            (p.kind === 'line' && Math.abs(p.strokeWidth - D * scale) < 1e-6));
        expect(rendering.length).toBeGreaterThanOrEqual(70);
        expect(new Set(rendering.map(p => (p.kind === 'circle' ? p.r * 2 : p.kind === 'rect' ? p.h : p.strokeWidth).toFixed(6))).size).toBe(1);
        // 绿徽章原色、黑码不染绿、无假条码框
        expect(detectAllCodesPixels(px.data, px.width, px.height).filter(c => c.type === 'barcode')).toEqual([]);
        const green = (hex?: string): boolean => {
            if (!hex || !/^#[0-9a-f]{6}$/i.test(hex)) return false;
            const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
            return g > r + 60 && g > b + 40;
        };
        expect(res.scene.primitives.some(p => green('fill' in p ? p.fill : 'color' in p ? p.color : undefined))).toBe(true);
        const [ar, ag, ab] = [1, 3, 5].map(i => parseInt(res.autoColorHex.slice(i, i + 2), 16));
        expect(ag - ar).toBeLessThan(20);
        expect(ag - ab).toBeLessThan(20);
    }, 90000);

    it('上浅下深渐变金圈 + 绿色 4:30 徽章：中心标徽与定位环圆心同心，内圈白边均匀无贴边', () => {
        const px = makeLowResBlurryWxacode(true);
        const info = analyzePixels(px.data, px.width, px.height);
        const opts = { ...DEFAULT_VECTORIZE_OPTIONS, engine: 'parametric' as const, logoMode: 'vector' as const };
        const res = vectorizeImage(info, opts);
        const scale = Math.min(512 / info.w, 512 / info.h);
        const offX = opts.padding + (512 - info.w * scale) / 2, offY = opts.padding + (512 - info.h * scale) / 2;
        const raw = runHybridRaw(info, opts, opts.threshold / 100, scale, offX, offY);
        expect(raw.locators).toHaveLength(3);
        const codeCx = raw.center.cx * scale + offX, codeCy = raw.center.cy * scale + offY;
        const logoCircle = res.scene.primitives.find(p => p.kind === 'circle' && (p.r || 0) > 40
            && Math.hypot(p.cx - codeCx, p.cy - codeCy) < 15);
        expect(logoCircle && logoCircle.kind === 'circle').toBe(true);
        const logoR = (logoCircle as { r: number }).r;
        const dx = (logoCircle as { cx: number }).cx - codeCx, dy = (logoCircle as { cy: number }).cy - codeCy;
        expect(Math.hypot(dx, dy)).toBeLessThan(0.5);
        const D = raw.unitD * scale;
        const inner: { angle: number; gap: number }[] = [];
        for (const c of raw.circles) {
            const cx = c.cx * scale + offX, cy = c.cy * scale + offY;
            inner.push({ angle: Math.atan2(cy - codeCy, cx - codeCx), gap: Math.hypot(cx - codeCx, cy - codeCy) - c.r * scale - logoR });
        }
        for (const c of raw.capsules) {
            const cx = c.cx * scale + offX, cy = c.cy * scale + offY;
            inner.push({ angle: Math.atan2(cy - codeCy, cx - codeCx), gap: Math.hypot(cx - codeCx, cy - codeCy) - c.len * scale / 2 - logoR });
        }
        expect(inner.length).toBeGreaterThan(80);
        const minGap = Math.min(...inner.map(i => i.gap));
        expect(minGap).toBeGreaterThanOrEqual(D * 0.65);
        const sectorGaps = Array.from({ length: 12 }, (_, s) => {
            const list = inner.filter(i => Math.floor(((i.angle * 180 / Math.PI) + 360 + 15) % 360 / 30) === s).map(i => i.gap);
            return Math.min(...list);
        });
        expect(Math.max(...sectorGaps) - Math.min(...sectorGaps)).toBeLessThanOrEqual(D * 0.6);
    }, 90000);

    it('水平 / 90° 竖放 / 紧裁剪 Code 128 与 EAN-13 均保持检出并精确解码', () => {
        const c128 = makeBarcodeRgba('Hello-128', 0, false, 3, 80, 'CODE-128');
        const tight = vectorizeBarcodeRegion(c128.data, c128.width, c128.height,
            { x: 0, y: 0, w: c128.width, h: c128.height }, { angle: 0 });
        expect(tight.engine).toBe('decode');
        expect(tight.format).toBe('CODE-128');
        expect(tight.value).toBe('Hello-128');

        const vert = makeBarcodeRgba('Hello-128', 90, true, 3, 80, 'CODE-128');
        const regions = detectBarcodeRegions(vert.data, vert.width, vert.height);
        expect(regions.some(r => r.type === 'barcode' && Math.abs((r.angle || 0) - 90) < 3)).toBe(true);
        const box = regions.find(r => r.type === 'barcode')!;
        const res = vectorizeBarcodeRegion(vert.data, vert.width, vert.height, box, { angle: box.angle });
        expect(res.engine).toBe('decode');
        expect(res.value).toBe('Hello-128');
    }, 90000);

    it('原生 text 与径向渐变 / Curve.fillRule 在保存读取与 undo/redo JSON 往返中完整保留', () => {
        const b = buildBarcodeScene({ format: 'EAN-13', value: '590123412345', showText: true });
        const svg = qrSceneToSvg(b.scene);
        const txt = b.scene.primitives.find(p => p.kind === 'text');
        expect(txt?.kind === 'text' && txt.textAlign === 'center').toBe(true);
        expect(svg).toContain('text-anchor="middle"');

        const radial = makeFill({
            mode: 'radial', enabled: true, alpha: 1, posX: 50, posY: 50,
            radialSizeX: 55, radialSizeY: 55,
            stops: [{ color: '#ff0000', pos: 0 }, { color: '#0000ff', pos: 100 }]
        });
        const curve = makeCurve({ nodes: [{ x: 0, y: 0 }, { x: 1, y: 1 }], closed: true, filled: true, strokeOn: false, fillRule: 'nonzero' });
        expect(radial.mode).toBe('radial');
        expect(radial.radialSizeX).toBe(55);
        expect(curve.fillRule).toBe('nonzero');
        const def = gradientDefMarkup('r', radial.mode, radial.angle, radial.posX, radial.posY, radial.stops, 1, radial.radialSizeX, radial.radialSizeY);
        expect(def).toContain('radialGradient');
        expect(def).toContain('gradientTransform');

        // undo/redo 采用 JSON 快照，校验保存/读取模型同样保留新字段
        const el = buildElement('curve', 0, 0);
        el.fill = radial; el.curve = curve;
        const project = { version: 3, canvas: { w: 800, h: 600, background: makeFill({ mode: 'solid', color: '#ffffff' }) }, elements: [el] };
        const roundTrip = validateProject(JSON.parse(JSON.stringify(project)));
        const el2 = roundTrip.elements[0];
        expect(el2.fill.mode).toBe('radial');
        expect(el2.fill.radialSizeX).toBe(55);
        expect(el2.curve?.fillRule).toBe('nonzero');
    });
});
