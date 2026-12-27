/* 图片识码转矢量引擎：太阳码混合重建 / 常规 QR 矩阵重建 / 通用曲线矢量化
 * 严格模式纯函数模块：不依赖 DOM / Canvas，输入输出均为纯数据，便于单元测试与离线运行。 */
import clipping from 'polygon-clipping';
import {
    QrFill, QrMatrix, QrPathNode, QrPrimitive, QrVectorScene,
    QR_DEMO_URL, circleRing, finderPrimitives, isFinderCell, matrixBlockContours, qrMatrix
} from './qr-core';
import type { QrModuleStyle } from './qr-core';

export type VectorEngine = 'auto' | 'parametric' | 'qr' | 'contour';
export type LogoMode = 'original' | 'none' | 'vector' | 'blank' | 'custom';
export type QrScanStyle = 'square' | 'rounded' | 'dots';

export interface QrImageInfo {
    w: number; h: number;
    /** 归一化墨量场（0–1，1 为深色前景） */
    field: Float32Array;
    detectedHex: string;
    minX: number; minY: number; maxX: number; maxY: number;
    cx: number; cy: number;
    outerR: number;
    likelyQr: boolean;
    cornerFill: number;
    bgColor: string;
    /** 工作分辨率 RGBA 原始像素（供纯矢量中心 Logo 采样真实颜色） */
    rgba?: ArrayLike<number>;
}

export interface QrVectorizeOptions {
    engine: VectorEngine;
    threshold: number;
    invert: boolean;
    unitScale: number;
    locStrokeScale: number;
    /** 太阳码 4:30 徽章 S 曲线粗细倍率（0.5–1.6×） */
    badgeStrokeScale: number;
    primitiveType: 'rect' | 'line';
    detectLocators: boolean;
    preserveEmblem: boolean;
    qrStyle: QrScanStyle;
    qrOrderOverride: number;
    qrRedrawFinders: boolean;
    taubinIters: number;
    simplify: number;
    color: string;
    transparent: boolean;
    bgColor: string;
    padding: number;
    logoMode: LogoMode;
    logoRadiusPct: number;
    /** 太阳码保护区半径百分比（默认 21），与常规码分离记忆 */
    wxaLogoRadiusPct: number;
    /** 常规码保护区半径百分比（默认 11），与太阳码分离记忆 */
    qrLogoRadiusPct: number;
    /** 已准备好的圆形 Logo 图片地址（dataURL 或 asset URL），由浏览器层负责裁剪/存储 */
    logoHref: string | null;
}

export const DEFAULT_VECTORIZE_OPTIONS: QrVectorizeOptions = {
    engine: 'auto',
    threshold: 50,
    invert: false,
    unitScale: 1,
    locStrokeScale: 1,
    badgeStrokeScale: 1,
    primitiveType: 'rect',
    detectLocators: true,
    preserveEmblem: true,
    qrStyle: 'square',
    qrOrderOverride: 0,
    qrRedrawFinders: true,
    taubinIters: 4,
    simplify: 0.45,
    color: '#1c2230',
    transparent: false,
    bgColor: '#ffffff',
    padding: 24,
    logoMode: 'vector',
    logoRadiusPct: 21,
    wxaLogoRadiusPct: 21,
    qrLogoRadiusPct: 11,
    logoHref: null
};

export interface LocatorInfo {
    cx: number; cy: number; innerR: number; ringMidR: number; ringStrokeW: number; maskR: number;
    /** 新版圆拟合检测附带：环外半径与置信度 */
    ringOutR?: number;
    score?: number;
}

export interface QrVectorizeResult {
    scene: QrVectorScene;
    engineUsed: 'parametric' | 'qr' | 'contour';
    likelyQr: boolean;
    order: number | null;
    matrix: boolean[][] | null;
    primitiveCount: number;
    detail: string;
    autoColorHex: string;
    /** 用于从原始分辨率图片裁剪圆形 Logo 的归一化参数（相对源图） */
    logoCrop: { cxNorm: number; cyNorm: number; radiusNorm: number };
    logoSvgCenter: { cx: number; cy: number; r: number };
}

/* -------------------- 基础数值工具 -------------------- */

export function rgbToHex(r: number, g: number, b: number): string {
    const h = (n: number): string => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
    return '#' + h(r) + h(g) + h(b);
}

const median = (arr: number[], fb: number): number => {
    if (!arr.length) return fb;
    const s = arr.slice().sort((a, b) => a - b);
    return s[Math.floor(s.length / 2)];
};

export function sampleBilinear(field: Float32Array, w: number, h: number, x: number, y: number): number {
    if (x < 0 || x >= w - 1 || y < 0 || y >= h - 1) return 0;
    const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0, i00 = y0 * w + x0;
    return (field[i00] * (1 - fx) + field[i00 + 1] * fx) * (1 - fy) +
        (field[i00 + w] * (1 - fx) + field[i00 + w + 1] * fx) * fy;
}

/* -------------------- 自动码型识别 -------------------- */

export function analyzePixels(data: ArrayLike<number>, width: number, height: number, invertOverride = false): QrImageInfo {
    const w = Math.max(1, Math.round(width)), h = Math.max(1, Math.round(height));
    const samples: number[][] = [];
    const pad = Math.max(1, Math.min(4, Math.floor(Math.min(w, h) * 0.01)));
    const pts: GridXY[] = [
        [pad, pad], [w - 1 - pad, pad], [pad, h - 1 - pad], [w - 1 - pad, h - 1 - pad],
        [Math.floor(w * 0.5), pad], [Math.floor(w * 0.5), h - 1 - pad],
        [pad, Math.floor(h * 0.5)], [w - 1 - pad, Math.floor(h * 0.5)]
    ];
    let alphaZero = 0;
    for (const [x, y] of pts) {
        const i = (y * w + x) * 4;
        if ((data[i + 3] ?? 255) < 40) alphaZero++;
        else samples.push([data[i] || 0, data[i + 1] || 0, data[i + 2] || 0]);
    }

    const isTransparentBg = alphaZero >= 4;
    let bgR = 255, bgG = 255, bgB = 255;
    if (!isTransparentBg && samples.length > 0) {
        bgR = samples.reduce((s, p) => s + p[0], 0) / samples.length;
        bgG = samples.reduce((s, p) => s + p[1], 0) / samples.length;
        bgB = samples.reduce((s, p) => s + p[2], 0) / samples.length;
    }

    const field = new Float32Array(w * h);
    const maxDist = Math.sqrt(3 * 255 * 255);
    for (let i = 0; i < w * h; i++) {
        const p = i * 4, a = (data[p + 3] ?? 255) / 255;
        let score: number;
        if (isTransparentBg) score = a;
        else {
            const dr = (data[p] || 0) - bgR, dg = (data[p + 1] || 0) - bgG, db = (data[p + 2] || 0) - bgB;
            score = (Math.sqrt(dr * dr + dg * dg + db * db) / maxDist) * a;
        }
        field[i] = invertOverride ? 1 - score : score;
    }

    const hist = new Uint32Array(256);
    for (let i = 0; i < field.length; i += 2) hist[Math.max(0, Math.min(255, Math.round(field[i] * 255)))]++;
    const total = field.length / 2;
    let acc = 0, pLow = 0, pHigh = 255;
    for (let i = 0; i < 256; i++) { acc += hist[i]; if (acc >= total * 0.02) { pLow = i; break; } }
    acc = 0;
    for (let i = 255; i >= 0; i--) { acc += hist[i]; if (acc >= total * 0.008) { pHigh = i; break; } }
    const lo = pLow / 255, hi = Math.max(lo + 0.15, pHigh / 255), span = hi - lo;
    for (let i = 0; i < field.length; i++) field[i] = Math.max(0, Math.min(1, (field[i] - lo) / span));

    let minX = w, minY = h, maxX = 0, maxY = 0;
    let fgR = 0, fgG = 0, fgB = 0, fgW = 0;
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            const i = y * w + x, s = field[i];
            if (s > 0.5) {
                if (x < minX) minX = x; if (x > maxX) maxX = x;
                if (y < minY) minY = y; if (y > maxY) maxY = y;
                const nx = (x - w / 2) / (w / 2), ny = (y - h / 2) / (h / 2);
                const rn = Math.hypot(nx, ny);
                if (rn > 0.42 && rn < 0.96 && s > 0.65) {
                    const p = i * 4;
                    fgR += (data[p] || 0) * s; fgG += (data[p + 1] || 0) * s; fgB += (data[p + 2] || 0) * s; fgW += s;
                }
            }
        }
    }

    const detectedHex = fgW > 0 ? rgbToHex(fgR / fgW, fgG / fgW, fgB / fgW) : '#111827';
    const hasBounds = maxX > minX && maxY > minY;
    const cx = hasBounds ? (minX + maxX) / 2 : w / 2;
    const cy = hasBounds ? (minY + maxY) / 2 : h / 2;
    const outerR = hasBounds ? Math.max(maxX - minX, maxY - minY) / 2 : Math.min(w, h) * 0.45;

    // 角落回字填充特征：常规方形 QR 三角角落充满 7×7 定位框；圆形太阳码角落留白
    const boxW = Math.max(1, maxX - minX), boxH = Math.max(1, maxY - minY);
    const padC = Math.floor(Math.min(boxW, boxH) * 0.16);
    const zones: [number, number, number, number][] = [
        [minX, minY, minX + padC, minY + padC],
        [maxX - padC, minY, maxX, minY + padC],
        [minX, maxY - padC, minX + padC, maxY]
    ];
    let cornerInk = 0, cornerTotal = 0;
    for (const [x0, y0, x1, y1] of zones) {
        for (let y = Math.max(0, y0); y < Math.min(h, y1); y += 2) {
            for (let x = Math.max(0, x0); x < Math.min(w, x1); x += 2) {
                cornerTotal++;
                if (field[y * w + x] > 0.5) cornerInk++;
            }
        }
    }
    const cornerFill = cornerTotal > 0 ? cornerInk / cornerTotal : 0;
    const likelyQr = cornerFill > 0.36;
    return { w, h, field, detectedHex, minX, minY, maxX, maxY, cx, cy, outerR, likelyQr, cornerFill, bgColor: rgbToHex(bgR, bgG, bgB), rgba: data };
}

type GridXY = [number, number];

/* -------------------- 常规 QR：1:1:3:1:1 阶数估算与矩阵采样 -------------------- */

export function estimateQrModuleCount(
    field: Float32Array, w: number, _h: number,
    minX: number, minY: number, maxX: number, maxY: number,
    thresh: number, orderOverride = 0
): number {
    if (orderOverride >= 21) return Math.min(177, Math.round(orderOverride));
    const qrW = maxX - minX + 1, qrH = maxY - minY + 1;
    const finderWidths: number[] = [];
    const scanYEnd = Math.min(maxY, Math.round(minY + qrH * 0.25));
    for (let y = Math.round(minY + 1); y < scanYEnd; y++) {
        const runs: { val: number; len: number }[] = [];
        let cur = field[y * w + Math.round(minX)] >= thresh ? 1 : 0, len = 0;
        for (let x = Math.round(minX); x <= Math.round(maxX); x++) {
            const val = field[y * w + x] >= thresh ? 1 : 0;
            if (val === cur) len++;
            else { runs.push({ val: cur, len }); cur = val; len = 1; }
        }
        runs.push({ val: cur, len });
        for (let i = 0; i <= runs.length - 5; i++) {
            const [r0, r1, r2, r3, r4] = [runs[i], runs[i + 1], runs[i + 2], runs[i + 3], runs[i + 4]];
            if (r0.val === 1 && r1.val === 0 && r2.val === 1 && r3.val === 0 && r4.val === 1) {
                const total = r0.len + r1.len + r2.len + r3.len + r4.len;
                const unit = total / 7;
                if (unit >= 1.5 &&
                    Math.abs(r0.len - unit) < unit * 0.45 &&
                    Math.abs(r1.len - unit) < unit * 0.45 &&
                    Math.abs(r2.len - unit * 3) < unit * 1.1 &&
                    Math.abs(r3.len - unit) < unit * 0.45 &&
                    Math.abs(r4.len - unit) < unit * 0.45) {
                    finderWidths.push(total);
                }
            }
        }
    }
    const snap = (estN: number, tol: number, maxAuto: number): number => {
        const snapped = Math.round((estN - 17) / 4) * 4 + 17;
        if (snapped >= 21 && snapped <= maxAuto && Math.abs(snapped - estN) <= tol) return snapped;
        return Math.max(21, Math.min(177, estN));
    };
    if (finderWidths.length >= 2) {
        const medFinderW = median(finderWidths, finderWidths[0]);
        return snap(Math.round(((qrW + qrH) * 0.5) / (medFinderW / 7)), 1.6, 177);
    }
    const runLens: number[] = [];
    for (let y = Math.round(minY + qrH * 0.3); y <= Math.round(minY + qrH * 0.7); y += Math.max(2, Math.floor(qrH / 25))) {
        let cur = field[y * w + Math.round(minX)] >= thresh ? 1 : 0, len = 0;
        for (let x = Math.round(minX); x <= Math.round(maxX); x++) {
            const val = field[y * w + x] >= thresh ? 1 : 0;
            if (val === cur) len++;
            else { if (len >= 2 && len < qrW * 0.08) runLens.push(len); cur = val; len = 1; }
        }
    }
    if (runLens.length) return snap(Math.round(qrW / median(runLens.slice(Math.floor(runLens.length * 0.25)), 10)), 2, 101);
    return 29;
}

export function sampleQrMatrix(info: QrImageInfo, thresh: number, orderOverride = 0): { matrix: boolean[][]; order: number } {
    const { w, h, field, minX, minY, maxX, maxY } = info;
    const N = estimateQrModuleCount(field, w, h, minX, minY, maxX, maxY, thresh, orderOverride);
    const qrW = maxX - minX + 1, qrH = maxY - minY + 1;
    const cellW = qrW / N, cellH = qrH / N;
    const matrix: boolean[][] = [];
    for (let r = 0; r < N; r++) {
        const row: boolean[] = [];
        for (let c = 0; c < N; c++) {
            const cx = minX + (c + 0.5) * cellW, cy = minY + (r + 0.5) * cellH;
            const ox = cellW * 0.16, oy = cellH * 0.16;
            const avg = (
                sampleBilinear(field, w, h, cx, cy) +
                sampleBilinear(field, w, h, cx - ox, cy) +
                sampleBilinear(field, w, h, cx + ox, cy) +
                sampleBilinear(field, w, h, cx, cy - oy) +
                sampleBilinear(field, w, h, cx, cy + oy)
            ) / 5;
            row.push(avg >= thresh);
        }
        matrix.push(row);
    }
    return { matrix, order: N };
}

/* =========================================================================
 * v9 精确矩阵重建：三回字中心定方向 + 17+4V 定阶 + 回字锚定亚像素采样
 * ========================================================================= */

export interface QrFinderAnchor {
    TL: SquareFinderCandidate;
    TR: SquareFinderCandidate;
    BL: SquareFinderCandidate;
    fSize: number;
    score: number;
    /** 由回字中心距锁定的精确阶数 N = 17 + 4V */
    N: number;
}

/**
 * Finder-Anchored Exact ISO/IEC 18004 QR Grid Reconstruction (v9)
 * 利用 TL / TR / BL 三个回字中心与 2D 叉积定方向，锁定精确阶数 17+4V；
 * 采样坐标锚定到三回字中心，免疫留白边距、取整与轻微倾斜，确保 7×7 回字与白边完整。
 */
export function detectQrFindersAndOrder(
    field: Float32Array, w: number, h: number, thresh: number
): QrFinderAnchor | null {
    const bin = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) bin[i] = field[i] >= thresh ? 1 : 0;
    const cands = findSquareFinderCandidates(bin, w, h);
    if (cands.length < 3) return null;

    let best: Omit<QrFinderAnchor, 'N'> | null = null;
    const sorted = cands.slice().sort((a, b) => b.score - a.score).slice(0, 10);
    for (let i = 0; i < sorted.length; i++) {
        for (let j = i + 1; j < sorted.length; j++) {
            for (let k = j + 1; k < sorted.length; k++) {
                const p = [sorted[i], sorted[j], sorted[k]];
                const sizes = p.map(a => a.size);
                if (Math.max(...sizes) / Math.min(...sizes) > 1.32) continue;
                const d01 = Math.hypot(p[0].cx - p[1].cx, p[0].cy - p[1].cy);
                const d12 = Math.hypot(p[1].cx - p[2].cx, p[1].cy - p[2].cy);
                const d02 = Math.hypot(p[0].cx - p[2].cx, p[0].cy - p[2].cy);
                const pair = [
                    { c: 0, a: 1, b: 2, da: d01, db: d02, dh: d12 },
                    { c: 1, a: 0, b: 2, da: d01, db: d12, dh: d02 },
                    { c: 2, a: 0, b: 1, da: d02, db: d12, dh: d01 }
                ].sort((x, y) => y.dh - x.dh)[0];
                const fAvg = (sizes[0] + sizes[1] + sizes[2]) / 3;
                if (pair.da < fAvg * 1.6 || pair.db < fAvg * 1.6) continue;
                const ratio = Math.max(pair.da, pair.db) / Math.max(1, Math.min(pair.da, pair.db));
                if (ratio > 1.18) continue;
                const C = p[pair.c], A = p[pair.a], B = p[pair.b];
                const cosAng = Math.abs(((A.cx - C.cx) * (B.cx - C.cx) + (A.cy - C.cy) * (B.cy - C.cy)) / (pair.da * pair.db));
                if (cosAng > 0.22) continue;
                // (TL->TR) x (TL->BL) > 0 判定右手/左手方向，锁定 TR 与 BL
                const cross = (A.cx - C.cx) * (B.cy - C.cy) - (A.cy - C.cy) * (B.cx - C.cx);
                const TR = cross > 0 ? A : B;
                const BL = cross > 0 ? B : A;
                const score = pair.da + pair.db - Math.abs(pair.da - pair.db) * 2 - cosAng * 100;
                if (!best || score > best.score) best = { TL: C, TR, BL, fSize: fAvg, score };
            }
        }
    }
    if (!best) return null;
    const distX = Math.hypot(best.TR.cx - best.TL.cx, best.TR.cy - best.TL.cy);
    const distY = Math.hypot(best.BL.cx - best.TL.cx, best.BL.cy - best.TL.cy);
    const avgDist = (distX + distY) * 0.5;
    const modSize = best.fSize / 7;
    const rawN = avgDist / modSize + 7;
    const snappedN = Math.round((rawN - 17) / 4) * 4 + 17;
    const N = (snappedN >= 21 && snappedN <= 177 && Math.abs(snappedN - rawN) <= 2.4)
        ? snappedN
        : Math.max(21, Math.min(177, Math.round(rawN)));
    return { ...best, N };
}

export interface QrAnchorSampleResult {
    matrix: boolean[][];
    order: number;
    anchor: QrFinderAnchor | null;
    /** 自动识别相邻深色块间存在白色间隙的圆角间距码（如微信好友二维码） */
    detectedSpacedRounded: boolean;
}

/** 回字锚定 6 点加权采样 + ISO 7×7 回字/白边强制 + 圆角间距码检测 */
export function sampleQrMatrixAnchored(info: QrImageInfo, thresh: number, orderOverride = 0): QrAnchorSampleResult {
    const { w, h, field, minX, minY, maxX, maxY } = info;
    const qrW = maxX - minX + 1, qrH = maxY - minY + 1;
    const anchor = detectQrFindersAndOrder(field, w, h, thresh);
    const N = orderOverride >= 21
        ? Math.min(177, Math.round(orderOverride))
        : (anchor ? anchor.N : estimateQrModuleCount(field, w, h, minX, minY, maxX, maxY, thresh));

    const modCoord = (r: number, c: number): { x: number; y: number; dx: number; dy: number } => {
        if (anchor && N > 7) {
            const span = N - 7;
            const u = (c - 3) / span, v = (r - 3) / span;
            return {
                x: anchor.TL.cx + u * (anchor.TR.cx - anchor.TL.cx) + v * (anchor.BL.cx - anchor.TL.cx),
                y: anchor.TL.cy + u * (anchor.TR.cy - anchor.TL.cy) + v * (anchor.BL.cy - anchor.TL.cy),
                dx: Math.hypot(anchor.TR.cx - anchor.TL.cx, anchor.TR.cy - anchor.TL.cy) / span,
                dy: Math.hypot(anchor.BL.cx - anchor.TL.cx, anchor.BL.cy - anchor.TL.cy) / span
            };
        }
        const cw = qrW / N, ch = qrH / N;
        return { x: minX + (c + 0.5) * cw, y: minY + (r + 0.5) * ch, dx: cw, dy: ch };
    };

    const matrix: boolean[][] = [];
    for (let r = 0; r < N; r++) {
        const row: boolean[] = [];
        for (let c = 0; c < N; c++) {
            const pt = modCoord(r, c);
            const ox = pt.dx * 0.14, oy = pt.dy * 0.14;
            const avg = (
                sampleBilinear(field, w, h, pt.x, pt.y) * 2 +
                sampleBilinear(field, w, h, pt.x - ox, pt.y) +
                sampleBilinear(field, w, h, pt.x + ox, pt.y) +
                sampleBilinear(field, w, h, pt.x, pt.y - oy) +
                sampleBilinear(field, w, h, pt.x, pt.y + oy)
            ) / 6;
            row.push(avg >= thresh);
        }
        matrix.push(row);
    }

    // 强制 ISO/IEC 18004 三个 7×7 回字与 1 模块白边完整性（保证可扫）
    for (const [r0, c0] of [[0, 0], [0, N - 7], [N - 7, 0]]) {
        for (let dr = 0; dr < 7; dr++) for (let dc = 0; dc < 7; dc++) {
            const onOuter = dr === 0 || dr === 6 || dc === 0 || dc === 6;
            const onInner = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
            matrix[r0 + dr][c0 + dc] = onOuter || onInner;
        }
    }

    // 间隙检测：双向相对谷值 + 2×2 斜角白菱形，识别微信好友等圆角间距码
    let hvGap = 0, hvTot = 0, diagGap = 0, diagTot = 0;
    for (let r = 0; r < N; r++) {
        for (let c = 0; c < N; c++) {
            if (!matrix[r][c] || isFinderCell(r, c, N)) continue;
            // 水平相邻黑格中点谷值
            if (c + 1 < N && matrix[r][c + 1] && !isFinderCell(r, c + 1, N)) {
                const p1 = modCoord(r, c), p2 = modCoord(r, c + 1);
                const v1 = sampleBilinear(field, w, h, p1.x, p1.y);
                const v2 = sampleBilinear(field, w, h, p2.x, p2.y);
                const midV = sampleBilinear(field, w, h, (p1.x + p2.x) * 0.5, (p1.y + p2.y) * 0.5);
                if (midV < Math.min(v1, v2) * 0.86 || midV < thresh * 0.92) hvGap++;
                hvTot++;
            }
            // 垂直相邻黑格中点谷值
            if (r + 1 < N && matrix[r + 1][c] && !isFinderCell(r + 1, c, N)) {
                const p1 = modCoord(r, c), p2 = modCoord(r + 1, c);
                const v1 = sampleBilinear(field, w, h, p1.x, p1.y);
                const v2 = sampleBilinear(field, w, h, p2.x, p2.y);
                const midV = sampleBilinear(field, w, h, (p1.x + p2.x) * 0.5, (p1.y + p2.y) * 0.5);
                if (midV < Math.min(v1, v2) * 0.86 || midV < thresh * 0.92) hvGap++;
                hvTot++;
            }
            // 2×2 全黑块四圆角交汇处斜对角白菱形
            if (r + 1 < N && c + 1 < N && matrix[r][c + 1] && matrix[r + 1][c] && matrix[r + 1][c + 1] &&
                !isFinderCell(r, c + 1, N) && !isFinderCell(r + 1, c, N) && !isFinderCell(r + 1, c + 1, N)) {
                const pTL = modCoord(r, c), pTR = modCoord(r, c + 1);
                const pBL = modCoord(r + 1, c), pBR = modCoord(r + 1, c + 1);
                const vAvg = (
                    sampleBilinear(field, w, h, pTL.x, pTL.y) +
                    sampleBilinear(field, w, h, pTR.x, pTR.y) +
                    sampleBilinear(field, w, h, pBL.x, pBL.y) +
                    sampleBilinear(field, w, h, pBR.x, pBR.y)
                ) / 4;
                const crossV = sampleBilinear(field, w, h,
                    (pTL.x + pTR.x + pBL.x + pBR.x) * 0.25,
                    (pTL.y + pTR.y + pBL.y + pBR.y) * 0.25);
                if (crossV < vAvg * 0.88 || crossV < thresh * 0.96) diagGap++;
                diagTot++;
            }
        }
    }
    const hvRatio = hvGap / Math.max(1, hvTot);
    const diagRatio = diagGap / Math.max(1, diagTot);
    const detectedSpacedRounded = (hvTot >= 8 && hvRatio > 0.30) || (diagTot >= 4 && diagRatio > 0.32);
    return { matrix, order: N, anchor, detectedSpacedRounded };
}

/* =========================================================================
 * 新版算法：积分图局部自适应二值化 + Kåsa 最小二乘圆拟合 + 圆/方定位检测 + 多码检测
 * ========================================================================= */

export interface AdaptiveFieldResult { w: number; h: number; gray: Float32Array; field: Float32Array; bin: Uint8Array; }

/** 积分图局部自适应阈值：对复杂海报背景、渐变底色、照片背景更稳健 */
export function buildAdaptiveFieldAndBin(data: ArrayLike<number>, w: number, h: number): AdaptiveFieldResult {
    const gray = new Float32Array(w * h);
    const sat = new Float64Array((w + 1) * (h + 1));
    for (let y = 0; y < h; y++) {
        let rowSum = 0;
        for (let x = 0; x < w; x++) {
            const i = y * w + x, p = i * 4;
            const a = (data[p + 3] ?? 255) / 255;
            const r = (data[p] || 0) * a + 255 * (1 - a);
            const g = (data[p + 1] || 0) * a + 255 * (1 - a);
            const b = (data[p + 2] || 0) * a + 255 * (1 - a);
            const lum = 0.299 * r + 0.587 * g + 0.114 * b;
            gray[i] = lum;
            rowSum += lum;
            sat[(y + 1) * (w + 1) + (x + 1)] = sat[y * (w + 1) + (x + 1)] + rowSum;
        }
    }
    const winR = Math.max(12, Math.min(48, Math.round(Math.min(w, h) / 14)));
    const bin = new Uint8Array(w * h);
    const field = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
        const y0 = Math.max(0, y - winR), y1 = Math.min(h - 1, y + winR);
        for (let x = 0; x < w; x++) {
            const x0 = Math.max(0, x - winR), x1 = Math.min(w - 1, x + winR);
            const area = (x1 - x0 + 1) * (y1 - y0 + 1);
            const sum =
                sat[(y1 + 1) * (w + 1) + (x1 + 1)] -
                sat[y0 * (w + 1) + (x1 + 1)] -
                sat[(y1 + 1) * (w + 1) + x0] +
                sat[y0 * (w + 1) + x0];
            const mean = sum / area;
            const i = y * w + x;
            const lum = gray[i];
            const diff = mean - lum;
            field[i] = Math.max(0, Math.min(1, 0.5 + (diff - 18) / 80));
            if (lum < mean * 0.87 && diff > 18) bin[i] = 1;
        }
    }
    return { w, h, gray, field, bin };
}

export interface CircleFit { cx: number; cy: number; r: number; }

/** Kåsa 代数最小二乘圆拟合：给定圆周采样点输出数学上完美的圆心与半径 */
export function fitCircleLeastSquares(pts: readonly { x: number; y: number }[]): CircleFit | null {
    const n = pts.length;
    if (n < 5) return null;
    let sumX = 0, sumY = 0;
    for (let i = 0; i < n; i++) { sumX += pts[i].x; sumY += pts[i].y; }
    const mx = sumX / n, my = sumY / n;
    let Suu = 0, Suv = 0, Svv = 0, Suuu = 0, Svvv = 0, Suvv = 0, Svuu = 0;
    for (let i = 0; i < n; i++) {
        const u = pts[i].x - mx, v = pts[i].y - my;
        const u2 = u * u, v2 = v * v;
        Suu += u2; Suv += u * v; Svv += v2;
        Suuu += u2 * u; Svvv += v2 * v;
        Suvv += u * v2; Svuu += v * u2;
    }
    const det = Suu * Svv - Suv * Suv;
    if (Math.abs(det) < 1e-6) return null;
    const rhs1 = 0.5 * (Suuu + Suvv);
    const rhs2 = 0.5 * (Svvv + Svuu);
    const uc = (rhs1 * Svv - rhs2 * Suv) / det;
    const vc = (Suu * rhs2 - Suv * rhs1) / det;
    const cx = mx + uc, cy = my + vc;
    let rSum = 0;
    for (let i = 0; i < n; i++) rSum += Math.hypot(pts[i].x - cx, pts[i].y - cy);
    return { cx, cy, r: rSum / n };
}

export interface RingCircularity { rmsRel: number; maxMinRatio: number; harm4Rel: number; }

/** 4 次谐波 cos(4θ) + 径向 RMS + 最大最小比：用数学指标严格区分圆环与方形 finder */
export function computeRingCircularity(pts: readonly { x: number; y: number }[], cx: number, cy: number, rMean: number): RingCircularity {
    let err2Sum = 0, rMin = Infinity, rMax = 0, c4 = 0, s4 = 0;
    const n = pts.length;
    for (let i = 0; i < n; i++) {
        const dx = pts[i].x - cx, dy = pts[i].y - cy;
        const rr = Math.hypot(dx, dy);
        const dr = rr - rMean;
        err2Sum += dr * dr;
        if (rr < rMin) rMin = rr;
        if (rr > rMax) rMax = rr;
        const ang = Math.atan2(dy, dx);
        c4 += dr * Math.cos(4 * ang);
        s4 += dr * Math.sin(4 * ang);
    }
    const rmsRel = Math.sqrt(err2Sum / Math.max(1, n)) / Math.max(1e-3, rMean);
    const maxMinRatio = rMax / Math.max(1e-3, rMin);
    const harm4Rel = (2 * Math.hypot(c4, s4) / Math.max(1, n)) / Math.max(1e-3, rMean);
    return { rmsRel, maxMinRatio, harm4Rel };
}

/** 连通域同心圆定位环检测：同时兼容真图小圆点大间隙太阳码与经典大圆点太阳码，方形 finder 被圆度指标排除 */
export function findAllConcentricRingLocators(
    bin: Uint8Array, field: Float32Array, w: number, h: number, thresh: number, minRingDiam: number, maxRingDiam: number
): LocatorInfo[] {
    const visited = new Uint8Array(w * h);
    const stack: number[] = [];
    const found: LocatorInfo[] = [];
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            const start = y * w + x;
            if (!bin[start] || visited[start]) continue;
            stack.length = 0; stack.push(start); visited[start] = 1;
            let minX = x, maxX = x, minY = y, maxY = y, sumX = 0, sumY = 0, area = 0;
            const pixels: number[] = [];
            while (stack.length) {
                const idx = stack.pop()!;
                const px = idx % w, py = (idx - px) / w;
                area++; sumX += px; sumY += py;
                if (px < minX) minX = px; if (px > maxX) maxX = px;
                if (py < minY) minY = py; if (py > maxY) maxY = py;
                if (pixels.length < 15000) pixels.push(px, py);
                if (px > 0 && bin[idx - 1] && !visited[idx - 1]) { visited[idx - 1] = 1; stack.push(idx - 1); }
                if (px < w - 1 && bin[idx + 1] && !visited[idx + 1]) { visited[idx + 1] = 1; stack.push(idx + 1); }
                if (py > 0 && bin[idx - w] && !visited[idx - w]) { visited[idx - w] = 1; stack.push(idx - w); }
                if (py < h - 1 && bin[idx + w] && !visited[idx + w]) { visited[idx + w] = 1; stack.push(idx + w); }
            }
            const bw = maxX - minX + 1, bh = maxY - minY + 1;
            const diam = (bw + bh) * 0.5;
            if (diam < minRingDiam || diam > maxRingDiam) continue;
            const aspect = bw / bh;
            if (aspect < 0.80 || aspect > 1.25) continue;
            const density = area / (bw * bh);
            if (density < 0.16 || density > 0.60) continue;

            // 方形排斥：方形 finder 的包围盒四角有墨，真圆环四角留白
            const cOff = Math.max(1, Math.round(Math.min(bw, bh) * 0.08));
            const cornerHits =
                (bin[Math.min(h - 1, minY + cOff) * w + Math.min(w - 1, minX + cOff)] ? 1 : 0) +
                (bin[Math.min(h - 1, minY + cOff) * w + Math.max(0, maxX - cOff)] ? 1 : 0) +
                (bin[Math.max(0, maxY - cOff) * w + Math.min(w - 1, minX + cOff)] ? 1 : 0) +
                (bin[Math.max(0, maxY - cOff) * w + Math.max(0, maxX - cOff)] ? 1 : 0);
            if (cornerHits >= 2) continue;

            const cx0 = sumX / area, cy0 = sumY / area;
            let sumD = 0, sumD2 = 0;
            const countP = pixels.length / 2;
            for (let i = 0; i < pixels.length; i += 2) {
                const dd = Math.hypot(pixels[i] - cx0, pixels[i + 1] - cy0);
                sumD += dd; sumD2 += dd * dd;
            }
            const meanD = sumD / countP;
            const stdD = Math.sqrt(Math.max(0, sumD2 / countP - meanD * meanD));
            if (meanD < diam * 0.25 || stdD / meanD > 0.17) continue;

            // 中心实心点（兼容小圆点与大圆点）
            let dotSumX = 0, dotSumY = 0, dotArea = 0;
            const innerSearchR = Math.max(2, Math.floor(meanD * 0.62));
            for (let dy = -innerSearchR; dy <= innerSearchR; dy++) {
                for (let dx = -innerSearchR; dx <= innerSearchR; dx++) {
                    if (Math.hypot(dx, dy) > innerSearchR) continue;
                    const ix = Math.round(cx0 + dx), iy = Math.round(cy0 + dy);
                    if (ix >= 0 && ix < w && iy >= 0 && iy < h && bin[iy * w + ix]) { dotSumX += ix; dotSumY += iy; dotArea++; }
                }
            }
            if (dotArea < 3) continue;
            const dcx = dotSumX / dotArea, dcy = dotSumY / dotArea;
            if (Math.hypot(dcx - cx0, dcy - cy0) > meanD * 0.25) continue;
            const innerR = Math.sqrt(dotArea / Math.PI);
            if (innerR > meanD * 0.68) continue;

            // 48 条射线亚像素采集环内外边界 → Kåsa 最小二乘圆拟合
            const inPts: { x: number; y: number }[] = [], outPts: { x: number; y: number }[] = [];
            const N = 48;
            for (let k = 0; k < N; k++) {
                const ang = (k / N) * Math.PI * 2;
                const ca = Math.cos(ang), sa = Math.sin(ang);
                let ri = -1, ro = -1;
                const rStart = Math.max(innerR + 1.5, meanD * 0.55);
                const rEnd = Math.min(w, meanD * 1.65);
                for (let r = rStart; r <= rEnd; r += 0.35) {
                    const hit = sampleBilinear(field, w, h, cx0 + ca * r, cy0 + sa * r) >= thresh;
                    if (hit && ri === -1) ri = r;
                    else if (!hit && ri !== -1) { ro = r; break; }
                }
                if (ri > 0 && ro > ri && (ro - ri) < meanD * 0.62) {
                    inPts.push({ x: cx0 + ca * ri, y: cy0 + sa * ri });
                    outPts.push({ x: cx0 + ca * ro, y: cy0 + sa * ro });
                }
            }
            if (inPts.length < 32 || outPts.length < 32) continue;
            const fitIn = fitCircleLeastSquares(inPts);
            const fitOut = fitCircleLeastSquares(outPts);
            if (!fitIn || !fitOut) continue;

            const fcx = (fitIn.cx + fitOut.cx) * 0.5, fcy = (fitIn.cy + fitOut.cy) * 0.5;
            const ringMidR = (fitIn.r + fitOut.r) * 0.5;
            const ringStrokeW = Math.max(1.2, fitOut.r - fitIn.r);

            // 内点与环内缘之间必须是空心白环
            const gapR = (innerR + fitIn.r) * 0.5;
            if (gapR > innerR + 0.8 && gapR < fitIn.r - 0.8) {
                let clearCnt = 0;
                for (let k = 0; k < 16; k++) {
                    const ang = (k / 16) * Math.PI * 2;
                    if (sampleBilinear(field, w, h, fcx + Math.cos(ang) * gapR, fcy + Math.sin(ang) * gapR) < thresh) clearCnt++;
                }
                if (clearCnt < 12) continue;
            }

            // 严格数学圆度判别（方形 finder 的 rmsRel≈0.11、harm4Rel≈0.09 会被排除）
            const circOut = computeRingCircularity(outPts, fcx, fcy, fitOut.r);
            const circIn = computeRingCircularity(inPts, fcx, fcy, fitIn.r);
            if (circOut.rmsRel > 0.058 || circOut.maxMinRatio > 1.22 || circOut.harm4Rel > 0.042) continue;
            if (circIn.rmsRel > 0.075 || circIn.harm4Rel > 0.055) continue;

            const score = Math.max(0, 1 - circOut.rmsRel * 10 - circOut.harm4Rel * 8);
            found.push({
                cx: fcx, cy: fcy, innerR, ringMidR, ringStrokeW,
                ringOutR: fitOut.r,
                maskR: fitOut.r + Math.max(2, ringStrokeW * 0.55),
                score
            });
        }
    }
    return found;
}

/* -------------------- 常规 QR 双通道方形 finder 检测 -------------------- */

export interface SquareFinderCandidate { cx: number; cy: number; size: number; weight: number; score: number; }

export function matchFinderRatio(counts: readonly number[]): boolean {
    let total = 0;
    for (let i = 0; i < 5; i++) { if (counts[i] <= 0) return false; total += counts[i]; }
    if (total < 7) return false;
    const unit = total / 7, tol = unit * 0.58;
    return (
        Math.abs(counts[0] - unit) < tol &&
        Math.abs(counts[1] - unit) < tol &&
        Math.abs(counts[2] - 3 * unit) < 3 * tol * 0.72 &&
        Math.abs(counts[3] - unit) < tol &&
        Math.abs(counts[4] - unit) < tol
    );
}

function crossCheckVerticalFinder(bin: Uint8Array, w: number, h: number, cx: number, startY: number, maxSingle: number, origTotal: number): { cy: number; size: number } | null {
    const ix = Math.round(cx), iy = Math.round(startY);
    if (ix < 0 || ix >= w || iy < 0 || iy >= h || !bin[iy * w + ix]) return null;
    const c = [0, 0, 0, 0, 0];
    let i = iy;
    while (i >= 0 && bin[i * w + ix]) { c[2]++; i--; }
    if (i < 0) return null;
    while (i >= 0 && !bin[i * w + ix] && c[1] <= maxSingle * 2) { c[1]++; i--; }
    if (i < 0 || c[1] > maxSingle * 2) return null;
    while (i >= 0 && bin[i * w + ix] && c[0] <= maxSingle * 2) { c[0]++; i--; }
    if (c[0] > maxSingle * 2) return null;
    i = iy + 1;
    while (i < h && bin[i * w + ix]) { c[2]++; i++; }
    if (i >= h) return null;
    while (i < h && !bin[i * w + ix] && c[3] <= maxSingle * 2) { c[3]++; i++; }
    if (i >= h || c[3] > maxSingle * 2) return null;
    while (i < h && bin[i * w + ix] && c[4] <= maxSingle * 2) { c[4]++; i++; }
    if (c[4] > maxSingle * 2) return null;
    const total = c[0] + c[1] + c[2] + c[3] + c[4];
    if (Math.abs(total - origTotal) > origTotal * 0.42) return null;
    if (!matchFinderRatio(c)) return null;
    return { cy: i - c[4] - c[3] - c[2] * 0.5, size: total };
}

function crossCheckHorizontalFinder(bin: Uint8Array, w: number, h: number, startX: number, cy: number, maxSingle: number, origTotal: number): { cx: number; size: number } | null {
    const ix = Math.round(startX), iy = Math.round(cy);
    if (ix < 0 || ix >= w || iy < 0 || iy >= h || !bin[iy * w + ix]) return null;
    const c = [0, 0, 0, 0, 0];
    let j = ix;
    while (j >= 0 && bin[iy * w + j]) { c[2]++; j--; }
    if (j < 0) return null;
    while (j >= 0 && !bin[iy * w + j] && c[1] <= maxSingle * 2) { c[1]++; j--; }
    if (j < 0 || c[1] > maxSingle * 2) return null;
    while (j >= 0 && bin[iy * w + j] && c[0] <= maxSingle * 2) { c[0]++; j--; }
    if (c[0] > maxSingle * 2) return null;
    j = ix + 1;
    while (j < w && bin[iy * w + j]) { c[2]++; j++; }
    if (j >= w) return null;
    while (j < w && !bin[iy * w + j] && c[3] <= maxSingle * 2) { c[3]++; j++; }
    if (j >= w || c[3] > maxSingle * 2) return null;
    while (j < w && bin[iy * w + j] && c[4] <= maxSingle * 2) { c[4]++; j++; }
    if (c[4] > maxSingle * 2) return null;
    const total = c[0] + c[1] + c[2] + c[3] + c[4];
    if (Math.abs(total - origTotal) > origTotal * 0.42) return null;
    if (!matchFinderRatio(c)) return null;
    return { cx: j - c[4] - c[3] - c[2] * 0.5, size: total };
}

/** 对角 45°/135° 探针：方形 finder 对角有墨（r≈0.56·size），圆形环对角是白的（r≤0.50·size） */
function verifySquareCorners(bin: Uint8Array, w: number, h: number, cx: number, cy: number, size: number): boolean {
    const rSq = size * 0.56, rEdge = size * 0.45;
    let cornerInk = 0, edgeInk = 0;
    for (let k = 0; k < 4; k++) {
        const angD = (k * 90 + 45) * Math.PI / 180;
        const dx = Math.round(cx + Math.cos(angD) * rSq), dy = Math.round(cy + Math.sin(angD) * rSq);
        if (dx >= 0 && dx < w && dy >= 0 && dy < h && bin[dy * w + dx]) cornerInk++;
        const angE = (k * 90) * Math.PI / 180;
        const ex = Math.round(cx + Math.cos(angE) * rEdge), ey = Math.round(cy + Math.sin(angE) * rEdge);
        if (ex >= 0 && ex < w && ey >= 0 && ey < h && bin[ey * w + ex]) edgeInk++;
    }
    return cornerInk >= 2 && edgeInk >= 2;
}

/** 双通道方形 finder 检测：Pass1 连通域 + 四角墨水验证；Pass2 ISO 18004 1:1:3:1:1 交叉扫描 + 对角验证 */
export function findSquareFinderCandidates(bin: Uint8Array, w: number, h: number): SquareFinderCandidate[] {
    const clusters: SquareFinderCandidate[] = [];
    const addCandidate = (cx: number, cy: number, size: number, score: number): void => {
        for (const cl of clusters) {
            if (Math.hypot(cl.cx - cx, cl.cy - cy) < Math.max(cl.size, size) * 0.45) {
                const totW = cl.weight + 1;
                cl.cx = (cl.cx * cl.weight + cx) / totW;
                cl.cy = (cl.cy * cl.weight + cy) / totW;
                cl.size = (cl.size * cl.weight + size) / totW;
                cl.weight = totW;
                cl.score = Math.max(cl.score, score);
                return;
            }
        }
        clusters.push({ cx, cy, size, weight: 1, score });
    };

    // Pass 1：连通域 7×7 方形定位环
    const visited = new Uint8Array(w * h);
    const stack: number[] = [];
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            const start = y * w + x;
            if (!bin[start] || visited[start]) continue;
            stack.length = 0; stack.push(start); visited[start] = 1;
            let minX = x, maxX = x, minY = y, maxY = y, area = 0;
            while (stack.length) {
                const idx = stack.pop()!, px = idx % w, py = (idx - px) / w;
                area++;
                if (px < minX) minX = px; if (px > maxX) maxX = px;
                if (py < minY) minY = py; if (py > maxY) maxY = py;
                if (px > 0 && bin[idx - 1] && !visited[idx - 1]) { visited[idx - 1] = 1; stack.push(idx - 1); }
                if (px < w - 1 && bin[idx + 1] && !visited[idx + 1]) { visited[idx + 1] = 1; stack.push(idx + 1); }
                if (py > 0 && bin[idx - w] && !visited[idx - w]) { visited[idx - w] = 1; stack.push(idx - w); }
                if (py < h - 1 && bin[idx + w] && !visited[idx + w]) { visited[idx + w] = 1; stack.push(idx + w); }
            }
            const bw = maxX - minX + 1, bh = maxY - minY + 1;
            if (bw < 14 || bh < 14 || bw > Math.min(w, h) * 0.48) continue;
            const aspect = bw / bh;
            if (aspect < 0.78 || aspect > 1.28) continue;
            const density = area / (bw * bh);
            if (density < 0.34 || density > 0.68) continue;
            const cOff = Math.max(1, Math.round(Math.min(bw, bh) * 0.08));
            const cornerHits =
                (bin[Math.min(h - 1, minY + cOff) * w + Math.min(w - 1, minX + cOff)] ? 1 : 0) +
                (bin[Math.min(h - 1, minY + cOff) * w + Math.max(0, maxX - cOff)] ? 1 : 0) +
                (bin[Math.max(0, maxY - cOff) * w + Math.min(w - 1, minX + cOff)] ? 1 : 0) +
                (bin[Math.max(0, maxY - cOff) * w + Math.max(0, maxX - cOff)] ? 1 : 0);
            if (cornerHits < 3) continue;
            const cx = (minX + maxX) * 0.5, cy = (minY + maxY) * 0.5;
            const rIn = Math.max(2, Math.floor(Math.min(bw, bh) * 0.16));
            let cHit = 0, cTot = 0;
            for (let dy = -rIn; dy <= rIn; dy++) for (let dx = -rIn; dx <= rIn; dx++) {
                const ix = Math.round(cx + dx), iy = Math.round(cy + dy);
                if (ix >= 0 && ix < w && iy >= 0 && iy < h) { cTot++; if (bin[iy * w + ix]) cHit++; }
            }
            if (!cTot || cHit / cTot < 0.72) continue;
            const rGap = Math.floor(Math.min(bw, bh) * 0.30);
            let gClear = 0, gTot = 0;
            for (let k = 0; k < 8; k++) {
                const ang = (k / 8) * Math.PI * 2;
                const gx = Math.round(cx + Math.cos(ang) * rGap), gy = Math.round(cy + Math.sin(ang) * rGap);
                if (gx >= 0 && gx < w && gy >= 0 && gy < h) { gTot++; if (!bin[gy * w + gx]) gClear++; }
            }
            if (!gTot || gClear / gTot < 0.68) continue;
            addCandidate(cx, cy, (bw + bh) * 0.5, 0.95);
        }
    }

    // Pass 2：ISO/IEC 18004 1:1:3:1:1 横纵交叉扫描（模块贴连或照片背景上同样有效）
    const step = Math.max(1, Math.min(3, Math.floor(h / 240)));
    for (let y = 2; y < h - 2; y += step) {
        const c = [0, 0, 0, 0, 0];
        let stateIdx = 0;
        for (let x = 0; x < w; x++) {
            const isDark = bin[y * w + x] === 1;
            if (isDark) {
                if ((stateIdx & 1) === 1) stateIdx++;
                c[stateIdx]++;
            } else {
                if ((stateIdx & 1) === 0) {
                    if (stateIdx === 4) {
                        if (matchFinderRatio(c)) {
                            const total = c[0] + c[1] + c[2] + c[3] + c[4];
                            if (total >= 14 && total <= Math.min(w, h) * 0.45) {
                                const cx0 = x - c[4] - c[3] - c[2] * 0.5;
                                const v = crossCheckVerticalFinder(bin, w, h, cx0, y, c[2], total);
                                if (v) {
                                    const hz = crossCheckHorizontalFinder(bin, w, h, cx0, v.cy, c[2], v.size);
                                    if (hz) {
                                        const avgSize = (v.size + hz.size) * 0.5;
                                        if (verifySquareCorners(bin, w, h, hz.cx, v.cy, avgSize)) addCandidate(hz.cx, v.cy, avgSize, 0.92);
                                    }
                                }
                            }
                            c[0] = c[2]; c[1] = c[3]; c[2] = c[4]; c[3] = 1; c[4] = 0; stateIdx = 3;
                        } else {
                            c[0] = c[2]; c[1] = c[3]; c[2] = c[4]; c[3] = 1; c[4] = 0; stateIdx = 3;
                        }
                    } else {
                        c[++stateIdx]++;
                    }
                } else {
                    c[stateIdx]++;
                }
            }
        }
    }
    return clusters.filter(cl => cl.size >= 14);
}

export interface DetectedCode { type: 'wxacode' | 'qr'; score: number; x: number; y: number; w: number; h: number; }

type FinderLike = { cx: number; cy: number; score?: number; size?: number; ringOutR?: number };

/** 把三个定位点（直角三胞胎）组合成码的包围盒：太阳码按圆外径外扩，常规码按直角边计算正方形 */
export function groupRightAngleTriplets(pts: readonly FinderLike[], isWxacode: boolean): DetectedCode[] {
    const boxes: DetectedCode[] = [];
    const sorted = pts.slice().sort((a, b) => (b.score || 0) - (a.score || 0));
    const used = new Uint8Array(sorted.length);
    for (let i = 0; i < sorted.length; i++) {
        if (used[i]) continue;
        for (let j = i + 1; j < sorted.length; j++) {
            if (used[j]) continue;
            for (let k = j + 1; k < sorted.length; k++) {
                if (used[k]) continue;
                const p = [sorted[i], sorted[j], sorted[k]];
                const sizes = p.map(a => a.size || (a.ringOutR || 0) * 2);
                const sMin = Math.min(...sizes), sMax = Math.max(...sizes);
                if (sMax / Math.max(1e-6, sMin) > 1.36) continue;
                const d01 = Math.hypot(p[0].cx - p[1].cx, p[0].cy - p[1].cy);
                const d12 = Math.hypot(p[1].cx - p[2].cx, p[1].cy - p[2].cy);
                const d02 = Math.hypot(p[0].cx - p[2].cx, p[0].cy - p[2].cy);
                const pairs = [
                    { corner: 0, a: 1, b: 2, da: d01, db: d02, dh: d12 },
                    { corner: 1, a: 0, b: 2, da: d01, db: d12, dh: d02 },
                    { corner: 2, a: 0, b: 1, da: d02, db: d12, dh: d01 }
                ].sort((x, y) => y.dh - x.dh)[0];
                const fAvg = sizes.reduce((a, b) => a + b, 0) / 3;
                if (pairs.da < fAvg * 1.6 || pairs.db < fAvg * 1.6) continue;
                if (pairs.da > fAvg * 12 || pairs.db > fAvg * 12) continue;
                const ratio = Math.max(pairs.da, pairs.db) / Math.max(1, Math.min(pairs.da, pairs.db));
                if (ratio > 1.24) continue;
                const C = p[pairs.corner], A = p[pairs.a], B = p[pairs.b];
                const v1x = A.cx - C.cx, v1y = A.cy - C.cy, v2x = B.cx - C.cx, v2y = B.cy - C.cy;
                const cosAng = Math.abs((v1x * v2x + v1y * v2y) / ((pairs.da * pairs.db) || 1));
                if (cosAng > 0.24) continue;
                used[i] = used[j] = used[k] = 1;
                const midX = (A.cx + B.cx) * 0.5, midY = (A.cy + B.cy) * 0.5;
                const leg = (pairs.da + pairs.db) * 0.5;
                const avgScore = ((p[0].score || 0.5) + (p[1].score || 0.5) + (p[2].score || 0.5)) / 3;
                if (isWxacode) {
                    const rAvg = ((p[0].ringOutR || 0) + (p[1].ringOutR || 0) + (p[2].ringOutR || 0)) / 3;
                    const estOuterR = pairs.dh * 0.5 + rAvg * 1.42;
                    boxes.push({
                        type: 'wxacode', score: avgScore,
                        x: midX - estOuterR * 1.06, y: midY - estOuterR * 1.06,
                        w: estOuterR * 2.12, h: estOuterR * 2.12
                    });
                } else {
                    const halfSpan = leg * 0.5 + fAvg * 0.5 + fAvg * 0.16;
                    boxes.push({
                        type: 'qr', score: avgScore + 0.05,
                        x: midX - halfSpan, y: midY - halfSpan,
                        w: halfSpan * 2, h: halfSpan * 2
                    });
                }
                break;
            }
            if (used[i]) break;
        }
    }
    return boxes;
}

export function mergeUniqueLocators<T extends FinderLike>(list: readonly T[], minDistFrac = 0.45): T[] {
    const merged: T[] = [];
    for (const item of list) {
        const sz = item.size || (item.ringOutR || 0) * 2 || 20;
        const dup = merged.find(m => {
            const msz = m.size || (m.ringOutR || 0) * 2 || 20;
            return Math.hypot(m.cx - item.cx, m.cy - item.cy) < Math.max(sz, msz) * minDistFrac;
        });
        if (!dup) merged.push(item);
        else if ((item.score || 0) > (dup.score || 0)) Object.assign(dup, item);
    }
    return merged;
}

/** 纯 JS 双线性降采样 RGBA（无 DOM 依赖，多码检测内部用于把超大图缩到 maxDim 以内） */
function downscaleRgba(data: ArrayLike<number>, w: number, h: number, dw: number, dh: number): Uint8ClampedArray {
    const out = new Uint8ClampedArray(dw * dh * 4);
    for (let y = 0; y < dh; y++) {
        const sy = Math.min(h - 1, Math.max(0, (y + 0.5) * h / dh - 0.5));
        const y0 = Math.floor(sy), y1 = Math.min(h - 1, y0 + 1), fy = sy - y0;
        for (let x = 0; x < dw; x++) {
            const sx = Math.min(w - 1, Math.max(0, (x + 0.5) * w / dw - 0.5));
            const x0 = Math.floor(sx), x1 = Math.min(w - 1, x0 + 1), fx = sx - x0;
            const i00 = (y0 * w + x0) * 4, i10 = (y0 * w + x1) * 4, i01 = (y1 * w + x0) * 4, i11 = (y1 * w + x1) * 4;
            const o = (y * dw + x) * 4;
            for (let c = 0; c < 4; c++) {
                const a = (data[i00 + c] ?? 255) * (1 - fx) + (data[i10 + c] ?? 255) * fx;
                const b = (data[i01 + c] ?? 255) * (1 - fx) + (data[i11 + c] ?? 255) * fx;
                out[o + c] = Math.round(a * (1 - fy) + b * fy);
            }
        }
    }
    return out;
}

/**
 * 在完整原图上同时检测所有常规二维码与太阳码（多码海报场景）：
 * 局部自适应阈值通道 + 全局颜色距离通道双路检测，按置信度去重后按阅读顺序（从上到下、从左到右）返回区域坐标。
 */
export function detectAllCodesPixels(
    data: ArrayLike<number>, width: number, height: number,
    opts?: { threshold?: number; invert?: boolean; maxDim?: number }
): DetectedCode[] {
    const fw = Math.max(1, Math.round(width)), fh = Math.max(1, Math.round(height));
    const maxDim = Math.max(256, opts?.maxDim ?? 1024);
    const s = Math.min(1, maxDim / Math.max(fw, fh));
    const dw = Math.max(1, Math.round(fw * s)), dh = Math.max(1, Math.round(fh * s));
    const scaled: ArrayLike<number> = s < 1 ? downscaleRgba(data, fw, fh, dw, dh) : data;

    const adapt = buildAdaptiveFieldAndBin(scaled, dw, dh);
    const info = analyzePixels(scaled, dw, dh, !!opts?.invert);
    const thresh = Math.max(0.01, Math.min(0.99, (opts?.threshold ?? 50) / 100));
    const globalBin = new Uint8Array(dw * dh);
    for (let i = 0; i < dw * dh; i++) globalBin[i] = info.field[i] >= thresh ? 1 : 0;

    const minRing = 14, maxRing = Math.min(dw, dh) * 0.28;
    const wxLocs = mergeUniqueLocators(
        findAllConcentricRingLocators(adapt.bin, adapt.field, dw, dh, 0.50, minRing, maxRing)
            .concat(findAllConcentricRingLocators(globalBin, info.field, dw, dh, thresh, minRing, maxRing))
    );
    const qrLocs = mergeUniqueLocators(
        findSquareFinderCandidates(adapt.bin, dw, dh)
            .concat(findSquareFinderCandidates(globalBin, dw, dh))
    );
    const wxBoxes = groupRightAngleTriplets(wxLocs, true);
    const qrBoxes = groupRightAngleTriplets(qrLocs, false);

    const all = qrBoxes.concat(wxBoxes).map(b => {
        const x0 = Math.max(0, Math.round(b.x / s)), y0 = Math.max(0, Math.round(b.y / s));
        const x1 = Math.min(fw, Math.round((b.x + b.w) / s)), y1 = Math.min(fh, Math.round((b.y + b.h) / s));
        return {
            type: b.type,
            score: b.score || 0.5,
            x: x0, y: y0,
            w: Math.max(10, x1 - x0),
            h: Math.max(10, y1 - y0)
        };
    }).sort((a, b) => b.score - a.score);

    const dedup: DetectedCode[] = [];
    for (const box of all) {
        const overlap = dedup.some(e => {
            const ix = Math.max(0, Math.min(e.x + e.w, box.x + box.w) - Math.max(e.x, box.x));
            const iy = Math.max(0, Math.min(e.y + e.h, box.y + box.h) - Math.max(e.y, box.y));
            return (ix * iy) / Math.min(e.w * e.h, box.w * box.h) > 0.45;
        });
        if (!overlap) dedup.push(box);
    }
    dedup.sort((a, b) => (Math.abs(a.y - b.y) > 40 ? a.y - b.y : a.x - b.x));
    return dedup;
}

/* -------------------- 太阳码：同心圆定位点与混合重建 -------------------- */

export function detectConcentricLocators(
    field: Float32Array, w: number, h: number, cx: number, cy: number, outerR: number, thresh: number
): LocatorInfo[] {
    const quadAngles = [-135, -45, 45, 135];
    const candidates: { score: number; x: number; y: number; rMid: number }[] = [];
    for (const deg of quadAngles) {
        const rad = (deg * Math.PI) / 180;
        let best = { score: -1, x: 0, y: 0, rMid: outerR * 0.155 };
        const step = Math.max(2, Math.round(outerR * 0.015));
        for (let da = -0.38; da <= 0.38; da += 0.035) {
            const ang = rad + da, ca = Math.cos(ang), sa = Math.sin(ang);
            for (let r = outerR * 0.54; r <= outerR * 0.85; r += step) {
                const x = cx + ca * r, y = cy + sa * r;
                if (sampleBilinear(field, w, h, x, y) < thresh) continue;
                let innerHit = 0;
                for (let k = 0; k < 8; k++) {
                    const ka = (k / 8) * Math.PI * 2;
                    if (sampleBilinear(field, w, h, x + Math.cos(ka) * outerR * 0.04, y + Math.sin(ka) * outerR * 0.04) >= thresh) innerHit++;
                }
                if (innerHit < 7) continue;
                let bestBandScore = -1, bestRingR = outerR * 0.155;
                for (let rr = outerR * 0.115; rr <= outerR * 0.21; rr += Math.max(1.2, outerR * 0.01)) {
                    const gapR = rr * 0.66;
                    let ringHit = 0, gapClear = 0;
                    for (let k = 0; k < 16; k++) {
                        const ka = (k / 16) * Math.PI * 2, kc = Math.cos(ka), ks = Math.sin(ka);
                        if (sampleBilinear(field, w, h, x + kc * rr, y + ks * rr) >= thresh) ringHit++;
                        if (sampleBilinear(field, w, h, x + kc * gapR, y + ks * gapR) < thresh) gapClear++;
                    }
                    const s = ringHit + gapClear;
                    if (s > bestBandScore) { bestBandScore = s; bestRingR = rr; }
                }
                const total = innerHit * 1.4 + bestBandScore;
                if (total > best.score) best = { score: total, x, y, rMid: bestRingR };
            }
        }
        if (best.score >= 35) candidates.push(best);
    }
    candidates.sort((a, b) => b.score - a.score);
    const top3 = candidates.slice(0, 3);
    const refined: LocatorInfo[] = [];
    for (const c of top3) {
        let lx = c.x, ly = c.y;
        let ringIn = c.rMid - outerR * 0.018, ringOut = c.rMid + outerR * 0.018, innerEdge = outerR * 0.072;
        for (let pass = 0; pass < 2; pass++) {
            const N = 36, rDots: number[] = [], rIns: number[] = [], rOuts: number[] = [], mxPts: number[] = [], myPts: number[] = [];
            const mids: ({ x: number; y: number } | null)[] = [];
            const scanMax = outerR * 0.26;
            for (let k = 0; k < N; k++) {
                const ka = (k / N) * Math.PI * 2, kc = Math.cos(ka), ks = Math.sin(ka);
                let rd = 0;
                for (let r = 0.5; r < outerR * 0.14; r += 0.35) {
                    if (sampleBilinear(field, w, h, lx + kc * r, ly + ks * r) < thresh) { rd = r; break; }
                }
                if (rd > 1) rDots.push(rd);
                let ri = -1, ro = -1;
                const startR = Math.max(rd * 1.25, outerR * 0.085);
                for (let r = startR; r <= scanMax; r += 0.35) {
                    const hit = sampleBilinear(field, w, h, lx + kc * r, ly + ks * r) >= thresh;
                    if (hit && ri === -1) ri = r;
                    else if (!hit && ri !== -1) { ro = r; break; }
                }
                if (ri > 0 && ro > ri && (ro - ri) < outerR * 0.095) {
                    rIns.push(ri); rOuts.push(ro);
                    const rm = (ri + ro) * 0.5;
                    mids.push({ x: lx + kc * rm, y: ly + ks * rm });
                } else mids.push(null);
            }
            const half = N / 2;
            for (let k = 0; k < half; k++) {
                const p1 = mids[k], p2 = mids[k + half];
                if (p1 && p2) { mxPts.push((p1.x + p2.x) * 0.5); myPts.push((p1.y + p2.y) * 0.5); }
            }
            if (mxPts.length >= 6) { lx = median(mxPts, lx); ly = median(myPts, ly); }
            innerEdge = median(rDots, innerEdge);
            ringIn = median(rIns, ringIn);
            ringOut = median(rOuts, ringOut);
        }
        refined.push({
            cx: lx, cy: ly, innerR: innerEdge,
            ringMidR: (ringIn + ringOut) * 0.5,
            ringStrokeW: Math.max(1.4, ringOut - ringIn),
            maskR: ringOut + Math.max(2, outerR * 0.018)
        });
    }
    if (refined.length >= 2) {
        const uInnerR = median(refined.map(l => l.innerR), refined[0].innerR);
        const uRingMidR = median(refined.map(l => l.ringMidR), refined[0].ringMidR);
        const uStrokeW = median(refined.map(l => l.ringStrokeW), refined[0].ringStrokeW);
        for (const l of refined) {
            l.innerR = uInnerR; l.ringMidR = uRingMidR; l.ringStrokeW = uStrokeW;
            l.maskR = uRingMidR + uStrokeW * 0.65 + Math.max(1.5, outerR * 0.015);
        }
    }
    return refined;
}

interface RawBlob {
    mx: number; my: number; area: number;
    urx: number; ury: number; utx: number; uty: number;
    rMin: number; rMax: number; tMin: number; tMax: number;
    rSpan: number; tSpan: number; tCenter: number;
    pixels: GridXY[];
}

export interface HybridRawResult {
    locators: LocatorInfo[];
    circles: { cx: number; cy: number; r: number }[];
    capsules: { cx: number; cy: number; r1: number; r2: number; len: number; angleDeg: number; urx: number; ury: number; utx: number; uty: number; tOffset: number }[];
    emblemPrimitives: QrPrimitive[];
    unitD: number;
}

/* -------------------- Marching Squares / Taubin / RDP / 贝塞尔拟合 -------------------- */

export function extractContours(field: Float32Array, w: number, h: number, level: number): GridXY[][] {
    const pw = w + 2, ph = h + 2, pad = new Float32Array(pw * ph);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) pad[(y + 1) * pw + x + 1] = field[y * w + x];
    const lerp = (a: number, b: number): number => Math.abs(b - a) < 1e-6 ? 0.5 : Math.max(0.01, Math.min(0.99, (level - a) / (b - a)));
    const stride = pw * 2, hK = (x: number, y: number): number => y * stride + x * 2, vK = (x: number, y: number): number => y * stride + x * 2 + 1;
    const adj = new Map<number, number[]>(), coords = new Map<number, GridXY>();
    const addSeg = (k1: number, x1: number, y1: number, k2: number, x2: number, y2: number): void => {
        if (!coords.has(k1)) coords.set(k1, [x1 - 1, y1 - 1]);
        if (!coords.has(k2)) coords.set(k2, [x2 - 1, y2 - 1]);
        let a1 = adj.get(k1); if (!a1) { a1 = []; adj.set(k1, a1); } a1.push(k2);
        let a2 = adj.get(k2); if (!a2) { a2 = []; adj.set(k2, a2); } a2.push(k1);
    };
    for (let y = 0; y < ph - 1; y++) {
        for (let x = 0; x < pw - 1; x++) {
            const tl = pad[y * pw + x], tr = pad[y * pw + x + 1];
            const br = pad[(y + 1) * pw + x + 1], bl = pad[(y + 1) * pw + x];
            const mask = (tl >= level ? 8 : 0) | (tr >= level ? 4 : 0) | (br >= level ? 2 : 0) | (bl >= level ? 1 : 0);
            if (mask === 0 || mask === 15) continue;
            const top = (): [number, number, number] => [hK(x, y), x + lerp(tl, tr), y];
            const right = (): [number, number, number] => [vK(x + 1, y), x + 1, y + lerp(tr, br)];
            const bottom = (): [number, number, number] => [hK(x, y + 1), x + lerp(bl, br), y + 1];
            const left = (): [number, number, number] => [vK(x, y), x, y + lerp(tl, bl)];
            const pair = (a: () => [number, number, number], b: () => [number, number, number]): void => {
                const p1 = a(), p2 = b(); addSeg(p1[0], p1[1], p1[2], p2[0], p2[1], p2[2]);
            };
            switch (mask) {
                case 1: pair(left, bottom); break; case 2: pair(bottom, right); break;
                case 3: pair(left, right); break; case 4: pair(top, right); break;
                case 5: if ((tl + tr + br + bl) * 0.25 >= level) { pair(left, top); pair(bottom, right); } else { pair(left, bottom); pair(top, right); } break;
                case 6: pair(top, bottom); break; case 7: pair(left, top); break;
                case 8: pair(left, top); break; case 9: pair(top, bottom); break;
                case 10: if ((tl + tr + br + bl) * 0.25 >= level) { pair(left, bottom); pair(top, right); } else { pair(left, top); pair(bottom, right); } break;
                case 11: pair(top, right); break; case 12: pair(left, right); break;
                case 13: pair(bottom, right); break; case 14: pair(left, bottom); break;
            }
        }
    }
    const visited = new Set<number>(), loops: GridXY[][] = [];
    for (const sk of adj.keys()) {
        if (visited.has(sk)) continue;
        const ring: GridXY[] = [];
        let curr = sk, prev = -1, g = 0;
        while (curr !== -1 && g < 120000) {
            g++; if (visited.has(curr) && curr === sk && ring.length > 2) break;
            visited.add(curr);
            const pt = coords.get(curr);
            if (pt) ring.push(pt);
            const nb = adj.get(curr) || [];
            let next = -1;
            for (let k = 0; k < nb.length; k++) if (nb[k] !== prev && !visited.has(nb[k])) { next = nb[k]; break; }
            if (next === -1 && nb.includes(sk) && prev !== sk && ring.length > 2) break;
            prev = curr; curr = next;
        }
        if (ring.length >= 4) loops.push(ring);
    }
    return loops;
}

export function taubinSmooth(pts: GridXY[], iters: number): GridXY[] {
    if (iters <= 0 || pts.length < 5) return pts.map(p => [p[0], p[1]]);
    const n = pts.length;
    let cur: GridXY[] = pts.map(p => [p[0], p[1]]);
    const tmp: GridXY[] = new Array(n);
    const pass = (src: GridXY[], dst: GridXY[], f: number): void => {
        for (let i = 0; i < n; i++) {
            const p = src[(i - 1 + n) % n], c = src[i], nx = src[(i + 1) % n];
            dst[i] = [c[0] + f * ((p[0] + nx[0]) * 0.5 - c[0]), c[1] + f * ((p[1] + nx[1]) * 0.5 - c[1])];
        }
    };
    for (let t = 0; t < iters; t++) { pass(cur, tmp, 0.5); pass(tmp, cur, -0.53); }
    return cur;
}

export function rdpSimplify(pts: GridXY[], eps: number): GridXY[] {
    if (eps <= 0.02 || pts.length <= 6) return pts;
    const e2 = eps * eps;
    const pd2 = (p: GridXY, a: GridXY, b: GridXY): number => {
        const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
        if (l2 < 1e-9) return (p[0] - a[0]) ** 2 + (p[1] - a[1]) ** 2;
        const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2));
        return (p[0] - (a[0] + t * dx)) ** 2 + (p[1] - (a[1] + t * dy)) ** 2;
    };
    const run = (arr: GridXY[]): GridXY[] => {
        const st: GridXY[] = [[0, arr.length - 1]], keep = new Uint8Array(arr.length);
        keep[0] = 1; keep[arr.length - 1] = 1;
        while (st.length) {
            const seg = st.pop()!, s = seg[0], e = seg[1];
            if (e - s <= 1) continue;
            let mx = 0, idx = -1;
            for (let i = s + 1; i < e; i++) { const d = pd2(arr[i], arr[s], arr[e]); if (d > mx) { mx = d; idx = i; } }
            if (mx > e2 && idx !== -1) { keep[idx] = 1; st.push([s, idx], [idx, e]); }
        }
        const out: GridXY[] = [];
        for (let i = 0; i < arr.length; i++) if (keep[i]) out.push(arr[i]);
        return out;
    };
    let far = 0, mx = -1;
    for (let i = 1; i < pts.length; i++) { const d = (pts[i][0] - pts[0][0]) ** 2 + (pts[i][1] - pts[0][1]) ** 2; if (d > mx) { mx = d; far = i; } }
    const p1 = run(pts.slice(0, far + 1)), p2 = run(pts.slice(far).concat([pts[0]]));
    return p1.slice(0, -1).concat(p2.slice(0, -1));
}

/** 将闭合折线点集转换为 Catmull-Rom 三次贝塞尔节点（绝对坐标），与原 0.165 系数公式精确等价 */
export function ringToSmoothNodes(pts: GridXY[], scale: number, ox: number, oy: number): QrPathNode[] {
    const n = pts.length;
    if (n < 3) return [];
    return pts.map((pt, i) => {
        const p0 = pts[(i - 1 + n) % n], p2 = pts[(i + 1) % n];
        const tx = pt[0] * scale + ox, ty = pt[1] * scale + oy;
        const dx = (p2[0] - p0[0]) * scale * 0.165, dy = (p2[1] - p0[1]) * scale * 0.165;
        return { x: tx, y: ty, ix: tx - dx, iy: ty - dy, ox: tx + dx, oy: ty + dy };
    });
}

export function traceBlobSubfieldRings(
    field: Float32Array, w: number, h: number, pixels: GridXY[], level: number, scale: number, ox: number, oy: number
): QrPathNode[][][] {
    if (!pixels.length) return [];
    let minX = w, minY = h, maxX = 0, maxY = 0;
    for (const [x, y] of pixels) {
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;
    }
    const pad = 2;
    minX = Math.max(0, minX - pad); minY = Math.max(0, minY - pad);
    maxX = Math.min(w - 1, maxX + pad); maxY = Math.min(h - 1, maxY + pad);
    const sw = maxX - minX + 1, sh = maxY - minY + 1;
    const subField = new Float32Array(sw * sh);
    for (let sy = 0; sy < sh; sy++) for (let sx = 0; sx < sw; sx++) subField[sy * sw + sx] = field[(minY + sy) * w + (minX + sx)];
    const keep = new Uint8Array(sw * sh);
    for (const [px, py] of pixels) {
        const sx = px - minX, sy = py - minY;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
            const nx = sx + dx, ny = sy + dy;
            if (nx >= 0 && nx < sw && ny >= 0 && ny < sh) keep[ny * sw + nx] = 1;
        }
    }
    for (let i = 0; i < subField.length; i++) if (!keep[i]) subField[i] = 0;
    const loops = extractContours(subField, sw, sh, level);
    const out: QrPathNode[][] = [];
    for (const lp of loops) {
        const area = Math.abs(signedAreaXY(lp) * 0.5);
        if (area < 2) continue;
        const smoothed = rdpSimplify(taubinSmooth(lp, 4), 0.35);
        if (smoothed.length >= 3) out.push(ringToSmoothNodes(smoothed, scale, ox + minX * scale, oy + minY * scale));
    }
    return groupContourRings(out);
}

function signedAreaXY(pts: readonly GridXY[]): number {
    let a = 0;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) a += pts[j][0] * pts[i][1] - pts[i][0] * pts[j][1];
    return a;
}

function nodeArea(ring: readonly QrPathNode[]): number {
    let a = 0;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) a += ring[j].x * ring[i].y - ring[i].x * ring[j].y;
    return Math.abs(a / 2);
}

function nodeInRing(px: number, py: number, ring: readonly QrPathNode[]): boolean {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const xi = ring[i].x, yi = ring[i].y, xj = ring[j].x, yj = ring[j].y;
        if ((yi > py) !== (yj > py) && px < (xj - xi) * (py - yi) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
}

/** 按几何嵌套深度把多环配对为「外环 + 其直接孔洞」的独立组（不依赖环绕向） */
export function groupContourRings(rings: QrPathNode[][]): QrPathNode[][][] {
    const valid = rings.filter(r => r.length >= 3);
    if (!valid.length) return [];
    const depth = new Array<number>(valid.length).fill(0);
    const parent = new Array<number>(valid.length).fill(-1);
    const areas = valid.map(nodeArea);
    for (let i = 0; i < valid.length; i++) {
        let bestArea = Infinity;
        for (let j = 0; j < valid.length; j++) {
            if (i === j || areas[j] <= areas[i]) continue;
            if (nodeInRing(valid[i][0].x, valid[i][0].y, valid[j])) {
                depth[i]++;
                if (areas[j] < bestArea) { bestArea = areas[j]; parent[i] = j; }
            }
        }
    }
    const groups: { root: number; rings: QrPathNode[][] }[] = [];
    const groupIndexByRoot = new Map<number, number>();
    valid.forEach((r, i) => {
        if (depth[i] % 2 === 0) { groupIndexByRoot.set(i, groups.length); groups.push({ root: i, rings: [r] }); }
    });
    valid.forEach((r, i) => {
        if (depth[i] % 2 === 1) {
            const gi = parent[i] >= 0 ? groupIndexByRoot.get(parent[i]) : undefined;
            if (gi !== undefined) groups[gi].rings.push(r);
            else groups.push({ root: i, rings: [r] });
        }
    });
    return groups.map(g => g.rings);
}

function traceMaskedContourRings(field: Float32Array, w: number, h: number, thresh: number, minArea: number, taubin: number, simplify: number, scale: number, offX: number, offY: number): QrPathNode[][] {
    const loops = extractContours(field, w, h, thresh);
    const rings: QrPathNode[][] = [];
    for (const lp of loops) {
        if (Math.abs(signedAreaXY(lp) * 0.5) < minArea) continue;
        const pts = rdpSimplify(taubinSmooth(lp, taubin), simplify);
        if (pts.length >= 3) rings.push(ringToSmoothNodes(pts, scale, offX, offY));
    }
    return rings;
}

function runHybridRaw(info: QrImageInfo, opts: QrVectorizeOptions, thresh: number, scale: number, offX: number, offY: number): HybridRawResult {
    const { w, h, field, cx, cy, outerR } = info;
    const bin = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) bin[i] = field[i] >= thresh ? 1 : 0;

    // 新版：连通域 + Kåsa 最小二乘圆拟合 + 圆度谐波严格判别（兼容真图小圆点大间隙太阳码与经典大圆点太阳码）
    let locators: LocatorInfo[] = opts.detectLocators
        ? findAllConcentricRingLocators(bin, field, w, h, thresh, Math.max(18, outerR * 0.14), outerR * 0.52).slice(0, 3)
        : [];
    if (opts.detectLocators && !locators.length) {
        // 兼容兜底：极特殊图像回退射线法定位
        locators = detectConcentricLocators(field, w, h, cx, cy, outerR, thresh).slice(0, 3);
    }
    if (locators.length >= 2) {
        const med = (fn: (l: LocatorInfo) => number): number => {
            const s = locators.map(fn).sort((a, b) => a - b);
            return s[Math.floor(s.length / 2)];
        };
        const uInnerR = med(l => l.innerR), uRingMidR = med(l => l.ringMidR), uStrokeW = med(l => l.ringStrokeW);
        for (const l of locators) {
            l.innerR = uInnerR; l.ringMidR = uRingMidR; l.ringStrokeW = uStrokeW;
            l.maskR = uRingMidR + uStrokeW * 0.65 + Math.max(2, outerR * 0.015);
        }
    }
    const logoClearR = opts.logoMode === 'none' ? 0 : outerR * 2 * (opts.logoRadiusPct / 100);

    const masked = new Uint8Array(bin);
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            if (logoClearR > 0 && Math.hypot(x - cx, y - cy) <= logoClearR) { masked[y * w + x] = 0; continue; }
            for (let k = 0; k < locators.length; k++) {
                const l = locators[k];
                if (Math.hypot(x - l.cx, y - l.cy) <= l.maskR) { masked[y * w + x] = 0; break; }
            }
        }
    }

    const visited = new Uint8Array(w * h), rawBlobs: RawBlob[] = [], stack: number[] = [];
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            const start = y * w + x;
            if (!masked[start] || visited[start]) continue;
            stack.length = 0; stack.push(start); visited[start] = 1;
            const pxList: GridXY[] = [];
            let sumX = 0, sumY = 0;
            while (stack.length) {
                const idx = stack.pop()!, px = idx % w, py = (idx - px) / w;
                pxList.push([px, py]); sumX += px; sumY += py;
                if (px > 0 && masked[idx - 1] && !visited[idx - 1]) { visited[idx - 1] = 1; stack.push(idx - 1); }
                if (px < w - 1 && masked[idx + 1] && !visited[idx + 1]) { visited[idx + 1] = 1; stack.push(idx + 1); }
                if (py > 0 && masked[idx - w] && !visited[idx - w]) { visited[idx - w] = 1; stack.push(idx - w); }
                if (py < h - 1 && masked[idx + w] && !visited[idx + w]) { visited[idx + w] = 1; stack.push(idx + w); }
            }
            if (pxList.length < 4) continue;
            const mx = sumX / pxList.length, my = sumY / pxList.length;
            const dm = Math.hypot(mx - cx, my - cy) || 1;
            const urx = (mx - cx) / dm, ury = (my - cy) / dm, utx = -ury, uty = urx;
            let rMin = Infinity, rMax = -Infinity, tMin = Infinity, tMax = -Infinity;
            for (const [px, py] of pxList) {
                const dx = px - cx, dy = py - cy;
                const rp = dx * urx + dy * ury, tp = dx * utx + dy * uty;
                if (rp < rMin) rMin = rp; if (rp > rMax) rMax = rp;
                if (tp < tMin) tMin = tp; if (tp > tMax) tMax = tp;
            }
            rawBlobs.push({ mx, my, area: pxList.length, urx, ury, utx, uty, rMin, rMax, tMin, tMax, rSpan: rMax - rMin + 1, tSpan: tMax - tMin + 1, tCenter: (tMin + tMax) * 0.5, pixels: pxList });
        }
    }

    const widths = rawBlobs.filter(b => b.tSpan >= 2.5 && b.tSpan < outerR * 0.085).map(b => b.tSpan).sort((a, b) => a - b);
    const rawUnitD = widths.length ? widths[Math.floor(widths.length * 0.38)] : Math.max(4, outerR * 0.03);
    const unitD = Math.max(2, rawUnitD * opts.unitScale), unitR = unitD / 2;

    const circles: HybridRawResult['circles'] = [], capsules: HybridRawResult['capsules'] = [], emblemPrimitives: QrPrimitive[] = [];
    const emitFromSeg = (urx: number, ury: number, rStart: number, rEnd: number, tOffset: number): void => {
        const len = rEnd - rStart + 1;
        if (len < unitD * 0.45) return;
        const rMid = (rStart + rEnd) * 0.5;
        const qx = cx + urx * rMid + (-ury) * tOffset, qy = cy + ury * rMid + urx * tOffset;
        if (len <= unitD * 1.32) circles.push({ cx: qx, cy: qy, r: unitR });
        else capsules.push({ cx: qx, cy: qy, r1: rStart + unitR, r2: rEnd - unitR, len, angleDeg: (Math.atan2(ury, urx) * 180) / Math.PI, urx, ury, utx: -ury, uty: urx, tOffset });
    };

    for (const b of rawBlobs) {
        if (b.area < Math.max(4, unitD * unitD * 0.2)) continue;
        const fillDensity = b.area / (b.rSpan * b.tSpan);
        const isNonRadialEmblem = opts.preserveEmblem && ((b.tSpan > rawUnitD * 1.75 && fillDensity < 0.72) || b.tSpan > rawUnitD * 2.8);
        if (isNonRadialEmblem) {
            // 1) 官方小程序圆形徽章 + 参数化 S 曲线真镂空（polygon-clipping evenodd 复合路径）
            const badge = fitMiniProgramOuterBadge(field, w, h, b.pixels, thresh, scale, offX, offY, opts.color, opts.badgeStrokeScale);
            if (badge) { emblemPrimitives.push(badge.primitive); continue; }
            // 2) 独立弯曲胶囊（C 字弧 / S 曲线）：骨架 + 距离变换 + 圆弧/三次贝塞尔开放描边
            let ex0 = w, ey0 = h, ex1 = 0, ey1 = 0;
            for (const [px, py] of b.pixels) {
                if (px < ex0) ex0 = px; if (px > ex1) ex1 = px;
                if (py < ey0) ey0 = py; if (py > ey1) ey1 = py;
            }
            const ebw = ex1 - ex0 + 1, ebh = ey1 - ey0 + 1;
            const ebin = new Uint8Array(ebw * ebh);
            for (const [px, py] of b.pixels) ebin[(py - ey0) * ebw + (px - ex0)] = 1;
            const cap = fitCurvedCapsuleNodes(ebin, ebw, ebh, ex0, ey0, scale, offX, offY);
            if (cap) {
                emblemPrimitives.push({ kind: 'strokePath', nodes: cap.nodes, strokeWidth: cap.strokeWidth, color: opts.color, ...(cap.arc ? { arc: cap.arc } : {}) });
                continue;
            }
            // 3) 轮廓兜底：Marching Squares + Taubin + RDP + 三次贝塞尔闭合路径
            const rings = traceBlobSubfieldRings(field, w, h, b.pixels, thresh, scale, offX, offY);
            for (const group of rings) emblemPrimitives.push({ kind: 'path', rings: group, fill: opts.color });
            continue;
        }
        if (b.tSpan <= rawUnitD * 1.75) {
            emitFromSeg(b.urx, b.ury, b.rMin, b.rMax, b.tCenter);
        } else {
            const numTracks = Math.max(2, Math.round(b.tSpan / rawUnitD)), trackW = b.tSpan / numTracks;
            for (let ti = 0; ti < numTracks; ti++) {
                const tLo = b.tMin + ti * trackW, tHi = tLo + trackW, tMid = (tLo + tHi) * 0.5, rVals: number[] = [];
                for (const [px, py] of b.pixels) {
                    const dx = px - cx, dy = py - cy, tp = dx * b.utx + dy * b.uty;
                    if (tp >= tLo && tp < tHi) rVals.push(dx * b.urx + dy * b.ury);
                }
                if (rVals.length < 3) continue;
                rVals.sort((a, b2) => a - b2);
                let s0 = rVals[0], sp = rVals[0];
                for (let i = 1; i < rVals.length; i++) {
                    if (rVals[i] - sp > Math.max(2.2, unitD * 0.45)) { emitFromSeg(b.urx, b.ury, s0, sp, tMid); s0 = rVals[i]; }
                    sp = rVals[i];
                }
                emitFromSeg(b.urx, b.ury, s0, sp, tMid);
            }
        }
    }
    return { locators, circles, capsules, emblemPrimitives, unitD };
}

/* =========================================================================
 * 新版算法：骨架细化 / 距离变换 / 弯曲胶囊 / 圆弧转三次贝塞尔 / S 曲线徽章 / 纯矢量中心 Logo
 * ========================================================================= */

/** Zhang-Suen 细化：把二值连通域细化为中心线骨架 */
export function zhangSuenThin(src: Uint8Array, w: number, h: number): Uint8Array {
    const img = new Uint8Array(src);
    const del = new Uint8Array(w * h);
    let changed = true, iter = 0;
    while (changed && iter < 48) {
        changed = false; iter++;
        for (let pass = 0; pass < 2; pass++) {
            let delCount = 0;
            for (let y = 1; y < h - 1; y++) {
                for (let x = 1; x < w - 1; x++) {
                    const i = y * w + x;
                    if (!img[i]) continue;
                    const p2 = img[i - w], p3 = img[i - w + 1], p4 = img[i + 1], p5 = img[i + w + 1];
                    const p6 = img[i + w], p7 = img[i + w - 1], p8 = img[i - 1], p9 = img[i - w - 1];
                    const B = p2 + p3 + p4 + p5 + p6 + p7 + p8 + p9;
                    if (B < 2 || B > 6) continue;
                    const A =
                        (!p2 && p3 ? 1 : 0) + (!p3 && p4 ? 1 : 0) + (!p4 && p5 ? 1 : 0) + (!p5 && p6 ? 1 : 0) +
                        (!p6 && p7 ? 1 : 0) + (!p7 && p8 ? 1 : 0) + (!p8 && p9 ? 1 : 0) + (!p9 && p2 ? 1 : 0);
                    if (A !== 1) continue;
                    if (pass === 0) {
                        if (p2 * p4 * p6 !== 0) continue;
                        if (p4 * p6 * p8 !== 0) continue;
                    } else {
                        if (p2 * p4 * p8 !== 0) continue;
                        if (p2 * p6 * p8 !== 0) continue;
                    }
                    del[i] = 1; delCount++;
                }
            }
            if (delCount > 0) {
                changed = true;
                for (let i = 0; i < w * h; i++) if (del[i]) { img[i] = 0; del[i] = 0; }
            }
        }
    }
    return img;
}

/** 欧氏距离变换（两遍 chamfer 近似）：用于估计弯曲胶囊的均匀线宽 */
export function computeDistanceTransform(bin: Uint8Array, w: number, h: number): Float32Array {
    const INF = 1e6;
    const dt = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) dt[i] = bin[i] ? INF : 0;
    const s2 = Math.SQRT2;
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            const i = y * w + x;
            if (!dt[i]) continue;
            let v = dt[i];
            if (x > 0) v = Math.min(v, dt[i - 1] + 1);
            if (y > 0) v = Math.min(v, dt[i - w] + 1);
            if (x > 0 && y > 0) v = Math.min(v, dt[i - w - 1] + s2);
            if (x < w - 1 && y > 0) v = Math.min(v, dt[i - w + 1] + s2);
            dt[i] = v;
        }
    }
    for (let y = h - 1; y >= 0; y--) {
        for (let x = w - 1; x >= 0; x--) {
            const i = y * w + x;
            if (!dt[i]) continue;
            let v = dt[i];
            if (x < w - 1) v = Math.min(v, dt[i + 1] + 1);
            if (y < h - 1) v = Math.min(v, dt[i + w] + 1);
            if (x < w - 1 && y < h - 1) v = Math.min(v, dt[i + w + 1] + s2);
            if (x > 0 && y < h - 1) v = Math.min(v, dt[i + w - 1] + s2);
            dt[i] = v;
        }
    }
    return dt;
}

/** 沿骨架提取最长有序中心线（双 BFS 直径法；高度分叉的复杂图形返回 null 交给轮廓兜底） */
export function traceSkeletonOrderedPath(skel: Uint8Array, w: number, h: number): GridXY[] | null {
    const pts: GridXY[] = [];
    const idxMap = new Int32Array(w * h).fill(-1);
    for (let y = 1; y < h - 1; y++) {
        for (let x = 1; x < w - 1; x++) {
            const i = y * w + x;
            if (skel[i]) { idxMap[i] = pts.length; pts.push([x, y]); }
        }
    }
    if (pts.length < 4) return null;
    const neighbors = (pIdx: number): number[] => {
        const [x, y] = pts[pIdx];
        const out: number[] = [];
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
            if (!dx && !dy) continue;
            const ni = idxMap[(y + dy) * w + (x + dx)];
            if (ni >= 0) out.push(ni);
        }
        return out;
    };
    const endpoints: number[] = [];
    let maxDeg = 0;
    for (let i = 0; i < pts.length; i++) {
        const d = neighbors(i).length;
        if (d === 1) endpoints.push(i);
        if (d > maxDeg) maxDeg = d;
    }
    if (maxDeg > 4 || endpoints.length > 4) return null;
    const start = endpoints.length > 0 ? endpoints[0] : 0;
    const bfs = (src: number): { path: GridXY[]; coverage: number } => {
        const dist = new Int32Array(pts.length).fill(-1);
        const prev = new Int32Array(pts.length).fill(-1);
        const q: number[] = [src]; dist[src] = 0;
        let far = src;
        for (let head = 0; head < q.length; head++) {
            const u = q[head];
            if (dist[u] > dist[far]) far = u;
            for (const v of neighbors(u)) {
                if (dist[v] === -1) { dist[v] = dist[u] + 1; prev[v] = u; q.push(v); }
            }
        }
        const path: GridXY[] = [];
        for (let cur = far; cur !== -1; cur = prev[cur]) path.push(pts[cur]);
        return { path, coverage: path.length / pts.length };
    };
    const first = bfs(start);
    const firstFarIdx = first.path.length ? pts.findIndex(p => p[0] === first.path[0][0] && p[1] === first.path[0][1]) : -1;
    const best = endpoints.length > 0 ? bfs(firstFarIdx >= 0 ? firstFarIdx : start) : first;
    const actual = best.path.length >= first.path.length ? best : first;
    if (actual.path.length < 4 || actual.coverage < 0.72) return null;
    return actual.path;
}

/** 开放折线 Taubin 平滑（端点固定） */
export function smoothOpenPolyline(pts: readonly GridXY[], iters = 6): GridXY[] {
    if (pts.length < 4) return pts.map(p => [p[0], p[1]]);
    let cur: GridXY[] = pts.map(p => [p[0], p[1]]);
    for (let it = 0; it < iters; it++) {
        for (const lambda of [0.5, -0.52]) {
            const next: GridXY[] = cur.map(p => [p[0], p[1]]);
            for (let i = 1; i < cur.length - 1; i++) {
                next[i][0] = cur[i][0] + lambda * (0.5 * (cur[i - 1][0] + cur[i + 1][0]) - cur[i][0]);
                next[i][1] = cur[i][1] + lambda * (0.5 * (cur[i - 1][1] + cur[i + 1][1]) - cur[i][1]);
            }
            cur = next;
        }
    }
    return cur;
}

/** 开放折线 → 三次贝塞尔节点链（Catmull-Rom 1/6 控制柄，端点自然收束） */
export function openPolylineToCubicNodes(pts: readonly GridXY[], scale: number, ox: number, oy: number): QrPathNode[] {
    const n = pts.length;
    if (n < 2) return [];
    const P: GridXY[] = pts.map(p => [p[0] * scale + ox, p[1] * scale + oy]);
    const nodes: QrPathNode[] = [];
    for (let i = 0; i < n; i++) {
        const p0 = P[Math.max(0, i - 1)], p1 = P[i], p2 = P[Math.min(n - 1, i + 1)];
        const tx = (p2[0] - p0[0]) / 6, ty = (p2[1] - p0[1]) / 6;
        nodes.push({
            x: p1[0], y: p1[1],
            ix: i === 0 ? p1[0] : p1[0] - tx, iy: i === 0 ? p1[1] : p1[1] - ty,
            ox: i === n - 1 ? p1[0] : p1[0] + tx, oy: i === n - 1 ? p1[1] : p1[1] + ty
        });
    }
    return nodes;
}

/**
 * 精确圆弧 → 三次贝塞尔节点链：每段 ≤ 90°，控制柄长度 κ·r = (4/3)·tan(θ/4)·r。
 * 供 C 字弧弯曲胶囊与 S 曲线徽章共用，保证原生 curve 与 SVG / PNG / PDF 完全一致。
 */
export function arcToCubicNodes(cx: number, cy: number, r: number, a0: number, sweep: number): QrPathNode[] {
    if (r <= 0 || Math.abs(sweep) < 1e-6) return [];
    const segs = Math.max(1, Math.ceil(Math.abs(sweep) / (Math.PI / 2) - 1e-9));
    const theta = sweep / segs;
    const k = (4 / 3) * Math.tan(theta / 4);
    const nodes: QrPathNode[] = [];
    for (let i = 0; i <= segs; i++) {
        const a = a0 + theta * i;
        const px = cx + r * Math.cos(a), py = cy + r * Math.sin(a);
        const tx = -Math.sin(a), ty = Math.cos(a);
        nodes.push({
            x: px, y: py,
            ix: px - k * r * tx, iy: py - k * r * ty,
            ox: px + k * r * tx, oy: py + k * r * ty
        });
    }
    nodes[0].ix = nodes[0].x; nodes[0].iy = nodes[0].y;
    const last = nodes[nodes.length - 1];
    last.ox = last.x; last.oy = last.y;
    return nodes;
}

const mapPathNode = (n: QrPathNode, scale: number, offX: number, offY: number): QrPathNode => ({
    x: n.x * scale + offX, y: n.y * scale + offY,
    ...(n.ix !== undefined ? { ix: n.ix * scale + offX } : {}),
    ...(n.iy !== undefined ? { iy: n.iy * scale + offY } : {}),
    ...(n.ox !== undefined ? { ox: n.ox * scale + offX } : {}),
    ...(n.oy !== undefined ? { oy: n.oy * scale + offY } : {})
});

/**
 * 官方小程序 S 曲线中心线（两段 C¹ 连续圆弧 + 直线脊线，圆头描边）：
 * 局部坐标先镜像再旋转平移，输出输出坐标系下的开放三次贝塞尔节点链。
 */
export function buildWeChatSNodes(cx: number, cy: number, rArc: number, halfSpine: number, angleRad: number, sweepDeg: number, mirrorX: boolean): QrPathNode[] {
    const rad = sweepDeg * Math.PI / 180;
    // 上弧：圆心 (rArc, -halfSpine)，角度从 π+rad 回到 π（终点落在脊线上端）
    const upper = arcToCubicNodes(rArc, -halfSpine, rArc, Math.PI + rad, -rad);
    // 下弧：圆心 (-rArc, +halfSpine)，角度从 0 扫到 rad（起点落在脊线下端）
    const lower = arcToCubicNodes(-rArc, halfSpine, rArc, 0, rad);
    if (!upper.length || !lower.length) return [];
    const joinTop = upper[upper.length - 1];
    joinTop.ox = joinTop.x; joinTop.oy = joinTop.y; // 脊线直段起点：出柄贴锚点
    const joinBottom = lower[0];
    joinBottom.ix = joinBottom.x; joinBottom.iy = joinBottom.y; // 脊线直段终点：入柄贴锚点
    const local = upper.concat(lower);
    const ca = Math.cos(angleRad), sa = Math.sin(angleRad), sxSign = mirrorX ? -1 : 1;
    const mapPt = (x: number, y: number): [number, number] => {
        const mx = x * sxSign;
        return [cx + mx * ca - y * sa, cy + mx * sa + y * ca];
    };
    return local.map(n => {
        const [x, y] = mapPt(n.x, n.y);
        const out: QrPathNode = { x, y };
        if (n.ix !== undefined && n.iy !== undefined) { const [ix, iy] = mapPt(n.ix, n.iy); out.ix = ix; out.iy = iy; }
        if (n.ox !== undefined && n.oy !== undefined) { const [ox, oy] = mapPt(n.ox, n.oy); out.ox = ox; out.oy = oy; }
        return out;
    });
}

/** 参数化 S 曲线与真实白色镂空掩码的二值 IoU 评分 */
export function scoreWeChatSMask(
    holeBin: Uint8Array, bw: number, bh: number,
    lcx: number, lcy: number, rArc: number, halfSpine: number, strokeR: number,
    angleRad: number, sweepDeg: number, mirrorX: boolean
): number {
    const ca = Math.cos(angleRad), sa = Math.sin(angleRad);
    const sxSign = mirrorX ? -1 : 1;
    const rad = sweepDeg * Math.PI / 180;
    const endAngU = Math.PI + rad, endAngL = rad;
    const step = Math.max(1, Math.floor(Math.min(bw, bh) / 28));
    let inter = 0, union = 0;
    for (let y = 0; y < bh; y += step) {
        const dy = y - lcy;
        for (let x = 0; x < bw; x += step) {
            const dx = x - lcx;
            const isMask = holeBin[y * bw + x] === 1;
            const lx = (dx * ca + dy * sa) * sxSign;
            const ly = -dx * sa + dy * ca;
            const cly = Math.max(-halfSpine, Math.min(halfSpine, ly));
            let minD = Math.hypot(lx, ly - cly);
            const udx = lx - rArc, udy = ly + halfSpine;
            let uRel = Math.atan2(udy, udx) - Math.PI;
            while (uRel < 0) uRel += Math.PI * 2;
            while (uRel >= Math.PI * 2) uRel -= Math.PI * 2;
            if (uRel <= rad) minD = Math.min(minD, Math.abs(Math.hypot(udx, udy) - rArc));
            else minD = Math.min(minD, Math.hypot(udx + rArc, udy), Math.hypot(udx - rArc * Math.cos(endAngU), udy - rArc * Math.sin(endAngU)));
            const ldx = lx + rArc, ldy = ly - halfSpine;
            let lRel = Math.atan2(ldy, ldx);
            while (lRel < 0) lRel += Math.PI * 2;
            while (lRel >= Math.PI * 2) lRel -= Math.PI * 2;
            if (lRel <= rad) minD = Math.min(minD, Math.abs(Math.hypot(ldx, ldy) - rArc));
            else minD = Math.min(minD, Math.hypot(ldx - rArc, ldy), Math.hypot(ldx - rArc * Math.cos(endAngL), ldy - rArc * Math.sin(endAngL)));
            const isShape = minD <= strokeR;
            if (isMask && isShape) inter++;
            if (isMask || isShape) union++;
        }
    }
    return union > 0 ? inter / union : 0;
}

export interface CurvedCapsuleResult {
    nodes: QrPathNode[];
    strokeWidth: number;
    /** 数学圆弧拟合成功时附带圆弧参数（输出坐标系），否则为平滑三次贝塞尔描边 */
    arc?: { cx: number; cy: number; r: number; a0: number; sweep: number };
}

/** 把均匀线宽二值连通域拟合为弯曲胶囊：优先数学圆弧（转三次贝塞尔节点），否则 Taubin + RDP + Catmull-Rom 三次贝塞尔 */
export function fitCurvedCapsuleNodes(
    bin: Uint8Array, bw: number, bh: number, originX: number, originY: number,
    scale: number, offX: number, offY: number
): CurvedCapsuleResult | null {
    const pad = 2, pw = bw + pad * 2, ph = bh + pad * 2;
    const pbin = new Uint8Array(pw * ph);
    for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) pbin[(y + pad) * pw + (x + pad)] = bin[y * bw + x];
    const dt = computeDistanceTransform(pbin, pw, ph);
    const skel = zhangSuenThin(pbin, pw, ph);
    const path = traceSkeletonOrderedPath(skel, pw, ph);
    if (!path) return null;
    const radii = path.map(([x, y]) => dt[y * pw + x]).filter(r => r > 0.5).sort((a, b) => a - b);
    if (radii.length < 3) return null;
    const medR = radii[Math.floor(radii.length / 2)];
    const p20 = radii[Math.floor(radii.length * 0.2)], p80 = radii[Math.floor(radii.length * 0.8)];
    if (medR < 1.2 || (p80 - p20) / Math.max(1, medR) > 0.58) return null;
    const worldPts: GridXY[] = path.map(([x, y]) => [x - pad + originX, y - pad + originY]);
    const smoothPts = smoothOpenPolyline(worldPts, 6);
    const strokeW = Math.max(1.2, medR * 2 * scale * 0.96);
    const fitPts = smoothPts.map(p => ({ x: p[0], y: p[1] }));
    const circ = fitCircleLeastSquares(fitPts);
    if (circ && circ.r > medR * 1.4 && circ.r < Math.max(bw, bh) * 2.5) {
        let err2 = 0, totalSweep = 0;
        for (let i = 0; i < fitPts.length; i++) {
            const dr = Math.hypot(fitPts[i].x - circ.cx, fitPts[i].y - circ.cy) - circ.r;
            err2 += dr * dr;
            if (i > 0) {
                let dAng = Math.atan2(fitPts[i].y - circ.cy, fitPts[i].x - circ.cx) - Math.atan2(fitPts[i - 1].y - circ.cy, fitPts[i - 1].x - circ.cx);
                while (dAng > Math.PI) dAng -= Math.PI * 2;
                while (dAng < -Math.PI) dAng += Math.PI * 2;
                totalSweep += dAng;
            }
        }
        const rmsRel = Math.sqrt(err2 / fitPts.length) / circ.r;
        const absSweep = Math.abs(totalSweep);
        if (rmsRel < 0.042 && absSweep > 0.6 && absSweep < Math.PI * 1.92) {
            const a0 = Math.atan2(fitPts[0].y - circ.cy, fitPts[0].x - circ.cx);
            const srcNodes = arcToCubicNodes(circ.cx, circ.cy, circ.r, a0, totalSweep);
            return {
                nodes: srcNodes.map(n => mapPathNode(n, scale, offX, offY)),
                strokeWidth: strokeW,
                arc: { cx: circ.cx * scale + offX, cy: circ.cy * scale + offY, r: circ.r * scale, a0, sweep: totalSweep }
            };
        }
    }
    const simp = rdpSimplify(smoothPts, 0.45);
    const nodes = openPolylineToCubicNodes(simp, scale, offX, offY);
    return nodes.length >= 2 ? { nodes, strokeWidth: strokeW } : null;
}

/* -------------------- 真镂空徽章（polygon-clipping 差集） -------------------- */

type PolyRing = [number, number][];
type Poly = PolyRing[];

function ringAreaFloat(ring: readonly PolyRing[number][]): number {
    let a = 0;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) a += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
    return a / 2;
}

function circlePolygon(cx: number, cy: number, r: number, segs = 72): PolyRing {
    const ring: PolyRing = [];
    for (let i = 0; i < segs; i++) {
        const a = (i / segs) * Math.PI * 2;
        ring.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
    }
    ring.push([ring[0][0], ring[0][1]]);
    return ring;
}

/** 把三次贝塞尔节点链按弧长密集采样为折线（供圆头描边缓冲多边形使用） */
function sampleStrokeCenterline(nodes: readonly QrPathNode[], step: number): GridXY[] {
    const pts: GridXY[] = [];
    if (!nodes.length) return pts;
    pts.push([nodes[0].x, nodes[0].y]);
    for (let i = 1; i < nodes.length; i++) {
        const a = nodes[i - 1], b = nodes[i];
        const c1x = a.ox ?? a.x, c1y = a.oy ?? a.y, c2x = b.ix ?? b.x, c2y = b.iy ?? b.y;
        const chord = Math.hypot(b.x - a.x, b.y - a.y) + Math.hypot(c1x - a.x, c1y - a.y) + Math.hypot(c2x - b.x, c2y - b.y);
        const n = Math.max(1, Math.ceil(chord / Math.max(0.5, step)));
        for (let s = 1; s <= n; s++) {
            const t = s / n, m = 1 - t;
            pts.push([
                m * m * m * a.x + 3 * m * m * t * c1x + 3 * m * t * t * c2x + t * t * t * b.x,
                m * m * m * a.y + 3 * m * m * t * c1y + 3 * m * t * t * c2y + t * t * t * b.y
            ]);
        }
    }
    return pts;
}

/** 沿密集中心线直接构造圆头描边外轮廓多边形（左侧偏移 + 起点半圆帽 + 右侧反向 + 终点半圆帽），避免多几何布尔并集的数值不稳定 */
function strokeOutlinePolygon(pts: readonly GridXY[], strokeR: number): PolyRing | null {
    const n = pts.length;
    if (n < 2) return null;
    const tangents: [number, number][] = [];
    for (let i = 0; i < n; i++) {
        const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
        const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy);
        if (len < 1e-9) return null;
        tangents.push([dx / len, dy / len]);
    }
    const left: GridXY[] = [], right: GridXY[] = [];
    for (let i = 0; i < n; i++) {
        const [tx, ty] = tangents[i];
        const nx = -ty, ny = tx;
        left.push([pts[i][0] + nx * strokeR, pts[i][1] + ny * strokeR]);
        right.push([pts[i][0] - nx * strokeR, pts[i][1] - ny * strokeR]);
    }
    const ring: PolyRing = [];
    const capSteps = 6;
    // 起点圆帽：从 left[0] 经 -t 方向绕到 right[0]
    {
        const [tx, ty] = tangents[0];
        const nx = -ty, ny = tx;
        for (let i = 0; i <= capSteps; i++) {
            const phi = Math.PI * (i / capSteps), c = Math.cos(phi), s = Math.sin(phi);
            ring.push([pts[0][0] + strokeR * (c * nx - s * tx), pts[0][1] + strokeR * (c * ny - s * ty)]);
        }
    }
    // 右侧偏移线（中间点；right[n-1] 由终点圆帽首点覆盖）
    for (let i = 1; i < n - 1; i++) ring.push([right[i][0], right[i][1]]);
    // 终点圆帽：从 right[n-1] 经 +t 方向绕到 left[n-1]
    {
        const [tx, ty] = tangents[n - 1];
        const nx = -ty, ny = tx;
        for (let i = 0; i <= capSteps; i++) {
            const phi = Math.PI * (i / capSteps), c = Math.cos(phi), s = Math.sin(phi);
            ring.push([pts[n - 1][0] + strokeR * (-c * nx + s * tx), pts[n - 1][1] + strokeR * (-c * ny + s * ty)]);
        }
    }
    // 左侧偏移线反向（中间点；left[0] 由起点圆帽首点覆盖）
    for (let i = n - 2; i >= 1; i--) ring.push([left[i][0], left[i][1]]);
    if (ring.length < 4) return null;
    ring.push([ring[0][0], ring[0][1]]);
    return ring;
}

/**
 * 用 polygon-clipping 从外圆多边形做差集挖空 S 曲线圆头描边，生成原生真镂空复合路径（evenodd）。
 * 透明背景时内部缝隙真正透出下方图层，非透明时透出背景板，PNG / SVG / PDF / CorelDRAW 完全一致。
 */
export function knockoutCircleWithStroke(
    cx: number, cy: number, r: number,
    centerline: readonly QrPathNode[], strokeWidth: number, color: string
): QrPrimitive | null {
    if (r <= 0 || strokeWidth <= 0) return null;
    const strokeR = Math.max(0.5, strokeWidth / 2);
    const outer: Poly = [circlePolygon(cx, cy, r, 72)];
    const linePts = sampleStrokeCenterline(centerline, Math.max(0.8, strokeR * 0.7));
    const outline = strokeOutlinePolygon(linePts, strokeR);
    if (!outline) return null;
    try {
        const result = (clipping.difference(outer, [outline]) as unknown) as Poly[];
        if (!result.length) return null;
        let best: Poly | null = null, bestArea = -1;
        for (const poly of result) {
            if (!poly.length) continue;
            const area = Math.abs(ringAreaFloat(poly[0]));
            if (area > bestArea) { bestArea = area; best = poly; }
        }
        if (!best || !best.length) return null;
        const rings: QrPathNode[][] = (best as Poly).map(ring => {
            const pts = ring.length > 1 && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1]
                ? ring.slice(0, ring.length - 1) : ring;
            return pts.map(([x, y]) => ({ x, y }));
        }).filter(ring => ring.length >= 3);
        if (!rings.length) return null;
        return { kind: 'path', rings, fill: color };
    } catch { return null; }
}

export interface BadgeFitResult {
    /** 真镂空徽章图元：外圆 − S 曲线圆头描边（evenodd 复合路径，无描边，跨软件兼容） */
    primitive: QrPrimitive;
    cx: number; cy: number; r: number;
    strokeWidth: number;
    iou: number;
}

/**
 * 小程序 4:30 方向圆形徽章拟合：
 * 72 射线由外向内 Kåsa 圆拟合完美外圆 → 内部白色 S 镂空泛洪隔离 → 两阶段坐标下降搜索最优 C¹ 双圆弧 S 曲线 →
 * 统一用 polygon-clipping 真镂空（外圆 − S 圆头描边）生成 evenodd 复合路径。
 */
export function fitMiniProgramOuterBadge(
    field: Float32Array, w: number, h: number, pixels: readonly GridXY[], thresh: number,
    scale: number, offX: number, offY: number, badgeColor: string, badgeStrokeScale = 1
): BadgeFitResult | null {
    let x0 = w, y0 = h, x1 = 0, y1 = 0;
    for (const [px, py] of pixels) {
        if (px < x0) x0 = px; if (px > x1) x1 = px;
        if (py < y0) y0 = py; if (py > y1) y1 = py;
    }
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
    if (bw < 14 || bh < 14) return null;
    const aspect = bw / bh;
    if (aspect < 0.72 || aspect > 1.38) return null;

    const pad = 2, pw = bw + pad * 2, ph = bh + pad * 2;
    const blobBin = new Uint8Array(pw * ph);
    for (const [px, py] of pixels) blobBin[(py - y0 + pad) * pw + (px - x0 + pad)] = 1;
    const ext = new Uint8Array(pw * ph);
    const q: number[] = [0]; ext[0] = 1;
    for (let head = 0; head < q.length; head++) {
        const idx = q[head], px = idx % pw, py = (idx - px) / pw;
        if (px > 0 && !blobBin[idx - 1] && !ext[idx - 1]) { ext[idx - 1] = 1; q.push(idx - 1); }
        if (px < pw - 1 && !blobBin[idx + 1] && !ext[idx + 1]) { ext[idx + 1] = 1; q.push(idx + 1); }
        if (py > 0 && !blobBin[idx - pw] && !ext[idx - pw]) { ext[idx - pw] = 1; q.push(idx - pw); }
        if (py < ph - 1 && !blobBin[idx + pw] && !ext[idx + pw]) { ext[idx + pw] = 1; q.push(idx + pw); }
    }
    const holeBin = new Uint8Array(bw * bh);
    let filledArea = 0, holeArea = 0, hxSum = 0, hySum = 0;
    for (let y = 0; y < bh; y++) {
        for (let x = 0; x < bw; x++) {
            const pi = (y + pad) * pw + (x + pad);
            if (!ext[pi]) filledArea++;
            if (!ext[pi] && !blobBin[pi]) { holeBin[y * bw + x] = 1; holeArea++; hxSum += x; hySum += y; }
        }
    }
    const fillRatio = filledArea / (bw * bh);
    if (fillRatio < 0.60 || fillRatio > 0.92) return null;
    const holeRatio = holeArea / Math.max(1, filledArea);
    if (holeArea < 12 || holeRatio < 0.06 || holeRatio > 0.62) return null;

    const cx0 = x0 + bw * 0.5, cy0 = y0 + bh * 0.5;
    const rOuterSearch = Math.max(bw, bh) * 0.58, rInnerStop = Math.min(bw, bh) * 0.28;
    const edgePts: { x: number; y: number }[] = [];
    const N = 72;
    for (let k = 0; k < N; k++) {
        const ang = (k / N) * Math.PI * 2, ca = Math.cos(ang), sa = Math.sin(ang);
        for (let r = rOuterSearch; r >= rInnerStop; r -= 0.3) {
            const rx = cx0 + ca * r, ry = cy0 + sa * r;
            if (sampleBilinear(field, w, h, rx, ry) >= thresh) { edgePts.push({ x: rx, y: ry }); break; }
        }
    }
    if (edgePts.length < 36) return null;
    const fit = fitCircleLeastSquares(edgePts);
    if (!fit) return null;
    let err2 = 0, rMin = Infinity, rMax = 0;
    for (const p of edgePts) {
        const rr = Math.hypot(p.x - fit.cx, p.y - fit.cy), dr = rr - fit.r;
        err2 += dr * dr;
        if (rr < rMin) rMin = rr; if (rr > rMax) rMax = rr;
    }
    const rmsRel = Math.sqrt(err2 / edgePts.length) / Math.max(1, fit.r);
    if (rmsRel > 0.068 || rMax / Math.max(1, rMin) > 1.28) return null;

    const lcx = hxSum / holeArea, lcy = hySum / holeArea;
    let mu20 = 0, mu02 = 0, mu11 = 0;
    for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
        if (!holeBin[y * bw + x]) continue;
        const dx = x - lcx, dy = y - lcy;
        mu20 += dx * dx; mu02 += dy * dy; mu11 += dx * dy;
    }
    const pcaAngle = 0.5 * Math.atan2(2 * mu11, mu20 - mu02);
    const dtHole = computeDistanceTransform(holeBin, bw, bh);
    const skelHole = zhangSuenThin(holeBin, bw, bh);
    const sRadii: number[] = [];
    for (let i = 0; i < bw * bh; i++) if (skelHole[i] && dtHole[i] > 0.5) sRadii.push(dtHole[i]);
    sRadii.sort((a, b) => a - b);
    const rawStrokeR = sRadii.length >= 3 ? sRadii[Math.floor(sRadii.length * 0.50)] * 0.64 : fit.r * 0.062;
    const estStrokeR = Math.max(fit.r * 0.052, Math.min(fit.r * 0.078, rawStrokeR));

    const baseAngles = [0, pcaAngle, pcaAngle - Math.PI * 0.5, pcaAngle + Math.PI * 0.5];
    const rArcCands = [fit.r * 0.21, fit.r * 0.25, fit.r * 0.29, fit.r * 0.33];
    const spineCands = [fit.r * 0.08, fit.r * 0.14, fit.r * 0.20];
    const stCands = [estStrokeR * 0.85, estStrokeR * 0.95, estStrokeR * 1.05];
    let best = { iou: 0, ang: 0, rA: fit.r * 0.25, hs: fit.r * 0.14, sw: 225, stR: estStrokeR, mirrorX: false };

    // 阶段 1：方向 / 镜像 / 弧半径 / 脊长粗搜索
    for (const mirrorX of [false, true]) {
        for (const baseAng of baseAngles) {
            for (const dDeg of [-15, 0, 15]) {
                const ang = baseAng + dDeg * Math.PI / 180;
                for (const rA of rArcCands) {
                    for (const hs of spineCands) {
                        const iou = scoreWeChatSMask(holeBin, bw, bh, lcx, lcy, rA, hs, estStrokeR, ang, 225, mirrorX);
                        if (iou > best.iou) best = { iou, ang, rA, hs, sw: 225, stR: estStrokeR, mirrorX };
                    }
                }
            }
        }
    }
    // 阶段 2：细坐标下降精修
    const bAng = best.ang, bR = best.rA, bHs = best.hs, bMir = best.mirrorX;
    for (const dDeg of [-8, -4, 0, 4, 8]) {
        const ang = bAng + dDeg * Math.PI / 180;
        for (const rA of [bR * 0.90, bR * 0.97, bR * 1.04, bR * 1.11]) {
            for (const hs of [bHs * 0.82, bHs, bHs * 1.18]) {
                for (const sw of [205, 222, 240, 255]) {
                    for (const stR of stCands) {
                        const iou = scoreWeChatSMask(holeBin, bw, bh, lcx, lcy, rA, hs, stR, ang, sw, bMir);
                        if (iou > best.iou) best = { iou, ang, rA, hs, sw, stR, mirrorX: bMir };
                    }
                }
            }
        }
    }

    const cSx = fit.cx * scale + offX, cSy = fit.cy * scale + offY, cSr = fit.r * scale;
    const sW = best.stR * 2 * scale * Math.max(0.5, Math.min(1.6, badgeStrokeScale));
    let strokeNodes: QrPathNode[] = [];
    if (best.iou >= 0.62) {
        strokeNodes = buildWeChatSNodes(cSx, cSy, best.rA * scale, best.hs * scale, best.ang, best.sw, best.mirrorX);
    } else {
        // 非标准徽章：尝试骨架弯曲胶囊拟合内部白色镂空
        const cap = fitCurvedCapsuleNodes(holeBin, bw, bh, x0, y0, scale, offX, offY);
        if (cap) strokeNodes = cap.nodes;
        if (cap) {
            const ko = knockoutCircleWithStroke(cSx, cSy, cSr, cap.nodes, cap.strokeWidth * Math.max(0.5, Math.min(1.6, badgeStrokeScale)), badgeColor);
            if (ko) return { primitive: ko, cx: cSx, cy: cSy, r: cSr, strokeWidth: cap.strokeWidth, iou: best.iou };
        }
        // 最终兜底：外圆 + 真实镂空轮廓环（evenodd 直接挖空）
        const hField = new Float32Array(bw * bh);
        for (let i = 0; i < bw * bh; i++) hField[i] = holeBin[i];
        const loops = extractContours(hField, bw, bh, 0.5);
        const holeRings: QrPathNode[][] = [];
        for (const lp of loops) {
            if (Math.abs(signedAreaXY(lp) * 0.5) < 4) continue;
            const shifted = lp.map(pt => [pt[0] + x0, pt[1] + y0] as GridXY);
            const pts = rdpSimplify(taubinSmooth(shifted, 6), 0.35);
            const ring = pts.map(([px, py]) => ({ x: px * scale + offX, y: py * scale + offY }));
            if (ring.length >= 3) holeRings.push(ring);
        }
        const outerRing: QrPathNode[] = circlePolygon(cSx, cSy, cSr, 72).slice(0, -1).map(([px, py]) => ({ x: px, y: py }));
        if (holeRings.length) {
            return {
                primitive: { kind: 'path', rings: [outerRing, ...holeRings], fill: badgeColor },
                cx: cSx, cy: cSy, r: cSr, strokeWidth: sW, iou: best.iou
            };
        }
        return { primitive: { kind: 'circle', cx: cSx, cy: cSy, r: cSr, fill: badgeColor }, cx: cSx, cy: cSy, r: cSr, strokeWidth: 0, iou: best.iou };
    }
    if (!strokeNodes.length) {
        return { primitive: { kind: 'circle', cx: cSx, cy: cSy, r: cSr, fill: badgeColor }, cx: cSx, cy: cSy, r: cSr, strokeWidth: 0, iou: best.iou };
    }
    const ko = knockoutCircleWithStroke(cSx, cSy, cSr, strokeNodes, sW, badgeColor);
    const primitive: QrPrimitive = ko || { kind: 'circle', cx: cSx, cy: cSy, r: cSr, fill: badgeColor };
    return { primitive, cx: cSx, cy: cSy, r: cSr, strokeWidth: sW, iou: best.iou };
}

/** 纯函数双线性重采样 RGBA（把中心 ROI 超采样到 supSize×supSize，无需 DOM Canvas） */
function resampleRgbaBilinear(
    rgba: ArrayLike<number>, sw: number, sh: number,
    rx0: number, ry0: number, rw: number, rh: number, supSize: number
): Float32Array {
    const out = new Float32Array(supSize * supSize * 4);
    const sx = rw / supSize, sy = rh / supSize;
    for (let y = 0; y < supSize; y++) {
        const fy = ry0 + (y + 0.5) * sy - 0.5;
        const y0 = Math.max(0, Math.min(sh - 1, Math.floor(fy)));
        const y1 = Math.max(0, Math.min(sh - 1, y0 + 1));
        const wy = Math.max(0, Math.min(1, fy - y0));
        for (let x = 0; x < supSize; x++) {
            const fx = rx0 + (x + 0.5) * sx - 0.5;
            const x0 = Math.max(0, Math.min(sw - 1, Math.floor(fx)));
            const x1 = Math.max(0, Math.min(sw - 1, x0 + 1));
            const wx = Math.max(0, Math.min(1, fx - x0));
            const p00 = (y0 * sw + x0) * 4, p10 = (y0 * sw + x1) * 4;
            const p01 = (y1 * sw + x0) * 4, p11 = (y1 * sw + x1) * 4;
            const o = (y * supSize + x) * 4;
            for (let k = 0; k < 4; k++) {
                const top = (rgba[p00 + k] || 0) * (1 - wx) + (rgba[p10 + k] || 0) * wx;
                const bot = (rgba[p01 + k] || 0) * (1 - wx) + (rgba[p11 + k] || 0) * wx;
                out[o + k] = top * (1 - wy) + bot * wy;
            }
        }
    }
    return out;
}

/**
 * v8 超采样中心 Logo 矢量化（DOM-free 纯函数版，对齐 `wxacode-svg-studio 最新.html`）：
 * 支持纯色 / 线性渐变（垂直/水平/对角）的圆形、圆角矩形（缺角面积估算圆角半径）与白底独立图标；
 * 连续对比度场 + 3×3 可分离高斯 + Marching Squares 提取完整内外环（保留嵌套孔洞），
 * 圆点输出 circle、轮廓做零收缩 Taubin + RDP 三次贝塞尔拟合，全部以原生 QrPrimitive 表达。
 */
export function vectorizeCenterLogoCircle(
    rgba: ArrayLike<number>, w: number, h: number,
    cx0: number, cy0: number, logoRWork: number,
    scale: number, offX: number, offY: number,
    transparent = false, bgColor = '#ffffff'
): QrPrimitive[] | null {
    if (logoRWork <= 2) return null;
    const supSize = 448, wS = supSize, hS = supSize;
    // 中心 ROI（相对工作分辨率）双线性超采样到 448×448；若默认保护区小于真实彩色徽章则自动扩大一次
    const sampleRoi = (spanWork: number) => {
        const roiX0W = Math.max(0, cx0 - spanWork), roiY0W = Math.max(0, cy0 - spanWork);
        const roiX1W = Math.min(w, cx0 + spanWork), roiY1W = Math.min(h, cy0 + spanWork);
        const roiWW = Math.max(8, roiX1W - roiX0W), roiHW = Math.max(8, roiY1W - roiY0W);
        const sup = resampleRgbaBilinear(rgba, w, h, roiX0W, roiY0W, roiWW, roiHW, supSize);
        return {
            sup, roiX0W, roiY0W, roiWW, roiHW,
            mapX: (lx: number): number => (roiX0W + (lx / supSize) * roiWW) * scale + offX,
            mapY: (ly: number): number => (roiY0W + (ly / supSize) * roiHW) * scale + offY,
            mapS: ((roiWW + roiHW) * 0.5 / supSize) * scale,
            cxS: ((cx0 - roiX0W) / roiWW) * supSize,
            cyS: ((cy0 - roiY0W) / roiHW) * supSize,
            estR: (logoRWork / ((roiWW + roiHW) * 0.5)) * supSize
        };
    };
    let roi = sampleRoi(logoRWork * 1.18);
    let { sup, cxS, cyS, estR, mapX, mapY, mapS } = roi;
    let cardR = 255, cardG = 255, cardB = 255;
    let colDistCard: (x: number, y: number) => number = () => 0;

    const prepareCard = (): void => {
        let cardN = 0;
        cardR = 255; cardG = 255; cardB = 255;
        const borderBand = Math.round(supSize * 0.06);
        for (let y = 0; y < hS; y += 3) {
            for (let x = 0; x < wS; x += 3) {
                if (x > borderBand && x < wS - borderBand && y > borderBand && y < hS - borderBand) continue;
                const p = (y * wS + x) * 4;
                if (sup[p + 3] > 200 && sup[p] > 210 && sup[p + 1] > 210 && sup[p + 2] > 210) {
                    cardR += sup[p]; cardG += sup[p + 1]; cardB += sup[p + 2]; cardN++;
                }
            }
        }
        if (cardN > 0) { cardR /= (cardN + 1); cardG /= (cardN + 1); cardB /= (cardN + 1); }
        colDistCard = (x: number, y: number): number => {
            const ix = Math.round(x), iy = Math.round(y);
            if (ix < 0 || ix >= wS || iy < 0 || iy >= hS) return 0;
            const p = (iy * wS + ix) * 4;
            if (sup[p + 3] < 120) return 0;
            return Math.hypot(sup[p] - cardR, sup[p + 1] - cardG, sup[p + 2] - cardB);
        };
    };
    prepareCard();

    // 自适应探测中心彩色徽章真实半径：默认 21% 保护区可能明显小于徽章，ROI 若切穿徽章会导致圆拟合失败
    const probeMax = Math.min(wS, hS) * 0.42;
    const radialHits: number[] = [];
    for (let k = 0; k < 72; k++) {
        const ang = (k / 72) * Math.PI * 2, ca = Math.cos(ang), sa = Math.sin(ang);
        let r = 2;
        for (; r <= probeMax; r += 1.5) {
            if (colDistCard(cxS + ca * r, cyS + sa * r) <= 30) break;
        }
        radialHits.push(r);
    }
    const detectedR = median(radialHits, estR);
    // 由四向命中半径估计徽章相对 ROI 中心的偏移，避免中心定位略偏时 ROI 切穿徽章
    const shiftX = (radialHits[0] - radialHits[36]) * 0.5;
    const shiftY = (radialHits[18] - radialHits[54]) * 0.5;
    const meanSpan = (roi.roiWW + roi.roiHW) * 0.5;
    if (detectedR > estR * 1.06 || Math.hypot(shiftX, shiftY) > estR * 0.06) {
        cx0 += shiftX / supSize * roi.roiWW;
        cy0 += shiftY / supSize * roi.roiHW;
        logoRWork = Math.max(logoRWork, detectedR / supSize * meanSpan * 1.08);
        roi = sampleRoi(logoRWork * 1.18);
        ({ sup, cxS, cyS, estR, mapX, mapY, mapS } = roi);
        prepareCard();
    }

    const bgMask = new Uint8Array(wS * hS);
    for (let y = 0; y < hS; y++) for (let x = 0; x < wS; x++) if (colDistCard(x, y) > 34) bgMask[y * wS + x] = 1;

    // 中心内盘最大连通域（隔离徽章，排除角落漏入的 QR 模块）
    const vis = new Uint8Array(wS * hS);
    let bestComp: { minX: number; maxX: number; minY: number; maxY: number; area: number; pix: number[] } | null = null;
    const searchR = estR * 0.55;
    for (let y = Math.max(0, Math.floor(cyS - searchR)); y <= Math.min(hS - 1, Math.ceil(cyS + searchR)); y += 3) {
        for (let x = Math.max(0, Math.floor(cxS - searchR)); x <= Math.min(wS - 1, Math.ceil(cxS + searchR)); x += 3) {
            const st = y * wS + x;
            if (!bgMask[st] || vis[st]) continue;
            const q = [st]; vis[st] = 1;
            let minX = x, maxX = x, minY = y, maxY = y, area = 0;
            const pix: number[] = [];
            for (let head = 0; head < q.length; head++) {
                const idx = q[head], px = idx % wS, py = (idx - px) / wS;
                area++;
                if (px < minX) minX = px; if (px > maxX) maxX = px;
                if (py < minY) minY = py; if (py > maxY) maxY = py;
                pix.push(idx);
                if (px > 0 && bgMask[idx - 1] && !vis[idx - 1]) { vis[idx - 1] = 1; q.push(idx - 1); }
                if (px < wS - 1 && bgMask[idx + 1] && !vis[idx + 1]) { vis[idx + 1] = 1; q.push(idx + 1); }
                if (py > 0 && bgMask[idx - wS] && !vis[idx - wS]) { vis[idx - wS] = 1; q.push(idx - wS); }
                if (py < hS - 1 && bgMask[idx + wS] && !vis[idx + wS]) { vis[idx + wS] = 1; q.push(idx + wS); }
            }
            if (!bestComp || area > bestComp.area) bestComp = { minX, maxX, minY, maxY, area, pix };
        }
    }

    // 兜底：白底 + 深色/彩色独立图标（无彩色徽章底板）
    if (!bestComp || bestComp.area < supSize * supSize * 0.08) {
        const cField = new Float32Array(wS * hS);
        const colorAcc = { r: 0, g: 0, b: 0, n: 0 };
        for (let y = 0; y < hS; y++) for (let x = 0; x < wS; x++) {
            if (Math.hypot(x - cxS, y - cyS) > estR * 0.90) continue;
            const dc = colDistCard(x, y);
            cField[y * wS + x] = Math.max(0, Math.min(1, dc / 90));
            if (dc > 50) {
                const p = (y * wS + x) * 4;
                colorAcc.r += sup[p]; colorAcc.g += sup[p + 1]; colorAcc.b += sup[p + 2]; colorAcc.n++;
            }
        }
        if (colorAcc.n < 20) return null;
        const iconHex = rgbToHex(colorAcc.r / colorAcc.n, colorAcc.g / colorAcc.n, colorAcc.b / colorAcc.n);
        const loops = extractContours(cField, wS, hS, 0.48);
        const rings: QrPathNode[][] = [];
        for (const lp of loops) {
            let lArea = 0;
            for (let i = 0, j = lp.length - 1; i < lp.length; j = i++) lArea += (lp[j][0] + lp[i][0]) * (lp[j][1] - lp[i][1]);
            if (Math.abs(lArea * 0.5) < 8) continue;
            const pts = rdpSimplify(taubinSmooth(lp, 5), 0.40);
            const nodes = ringToSmoothNodes(pts.map(pt => [mapX(pt[0]), mapY(pt[1])] as GridXY), 1, 0, 0);
            if (nodes.length >= 3) rings.push(nodes);
        }
        if (!rings.length) return null;
        const out: QrPrimitive[] = [];
        if (!transparent) out.push({ kind: 'circle', cx: mapX(cxS), cy: mapY(cyS), r: estR * mapS, fill: bgColor });
        out.push({ kind: 'path', rings, fill: iconHex });
        return out;
    }

    // 外洪泛填充孔洞，测量徽章填充率与缺角面积
    const bw = bestComp.maxX - bestComp.minX + 1, bh = bestComp.maxY - bestComp.minY + 1;
    const cFill = new Uint8Array(bw * bh);
    for (const idx of bestComp.pix) {
        const px = idx % wS, py = (idx - px) / wS;
        cFill[(py - bestComp.minY) * bw + (px - bestComp.minX)] = 1;
    }
    const ext = new Uint8Array(bw * bh);
    const eq: number[] = [];
    for (let x = 0; x < bw; x++) {
        if (!cFill[x]) { ext[x] = 1; eq.push(x); }
        const bIdx = (bh - 1) * bw + x;
        if (!cFill[bIdx] && !ext[bIdx]) { ext[bIdx] = 1; eq.push(bIdx); }
    }
    for (let y = 0; y < bh; y++) {
        const lIdx = y * bw;
        if (!cFill[lIdx] && !ext[lIdx]) { ext[lIdx] = 1; eq.push(lIdx); }
        const rIdx = y * bw + (bw - 1);
        if (!cFill[rIdx] && !ext[rIdx]) { ext[rIdx] = 1; eq.push(rIdx); }
    }
    for (let head = 0; head < eq.length; head++) {
        const idx = eq[head], px = idx % bw, py = (idx - px) / bw;
        if (px > 0 && !cFill[idx - 1] && !ext[idx - 1]) { ext[idx - 1] = 1; eq.push(idx - 1); }
        if (px < bw - 1 && !cFill[idx + 1] && !ext[idx + 1]) { ext[idx + 1] = 1; eq.push(idx + 1); }
        if (py > 0 && !cFill[idx - bw] && !ext[idx - bw]) { ext[idx - bw] = 1; eq.push(idx - bw); }
        if (py < bh - 1 && !cFill[idx + bw] && !ext[idx + bw]) { ext[idx + bw] = 1; eq.push(idx + bw); }
    }
    let filledArea = 0;
    for (let i = 0; i < bw * bh; i++) if (!ext[i]) filledArea++;
    const fillRatio = filledArea / (bw * bh);

    // 外向内 72 射线 Kåsa 圆拟合，区分 CIRCLE vs ROUNDED SQUARE
    const bcx = bestComp.minX + bw * 0.5, bcy = bestComp.minY + bh * 0.5;
    const edgePts: { x: number; y: number }[] = [];
    for (let k = 0; k < 72; k++) {
        const ang = (k / 72) * Math.PI * 2, ca = Math.cos(ang), sa = Math.sin(ang);
        for (let r = Math.max(bw, bh) * 0.72; r >= Math.min(bw, bh) * 0.25; r -= 0.8) {
            const lx = Math.round(bcx + ca * r) - bestComp.minX;
            const ly = Math.round(bcy + sa * r) - bestComp.minY;
            if (lx >= 0 && lx < bw && ly >= 0 && ly < bh && !ext[ly * bw + lx]) {
                edgePts.push({ x: bcx + ca * r, y: bcy + sa * r });
                break;
            }
        }
    }
    const cFit = edgePts.length >= 40 ? fitCircleLeastSquares(edgePts) : null;
    let isCircle = false;
    if (cFit) {
        let err2 = 0, rMin = Infinity, rMax = 0;
        for (const p of edgePts) {
            const rr = Math.hypot(p.x - cFit.cx, p.y - cFit.cy);
            err2 += (rr - cFit.r) * (rr - cFit.r);
            if (rr < rMin) rMin = rr; if (rr > rMax) rMax = rr;
        }
        const rmsRel = Math.sqrt(err2 / edgePts.length) / Math.max(1, cFit.r);
        isCircle = rmsRel < 0.045 && (rMax / Math.max(1, rMin)) < 1.15;
    }

    // 采样上/下/左/右颜色，判别纯色与垂直/水平/对角渐变
    const sampleZone = (fx0: number, fx1: number, fy0: number, fy1: number): [number, number, number] | null => {
        let sr = 0, sg = 0, sb = 0, n = 0;
        const xA = Math.round(bestComp.minX + bw * fx0), xB = Math.round(bestComp.minX + bw * fx1);
        const yA = Math.round(bestComp.minY + bh * fy0), yB = Math.round(bestComp.minY + bh * fy1);
        for (let y = yA; y <= yB; y += 2) for (let x = xA; x <= xB; x += 2) {
            const lx = x - bestComp.minX, ly = y - bestComp.minY;
            if (lx < 0 || lx >= bw || ly < 0 || ly >= bh || !cFill[ly * bw + lx]) continue;
            const p = (y * wS + x) * 4;
            if (sup[p] > 224 && sup[p + 1] > 224 && sup[p + 2] > 224) continue;
            sr += sup[p]; sg += sup[p + 1]; sb += sup[p + 2]; n++;
        }
        return n >= 10 ? [sr / n, sg / n, sb / n] : null;
    };
    const topC = sampleZone(0.18, 0.82, 0.06, 0.24) || sampleZone(0.12, 0.88, 0.06, 0.35);
    const botC = sampleZone(0.18, 0.82, 0.76, 0.94) || sampleZone(0.12, 0.88, 0.65, 0.94);
    const leftC = sampleZone(0.06, 0.24, 0.2, 0.8);
    const rightC = sampleZone(0.76, 0.94, 0.2, 0.8);
    const midC = topC || botC || leftC || rightC;
    if (!midC) return null;
    const cTop = topC || midC, cBot = botC || midC, cLeft = leftC || midC, cRight = rightC || midC;
    const vDist = Math.hypot(cTop[0] - cBot[0], cTop[1] - cBot[1], cTop[2] - cBot[2]);
    const hDist = Math.hypot(cLeft[0] - cRight[0], cLeft[1] - cRight[1], cLeft[2] - cRight[2]);
    const isGrad = vDist > 18 || hDist > 18;
    const useDiag = hDist > 16 && vDist > 16;
    const bgFill: QrFill = isGrad
        ? {
            x1: 0, y1: 0,
            x2: useDiag ? 1 : (vDist >= hDist ? 0 : 1),
            y2: useDiag ? 1 : (vDist >= hDist ? 1 : 0),
            stops: [
                { color: rgbToHex(...(useDiag ? cLeft : (vDist >= hDist ? cTop : cLeft))), pos: 0 },
                { color: rgbToHex(...(useDiag ? cRight : (vDist >= hDist ? cBot : cRight))), pos: 1 }
            ]
        }
        : rgbToHex(midC[0], midC[1], midC[2]);

    const out: QrPrimitive[] = [];
    if (isCircle && cFit) {
        out.push({ kind: 'circle', cx: mapX(cFit.cx), cy: mapY(cFit.cy), r: cFit.r * mapS, fill: bgFill });
    } else if (fillRatio > 0.78) {
        // 缺角面积估算圆角半径：(4 - π)r² ≈ 0.8584 r²
        const missingArea = Math.max(0, bw * bh - filledArea);
        const estCornerR = Math.max(0, Math.min(Math.min(bw, bh) * 0.34, Math.sqrt(missingArea / 0.8584)));
        out.push({
            kind: 'rect',
            x: mapX(bestComp.minX), y: mapY(bestComp.minY),
            w: mapX(bestComp.maxX + 1) - mapX(bestComp.minX),
            h: mapY(bestComp.maxY + 1) - mapY(bestComp.minY),
            radius: estCornerR * mapS,
            fill: bgFill
        });
    } else {
        return null;
    }

    // 插值底色（垂直/水平渐变），提取前景图标对比度场
    const bgAt = (x: number, y: number): [number, number, number] => {
        if (!isGrad) return midC;
        const tx = Math.max(0, Math.min(1, (x - bestComp.minX) / Math.max(1, bw - 1)));
        const ty = Math.max(0, Math.min(1, (y - bestComp.minY) / Math.max(1, bh - 1)));
        if (vDist >= hDist) {
            return [cTop[0] + (cBot[0] - cTop[0]) * ty, cTop[1] + (cBot[1] - cTop[1]) * ty, cTop[2] + (cBot[2] - cTop[2]) * ty];
        }
        return [cLeft[0] + (cRight[0] - cLeft[0]) * tx, cLeft[1] + (cRight[1] - cLeft[1]) * tx, cLeft[2] + (cRight[2] - cLeft[2]) * tx];
    };
    const innerPad = Math.round(Math.min(bw, bh) * 0.08);
    const ix0 = bestComp.minX + innerPad, iy0 = bestComp.minY + innerPad;
    const ix1 = bestComp.maxX - innerPad, iy1 = bestComp.maxY - innerPad;
    const ibw = ix1 - ix0 + 1, ibh = iy1 - iy0 + 1;
    if (ibw < 12 || ibh < 12) return out;

    const cField = new Float32Array(ibw * ibh);
    let whiteAcc = 0, fgR = 0, fgG = 0, fgB = 0, fgN = 0;
    const diffScale = isGrad ? 52 : 78;
    for (let y = iy0; y <= iy1; y++) {
        for (let x = ix0; x <= ix1; x++) {
            if (isCircle && cFit && Math.hypot(x - cFit.cx, y - cFit.cy) > cFit.r * 0.88) continue;
            const p = (y * wS + x) * 4;
            const bg = bgAt(x, y);
            const dCol = Math.hypot(sup[p] - bg[0], sup[p + 1] - bg[1], sup[p + 2] - bg[2]);
            const val = Math.max(0, Math.min(1, (dCol - 12) / diffScale));
            cField[(y - iy0) * ibw + (x - ix0)] = val;
            if (val > 0.62) {
                fgR += sup[p]; fgG += sup[p + 1]; fgB += sup[p + 2]; fgN++;
                if (sup[p] > 218 && sup[p + 1] > 218 && sup[p + 2] > 218) whiteAcc++;
            }
        }
    }
    if (fgN < 12) return out;
    const fgHex = (whiteAcc / fgN > 0.55) ? '#ffffff' : rgbToHex(fgR / fgN, fgG / fgN, fgB / fgN);

    // 3×3 可分离高斯平滑连续对比度场（保留 0.5 等值线与锐角）
    const tmpField = new Float32Array(ibw * ibh);
    const blurField = new Float32Array(ibw * ibh);
    for (let y = 0; y < ibh; y++) {
        for (let x = 0; x < ibw; x++) {
            const xm = Math.max(0, x - 1), xp = Math.min(ibw - 1, x + 1);
            tmpField[y * ibw + x] = (cField[y * ibw + xm] + cField[y * ibw + x] * 2 + cField[y * ibw + xp]) * 0.25;
        }
    }
    for (let y = 0; y < ibh; y++) {
        const ym = Math.max(0, y - 1), yp = Math.min(ibh - 1, y + 1);
        for (let x = 0; x < ibw; x++) {
            blurField[y * ibw + x] = (tmpField[ym * ibw + x] + tmpField[y * ibw + x] * 2 + tmpField[yp * ibw + x]) * 0.25;
        }
    }
    const loops = extractContours(blurField, ibw, ibh, 0.48);
    const rings: QrPathNode[][] = [];
    for (const lp of loops) {
        let lArea = 0;
        for (let i = 0, j = lp.length - 1; i < lp.length; j = i++) lArea += (lp[j][0] + lp[i][0]) * (lp[j][1] - lp[i][1]);
        const absArea = Math.abs(lArea * 0.5);
        if (absArea < 6) continue;
        let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, sx = 0, sy = 0;
        for (const pt of lp) {
            if (pt[0] < minX) minX = pt[0]; if (pt[0] > maxX) maxX = pt[0];
            if (pt[1] < minY) minY = pt[1]; if (pt[1] > maxY) maxY = pt[1];
            sx += pt[0]; sy += pt[1];
        }
        const lw = maxX - minX, lh = maxY - minY;
        const asp = lw / Math.max(1, lh), circFill = absArea / Math.max(1, lw * lh);
        // 纯紧凑圆点 → 数学正圆
        if (loops.length <= 4 && asp >= 0.85 && asp <= 1.18 && circFill >= 0.72 && circFill <= 0.86) {
            const mx = sx / lp.length, my = sy / lp.length, rAvg = Math.sqrt(absArea / Math.PI);
            let err2 = 0;
            for (const pt of lp) err2 += Math.pow(Math.hypot(pt[0] - mx, pt[1] - my) - rAvg, 2);
            if (Math.sqrt(err2 / lp.length) / Math.max(1, rAvg) < 0.045) {
                out.push({ kind: 'circle', cx: mapX(ix0 + mx), cy: mapY(iy0 + my), r: rAvg * mapS, fill: fgHex });
                continue;
            }
        }
        const simp = rdpSimplify(taubinSmooth(lp, 6), 0.45);
        const nodes = ringToSmoothNodes(simp.map(pt => [mapX(ix0 + pt[0]), mapY(iy0 + pt[1])] as GridXY), 1, 0, 0);
        if (nodes.length >= 3) rings.push(nodes);
    }
    if (rings.length) out.push({ kind: 'path', rings, fill: fgHex });
    return out;
}

/* -------------------- 主入口：生成矢量场景 -------------------- */

function buildLogoPrimitives(
    info: QrImageInfo, opts: QrVectorizeOptions, isQr: boolean,
    scale: number, offX: number, offY: number, totalSize: number, thresh: number
): { primitives: QrPrimitive[]; logoSvgCenter: { cx: number; cy: number; r: number } } {
    const innerSize = 512;
    const cx = isQr ? totalSize / 2 : info.cx * scale + offX;
    const cy = isQr ? totalSize / 2 : info.cy * scale + offY;
    const r = isQr ? innerSize * (opts.logoRadiusPct / 100) : info.outerR * 2 * (opts.logoRadiusPct / 100) * scale;
    const logoSvgCenter = { cx, cy, r };
    if (opts.logoMode === 'none') return { primitives: [], logoSvgCenter };

    const prim: QrPrimitive[] = [];
    if (opts.logoMode === 'vector') {
        // v8 超采样纯矢量中心 Logo：支持纯色/渐变圆底与圆角矩形、内外环孔洞图标，无需位图任意缩放不糊
        if (info.rgba) {
            const cxWork = isQr ? (cx - offX) / scale : info.cx;
            const cyWork = isQr ? (cy - offY) / scale : info.cy;
            const logoRWork = isQr
                ? Math.max(info.outerR * 2 * (opts.logoRadiusPct / 100), Math.min(info.maxX - info.minX, info.maxY - info.minY) * 0.13)
                : Math.max(info.outerR * 2 * (opts.logoRadiusPct / 100), info.outerR * 0.48);
            const smart = vectorizeCenterLogoCircle(info.rgba, info.w, info.h, cxWork, cyWork, logoRWork, scale, offX, offY, opts.transparent, opts.bgColor);
            if (smart && smart.length) return { primitives: smart, logoSvgCenter };
        }
        // 回退：单色轮廓矢量
        const cField = new Float32Array(info.field);
        const maxLR = info.outerR * 2 * (opts.logoRadiusPct / 100) * 0.92;
        for (let y = 0; y < info.h; y++) {
            for (let x = 0; x < info.w; x++) {
                if (Math.hypot(x - info.cx, y - info.cy) > maxLR) cField[y * info.w + x] = 0;
            }
        }
        const cRings = traceMaskedContourRings(cField, info.w, info.h, thresh, 3, 4, 0.35, scale, offX, offY);
        if (!opts.transparent) prim.push({ kind: 'circle', cx, cy, r, fill: opts.bgColor });
        for (const group of groupContourRings(cRings)) prim.push({ kind: 'path', rings: group, fill: opts.color });
        return { primitives: prim, logoSvgCenter };
    }
    if (opts.logoMode === 'blank') {
        if (!opts.transparent) prim.push({ kind: 'circle', cx, cy, r, fill: opts.bgColor });
        return { primitives: prim, logoSvgCenter };
    }
    // original / custom：圆形 Logo 图片
    if (opts.logoHref) {
        if (!opts.transparent) prim.push({ kind: 'circle', cx, cy, r, fill: opts.bgColor });
        prim.push({ kind: 'image', href: opts.logoHref, x: cx - r, y: cy - r, w: r * 2, h: r * 2, round: true });
    }
    return { primitives: prim, logoSvgCenter };
}

export function vectorizeImage(inputInfo: QrImageInfo, options?: Partial<QrVectorizeOptions>): QrVectorizeResult {
    const opts: QrVectorizeOptions = { ...DEFAULT_VECTORIZE_OPTIONS, ...(options || {}) };
    const engineUsed: 'parametric' | 'qr' | 'contour' = opts.engine === 'auto'
        ? (inputInfo.likelyQr ? 'qr' : 'parametric')
        : opts.engine;
    // 调用方未显式指定保护区半径时，按引擎分别采用太阳码 21% / 常规码 11%
    if (!options || options.logoRadiusPct === undefined) {
        opts.logoRadiusPct = engineUsed === 'qr' ? opts.qrLogoRadiusPct : opts.wxaLogoRadiusPct;
    }
    const info = inputInfo;
    const thresh = Math.max(0.01, Math.min(0.99, opts.threshold / 100));
    const innerSize = 512, pad = Math.max(0, Math.min(256, opts.padding)), totalSize = innerSize + pad * 2;
    const scale = Math.min(innerSize / info.w, innerSize / info.h);
    const offX = pad + (innerSize - info.w * scale) / 2;
    const offY = pad + (innerSize - info.h * scale) / 2;
    const color = opts.color;
    const logoCrop = {
        cxNorm: info.cx / info.w,
        cyNorm: info.cy / info.h,
        radiusNorm: (info.outerR * 2 * (opts.logoRadiusPct / 100)) / Math.min(info.w, info.h)
    };

    let primitives: QrPrimitive[] = [];
    let order: number | null = null;
    let matrix: boolean[][] | null = null;
    let detail = '';

    if (engineUsed === 'qr') {
        const sampled = sampleQrMatrixAnchored(info, thresh, opts.qrOrderOverride);
        order = sampled.order;
        const N = sampled.order, modPx = innerSize / N;
        const qx0 = pad, qy0 = pad;
        // 间距圆角码自动识别：微信好友码等相邻深色块间带白缝，自动切换间距圆角方块 + 圆角回字框
        const effectiveStyle: QrScanStyle = (opts.qrStyle === 'square' && sampled.detectedSpacedRounded) ? 'rounded' : opts.qrStyle;
        const radFrac = Math.min(0.115, opts.logoRadiusPct / 100);
        const centerRad = innerSize * radFrac;
        const work: boolean[][] = sampled.matrix.map((row, r) => row.map((v, c) => {
            if (!v) return false;
            if (opts.qrRedrawFinders && isFinderCell(r, c, N)) return false;
            if (opts.logoMode !== 'none') {
                // 紧致方形保护区（<=11.5%），避免误删中心徽章周围的数据模块影响扫码
                const mx = (c + 0.5) * modPx - innerSize / 2, my = (r + 0.5) * modPx - innerSize / 2;
                if (Math.abs(mx) < centerRad && Math.abs(my) < centerRad) return false;
            }
            return true;
        }));
        matrix = work;
        let modCount = 0;
        if (effectiveStyle === 'square') {
            // 4-连通域拆块：每个互不相连的区块是独立矢量块，孔洞由 evenodd 保留
            const blocks = matrixBlockContours(work);
            for (const b of blocks) {
                const rings: QrPathNode[][] = [b.outer, ...b.holes].map(ring =>
                    ring.map(([gx, gy]) => ({ x: qx0 + gx * modPx, y: qy0 + gy * modPx }))
                );
                primitives.push({ kind: 'path', rings, fill: color });
                modCount += b.area;
            }
        } else if (effectiveStyle === 'rounded') {
            const gapFrac = sampled.detectedSpacedRounded ? 0.08 : 0.04;
            const szFrac = 1 - gapFrac * 2;
            const rx = modPx * (sampled.detectedSpacedRounded ? 0.24 : 0.28);
            for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
                if (!work[r][c]) continue;
                primitives.push({ kind: 'rect', x: qx0 + (c + gapFrac) * modPx, y: qy0 + (r + gapFrac) * modPx, w: modPx * szFrac, h: modPx * szFrac, radius: rx, fill: color });
                modCount++;
            }
        } else {
            for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
                if (!work[r][c]) continue;
                primitives.push({ kind: 'circle', cx: qx0 + (c + 0.5) * modPx, cy: qy0 + (r + 0.5) * modPx, r: modPx * 0.44, fill: color });
                modCount++;
            }
        }
        if (opts.qrRedrawFinders) {
            const finderStyle: QrModuleStyle = effectiveStyle === 'square' ? 'blocks' : effectiveStyle;
            primitives.push(...finderPrimitives(qx0, qy0, N, modPx, finderStyle, color));
        }
        const styleLabel = effectiveStyle === 'rounded'
            ? (sampled.detectedSpacedRounded ? '圆角间距(自动)' : '圆角方块')
            : effectiveStyle === 'dots' ? '圆点矩阵' : '标准方块';
        detail = `常规二维码 · ${N}×${N} ${styleLabel} · 码点 ${modCount}`;
    } else if (engineUsed === 'parametric') {
        const raw = runHybridRaw(info, opts, thresh, scale, offX, offY);
        const scaledD = (raw.unitD * scale);
        const scaledR = scaledD / 2;
        // 定位环内部只允许环 + 中心正圆点：过滤误落入环内的放射圆点 / 胶囊，避免中心小圆被压成扁胶囊
        const insideLocator = (x: number, y: number): boolean =>
            raw.locators.some(l => Math.hypot(x - l.cx, y - l.cy) < l.ringMidR * 0.92);
        for (const c of raw.circles) {
            if (insideLocator(c.cx, c.cy)) continue;
            primitives.push({ kind: 'circle', cx: c.cx * scale + offX, cy: c.cy * scale + offY, r: scaledR, fill: color });
        }
        if (opts.primitiveType === 'rect') {
            for (const c of raw.capsules) {
                if (insideLocator(c.cx, c.cy)) continue;
                const wRect = c.len * scale;
                primitives.push({
                    kind: 'rect',
                    x: c.cx * scale + offX - wRect / 2,
                    y: c.cy * scale + offY - scaledD / 2,
                    w: wRect, h: scaledD,
                    radius: scaledD / 2,
                    rotation: c.angleDeg,
                    fill: color
                });
            }
        } else {
            for (const c of raw.capsules) {
                if (insideLocator(c.cx, c.cy)) continue;
                primitives.push({
                    kind: 'line',
                    x1: (info.cx + c.urx * c.r1 + c.utx * c.tOffset) * scale + offX,
                    y1: (info.cy + c.ury * c.r1 + c.uty * c.tOffset) * scale + offY,
                    x2: (info.cx + c.urx * c.r2 + c.utx * c.tOffset) * scale + offX,
                    y2: (info.cy + c.ury * c.r2 + c.uty * c.tOffset) * scale + offY,
                    strokeWidth: scaledD,
                    color
                });
            }
        }
        for (const ep of raw.emblemPrimitives) primitives.push(ep);
        for (const l of raw.locators) {
            const lx = l.cx * scale + offX, ly = l.cy * scale + offY;
            const lr = l.ringMidR * scale, lw = l.ringStrokeW * opts.locStrokeScale * scale;
            const ir = l.innerR * scale, haloR = (l.ringMidR + l.ringStrokeW * 0.85) * scale;
            if (!opts.transparent) primitives.push({ kind: 'circle', cx: lx, cy: ly, r: haloR, fill: opts.bgColor });
            // 纯填充带内孔闭合曲线替代 stroke 圆环：等比缩小时环宽严格随几何缩放，不会相对变粗
            primitives.push({
                kind: 'path',
                rings: [circleRing(lx, ly, lr + lw / 2), circleRing(lx, ly, Math.max(0.1, lr - lw / 2), true)],
                fill: color,
                fillRule: 'evenodd'
            });
            primitives.push({ kind: 'circle', cx: lx, cy: ly, r: ir, fill: color });
        }
        detail = `太阳码 · 圆点 ${raw.circles.length} · 胶囊 ${raw.capsules.length} · 定位点 ${raw.locators.length} · 标志块 ${raw.emblemPrimitives.length} · D=${scaledD.toFixed(1)}`;
    } else {
        const masked = new Float32Array(info.field);
        const maskR = opts.logoMode === 'none' ? 0 : info.outerR * 2 * (opts.logoRadiusPct / 100) * 0.995;
        if (maskR > 0) {
            for (let y = 0; y < info.h; y++) for (let x = 0; x < info.w; x++) {
                if (Math.hypot(x - info.cx, y - info.cy) < maskR) masked[y * info.w + x] = 0;
            }
        }
        const cRings = traceMaskedContourRings(masked, info.w, info.h, thresh, 2.2, opts.taubinIters, opts.simplify, scale, offX, offY);
        const groups = groupContourRings(cRings);
        for (const group of groups) primitives.push({ kind: 'path', rings: group, fill: color });
        detail = `纯曲线追踪 · 独立闭合轮廓 ${groups.length}`;
    }

    const logoPart = buildLogoPrimitives(info, opts, engineUsed === 'qr', scale, offX, offY, totalSize, thresh);
    primitives = primitives.concat(logoPart.primitives);

    const scene: QrVectorScene = {
        width: totalSize, height: totalSize,
        color, transparent: opts.transparent, bgColor: opts.bgColor, bgRadius: 0, bgEnabled: !opts.transparent,
        primitives
    };
    return {
        scene,
        engineUsed,
        likelyQr: info.likelyQr,
        order,
        matrix,
        primitiveCount: primitives.length,
        detail,
        autoColorHex: info.detectedHex,
        logoCrop,
        logoSvgCenter: logoPart.logoSvgCenter
    };
}

/* =========================================================================
 * 纯 CPU 像素合成示例（无 DOM，供 UI「载入示例」与单元测试使用）
 * ========================================================================= */

export interface PixelImage { data: Uint8ClampedArray; width: number; height: number; }

const hexRgb = (hex: string): [number, number, number] => {
    const v = hex.replace('#', '');
    const n = parseInt(v.length === 3 ? v.split('').map(c => c + c).join('') : v, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

function blendPx(img: PixelImage, x: number, y: number, rgb: [number, number, number], alpha: number): void {
    if (x < 0 || y < 0 || x >= img.width || y >= img.height || alpha <= 0) return;
    const i = (y * img.width + x) * 4, a = Math.min(1, alpha);
    img.data[i] = Math.round(img.data[i] * (1 - a) + rgb[0] * a);
    img.data[i + 1] = Math.round(img.data[i + 1] * (1 - a) + rgb[1] * a);
    img.data[i + 2] = Math.round(img.data[i + 2] * (1 - a) + rgb[2] * a);
    img.data[i + 3] = 255;
}

function rasterFillRect(img: PixelImage, x0: number, y0: number, w: number, h: number, hex: string): void {
    const rgb = hexRgb(hex);
    for (let y = Math.floor(y0); y < y0 + h; y++) {
        for (let x = Math.floor(x0); x < x0 + w; x++) {
            const ax = Math.min(x + 1, x0 + w) - Math.max(x, x0);
            const ay = Math.min(y + 1, y0 + h) - Math.max(y, y0);
            blendPx(img, x, y, rgb, Math.max(0, ax * ay));
        }
    }
}

function rasterFillCircle(img: PixelImage, cx: number, cy: number, r: number, hex: string): void {
    const rgb = hexRgb(hex);
    for (let y = Math.floor(cy - r - 1); y <= Math.ceil(cy + r + 1); y++) {
        for (let x = Math.floor(cx - r - 1); x <= Math.ceil(cx + r + 1); x++) {
            const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
            if (d < r + 0.6) blendPx(img, x, y, rgb, Math.max(0, Math.min(1, r + 0.5 - d)));
        }
    }
}

function rasterSegment(img: PixelImage, x1: number, y1: number, x2: number, y2: number, lineW: number, hex: string): void {
    const rgb = hexRgb(hex), r = lineW / 2;
    const minX = Math.floor(Math.min(x1, x2) - r - 1), maxX = Math.ceil(Math.max(x1, x2) + r + 1);
    const minY = Math.floor(Math.min(y1, y2) - r - 1), maxY = Math.ceil(Math.max(y1, y2) + r + 1);
    const dx = x2 - x1, dy = y2 - y1, l2 = dx * dx + dy * dy;
    for (let y = minY; y <= maxY; y++) {
        for (let x = minX; x <= maxX; x++) {
            const t = l2 > 0 ? Math.max(0, Math.min(1, ((x + 0.5 - x1) * dx + (y + 0.5 - y1) * dy) / l2)) : 0;
            const d = Math.hypot(x + 0.5 - (x1 + t * dx), y + 0.5 - (y1 + t * dy));
            if (d < r + 0.6) blendPx(img, x, y, rgb, Math.max(0, Math.min(1, r + 0.5 - d)));
        }
    }
}

function rasterCapsuleRot(img: PixelImage, cx: number, cy: number, w: number, h: number, angleRad: number, hex: string): void {
    const half = Math.max(w, h) * 0.5 + 1;
    const ca = Math.cos(angleRad), sa = Math.sin(angleRad);
    const rgb = hexRgb(hex), r = h / 2, halfStraight = Math.max(0, w / 2 - r);
    for (let y = Math.floor(cy - half); y <= Math.ceil(cy + half); y++) {
        for (let x = Math.floor(cx - half); x <= Math.ceil(cx + half); x++) {
            const lx = (x + 0.5 - cx) * ca + (y + 0.5 - cy) * sa;
            const ly = -(x + 0.5 - cx) * sa + (y + 0.5 - cy) * ca;
            const d = Math.hypot(Math.max(0, Math.abs(lx) - halfStraight), ly);
            if (d < r + 0.6) blendPx(img, x, y, rgb, Math.max(0, Math.min(1, r + 0.5 - d)));
        }
    }
}

function rasterRing(img: PixelImage, cx: number, cy: number, r: number, lineW: number, hex: string): void {
    const rgb = hexRgb(hex), half = lineW / 2;
    for (let y = Math.floor(cy - r - lineW); y <= Math.ceil(cy + r + lineW); y++) {
        for (let x = Math.floor(cx - r - lineW); x <= Math.ceil(cx + r + lineW); x++) {
            const d = Math.abs(Math.hypot(x + 0.5 - cx, y + 0.5 - cy) - r);
            if (d < half + 0.6) blendPx(img, x, y, rgb, Math.max(0, Math.min(1, half + 0.5 - d)));
        }
    }
}

/** 用真实 qrMatrix 光栅化为标准二维码像素图（供测试与示例） */
export function rasterizeQrMatrix(m: QrMatrix, modulePx = 14, padPx = 28, fg = '#1c2230', bg = '#ffffff'): PixelImage {
    const size = m.size * modulePx + padPx * 2;
    const img: PixelImage = { data: new Uint8ClampedArray(size * size * 4), width: size, height: size };
    rasterFillRect(img, 0, 0, size, size, bg);
    for (let r = 0; r < m.size; r++) {
        for (let c = 0; c < m.size; c++) {
            if (m.cells[r][c]) rasterFillRect(img, padPx + c * modulePx, padPx + r * modulePx, modulePx, modulePx, fg);
        }
    }
    return img;
}

/** 太阳码合成像素图：同心圆定位点、放射圆点/胶囊、专属标志曲线与中心 Logo（移植自 wxacode-svg-studio） */
export function createSampleWxacodePixels(theme: 'classic' | 'wechat' | 'blue' = 'classic'): PixelImage {
    const palette = theme === 'wechat'
        ? { fg: '#07c160', bg: '#ffffff', logoBg: '#06ad56', logoFg: '#ffffff' }
        : theme === 'blue'
            ? { fg: '#1677ff', bg: '#ffffff', logoBg: '#0958d9', logoFg: '#ffffff' }
            : { fg: '#18181b', bg: '#ffffff', logoBg: '#07c160', logoFg: '#ffffff' };
    const size = 512;
    const img: PixelImage = { data: new Uint8ClampedArray(size * size * 4), width: size, height: size };
    rasterFillRect(img, 0, 0, size, size, palette.bg);

    const cx = size / 2, cy = size / 2, outerR = size * 0.45, innerR = size * 0.22, unitD = 7.2;
    let seed = theme === 'wechat' ? 2026 : theme === 'blue' ? 8848 : 4242;
    const rand = (): number => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };

    const locDist = outerR * 0.72;
    const locators = [-135, -45, 135].map(deg => {
        const a = (deg * Math.PI) / 180;
        return { x: cx + Math.cos(a) * locDist, y: cy + Math.sin(a) * locDist };
    });
    const brAngle = (45 * Math.PI) / 180;
    const brMark = { x: cx + Math.cos(brAngle) * locDist, y: cy + Math.sin(brAngle) * locDist };
    const nearSpecial = (x: number, y: number, margin: number): boolean =>
        locators.some(l => Math.hypot(x - l.x, y - l.y) < outerR * 0.215 + margin) ||
        Math.hypot(x - brMark.x, y - brMark.y) < outerR * 0.145 + margin;

    const rayCount = 84;
    for (let i = 0; i < rayCount; i++) {
        const angle = (i / rayCount) * Math.PI * 2;
        const cosA = Math.cos(angle), sinA = Math.sin(angle);
        let r = innerR + unitD * 2.1;
        while (r < outerR - unitD * 0.8) {
            const isDot = rand() < 0.42;
            const len = isDot ? unitD : unitD * (1.8 + Math.floor(rand() * 3) * 0.9);
            const rEnd = Math.min(r + len, outerR), actualLen = rEnd - r, rMid = (r + rEnd) / 2;
            if (!nearSpecial(cx + cosA * r, cy + sinA * r, 4) && !nearSpecial(cx + cosA * rEnd, cy + sinA * rEnd, 4)) {
                if (rand() > 0.36 && actualLen >= unitD * 0.9) {
                    if (actualLen <= unitD * 1.15) rasterFillCircle(img, cx + cosA * rMid, cy + sinA * rMid, unitD / 2, palette.fg);
                    else rasterCapsuleRot(img, cx + cosA * rMid, cy + sinA * rMid, actualLen, unitD, angle, palette.fg);
                }
            }
            r = rEnd + unitD * (1.15 + rand() * 0.8);
        }
    }

    for (const l of locators) {
        rasterFillCircle(img, l.x, l.y, outerR * 0.21, palette.bg);
        rasterRing(img, l.x, l.y, outerR * 0.155, outerR * 0.036, palette.fg);
        rasterFillCircle(img, l.x, l.y, outerR * 0.072, palette.fg);
    }

    // 右下专属标志曲线（两段三次贝塞尔曲线按圆头线采样）
    rasterFillCircle(img, brMark.x, brMark.y, outerR * 0.135, palette.bg);
    const mr = outerR * 0.068;
    const cubic = (p0: GridXY, p1: GridXY, p2: GridXY, p3: GridXY, t: number): GridXY => {
        const mt = 1 - t;
        return [
            mt * mt * mt * p0[0] + 3 * mt * mt * t * p1[0] + 3 * mt * t * t * p2[0] + t * t * t * p3[0],
            mt * mt * mt * p0[1] + 3 * mt * mt * t * p1[1] + 3 * mt * t * t * p2[1] + t * t * t * p3[1]
        ];
    };
    const segs: [GridXY, GridXY, GridXY, GridXY][] = [
        [[0, -mr * 1.05], [mr * 1.15, -mr * 1.05], [mr * 1.15, mr * 0.05], [0, 0]],
        [[0, 0], [-mr * 1.15, -mr * 0.05], [-mr * 1.15, mr * 1.05], [0, mr * 1.05]]
    ];
    for (const [a, b, c, d] of segs) {
        let prev: GridXY = [brMark.x + a[0], brMark.y + a[1]];
        for (let s = 1; s <= 24; s++) {
            const p = cubic(a, b, c, d, s / 24);
            const cur: GridXY = [brMark.x + p[0], brMark.y + p[1]];
            rasterSegment(img, prev[0], prev[1], cur[0], cur[1], outerR * 0.028, palette.fg);
            prev = cur;
        }
    }

    // 中心 Logo（圆形徽标 + 弧光 + 高光点）
    rasterFillCircle(img, cx, cy, innerR, palette.bg);
    rasterFillCircle(img, cx, cy, innerR * 0.85, palette.logoBg);
    let prevArc: GridXY = [cx + Math.cos(0.2 * Math.PI) * innerR * 0.42, cy + Math.sin(0.2 * Math.PI) * innerR * 0.42];
    for (let s = 1; s <= 36; s++) {
        const a = (0.2 + (1.55 - 0.2) * (s / 36)) * Math.PI;
        const cur: GridXY = [cx + Math.cos(a) * innerR * 0.42, cy + Math.sin(a) * innerR * 0.42];
        rasterSegment(img, prevArc[0], prevArc[1], cur[0], cur[1], size * 0.018, palette.logoFg);
        prevArc = cur;
    }
    rasterFillCircle(img, cx + innerR * 0.14, cy - innerR * 0.14, innerR * 0.12, palette.logoFg);
    return img;
}

/** 新版小圆点太阳码绘制核心：真图小圆点大间隙同心圆定位点 + 4:30 方向 S 标志 + 纯矢量中心 Logo 素材 */
function drawTinyDotWxacode(img: PixelImage, cx: number, cy: number, outerR: number, theme: 'classic' | 'wechat' | 'blue' = 'classic'): void {
    const palette = theme === 'wechat'
        ? { fg: '#07c160', bg: '#ffffff', logoBg: '#06ad56', logoFg: '#ffffff' }
        : theme === 'blue'
            ? { fg: '#1677ff', bg: '#ffffff', logoBg: '#0958d9', logoFg: '#ffffff' }
            : { fg: '#111827', bg: '#ffffff', logoBg: '#07c160', logoFg: '#ffffff' };
    const innerR = outerR * 0.48;
    const unitD = outerR * 0.032;
    let seed = theme === 'wechat' ? 2026 : theme === 'blue' ? 8848 : 4242;
    const rand = (): number => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };

    const locDist = outerR * 0.72;
    const locators = [-135, -45, 135].map(deg => {
        const a = (deg * Math.PI) / 180;
        return { x: cx + Math.cos(a) * locDist, y: cy + Math.sin(a) * locDist };
    });
    const brAngle = (45 * Math.PI) / 180;
    const brMark = { x: cx + Math.cos(brAngle) * locDist, y: cy + Math.sin(brAngle) * locDist };
    const nearSpecial = (x: number, y: number, margin: number): boolean =>
        locators.some(l => Math.hypot(x - l.x, y - l.y) < outerR * 0.215 + margin) ||
        Math.hypot(x - brMark.x, y - brMark.y) < outerR * 0.145 + margin;

    const rayCount = 80;
    for (let i = 0; i < rayCount; i++) {
        const angle = (i / rayCount) * Math.PI * 2, cosA = Math.cos(angle), sinA = Math.sin(angle);
        let r = innerR + unitD * 2.1;
        while (r < outerR - unitD * 0.8) {
            const isDot = rand() < 0.42;
            const len = isDot ? unitD : unitD * (1.8 + Math.floor(rand() * 3) * 0.9);
            const rEnd = Math.min(r + len, outerR), actualLen = rEnd - r, rMid = (r + rEnd) / 2;
            if (!nearSpecial(cx + cosA * r, cy + sinA * r, 3) && !nearSpecial(cx + cosA * rEnd, cy + sinA * rEnd, 3)) {
                if (rand() > 0.36 && actualLen >= unitD * 0.9) {
                    if (actualLen <= unitD * 1.15) rasterFillCircle(img, cx + cosA * rMid, cy + sinA * rMid, unitD / 2, palette.fg);
                    else rasterCapsuleRot(img, cx + cosA * rMid, cy + sinA * rMid, actualLen, unitD, angle, palette.fg);
                }
            }
            r = rEnd + unitD * (1.2 + rand() * 0.75);
        }
    }

    // 真图小圆点大间隙同心圆定位点
    for (const l of locators) {
        rasterFillCircle(img, l.x, l.y, outerR * 0.21, palette.bg);
        rasterRing(img, l.x, l.y, outerR * 0.148, outerR * 0.036, palette.fg);
        rasterFillCircle(img, l.x, l.y, outerR * 0.034, palette.fg);
    }

    // 4:30 方向 S 曲线专属标志（圆头细线）
    rasterFillCircle(img, brMark.x, brMark.y, outerR * 0.135, palette.bg);
    const mr = outerR * 0.068;
    const cubic = (p0: GridXY, p1: GridXY, p2: GridXY, p3: GridXY, t: number): GridXY => {
        const mt = 1 - t;
        return [
            mt * mt * mt * p0[0] + 3 * mt * mt * t * p1[0] + 3 * mt * t * t * p2[0] + t * t * t * p3[0],
            mt * mt * mt * p0[1] + 3 * mt * mt * t * p1[1] + 3 * mt * t * t * p2[1] + t * t * t * p3[1]
        ];
    };
    const segs: [GridXY, GridXY, GridXY, GridXY][] = [
        [[0, -mr * 1.05], [mr * 1.15, -mr * 1.05], [mr * 1.15, mr * 0.05], [0, 0]],
        [[0, 0], [-mr * 1.15, -mr * 0.05], [-mr * 1.15, mr * 1.05], [0, mr * 1.05]]
    ];
    for (const [a, b, c, d] of segs) {
        let prev: GridXY = [brMark.x + a[0], brMark.y + a[1]];
        for (let s = 1; s <= 24; s++) {
            const p = cubic(a, b, c, d, s / 24);
            const cur: GridXY = [brMark.x + p[0], brMark.y + p[1]];
            rasterSegment(img, prev[0], prev[1], cur[0], cur[1], outerR * 0.028, palette.fg);
            prev = cur;
        }
    }

    // 中心 Logo（彩色圆底 + 白色 C 弧胶囊 + 白点）——纯矢量 Logo 引擎的典型素材
    rasterFillCircle(img, cx, cy, innerR, palette.bg);
    rasterFillCircle(img, cx, cy, innerR * 0.85, palette.logoBg);
    let prevArc: GridXY = [cx + Math.cos(0.2 * Math.PI) * innerR * 0.42, cy + Math.sin(0.2 * Math.PI) * innerR * 0.42];
    for (let s = 1; s <= 40; s++) {
        const a = (0.2 + (1.55 - 0.2) * (s / 40)) * Math.PI;
        const cur: GridXY = [cx + Math.cos(a) * innerR * 0.42, cy + Math.sin(a) * innerR * 0.42];
        rasterSegment(img, prevArc[0], prevArc[1], cur[0], cur[1], outerR * 0.038, palette.logoFg);
        prevArc = cur;
    }
    rasterFillCircle(img, cx + innerR * 0.14, cy - innerR * 0.14, innerR * 0.12, palette.logoFg);
}

/** 新版小圆点大间隙太阳码示例（512×512） */
export function createTinyDotWxacodePixels(theme: 'classic' | 'wechat' | 'blue' = 'classic'): PixelImage {
    const size = 512;
    const img: PixelImage = { data: new Uint8ClampedArray(size * size * 4), width: size, height: size };
    rasterFillRect(img, 0, 0, size, size, '#ffffff');
    drawTinyDotWxacode(img, size / 2, size / 2, size * 0.4375, theme);
    return img;
}

/** 双码海报示例（920×560）：顶部标题条 + 左侧小圆点太阳码 + 右侧真实标准二维码 + 底部说明文字条 */
export function createSamplePosterPixels(): PixelImage {
    const W = 920, H = 560;
    const img: PixelImage = { data: new Uint8ClampedArray(W * H * 4), width: W, height: H };
    rasterFillRect(img, 0, 0, W, H, '#ffffff');
    rasterFillRect(img, 0, 0, W, 110, '#f3f4f6');
    // 文字用中灰细条模拟（不干扰码定位检测）
    rasterFillRect(img, 280, 40, 360, 18, '#4b5563');
    rasterFillRect(img, 230, 80, 460, 10, '#9ca3af');
    rasterFillRect(img, 160, 520, 180, 8, '#6b7280');
    rasterFillRect(img, 580, 520, 180, 8, '#6b7280');

    drawTinyDotWxacode(img, 250, 325, 165, 'classic');

    const m = qrMatrix(QR_DEMO_URL, 'M');
    if (m) {
        const x0 = 540, y0 = 195, size = 260, mod = size / m.size;
        for (let r = 0; r < m.size; r++) {
            for (let c = 0; c < m.size; c++) {
                if (m.cells[r][c]) rasterFillRect(img, x0 + c * mod, y0 + r * mod, mod, mod, '#111827');
            }
        }
    }
    return img;
}

/** 把一张标准 QR 矩阵渲染成像素图后重新转回场景（测试/工具辅助） */
export type { QrMatrix };
