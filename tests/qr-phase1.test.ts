import { describe, expect, it } from 'vitest';
import { qrMatrix } from '../src/qr-core';
import {
    analyzePixels, classifyAutoEngine, measureModuleStyle, sampleQrMatrixAnchored,
    solveHomography, applyHomography, findAlignmentPattern, timingPatternScore,
    snapRayGrid, knockoutCircleWithStroke, buildWeChatSNodes, vectorizeImage, type QrImageInfo
} from '../src/qr-vectorize';

/** 合成 dotScale=0.7 的圆点矩阵二维码（定位框保持标准 7×7 回字） */
function makeDotQrPixels(dotScale = 0.7, mod = 14, pad = 32) {
    const m = qrMatrix('https://example.com/dots-scale-07', 'M')!;
    const N = m.size, size = N * mod + pad * 2;
    const d = new Uint8ClampedArray(size * size * 4);
    for (let i = 0; i < d.length; i += 4) { d[i] = 255; d[i + 1] = 255; d[i + 2] = 255; d[i + 3] = 255; }
    const r = mod * dotScale / 2;
    for (let row = 0; row < N; row++) for (let col = 0; col < N; col++) {
        if (!m.cells[row][col]) continue;
        const cx = pad + (col + 0.5) * mod, cy = pad + (row + 0.5) * mod;
        for (let y = Math.floor(cy - r - 1); y <= Math.ceil(cy + r + 1); y++) {
            for (let x = Math.floor(cx - r - 1); x <= Math.ceil(cx + r + 1); x++) {
                const dist = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
                const a = Math.max(0, Math.min(1, r + 0.5 - dist));
                if (a <= 0) continue;
                const i = (y * size + x) * 4;
                d[i] = Math.round(d[i] * (1 - a) + 28 * a);
                d[i + 1] = Math.round(d[i + 1] * (1 - a) + 34 * a);
                d[i + 2] = Math.round(d[i + 2] * (1 - a) + 48 * a);
            }
        }
    }
    return { data: d, width: size, height: size, info: analyzePixels(d, size, size) };
}

describe('Phase 1：QR 严格分类 / 单应透视 / 时序校验', () => {
    it('dotScale=0.7 圆点码在 auto 下判为 qr 且自动分类 dots、反推占格比误差 < 0.08', () => {
        const { info } = makeDotQrPixels(0.7);
        expect(info.cornerFill).toBeLessThan(0.36);
        const cls = classifyAutoEngine(info, 0.5);
        expect(cls.engine).toBe('qr');
        const sampled = sampleQrMatrixAnchored(info, 0.5);
        expect(sampled.detectedStyle).toBe('dots');
        expect(Math.abs((sampled.measuredDotScale ?? 0) - 0.7)).toBeLessThan(0.08);
        const res = vectorizeImage(info, { engine: 'auto', qrStyle: 'auto', logoMode: 'none', redrawFinders: true } as never);
        expect(res.engineUsed).toBe('qr');
        expect(res.scene.primitives.some(p => p.kind === 'circle')).toBe(true);
        expect(res.detail).toContain('圆点矩阵');
    });

    it('4 点单应矩阵正确还原已知透视映射', () => {
        const H = solveHomography([[0, 0], [10, 0], [0, 10], [10, 10]], [[2, 3], [22, 5], [4, 23], [25, 26]]);
        expect(H).not.toBeNull();
        const [x, y] = applyHomography(H!, 5, 5);
        expect(Math.hypot(x - 13.25, y - 14.25)).toBeLessThan(0.5);
    });

    it('时序图形交替吻合度区分正确阶数与错阶', () => {
        const m = qrMatrix('https://example.com/timing', 'M')!;
        const ok: boolean[][] = m.cells.map(r => r.slice());
        for (let c = 8; c <= m.size - 9; c++) ok[6][c] = c % 2 === 0;
        for (let r = 8; r <= m.size - 9; r++) ok[r][6] = r % 2 === 0;
        expect(timingPatternScore(ok)).toBe(1);
        const bad = ok.map(r => r.slice());
        for (let c = 8; c <= m.size - 9; c++) bad[6][c] = false;
        for (let r = 8; r <= m.size - 9; r++) bad[r][6] = false;
        expect(timingPatternScore(bad)).toBeLessThan(0.5);
    });

    it('36/54/72 射线且整体旋转 17° 的太阳码：圆心误差 < 2px 且 K 准确锁定', () => {
        const makeSun = (K: number, rotDeg: number) => {
            const size = 512, cx = 256, cy = 256, outerR = 220, unitD = outerR * 0.032;
            const d = new Uint8ClampedArray(size * size * 4);
            for (let i = 0; i < d.length; i += 4) { d[i] = 255; d[i + 1] = 255; d[i + 2] = 255; d[i + 3] = 255; }
            const blend = (x: number, y: number, a: number, rgb: [number, number, number]) => {
                const ix = Math.round(x), iy = Math.round(y);
                if (ix < 0 || ix >= size || iy < 0 || iy >= size || a <= 0) return;
                const i = (iy * size + ix) * 4, k = Math.max(0, Math.min(1, a));
                d[i] = Math.round(d[i] * (1 - k) + rgb[0] * k);
                d[i + 1] = Math.round(d[i + 1] * (1 - k) + rgb[1] * k);
                d[i + 2] = Math.round(d[i + 2] * (1 - k) + rgb[2] * k);
            };
            const disc = (x: number, y: number, r: number, rgb: [number, number, number]) => {
                for (let yy = Math.floor(y - r - 1); yy <= Math.ceil(y + r + 1); yy++)
                    for (let xx = Math.floor(x - r - 1); xx <= Math.ceil(x + r + 1); xx++)
                        blend(xx, yy, Math.max(0, Math.min(1, r + 0.5 - Math.hypot(xx + 0.5 - x, yy + 0.5 - y))), rgb);
            };
            const ring = (x: number, y: number, r: number, w: number, rgb: [number, number, number]) => {
                for (let yy = Math.floor(y - r - w); yy <= Math.ceil(y + r + w); yy++)
                    for (let xx = Math.floor(x - r - w); xx <= Math.ceil(x + r + w); xx++)
                        blend(xx, yy, Math.max(0, Math.min(1, w / 2 + 0.5 - Math.abs(Math.hypot(xx + 0.5 - x, yy + 0.5 - y) - r))), rgb);
            };
            const rot = rotDeg * Math.PI / 180;
            const fg: [number, number, number] = [24, 24, 27];
            for (const deg of [-135, -45, 135]) {
                const a = rot + deg * Math.PI / 180;
                const lx = cx + Math.cos(a) * outerR * 0.72, ly = cy + Math.sin(a) * outerR * 0.72;
                disc(lx, ly, outerR * 0.21, [255, 255, 255]);
                ring(lx, ly, outerR * 0.155, outerR * 0.036, fg);
                disc(lx, ly, outerR * 0.072, fg);
            }
            for (let k = 0; k < K; k++) {
                const a = rot + k * Math.PI * 2 / K;
                for (const rr of [0.46, 0.60, 0.74, 0.88]) {
                    disc(cx + Math.cos(a) * outerR * rr, cy + Math.sin(a) * outerR * rr, unitD / 2, fg);
                }
            }
            disc(cx, cy, outerR * 0.22, [255, 255, 255]);
            disc(cx, cy, outerR * 0.19, [7, 193, 96]);
            return { data: d, width: size, height: size };
        };
        for (const K of [36, 54, 72]) {
            const px = makeSun(K, 17);
            const info = analyzePixels(px.data, px.width, px.height);
            const res = vectorizeImage(info, { engine: 'parametric', logoMode: 'none', threshold: 50 });
            expect(res.rayGrid?.K).toBe(K);
            expect(Math.hypot(res.logoCrop.cxNorm * px.width - 256, res.logoCrop.cyNorm * px.height - 256)).toBeLessThan(2);
        }
        // Rayleigh 集中度对标准网格的精修能力
        const angles = Array.from({ length: 54 }, (_, i) => 17 * Math.PI / 180 + i * Math.PI * 2 / 54 + 0.001 * Math.sin(i));
        const fit = snapRayGrid(angles, 0);
        expect(fit?.K).toBe(54);
        expect(fit!.strength).toBeGreaterThan(0.98);
    });

    it('4:30 S 曲线徽章孔洞拟合为带三次贝塞尔控制柄的平滑闭合曲线且节点数显著减少', () => {
        const nodes = buildWeChatSNodes(110, 110, 15, 8, 0, 225, false);
        const hole = knockoutCircleWithStroke(110, 110, 60, nodes, 6, '#1c2230');
        expect(hole?.kind).toBe('path');
        if (hole?.kind !== 'path') return;
        expect(hole.rings[0]).toHaveLength(4);
        const inner = hole.rings.slice(1).flat();
        expect(inner.length).toBeGreaterThan(0);
        expect(inner.length).toBeLessThan(45);
        expect(inner.some(n => n.ox !== undefined && Math.abs(n.ox - n.x) > 0.1)).toBe(true);
    });
});
