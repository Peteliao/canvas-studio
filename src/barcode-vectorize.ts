/* 一维条形码图片转矢量：5 阶段纯函数流水线（Sobel 结构张量检测 → 倾角精修与文字行剥离 → 多扫描线亚像素波形 → 精确解码 / (X,δ) 量化双引擎重建）
 * 严格无 DOM / Canvas 依赖，输入输出均为纯数据。 */
import {
    CODE128_PATTERNS, EAN_G, EAN_L, EAN_PARITY, EAN_R,
    buildBarcodeScene, type BarcodeFormat
} from './barcode-core';
import type { QrPrimitive, QrVectorScene } from './qr-core';

export interface BarcodeRegion {
    type: 'barcode';
    score: number;
    x: number; y: number; w: number; h: number;
    angle?: number;
}

export interface BarcodeVectorizeOptions {
    threshold?: number;
    invert?: boolean;
    angle?: number;
    barHeight?: number;
    color?: string;
    bgColor?: string;
    transparent?: boolean;
    showText?: boolean;
}

export interface BarcodeVectorizeResult {
    scene: QrVectorScene;
    format: BarcodeFormat | null;
    value: string;
    checkDigit?: string;
    angle: number;
    runs: number[];
    engine: 'decode' | 'quantize';
    X: number;
    delta: number;
    detail: string;
}

interface Box { x: number; y: number; w: number; h: number; }

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const median = (arr: number[], fb: number): number => {
    if (!arr.length) return fb;
    const s = arr.slice().sort((a, b) => a - b);
    return s[Math.floor(s.length / 2)];
};

export function grayFromRgba(data: ArrayLike<number>, w: number, h: number, invert = false): Float32Array {
    const g = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) {
        const p = i * 4, a = (data[p + 3] ?? 255) / 255;
        const lum = (0.299 * (data[p] || 0) + 0.587 * (data[p + 1] || 0) + 0.114 * (data[p + 2] || 0)) * a + 255 * (1 - a);
        g[i] = invert ? 255 - lum : lum;
    }
    return g;
}

export function sampleGray(gray: Float32Array, w: number, h: number, x: number, y: number): number {
    if (x < 0 || x > w - 1 || y < 0 || y > h - 1) return 255;
    const x0 = Math.floor(x), y0 = Math.floor(y), x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1);
    const fx = x - x0, fy = y - y0, i00 = y0 * w + x0;
    return (gray[i00] * (1 - fx) + gray[i00 + (x1 - x0)] * fx) * (1 - fy) +
        (gray[i00 + (y1 - y0) * w] * (1 - fx) + gray[i00 + (y1 - y0) * w + (x1 - x0)] * fx) * fy;
}

/** 一维条纹波形统计：跳变数、逐行一致性、相邻行归一化互相关与估算模块跨度 */
export interface StripeWaveformStats {
    transitions: number;
    stability: number;
    cv: number;
    ncc: number;
    spanOverX: number;
    ok: boolean;
    strict: boolean;
}

/** 在旋平（或按结构张量倾角校正）的候选条纹带内沿条纹方向均匀采样 9 条扫描线做硬性一维波形校验 */
export function analyzeStripeWaveform(
    gray: Float32Array, w: number, h: number, box: Box, angleRad = 0
): StripeWaveformStats {
    const cx = box.x + box.w * 0.5, cy = box.y + box.h * 0.5;
    const ca = Math.cos(angleRad), sa = Math.sin(angleRad);
    // 法向（条纹变化方向）与切向（条纹延伸方向）
    const span = Math.abs(ca) * box.w + Math.abs(sa) * box.h;
    const height = Math.abs(sa) * box.w + Math.abs(ca) * box.h;
    const n = Math.max(8, Math.min(2048, Math.round(span)));
    const lines: number[][] = [];
    const counts: number[] = [];
    let bestLine: number[] = [];
    for (let k = 0; k < 9; k++) {
        const t = (0.2 + 0.6 * k / 8 - 0.5) * height;
        const line = new Array<number>(n);
        for (let i = 0; i < n; i++) {
            const u = (i / (n - 1) - 0.5) * span;
            line[i] = sampleGray(gray, w, h, cx - sa * t + ca * u, cy + ca * t + sa * u);
        }
        lines.push(line);
        const mean = line.reduce((a, c) => a + c, 0) / n;
        let tr = 0;
        for (let i = 1; i < n; i++) if ((line[i - 1] < mean) !== (line[i] < mean)) tr++;
        counts.push(tr);
        if (!bestLine.length || Math.abs(tr - median(counts, tr)) <= 1) bestLine = line;
    }
    const medT = median(counts, 0);
    const avgT = counts.reduce((a, c) => a + c, 0) / counts.length;
    const cv = avgT > 0 ? Math.sqrt(counts.reduce((s, c) => s + (c - avgT) ** 2, 0) / counts.length) / avgT : 1;
    const stability = counts.filter(c => Math.abs(c - medT) <= 0.25 * medT).length / counts.length;

    const centered = lines.map(line => {
        const m = line.reduce((a, c) => a + c, 0) / n;
        return line.map(v => v - m);
    });
    const nccs: number[] = [];
    for (let k = 1; k < centered.length; k++) {
        const a = centered[k - 1], b = centered[k];
        let dot = 0, ea = 0, eb = 0;
        for (let i = 0; i < n; i++) { dot += a[i] * b[i]; ea += a[i] * a[i]; eb += b[i] * b[i]; }
        nccs.push(ea > 1e-6 && eb > 1e-6 ? dot / Math.sqrt(ea * eb) : 0);
    }
    const ncc = median(nccs, 0);
    const runs: number[] = [];
    const bm = bestLine.reduce((a, c) => a + c, 0) / n;
    let cur = bestLine[0] < bm, len = 0;
    for (let i = 0; i < n; i++) {
        const dark = bestLine[i] < bm;
        if (dark === cur) len++;
        else { runs.push(len); cur = dark; len = 1; }
    }
    if (len) runs.push(len);
    const X = runs.length ? Math.max(0.4, fitModuleWidthAndInkSpread(runs).X) : 1;
    const spanOverX = span / X;
    const base = medT >= 18 && stability >= 0.70 && cv <= 0.25 && spanOverX >= 22;
    return {
        transitions: medT, stability, cv, ncc, spanOverX,
        ok: base && ncc >= 0.72,
        strict: base && ncc >= 0.80
    };
}

/** 局部旋平 + 条纹带剥离 + 多扫描线一致性校验，避免倾斜/文字行污染波形统计 */
export function rectifyStripeWaveform(
    gray: Float32Array, w: number, h: number,
    x0: number, y0: number, x1: number, y1: number,
    vertical: boolean, thetaRad: number
): { band: StripeBand; stats: StripeWaveformStats } {
    const m = 4;
    const lx0 = Math.max(0, x0 - m), ly0 = Math.max(0, y0 - m);
    const lx1 = Math.min(w - 1, x1 + m), ly1 = Math.min(h - 1, y1 + m);
    const lw = lx1 - lx0 + 1, lh = ly1 - ly0 + 1;
    const local = new Float32Array(lw * lh);
    for (let y = 0; y < lh; y++) local.set(gray.subarray((ly0 + y) * w + lx0, (ly0 + y) * w + lx1 + 1), y * lw);
    let src: { data: Float32Array; w: number; h: number } = { data: local, w: lw, h: lh };
    let box = { x: x0 - lx0, y: y0 - ly0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
    let theta = thetaRad % Math.PI;
    if (theta > Math.PI / 2) theta -= Math.PI;
    if (theta < -Math.PI / 2) theta += Math.PI;
    if (vertical) {
        const cw = theta < 0;
        src = rotateGray90(src.data, src.w, src.h, cw);
        box = transformBox90(box, lw, lh, cw);
        theta = cw ? theta + Math.PI / 2 : theta - Math.PI / 2;
    }
    // 结构张量角有 π 歧义且区域平均可能被边缘污染，旋平角限制在 ±24° 内避免 tan 爆炸
    theta = clamp(theta, -0.42, 0.42);
    let rot = rotateCrop(src.data, src.w, src.h, box, -theta * 180 / Math.PI);
    let band = findStripeBand(rot);
    let stats = analyzeStripeWaveform(rot.data, rot.w, rot.h,
        { x: 0, y: band.y0, w: rot.w, h: Math.max(1, band.y1 - band.y0 + 1) }, 0);
    // 结构张量区域平均倾角可能偏离真实条纹角（竖放/边缘文字污染）→ 仅在疑似真条码时精修倾角
    if (!stats.ok && band.transitions >= 18 && stats.ncc >= 0.45) {
        const fine = refineAngle(src.data, src.w, src.h, box, -theta * 180 / Math.PI, 22);
        const rot2 = rotateCrop(src.data, src.w, src.h, box, fine);
        const band2 = findStripeBand(rot2);
        const stats2 = analyzeStripeWaveform(rot2.data, rot2.w, rot2.h,
            { x: 0, y: band2.y0, w: rot2.w, h: Math.max(1, band2.y1 - band2.y0 + 1) }, 0);
        if (stats2.ncc > stats.ncc || stats2.ok) { rot = rot2; band = band2; stats = stats2; }
    }
    return { band, stats };
}

/* -------------------- 阶段 1：Sobel 结构张量多码检测 -------------------- */

/** 局部方向相干度 C = √((Gxx-Gyy)² + 4Gxy²) / (Gxx+Gyy) 与条纹法向角 θ = 0.5·atan2(2Gxy, Gxx-Gyy) */
export function stripeStructureTensor(gray: Float32Array, w: number, h: number, winR = 5): { coherence: Float32Array; angle: Float32Array; Gxx: Float32Array; Gyy: Float32Array; Gxy: Float32Array } {
    const gx = new Float32Array(w * h), gy = new Float32Array(w * h);
    for (let y = 1; y < h - 1; y++) {
        for (let x = 1; x < w - 1; x++) {
            const i = y * w + x;
            const tl = gray[i - w - 1], tc = gray[i - w], tr = gray[i - w + 1];
            const ml = gray[i - 1], mr = gray[i + 1];
            const bl = gray[i + w - 1], bc = gray[i + w], br = gray[i + w + 1];
            gx[i] = (tr + 2 * mr + br) - (tl + 2 * ml + bl);
            gy[i] = (bl + 2 * bc + br) - (tl + 2 * tc + tr);
        }
    }
    const rawXX = new Float32Array(w * h), rawYY = new Float32Array(w * h), rawXY = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) { rawXX[i] = gx[i] * gx[i]; rawYY[i] = gy[i] * gy[i]; rawXY[i] = gx[i] * gy[i]; }
    const Gxx = new Float32Array(w * h), Gyy = new Float32Array(w * h), Gxy = new Float32Array(w * h);
    const coherence = new Float32Array(w * h), angle = new Float32Array(w * h);
    // 可分离盒式平滑
    const tmpX = new Float32Array(w * h), tmpY = new Float32Array(w * h), tmpXY = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            let sx = 0, sy = 0, sxy = 0, n = 0;
            for (let dx = -winR; dx <= winR; dx++) {
                const nx = x + dx;
                if (nx < 0 || nx >= w) continue;
                const j = y * w + nx; sx += rawXX[j]; sy += rawYY[j]; sxy += rawXY[j]; n++;
            }
            tmpX[y * w + x] = sx / n; tmpY[y * w + x] = sy / n; tmpXY[y * w + x] = sxy / n;
        }
    }
    for (let y = 0; y < h; y++) {
        const y0 = Math.max(0, y - winR), y1 = Math.min(h - 1, y + winR);
        for (let x = 0; x < w; x++) {
            let sx = 0, sy = 0, sxy = 0, n = 0;
            for (let ny = y0; ny <= y1; ny++) {
                const j = ny * w + x; sx += tmpX[j]; sy += tmpY[j]; sxy += tmpXY[j]; n++;
            }
            const i = y * w + x;
            Gxx[i] = sx / n; Gyy[i] = sy / n; Gxy[i] = sxy / n;
            const tr = Gxx[i] + Gyy[i];
            coherence[i] = tr < 1e-3 ? 0 : Math.hypot(Gxx[i] - Gyy[i], 2 * Gxy[i]) / tr;
            angle[i] = 0.5 * Math.atan2(2 * Gxy[i], Gxx[i] - Gyy[i]);
        }
    }
    return { coherence, angle, Gxx, Gyy, Gxy };
}

/** 沿条纹法向盒式闭运算把相邻竖条连成矩形块，再按宽高比 / 跳变次数 / 与 2D 码框重叠过滤 */
export function detectBarcodeRegions(
    data: ArrayLike<number>, w: number, h: number,
    opts?: { invert?: boolean; exclude?: readonly Box[]; excludeCircles?: readonly { cx: number; cy: number; r: number }[]; maxDim?: number }
): BarcodeRegion[] {
    const maxDim = Math.max(256, opts?.maxDim ?? 1024);
    const s = Math.min(1, maxDim / Math.max(w, h));
    const dw = Math.max(1, Math.round(w * s)), dh = Math.max(1, Math.round(h * s));
    let gray = grayFromRgba(data, w, h, !!opts?.invert);
    if (s < 1) {
        const small = new Float32Array(dw * dh);
        for (let y = 0; y < dh; y++) for (let x = 0; x < dw; x++) small[y * dw + x] = sampleGray(gray, w, h, (x + 0.5) / s - 0.5, (y + 0.5) / s - 0.5);
        gray = small;
    }
    const st = stripeStructureTensor(gray, dw, dh, Math.max(3, Math.round(Math.min(dw, dh) / 90)));
    const regions: BarcodeRegion[] = [];
    for (const vertical of [false, true]) {
        const bin = new Uint8Array(dw * dh);
        for (let i = 0; i < dw * dh; i++) {
            const horiz = st.coherence[i] > 0.52 && st.Gxx[i] > st.Gyy[i] * 1.35 && Math.abs(st.angle[i]) < 0.42;
            const vert = st.coherence[i] > 0.52 && st.Gyy[i] > st.Gxx[i] * 1.35 && Math.abs(Math.abs(st.angle[i]) - Math.PI / 2) < 0.42;
            if (vertical ? vert : horiz) bin[i] = 1;
        }
        // 沿条纹方向盒式闭运算（半径 3）连接相邻条
        const closed = new Uint8Array(dw * dh);
        for (let y = 0; y < dh; y++) {
            for (let x = 0; x < dw; x++) {
                let hit = 0;
                for (let d = -3; d <= 3 && !hit; d++) {
                    const nx = vertical ? x : x + d, ny = vertical ? y + d : y;
                    if (nx >= 0 && nx < dw && ny >= 0 && ny < dh && bin[ny * dw + nx]) hit = 1;
                }
                closed[y * dw + x] = hit;
            }
        }
        const vis = new Uint8Array(dw * dh);
        for (let y = 0; y < dh; y++) for (let x = 0; x < dw; x++) {
            const stIdx = y * dw + x;
            if (!closed[stIdx] || vis[stIdx]) continue;
            const q = [stIdx]; vis[stIdx] = 1;
            let x0 = x, x1 = x, y0 = y, y1 = y, area = 0;
            let cohSum = 0, angSum = 0;
            for (let head = 0; head < q.length; head++) {
                const idx = q[head], px = idx % dw, py = (idx - px) / dw;
                area++; cohSum += st.coherence[idx]; angSum += st.angle[idx];
                if (px < x0) x0 = px; if (px > x1) x1 = px;
                if (py < y0) y0 = py; if (py > y1) y1 = py;
                for (const n of [px > 0 ? idx - 1 : -1, px < dw - 1 ? idx + 1 : -1, py > 0 ? idx - dw : -1, py < dh - 1 ? idx + dw : -1]) {
                    if (n >= 0 && closed[n] && !vis[n]) { vis[n] = 1; q.push(n); }
                }
            }
            const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
            const longSide = vertical ? bh : bw, shortSide = vertical ? bw : bh;
            if (longSide < 36 || shortSide < 10 || longSide / shortSide < 1.5 || area < shortSide * 6) continue;
            // 中线黑白跳变次数验证（竖放沿中列扫描）
            const vals: number[] = [];
            if (vertical) { const mx = Math.round((x0 + x1) * 0.5); for (let yy = y0; yy <= y1; yy++) vals.push(gray[yy * dw + mx]); }
            else { const my = Math.round((y0 + y1) * 0.5); for (let xx = x0; xx <= x1; xx++) vals.push(gray[my * dw + xx]); }
            const mean = vals.reduce((a, c) => a + c, 0) / Math.max(1, vals.length);
            let transitions = 0;
            for (let k = 1; k < vals.length; k++) if ((vals[k - 1] < mean) !== (vals[k] < mean)) transitions++;
            if (transitions < 6) continue;
            // 硬性一维条纹校验：旋平后纯净条纹带内跳变数、模块跨度与 9 条扫描线一致性 / 归一化互相关
            const avgAng = angSum / area;
            const { stats: wave } = rectifyStripeWaveform(gray, dw, dh, x0, y0, x1, y1, vertical, avgAng);
            if (!wave.ok) continue;
            const box = { x: Math.round(x0 / s), y: Math.round(y0 / s), w: Math.round(bw / s), h: Math.round(bh / s) };
            const overlap = (opts?.exclude || []).some(e => {
                const ix = Math.max(0, Math.min(e.x + e.w, box.x + box.w) - Math.max(e.x, box.x));
                const iy = Math.max(0, Math.min(e.y + e.h, box.y + box.h) - Math.max(e.y, box.y));
                return ix * iy > 0.35 * Math.min(e.w * e.h, box.w * box.h);
            });
            if (overlap) continue;
            // 太阳码圆环定位点圆盘反制：落入任一已检出码圆盘内或大幅重叠的条纹块直接丢弃
            const inDisc = (opts?.excludeCircles || []).some(c => {
                const dx = Math.max(box.x - c.cx, 0, c.cx - (box.x + box.w));
                const dy = Math.max(box.y - c.cy, 0, c.cy - (box.y + box.h));
                return Math.hypot(dx, dy) < c.r || Math.hypot(box.x + box.w / 2 - c.cx, box.y + box.h / 2 - c.cy) < c.r + 0.25 * Math.min(box.w, box.h);
            });
            if (inDisc) continue;
            regions.push({
                type: 'barcode', score: (cohSum / area) * Math.min(2, wave.transitions / 30) * (0.65 + 0.35 * wave.ncc),
                ...box, angle: vertical ? 90 : avgAng * 180 / Math.PI
            });
        }
    }
    return regions.sort((a, b) => b.score - a.score);
}

/* -------------------- 阶段 2：倾角精修、拉水平与条纹带剥离 -------------------- */

export function rotateCrop(gray: Float32Array, w: number, h: number, box: Box, angleDeg: number): { data: Float32Array; w: number; h: number } {
    const pad = Math.min(box.w + box.h + 8, Math.ceil(Math.abs(Math.tan(angleDeg * Math.PI / 180)) * box.h) + 8);
    const rw = box.w + pad * 2, rh = box.h + pad * 2;
    const out = new Float32Array(rw * rh);
    const rad = angleDeg * Math.PI / 180, ca = Math.cos(rad), sa = Math.sin(rad);
    const cx = box.x + box.w / 2, cy = box.y + box.h / 2;
    for (let y = 0; y < rh; y++) {
        for (let x = 0; x < rw; x++) {
            const lx = x - rw / 2, ly = y - rh / 2;
            // 旋转 -angle 使倾斜条纹拉水平
            const sx = cx + lx * ca + ly * sa, sy = cy - lx * sa + ly * ca;
            out[y * rw + x] = sampleGray(gray, w, h, sx, sy);
        }
    }
    return { data: out, w: rw, h: rh };
}

function verticalProjectionSharpness(rot: { data: Float32Array; w: number; h: number }): number {
    const { data, w, h } = rot;
    const y0 = Math.round(h * 0.2), y1 = Math.round(h * 0.8);
    const proj = new Float32Array(w);
    for (let x = 0; x < w; x++) {
        let s = 0;
        for (let y = y0; y < y1; y++) s += data[y * w + x] < 128 ? 1 : 0;
        proj[x] = s / Math.max(1, y1 - y0);
    }
    let sharp = 0;
    for (let x = 1; x < w - 1; x++) sharp += Math.abs(proj[x + 1] - proj[x - 1]);
    return sharp;
}

/** 在 ±15° 内以垂直投影边缘锐度精修倾角至 < 0.2° */
export function refineAngle(gray: Float32Array, w: number, h: number, box: Box, initialAngle = 0, searchDeg = 15): number {
    const range = Math.max(5, searchDeg);
    const center = clamp(initialAngle, -range, range);
    let best = center, bestScore = -1;
    for (let a = -range; a <= range; a += 1.5) {
        const sc = verticalProjectionSharpness(rotateCrop(gray, w, h, box, a));
        if (sc > bestScore) { bestScore = sc; best = a; }
    }
    for (let a = best - 1.5; a <= best + 1.5; a += 0.2) {
        const sc = verticalProjectionSharpness(rotateCrop(gray, w, h, box, a));
        if (sc > bestScore) { bestScore = sc; best = a; }
    }
    return best;
}

export interface StripeBand { y0: number; y1: number; transitions: number; guardExtra: number; }

/** 按行黑白跳变次数切出纯净条纹带并剥离下方数字文字行 */
export function findStripeBand(rot: { data: Float32Array; w: number; h: number }): StripeBand {
    const { data, w, h } = rot;
    const counts = new Array<number>(h).fill(0);
    for (let y = 0; y < h; y++) {
        let mean = 0;
        for (let x = 0; x < w; x++) mean += data[y * w + x];
        mean /= w;
        let c = 0;
        for (let x = 1; x < w; x++) if ((data[y * w + x - 1] < mean) !== (data[y * w + x] < mean)) c++;
        counts[y] = c;
    }
    const sorted = counts.slice().sort((a, b) => a - b);
    const mode = sorted[Math.floor(sorted.length * 0.75)];
    let bestY0 = 0, bestY1 = h - 1, bestLen = 0;
    let y0 = -1;
    for (let y = 0; y <= h; y++) {
        if (y < h && counts[y] >= Math.max(6, mode * 0.72)) { if (y0 < 0) y0 = y; }
        else if (y0 >= 0) {
            // 把数字文字行（跳变数显著低于条纹行）剥离
            if (y - y0 > bestLen && y - y0 >= Math.min(12, h * 0.2)) { bestLen = y - y0; bestY0 = y0; bestY1 = y - 1; }
            y0 = -1;
        }
    }
    if (bestLen === 0) { bestY0 = Math.round(h * 0.15); bestY1 = Math.round(h * 0.75); }
    const guardExtra = Math.max(0, Math.min(h - bestY1 - 1, Math.round((bestY1 - bestY0) * 0.12)));
    return { y0: bestY0, y1: bestY1, transitions: mode, guardExtra };
}

/* -------------------- 阶段 3：多扫描线截尾均值 + 包络归一化 + 亚像素过零 -------------------- */

export function extractSubpixelRuns(rot: { data: Float32Array; w: number; h: number }, band: StripeBand): number[] {
    const { data, w } = rot;
    const nLines = Math.max(7, Math.min(15, Math.round((band.y1 - band.y0) / 4)));
    const wave = new Float32Array(w);
    for (let x = 0; x < w; x++) {
        const vals: number[] = [];
        for (let k = 0; k < nLines; k++) {
            const y = Math.round(band.y0 + (k + 0.5) * (band.y1 - band.y0 + 1) / nLines);
            vals.push(data[Math.min(rot.h - 1, y) * w + x]);
        }
        vals.sort((a, b) => a - b);
        // 截尾均值抗噪点 / 划痕
        const lo = Math.floor(vals.length * 0.15), hi = Math.ceil(vals.length * 0.85);
        let s = 0;
        for (let k = lo; k < hi; k++) s += vals[k];
        wave[x] = s / Math.max(1, hi - lo);
    }
    // 1D 滑动窗口上下包络线归一化（抵消阴影 / 渐变反光）
    const win = Math.max(5, Math.round(w / 60));
    const ink = new Float32Array(w);
    for (let x = 0; x < w; x++) {
        let lo = Infinity, hi = -Infinity;
        for (let dx = -win; dx <= win; dx++) {
            const nx = x + dx;
            if (nx < 0 || nx >= w) continue;
            lo = Math.min(lo, wave[nx]); hi = Math.max(hi, wave[nx]);
        }
        ink[x] = (hi - wave[x]) / Math.max(8, hi - lo);
    }
    // 裁掉两侧静区
    let first = 0, last = w - 1;
    while (first < w && ink[first] < 0.5) first++;
    while (last > first && ink[last] < 0.5) last--;
    if (last - first < 10) return [];
    const runs: number[] = [];
    let start = first, curDark = true;
    for (let x = first + 1; x <= last; x++) {
        const dark = ink[x] >= 0.5;
        if (dark !== curDark) {
            // 线性插值亚像素过零点
            const a = ink[x - 1], b = ink[x];
            const t = Math.abs(b - a) > 1e-6 ? Math.max(0, Math.min(1, (0.5 - a) / (b - a))) : 0.5;
            const edge = x - 1 + t;
            runs.push(Math.max(0.2, edge - start));
            start = edge; curDark = dark;
        }
    }
    runs.push(Math.max(0.2, last + 0.5 - start));
    return runs;
}

/* -------------------- 阶段 4：双引擎重建 -------------------- */

function runsToBits(runs: readonly number[], X: number): string {
    let bits = '';
    for (let i = 0; i < runs.length; i++) {
        const k = clamp(Math.round(runs[i] / X), 1, 8);
        bits += (i % 2 === 0 ? '1' : '0').repeat(k);
    }
    return bits;
}

function decodeEanFamily(bits: string): { format: BarcodeFormat; value: string; checkDigit: string } | null {
    // 在所有 '101' 起始护条上尝试解码（尾部可能混入 HRI 数字行残余）
    for (let start = 0; start + 95 <= bits.length; start++) {
        if (bits.slice(start, start + 3) !== '101') continue;
        if (bits.slice(start + 45, start + 50) !== '01010' || bits.slice(start + 92, start + 95) !== '101') continue;
        const left = bits.slice(start + 3, start + 45);
        const right = bits.slice(start + 50, start + 92);
        const rightDigits: number[] = [];
        let rightOk = true;
        for (let k = 0; k < 6; k++) {
            const idx = EAN_R.indexOf(right.slice(k * 7, k * 7 + 7));
            if (idx < 0) { rightOk = false; break; }
            rightDigits.push(idx);
        }
        if (!rightOk) continue;
        for (let first = 0; first < 10; first++) {
            const par = EAN_PARITY[first];
            let ok = true;
            const digits = [first];
            for (let k = 0; k < 6; k++) {
                const seg = left.slice(k * 7, k * 7 + 7);
                const idx = (par[k] === 'L' ? EAN_L : EAN_G).indexOf(seg);
                if (idx < 0) { ok = false; break; }
                digits.push(idx);
            }
            if (!ok) continue;
            const all = [...digits, ...rightDigits];
            const sum = all.slice(0, 12).reduce((s, d, i) => s + d * (i % 2 === 0 ? 1 : 3), 0);
            if ((10 - sum % 10) % 10 === all[12]) {
                return { format: 'EAN-13', value: all.slice(0, 12).join(''), checkDigit: String(all[12]) };
            }
        }
    }
    // EAN-8：3 + 28 + 5 + 28 + 3 = 67 模块
    for (let start = 0; start + 67 <= bits.length; start++) {
        if (bits.slice(start, start + 3) !== '101' || bits.slice(start + 31, start + 36) !== '01010' || bits.slice(start + 64, start + 67) !== '101') continue;
        const digits: number[] = [];
        let ok = true;
        for (let k = 0; k < 4; k++) { const idx = EAN_L.indexOf(bits.slice(start + 3 + k * 7, start + 10 + k * 7)); if (idx < 0) { ok = false; break; } digits.push(idx); }
        if (!ok) continue;
        for (let k = 0; k < 4; k++) { const idx = EAN_R.indexOf(bits.slice(start + 36 + k * 7, start + 43 + k * 7)); if (idx < 0) { ok = false; break; } digits.push(idx); }
        if (!ok) continue;
        const sum = digits.slice(0, 7).reduce((s, d, i) => s + d * (i % 2 === 0 ? 3 : 1), 0);
        if ((10 - sum % 10) % 10 === digits[7]) return { format: 'EAN-8', value: digits.slice(0, 7).join(''), checkDigit: String(digits[7]) };
    }
    return null;
}

function decodeCode128(bits: string): { format: BarcodeFormat; value: string; checkDigit: string } | null {
    const stop = '1100011101011';
    const at = bits.indexOf(stop);
    if (at < 11) return null;
    const byPattern = new Map<string, number>(CODE128_PATTERNS.map((p, v) => [p, v]));
    const symbols: number[] = [];
    for (let end = at; end >= 11; end -= 11) {
        const v = byPattern.get(bits.slice(end - 11, end));
        if (v === undefined) return null;
        symbols.unshift(v);
        if (v === 103 || v === 104 || v === 105) {
            const check = symbols[symbols.length - 1];
            let sum = symbols[0];
            for (let k = 1; k < symbols.length - 1; k++) sum += symbols[k] * k;
            if (sum % 103 !== check) return null;
            // 解码符号为文本（末尾最后一个符号为 Mod-103 校验符）
            let set = symbols[0] === 103 ? 'A' : symbols[0] === 104 ? 'B' : 'C';
            let text = '';
            for (let k = 1; k < symbols.length - 1; k++) {
                const v2 = symbols[k];
                if (v2 === 99) { set = 'C'; continue; }
                if (v2 === 100) { set = 'B'; continue; }
                if (v2 === 101) { set = 'A'; continue; }
                if (set === 'C') text += String(v2).padStart(2, '0');
                else text += String.fromCharCode(v2 + (set === 'A' ? 32 : 32));
            }
            return { format: 'CODE-128', value: text, checkDigit: String(check) };
        }
    }
    return null;
}

/** 引擎 A：T-value / 标准模式匹配精确解码并调用 barcode-core 1:1 标准重建 */
export function decodeRunPattern(runs: readonly number[]): { format: BarcodeFormat; value: string; checkDigit?: string } | null {
    if (runs.length < 12) return null;
    // 联合最小二乘 (X, δ) 消除扩墨对窄条/窄空的不对称影响，比单纯取最窄游程更稳健
    const fit = fitModuleWidthAndInkSpread(runs);
    for (const scale of [1, 0.96, 1.04]) {
        const X = Math.max(0.4, fit.X * scale);
        const bits = runsToBits(runs, X);
        const hit = decodeEanFamily(bits) || decodeCode128(bits);
        if (hit) return hit;
    }
    return null;
}

/** 引擎 B：联合最小二乘拟合基准模块宽 X 与整体扩墨偏移 δ（bar≈kX+δ, space≈mX−δ） */
export function fitModuleWidthAndInkSpread(runs: readonly number[]): { X: number; delta: number; bits: string; rmse: number } {
    if (!runs.length) return { X: 1, delta: 0, bits: '', rmse: 0 };
    let X = Math.max(0.5, median(runs.slice().sort((a, b) => a - b).slice(0, Math.max(3, Math.floor(runs.length * 0.3))), 1));
    let delta = 0, kList: number[] = [];
    for (let iter = 0; iter < 6; iter++) {
        kList = runs.map((r, i) => clamp(Math.round((r - (i % 2 === 0 ? delta : -delta)) / X), 1, 4));
        let s11 = 0, s12 = 0, s22 = 0, t1 = 0, t2 = 0;
        for (let i = 0; i < runs.length; i++) {
            const sign = i % 2 === 0 ? 1 : -1;
            s11 += kList[i] * kList[i]; s12 += kList[i] * sign; s22 += 1;
            t1 += kList[i] * runs[i]; t2 += sign * runs[i];
        }
        const det = s11 * s22 - s12 * s12;
        if (Math.abs(det) > 1e-6) {
            X = Math.max(0.4, (t1 * s22 - t2 * s12) / det);
            delta = clamp((t2 * s11 - t1 * s12) / det, -X * 0.25, X * 0.25);
        }
    }
    let sse = 0;
    for (let i = 0; i < runs.length; i++) sse += (runs[i] - (kList[i] * X + (i % 2 === 0 ? delta : -delta))) ** 2;
    const bits = runs.map((_, i) => (i % 2 === 0 ? '1' : '0').repeat(kList[i])).join('');
    return { X, delta, bits, rmse: Math.sqrt(sse / runs.length) };
}

/** 90° 整图旋转（用于竖放条码转平），返回新灰度与旋转后尺寸 */
function rotateGray90(gray: Float32Array, w: number, h: number, cw: boolean): { data: Float32Array; w: number; h: number } {
    const out = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const nx = cw ? h - 1 - y : y, ny = cw ? x : w - 1 - x;
        out[ny * h + nx] = gray[y * w + x];
    }
    return { data: out, w: h, h: w };
}

function transformBox90(box: Box, w: number, h: number, cw: boolean): Box {
    return cw
        ? { x: h - (box.y + box.h), y: box.x, w: box.h, h: box.w }
        : { x: box.y, y: w - (box.x + box.w), w: box.h, h: box.w };
}

/** 为紧裁剪无静区 ROI 补虚拟白静区，保证首尾过零与护条定位稳定 */
function withVirtualQuietZone(rot: { data: Float32Array; w: number; h: number }, margin = 16): { data: Float32Array; w: number; h: number } {
    const w = rot.w + margin * 2, h = rot.h;
    const data = new Float32Array(w * h).fill(255);
    for (let y = 0; y < h; y++) data.set(rot.data.subarray(y * rot.w, (y + 1) * rot.w), y * w + margin);
    return { data, w, h };
}

function runStraightPipeline(
    gray: Float32Array, w: number, h: number, box: Box, opts: BarcodeVectorizeOptions | undefined, initialAngle: number
): BarcodeVectorizeResult | null {
    const angle = refineAngle(gray, w, h, box, initialAngle);
    const rot = withVirtualQuietZone(rotateCrop(gray, w, h, box, angle));
    const band = findStripeBand(rot);
    const runs = extractSubpixelRuns(rot, band);
    if (runs.length < 8) return null;
    const X = median(runs.slice().sort((a, b) => a - b).slice(0, Math.max(4, Math.floor(runs.length * 0.3))), 1);
    const delta = runs.length >= 4 ? (runs[0] - runs[1]) * 0.5 : 0;
    const decoded = decodeRunPattern(runs);
    const barHeight = opts?.barHeight ?? Math.max(60, Math.min(220, (band.y1 - band.y0) * 1.5));
    if (decoded) {
        const built = buildBarcodeScene({
            format: decoded.format, value: decoded.value,
            barHeight, bwr: clamp(delta / X, 0, 0.15),
            showText: opts?.showText !== false, color: opts?.color || '#1c2230',
            bgColor: opts?.bgColor || '#ffffff', transparent: !!opts?.transparent
        });
        return {
            scene: built.scene, format: decoded.format, value: decoded.value, checkDigit: decoded.checkDigit,
            angle, runs, engine: 'decode', X, delta,
            detail: `精确解码 ${decoded.format} · 倾角 ${angle.toFixed(2)}° · ${built.barsCount} 根矢量黑条`
        };
    }
    // 引擎 B：未知制式兜底必须满足更严格的一维直条约束，拒绝太阳码射线/点阵等伪条纹
    const fit = fitModuleWidthAndInkSpread(runs);
    const wave = analyzeStripeWaveform(rot.data, rot.w, rot.h, { x: 0, y: band.y0, w: rot.w, h: band.y1 - band.y0 + 1 }, 0);
    if (!wave.strict || fit.rmse / fit.X > 0.14) return null;
    const bwr = clamp(fit.delta / fit.X, 0, 0.15);
    const primitives: QrPrimitive[] = [];
    const quiet = 10;
    const fullBits = '0'.repeat(quiet) + fit.bits + '0'.repeat(quiet);
    const scaleX = 512 / (fullBits.length * fit.X);
    const outX = fit.X * scaleX;
    for (let i = 0; i < fullBits.length; i++) {
        if (fullBits[i] !== '1') continue;
        let j = i;
        while (j + 1 < fullBits.length && fullBits[j + 1] === '1') j++;
        primitives.push({
            kind: 'rect', x: (i + bwr / 2) * outX, y: 10,
            w: Math.max(0.1, (j - i + 1 - bwr) * outX), h: barHeight,
            fill: opts?.color || '#1c2230'
        });
        i = j;
    }
    const scene: QrVectorScene = {
        width: 512, height: barHeight + 20, color: opts?.color || '#1c2230',
        transparent: !!opts?.transparent, bgColor: opts?.bgColor || '#ffffff', bgRadius: 0,
        bgEnabled: !opts?.transparent, primitives
    };
    return {
        scene, format: null, value: '', angle, runs, engine: 'quantize', X: fit.X, delta: fit.delta,
        detail: `未知制式 (X,δ) 量化重建 · X=${fit.X.toFixed(2)}px δ=${fit.delta.toFixed(2)}px · 倾角 ${angle.toFixed(2)}° · RMSE ${fit.rmse.toFixed(2)}`
    };
}

/** 五阶段主入口：自动识别竖放条码并转平，紧裁剪 ROI 自动补虚拟白静区 */
export function vectorizeBarcodeRegion(
    data: ArrayLike<number>, w: number, h: number, box: Box,
    opts?: BarcodeVectorizeOptions
): BarcodeVectorizeResult {
    let gray = grayFromRgba(data, w, h, !!opts?.invert);
    let gw = w, gh = h, workBox: Box = { ...box };
    let initial = opts?.angle ?? 0;
    const candidates: { gray: Float32Array; w: number; h: number; box: Box }[] = [];
    if (Math.abs(initial) > 45) {
        // 竖放条码：顺/逆时针两个 90° 方向都试（EAN 有方向性，优先选校验通过的那个）
        for (const cw of initial > 0 ? [true, false] : [false, true]) {
            const r = rotateGray90(gray, gw, gh, cw);
            candidates.push({ gray: r.data, w: r.w, h: r.h, box: transformBox90(workBox, gw, gh, cw) });
        }
        initial = 0;
    } else if (workBox.h > workBox.w * 1.3) {
        for (const cw of [true, false]) {
            const r = rotateGray90(gray, gw, gh, cw);
            candidates.push({ gray: r.data, w: r.w, h: r.h, box: transformBox90(workBox, gw, gh, cw) });
        }
    } else {
        candidates.push({ gray, w: gw, h: gh, box: workBox });
    }
    let fallback: BarcodeVectorizeResult | null = null;
    for (const c of candidates) {
        const res = runStraightPipeline(c.gray, c.w, c.h, c.box, opts, initial);
        if (!res) continue;
        if (res.engine === 'decode') return res;
        if (!fallback || res.runs.length > fallback.runs.length) fallback = res;
    }
    if (fallback) return fallback;
    const empty = buildBarcodeScene({ format: 'CODE-39', value: '0', showText: false });
    return {
        scene: empty.scene, format: null, value: '', angle: initial, runs: [], engine: 'quantize',
        X: 1, delta: 0, detail: '未提取到有效条纹波形'
    };
}
