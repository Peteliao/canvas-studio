/* 常规二维码透视拉正 Pass 2 模块（纯 TS、零 DOM、零外部依赖、零循环引用）
 * 仅在正面 Fast-Path 未检出或时序线置信度不足时触发：
 *   1) Jordan 对 (8-dark / 4-white) 连通域树找「深外框 → 白内环 → 深 3×3 芯」3 层嵌套回字（透视/旋转不变）
 *   2) 像素边界中点凸包 + 中段 PCA 直线拟合求 4 个亚像素角点（兼顾外框 7×7 与粘连回退白环 5×5）
 *   3) 放宽三胞胎筛选 → 初始 4 点估算阶数 N=17+4V → 12 点 Hartley 归一化 DLT（9×9 Jacobi 求解）
 *   4) 预乘 Alpha 双线性重采样拉正到 512×512（与现有正面引擎 1:1 等尺度，零像素语义漂移） */

export type Pt2 = [number, number];
export type Mat3 = [number, number, number, number, number, number, number, number, number];

export interface RectifyQrOptions {
    invert?: boolean;
    /** 归一化阈值 0–1（默认 0.5） */
    thresh?: number;
    /** 主拉正画布尺寸（默认 512，保持与现有正面引擎 1:1 同尺度） */
    outSize?: number;
    /** 拉正画布内留白（默认 24px） */
    pad?: number;
    /** 外部提供的自适应二值图（推荐传 buildAdaptiveFieldAndBin().bin） */
    adaptiveBin?: Uint8Array;
    /** 外部提供的墨量场（用于全局阈值回退） */
    field?: Float32Array;
    /** 评分回调：返回拉正后图像上的时序线吻合度（0–1）与是否命中锚点 */
    scoreWarped?: (warpedRgba: Uint8ClampedArray, size: number) => { hasAnchor: boolean; timingScore: number };
}

export interface RectifyQrResult {
    rectifiedRgba: Uint8ClampedArray;
    width: number;
    height: number;
    /** work 坐标 → 512×512 拉正坐标 */
    workToRect: Mat3;
    /** 512×512 拉正坐标 → work 坐标（供高清 origCanvas Logo ROI 逆映射采样） */
    rectToWork: Mat3;
    order: number;
    timingScore: number;
    finderCount: number;
}

/* -------------------- 3×3 单应与 Hartley 归一化 DLT -------------------- */

export function applyMat3(H: readonly number[], x: number, y: number): Pt2 {
    const w = H[6] * x + H[7] * y + H[8];
    const k = Math.abs(w) < 1e-12 ? 1 : 1 / w;
    return [(H[0] * x + H[1] * y + H[2]) * k, (H[3] * x + H[4] * y + H[5]) * k];
}

export function mulMat3(A: readonly number[], B: readonly number[]): Mat3 {
    return [
        A[0] * B[0] + A[1] * B[3] + A[2] * B[6],
        A[0] * B[1] + A[1] * B[4] + A[2] * B[7],
        A[0] * B[2] + A[1] * B[5] + A[2] * B[8],
        A[3] * B[0] + A[4] * B[3] + A[5] * B[6],
        A[3] * B[1] + A[4] * B[4] + A[5] * B[7],
        A[3] * B[2] + A[4] * B[5] + A[5] * B[8],
        A[6] * B[0] + A[7] * B[3] + A[8] * B[6],
        A[6] * B[1] + A[7] * B[4] + A[8] * B[7],
        A[6] * B[2] + A[7] * B[5] + A[8] * B[8]
    ];
}

export function invertMat3(M: ArrayLike<number>): Mat3 | null {
    const m0 = M[0], m1 = M[1], m2 = M[2];
    const m3 = M[3], m4 = M[4], m5 = M[5];
    const m6 = M[6], m7 = M[7], m8 = M[8];
    const c00 = m4 * m8 - m5 * m7;
    const c01 = -(m3 * m8 - m5 * m6);
    const c02 = m3 * m7 - m4 * m6;
    const det = m0 * c00 + m1 * c01 + m2 * c02;
    if (Math.abs(det) < 1e-14) return null;
    const inv = 1 / det;
    return [
        c00 * inv,
        -(m1 * m8 - m2 * m7) * inv,
        (m1 * m5 - m2 * m4) * inv,
        c01 * inv,
        (m0 * m8 - m2 * m6) * inv,
        -(m0 * m5 - m2 * m3) * inv,
        c02 * inv,
        -(m0 * m7 - m1 * m6) * inv,
        (m0 * m4 - m1 * m3) * inv
    ];
}

function hartleyNormalize(pts: readonly Pt2[]): { norm: Pt2[]; T: Mat3 } {
    let mx = 0, my = 0;
    for (const p of pts) { mx += p[0]; my += p[1]; }
    mx /= pts.length; my /= pts.length;
    let avgD = 0;
    for (const p of pts) avgD += Math.hypot(p[0] - mx, p[1] - my);
    avgD /= pts.length;
    const s = Math.SQRT2 / Math.max(avgD, 1e-9);
    const norm: Pt2[] = pts.map(p => [(p[0] - mx) * s, (p[1] - my) * s]);
    return { norm, T: [s, 0, -s * mx, 0, s, -s * my, 0, 0, 1] };
}

/** 9×9 对称半正定矩阵 Jacobi 特征分解，返回最小特征值对应的单位特征向量 */
function smallestEigvec9(ATA: Float64Array): Float64Array {
    const N = 9;
    const M = new Float64Array(ATA);
    const V = new Float64Array(N * N);
    for (let i = 0; i < N; i++) V[i * N + i] = 1;

    for (let iter = 0; iter < 140; iter++) {
        let p = 0, q = 1, maxV = 0;
        for (let i = 0; i < N; i++) {
            for (let j = i + 1; j < N; j++) {
                const av = Math.abs(M[i * N + j]);
                if (av > maxV) { maxV = av; p = i; q = j; }
            }
        }
        if (maxV < 1e-13) break;
        const app = M[p * N + p], aqq = M[q * N + q], apq = M[p * N + q];
        const diff = aqq - app;
        let t: number;
        if (Math.abs(diff) < 1e-18) t = 1;
        else {
            const phi = diff / (2 * apq);
            t = (phi >= 0 ? 1 : -1) / (Math.abs(phi) + Math.sqrt(phi * phi + 1));
        }
        const c = 1 / Math.sqrt(1 + t * t);
        const s = t * c;
        const tau = s / (1 + c);
        M[p * N + q] = 0; M[q * N + p] = 0;
        M[p * N + p] = app - t * apq;
        M[q * N + q] = aqq + t * apq;
        for (let r = 0; r < N; r++) {
            if (r === p || r === q) continue;
            const mrp = M[r * N + p], mrq = M[r * N + q];
            const nrp = mrp - s * (mrq + tau * mrp);
            const nrq = mrq + s * (mrp - tau * mrq);
            M[r * N + p] = nrp; M[p * N + r] = nrp;
            M[r * N + q] = nrq; M[q * N + r] = nrq;
        }
        for (let r = 0; r < N; r++) {
            const vrp = V[r * N + p], vrq = V[r * N + q];
            V[r * N + p] = vrp - s * (vrq + tau * vrp);
            V[r * N + q] = vrq + s * (vrp - tau * vrq);
        }
    }
    let minIdx = 0, minVal = M[0];
    for (let i = 1; i < N; i++) {
        if (M[i * N + i] < minVal) { minVal = M[i * N + i]; minIdx = i; }
    }
    const vec = new Float64Array(N);
    for (let r = 0; r < N; r++) vec[r] = V[r * N + minIdx];
    return vec;
}

/** 过定 Hartley 归一化 DLT：求解映射 src → dst 的 3×3 单应矩阵（n ≥ 4，推荐 12 点） */
export function solveHomographyDLT(src: readonly Pt2[], dst: readonly Pt2[]): Mat3 | null {
    const n = Math.min(src.length, dst.length);
    if (n < 4) return null;
    const { norm: sn, T: Ts } = hartleyNormalize(src.slice(0, n));
    const { norm: dn, T: Td } = hartleyNormalize(dst.slice(0, n));
    const invTd = invertMat3(Td);
    if (!invTd) return null;

    const ATA = new Float64Array(81);
    const addRow = (row: readonly number[]): void => {
        for (let i = 0; i < 9; i++) {
            const ri = row[i];
            if (ri === 0) continue;
            for (let j = i; j < 9; j++) ATA[i * 9 + j] += ri * row[j];
        }
    };
    for (let k = 0; k < n; k++) {
        const [u, v] = sn[k], [x, y] = dn[k];
        addRow([u, v, 1, 0, 0, 0, -x * u, -x * v, -x]);
        addRow([0, 0, 0, u, v, 1, -y * u, -y * v, -y]);
    }
    for (let i = 0; i < 9; i++) for (let j = 0; j < i; j++) ATA[i * 9 + j] = ATA[j * 9 + i];

    const h = smallestEigvec9(ATA);
    const Hn: Mat3 = [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], h[8]];
    const H = mulMat3(mulMat3(invTd, Hn), Ts);
    if (Math.abs(H[8]) < 1e-12) return null;
    const s = 1 / H[8];
    return [H[0] * s, H[1] * s, H[2] * s, H[3] * s, H[4] * s, H[5] * s, H[6] * s, H[7] * s, 1];
}

/* -------------------- 预乘 Alpha 双线性单应重采样 -------------------- */

function estimateCornerBgRgba(rgba: ArrayLike<number>, w: number, h: number): [number, number, number, number] {
    const pts: Pt2[] = [[1, 1], [w - 2, 1], [1, h - 2], [w - 2, h - 2]];
    let r = 0, g = 0, b = 0, a = 0, n = 0;
    for (const [px, py] of pts) {
        const x = Math.max(0, Math.min(w - 1, Math.round(px)));
        const y = Math.max(0, Math.min(h - 1, Math.round(py)));
        const i = (y * w + x) * 4;
        r += rgba[i] ?? 255; g += rgba[i + 1] ?? 255; b += rgba[i + 2] ?? 255; a += rgba[i + 3] ?? 255; n++;
    }
    if (!n) return [255, 255, 255, 255];
    const ma = Math.round(a / n);
    if (ma < 40) return [255, 255, 255, 0];
    return [Math.round(r / n), Math.round(g / n), Math.round(b / n), ma];
}

/** 预乘 Alpha 双线性重采样：避免透明背景边缘出现黑边 */
export function warpRgbaHomography(
    srcRgba: ArrayLike<number>, srcW: number, srcH: number,
    dstToSrc: readonly number[], outW: number, outH: number,
    bgRgba?: readonly [number, number, number, number]
): Uint8ClampedArray {
    const bg = bgRgba ?? estimateCornerBgRgba(srcRgba, srcW, srcH);
    const out = new Uint8ClampedArray(outW * outH * 4);
    const h0 = dstToSrc[0], h1 = dstToSrc[1], h2 = dstToSrc[2];
    const h3 = dstToSrc[3], h4 = dstToSrc[4], h5 = dstToSrc[5];
    const h6 = dstToSrc[6], h7 = dstToSrc[7], h8 = dstToSrc[8];

    for (let y = 0; y < outH; y++) {
        const dy = y + 0.5;
        let numX = h1 * dy + h2 + h0 * 0.5;
        let numY = h4 * dy + h5 + h3 * 0.5;
        let den = h7 * dy + h8 + h6 * 0.5;
        for (let x = 0; x < outW; x++, numX += h0, numY += h3, den += h6) {
            const o = (y * outW + x) * 4;
            if (Math.abs(den) < 1e-9) {
                out[o] = bg[0]; out[o + 1] = bg[1]; out[o + 2] = bg[2]; out[o + 3] = bg[3];
                continue;
            }
            const sx = numX / den - 0.5;
            const sy = numY / den - 0.5;
            if (sx < 0 || sy < 0 || sx > srcW - 1 || sy > srcH - 1) {
                out[o] = bg[0]; out[o + 1] = bg[1]; out[o + 2] = bg[2]; out[o + 3] = bg[3];
                continue;
            }
            const x0 = Math.floor(sx), y0 = Math.floor(sy);
            const x1 = Math.min(srcW - 1, x0 + 1), y1 = Math.min(srcH - 1, y0 + 1);
            const fx = sx - x0, fy = sy - y0;
            const w00 = (1 - fx) * (1 - fy), w10 = fx * (1 - fy);
            const w01 = (1 - fx) * fy, w11 = fx * fy;
            const i00 = (y0 * srcW + x0) * 4, i10 = (y0 * srcW + x1) * 4;
            const i01 = (y1 * srcW + x0) * 4, i11 = (y1 * srcW + x1) * 4;

            const a00 = (srcRgba[i00 + 3] ?? 255) / 255, a10 = (srcRgba[i10 + 3] ?? 255) / 255;
            const a01 = (srcRgba[i01 + 3] ?? 255) / 255, a11 = (srcRgba[i11 + 3] ?? 255) / 255;
            const a = w00 * a00 + w10 * a10 + w01 * a01 + w11 * a11;
            if (a < 1e-4) {
                out[o] = 0; out[o + 1] = 0; out[o + 2] = 0; out[o + 3] = 0;
                continue;
            }
            const invA = 1 / a;
            out[o] = Math.round((w00 * (srcRgba[i00] || 0) * a00 + w10 * (srcRgba[i10] || 0) * a10 + w01 * (srcRgba[i01] || 0) * a01 + w11 * (srcRgba[i11] || 0) * a11) * invA);
            out[o + 1] = Math.round((w00 * (srcRgba[i00 + 1] || 0) * a00 + w10 * (srcRgba[i10 + 1] || 0) * a10 + w01 * (srcRgba[i01 + 1] || 0) * a01 + w11 * (srcRgba[i11 + 1] || 0) * a11) * invA);
            out[o + 2] = Math.round((w00 * (srcRgba[i00 + 2] || 0) * a00 + w10 * (srcRgba[i10 + 2] || 0) * a10 + w01 * (srcRgba[i01 + 2] || 0) * a01 + w11 * (srcRgba[i11 + 2] || 0) * a11) * invA);
            out[o + 3] = Math.round(a * 255);
        }
    }
    return out;
}

/* -------------------- 3 层拓扑嵌套回字检测 + 亚像素四边形拟合 -------------------- */

interface ComponentInfo {
    id: number;
    isDark: boolean;
    area: number;
    sumX: number;
    sumY: number;
    touchesBorder: boolean;
    parent: number;
    childDarkArea: number;
    bestCoreId: number;
    bestCoreArea: number;
}

interface PerspectiveFinder {
    cx: number;
    cy: number;
    corners: [Pt2, Pt2, Pt2, Pt2];
    equivSize7: number;
    /** true = 外框粘连回退到了 5×5 白内环（对应 [1..6]）；false = 完整 7×7 外框（[0..7]） */
    isHole: boolean;
    score: number;
}

function polyArea(pts: readonly Pt2[]): number {
    let a = 0;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        a += pts[j][0] * pts[i][1] - pts[i][0] * pts[j][1];
    }
    return Math.abs(a) * 0.5;
}

function convexHull(pts: Pt2[]): Pt2[] {
    if (pts.length <= 3) return pts;
    const sorted = pts.slice().sort((a, b) => a[0] !== b[0] ? a[0] - b[0] : a[1] - b[1]);
    const cross = (o: Pt2, a: Pt2, b: Pt2): number => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lo: Pt2[] = [];
    for (const p of sorted) {
        while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop();
        lo.push(p);
    }
    const hi: Pt2[] = [];
    for (let i = sorted.length - 1; i >= 0; i--) {
        const p = sorted[i];
        while (hi.length >= 2 && cross(hi[hi.length - 2], hi[hi.length - 1], p) <= 0) hi.pop();
        hi.push(p);
    }
    lo.pop(); hi.pop();
    return lo.concat(hi);
}

function fitPcaLine(pts: readonly Pt2[]): { nx: number; ny: number; d: number; rms: number } | null {
    const n = pts.length;
    if (n < 3) return null;
    let mx = 0, my = 0;
    for (const p of pts) { mx += p[0]; my += p[1]; }
    mx /= n; my /= n;
    let cxx = 0, cxy = 0, cyy = 0;
    for (const p of pts) {
        const dx = p[0] - mx, dy = p[1] - my;
        cxx += dx * dx; cxy += dx * dy; cyy += dy * dy;
    }
    const theta = 0.5 * Math.atan2(2 * cxy, cxx - cyy);
    const nx = -Math.sin(theta), ny = Math.cos(theta);
    const d = nx * mx + ny * my;
    let e2 = 0;
    for (const p of pts) {
        const dist = nx * p[0] + ny * p[1] - d;
        e2 += dist * dist;
    }
    return { nx, ny, d, rms: Math.sqrt(e2 / n) };
}

function intersectLines(a: Pt2, b: Pt2, c: Pt2, d: Pt2): Pt2 | null {
    const dx1 = b[0] - a[0], dy1 = b[1] - a[1];
    const dx2 = d[0] - c[0], dy2 = d[1] - c[1];
    const det = dx1 * dy2 - dy1 * dx2;
    if (Math.abs(det) < 1e-8) return null;
    const t = ((c[0] - a[0]) * dy2 - (c[1] - a[1]) * dx2) / det;
    return [a[0] + t * dx1, a[1] + t * dy1];
}

function fitConvexQuadFromBoundary(borderPts: Pt2[]): { corners: [Pt2, Pt2, Pt2, Pt2]; avgEdge: number } | null {
    if (borderPts.length < 12) return null;
    const hull = convexHull(borderPts);
    if (hull.length < 4) return null;
    const hullArea = polyArea(hull);
    if (hullArea < 16) return null;

    let cx = 0, cy = 0;
    for (const p of hull) { cx += p[0]; cy += p[1]; }
    cx /= hull.length; cy /= hull.length;

    let v0 = hull[0], maxD0 = -1;
    for (const p of hull) {
        const d = Math.hypot(p[0] - cx, p[1] - cy);
        if (d > maxD0) { maxD0 = d; v0 = p; }
    }
    let v2 = v0, maxD2 = -1;
    for (const p of hull) {
        const d = Math.hypot(p[0] - v0[0], p[1] - v0[1]);
        if (d > maxD2) { maxD2 = d; v2 = p; }
    }
    const dx = v2[0] - v0[0], dy = v2[1] - v0[1];
    let v1 = hull[0], maxS = -Infinity, v3 = hull[0], minS = Infinity;
    for (const p of hull) {
        const s = (p[0] - v0[0]) * dy - (p[1] - v0[1]) * dx;
        if (s > maxS) { maxS = s; v1 = p; }
        if (s < minS) { minS = s; v3 = p; }
    }
    const init = [v0, v1, v2, v3].sort((a, b) => Math.atan2(a[1] - cy, a[0] - cx) - Math.atan2(b[1] - cy, b[0] - cx));

    const lines: { nx: number; ny: number; d: number }[] = [];
    for (let k = 0; k < 4; k++) {
        const a = init[k], b = init[(k + 1) % 4];
        const ex = b[0] - a[0], ey = b[1] - a[1];
        const elen = Math.hypot(ex, ey);
        if (elen < 4) return null;
        const ux = ex / elen, uy = ey / elen;
        const nx = -uy, ny = ux;
        const tol = Math.max(2.0, elen * 0.11);
        const sel: Pt2[] = [];
        for (const p of borderPts) {
            const rx = p[0] - a[0], ry = p[1] - a[1];
            const t = (rx * ux + ry * uy) / elen;
            if (t < 0.12 || t > 0.88) continue;
            if (Math.abs(rx * nx + ry * ny) <= tol) sel.push(p);
        }
        const fit = fitPcaLine(sel);
        if (!fit || fit.rms / elen > 0.055) return null;
        lines.push({ nx: fit.nx, ny: fit.ny, d: fit.d });
    }

    const corners: Pt2[] = [];
    for (let k = 0; k < 4; k++) {
        const l1 = lines[(k + 3) % 4], l2 = lines[k];
        const det = l1.nx * l2.ny - l1.ny * l2.nx;
        if (Math.abs(det) < 1e-6) return null;
        corners.push([(l1.d * l2.ny - l2.d * l1.ny) / det, (l1.nx * l2.d - l2.nx * l1.d) / det]);
    }
    const qArea = polyArea(corners);
    if (qArea < 16 || Math.abs(qArea - hullArea) / hullArea > 0.18) return null;

    let sign = 0, edgeSum = 0;
    for (let k = 0; k < 4; k++) {
        const a = corners[k], b = corners[(k + 1) % 4], c = corners[(k + 2) % 4];
        const cr = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
        if (Math.abs(cr) < 1e-4) return null;
        const s = cr > 0 ? 1 : -1;
        if (sign === 0) sign = s;
        else if (s !== sign) return null;
        const el = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (el < 4) return null;
        edgeSum += el;
    }
    return { corners: [corners[0], corners[1], corners[2], corners[3]], avgEdge: edgeSum * 0.25 };
}

function closeBin1(bin: Uint8Array, w: number, h: number): Uint8Array {
    const dil = new Uint8Array(w * h);
    const out = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        let hit = 0;
        for (let dy = -1; dy <= 1 && !hit; dy++) {
            const ny = y + dy; if (ny < 0 || ny >= h) continue;
            for (let dx = -1; dx <= 1; dx++) {
                const nx = x + dx; if (nx >= 0 && nx < w && bin[ny * w + nx]) { hit = 1; break; }
            }
        }
        dil[y * w + x] = hit;
    }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        let all = 1;
        for (let dy = -1; dy <= 1 && all; dy++) {
            const ny = y + dy; if (ny < 0 || ny >= h) { all = 0; break; }
            for (let dx = -1; dx <= 1; dx++) {
                const nx = x + dx; if (nx < 0 || nx >= w || !dil[ny * w + nx]) { all = 0; break; }
            }
        }
        out[y * w + x] = all;
    }
    return out;
}

function detectNestedQrFinders(bin: Uint8Array, w: number, h: number): PerspectiveFinder[] {
    const labels = new Int32Array(w * h).fill(-1);
    const comps: ComponentInfo[] = [];
    const stack: number[] = [];

    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            const start = y * w + x;
            if (labels[start] >= 0) continue;
            const isDark = bin[start] === 1;
            const id = comps.length;
            const parent = y > 0 ? labels[(y - 1) * w + x] : -1;
            let area = 0, sumX = 0, sumY = 0, touchesBorder = false;
            labels[start] = id;
            stack.length = 0; stack.push(start);

            while (stack.length) {
                const idx = stack.pop()!;
                const px = idx % w, py = (idx - px) / w;
                area++; sumX += px + 0.5; sumY += py + 0.5;
                if (px === 0 || py === 0 || px === w - 1 || py === h - 1) touchesBorder = true;

                const tryPush = (nx: number, ny: number): void => {
                    if (nx < 0 || nx >= w || ny < 0 || ny >= h) return;
                    const ni = ny * w + nx;
                    if (labels[ni] >= 0 || (bin[ni] === 1) !== isDark) return;
                    labels[ni] = id;
                    stack.push(ni);
                };
                tryPush(px - 1, py); tryPush(px + 1, py); tryPush(px, py - 1); tryPush(px, py + 1);
                if (isDark) {
                    tryPush(px - 1, py - 1); tryPush(px + 1, py - 1);
                    tryPush(px - 1, py + 1); tryPush(px + 1, py + 1);
                }
            }
            comps.push({ id, isDark, area, sumX, sumY, touchesBorder, parent, childDarkArea: 0, bestCoreId: -1, bestCoreArea: 0 });
        }
    }

    for (const c of comps) {
        if (!c.isDark || c.area < 4 || c.parent < 0) continue;
        const p = comps[c.parent];
        if (!p || p.isDark || p.touchesBorder) continue;
        p.childDarkArea += c.area;
        if (c.area > p.bestCoreArea) { p.bestCoreArea = c.area; p.bestCoreId = c.id; }
    }

    const wantBorderOf = new Map<number, { isHole: boolean; hole: ComponentInfo; core: ComponentInfo; outer: ComponentInfo }>();
    const borderPtsMap = new Map<number, Pt2[]>();

    for (const hole of comps) {
        if (hole.isDark || hole.touchesBorder || hole.bestCoreId < 0 || hole.parent < 0) continue;
        const core = comps[hole.bestCoreId];
        const outer = comps[hole.parent];
        if (!outer || !outer.isDark) continue;

        const holeFilled = hole.area + hole.childDarkArea;
        if (holeFilled < 16) continue;
        const coreRatio = core.area / holeFilled;
        if (coreRatio < 0.16 || coreRatio > 0.58) continue;

        const hcx = hole.sumX / hole.area, hcy = hole.sumY / hole.area;
        const ccx = core.sumX / core.area, ccy = core.sumY / core.area;
        if (Math.hypot(hcx - ccx, hcy - ccy) > 0.28 * Math.sqrt(holeFilled)) continue;

        const outerClean = !outer.touchesBorder && outer.area <= holeFilled * 2.5 && outer.area >= holeFilled * 0.45;
        const targetId = outerClean ? outer.id : hole.id;
        if (wantBorderOf.has(targetId)) continue;
        wantBorderOf.set(targetId, { isHole: !outerClean, hole, core, outer });
        borderPtsMap.set(targetId, []);
    }
    if (!wantBorderOf.size) return [];

    const isTarget = (nid: number, tid: number): boolean => {
        if (nid === tid) return true;
        const info = wantBorderOf.get(tid);
        if (!info) return false;
        if (info.isHole && nid >= 0 && comps[nid].parent === tid) return true;
        if (!info.isHole && nid >= 0 && (nid === info.hole.id || comps[nid].parent === info.hole.id)) return true;
        return false;
    };
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            const id = labels[y * w + x];
            if (!wantBorderOf.has(id)) continue;
            const pts = borderPtsMap.get(id)!;
            if (pts.length > 4000) continue;
            const checkEdge = (nx: number, ny: number, dx: number, dy: number): void => {
                const nid = (nx < 0 || nx >= w || ny < 0 || ny >= h) ? -1 : labels[ny * w + nx];
                if (!isTarget(nid, id)) pts.push([x + 0.5 + dx * 0.5, y + 0.5 + dy * 0.5]);
            };
            checkEdge(x - 1, y, -1, 0); checkEdge(x + 1, y, 1, 0);
            checkEdge(x, y - 1, 0, -1); checkEdge(x, y + 1, 0, 1);
        }
    }

    const out: PerspectiveFinder[] = [];
    for (const [tid, meta] of wantBorderOf.entries()) {
        const quad = fitConvexQuadFromBoundary(borderPtsMap.get(tid)!);
        if (!quad) continue;
        const cx = (quad.corners[0][0] + quad.corners[1][0] + quad.corners[2][0] + quad.corners[3][0]) * 0.25;
        const cy = (quad.corners[0][1] + quad.corners[1][1] + quad.corners[2][1] + quad.corners[3][1]) * 0.25;
        const holeFilled = meta.hole.area + meta.hole.childDarkArea;
        const ratioErr = Math.abs(meta.core.area / holeFilled - 0.36);
        out.push({
            cx, cy, corners: quad.corners,
            equivSize7: meta.isHole ? quad.avgEdge * (7 / 5) : quad.avgEdge,
            isHole: meta.isHole,
            score: (meta.isHole ? 0.85 : 1.0) - ratioErr
        });
    }
    return out.sort((a, b) => b.score - a.score);
}

function orderFinderCorners(f: PerspectiveFinder, ux: number, uy: number, vx: number, vy: number): [Pt2, Pt2, Pt2, Pt2] | null {
    const det = ux * vy - uy * vx;
    if (Math.abs(det) < 1e-6) return null;
    const invDet = 1 / det;
    const out: (Pt2 | null)[] = [null, null, null, null];
    for (const c of f.corners) {
        const dx = c[0] - f.cx, dy = c[1] - f.cy;
        const alpha = (dx * vy - dy * vx) * invDet;
        const beta = (ux * dy - uy * dx) * invDet;
        const idx = beta < 0 ? (alpha < 0 ? 0 : 1) : (alpha > 0 ? 2 : 3);
        if (out[idx] !== null) return null;
        out[idx] = c;
    }
    return out[0] && out[1] && out[2] && out[3] ? [out[0], out[1], out[2], out[3]] : null;
}

function canonicalCornersOfFinder(f: PerspectiveFinder, _N: number): Pt2[] {
    const a = f.isHole ? 1 : 0;
    const b = f.isHole ? 6 : 7;
    return [[a, a], [b, a], [b, b], [a, b]];
}

function buildFinderDestCorners(pos: 'TL' | 'TR' | 'BL', f: PerspectiveFinder, N: number, pad: number, modPx: number): Pt2[] {
    const offC = pos === 'TR' ? N - 7 : 0;
    const offR = pos === 'BL' ? N - 7 : 0;
    return canonicalCornersOfFinder(f, N).map(([cx, cy]) => [pad + (offC + cx) * modPx, pad + (offR + cy) * modPx]);
}

/* -------------------- 主入口：Pass 2 QR 透视拉正 -------------------- */

export function tryRectifyPerspectiveQr(
    rgba: ArrayLike<number>, w: number, h: number, opts?: RectifyQrOptions
): RectifyQrResult | null {
    const outSize = opts?.outSize ?? 512;
    const pad = opts?.pad ?? 24;
    const inner = outSize - pad * 2;
    const thresh = opts?.thresh ?? 0.5;

    const binSources: Uint8Array[] = [];
    if (opts?.adaptiveBin) {
        binSources.push(opts.adaptiveBin);
        binSources.push(closeBin1(opts.adaptiveBin, w, h));
    }
    if (opts?.field) {
        const g = new Uint8Array(w * h);
        for (let i = 0; i < w * h; i++) g[i] = opts.field[i] >= thresh ? 1 : 0;
        binSources.push(g);
    }
    if (!binSources.length) {
        const g = new Uint8Array(w * h);
        for (let i = 0; i < w * h; i++) {
            const p = i * 4, a = (rgba[p + 3] ?? 255) / 255;
            const lum = (0.299 * (rgba[p] || 0) + 0.587 * (rgba[p + 1] || 0) + 0.114 * (rgba[p + 2] || 0)) * a + 255 * (1 - a);
            g[i] = (opts?.invert ? lum > 128 : lum < 128) ? 1 : 0;
        }
        binSources.push(g);
    }

    let finders: PerspectiveFinder[] = [];
    for (const bin of binSources) {
        const cand = detectNestedQrFinders(bin, w, h);
        if (cand.length >= 3) { finders = cand.slice(0, 10); break; }
    }
    if (finders.length < 3) return null;

    let bestTriplet: { TL: PerspectiveFinder; TR: PerspectiveFinder; BL: PerspectiveFinder; score: number } | null = null;
    for (let i = 0; i < finders.length; i++) {
        for (let j = i + 1; j < finders.length; j++) {
            for (let k = j + 1; k < finders.length; k++) {
                const p = [finders[i], finders[j], finders[k]];
                const sizes = p.map(f => f.equivSize7);
                if (Math.max(...sizes) / Math.max(1e-6, Math.min(...sizes)) > 2.4) continue;
                const d01 = Math.hypot(p[0].cx - p[1].cx, p[0].cy - p[1].cy);
                const d12 = Math.hypot(p[1].cx - p[2].cx, p[1].cy - p[2].cy);
                const d02 = Math.hypot(p[0].cx - p[2].cx, p[0].cy - p[2].cy);
                const top = [
                    { c: 0, a: 1, b: 2, da: d01, db: d02, dh: d12 },
                    { c: 1, a: 0, b: 2, da: d01, db: d12, dh: d02 },
                    { c: 2, a: 0, b: 1, da: d02, db: d12, dh: d01 }
                ].sort((x, y) => y.dh - x.dh)[0];
                const fAvg = (sizes[0] + sizes[1] + sizes[2]) / 3;
                if (top.da < fAvg * 1.4 || top.db < fAvg * 1.4) continue;
                if (Math.max(top.da, top.db) / Math.max(1e-6, Math.min(top.da, top.db)) > 1.9) continue;
                const C = p[top.c], A = p[top.a], B = p[top.b];
                const v1x = A.cx - C.cx, v1y = A.cy - C.cy, v2x = B.cx - C.cx, v2y = B.cy - C.cy;
                const cosAng = Math.abs((v1x * v2x + v1y * v2y) / Math.max(1e-6, top.da * top.db));
                if (cosAng > 0.68) continue;
                const cross = v1x * v2y - v1y * v2x;
                const TR = cross > 0 ? A : B;
                const BL = cross > 0 ? B : A;
                const sc = (p[0].score + p[1].score + p[2].score) * 2 - cosAng;
                if (!bestTriplet || sc > bestTriplet.score) bestTriplet = { TL: C, TR, BL, score: sc };
            }
        }
    }
    if (!bestTriplet) return null;

    const { TL, TR, BL } = bestTriplet;
    const ux = TR.cx - TL.cx, uy = TR.cy - TL.cy;
    const vx = BL.cx - TL.cx, vy = BL.cy - TL.cy;
    const cTL = orderFinderCorners(TL, ux, uy, vx, vy);
    const cTR = orderFinderCorners(TR, ux, uy, vx, vy);
    const cBL = orderFinderCorners(BL, ux, uy, vx, vy);
    if (!cTL || !cTR || !cBL) return null;

    const pBR = intersectLines(cTR[1], cTR[2], cBL[3], cBL[2]);
    if (!pBR) return null;
    const src4: Pt2[] = [cTL[0], cTR[1], pBR, cBL[3]];
    const dst4: Pt2[] = [[pad, pad], [pad + inner, pad], [pad + inner, pad + inner], [pad, pad + inner]];
    const H4 = solveHomographyDLT(src4, dst4);
    if (!H4) return null;

    const wTL = cTL.map(p => applyMat3(H4, p[0], p[1]));
    const wTR = cTR.map(p => applyMat3(H4, p[0], p[1]));
    const wBL = cBL.map(p => applyMat3(H4, p[0], p[1]));
    const spanMod = (f: PerspectiveFinder): number => f.isHole ? 5 : 7;
    const wPerMod = (
        Math.hypot(wTL[1][0] - wTL[0][0], wTL[1][1] - wTL[0][1]) / spanMod(TL) +
        Math.hypot(wTL[3][0] - wTL[0][0], wTL[3][1] - wTL[0][1]) / spanMod(TL) +
        Math.hypot(wTR[1][0] - wTR[0][0], wTR[1][1] - wTR[0][1]) / spanMod(TR) +
        Math.hypot(wBL[3][0] - wBL[0][0], wBL[3][1] - wBL[0][1]) / spanMod(BL)
    ) * 0.25;
    if (!Number.isFinite(wPerMod) || wPerMod < 0.5) return null;

    const rawN = inner / wPerMod;
    const snappedN = Math.max(21, Math.min(177, Math.round((rawN - 17) / 4) * 4 + 17));
    const candOrders = Array.from(new Set([snappedN, snappedN - 4, snappedN + 4])).filter(n => n >= 21 && n <= 177);
    const src12: Pt2[] = [...cTL, ...cTR, ...cBL];
    const bgRgba = estimateCornerBgRgba(rgba, w, h);

    let best: RectifyQrResult | null = null;
    for (const N of candOrders) {
        const modPx = inner / N;
        const dst12: Pt2[] = [
            ...buildFinderDestCorners('TL', TL, N, pad, modPx),
            ...buildFinderDestCorners('TR', TR, N, pad, modPx),
            ...buildFinderDestCorners('BL', BL, N, pad, modPx)
        ];
        const workToRect = solveHomographyDLT(src12, dst12);
        if (!workToRect) continue;
        const rectToWork = invertMat3(workToRect);
        if (!rectToWork) continue;

        const warped = warpRgbaHomography(rgba, w, h, rectToWork, outSize, outSize, bgRgba);
        const sc = opts?.scoreWarped ? opts.scoreWarped(warped, outSize) : { hasAnchor: true, timingScore: N === snappedN ? 0.8 : 0.5 };
        if (!sc.hasAnchor && best) continue;
        if (!best || sc.timingScore > best.timingScore) {
            best = {
                rectifiedRgba: warped, width: outSize, height: outSize,
                workToRect, rectToWork, order: N, timingScore: sc.timingScore, finderCount: finders.length
            };
        }
        if (sc.hasAnchor && sc.timingScore >= 0.90) break;
    }
    return best;
}
