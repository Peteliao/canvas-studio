/* 小程序太阳码透视拉正 Pass 2 模块（纯 TS、零 DOM、零外部依赖、零循环引用）
 * 仅在正面 Fast-Path（圆形定位环 < 3 或三胞胎无效）时触发：
 *   1) 主体闭运算连通域 → 凸包按弧长均匀重采样 → Halír–Flusser 直接最小二乘椭圆拟合（剔除 4:30 内凹段）+ ≥270° 覆盖检查
 *   2) 仿射去扁 H_aff 把外盘椭圆映射为单位圆
 *   3) 仿射图内用放宽椭圆判据（rmsRel < 0.08, maxMinRatio ≤ 1.45, lenRatio ≤ 1.35）检测 3 个同心定位环
 *   4) Beltrami–Klein 闭式圆盘提升 B(p0)（约束 |p0| ≤ 0.85）消除残留梯形透视
 *   5) 旋转对齐 (-135°, -45°, +135°) + 手性检查 → 预乘 Alpha 双线性重采样拉正至 512×512 */

import {
    applyMat3, invertMat3, mulMat3, warpRgbaHomography, type Mat3, type Pt2
} from './qr-perspective';

export interface RectifyWxaOptions {
    invert?: boolean;
    thresh?: number;
    outSize?: number;
    pad?: number;
    adaptiveBin?: Uint8Array;
    field?: Float32Array;
    scoreWarped?: (warpedRgba: Uint8ClampedArray, size: number) => {
        locatorCount: number;
        medianScore: number;
        rayStrength: number;
    };
}

export interface RectifyWxaResult {
    rectifiedRgba: Uint8ClampedArray;
    width: number;
    height: number;
    workToRect: Mat3;
    rectToWork: Mat3;
    kleinRadius: number;
    coverage: number;
    locatorCount: number;
    rayStrength: number;
}

interface EllipseFit {
    conic: [number, number, number, number, number, number];
    cx: number;
    cy: number;
    toUnit: Mat3;
}

function realEigvals3x3(m: readonly number[]): number[] {
    const a00 = m[0], a01 = m[1], a02 = m[2];
    const a10 = m[3], a11 = m[4], a12 = m[5];
    const a20 = m[6], a21 = m[7], a22 = m[8];
    const c2 = a00 + a11 + a22;
    const c1 = (a00 * a11 - a01 * a10) + (a00 * a22 - a02 * a20) + (a11 * a22 - a12 * a21);
    const c0 = a00 * (a11 * a22 - a12 * a21) - a01 * (a10 * a22 - a12 * a20) + a02 * (a10 * a21 - a11 * a20);
    const p = c1 - (c2 * c2) / 3;
    const q = -(2 * c2 * c2 * c2) / 27 + (c2 * c1) / 3 - c0;
    const disc = (q * 0.5) * (q * 0.5) + (p / 3) * (p / 3) * (p / 3);
    const shift = c2 / 3;
    if (disc < 0) {
        const r = Math.sqrt(Math.max(0, -(p / 3) * (p / 3) * (p / 3)));
        const cosPhi = Math.max(-1, Math.min(1, -q / (2 * Math.max(r, 1e-30))));
        const phi = Math.acos(cosPhi);
        const cr = 2 * Math.cbrt(r);
        return [
            cr * Math.cos(phi / 3) + shift,
            cr * Math.cos((phi + Math.PI * 2) / 3) + shift,
            cr * Math.cos((phi + Math.PI * 4) / 3) + shift
        ];
    }
    const sd = Math.sqrt(Math.max(0, disc));
    const u = Math.cbrt(-q * 0.5 + sd);
    const v = Math.cbrt(-q * 0.5 - sd);
    const roots = [u + v + shift];
    if (Math.abs(disc) < 1e-12) roots.push(-0.5 * (u + v) + shift);
    return roots;
}

function nullvec3x3(b: readonly number[]): [number, number, number] | null {
    const cross = (i: number, j: number): [number, number, number] => [
        b[i + 1] * b[j + 2] - b[i + 2] * b[j + 1],
        b[i + 2] * b[j] - b[i] * b[j + 2],
        b[i] * b[j + 1] - b[i + 1] * b[j]
    ];
    const cands = [cross(0, 3), cross(0, 6), cross(3, 6)];
    let best = cands[0], bestN = -1;
    for (const c of cands) {
        const n = c[0] * c[0] + c[1] * c[1] + c[2] * c[2];
        if (n > bestN) { bestN = n; best = c; }
    }
    if (bestN < 1e-22) return null;
    const inv = 1 / Math.sqrt(bestN);
    return [best[0] * inv, best[1] * inv, best[2] * inv];
}

function conicToAffineUnit(conic: readonly [number, number, number, number, number, number]): { cx: number; cy: number; toUnit: Mat3 } | null {
    const [a, b, c, d, e, f] = conic;
    const m00 = a, m01 = b * 0.5, m11 = c;
    const detM = m00 * m11 - m01 * m01;
    if (detM <= 1e-18) return null;
    const r0 = d * 0.5, r1 = e * 0.5;
    const pcx = -(m11 * r0 - m01 * r1) / detM;
    const pcy = -(-m01 * r0 + m00 * r1) / detM;
    const val = -(pcx * (m00 * pcx + m01 * pcy) + pcy * (m01 * pcx + m11 * pcy) + 2 * (r0 * pcx + r1 * pcy) + f);
    if (Math.abs(val) < 1e-12) return null;
    let n00 = m00 / val, n01 = m01 / val, n11 = m11 / val;
    if (n00 < 0) { n00 = -n00; n01 = -n01; n11 = -n11; }
    if (n00 + n11 <= 0 || n00 * n11 - n01 * n01 <= 0) return null;
    const theta = 0.5 * Math.atan2(2 * n01, n00 - n11);
    const ct = Math.cos(theta), st = Math.sin(theta);
    const lam1 = ct * ct * n00 + 2 * ct * st * n01 + st * st * n11;
    const lam2 = st * st * n00 - 2 * ct * st * n01 + ct * ct * n11;
    if (lam1 <= 0 || lam2 <= 0) return null;
    const s1 = Math.sqrt(lam1), s2 = Math.sqrt(lam2);
    const l00 = s1 * ct, l01 = s1 * st, l10 = -s2 * st, l11 = s2 * ct;
    return {
        cx: pcx, cy: pcy,
        toUnit: [
            l00, l01, -(l00 * pcx + l01 * pcy),
            l10, l11, -(l10 * pcx + l11 * pcy),
            0, 0, 1
        ]
    };
}

export function fitEllipseDirect(pts: readonly Pt2[]): EllipseFit | null {
    const n = pts.length;
    if (n < 6) return null;
    let mx = 0, my = 0;
    for (const p of pts) { mx += p[0]; my += p[1]; }
    mx /= n; my /= n;
    let sc = 1e-6;
    for (const p of pts) sc = Math.max(sc, Math.abs(p[0] - mx), Math.abs(p[1] - my));

    const S1 = new Float64Array(9);
    const S2 = new Float64Array(9);
    const S3 = new Float64Array(9);
    for (const p of pts) {
        const x = (p[0] - mx) / sc, y = (p[1] - my) / sc;
        const d1 = [x * x, x * y, y * y];
        const d2 = [x, y, 1];
        for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
            S1[i * 3 + j] += d1[i] * d1[j];
            S2[i * 3 + j] += d1[i] * d2[j];
            S3[i * 3 + j] += d2[i] * d2[j];
        }
    }
    const invS3 = invertMat3(S3);
    if (!invS3) return null;
    const T = new Float64Array(9);
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
        let sum = 0;
        for (let k = 0; k < 3; k++) sum += invS3[i * 3 + k] * S2[j * 3 + k];
        T[i * 3 + j] = -sum;
    }
    const M = new Float64Array(9);
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
        let sum = S1[i * 3 + j];
        for (let k = 0; k < 3; k++) sum += S2[i * 3 + k] * T[k * 3 + j];
        M[i * 3 + j] = sum;
    }
    const CinvM = [
        M[6] * 0.5, M[7] * 0.5, M[8] * 0.5,
        -M[3], -M[4], -M[5],
        M[0] * 0.5, M[1] * 0.5, M[2] * 0.5
    ];
    let a1: [number, number, number] | null = null;
    for (const lam of realEigvals3x3(CinvM)) {
        const shifted = CinvM.slice();
        shifted[0] -= lam; shifted[4] -= lam; shifted[8] -= lam;
        const v = nullvec3x3(shifted);
        if (v && 4 * v[0] * v[2] - v[1] * v[1] > 1e-10) { a1 = v; break; }
    }
    if (!a1) return null;
    const a2 = [
        T[0] * a1[0] + T[1] * a1[1] + T[2] * a1[2],
        T[3] * a1[0] + T[4] * a1[1] + T[5] * a1[2],
        T[6] * a1[0] + T[7] * a1[1] + T[8] * a1[2]
    ];
    const [a, b, c] = a1, [d, e, f] = a2;
    const invS = 1 / sc, invS2 = invS * invS;
    const conic: [number, number, number, number, number, number] = [
        a * invS2,
        b * invS2,
        c * invS2,
        d * invS - (2 * a * mx + b * my) * invS2,
        e * invS - (b * mx + 2 * c * my) * invS2,
        f - (d * mx + e * my) * invS + (a * mx * mx + b * mx * my + c * my * my) * invS2
    ];
    const aff = conicToAffineUnit(conic);
    if (!aff) return null;
    return { conic, cx: aff.cx, cy: aff.cy, toUnit: aff.toUnit };
}

function convexHull(pts: Pt2[]): Pt2[] {
    if (pts.length <= 3) return pts;
    const s = pts.slice().sort((a, b) => a[0] !== b[0] ? a[0] - b[0] : a[1] - b[1]);
    const cr = (o: Pt2, a: Pt2, b: Pt2): number => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lo: Pt2[] = [], hi: Pt2[] = [];
    for (const p of s) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
    for (let i = s.length - 1; i >= 0; i--) { const p = s[i]; while (hi.length >= 2 && cr(hi[hi.length - 2], hi[hi.length - 1], p) <= 0) hi.pop(); hi.push(p); }
    lo.pop(); hi.pop();
    return lo.concat(hi);
}

function resampleHullArcLength(hull: readonly Pt2[], count = 72): Pt2[] {
    const n = hull.length;
    if (n < 3) return hull.slice();
    const cum: number[] = [0];
    for (let i = 0; i < n; i++) {
        const a = hull[i], b = hull[(i + 1) % n];
        cum.push(cum[i] + Math.hypot(b[0] - a[0], b[1] - a[1]));
    }
    const perim = cum[n];
    if (perim < 1e-3) return hull.slice();
    const out: Pt2[] = [];
    let seg = 0;
    for (let k = 0; k < count; k++) {
        const target = (k / count) * perim;
        while (seg < n - 1 && cum[seg + 1] < target) seg++;
        const len = Math.max(1e-9, cum[seg + 1] - cum[seg]);
        const t = Math.max(0, Math.min(1, (target - cum[seg]) / len));
        const a = hull[seg], b = hull[(seg + 1) % n];
        out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
    return out;
}

function mainDiscForegroundPoints(bin: Uint8Array, w: number, h: number): Pt2[] {
    const r = Math.max(3, Math.min(10, Math.round(Math.min(w, h) / 64)));
    const tmp = new Uint8Array(w * h), closed = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        let hit = 0;
        for (let dx = -r; dx <= r; dx++) {
            const nx = x + dx; if (nx >= 0 && nx < w && bin[y * w + nx]) { hit = 1; break; }
        }
        tmp[y * w + x] = hit;
    }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        let hit = 0;
        for (let dy = -r; dy <= r; dy++) {
            const ny = y + dy; if (ny >= 0 && ny < h && tmp[ny * w + x]) { hit = 1; break; }
        }
        closed[y * w + x] = hit;
    }
    const vis = new Uint8Array(w * h);
    const stack: number[] = [];
    let bestPts: Pt2[] = [], bestArea = 0;
    for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) {
        const st = y * w + x;
        if (!closed[st] || vis[st]) continue;
        stack.length = 0; stack.push(st); vis[st] = 1;
        const borderPts: Pt2[] = [];
        let area = 0;
        while (stack.length) {
            const idx = stack.pop()!;
            const px = idx % w, py = (idx - px) / w;
            area++;
            if (bin[idx]) borderPts.push([px + 0.5, py + 0.5]);
            if (px > 0 && closed[idx - 1] && !vis[idx - 1]) { vis[idx - 1] = 1; stack.push(idx - 1); }
            if (px < w - 1 && closed[idx + 1] && !vis[idx + 1]) { vis[idx + 1] = 1; stack.push(idx + 1); }
            if (py > 0 && closed[idx - w] && !vis[idx - w]) { vis[idx - w] = 1; stack.push(idx - w); }
            if (py < h - 1 && closed[idx + w] && !vis[idx + w]) { vis[idx + w] = 1; stack.push(idx + w); }
        }
        if (area > bestArea && borderPts.length >= 24) { bestArea = area; bestPts = borderPts; }
    }
    return bestPts;
}

function fitRobustOuterEllipse(bin: Uint8Array, w: number, h: number): { fit: EllipseFit; coverage: number } | null {
    const fg = mainDiscForegroundPoints(bin, w, h);
    if (fg.length < 30) return null;
    const hull = convexHull(fg);
    if (hull.length < 10) return null;
    const uniform = resampleHullArcLength(hull, 72);

    const fit0 = fitEllipseDirect(uniform);
    if (!fit0) return null;
    const scoreAndFilter = (e: EllipseFit): { inliers: Pt2[]; coverage: number } => {
        const rs = uniform.map(p => {
            const q = applyMat3(e.toUnit, p[0], p[1]);
            return Math.hypot(q[0], q[1]);
        });
        const sorted = rs.slice().sort((a, b) => a - b);
        const medR = sorted[Math.floor(sorted.length / 2)] || 1;
        const inliers: Pt2[] = [];
        const bins = new Uint8Array(12);
        for (let i = 0; i < uniform.length; i++) {
            if (rs[i] < medR - 0.055 * medR || rs[i] > medR + 0.065 * medR) continue;
            inliers.push(uniform[i]);
            const q = applyMat3(e.toUnit, uniform[i][0], uniform[i][1]);
            const ang = Math.atan2(q[1], q[0]) + Math.PI;
            bins[Math.min(11, Math.floor((ang / (Math.PI * 2)) * 12))] = 1;
        }
        let hit = 0;
        for (let k = 0; k < 12; k++) hit += bins[k];
        return { inliers, coverage: hit / 12 };
    };

    const s0 = scoreAndFilter(fit0);
    if (s0.inliers.length < 24 || s0.coverage < 0.75) return null;
    const fit1 = fitEllipseDirect(s0.inliers) || fit0;
    const s1 = scoreAndFilter(fit1);
    if (s1.inliers.length < 24 || s1.coverage < 0.75) return null;
    return { fit: fit1, coverage: s1.coverage };
}

interface RelaxedRing { cx: number; cy: number; size: number; score: number; }

const medianOf = (arr: readonly number[], fb: number): number => {
    if (!arr.length) return fb;
    const s = arr.slice().sort((a, b) => a - b);
    return s[Math.floor(s.length / 2)];
};

function sampleBilin(field: Float32Array, w: number, h: number, x: number, y: number): number {
    if (x < 0 || x >= w - 1 || y < 0 || y >= h - 1) return 0;
    const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0, i = y0 * w + x0;
    return (field[i] * (1 - fx) + field[i + 1] * fx) * (1 - fy) +
        (field[i + w] * (1 - fx) + field[i + w + 1] * fx) * fy;
}

function detectRelaxedEllipticalLocators(bin: Uint8Array, field: Float32Array, w: number, h: number, thresh: number): RelaxedRing[] {
    const minDiam = 14, maxDiam = Math.min(w, h) * 0.34;
    const vis = new Uint8Array(w * h);
    const stack: number[] = [];
    const found: RelaxedRing[] = [];

    for (let y = 0; y < h && found.length < 16; y++) for (let x = 0; x < w && found.length < 16; x++) {
        const st = y * w + x;
        if (!bin[st] || vis[st]) continue;
        stack.length = 0; stack.push(st); vis[st] = 1;
        let minX = x, maxX = x, minY = y, maxY = y, sx = 0, sy = 0, area = 0;
        const pts: number[] = [];
        while (stack.length) {
            const idx = stack.pop()!, px = idx % w, py = (idx - px) / w;
            area++; sx += px; sy += py;
            if (px < minX) minX = px; if (px > maxX) maxX = px;
            if (py < minY) minY = py; if (py > maxY) maxY = py;
            if (pts.length < 15000) pts.push(px, py);
            if (px > 0 && bin[idx - 1] && !vis[idx - 1]) { vis[idx - 1] = 1; stack.push(idx - 1); }
            if (px < w - 1 && bin[idx + 1] && !vis[idx + 1]) { vis[idx + 1] = 1; stack.push(idx + 1); }
            if (py > 0 && bin[idx - w] && !vis[idx - w]) { vis[idx - w] = 1; stack.push(idx - w); }
            if (py < h - 1 && bin[idx + w] && !vis[idx + w]) { vis[idx + w] = 1; stack.push(idx + w); }
        }
        const bw = maxX - minX + 1, bh = maxY - minY + 1;
        const diam = (bw + bh) * 0.5;
        if (diam < minDiam || diam > maxDiam) continue;
        const aspect = bw / bh;
        if (aspect < 0.58 || aspect > 1.72) continue;
        const density = area / (bw * bh);
        if (density < 0.12 || density > 0.65) continue;

        const cOff = Math.max(1, Math.round(Math.min(bw, bh) * 0.08));
        const cornerHits =
            (bin[Math.min(h - 1, minY + cOff) * w + Math.min(w - 1, minX + cOff)] ? 1 : 0) +
            (bin[Math.min(h - 1, minY + cOff) * w + Math.max(0, maxX - cOff)] ? 1 : 0) +
            (bin[Math.max(0, maxY - cOff) * w + Math.min(w - 1, minX + cOff)] ? 1 : 0) +
            (bin[Math.max(0, maxY - cOff) * w + Math.max(0, maxX - cOff)] ? 1 : 0);
        if (cornerHits >= 2) continue;

        const cx0 = sx / area, cy0 = sy / area;
        let sumD = 0, sumD2 = 0;
        const nP = pts.length / 2;
        for (let i = 0; i < pts.length; i += 2) {
            const d = Math.hypot(pts[i] - cx0, pts[i + 1] - cy0);
            sumD += d; sumD2 += d * d;
        }
        const meanD = sumD / nP;
        const stdD = Math.sqrt(Math.max(0, sumD2 / nP - meanD * meanD));
        if (meanD < diam * 0.22 || stdD / meanD > 0.25) continue;

        let dxSum = 0, dySum = 0, dotArea = 0;
        const inR = Math.max(2, Math.floor(meanD * 0.62));
        for (let dy = -inR; dy <= inR; dy++) for (let dx = -inR; dx <= inR; dx++) {
            if (Math.hypot(dx, dy) > inR) continue;
            const ix = Math.round(cx0 + dx), iy = Math.round(cy0 + dy);
            if (ix >= 0 && ix < w && iy >= 0 && iy < h && bin[iy * w + ix]) { dxSum += ix; dySum += iy; dotArea++; }
        }
        if (dotArea < 3) continue;
        const dcx = dxSum / dotArea, dcy = dySum / dotArea;
        if (Math.hypot(dcx - cx0, dcy - cy0) > meanD * 0.30) continue;
        const innerR = Math.sqrt(dotArea / Math.PI);
        if (innerR > meanD * 0.68) continue;

        const outPts: Pt2[] = [], inPts: Pt2[] = [], rOuts: number[] = [];
        const N = 48;
        for (let k = 0; k < N; k++) {
            const a = (k / N) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
            let ri = -1, ro = -1;
            const rStart = Math.max(innerR + 1.2, meanD * 0.48), rEnd = Math.min(w, meanD * 1.85);
            for (let r = rStart; r <= rEnd; r += 0.35) {
                const hit = sampleBilin(field, w, h, cx0 + ca * r, cy0 + sa * r) >= thresh;
                if (hit && ri === -1) ri = r;
                else if (!hit && ri !== -1) { ro = r; break; }
            }
            if (ri > 0 && ro > ri && (ro - ri) < meanD * 0.68) {
                inPts.push([cx0 + ca * ri, cy0 + sa * ri]);
                outPts.push([cx0 + ca * ro, cy0 + sa * ro]);
                rOuts.push(ro);
            }
        }
        if (outPts.length < 24 || inPts.length < 24) continue;
        const eOut = fitEllipseDirect(outPts);
        if (!eOut) continue;

        let err2 = 0, rMin = Infinity, rMax = 0;
        for (const p of outPts) {
            const u = applyMat3(eOut.toUnit, p[0], p[1]);
            const ru = Math.hypot(u[0], u[1]);
            err2 += (ru - 1) * (ru - 1);
            const rr = Math.hypot(p[0] - eOut.cx, p[1] - eOut.cy);
            if (rr < rMin) rMin = rr;
            if (rr > rMax) rMax = rr;
        }
        const rmsRel = Math.sqrt(err2 / outPts.length);
        const maxMinRatio = rMax / Math.max(1e-3, rMin);
        if (rmsRel > 0.08 || maxMinRatio > 1.45) continue;

        let clearCnt = 0;
        for (let k = 0; k < 16; k++) {
            const idx = Math.floor((k / 16) * inPts.length);
            const gx = (dcx + inPts[idx][0]) * 0.5, gy = (dcy + inPts[idx][1]) * 0.5;
            if (sampleBilin(field, w, h, gx, gy) < thresh) clearCnt++;
        }
        if (clearCnt < 10) continue;

        const score = Math.max(0.1, Math.min(1, 1 - rmsRel * 6));
        found.push({ cx: eOut.cx, cy: eOut.cy, size: medianOf(rOuts, meanD) * 2, score });
    }
    return found.sort((a, b) => b.score - a.score);
}

function selectRelaxedTriplet(pts: readonly RelaxedRing[]): { TL: RelaxedRing; TR: RelaxedRing; BL: RelaxedRing } | null {
    const sorted = pts.slice(0, 12);
    if (sorted.length < 3) return null;
    let best: { TL: RelaxedRing; TR: RelaxedRing; BL: RelaxedRing; score: number } | null = null;
    for (let i = 0; i < sorted.length; i++) for (let j = i + 1; j < sorted.length; j++) for (let k = j + 1; k < sorted.length; k++) {
        const p = [sorted[i], sorted[j], sorted[k]];
        const sz = p.map(x => x.size);
        if (Math.max(...sz) / Math.max(1e-6, Math.min(...sz)) > 1.65) continue;
        const d01 = Math.hypot(p[0].cx - p[1].cx, p[0].cy - p[1].cy);
        const d12 = Math.hypot(p[1].cx - p[2].cx, p[1].cy - p[2].cy);
        const d02 = Math.hypot(p[0].cx - p[2].cx, p[0].cy - p[2].cy);
        const top = [
            { c: 0, a: 1, b: 2, da: d01, db: d02, dh: d12 },
            { c: 1, a: 0, b: 2, da: d01, db: d12, dh: d02 },
            { c: 2, a: 0, b: 1, da: d02, db: d12, dh: d01 }
        ].sort((x, y) => y.dh - x.dh)[0];
        const fAvg = (sz[0] + sz[1] + sz[2]) / 3;
        if (top.da < fAvg * 1.4 || top.db < fAvg * 1.4) continue;
        const lenRatio = Math.max(top.da, top.db) / Math.max(1e-6, Math.min(top.da, top.db));
        if (lenRatio > 1.35) continue;
        const C = p[top.c], A = p[top.a], B = p[top.b];
        const v1x = A.cx - C.cx, v1y = A.cy - C.cy, v2x = B.cx - C.cx, v2y = B.cy - C.cy;
        const cosAng = Math.abs((v1x * v2x + v1y * v2y) / Math.max(1e-6, top.da * top.db));
        if (cosAng > 0.35) continue;
        const cross = v1x * v2y - v1y * v2x;
        const TR = cross > 0 ? A : B, BL = cross > 0 ? B : A;
        const score = (p[0].score + p[1].score + p[2].score) * 10 - cosAng * 3 - (lenRatio - 1) * 2;
        if (!best || score > best.score) best = { TL: C, TR, BL, score };
    }
    return best ? { TL: best.TL, TR: best.TR, BL: best.BL } : null;
}

export function kleinBoostMat3(u: number, v: number): Mat3 {
    const r2 = u * u + v * v;
    const r = Math.sqrt(r2);
    if (r < 1e-12) return [1, 0, 0, 0, 1, 0, 0, 0, 1];
    const s = Math.sqrt(Math.max(1e-12, 1 - r2));
    const c = u / r, sn = v / r;
    const R: Mat3 = [c, sn, 0, -sn, c, 0, 0, 0, 1];
    const Rinv: Mat3 = [c, -sn, 0, sn, c, 0, 0, 0, 1];
    const B: Mat3 = [1, 0, -r, 0, s, 0, -r, 0, 1];
    return mulMat3(mulMat3(Rinv, B), R);
}

function solveKleinOffset(unitTL: Pt2, unitTR: Pt2, unitBL: Pt2): { u: number; v: number; B: Mat3; loss: number } | null {
    const evalLoss = (u: number, v: number): number => {
        if (u * u + v * v >= 0.85 * 0.85) return 1e6;
        const B = kleinBoostMat3(u, v);
        for (const p of [unitTL, unitTR, unitBL]) {
            if (B[6] * p[0] + B[7] * p[1] + B[8] <= 0.05) return 1e6;
        }
        const tl = applyMat3(B, unitTL[0], unitTL[1]);
        const tr = applyMat3(B, unitTR[0], unitTR[1]);
        const bl = applyMat3(B, unitBL[0], unitBL[1]);
        const r1 = Math.hypot(tl[0], tl[1]), r2 = Math.hypot(tr[0], tr[1]), r3 = Math.hypot(bl[0], bl[1]);
        const rm = (r1 + r2 + r3) / 3;
        if (rm < 0.25 || rm > 0.96) return 1e5;
        const midX = tr[0] + bl[0], midY = tr[1] + bl[1];
        const v1x = tr[0] - tl[0], v1y = tr[1] - tl[1];
        const v2x = bl[0] - tl[0], v2y = bl[1] - tl[1];
        const cosA = (v1x * v2x + v1y * v2y) / Math.max(1e-6, Math.hypot(v1x, v1y) * Math.hypot(v2x, v2y));
        return (r1 - r2) ** 2 + (r2 - r3) ** 2 + (r1 - r3) ** 2 + midX * midX + midY * midY + (rm * cosA) ** 2;
    };

    let bestU = 0, bestV = 0, bestF = evalLoss(0, 0);
    for (let i = 0; i <= 12; i++) {
        const u = -0.78 + (1.56 * i) / 12;
        for (let j = 0; j <= 12; j++) {
            const v = -0.78 + (1.56 * j) / 12;
            if (u * u + v * v >= 0.84 * 0.84) continue;
            const fv = evalLoss(u, v);
            if (fv < bestF) { bestU = u; bestV = v; bestF = fv; }
        }
    }
    const step = 0.08;
    const simp: [number, number, number][] = [
        [bestU, bestV, bestF],
        [bestU + step, bestV, evalLoss(bestU + step, bestV)],
        [bestU, bestV + step, evalLoss(bestU, bestV + step)]
    ];
    for (let iter = 0; iter < 90; iter++) {
        simp.sort((a, b) => a[2] - b[2]);
        const b = simp[0], g = simp[1], w = simp[2];
        const cx = (b[0] + g[0]) * 0.5, cy = (b[1] + g[1]) * 0.5;
        const rx = cx + (cx - w[0]), ry = cy + (cy - w[1]), fr = evalLoss(rx, ry);
        if (b[2] <= fr && fr < g[2]) simp[2] = [rx, ry, fr];
        else if (fr < b[2]) {
            const ex = cx + 2 * (rx - cx), ey = cy + 2 * (ry - cy), fe = evalLoss(ex, ey);
            simp[2] = fe < fr ? [ex, ey, fe] : [rx, ry, fr];
        } else {
            const kx = cx + 0.5 * (w[0] - cx), ky = cy + 0.5 * (w[1] - cy), fk = evalLoss(kx, ky);
            if (fk < w[2]) simp[2] = [kx, ky, fk];
            else {
                const m1x = (b[0] + g[0]) * 0.5, m1y = (b[1] + g[1]) * 0.5;
                const m2x = (b[0] + w[0]) * 0.5, m2y = (b[1] + w[1]) * 0.5;
                simp[1] = [m1x, m1y, evalLoss(m1x, m1y)];
                simp[2] = [m2x, m2y, evalLoss(m2x, m2y)];
            }
        }
    }
    simp.sort((a, b) => a[2] - b[2]);
    const [u, v, loss] = simp[0];
    if (Math.hypot(u, v) > 0.85 || !Number.isFinite(loss) || loss > 0.08) return null;
    return { u, v, B: kleinBoostMat3(u, v), loss };
}

function buildSimpleFieldAndBin(rgba: ArrayLike<number>, w: number, h: number, invert: boolean, thresh: number): { field: Float32Array; bin: Uint8Array } {
    const field = new Float32Array(w * h), bin = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) {
        const p = i * 4, a = (rgba[p + 3] ?? 255) / 255;
        const lum = ((0.299 * (rgba[p] || 0) + 0.587 * (rgba[p + 1] || 0) + 0.114 * (rgba[p + 2] || 0)) * a + 255 * (1 - a)) / 255;
        const ink = invert ? lum : 1 - lum;
        field[i] = ink;
        bin[i] = ink >= thresh ? 1 : 0;
    }
    return { field, bin };
}

export function tryRectifyPerspectiveWxacode(
    rgba: ArrayLike<number>, w: number, h: number, opts?: RectifyWxaOptions
): RectifyWxaResult | null {
    const outSize = opts?.outSize ?? 512;
    const pad = opts?.pad ?? 24;
    const innerR = (outSize - pad * 2) * 0.5;
    const thresh = opts?.thresh ?? 0.5;

    const fallbackFb = !opts?.adaptiveBin || !opts?.field ? buildSimpleFieldAndBin(rgba, w, h, !!opts?.invert, thresh) : null;
    const bin = opts?.adaptiveBin ?? fallbackFb!.bin;

    const outer = fitRobustOuterEllipse(bin, w, h);
    if (!outer) return null;

    const unitToRect: Mat3 = [innerR, 0, outSize * 0.5, 0, innerR, outSize * 0.5, 0, 0, 1];
    const rectToUnit: Mat3 = [1 / innerR, 0, -outSize * 0.5 / innerR, 0, 1 / innerR, -outSize * 0.5 / innerR, 0, 0, 1];
    const workToAff = mulMat3(unitToRect, outer.fit.toUnit);
    const affToWork = invertMat3(workToAff);
    if (!affToWork) return null;

    const affRgba = warpRgbaHomography(rgba, w, h, affToWork, outSize, outSize);
    const affFb = buildSimpleFieldAndBin(affRgba, outSize, outSize, !!opts?.invert, thresh);

    const cands = detectRelaxedEllipticalLocators(affFb.bin, affFb.field, outSize, outSize, thresh);
    const trip = selectRelaxedTriplet(cands);
    if (!trip) return null;

    const unitTL = applyMat3(rectToUnit, trip.TL.cx, trip.TL.cy);
    const unitTR = applyMat3(rectToUnit, trip.TR.cx, trip.TR.cy);
    const unitBL = applyMat3(rectToUnit, trip.BL.cx, trip.BL.cy);

    const klein = solveKleinOffset(unitTL, unitTR, unitBL);
    if (!klein) return null;

    const rTL = applyMat3(klein.B, unitTL[0], unitTL[1]);
    const rTR = applyMat3(klein.B, unitTR[0], unitTR[1]);
    const rBL = applyMat3(klein.B, unitBL[0], unitBL[1]);
    const rotAng = -Math.atan2(rTR[1] - rTL[1], rTR[0] - rTL[0]);
    const cr = Math.cos(rotAng), sr = Math.sin(rotAng);
    // 手性校验：y 向下坐标系中 BL 应在 TL 下方
    const blY = sr * (rBL[0] - rTL[0]) + cr * (rBL[1] - rTL[1]);
    const flipY: Mat3 = blY < 0 ? [1, 0, 0, 0, -1, 0, 0, 0, 1] : [1, 0, 0, 0, 1, 0, 0, 0, 1];
    const Ralign: Mat3 = mulMat3(flipY, [cr, -sr, 0, sr, cr, 0, 0, 0, 1]);

    const workToRect = mulMat3(mulMat3(unitToRect, mulMat3(Ralign, klein.B)), outer.fit.toUnit);
    const rectToWork = invertMat3(workToRect);
    if (!rectToWork) return null;

    const rectifiedRgba = warpRgbaHomography(rgba, w, h, rectToWork, outSize, outSize);
    let locatorCount = 3, rayStrength = 0;
    if (opts?.scoreWarped) {
        const sc = opts.scoreWarped(rectifiedRgba, outSize);
        locatorCount = sc.locatorCount;
        rayStrength = sc.rayStrength;
        if (sc.locatorCount < 3 || sc.medianScore < 0.45 || (sc.rayStrength > 0 && sc.rayStrength < 0.62)) {
            return null;
        }
    }
    return {
        rectifiedRgba, width: outSize, height: outSize,
        workToRect, rectToWork,
        kleinRadius: Math.hypot(klein.u, klein.v),
        coverage: outer.coverage,
        locatorCount, rayStrength
    };
}
