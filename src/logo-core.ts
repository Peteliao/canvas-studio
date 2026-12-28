/* 中心标徽矢量化的纯函数内核：双边保边滤波 / sRGB↔CIELAB / 任意方向线性与径向渐变最小二乘回归 / 多色量化
 * 严格无 DOM / Canvas 依赖，输入输出均为纯数据。 */
import type { QrFill, QrLinearGradient, QrRadialGradient } from './qr-core';

export interface Rgb { r: number; g: number; b: number; }
export interface Lab { L: number; a: number; b: number; }

const clamp255 = (v: number): number => Math.max(0, Math.min(255, v));

/** 双边滤波：空间高斯 × 色值高斯，抹平 JPEG 噪点但锁死锐利边缘与细笔画缝隙 */
export function bilateralFilterRgb(
    rgba: ArrayLike<number>, w: number, h: number,
    radius = 2, sigmaS = 1.6, sigmaR = 28
): Float32Array {
    const out = new Float32Array(w * h * 3);
    const offsets: { dx: number; dy: number; ws: number }[] = [];
    const s2 = 2 * sigmaS * sigmaS, r2 = 2 * sigmaR * sigmaR;
    for (let dy = -radius; dy <= radius; dy++) {
        for (let dx = -radius; dx <= radius; dx++) {
            const d2 = dx * dx + dy * dy;
            if (d2 > radius * radius) continue;
            offsets.push({ dx, dy, ws: Math.exp(-d2 / s2) });
        }
    }
    const rgbAt = (x: number, y: number): Rgb => {
        const p = (y * w + x) * 4, a = (rgba[p + 3] ?? 255) / 255;
        return {
            r: (rgba[p] || 0) * a + 255 * (1 - a),
            g: (rgba[p + 1] || 0) * a + 255 * (1 - a),
            b: (rgba[p + 2] || 0) * a + 255 * (1 - a)
        };
    };
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            const c = rgbAt(x, y);
            let sr = 0, sg = 0, sb = 0, sw = 0;
            for (const o of offsets) {
                const nx = x + o.dx, ny = y + o.dy;
                if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
                const q = rgbAt(nx, ny);
                const dc2 = (q.r - c.r) ** 2 + (q.g - c.g) ** 2 + (q.b - c.b) ** 2;
                const wgt = o.ws * Math.exp(-dc2 / r2);
                sr += q.r * wgt; sg += q.g * wgt; sb += q.b * wgt; sw += wgt;
            }
            const o = (y * w + x) * 3;
            out[o] = sr / sw; out[o + 1] = sg / sw; out[o + 2] = sb / sw;
        }
    }
    return out;
}

/** sRGB (0–255) → CIELAB D65 */
export function srgbToLab(r: number, g: number, b: number): Lab {
    const lin = (v: number): number => {
        const c = clamp255(v) / 255;
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    };
    const R = lin(r), G = lin(g), B = lin(b);
    let X = (R * 0.4124564 + G * 0.3575761 + B * 0.1804375) / 0.95047;
    let Y = (R * 0.2126729 + G * 0.7151522 + B * 0.0721750);
    let Z = (R * 0.0193339 + G * 0.1191920 + B * 0.9503041) / 1.08883;
    const f = (t: number): number => t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116;
    X = f(X); Y = f(Y); Z = f(Z);
    return { L: 116 * Y - 16, a: 500 * (X - Y), b: 200 * (Y - Z) };
}

/** CIELAB D65 → sRGB (0–255) */
export function labToSrgb(lab: Lab): Rgb {
    const fy = (lab.L + 16) / 116, fx = lab.a / 500 + fy, fz = fy - lab.b / 200;
    const inv = (t: number): number => t ** 3 > 0.008856 ? t ** 3 : (t - 16 / 116) / 7.787;
    const X = inv(fx) * 0.95047, Y = inv(fy), Z = inv(fz) * 1.08883;
    const R = X * 3.2404542 + Y * -1.5371385 + Z * -0.4985314;
    const G = X * -0.9692660 + Y * 1.8760108 + Z * 0.0415560;
    const B = X * 0.0556434 + Y * -0.2040259 + Z * 1.0572252;
    const gam = (v: number): number => {
        const c = Math.max(0, Math.min(1, v));
        return clamp255(c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
    };
    return { r: gam(R), g: gam(G), b: gam(B) };
}

export const deltaE = (a: Lab, b: Lab): number => Math.hypot(a.L - b.L, a.a - b.a, a.b - b.b);

/** 最小二乘解 3×3 正规方程 */
function solve3(A: number[][], y: number[]): number[] | null {
    const M = A.map((row, i) => [...row, y[i]]);
    for (let col = 0; col < 3; col++) {
        let piv = col;
        for (let r = col + 1; r < 3; r++) if (Math.abs(M[r][col]) > Math.abs(M[piv][col])) piv = r;
        if (Math.abs(M[piv][col]) < 1e-9) return null;
        if (piv !== col) { const t = M[col]; M[col] = M[piv]; M[piv] = t; }
        const d = M[col][col];
        for (let j = col; j <= 3; j++) M[col][j] /= d;
        for (let r = 0; r < 3; r++) {
            if (r === col) continue;
            const f = M[r][col];
            for (let j = col; j <= 3; j++) M[r][j] -= f * M[col][j];
        }
    }
    return [M[0][3], M[1][3], M[2][3]];
}

export interface BgSample { x: number; y: number; r: number; g: number; b: number; }

export interface BgFitResult {
    fill: QrFill;
    at: (x: number, y: number) => Rgb;
    angleDeg: number;
    linearRmse: number;
    radialRmse: number;
    isRadial: boolean;
    baseColor: string;
}

const hex = (r: number, g: number, b: number): string =>
    '#' + [r, g, b].map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');

/**
 * 底板可见纯色区域的数学回归：任意方向线性 RGB≈a+b·x+c·y 与径向 RGB≈a+b·r+c·r²。
 * 迭代剔除外 foreground 离群点；bgAt 直接复用同一拟合函数，消除对角渐变残差。
 */
export function fitBackgroundGradient(
    samples: readonly BgSample[], box: { x0: number; y0: number; x1: number; y1: number }
): BgFitResult {
    const cx = (box.x0 + box.x1) * 0.5, cy = (box.y0 + box.y1) * 0.5;
    const hx = Math.max(1, (box.x1 - box.x0) * 0.5), hy = Math.max(1, (box.y1 - box.y0) * 0.5);
    const norm = (s: BgSample): { x: number; y: number; r: number } => {
        const x = (s.x - cx) / hx, y = (s.y - cy) / hy;
        return { x, y, r: Math.hypot(x, y) };
    };
    const fitModel = (data: readonly BgSample[], useR: boolean): { coef: number[][]; rmse: number } | null => {
        const pts = data.map(norm);
        const coef: number[][] = [];
        let sse = 0;
        for (let ch = 0; ch < 3; ch++) {
            const values = ch === 0 ? data.map(d => d.r) : ch === 1 ? data.map(d => d.g) : data.map(d => d.b);
            const A = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], y = [0, 0, 0];
            for (let i = 0; i < pts.length; i++) {
                const p = pts[i], f = useR ? [1, p.r, p.r * p.r] : [1, p.x, p.y];
                for (let a = 0; a < 3; a++) {
                    y[a] += f[a] * values[i];
                    for (let b = 0; b < 3; b++) A[a][b] += f[a] * f[b];
                }
            }
            const c = solve3(A, y);
            if (!c) return null;
            coef.push(c);
            for (let i = 0; i < pts.length; i++) {
                const p = pts[i], f = useR ? [1, p.r, p.r * p.r] : [1, p.x, p.y];
                const pred = c[0] + c[1] * f[1] + c[2] * f[2];
                sse += (pred - values[i]) ** 2;
            }
        }
        return { coef, rmse: Math.sqrt(sse / Math.max(1, data.length * 3)) };
    };

    let active = samples.slice();
    let lin = fitModel(active, false), radFit = fitModel(active, true);
    // 迭代剔除外前景离群像素，使拟合只依赖底板可见纯色区域（绝对残差上限避免大图标污染模型）
    for (let pass = 0; pass < 5; pass++) {
        const model = lin && radFit && (radFit.rmse < lin.rmse * 0.82 && lin.rmse - radFit.rmse > 3) ? radFit : lin;
        if (!model) break;
        const useR = model === radFit;
        const tmp: BgSample[] = [];
        for (const s of active) {
            const p = norm(s), f = useR ? [1, p.r, p.r * p.r] : [1, p.x, p.y];
            const pr = model.coef[0][0] + model.coef[0][1] * f[1] + model.coef[0][2] * f[2];
            const pg = model.coef[1][0] + model.coef[1][1] * f[1] + model.coef[1][2] * f[2];
            const pb = model.coef[2][0] + model.coef[2][1] * f[1] + model.coef[2][2] * f[2];
            const e = Math.hypot(pr - s.r, pg - s.g, pb - s.b);
            if (e < Math.max(10, Math.min(26, model.rmse * 1.4))) tmp.push(s);
        }
        if (tmp.length < Math.max(20, active.length * 0.35)) break;
        active = tmp;
        lin = fitModel(active, false); radFit = fitModel(active, true);
    }
    if (!lin || !radFit) {
        const mean = (k: 'r' | 'g' | 'b'): number => samples.reduce((s, p) => s + p[k], 0) / Math.max(1, samples.length);
        const color = hex(mean('r'), mean('g'), mean('b'));
        return { fill: color, at: () => ({ r: mean('r'), g: mean('g'), b: mean('b') }), angleDeg: 90, linearRmse: 0, radialRmse: 0, isRadial: false, baseColor: color };
    }
    const chooseRadial = radFit.rmse < lin.rmse * 0.82 && lin.rmse - radFit.rmse > 3;
    const useR = chooseRadial;
    const coef = (useR ? radFit : lin).coef;
    const evalAt = (x: number, y: number): Rgb => {
        const nx = (x - cx) / hx, ny = (y - cy) / hy;
        const f = useR ? [1, Math.hypot(nx, ny), nx * nx + ny * ny] : [1, nx, ny];
        return {
            r: coef[0][0] + coef[0][1] * f[1] + coef[0][2] * f[2],
            g: coef[1][0] + coef[1][1] * f[1] + coef[1][2] * f[2],
            b: coef[2][0] + coef[2][1] * f[1] + coef[2][2] * f[2]
        };
    };
    const col = (c: Rgb): string => hex(c.r, c.g, c.b);
    const baseColor = col(evalAt(cx, cy));
    const c0 = evalAt(box.x0, box.y0), c1 = evalAt(box.x1, box.y1);
    // 两条对角线都要量色差，只量主对角线会把反对角渐变判成纯色
    const c2 = evalAt(box.x1, box.y0), c3 = evalAt(box.x0, box.y1);
    const span = Math.max(Math.abs(c0.r - c1.r), Math.abs(c0.g - c1.g), Math.abs(c0.b - c1.b),
        Math.abs(c2.r - c3.r), Math.abs(c2.g - c3.g), Math.abs(c2.b - c3.b));
    if (useR) {
        const rr = Math.sqrt(Math.max(0.01, coef[0][1] ** 2 + coef[1][1] ** 2 + coef[2][1] ** 2));
        const radial: QrRadialGradient = {
            cx: 0.5, cy: 0.5, r: 0.5,
            stops: [
                { color: col(evalAt(cx, cy)), pos: 0 },
                { color: col(evalAt(cx + hx, cy)), pos: Math.max(0.4, Math.min(1, rr)) }
            ]
        };
        return { fill: radial, at: evalAt, angleDeg: 0, linearRmse: lin.rmse, radialRmse: radFit.rmse, isRadial: true, baseColor };
    }
    const bx = coef[0][1], by = coef[0][2], gx = coef[1][1], gy = coef[1][2], rrx = coef[2][1], rry = coef[2][2];
    // 主色差方向（RGB 三通道梯度范数加权）
    // 结构张量取主方向，保留斜率正负号（否则反对角渐变会丢失）
    const jxx = bx * bx + gx * gx + rrx * rrx, jyy = by * by + gy * gy + rry * rry;
    const jxy = bx * by + gx * gy + rrx * rry;
    const zero = jxx + jyy < 1e-6;
    const th = 0.5 * Math.atan2(2 * jxy, jxx - jyy);
    const dx = zero ? 0 : Math.cos(th), dy = zero ? 1 : Math.sin(th);
    const angleDeg = ((Math.atan2(dy, dx) * 180 / Math.PI) % 360 + 360) % 360;
    // 视觉上无渐变（色差 < 8）直接输出纯色，避免噪点导致伪渐变
    if (span < 8) {
        const mid = hex((c0.r + c1.r) * 0.5, (c0.g + c1.g) * 0.5, (c0.b + c1.b) * 0.5);
        return { fill: mid, at: evalAt, angleDeg, linearRmse: lin.rmse, radialRmse: radFit.rmse, isRadial: false, baseColor: mid };
    }
    const angleRad = angleDeg * Math.PI / 180;
    const vx = Math.cos(angleRad), vy = Math.sin(angleRad);
    // 渐变轴与单位正方形 [0,1]² 的交点（x,y 为相对底板 bbox 的 0–1 坐标）
    const tx = Math.abs(vx) > 1e-6 ? 0.5 / Math.abs(vx) : Infinity;
    const ty = Math.abs(vy) > 1e-6 ? 0.5 / Math.abs(vy) : Infinity;
    const t = Math.min(tx, ty);
    const p0 = { x: 0.5 - vx * t, y: 0.5 - vy * t };
    const p1 = { x: 0.5 + vx * t, y: 0.5 + vy * t };
    const grad: QrLinearGradient = {
        x1: p0.x, y1: p0.y, x2: p1.x, y2: p1.y,
        stops: [
            { color: col(evalAt(box.x0 + p0.x * (box.x1 - box.x0), box.y0 + p0.y * (box.y1 - box.y0))), pos: 0 },
            { color: col(evalAt(box.x0 + p1.x * (box.x1 - box.x0), box.y0 + p1.y * (box.y1 - box.y0))), pos: 1 }
        ]
    };
    return { fill: grad, at: evalAt, angleDeg, linearRmse: lin.rmse, radialRmse: radFit.rmse, isRadial: false, baseColor };
}

export interface LabCluster extends Lab { count: number; rgb: Rgb; }

/** 平坦内部像素上的 CIELAB K-Means++ 聚类 + ΔE 合并（1–8 种主色） */
export function quantizeLabColors(
    samples: readonly BgSample[], maxColors = 8, mergeDE = 12
): { centers: LabCluster[]; assign: (r: number, g: number, b: number) => number } {
    if (!samples.length) {
        return { centers: [], assign: () => 0 };
    }
    const labs = samples.map(s => srgbToLab(s.r, s.g, s.b));
    const K = Math.min(maxColors, Math.max(1, Math.floor(samples.length / 12)));
    const centers: LabCluster[] = [];
    // 确定性 K-Means++ 初始化（最远点采样）
    let idx = 0;
    let bestL = Infinity;
    for (let i = 0; i < labs.length; i++) if (labs[i].L < bestL) { bestL = labs[i].L; idx = i; }
    const pushCenter = (i: number): void => {
        const l = labs[i], s = samples[i];
        centers.push({ L: l.L, a: l.a, b: l.b, count: 1, rgb: { r: s.r, g: s.g, b: s.b } });
    };
    pushCenter(idx);
    while (centers.length < K) {
        let far = -1, farD = -1;
        for (let i = 0; i < labs.length; i++) {
            let d = Infinity;
            for (const c of centers) d = Math.min(d, deltaE(labs[i], c));
            if (d > farD) { farD = d; far = i; }
        }
        if (far < 0 || farD < mergeDE * 0.4) break;
        pushCenter(far);
    }
    const assignIdx: number[] = new Array(labs.length).fill(0);
    for (let iter = 0; iter < 8; iter++) {
        const sum = centers.map(() => ({ L: 0, a: 0, b: 0, r: 0, g: 0, b0: 0, n: 0 }));
        for (let i = 0; i < labs.length; i++) {
            let best = 0, bd = Infinity;
            for (let k = 0; k < centers.length; k++) {
                const d = deltaE(labs[i], centers[k]);
                if (d < bd) { bd = d; best = k; }
            }
            assignIdx[i] = best;
            const acc = sum[best];
            acc.L += labs[i].L; acc.a += labs[i].a; acc.b += labs[i].b;
            acc.r += samples[i].r; acc.g += samples[i].g; acc.b0 += samples[i].b; acc.n++;
        }
        for (let k = 0; k < centers.length; k++) {
            const s = sum[k];
            if (!s.n) continue;
            centers[k] = {
                L: s.L / s.n, a: s.a / s.n, b: s.b / s.n, count: s.n,
                rgb: { r: s.r / s.n, g: s.g / s.n, b: s.b0 / s.n }
            };
        }
    }
    // 合并 ΔE 过近的伪层（边缘抗锯齿混合色）
    let merged = true;
    while (merged && centers.length > 1) {
        merged = false;
        for (let i = 0; i < centers.length && !merged; i++) {
            for (let j = i + 1; j < centers.length; j++) {
                if (deltaE(centers[i], centers[j]) < mergeDE) {
                    const a = centers[i], b = centers[j], n = a.count + b.count;
                    centers[i] = {
                        L: (a.L * a.count + b.L * b.count) / n,
                        a: (a.a * a.count + b.a * b.count) / n,
                        b: (a.b * a.count + b.b * b.count) / n,
                        count: n,
                        rgb: { r: (a.rgb.r * a.count + b.rgb.r * b.count) / n, g: (a.rgb.g * a.count + b.rgb.g * b.count) / n, b: (a.rgb.b * a.count + b.rgb.b * b.count) / n }
                    };
                    centers.splice(j, 1);
                    merged = true;
                    break;
                }
            }
        }
    }
    centers.sort((a, b) => b.count - a.count);
    return {
        centers,
        assign: (r, g, b) => {
            const l = srgbToLab(r, g, b);
            let best = 0, bd = Infinity;
            for (let k = 0; k < centers.length; k++) {
                const d = deltaE(l, centers[k]);
                if (d < bd) { bd = d; best = k; }
            }
            return best;
        }
    };
}
