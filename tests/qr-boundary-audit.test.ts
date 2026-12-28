import { describe, expect, it } from 'vitest';
import '../src/state';
import { makeCurve, makeFill, validateProject, buildElement } from '../src/model';
import { buildBarcodeScene } from '../src/barcode-core';
import { detectBarcodeRegions, vectorizeBarcodeRegion } from '../src/barcode-vectorize';
import { qrSceneToSvg } from '../src/qr-core';
import {
    analyzePixels, classifyAutoEngine, createSampleWxacodePixels, createTinyDotWxacodePixels,
    snapRayGrid, translateQrPrimitives, vectorizeImage, vectorizeCenterLogoCircle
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

/** 光栅化 EAN-13，可选旋转 90° 与是否保留静区 */
function makeBarcodeRgba(value: string, angleDeg = 0, quiet = true, X = 3, barH = 80) {
    const built = buildBarcodeScene({ format: 'EAN-13', value, showText: false, quietZoneModules: 10 });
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

describe('边界审计回归', () => {
    it('内置 80/84 射线示例不会被 Rayleigh 吸附扭曲', () => {
        for (const theme of ['classic', 'wechat', 'blue'] as const) {
            for (const px of [createSampleWxacodePixels(theme), createTinyDotWxacodePixels(theme)]) {
                const info = analyzePixels(px.data, px.width, px.height);
                expect(vectorizeImage(info, { engine: 'parametric', logoMode: 'none' }).rayGrid).toBeNull();
            }
        }
        expect(classifyAutoEngine(analyzePixels(createSampleWxacodePixels('classic').data, 512, 512), 0.5).engine).toBe('parametric');
    }, 40000);

    it('非微信圆码（48/60/80/84 射线）不会被 Rayleigh 吸附扭曲', () => {
        for (const K of [48, 60, 80, 84]) {
            const angles = Array.from({ length: K }, (_, i) => i * Math.PI * 2 / K);
            expect(snapRayGrid(angles, 0)).toBeNull();
            const px = makeRoundCode(K);
            const info = analyzePixels(px.data, px.width, px.height);
            expect(vectorizeImage(info, { engine: 'parametric', logoMode: 'none' }).rayGrid).toBeNull();
        }
    }, 40000);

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
