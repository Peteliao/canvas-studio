import { describe, expect, it } from 'vitest';
import { QR_DEMO_URL, qrMatrix } from '../src/qr-core';
import {
    DEFAULT_VECTORIZE_OPTIONS, analyzePixels, applyHomography, buildAdaptiveFieldAndBin, classifyAutoEngine,
    createSamplePosterPixels, createSampleWxacodePixels, createTinyDotWxacodePixels, detectQrFindersAndOrder,
    findAllConcentricRingLocators, rasterizeQrMatrix, runHybridRaw, sampleQrMatrixAnchored,
    selectRightAngleLocatorTriplet, solveHomography, timingPatternScore, vectorizeImage,
    type QrVectorizeResult
} from '../src/qr-vectorize';
import { tryRectifyPerspectiveQr } from '../src/qr-perspective';
import { tryRectifyPerspectiveWxacode } from '../src/wxa-perspective';

type Px = { data: ArrayLike<number>; width: number; height: number };

/** 合成透视倾斜（绕 X 轴倾角 + 相机透视投影），输出 480×480 RGBA */
function warpTilt(src: Px, tiltDeg: number, outSize = 480, inPlaneDeg = 0): { data: Uint8ClampedArray; width: number; height: number } {
    const W = src.width, H = src.height;
    const th = tiltDeg * Math.PI / 180;
    const D = 3;
    const proj = (nx: number, ny: number): [number, number] => {
        const Y = ny * Math.cos(th), Z = -ny * Math.sin(th);
        const f = D / (D + Z);
        let x = nx * f, y = Y * f;
        if (inPlaneDeg) {
            const a = inPlaneDeg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
            const rx = x * c - y * s, ry = x * s + y * c;
            x = rx; y = ry;
        }
        return [x, y];
    };
    const rawAll = [-1, 1].flatMap(nx => [-1, 1].map(ny => proj(nx, ny)));
    const xs = rawAll.map(p => p[0]), ys = rawAll.map(p => p[1]);
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    const sc = (outSize * 0.9) / Math.max(maxX - minX, maxY - minY);
    const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
    const toDst = (nx: number, ny: number): [number, number] => {
        const p = proj(nx, ny);
        return [outSize / 2 + (p[0] - cx) * sc, outSize / 2 + (p[1] - cy) * sc];
    };
    const srcQ: [number, number][] = [[0, 0], [W, 0], [W, H], [0, H]];
    const dstQ: [number, number][] = [toDst(-1, -1), toDst(1, -1), toDst(1, 1), toDst(-1, 1)];
    const inv = solveHomography(dstQ, srcQ)!;
    const out = new Uint8ClampedArray(outSize * outSize * 4);
    for (let y = 0; y < outSize; y++) for (let x = 0; x < outSize; x++) {
        const i = (y * outSize + x) * 4;
        const [sx, sy] = applyHomography(inv, x + 0.5, y + 0.5);
        let r = 255, g = 255, b = 255;
        if (sx >= 0 && sx <= W - 1 && sy >= 0 && sy <= H - 1) {
            const x0 = Math.floor(sx), y0 = Math.floor(sy);
            const x1 = Math.min(W - 1, x0 + 1), y1 = Math.min(H - 1, y0 + 1);
            const fx = sx - x0, fy = sy - y0;
            const mix = (k: number): number => {
                const i00 = (y0 * W + x0) * 4 + k, i10 = (y0 * W + x1) * 4 + k;
                const i01 = (y1 * W + x0) * 4 + k, i11 = (y1 * W + x1) * 4 + k;
                return (src.data[i00] * (1 - fx) + src.data[i10] * fx) * (1 - fy) +
                    (src.data[i01] * (1 - fx) + src.data[i11] * fx) * fy;
            };
            r = mix(0); g = mix(1); b = mix(2);
        }
        out[i] = Math.round(r); out[i + 1] = Math.round(g); out[i + 2] = Math.round(b); out[i + 3] = 255;
    }
    return { data: out, width: outSize, height: outSize };
}

interface ScanSim {
    pass2Used: boolean;
    kind: 'qr' | 'wxacode' | null;
    res: QrVectorizeResult;
    rawAnchor: boolean;
    rawTiming: number;
    pass1Triplet: boolean;
}

/**
 * 与 qr.ts `evaluateWorkAndMaybeRectify` + `runScan` 同构的纯函数管线（auto 引擎、512 工作分辨率），
 * 用于在无 DOM 单测中复现 Pass 2 门控并断言 pass2Used。
 */
function simulateAutoScan(px: Px): ScanSim {
    const thresh = 0.5, invert = false;
    const rawInfo = analyzePixels(px.data, px.width, px.height, invert);
    let finalInfo = rawInfo;
    let activeRectify: { kind: 'qr' | 'wxacode'; rectifiedRgba: Uint8ClampedArray; width: number; height: number } | null = null;
    const autoClass = classifyAutoEngine(rawInfo, thresh, invert);

    const allowQrPass2 = autoClass.engine !== 'barcode'
        && !(autoClass.engine === 'parametric' && autoClass.wxScore >= 6.5);
    const rawAnchorObj = detectQrFindersAndOrder(rawInfo.field, rawInfo.w, rawInfo.h, thresh);
    const rawTiming = rawAnchorObj ? timingPatternScore(sampleQrMatrixAnchored(rawInfo, thresh, 0).matrix) : 0;
    if (allowQrPass2 && (!rawAnchorObj || rawTiming < 0.85)) {
        const adapt = buildAdaptiveFieldAndBin(px.data, px.width, px.height);
        const rect = tryRectifyPerspectiveQr(px.data, px.width, px.height, {
            invert, thresh, outSize: 512, pad: 24,
            adaptiveBin: adapt.bin, field: rawInfo.field,
            scoreWarped: (warpedRgba, size) => {
                const wi = analyzePixels(warpedRgba, size, size, invert);
                const anc = detectQrFindersAndOrder(wi.field, size, size, thresh);
                if (!anc) return { hasAnchor: false, timingScore: 0 };
                return { hasAnchor: true, timingScore: timingPatternScore(sampleQrMatrixAnchored(wi, thresh, 0).matrix) };
            }
        });
        const accept = rect && (rawAnchorObj ? rect.timingScore > rawTiming + 0.06 : rect.timingScore >= 0.70);
        if (accept && rect) {
            activeRectify = { kind: 'qr', rectifiedRgba: rect.rectifiedRgba, width: rect.width, height: rect.height };
            finalInfo = analyzePixels(rect.rectifiedRgba, rect.width, rect.height, invert);
        }
    }

    let pass1Triplet = false;
    const allowWxaPass2 = !activeRectify && (
        autoClass.engine === 'parametric'
        || (autoClass.engine !== 'barcode' && !(autoClass.engine === 'qr' && autoClass.qrScore >= 6.5))
    );
    if (allowWxaPass2) {
        const bin1 = new Uint8Array(rawInfo.w * rawInfo.h);
        for (let i = 0; i < bin1.length; i++) bin1[i] = rawInfo.field[i] >= thresh ? 1 : 0;
        const minRing = Math.max(14, rawInfo.outerR * 0.14);
        const maxRing = Math.max(minRing + 8, rawInfo.outerR * 0.52);
        const pass1Locs = findAllConcentricRingLocators(bin1, rawInfo.field, rawInfo.w, rawInfo.h, thresh, minRing, maxRing);
        pass1Triplet = !!selectRightAngleLocatorTriplet(pass1Locs);
        if (!pass1Triplet) {
            const adapt = buildAdaptiveFieldAndBin(px.data, px.width, px.height);
            const wxaRect = tryRectifyPerspectiveWxacode(px.data, px.width, px.height, {
                invert, thresh, outSize: 512, pad: 24,
                adaptiveBin: adapt.bin, field: rawInfo.field,
                scoreWarped: (warpedRgba, size) => {
                    const wi = analyzePixels(warpedRgba, size, size, invert);
                    const raw = runHybridRaw(wi, { ...DEFAULT_VECTORIZE_OPTIONS, engine: 'parametric', logoMode: 'none' }, thresh, 1, 0, 0);
                    const scores = raw.locators.map(l => l.score ?? 0.5).sort((a, b) => a - b);
                    return {
                        locatorCount: raw.locators.length,
                        medianScore: scores.length ? scores[Math.floor(scores.length / 2)] : 0,
                        rayStrength: raw.rayGrid?.strength ?? 0
                    };
                }
            });
            if (wxaRect) {
                activeRectify = { kind: 'wxacode', rectifiedRgba: wxaRect.rectifiedRgba, width: wxaRect.width, height: wxaRect.height };
                finalInfo = analyzePixels(wxaRect.rectifiedRgba, wxaRect.width, wxaRect.height, invert);
            }
        }
    }

    const finalAuto = activeRectify
        ? { engine: activeRectify.kind === 'qr' ? 'qr' as const : 'parametric' as const, qrScore: 10, wxScore: 10, reason: 'rectified' }
        : autoClass;
    const res = vectorizeImage(finalInfo, {
        engine: 'auto', logoMode: 'none', padding: 24, preclassifiedAuto: finalAuto
    });
    res.pass2Used = Boolean(activeRectify);
    return {
        pass2Used: Boolean(activeRectify),
        kind: activeRectify ? activeRectify.kind : null,
        res,
        rawAnchor: !!rawAnchorObj,
        rawTiming,
        pass1Triplet
    };
}

describe('二维码 / 太阳码透视拉正 Pass 2 单测', () => {
    it('正面 8 个样本：Fast-Path 直接命中，pass2Used === false 且结果正常', () => {
        const demoMatrix = qrMatrix(QR_DEMO_URL, 'M')!;
        const frontFixtures: { name: string; px: Px; engine: 'qr' | 'parametric' }[] = [
            { name: '常规二维码示例', px: rasterizeQrMatrix(demoMatrix, 12, 32), engine: 'qr' },
            { name: '太阳码 classic', px: createSampleWxacodePixels('classic'), engine: 'parametric' },
            { name: '太阳码 wechat', px: createSampleWxacodePixels('wechat'), engine: 'parametric' },
            { name: '太阳码 blue', px: createSampleWxacodePixels('blue'), engine: 'parametric' },
            { name: '小圆点太阳码 classic', px: createTinyDotWxacodePixels('classic'), engine: 'parametric' },
            { name: '小圆点太阳码 wechat', px: createTinyDotWxacodePixels('wechat'), engine: 'parametric' },
            { name: '小圆点太阳码 blue', px: createTinyDotWxacodePixels('blue'), engine: 'parametric' },
            { name: '双码海报', px: createSamplePosterPixels(), engine: 'qr' }
        ];
        for (const f of frontFixtures) {
            const sim = simulateAutoScan(f.px);
            expect(sim.pass2Used, f.name).toBe(false);
            expect(sim.res.pass2Used, f.name).toBe(false);
            expect(sim.res.primitiveCount, f.name).toBeGreaterThan(0);
            if (f.name === '双码海报') {
                expect(['qr', 'parametric'], f.name).toContain(sim.res.engineUsed);
            } else {
                expect(sim.res.engineUsed, f.name).toBe(f.engine);
            }
            if (f.engine === 'qr' && f.name !== '双码海报') {
                expect(sim.rawAnchor, f.name).toBe(true);
                expect(sim.rawTiming, f.name).toBeGreaterThanOrEqual(0.85);
                expect(sim.res.order, f.name).toBe(demoMatrix.size);
            }
            if (f.engine === 'parametric') {
                expect(sim.pass1Triplet, f.name).toBe(true);
            }
        }
    }, 120000);

    it('(d) 25°/45° 透视倾斜 QR（含 V1 21×21）：触发 Pass 2，pass2Used === true 且阶数/矩阵正确', () => {
        const cases: { text: string; tilt: number }[] = [
            { text: 'HELLO', tilt: 25 },
            { text: 'HELLO', tilt: 45 },
            { text: QR_DEMO_URL, tilt: 25 },
            { text: QR_DEMO_URL, tilt: 45 }
        ];
        for (const c of cases) {
            const m = qrMatrix(c.text, 'M')!;
            if (c.text === 'HELLO') expect(m.size).toBe(21);
            const raster = rasterizeQrMatrix(m, 10, 40);
            const tilted = warpTilt({ data: raster.data, width: raster.width, height: raster.height }, c.tilt);
            const sim = simulateAutoScan(tilted);
            expect(sim.pass2Used, `${c.text} @${c.tilt}°`).toBe(true);
            expect(sim.res.pass2Used, `${c.text} @${c.tilt}°`).toBe(true);
            expect(sim.kind, `${c.text} @${c.tilt}°`).toBe('qr');
            expect(sim.res.engineUsed).toBe('qr');
            expect(sim.res.order).toBe(m.size);
            expect(sim.res.matrix?.length).toBe(m.size);
            expect(sim.res.matrix?.[0]?.length).toBe(m.size);
            expect(sim.res.primitiveCount).toBeGreaterThan(0);
            expect(sim.res.detail).toContain('常规二维码');
        }
    }, 120000);

    it('(d) 25°/45° 透视倾斜太阳码：触发 Pass 2，pass2Used === true 且定位环/中心正常', () => {
        const src = createTinyDotWxacodePixels('classic');
        for (const tilt of [25, 45]) {
            const tilted = warpTilt({ data: src.data, width: src.width, height: src.height }, tilt);
            const sim = simulateAutoScan(tilted);
            expect(sim.pass2Used, `太阳码 @${tilt}°`).toBe(true);
            expect(sim.res.pass2Used, `太阳码 @${tilt}°`).toBe(true);
            expect(sim.kind, `太阳码 @${tilt}°`).toBe('wxacode');
            expect(sim.res.engineUsed).toBe('parametric');
            expect(sim.res.primitiveCount).toBeGreaterThan(0);
            expect(sim.res.center).toBeTruthy();
            expect(Math.hypot(sim.res.center!.cx - 256, sim.res.center!.cy - 256)).toBeLessThan(24);
            expect(sim.res.detail).toContain('太阳码');
        }
    }, 120000);
});
