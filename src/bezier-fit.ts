/* 纯函数贝塞尔拟合工具：硬角点检测 + Schneider 递归最小二乘 G1 三次贝塞尔拟合（无 DOM 依赖） */
import type { QrPathNode } from './qr-core';

export type Pt = [number, number];

const dist = (a: Pt, b: Pt): number => Math.hypot(a[0] - b[0], a[1] - b[1]);
const unit = (a: Pt, b: Pt): Pt => {
    const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy);
    return l < 1e-9 ? [1, 0] : [dx / l, dy / l];
};
const dot = (a: Pt, b: Pt): number => a[0] * b[0] + a[1] * b[1];
const cross = (a: Pt, b: Pt): number => a[0] * b[1] - a[1] * b[0];

/** 去掉闭合环相邻重复点与末尾重复起点 */
export function cleanClosedRing(pts: readonly Pt[]): Pt[] {
    const out: Pt[] = [];
    for (const p of pts) {
        const prev = out[out.length - 1];
        if (!prev || dist(prev, p) > 1e-4) out.push([p[0], p[1]]);
    }
    while (out.length > 1 && dist(out[0], out[out.length - 1]) < 1e-4) out.pop();
    return out;
}

/** 基于局部窗口前后切向夹角极大值检测硬角点（cusp），返回升序索引 */
export function detectSharpCorners(pts: readonly Pt[], angleDegThreshold = 45, window = 3): number[] {
    const n = pts.length;
    if (n < 6) return [];
    const w = Math.max(1, Math.min(window, Math.floor(n / 6)));
    const scores = new Array<number>(n).fill(0);
    for (let i = 0; i < n; i++) {
        const prev = pts[(i - w + n) % n], next = pts[(i + w) % n];
        const t1 = unit(prev, pts[i]), t2 = unit(pts[i], next);
        const angle = Math.acos(Math.max(-1, Math.min(1, dot(t1, t2)))) * 180 / Math.PI;
        scores[i] = angle;
    }
    const rad = Math.max(1, Math.floor(w * 0.8));
    const corners: number[] = [];
    for (let i = 0; i < n; i++) {
        if (scores[i] < angleDegThreshold) continue;
        let isLocalMax = true;
        for (let k = -rad; k <= rad; k++) {
            if (k === 0) continue;
            const j = (i + k + n) % n;
            if (scores[j] > scores[i] || (scores[j] === scores[i] && j < i)) { isLocalMax = false; break; }
        }
        if (isLocalMax) corners.push(i);
    }
    return corners;
}

function chordLengthParameterize(pts: readonly Pt[]): number[] {
    const u = [0];
    let total = 0;
    for (let i = 1; i < pts.length; i++) { total += dist(pts[i - 1], pts[i]); u.push(total); }
    if (total < 1e-9) return pts.map((_, i) => i / Math.max(1, pts.length - 1));
    return u.map(v => v / total);
}

function bezierAt(p0: Pt, c1: Pt, c2: Pt, p3: Pt, t: number): Pt {
    const m = 1 - t, a = m * m * m, b = 3 * m * m * t, c = 3 * m * t * t, d = t * t * t;
    return [
        a * p0[0] + b * c1[0] + c * c2[0] + d * p3[0],
        a * p0[1] + b * c1[1] + c * c2[1] + d * p3[1]
    ];
}

function newton(p: Pt, p0: Pt, c1: Pt, c2: Pt, p3: Pt, t: number): number {
    const m = 1 - t, q = bezierAt(p0, c1, c2, p3, t);
    let num = 0, den = 0;
    for (let k = 0; k < 2; k++) {
        const d1 = 3 * (m * m * (c1[k] - p0[k]) + 2 * m * t * (c2[k] - c1[k]) + t * t * (p3[k] - c2[k]));
        const d2 = 6 * (m * (c2[k] - 2 * c1[k] + p0[k]) + t * (p3[k] - 2 * c2[k] + c1[k]));
        num += (q[k] - p[k]) * d1; den += d1 * d1 + (q[k] - p[k]) * d2;
    }
    return den <= 1e-9 ? t : Math.max(0, Math.min(1, t - num / den));
}

/** 给定两端切向与弦长参数，最小二乘求 α1 / α2 得到首尾控制点 */
function generateBezier(pts: readonly Pt[], u: readonly number[], tHat1: Pt, tHat2: Pt): [Pt, Pt] {
    let a1 = 0, a2 = 0, b1 = 0, b2 = 0, c00 = 0, c01 = 0, c11 = 0;
    const p0 = pts[0], pn = pts[pts.length - 1];
    for (let i = 0; i < pts.length; i++) {
        const t = u[i], m = 1 - t;
        const v1: Pt = [3 * m * m * t * tHat1[0], 3 * m * m * t * tHat1[1]];
        const v2: Pt = [3 * m * t * t * tHat2[0], 3 * m * t * t * tHat2[1]];
        c00 += dot(v1, v1); c01 += dot(v1, v2); c11 += dot(v2, v2);
        const tmp: Pt = [
            pts[i][0] - ((m * m * m + 3 * m * m * t) * p0[0] + (3 * m * t * t + t * t * t) * pn[0]),
            pts[i][1] - ((m * m * m + 3 * m * m * t) * p0[1] + (3 * m * t * t + t * t * t) * pn[1])
        ];
        a1 += dot(v1, tmp); a2 += dot(v2, tmp);
        b1 = Math.max(b1, dist(pts[i], p0));
        b2 = Math.max(b2, dist(pts[i], pn));
    }
    const det = c00 * c11 - c01 * c01;
    let alpha1 = b1 / 3, alpha2 = b2 / 3;
    if (Math.abs(det) > 1e-9) {
        const x1 = (a1 * c11 - a2 * c01) / det;
        const x2 = (a2 * c00 - a1 * c01) / det;
        if (x1 > 0 && x2 > 0) { alpha1 = x1; alpha2 = x2; }
    }
    return [[p0[0] + tHat1[0] * alpha1, p0[1] + tHat1[1] * alpha1],
        [pn[0] - tHat2[0] * alpha2, pn[1] - tHat2[1] * alpha2]];
}

function maxErrorAndSplit(pts: readonly Pt[], u: readonly number[], c1: Pt, c2: Pt): { err: number; split: number } {
    const p0 = pts[0], p3 = pts[pts.length - 1];
    let maxErr = -1, split = Math.floor(pts.length / 2);
    for (let i = 1; i < pts.length - 1; i++) {
        const q = bezierAt(p0, c1, c2, p3, u[i]);
        const e = (q[0] - pts[i][0]) ** 2 + (q[1] - pts[i][1]) ** 2;
        if (e > maxErr) { maxErr = e; split = i; }
    }
    return { err: Math.max(0, maxErr), split };
}

/** 最大正交偏差（用于直线段快速判定） */
function maxPerpDeviation(pts: readonly Pt[]): number {
    const a = pts[0], b = pts[pts.length - 1], d = dist(a, b);
    if (d < 1e-9) return Math.max(...pts.map(p => dist(p, a)));
    let mx = 0;
    for (const p of pts) mx = Math.max(mx, Math.abs(cross([b[0] - a[0], b[1] - a[1]], [p[0] - a[0], p[1] - a[1]])) / d);
    return mx;
}

/**
 * Graphics Gems 经典 Schneider 递归最小二乘三次贝塞尔拟合（开放折线）。
 * 近似直线段直接输出无手柄直线节点；超过 maxError 时按最大误差点递归分裂，保持 G1 连续。
 */
export function fitCubicBezierSchneider(
    pts: readonly Pt[], maxError = 0.45, tHatStart?: Pt, tHatEnd?: Pt
): QrPathNode[] {
    const clean: Pt[] = [];
    for (const p of pts) {
        const prev = clean[clean.length - 1];
        if (!prev || dist(prev, p) > 1e-4) clean.push([p[0], p[1]]);
    }
    if (clean.length < 2) return [];
    const out: QrPathNode[] = [];
    const recurse = (seg: Pt[], th1?: Pt, th2?: Pt): void => {
        if (seg.length < 2) return;
        const a = seg[0], b = seg[seg.length - 1];
        const t1 = th1 || unit(a, seg[Math.min(2, seg.length - 1)]);
        const t2 = th2 || unit(seg[Math.max(0, seg.length - 3)], b);
        const straight = maxPerpDeviation(seg) < maxError * 0.7;
        let u = chordLengthParameterize(seg);
        let [c1, c2] = generateBezier(seg, u, t1, t2);
        let { err, split } = maxErrorAndSplit(seg, u, c1, c2);
        // Newton 重参数化：仅在误差严格下降时接受新拟合，避免拐点/非凸步使曲线变差
        if (!straight && seg.length > 3) {
            for (let it = 0; it < 6 && err > maxError * maxError && err < 25 * maxError * maxError; it++) {
                const nextU = u.map((t, i) => newton(seg[i], a, c1, c2, b, t));
                const [nextC1, nextC2] = generateBezier(seg, nextU, t1, t2);
                const next = maxErrorAndSplit(seg, nextU, nextC1, nextC2);
                if (next.err >= err) break;
                u = nextU; c1 = nextC1; c2 = nextC2; err = next.err; split = next.split;
            }
        }
        if (straight || err <= maxError * maxError || seg.length <= 3 || split <= 0 || split >= seg.length - 1) {
            const first = out[out.length - 1];
            if (first && dist([first.x, first.y], a) < 1e-4) {
                first.ox = c1[0]; first.oy = c1[1];
            } else {
                out.push({ x: a[0], y: a[1], ox: c1[0], oy: c1[1], nodeType: 'smooth' });
            }
            out.push({ x: b[0], y: b[1], ix: c2[0], iy: c2[1], nodeType: 'smooth' });
            return;
        }
        const tCenter = unit(seg[split - 1], seg[split + 1]);
        recurse(seg.slice(0, split + 1), t1, tCenter);
        recurse(seg.slice(split), tCenter, t2);
    };
    recurse(clean, tHatStart, tHatEnd);
    return out;
}

/** 闭合环硬角点保留 + Schneider 分段拟合，输出带 cusp/smooth 标记的闭合节点环 */
export function fitClosedRingBeziers(pts: readonly Pt[], maxError = 0.45, angleDegThreshold = 45): QrPathNode[] {
    const ring = cleanClosedRing(pts);
    const n = ring.length;
    if (n < 4) return [];
    let corners = detectSharpCorners(ring, angleDegThreshold, 3);
    const real = new Set(corners);
    // 无角点拆 4 段、单角点拆 3 段，确保圆/水滴环始终 ≥3 节点（兼容 normalizeRingsWinding / groupContourRings）且圆弧精度更高
    if (!corners.length) corners = [0, Math.floor(n / 4), Math.floor(n / 2), Math.floor((n * 3) / 4)];
    else if (corners.length === 1) {
        const c0 = corners[0];
        corners = [c0, (c0 + Math.floor(n / 3)) % n, (c0 + Math.floor((n * 2) / 3)) % n].sort((x, y) => x - y);
    }
    const nodes: QrPathNode[] = [];
    const total = corners.length;
    for (let k = 0; k < total; k++) {
        const start = corners[k], end = corners[(k + 1) % total];
        const seg: Pt[] = [];
        let i = start;
        for (let guard = 0; guard <= n; guard++) {
            seg.push(ring[i]);
            if (i === end) break;
            i = (i + 1) % n;
        }
        if (seg.length < 2) continue;
        // 非真实角点用中心差分切向（窗口随环长夹紧），接缝处保持 G1 平滑
        const wMid = Math.min(3, Math.floor((n - 1) / 2));
        const mid = (j: number): Pt => unit(ring[(j - wMid + n) % n], ring[(j + wMid) % n]);
        const t1 = real.has(start) ? unit(seg[0], seg[Math.min(4, seg.length - 1)]) : mid(start);
        const t2 = real.has(end) ? unit(seg[Math.max(0, seg.length - 5)], seg[seg.length - 1]) : mid(end);
        const fitted = fitCubicBezierSchneider(seg, maxError, t1, t2);
        if (!fitted.length) continue;
        fitted[0].nodeType = real.has(start) ? 'cusp' : 'smooth';
        fitted[fitted.length - 1].nodeType = real.has(end) ? 'cusp' : 'smooth';
        // 与上一分段末端重合的角点合并入/出柄，保证闭合环节点不重复
        const last = nodes[nodes.length - 1];
        if (last && dist([last.x, last.y], [fitted[0].x, fitted[0].y]) < 1e-4) {
            last.ox = fitted[0].ox; last.oy = fitted[0].oy;
            fitted.shift();
        } else {
            nodes.push(fitted[0]);
            fitted.shift();
        }
        nodes.push(...fitted);
    }
    const first = nodes[0], last = nodes[nodes.length - 1];
    if (first && last && dist([first.x, first.y], [last.x, last.y]) < 1e-4) {
        first.ix = last.ix; first.iy = last.iy;
        nodes.pop();
    }
    return nodes;
}
