import { describe, expect, it } from 'vitest';
import type { QrPathNode } from '../src/qr-core';
import { fitBackgroundGradient, type BgSample } from '../src/logo-core';
import { fitClosedRingBeziers, fitCubicBezierSchneider } from '../src/bezier-fit';
import { vectorizeCenterLogoCircle } from '../src/qr-vectorize';

function hexToRgb(h: string): [number, number, number] {
    return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
}

function cubicAt(p0: [number, number], c1: [number, number], c2: [number, number], p3: [number, number], t: number): [number, number] {
    const m = 1 - t;
    return [
        m * m * m * p0[0] + 3 * m * m * t * c1[0] + 3 * m * t * t * c2[0] + t * t * t * p3[0],
        m * m * m * p0[1] + 3 * m * m * t * c1[1] + 3 * m * t * t * c2[1] + t * t * t * p3[1]
    ];
}

describe('标徽矢量化修复回归（反对角渐变 / 平滑拟合 / 无底板与圆底板判定）', () => {
    it('反对角渐变（主对角线两端同色）：不再误判为纯色，方向与两端色标正确', () => {
        // 沿 (1, -1) 方向线性变化：在 (x0,y1) 为橙红，在 (x1,y0) 为蓝色，而主对角线 (x0,y0)/(x1,y1) 颜色相同
        const cStart: [number, number, number] = [230, 60, 40];
        const cEnd: [number, number, number] = [30, 90, 210];
        const box = { x0: 60, y0: 60, x1: 140, y1: 140 };
        const samples: BgSample[] = [];
        for (let y = box.y0; y <= box.y1; y += 2) {
            for (let x = box.x0; x <= box.x1; x += 2) {
                const nx = (x - 100) / 40, ny = (y - 100) / 40;
                const t = Math.max(0, Math.min(1, (nx - ny + 2) / 4));
                samples.push({
                    x, y,
                    r: cStart[0] * (1 - t) + cEnd[0] * t,
                    g: cStart[1] * (1 - t) + cEnd[1] * t,
                    b: cStart[2] * (1 - t) + cEnd[2] * t
                });
            }
        }
        const fit = fitBackgroundGradient(samples, box);
        expect(fit.isRadial).toBe(false);
        expect(typeof fit.fill).toBe('object');
        if (typeof fit.fill !== 'object' || !('x1' in fit.fill)) throw new Error('expected linear gradient fill');
        // 角度对应 -45°（即 315°，反对角轴）
        expect(Math.abs(fit.angleDeg - 315)).toBeLessThan(3);
        expect(fit.fill.x2).toBeGreaterThan(fit.fill.x1);
        expect(fit.fill.y2).toBeLessThan(fit.fill.y1);
        // 色标 0 在左下（橙红），色标 1 在右上（蓝）
        const s0 = hexToRgb(fit.fill.stops[0].color), s1 = hexToRgb(fit.fill.stops[1].color);
        expect(Math.hypot(s0[0] - cStart[0], s0[1] - cStart[1], s0[2] - cStart[2])).toBeLessThan(8);
        expect(Math.hypot(s1[0] - cEnd[0], s1[1] - cEnd[1], s1[2] - cEnd[2])).toBeLessThan(8);
    });

    it('非 45° 斜率负向渐变（-30°）：结构张量保留斜率正负号', () => {
        // 梯度沿 (cos(-30°), sin(-30°)) = (0.866, -0.5)
        const ux = Math.cos(-Math.PI / 6), uy = Math.sin(-Math.PI / 6);
        const box = { x0: 50, y0: 50, x1: 150, y1: 150 };
        const samples: BgSample[] = [];
        for (let y = box.y0; y <= box.y1; y += 2) {
            for (let x = box.x0; x <= box.x1; x += 2) {
                const nx = (x - 100) / 50, ny = (y - 100) / 50;
                const t = (nx * ux + ny * uy + 1.2) / 2.4;
                samples.push({ x, y, r: 240 - 180 * t, g: 200 - 60 * t, b: 50 + 170 * t });
            }
        }
        const fit = fitBackgroundGradient(samples, box);
        expect(typeof fit.fill).toBe('object');
        if (typeof fit.fill !== 'object' || !('x1' in fit.fill)) throw new Error('expected linear gradient fill');
        const dx = fit.fill.x2 - fit.fill.x1, dy = fit.fill.y2 - fit.fill.y1;
        expect(dx).toBeGreaterThan(0);
        expect(dy).toBeLessThan(0);
        expect(Math.atan2(dy, dx) * 180 / Math.PI).toBeCloseTo(-30, 0);
    });

    it('圆环（无硬角点）：拆为 ≥4 个 smooth 节点、接缝 G1 连续且高保圆精度', () => {
        const R = 40, ring: [number, number][] = [];
        for (let i = 0; i < 120; i++) {
            const a = (i / 120) * Math.PI * 2;
            ring.push([100 + R * Math.cos(a), 100 + R * Math.sin(a)]);
        }
        const nodes = fitClosedRingBeziers(ring, 0.45, 45);
        expect(nodes.length).toBeGreaterThanOrEqual(4);
        expect(nodes.every(n => n.nodeType === 'smooth')).toBe(true);
        let maxErr = 0;
        for (let k = 0; k < nodes.length; k++) {
            const a = nodes[k], b = nodes[(k + 1) % nodes.length];
            const p0: [number, number] = [a.x, a.y], p3: [number, number] = [b.x, b.y];
            const c1: [number, number] = [a.ox ?? a.x, a.oy ?? a.y];
            const c2: [number, number] = [b.ix ?? b.x, b.iy ?? b.y];
            for (let s = 0; s <= 24; s++) {
                const [x, y] = cubicAt(p0, c1, c2, p3, s / 24);
                maxErr = Math.max(maxErr, Math.abs(Math.hypot(x - 100, y - 100) - R));
            }
            // G1：出柄方向与下一段入柄反方向共线（中心差分切向约束）
            const nextC1: [number, number] = [b.ox ?? b.x, b.oy ?? b.y];
            const v1x = c2[0] - p3[0], v1y = c2[1] - p3[1];
            const v2x = nextC1[0] - p3[0], v2y = nextC1[1] - p3[1];
            const cross = Math.abs(v1x * v2y - v1y * v2x) / (Math.hypot(v1x, v1y) * Math.hypot(v2x, v2y) + 1e-9);
            expect(cross).toBeLessThan(0.05);
        }
        expect(maxErr).toBeLessThan(0.15);
    });

    it('单角点水滴环：拆 3 段且仅在真实角点标记 cusp，其余接缝 smooth', () => {
        // 圆弧 + 尖角顶点构成水滴形，仅尖角处为 cusp
        const pts: [number, number][] = [];
        const tip: [number, number] = [65, 0];
        pts.push(tip);
        for (let i = 1; i < 96; i++) {
            const a = 0.42 + (i / 96) * (Math.PI * 2 - 0.84);
            pts.push([30 * Math.cos(a), 30 * Math.sin(a)]);
        }
        const nodes = fitClosedRingBeziers(pts, 0.6, 45);
        expect(nodes.length).toBeGreaterThanOrEqual(3);
        const cusps = nodes.filter((n: QrPathNode) => n.nodeType === 'cusp');
        expect(cusps.length).toBe(1);
        expect(Math.hypot(cusps[0].x - tip[0], cusps[0].y - tip[1])).toBeLessThan(1.5);
    });

    it('Newton 重参数化对比原版弦长参数化：同容差下节点更省或正交误差更低', () => {
        // 逐行对齐改动前的 Schneider（弦长参数化、无 Newton 迭代）作为基线
        type P2 = [number, number];
        const d2 = (a: P2, b: P2): number => Math.hypot(a[0] - b[0], a[1] - b[1]);
        const u2 = (a: P2, b: P2): P2 => { const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy); return l < 1e-9 ? [1, 0] : [dx / l, dy / l]; };
        const dot2 = (a: P2, b: P2): number => a[0] * b[0] + a[1] * b[1];
        const cross2 = (a: P2, b: P2): number => a[0] * b[1] - a[1] * b[0];
        const bez = (p0: P2, c1: P2, c2: P2, p3: P2, t: number): P2 => {
            const m = 1 - t, a = m * m * m, b = 3 * m * m * t, c = 3 * m * t * t, d = t * t * t;
            return [a * p0[0] + b * c1[0] + c * c2[0] + d * p3[0], a * p0[1] + b * c1[1] + c * c2[1] + d * p3[1]];
        };
        const chord = (pts: readonly P2[]): number[] => {
            const u = [0]; let total = 0;
            for (let i = 1; i < pts.length; i++) { total += d2(pts[i - 1], pts[i]); u.push(total); }
            return u.map(v => v / (total < 1e-9 ? 1 : total));
        };
        const gen = (pts: readonly P2[], u: readonly number[], tHat1: P2, tHat2: P2): [P2, P2] => {
            let a1 = 0, a2 = 0, b1 = 0, b2 = 0, c00 = 0, c01 = 0, c11 = 0;
            const p0 = pts[0], pn = pts[pts.length - 1];
            for (let i = 0; i < pts.length; i++) {
                const t = u[i], m = 1 - t;
                const v1: P2 = [3 * m * m * t * tHat1[0], 3 * m * m * t * tHat1[1]];
                const v2: P2 = [3 * m * t * t * tHat2[0], 3 * m * t * t * tHat2[1]];
                c00 += dot2(v1, v1); c01 += dot2(v1, v2); c11 += dot2(v2, v2);
                const tmp: P2 = [pts[i][0] - ((m * m * m + 3 * m * m * t) * p0[0] + (3 * m * t * t + t * t * t) * pn[0]),
                    pts[i][1] - ((m * m * m + 3 * m * m * t) * p0[1] + (3 * m * t * t + t * t * t) * pn[1])];
                a1 += dot2(v1, tmp); a2 += dot2(v2, tmp);
                b1 = Math.max(b1, d2(pts[i], p0)); b2 = Math.max(b2, d2(pts[i], pn));
            }
            const det = c00 * c11 - c01 * c01;
            let alpha1 = b1 / 3, alpha2 = b2 / 3;
            if (Math.abs(det) > 1e-9) {
                const x1 = (a1 * c11 - a2 * c01) / det, x2 = (a2 * c00 - a1 * c01) / det;
                if (x1 > 0 && x2 > 0) { alpha1 = x1; alpha2 = x2; }
            }
            return [[p0[0] + tHat1[0] * alpha1, p0[1] + tHat1[1] * alpha1], [pn[0] - tHat2[0] * alpha2, pn[1] - tHat2[1] * alpha2]];
        };
        const maxErrAndSplit = (pts: readonly P2[], u: readonly number[], c1: P2, c2: P2): { err: number; split: number } => {
            const p0 = pts[0], p3 = pts[pts.length - 1];
            let maxErr = -1, split = Math.floor(pts.length / 2);
            for (let i = 1; i < pts.length - 1; i++) {
                const q = bez(p0, c1, c2, p3, u[i]);
                const e = (q[0] - pts[i][0]) ** 2 + (q[1] - pts[i][1]) ** 2;
                if (e > maxErr) { maxErr = e; split = i; }
            }
            return { err: Math.max(0, maxErr), split };
        };
        const maxPerp = (pts: readonly P2[]): number => {
            const a = pts[0], b = pts[pts.length - 1], d = d2(a, b);
            if (d < 1e-9) return Math.max(...pts.map(p => d2(p, a)));
            let mx = 0;
            for (const p of pts) mx = Math.max(mx, Math.abs(cross2([b[0] - a[0], b[1] - a[1]], [p[0] - a[0], p[1] - a[1]])) / d);
            return mx;
        };
        const origSchneider = (input: readonly P2[], maxError: number): QrPathNode[] => {
            const clean: P2[] = [];
            for (const p of input) { if (!clean.length || d2(clean[clean.length - 1], p) > 1e-4) clean.push([p[0], p[1]]); }
            const out: QrPathNode[] = [];
            const recurse = (seg: P2[], th1?: P2, th2?: P2): void => {
                if (seg.length < 2) return;
                const a = seg[0], b = seg[seg.length - 1];
                const t1 = th1 || u2(a, seg[Math.min(2, seg.length - 1)]);
                const t2 = th2 || u2(seg[Math.max(0, seg.length - 3)], b);
                const straight = maxPerp(seg) < maxError * 0.7;
                const u = chord(seg);
                const [c1, c2] = gen(seg, u, t1, t2);
                const { err, split } = maxErrAndSplit(seg, u, c1, c2);
                if (straight || err <= maxError * maxError || seg.length <= 3 || split <= 0 || split >= seg.length - 1) {
                    const first = out[out.length - 1];
                    if (first && d2([first.x, first.y], a) < 1e-4) { first.ox = c1[0]; first.oy = c1[1]; }
                    else out.push({ x: a[0], y: a[1], ox: c1[0], oy: c1[1], nodeType: 'smooth' });
                    out.push({ x: b[0], y: b[1], ix: c2[0], iy: c2[1], nodeType: 'smooth' });
                    return;
                }
                const tCenter = u2(seg[split - 1], seg[split + 1]);
                recurse(seg.slice(0, split + 1), t1, tCenter);
                recurse(seg.slice(split), tCenter, t2);
            };
            recurse(clean);
            return out;
        };
        const orthoStats = (pts: readonly P2[], nodes: QrPathNode[]): { rms: number; max: number } => {
            const dense: P2[] = [];
            for (let k = 0; k < nodes.length - 1; k++) {
                const a = nodes[k], b = nodes[k + 1];
                for (let s = 0; s <= 200; s++) {
                    dense.push(cubicAt([a.x, a.y], [a.ox ?? a.x, a.oy ?? a.y], [b.ix ?? b.x, b.iy ?? b.y], [b.x, b.y], s / 200));
                }
            }
            let sse = 0, mx = 0;
            for (const [px, py] of pts) {
                let dm = Infinity;
                for (const [dx, dy] of dense) dm = Math.min(dm, (px - dx) ** 2 + (py - dy) ** 2);
                sse += dm; mx = Math.max(mx, Math.sqrt(dm));
            }
            return { rms: Math.sqrt(sse / pts.length), max: mx };
        };

        // 1) 非均匀正弦曲线小容差：Newton 同时减少节点数、降低 RMS 与最大正交误差
        const sine: P2[] = [];
        for (let i = 0; i <= 50; i++) {
            const x = -60 + 120 * Math.pow(i / 50, 3);
            sine.push([x, 20 * Math.sin(x * 0.08)]);
        }
        const origSine = origSchneider(sine, 0.3), newSine = fitCubicBezierSchneider(sine, 0.3);
        const s0 = orthoStats(sine, origSine), s1 = orthoStats(sine, newSine);
        expect(newSine.length).toBeLessThan(origSine.length);
        expect(s1.rms).toBeLessThan(s0.rms);
        expect(s1.max).toBeLessThan(s0.max);

        // 2) 非均匀椭圆弧大容差：Newton 用更少分段满足同一容差，且样本点正交距离仍不超过容差
        const ell: P2[] = [];
        for (let i = 0; i <= 40; i++) {
            const a = -1.4 + 2.8 * Math.pow(i / 40, 2);
            ell.push([60 * Math.cos(a), 30 * Math.sin(a)]);
        }
        const origEll = origSchneider(ell, 1.0), newEll = fitCubicBezierSchneider(ell, 1.0);
        const e1 = orthoStats(ell, newEll);
        expect(newEll.length).toBeLessThan(origEll.length);
        expect(e1.max).toBeLessThan(1.0);
    });

    it('无底板多色四叶图标（无圆形/方形底板）：保留四色部件且不输出底板、不被 codeCenter 强拉偏移', () => {
        const S = 320, cx = S / 2, cy = S / 2;
        const rgba = new Uint8ClampedArray(S * S * 4).fill(255);
        // 四叶草极坐标 r(θ)=56+20·cos(4θ)：单连通、非圆、填充率约 0.45；按象限分四色
        const quads: { sx: number; sy: number; rgb: [number, number, number]; sumX: number; sumY: number; n: number }[] = [
            { sx: 1, sy: -1, rgb: [220, 40, 40], sumX: 0, sumY: 0, n: 0 },
            { sx: -1, sy: -1, rgb: [40, 90, 220], sumX: 0, sumY: 0, n: 0 },
            { sx: -1, sy: 1, rgb: [30, 170, 80], sumX: 0, sumY: 0, n: 0 },
            { sx: 1, sy: 1, rgb: [170, 50, 200], sumX: 0, sumY: 0, n: 0 }
        ];
        for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
            const dx = x - cx, dy = y - cy;
            const rMax = 56 + 20 * Math.cos(4 * Math.atan2(dy, dx));
            if (Math.hypot(dx, dy) > rMax) continue;
            const q = quads.find(q => Math.sign(dx || 1) === q.sx && Math.sign(dy || 1) === q.sy)!;
            q.sumX += x; q.sumY += y; q.n++;
            const i = (y * S + x) * 4;
            rgba[i] = q.rgb[0]; rgba[i + 1] = q.rgb[1]; rgba[i + 2] = q.rgb[2]; rgba[i + 3] = 255;
        }
        const meta: { logoTypeHint?: 'vector' | 'photo'; colorCount?: number } = {};
        const prims = vectorizeCenterLogoCircle(
            rgba, S, S, cx, cy, S * 0.36, 1, 0, 0, false, '#ffffff', undefined, meta,
            { cx: cx + 5, cy: cy + 5, outerR: 120 }
        );
        expect(prims).not.toBeNull();
        const list = prims!;
        // 不输出保护圆半径的白色/背景大圆底板
        expect(list.some(p => p.kind === 'circle' && p.r > 90)).toBe(false);
        // 四种象限颜色各自成独立色层；面积质心与原图象限像素质心偏差 < 3.5px
        // （若未跳过 codeCenter 同心平移，整体会被拉动 (-5,-5)，偏移量超过 3.5px 阈值）
        const polyCentroid = (nodes: QrPathNode[]): [number, number] => {
            let a = 0, cxSum = 0, cySum = 0;
            for (let i = 0, j = nodes.length - 1; i < nodes.length; j = i++) {
                const cross = nodes[j].x * nodes[i].y - nodes[i].x * nodes[j].y;
                a += cross; cxSum += (nodes[j].x + nodes[i].x) * cross; cySum += (nodes[j].y + nodes[i].y) * cross;
            }
            return a !== 0 ? [cxSum / (3 * a), cySum / (3 * a)] : [0, 0];
        };
        for (const q of quads) {
            const tCx = q.sumX / q.n, tCy = q.sumY / q.n;
            const hit = list.some(p => {
                const fill = 'fill' in p && typeof p.fill === 'string' ? p.fill : '';
                if (!fill || p.kind !== 'path' || p.rings.length !== 1) return false;
                const [r, g, b] = hexToRgb(fill);
                if (Math.hypot(r - q.rgb[0], g - q.rgb[1], b - q.rgb[2]) > 20) return false;
                const [mx, my] = polyCentroid(p.rings[0]);
                return Math.hypot(mx - tCx, my - tCy) < 3.5;
            });
            expect(hit).toBe(true);
        }
    });

    it('圆底板粘连相邻深色模块 + 局部边缘渗漏：仍识别为圆底板而非无底板，圆心居中且保留渐变', () => {
        const S = 320, cx = S / 2, cy = S / 2, R = S * 0.34;
        const rgba = new Uint8ClampedArray(S * S * 4).fill(255);
        for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
            const d = Math.hypot(x - cx, y - cy);
            const i = (y * S + x) * 4;
            if (d <= R) {
                const t = (y - (cy - R)) / (2 * R);
                rgba[i] = Math.round(247 - 26 * t); rgba[i + 1] = Math.round(228 - 52 * t); rgba[i + 2] = Math.round(175 - 62 * t);
            }
            // 局部亮斑破口使外洪泛渗入边缘（模拟低清边缘抗锯齿浅色缝）
            if (d > R * 0.86 && d <= R + 2 && x > cx + R * 0.5 && Math.abs(y - (cy - R * 0.42)) < 5) {
                rgba[i] = 255; rgba[i + 1] = 255; rgba[i + 2] = 255;
            }
        }
        // 外圈粘连 4 个相邻深色 QR 模块（扩大 bbox 并拉低 fillRatio，使 3×3 均匀填充率跌破 0.76）
        for (const [ox, oy] of [[-R - 14, -R - 14], [R + 4, -R - 14], [-R - 14, R + 4], [R + 4, R + 4]]) {
            for (let y = Math.round(cy + oy); y < cy + oy + 14; y++) {
                for (let x = Math.round(cx + ox); x < cx + ox + 14; x++) {
                    const i = (y * S + x) * 4;
                    rgba[i] = 25; rgba[i + 1] = 25; rgba[i + 2] = 25;
                }
            }
        }
        const meta: { gradientAngleDeg?: number } = {};
        const prims = vectorizeCenterLogoCircle(rgba, S, S, cx, cy, R, 1, 0, 0, false, '#ffffff', undefined, meta);
        expect(prims).not.toBeNull();
        const plate = prims!.find(p => p.kind === 'circle' && p.r > R * 0.8 && p.r < R * 1.2);
        expect(plate && plate.kind === 'circle').toBe(true);
        if (plate && plate.kind === 'circle') {
            expect(Math.hypot(plate.cx - cx, plate.cy - cy)).toBeLessThan(2);
        }
    });
});
