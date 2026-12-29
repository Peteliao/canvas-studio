/* 图片识码转矢量引擎：太阳码混合重建 / 常规 QR 矩阵重建 / 通用曲线矢量化
 * 严格模式纯函数模块：不依赖 DOM / Canvas，输入输出均为纯数据，便于单元测试与离线运行。 */
import clipping from 'polygon-clipping';
import { detectBarcodeRegions, vectorizeBarcodeRegion } from './barcode-vectorize';
import { fitClosedRingBeziers } from './bezier-fit';
import { bilateralFilterRgb, fitBackgroundGradient, quantizeLabColors, type BgSample } from './logo-core';
import {
    GridCell, QrFill, QrMatrix, QrPathNode, QrPrimitive, QrVectorScene,
    QR_DEMO_URL, circleRing, finderPrimitives, isFinderCell, matrixBlockContours, qrMatrix
} from './qr-core';
import type { QrModuleStyle } from './qr-core';

export type VectorEngine = 'auto' | 'parametric' | 'qr' | 'contour' | 'barcode';
export type LogoMode = 'original' | 'none' | 'vector' | 'blank' | 'custom';
export type QrScanStyle = 'square' | 'rounded' | 'dots' | 'liquid';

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
    /** 高清原图 Logo ROI 直采数据（srcX0/srcY0/srcW/srcH 为相对 info 工作分辨率坐标） */
    logoRoi?: {
        data: ArrayLike<number>; width: number; height: number;
        srcX0: number; srcY0: number; srcW: number; srcH: number;
    };
}

export interface QrVectorizeOptions {
    engine: VectorEngine;
    threshold: number;
    invert: boolean;
    unitScale: number;
    locStrokeScale: number;
    /** 太阳码 4:30 徽章 S 曲线粗细倍率（0.5–1.6×） */
    badgeStrokeScale: number;
    /** 4:30 徽章保留原图 RGB 原色（关闭时跟随用户前景色，便于单色印刷） */
    preserveBadgeColor: boolean;
    primitiveType: 'rect' | 'line';
    detectLocators: boolean;
    preserveEmblem: boolean;
    qrStyle: QrScanStyle | 'auto';
    /** 定位框风格与码点风格解耦：auto 跟随有效码点风格 */
    qrFinderStyle?: 'auto' | QrModuleStyle;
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
    /** 已缓存的中心 Logo v9 矢量结果（仅 padding 变化时平移坐标，避免重复双边滤波与 CIELAB 聚类） */
    logoVectorCache?: { primitives: QrPrimitive[]; logoTypeHint?: 'vector' | 'photo'; pad: number };
    /** 一维条码已知倾角（来自 detectAllCodesPixels，单位度） */
    barcodeAngle?: number;
    /** 一维条码显式 ROI 框（避免 info.minX..maxX 把旁边文字/阴影框进来） */
    barcodeBox?: { x: number; y: number; w: number; h: number };
    /** 一维条码高清像素源（绕开 512px 工作分辨率瓶颈） */
    barcodeSource?: { data: ArrayLike<number>; width: number; height: number };
    /** 调用方预计算的 classifyAutoEngine 结果，避免 runScan 与 vectorizeImage 重复执行 */
    preclassifiedAuto?: { engine: 'qr' | 'parametric' | 'barcode'; qrScore: number; wxScore: number; reason: string };
}

export const DEFAULT_VECTORIZE_OPTIONS: QrVectorizeOptions = {
    engine: 'auto',
    threshold: 50,
    invert: false,
    unitScale: 1,
    locStrokeScale: 1,
    badgeStrokeScale: 1,
    preserveBadgeColor: true,
    primitiveType: 'rect',
    detectLocators: true,
    preserveEmblem: true,
    qrStyle: 'auto',
    qrFinderStyle: 'auto',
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
    engineUsed: 'parametric' | 'qr' | 'contour' | 'barcode';
    likelyQr: boolean;
    order: number | null;
    matrix: boolean[][] | null;
    primitiveCount: number;
    detail: string;
    autoColorHex: string;
    /** 用于从原始分辨率图片裁剪圆形 Logo 的归一化参数（相对源图） */
    logoCrop: { cxNorm: number; cyNorm: number; radiusNorm: number };
    logoSvgCenter: { cx: number; cy: number; r: number };
    /** 常规 QR 三回字锚点（供滑块对比精确对齐原图码区） */
    anchor?: QrFinderAnchor | null;
    /** 常规码保护区实际生效半径（百分比；上限 11.5%，避免静默截断） */
    effectiveLogoRadiusPct?: number;
    /** 复杂照片/3D 头像提示：vector 建议纯矢量，photo 推荐保留原图高清圆形裁切 */
    logoTypeHint?: 'vector' | 'photo';
    /** 太阳码吸附到的官方射线网格（36/54/72） */
    rayGrid?: RayGridFit | null;
    /** 太阳码 3 定位环反推的码盘圆心（工作坐标） */
    center?: { cx: number; cy: number };
    /** 是否触发了 Pass 2 透视拉正（供单测硬断言正面 fixture === false） */
    pass2Used?: boolean;
    /** 一维条码是否成功提取/解码（false 时禁止插入画布） */
    barcodeOk?: boolean;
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
    // 前景色采样：剔除高饱和度彩色离群像素（绿色 4:30 徽章 / 金色 Logo），取低色度主簇中位数
    const neutralR: number[] = [], neutralG: number[] = [], neutralB: number[] = [];
    const chromaR: number[] = [], chromaG: number[] = [], chromaB: number[] = [];
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            const i = y * w + x, s = field[i];
            if (s > 0.5) {
                if (x < minX) minX = x; if (x > maxX) maxX = x;
                if (y < minY) minY = y; if (y > maxY) maxY = y;
                const nx = (x - w / 2) / (w / 2), ny = (y - h / 2) / (h / 2);
                const rn = Math.hypot(nx, ny);
                if (rn > 0.42 && rn < 0.96 && s > 0.65) {
                    const p = i * 4, r = data[p] || 0, g = data[p + 1] || 0, b = data[p + 2] || 0;
                    const hi = Math.max(r, g, b), sat = hi - Math.min(r, g, b);
                    if (sat <= 45 && sat <= hi * 0.30) { neutralR.push(r); neutralG.push(g); neutralB.push(b); }
                    else { chromaR.push(r); chromaG.push(g); chromaB.push(b); }
                }
            }
        }
    }
    // 中性主簇存在时优先采用（黑/灰码 + 彩色徽章）；纯彩色码（如微信绿码）取色度样本主簇中位数
    let detectedHex = '#111827';
    if (neutralR.length >= Math.max(12, (neutralR.length + chromaR.length) * 0.22)) {
        detectedHex = rgbToHex(median(neutralR, 24), median(neutralG, 24), median(neutralB, 24));
    } else if (chromaR.length >= 12) {
        const bins = new Map<string, { n: number; r: number[]; g: number[]; b: number[] }>();
        for (let k = 0; k < chromaR.length; k++) {
            const key = `${chromaR[k] >> 5},${chromaG[k] >> 5},${chromaB[k] >> 5}`;
            let e = bins.get(key);
            if (!e) bins.set(key, e = { n: 0, r: [], g: [], b: [] });
            e.n++; e.r.push(chromaR[k]); e.g.push(chromaG[k]); e.b.push(chromaB[k]);
        }
        let best: { n: number; r: number[]; g: number[]; b: number[] } | null = null;
        for (const e of bins.values()) if (!best || e.n > best.n) best = e;
        if (best) detectedHex = rgbToHex(median(best.r, 24), median(best.g, 24), median(best.b, 24));
    }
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
                if (ratio > 1.24) continue;
                const C = p[pair.c], A = p[pair.a], B = p[pair.b];
                const cosAng = Math.abs(((A.cx - C.cx) * (B.cx - C.cx) + (A.cy - C.cy) * (B.cy - C.cy)) / (pair.da * pair.db));
                if (cosAng > 0.30) continue;
                // (TL->TR) x (TL->BL) > 0 判定右手/左手方向，锁定 TR 与 BL
                const cross = (A.cx - C.cx) * (B.cy - C.cy) - (A.cy - C.cy) * (B.cx - C.cx);
                const TR = cross > 0 ? A : B;
                const BL = cross > 0 ? B : A;
                const score = pair.da + pair.db - Math.abs(pair.da - pair.db) * 2 - cosAng * 80;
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

/* ---------- 4 点单应透视矫正 + 5×5 校正图形 + 时序图形校验 ---------- */

/** 求解 8 未知数单应矩阵 H（行优先 3×3，H[8]=1），把模块坐标 (c,r) 映射到图像坐标 (x,y) */
export function solveHomography(src: readonly [number, number][], dst: readonly [number, number][]): number[] | null {
    if (src.length < 4 || dst.length < 4) return null;
    const A: number[][] = [];
    for (let i = 0; i < 4; i++) {
        const [u, v] = src[i], [x, y] = dst[i];
        A.push([u, v, 1, 0, 0, 0, -x * u, -x * v, x]);
        A.push([0, 0, 0, u, v, 1, -y * u, -y * v, y]);
    }
    for (let col = 0; col < 8; col++) {
        let piv = col;
        for (let row = col + 1; row < 8; row++) if (Math.abs(A[row][col]) > Math.abs(A[piv][col])) piv = row;
        if (Math.abs(A[piv][col]) < 1e-9) return null;
        if (piv !== col) { const t = A[col]; A[col] = A[piv]; A[piv] = t; }
        const div = A[col][col];
        for (let j = col; j <= 8; j++) A[col][j] /= div;
        for (let row = 0; row < 8; row++) {
            if (row === col) continue;
            const f = A[row][col];
            if (Math.abs(f) < 1e-12) continue;
            for (let j = col; j <= 8; j++) A[row][j] -= f * A[col][j];
        }
    }
    return [A[0][8], A[1][8], A[2][8], A[3][8], A[4][8], A[5][8], A[6][8], A[7][8], 1];
}

export function applyHomography(H: readonly number[], x: number, y: number): [number, number] {
    const w = H[6] * x + H[7] * y + H[8];
    const k = Math.abs(w) < 1e-9 ? 1 : 1 / w;
    return [(H[0] * x + H[1] * y + H[2]) * k, (H[3] * x + H[4] * y + H[5]) * k];
}

/** 在理论位置 (N-7, N-7) 附近搜索 5×5 右下校正图形（中心 1 黑、内 3×3 白、外 5×5 黑） */
export function findAlignmentPattern(
    field: Float32Array, w: number, h: number, thresh: number, anchor: QrFinderAnchor, N: number
): { cx: number; cy: number; score: number } | null {
    if (N < 25) return null;
    const span = N - 7;
    const ux = (anchor.TR.cx - anchor.TL.cx) / span, uy = (anchor.TR.cy - anchor.TL.cy) / span;
    const vx = (anchor.BL.cx - anchor.TL.cx) / span, vy = (anchor.BL.cy - anchor.TL.cy) / span;
    const m = (Math.hypot(ux, uy) + Math.hypot(vx, vy)) * 0.5;
    // TL 定位中心位于模块索引 3，右下校正图形中心位于模块索引 N-7，两者相距 (N-7)-3 = N-10 模块（原误用 N-7 多走了 3 模块）
    const offSteps = N - 10;
    const tx = anchor.TL.cx + offSteps * ux + offSteps * vx;
    const ty = anchor.TL.cy + offSteps * uy + offSteps * vy;
    const scoreAt = (cx: number, cy: number): number => {
        const at = (mx: number, my: number): number => sampleBilinear(field, w, h, cx + mx * m, cy + my * m);
        let score = 0;
        score += at(0, 0) >= thresh ? 1 : -2;                    // 中心黑
        for (const [ox, oy] of [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]]) {
            score += at(ox, oy) < thresh ? 1 : -1;               // 3×3 白环
        }
        for (const [ox, oy] of [[-2, 0], [2, 0], [0, -2], [0, 2], [-2, -2], [2, -2], [-2, 2], [2, 2]]) {
            score += at(ox, oy) >= thresh ? 1 : -1;              // 外 5×5 黑框
        }
        return score;
    };
    let maxScore = -1, tieCount = 0, sumX = 0, sumY = 0;
    const step = Math.max(0.3, m * 0.16);
    const range = m * 2.2;
    for (let dy = -range; dy <= range; dy += step) {
        for (let dx = -range; dx <= range; dx += step) {
            const cx = tx + dx, cy = ty + dy;
            const score = scoreAt(cx, cy);
            if (score > maxScore) { maxScore = score; tieCount = 1; sumX = cx; sumY = cy; }
            else if (score === maxScore) { tieCount++; sumX += cx; sumY += cy; }
        }
    }
    if (maxScore < 11 || !tieCount) return null;
    // 离散模板分数为平顶平台：取所有满分点的质心作为中心，避免取平台首点（左上角）造成的单向偏置
    return { cx: sumX / tieCount, cy: sumY / tieCount, score: maxScore };
}

/** 第 6 行 / 第 6 列时序图形黑白交替吻合度（交叉验证 17+4V 阶数） */
export function timingPatternScore(matrix: readonly (readonly boolean[])[]): number {
    const N = matrix.length;
    if (N < 21) return 0;
    let hit = 0, tot = 0;
    for (let c = 8; c <= N - 9; c++) { if (matrix[6][c] === (c % 2 === 0)) hit++; tot++; }
    for (let r = 8; r <= N - 9; r++) { if (matrix[r][6] === (r % 2 === 0)) hit++; tot++; }
    return tot ? hit / tot : 0;
}

export interface QrAnchorSampleResult {
    matrix: boolean[][];
    order: number;
    anchor: QrFinderAnchor | null;
    /** 自动识别相邻深色块间存在白色间隙的圆角间距码（如微信好友二维码） */
    detectedSpacedRounded: boolean;
    /** 实测模块风格（square / rounded / dots） */
    detectedStyle?: QrScanStyle;
    /** 从原墨量场反推的模块占格比（夹紧到 [0.45, 1]） */
    measuredDotScale?: number;
    /** 从原墨量场反推的圆角半径比例（夹紧到 [0, 0.5]） */
    measuredRoundedRadius?: number;
    /** 实测码点网格相对采样格中心的系统偏移（像素；缩放/像素对齐误差），用于迁移二次采样 */
    gridOffsetX?: number;
    gridOffsetY?: number;
    /** 各模块格 (r,c) 中心的原图坐标与当格宽高（供徽章检测等二次采样复用同一几何） */
    coord?: (r: number, c: number) => { x: number; y: number; dx: number; dy: number };
}

/** 回字/校正图形锚定采样 + 4 点单应透视矫正 + 时序图形阶数校验 + 局部自适应双路优选 */
export function sampleQrMatrixAnchored(info: QrImageInfo, thresh: number, orderOverride = 0): QrAnchorSampleResult {
    const { w, h, field, minX, minY, maxX, maxY } = info;
    const qrW = maxX - minX + 1, qrH = maxY - minY + 1;
    const anchor = detectQrFindersAndOrder(field, w, h, thresh);
    let N = orderOverride >= 21
        ? Math.min(177, Math.round(orderOverride))
        : (anchor ? anchor.N : estimateQrModuleCount(field, w, h, minX, minY, maxX, maxY, thresh));

    const buildHom = (n: number): { H: number[] | null; align: { cx: number; cy: number; score: number } | null } => {
        if (!anchor || n < 25) return { H: null, align: null };
        const align = findAlignmentPattern(field, w, h, thresh, anchor, n);
        if (!align) return { H: null, align: null };
        const H = solveHomography(
            [[3, 3], [n - 4, 3], [3, n - 4], [n - 7, n - 7]],
            [[anchor.TL.cx, anchor.TL.cy], [anchor.TR.cx, anchor.TR.cy], [anchor.BL.cx, anchor.BL.cy], [align.cx, align.cy]]
        );
        return { H, align };
    };
    let { H } = buildHom(N);

    const makeModCoord = (n: number, hom: number[] | null) => (r: number, c: number): { x: number; y: number; dx: number; dy: number } => {
        const span = n - 7;
        if (hom) {
            const [x, y] = applyHomography(hom, c, r);
            return {
                x, y,
                dx: Math.hypot(hom[0], hom[3]) || Math.max(1, qrW / n),
                dy: Math.hypot(hom[1], hom[4]) || Math.max(1, qrH / n)
            };
        }
        if (anchor && n > 7) {
            const u = (c - 3) / span, v = (r - 3) / span;
            return {
                x: anchor.TL.cx + u * (anchor.TR.cx - anchor.TL.cx) + v * (anchor.BL.cx - anchor.TL.cx),
                y: anchor.TL.cy + u * (anchor.TR.cy - anchor.TL.cy) + v * (anchor.BL.cy - anchor.TL.cy),
                dx: Math.hypot(anchor.TR.cx - anchor.TL.cx, anchor.TR.cy - anchor.TL.cy) / span,
                dy: Math.hypot(anchor.BL.cx - anchor.TL.cx, anchor.BL.cy - anchor.TL.cy) / span
            };
        }
        const cw = qrW / n, ch = qrH / n;
        return { x: minX + (c + 0.5) * cw, y: minY + (r + 0.5) * ch, dx: cw, dy: ch };
    };

    const sampleWith = (srcField: Float32Array, srcThresh: number, n: number, hom: number[] | null): boolean[][] => {
        const coord = makeModCoord(n, hom);
        const m: boolean[][] = [];
        for (let r = 0; r < n; r++) {
            const row: boolean[] = [];
            for (let c = 0; c < n; c++) {
                const pt = coord(r, c);
                const ox = pt.dx * 0.14, oy = pt.dy * 0.14;
                const avg = (
                    sampleBilinear(srcField, w, h, pt.x, pt.y) * 2 +
                    sampleBilinear(srcField, w, h, pt.x - ox, pt.y) +
                    sampleBilinear(srcField, w, h, pt.x + ox, pt.y) +
                    sampleBilinear(srcField, w, h, pt.x, pt.y - oy) +
                    sampleBilinear(srcField, w, h, pt.x, pt.y + oy)
                ) / 6;
                row.push(avg >= srcThresh);
            }
            m.push(row);
        }
        return m;
    };

    const forceFinders = (m: boolean[][]): boolean[][] => {
        const n = m.length;
        // 强制 ISO/IEC 18004 三个 7×7 回字与 1 模块白边分隔符完整性（保证可扫）
        for (const [r0, c0] of [[0, 0], [0, n - 7], [n - 7, 0]]) {
            for (let dr = 0; dr < 7; dr++) for (let dc = 0; dc < 7; dc++) {
                const onOuter = dr === 0 || dr === 6 || dc === 0 || dc === 6;
                const onInner = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
                m[r0 + dr][c0 + dc] = onOuter || onInner;
            }
        }
        for (let i = 0; i <= 7; i++) {
            m[7][i] = false; m[i][7] = false;                        // TL 分隔符
            m[7][n - 8 + i] = false; m[i][n - 8] = false;            // TR 分隔符
            m[n - 8][i] = false; m[n - 8 + i][7] = false;            // BL 分隔符
        }
        return m;
    };

    let matrix = forceFinders(sampleWith(field, thresh, N, H));
    // 时序图形交叉验证阶数，避免定位框胀缩导致吸附错 17+4V
    if (!orderOverride && anchor) {
        let bestN = N, bestScore = timingPatternScore(matrix);
        for (const cand of [N - 4, N + 4]) {
            if (cand < 21 || cand > 177) continue;
            const next = buildHom(cand);
            const s = timingPatternScore(forceFinders(sampleWith(field, thresh, cand, next.H)));
            if (s > bestScore + 0.22) { bestScore = s; bestN = cand; H = next.H; }
        }
        if (bestN !== N) { N = bestN; matrix = forceFinders(sampleWith(field, thresh, N, H)); }
    }
    // 平拍二维码三点仿射已严格精确；仅当四点单应 H 的时序线吻合度严格优于仿射（真实透视）时才启用 H，
    // 防止微小校正点定位残差弯曲局部网格（影响孤立点圆角测量与中心徽章格采样）
    if (H && anchor) {
        const matrixAff = forceFinders(sampleWith(field, thresh, N, null));
        if (timingPatternScore(matrixAff) >= timingPatternScore(matrix)) {
            H = null; matrix = matrixAff;
        }
    }
    // 全局墨量场结构较弱时，用积分图局部自适应场双路优选（阴影 / 渐变 / 照片背景）
    if (info.rgba && timingPatternScore(matrix) < 0.78) {
        const adapt = buildAdaptiveFieldAndBin(info.rgba, w, h);
        const adaptiveMatrix = forceFinders(sampleWith(adapt.field, 0.5, N, H));
        if (timingPatternScore(adaptiveMatrix) > timingPatternScore(matrix) + 0.04) matrix = adaptiveMatrix;
    }
    const modCoord = makeModCoord(N, H);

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
    const measured = measureModuleStyle(info, matrix, modCoord, thresh, detectedSpacedRounded);
    return { matrix, order: N, anchor, detectedSpacedRounded, ...measured, coord: modCoord };
}

/**
 * 在孤立深色模块（4-邻域全白）上沿水平/对角射线探测半阈值等值线，反推真实码点占格比与圆角半径，
 * 严格区分 square / rounded / dots，避免把所有带白缝的码归为 rounded。
 * 关键点：射线双向对径测量（+x/-x、+y/-y）并以实测墨迹中心为原点测对角线，
 * 抵消采样格与原始码点网格之间的亚像素整体偏移（缩放/像素对齐误差），避免单边射线把偏移误算进码点尺寸。
 */
export function measureModuleStyle(
    info: QrImageInfo, matrix: readonly (readonly boolean[])[],
    modCoord: (r: number, c: number) => { x: number; y: number; dx: number; dy: number },
    thresh: number, spaced = false
): { detectedStyle: QrScanStyle; measuredDotScale: number; measuredRoundedRadius: number; gridOffsetX?: number; gridOffsetY?: number } {
    const { w, h, field } = info;
    const N = matrix.length;
    const dotScales: number[] = [], rhos: number[] = [], radii: number[] = [], offXs: number[] = [], offYs: number[] = [];
    const rayCross = (x: number, y: number, ux: number, uy: number, step: number, half: number, maxT: number): number => {
        let prev = sampleBilinear(field, w, h, x, y);
        for (let t = step; t <= maxT; t += step) {
            const v = sampleBilinear(field, w, h, x + ux * t, y + uy * t);
            if (prev >= half && v < half) return t - step * (v - half) / Math.max(1e-6, prev - v);
            prev = v;
        }
        return maxT;
    };
    for (let r = 1; r < N - 1; r++) {
        for (let c = 1; c < N - 1; c++) {
            if (!matrix[r][c] || isFinderCell(r, c, N)) continue;
            if ((r <= 7 && c <= 7) || (r <= 7 && c >= N - 8) || (r >= N - 8 && c <= 7)) continue;
            // 4-邻域全白：孤立深色模块
            if (matrix[r - 1][c] || matrix[r + 1][c] || matrix[r][c - 1] || matrix[r][c + 1]) continue;
            const p = modCoord(r, c);
            const m = (p.dx + p.dy) * 0.5;
            if (m < 2.5) continue;
            const v0 = sampleBilinear(field, w, h, p.x, p.y);
            if (v0 < Math.max(0.5, thresh + 0.05)) continue;
            const white = Math.min(
                sampleBilinear(field, w, h, p.x - m * 0.54, p.y),
                sampleBilinear(field, w, h, p.x + m * 0.54, p.y),
                sampleBilinear(field, w, h, p.x, p.y - m * 0.54),
                sampleBilinear(field, w, h, p.x, p.y + m * 0.54)
            );
            if (white > thresh) continue;
            const half = Math.max(thresh * 0.9, (v0 + white) * 0.5);
            const step = m * 0.02;
            const maxT = m * 0.56;
            const rxP = rayCross(p.x, p.y, 1, 0, step, half, maxT);
            const rxN = rayCross(p.x, p.y, -1, 0, step, half, maxT);
            const ryP = rayCross(p.x, p.y, 0, 1, step, half, maxT);
            const ryN = rayCross(p.x, p.y, 0, -1, step, half, maxT);
            const hx = (rxP + rxN) * 0.5, hy = (ryP + ryN) * 0.5;
            dotScales.push(Math.max(0.45, Math.min(1, (hx + hy) / m)));
            offXs.push((rxP - rxN) * 0.5);
            offYs.push((ryP - ryN) * 0.5);
            const halfMean = (hx + hy) * 0.5;
            if (halfMean < m * 0.18) continue;
            // 以实测码点中心为原点，四对角线等距探测：rho=1 正圆，rho=√2 直角方块，介于其间为圆角方块
            const cx = p.x + (rxP - rxN) * 0.5, cy = p.y + (ryP - ryN) * 0.5;
            const s2 = Math.SQRT1_2, maxD = m * 0.74;
            const rd = (
                rayCross(cx, cy, s2, s2, step, half, maxD) +
                rayCross(cx, cy, s2, -s2, step, half, maxD) +
                rayCross(cx, cy, -s2, s2, step, half, maxD) +
                rayCross(cx, cy, -s2, -s2, step, half, maxD)
            ) * 0.25;
            const rho = Math.max(0.9, Math.min(Math.SQRT2, rd / halfMean));
            rhos.push(rho);
            radii.push(Math.max(0, Math.min(0.5, (Math.SQRT2 - rho) / (2 * (Math.SQRT2 - 1)))));
        }
    }
    if (dotScales.length < 4) {
        return spaced
            ? { detectedStyle: 'rounded', measuredDotScale: 0.84, measuredRoundedRadius: 0.24 }
            : { detectedStyle: 'square', measuredDotScale: 1, measuredRoundedRadius: 0 };
    }
    const med = (a: number[], fb: number): number => { const s = a.slice().sort((x, y) => x - y); return s[Math.floor(s.length / 2)] ?? fb; };
    const dotScale = Math.max(0.45, Math.min(1, med(dotScales, 1)));
    const rho = rhos.length >= 3 ? med(rhos, Math.SQRT2) : (spaced ? 1.25 : Math.SQRT2);
    const roundedRadius = rhos.length >= 3 ? med(radii, spaced ? 0.24 : 0) : (spaced ? 0.24 : 0);
    const circular = rhos.length >= 3 && rho < 1.10;
    const rounded = rhos.length >= 3 && rho < 1.34;
    const detectedStyle: QrScanStyle = circular
        ? 'dots'
        : (rounded || (spaced && dotScale < 0.86)) ? 'rounded' : 'square';
    return {
        detectedStyle,
        measuredDotScale: dotScale,
        measuredRoundedRadius: detectedStyle === 'rounded' ? roundedRadius : 0,
        gridOffsetX: med(offXs, 0),
        gridOffsetY: med(offYs, 0)
    };
}

/** 解析 #rrggbb 为 RGB 三元组（失败返回 null） */
function parseHexRgb(hex: string): [number, number, number] | null {
    const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
    if (!m) return null;
    const n = parseInt(m[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** 自动 Logo 模式决策：未手动锁定 Logo 模式时，常规码按是否检测到中心徽章决定 vector/none，其他目标默认 vector；已手动锁定返回 null */
export function resolveAutoLogoMode(isQrTarget: boolean, hasCenterBadge: boolean, logoModeManual: boolean): LogoMode | null {
    if (logoModeManual) return null;
    return isQrTarget ? (hasCenterBadge ? 'vector' : 'none') : 'vector';
}

/** 多码自动首选目标：优先常规二维码，其次太阳码，最后回退列表第 0 项（避免海报顶部文字假条形码抢占首目标） */
export function pickPreferredCodeIndex(codes: readonly { type: string }[]): number {
    const qrIdx = codes.findIndex(c => c.type === 'qr');
    if (qrIdx >= 0) return qrIdx;
    const wxIdx = codes.findIndex(c => c.type === 'wxacode');
    return wxIdx >= 0 ? wxIdx : 0;
}

/**
 * 常规 QR 中心 Logo 徽章自动检测（决定是否启用中心矢量化 Logo / 清空中心码点）：
 * 1) 彩色徽章：中心区域出现高饱和且与码前景主色明显不同的像素（纯彩色二维码本身不会被误判）；
 * 2) 白底留空徽章：中心采样格几乎全为浅色（纯白留空 / 白底图标，远高于正常码点约 50% 的浅色占比）；
 * 3) 黑白 / 同色徽章（如黑色圆角底 + 白色图标，或白底 + 深色图标）：码点网格在中心区被跨格图形打断——
 *    深/浅占格明显偏离 50%，且出现整行/整列连续的实心深色格，或大量采样格中心与格内四象限不一致（图形不随模块网格对齐）。
 */
export function detectQrCenterBadge(info: QrImageInfo, thresh: number): boolean {
    const { w, h, field } = info;
    if (info.rgba && info.rgba.length >= w * h * 4) {
        const rCheck = Math.max(8, Math.round(Math.min(w, h) * 0.08));
        const x0 = Math.max(0, Math.round(w / 2 - rCheck)), y0 = Math.max(0, Math.round(h / 2 - rCheck));
        const x1 = Math.min(w, x0 + rCheck * 2), y1 = Math.min(h, y0 + rCheck * 2);
        const fg = parseHexRgb(info.detectedHex);
        let satCnt = 0, tot = 0;
        for (let y = y0; y < y1; y += 2) {
            for (let x = x0; x < x1; x += 2) {
                const p = (y * w + x) * 4;
                const r = info.rgba[p] || 0, g = info.rgba[p + 1] || 0, b = info.rgba[p + 2] || 0;
                const hi = Math.max(r, g, b), lo = Math.min(r, g, b);
                if (hi - lo > 30 && (!fg || Math.abs(r - fg[0]) + Math.abs(g - fg[1]) + Math.abs(b - fg[2]) > 96)) satCnt++;
                tot++;
            }
        }
        if (tot > 0 && satCnt / tot > 0.35) return true;
    }
    const sampled = sampleQrMatrixAnchored(info, thresh, 0);
    const N = sampled.order, mat = sampled.matrix, coord = sampled.coord;
    if (!coord || N < 21) return false;
    // 采样矩阵不可信（时序图形不吻合，多为阶数吸附失败）时不做黑白徽章判定，避免误把错阶码当徽章
    if (timingPatternScore(mat) < 0.6) return false;
    const half = Math.max(2, Math.round(N * 0.11));
    const lo = Math.max(0, Math.floor(N / 2 - half)), hi = Math.min(N, Math.ceil(N / 2 + half));
    const bw = hi - lo;
    if (bw < 5) return false;
    // ① 实心行/列：徽章外框（深色底）会在中心区形成整行/整列连续的深色采样格；正常码点（含居中校正图形）不会出现相邻整行全黑
    let fullRows = 0, fullCols = 0, runRows = 0, runCols = 0, maxRunRows = 0, maxRunCols = 0;
    let tot = 0, dark = 0, impure = 0;
    const offX = sampled.gridOffsetX ?? 0, offY = sampled.gridOffsetY ?? 0;
    const dotScale = sampled.measuredDotScale ?? 0.9;
    for (let r = lo; r < hi; r++) {
        let rowDark = 0;
        for (let c = lo; c < hi; c++) {
            const on = mat[r][c];
            tot++;
            if (on) { rowDark++; dark++; }
            const p = coord(r, c);
            const d = Math.min(0.18, 0.42 * dotScale) * (p.dx + p.dy) * 0.5;
            const px = p.x + offX, py = p.y + offY;
            const v0 = sampleBilinear(field, w, h, px, py) >= thresh;
            if ((sampleBilinear(field, w, h, px - d, py - d) >= thresh) !== v0 ||
                (sampleBilinear(field, w, h, px + d, py - d) >= thresh) !== v0 ||
                (sampleBilinear(field, w, h, px - d, py + d) >= thresh) !== v0 ||
                (sampleBilinear(field, w, h, px + d, py + d) >= thresh) !== v0) impure++;
        }
        if (rowDark === bw) { fullRows++; runRows++; if (runRows > maxRunRows) maxRunRows = runRows; } else runRows = 0;
    }
    for (let c = lo; c < hi; c++) {
        let colDark = 0;
        for (let r = lo; r < hi; r++) if (mat[r][c]) colDark++;
        if (colDark === bw) { fullCols++; runCols++; if (runCols > maxRunCols) maxRunCols = runCols; } else runCols = 0;
    }
    const darkRatio = dark / Math.max(1, tot);
    const lightRatio = 1 - darkRatio;
    const impRatio = impure / Math.max(1, tot);
    // 相邻整行/整列全黑，或 ≥3 条整行/整列全黑：黑白徽章的实心底板特征（正常码点与居中校正图形都不会出现）
    const solidLines = maxRunRows >= 2 || maxRunCols >= 2 || fullRows + fullCols >= 3;
    return (solidLines && darkRatio >= 0.5)
        || (darkRatio >= 0.62 && impRatio >= 0.12)
        || lightRatio >= 0.9
        || (lightRatio >= 0.7 && impRatio >= 0.09);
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

            // 48 条射线亚像素采集环内外边界 → 中位数剔除缺口/粘连离群射线 → Kåsa 最小二乘圆拟合
            const rawIn: number[] = [], rawOut: number[] = [];
            const hitIn: (number | null)[] = [], hitOut: (number | null)[] = [];
            const N = 48;
            for (let k = 0; k < N; k++) {
                const ang = (k / N) * Math.PI * 2;
                const ca = Math.cos(ang), sa = Math.sin(ang);
                let ri = -1, ro = -1;
                const rStart = Math.max(innerR + 1.5, meanD * 0.55);
                const rEnd = Math.min(w, meanD * 1.65);
                for (let r = rStart; r <= rEnd; r += 0.3) {
                    const hit = sampleBilinear(field, w, h, cx0 + ca * r, cy0 + sa * r) >= thresh;
                    if (hit && ri === -1) ri = r;
                    else if (!hit && ri !== -1) { ro = r; break; }
                }
                if (ri > 0 && ro > ri && (ro - ri) < meanD * 0.62) {
                    rawIn.push(ri); rawOut.push(ro);
                    hitIn.push(ri); hitOut.push(ro);
                } else { hitIn.push(null); hitOut.push(null); }
            }
            const minCount = 24;
            if (rawIn.length < minCount || rawOut.length < minCount) continue;
            const medIn = median(rawIn, meanD), medOut = median(rawOut, meanD);
            const tol = Math.max(1.2, meanD * 0.14);
            const inPts: { x: number; y: number }[] = [], outPts: { x: number; y: number }[] = [];
            for (let k = 0; k < N; k++) {
                const ri = hitIn[k], ro = hitOut[k];
                if (ri === null || ro === null || Math.abs(ri - medIn) > tol || Math.abs(ro - medOut) > tol) continue;
                const ang = (k / N) * Math.PI * 2;
                inPts.push({ x: cx0 + Math.cos(ang) * ri, y: cy0 + Math.sin(ang) * ri });
                outPts.push({ x: cx0 + Math.cos(ang) * ro, y: cy0 + Math.sin(ang) * ro });
            }
            if (inPts.length < minCount || outPts.length < minCount) continue;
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

            const score = Math.max(0.05, Math.min(1,
                1 - circOut.rmsRel * 8 - circOut.harm4Rel * 6 - circIn.rmsRel * 3
                - Math.abs(stdD / meanD - 0.14) * 0.4 + (diam / Math.max(1, maxRingDiam)) * 0.05));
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

/** 方形结构元素形态学闭运算（膨胀→腐蚀）：把圆点回字 / 大间隙圆角回字连成实心回字供辅助检测 */
export function morphologicalClosing(bin: Uint8Array, w: number, h: number, radius: number): Uint8Array {
    const r = Math.max(1, Math.round(radius));
    const tmp1 = new Uint8Array(w * h), tmp2 = new Uint8Array(w * h), out = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            let hit = 0;
            for (let dx = -r; dx <= r && !hit; dx++) {
                const nx = x + dx;
                if (nx >= 0 && nx < w && bin[y * w + nx]) hit = 1;
            }
            tmp1[y * w + x] = hit;
        }
    }
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            let hit = 0;
            for (let dy = -r; dy <= r && !hit; dy++) {
                const ny = y + dy;
                if (ny >= 0 && ny < h && tmp1[ny * w + x]) hit = 1;
            }
            tmp2[y * w + x] = hit;
        }
    }
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            let all = 1;
            for (let dx = -r; dx <= r && all; dx++) {
                const nx = x + dx;
                if (nx < 0 || nx >= w || !tmp2[y * w + nx]) all = 0;
            }
            tmp1[y * w + x] = all;
        }
    }
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            let all = 1;
            for (let dy = -r; dy <= r && all; dy++) {
                const ny = y + dy;
                if (ny < 0 || ny >= h || !tmp1[ny * w + x]) all = 0;
            }
            out[y * w + x] = all;
        }
    }
    return out;
}

/** 3×3 邻域均值：对圆角/轻微模糊边缘更稳健 */
function avg3(bin: Uint8Array, w: number, h: number, x: number, y: number): number {
    let s = 0, n = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy;
        if (nx >= 0 && nx < w && ny >= 0 && ny < h) { s += bin[ny * w + nx]; n++; }
    }
    return n ? s / n : 0;
}

/** 对角 45°/135° + 圆角轮廓采样：方形 finder 对角有墨，圆形环四角留白；3×3 均值容忍圆角与圆点回字 */
function verifySquareCorners(bin: Uint8Array, w: number, h: number, cx: number, cy: number, size: number): boolean {
    const rCorner = size * 0.54, rEdge = size * 0.45;
    let cornerInk = 0, edgeInk = 0;
    for (let k = 0; k < 4; k++) {
        let bestCorner = 0;
        for (const angD of [-10, 0, 10]) {
            const ang = (k * 90 + 45 + angD) * Math.PI / 180;
            const dx = Math.round(cx + Math.cos(ang) * rCorner), dy = Math.round(cy + Math.sin(ang) * rCorner);
            if (dx >= 0 && dx < w && dy >= 0 && dy < h) bestCorner = Math.max(bestCorner, avg3(bin, w, h, dx, dy));
        }
        if (bestCorner >= 0.34) cornerInk++;
        const angE = (k * 90) * Math.PI / 180;
        const ex = Math.round(cx + Math.cos(angE) * rEdge), ey = Math.round(cy + Math.sin(angE) * rEdge);
        if (ex >= 0 && ex < w && ey >= 0 && ey < h && avg3(bin, w, h, ex, ey) >= 0.34) edgeInk++;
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

    // Pass 2：ISO/IEC 18004 1:1:3:1:1 横纵交叉扫描 + 轻度闭运算辅助副本（兼容圆点/圆角/大间隙回字）
    const closed = morphologicalClosing(bin, w, h, Math.max(1, Math.min(3, Math.round(Math.min(w, h) / 200))));
    const step = Math.max(1, Math.min(3, Math.floor(h / 240)));
    const scanPass = (src: Uint8Array, score: number): void => {
        for (let y = 2; y < h - 2; y += step) {
            const c = [0, 0, 0, 0, 0];
            let stateIdx = 0;
            for (let x = 0; x < w; x++) {
                const isDark = src[y * w + x] === 1;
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
                                    const v = crossCheckVerticalFinder(src, w, h, cx0, y, c[2], total);
                                    if (v) {
                                        const hz = crossCheckHorizontalFinder(src, w, h, cx0, v.cy, c[2], v.size);
                                        if (hz) {
                                            const avgSize = (v.size + hz.size) * 0.5;
                                            if (verifySquareCorners(bin, w, h, hz.cx, v.cy, avgSize)) addCandidate(hz.cx, v.cy, avgSize, score);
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
    };
    scanPass(bin, 0.92);
    scanPass(closed, 0.86);
    return clusters.filter(cl => cl.size >= 14);
}

export interface DetectedCode { type: 'wxacode' | 'qr' | 'barcode'; score: number; x: number; y: number; w: number; h: number; angle?: number; }

type FinderLike = { cx: number; cy: number; score?: number; size?: number; ringOutR?: number };

export interface OrderedLocatorTriplet<T extends FinderLike> {
    TL: T; TR: T; BL: T;
    /** 直角斜边 TR–BL 中点（太阳码精确圆心） */
    cx: number; cy: number;
    /** 由 TL→TR 计算的整体旋转角（弧度） */
    theta: number;
    score: number;
}

/**
 * 按置信度降序筛选构成直角的三个定位点，并返回 TL / TR / BL 顺序。
 * 同时用于太阳码定位环优选与 groupRightAngleTriplets 多码分组，避免仅按扫描顺序取前 3 个。
 */
export function selectRightAngleLocatorTriplet<T extends FinderLike>(pts: readonly T[]): OrderedLocatorTriplet<T> | null {
    const sorted = pts.slice().sort((a, b) => (b.score || 0) - (a.score || 0)).slice(0, 16);
    if (sorted.length < 3) return null;
    let best: { score: number; C: T; A: T; B: T; da: number; db: number; dh: number } | null = null;
    for (let i = 0; i < sorted.length; i++) {
        for (let j = i + 1; j < sorted.length; j++) {
            for (let k = j + 1; k < sorted.length; k++) {
                const p = [sorted[i], sorted[j], sorted[k]];
                const sizes = p.map(a => a.size || (a.ringOutR || 0) * 2);
                const sMin = Math.min(...sizes), sMax = Math.max(...sizes);
                if (sMax / Math.max(1e-6, sMin) > 1.36) continue;
                const d01 = Math.hypot(p[0].cx - p[1].cx, p[0].cy - p[1].cy);
                const d12 = Math.hypot(p[1].cx - p[2].cx, p[1].cy - p[2].cy);
                const d02 = Math.hypot(p[0].cx - p[2].cx, p[0].cy - p[2].cy);
                const pair = [
                    { c: 0, a: 1, b: 2, da: d01, db: d02, dh: d12 },
                    { c: 1, a: 0, b: 2, da: d01, db: d12, dh: d02 },
                    { c: 2, a: 0, b: 1, da: d02, db: d12, dh: d01 }
                ].sort((x, y) => y.dh - x.dh)[0];
                const fAvg = sizes.reduce((a, b) => a + b, 0) / 3;
                if (pair.da < fAvg * 1.6 || pair.db < fAvg * 1.6 || pair.da > fAvg * 12 || pair.db > fAvg * 12) continue;
                const ratio = Math.max(pair.da, pair.db) / Math.max(1, Math.min(pair.da, pair.db));
                if (ratio > 1.24) continue;
                const C = p[pair.c], A = p[pair.a], B = p[pair.b];
                const v1x = A.cx - C.cx, v1y = A.cy - C.cy, v2x = B.cx - C.cx, v2y = B.cy - C.cy;
                const cosAng = Math.abs((v1x * v2x + v1y * v2y) / ((pair.da * pair.db) || 1));
                if (cosAng > 0.24) continue;
                // y 轴向下：cross > 0 表示 (TL→TR) 顺时针转向 (TL→BL)，故 A 为 TR、B 为 BL
                const cross = v1x * v2y - v1y * v2x;
                const TR = cross > 0 ? A : B, BL = cross > 0 ? B : A;
                const avgScore = ((p[0].score || 0.5) + (p[1].score || 0.5) + (p[2].score || 0.5)) / 3;
                const score = avgScore * 10 + 1 - cosAng * 3 - (ratio - 1) * 2 - Math.abs(pair.da - pair.db) / Math.max(1, pair.da + pair.db);
                if (!best || score > best.score) best = { score, C, A: TR, B: BL, da: pair.da, db: pair.db, dh: pair.dh };
            }
        }
    }
    if (!best) return null;
    return {
        TL: best.C, TR: best.A, BL: best.B,
        cx: (best.A.cx + best.B.cx) * 0.5, cy: (best.A.cy + best.B.cy) * 0.5,
        theta: Math.atan2(best.A.cy - best.C.cy, best.A.cx - best.C.cx),
        score: best.score
    };
}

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

/** 射线法兜底候选的圆度/中心点验证，避免彩色徽章或孤立弧线被误当作定位环 */
function fallbackRayLocators(
    field: Float32Array, w: number, h: number, cx: number, cy: number, outerR: number, thresh: number
): LocatorInfo[] {
    if (outerR < 8) return [];
    const out: LocatorInfo[] = [];
    for (const scale of [1, 0.88, 1.12]) {
        for (const l of detectConcentricLocators(field, w, h, cx, cy, outerR * scale, Math.min(0.5, thresh))) {
            let ringHit = 0, dotHit = 0;
            for (let k = 0; k < 24; k++) {
                const a = k / 24 * Math.PI * 2;
                if (sampleBilinear(field, w, h, l.cx + Math.cos(a) * l.ringMidR, l.cy + Math.sin(a) * l.ringMidR) >= thresh) ringHit++;
            }
            const dotR = Math.max(0.8, l.innerR * 0.6);
            for (let k = 0; k < 8; k++) {
                const a = k / 8 * Math.PI * 2;
                if (sampleBilinear(field, w, h, l.cx + Math.cos(a) * dotR, l.cy + Math.sin(a) * dotR) >= thresh) dotHit++;
            }
            if (ringHit < 17 || dotHit < 5) continue;
            out.push({ ...l, ringOutR: l.ringMidR + l.ringStrokeW * 0.5, score: 0.55 });
        }
    }
    return out;
}

/**
 * 在完整原图上同时检测所有常规二维码与太阳码（多码海报场景）：
 * 小图先上采样至 512 保住细环，局部自适应阈值 + 全局颜色距离 + 柔和阈值 + 射线法兜底，
 * 按置信度去重后按阅读顺序（从上到下、从左到右）返回区域坐标。
 */
export function detectAllCodesPixels(
    data: ArrayLike<number>, width: number, height: number,
    opts?: { threshold?: number; invert?: boolean; maxDim?: number }
): DetectedCode[] {
    const fw = Math.max(1, Math.round(width)), fh = Math.max(1, Math.round(height));
    const maxDim = Math.max(256, opts?.maxDim ?? 1024);
    // 低分辨率截图（最长边 < 512）双线性上采样，检测完坐标再除回 s 映射至原图
    const s = Math.max(fw, fh) < 512 ? 512 / Math.max(fw, fh) : Math.min(1, maxDim / Math.max(fw, fh));
    const dw = Math.max(1, Math.round(fw * s)), dh = Math.max(1, Math.round(fh * s));
    const scaled: ArrayLike<number> = Math.abs(s - 1) < 1e-6 ? data : downscaleRgba(data, fw, fh, dw, dh);

    const adapt = buildAdaptiveFieldAndBin(scaled, dw, dh);
    const info = analyzePixels(scaled, dw, dh, !!opts?.invert);
    const thresh = Math.max(0.01, Math.min(0.99, (opts?.threshold ?? 50) / 100));
    const globalBin = new Uint8Array(dw * dh);
    for (let i = 0; i < dw * dh; i++) globalBin[i] = info.field[i] >= thresh ? 1 : 0;

    const minRing = 14, maxRing = Math.min(dw, dh) * 0.28;
    let wxLocs = mergeUniqueLocators(
        findAllConcentricRingLocators(adapt.bin, adapt.field, dw, dh, 0.50, minRing, maxRing)
            .concat(findAllConcentricRingLocators(globalBin, info.field, dw, dh, thresh, minRing, maxRing))
    );
    // 柔和阈值仅在主通道不足 3 个定位环时补跑，兼顾模糊细环召回与常规图性能
    if (wxLocs.length < 3) {
        wxLocs = mergeUniqueLocators(wxLocs
            .concat(findAllConcentricRingLocators(adapt.bin, adapt.field, dw, dh, 0.38, minRing, maxRing)));
    }
    const qrLocs = mergeUniqueLocators(
        findSquareFinderCandidates(adapt.bin, dw, dh)
            .concat(findSquareFinderCandidates(globalBin, dw, dh))
    );
    // 射线法兜底仅用于疑似太阳码的低清/模糊图，避免对清晰常规二维码做昂贵的极坐标搜索
    if (wxLocs.length < 3 && qrLocs.length < 3) {
        wxLocs = mergeUniqueLocators(wxLocs
            .concat(fallbackRayLocators(info.field, dw, dh, info.cx, info.cy, info.outerR, thresh))
            .concat(fallbackRayLocators(adapt.field, dw, dh, info.cx, info.cy, info.outerR, 0.5)));
    }
    const wxBoxes = groupRightAngleTriplets(wxLocs, true);
    const qrBoxes = groupRightAngleTriplets(qrLocs, false);

    // 工作分辨率坐标下先去重，便于把 2D 码框与定位圆盘直接作为条码排除区
    const all = qrBoxes.concat(wxBoxes).map(b => {
        const x0 = Math.max(0, Math.round(b.x)), y0 = Math.max(0, Math.round(b.y));
        const x1 = Math.min(dw, Math.round(b.x + b.w)), y1 = Math.min(dh, Math.round(b.y + b.h));
        return {
            type: b.type, score: b.score || 0.5,
            x: x0, y: y0,
            w: Math.max(10, x1 - x0), h: Math.max(10, y1 - y0)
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
    // 一维条码结构张量检测：排除已命中的 2D 码框与太阳码定位圆盘，杜绝环状放射误判
    const bars = detectBarcodeRegions(scaled, dw, dh, {
        invert: !!opts?.invert,
        exclude: dedup,
        excludeCircles: wxLocs.map(l => ({
            cx: l.cx, cy: l.cy,
            r: Math.max(8, (l.maskR || (l.ringOutR || l.ringMidR) * 1.2) * 1.55)
        }))
    }).map(b => ({
        type: 'barcode' as const, score: b.score,
        x: Math.round(b.x / s), y: Math.round(b.y / s),
        w: Math.max(10, Math.round(b.w / s)), h: Math.max(8, Math.round(b.h / s)),
        angle: b.angle
    }));
    const result = dedup.map(b => ({
        type: b.type, score: b.score,
        x: Math.max(0, Math.round(b.x / s)), y: Math.max(0, Math.round(b.y / s)),
        w: Math.max(10, Math.min(fw, Math.round((b.x + b.w) / s)) - Math.max(0, Math.round(b.x / s))),
        h: Math.max(10, Math.min(fh, Math.round((b.y + b.h) / s)) - Math.max(0, Math.round(b.y / s)))
    }));
    result.push(...bars);
    result.sort((a, b) => (Math.abs(a.y - b.y) > 40 ? a.y - b.y : a.x - b.x));
    return result;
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
    /** 由三定位点直角斜边中点反推的亚像素圆心与旋转角 */
    center: { cx: number; cy: number; theta: number };
    /** 吸附到的官方射线数（36/54/72）与精修起始角 */
    rayGrid: { K: number; theta: number; strength: number } | null;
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

/** 有符号面积：y 轴向下，外环顺时针 > 0、孔洞逆时针 < 0（与 qr-core.ts ringArea 约定一致） */
export function signedAreaNodes(ring: readonly QrPathNode[]): number {
    let a = 0;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) a += ring[j].x * ring[i].y - ring[i].x * ring[j].y;
    return a / 2;
}

const reverseNodes = (ring: readonly QrPathNode[]): QrPathNode[] =>
    ring.slice().reverse().map(n => ({ ...n, ix: n.ox, iy: n.oy, ox: n.ix, oy: n.iy }));

/**
 * 依据环嵌套深度奇偶归一化复合路径绕向：最外层（偶数深度）signedArea > 0，孔洞（奇数深度）< 0。
 * 使 fill-rule="nonzero" 与 "evenodd" 在 CorelDRAW / Illustrator / CAD 中表现一致。
 */
export function normalizeRingsWinding(rings: readonly (readonly QrPathNode[])[]): QrPathNode[][] {
    const valid = rings.filter(r => r.length >= 3);
    const areas = valid.map(signedAreaNodes);
    return valid.map((ring, i) => {
        let depth = 0;
        const probe = ring[0];
        for (let j = 0; j < valid.length; j++) {
            if (i === j || Math.abs(areas[j]) <= Math.abs(areas[i])) continue;
            if (nodeInRing(probe.x, probe.y, valid[j])) depth++;
        }
        const a = signedAreaNodes(ring);
        if (depth % 2 === 0 ? a < 0 : a > 0) return reverseNodes(ring);
        return ring.map(n => ({ ...n }));
    });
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
    return groups.map(g => normalizeRingsWinding(g.rings));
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

export interface RayGridFit { K: number; theta: number; strength: number; }

/**
 * 官方微信小程序太阳码射线角网格吸附：在 K ∈ {36,54,72} 上最大化 Rayleigh 集中度
 * R(K) = |Σ exp(i·K·(θ_i - θ₀))| / N，需达到置信阈值才吸附，避免误伤非标准合成图。
 */
export function snapRayGrid(angles: readonly number[], initialTheta: number, minStrength = 0.68): RayGridFit | null {
    if (angles.length < 10) return null;
    let best: RayGridFit | null = null;
    for (const K of [36, 54, 72]) {
        let re = 0, im = 0;
        for (const a of angles) {
            const ph = K * (a - initialTheta);
            re += Math.cos(ph);
            im += Math.sin(ph);
        }
        const strength = Math.hypot(re, im) / angles.length;
        // 闭式最优相位：最大化 Σ cos(K·(θ_i - θ₀))，落在 initialTheta ± π/K 内
        const theta = initialTheta + Math.atan2(im, re) / K;
        if (!best || strength > best.strength) best = { K, theta, strength };
    }
    return best && best.strength >= minStrength ? best : null;
}

/**
 * 长径向胶囊长度加权 Rayleigh 网格吸附：短圆点质心抖动不参与，按胶囊长度加权最大化 R_w(K)。
 * 仅考察官方 K ∈ {36,54,72}，避免 80/84 示例或非微信圆码被误吸。
 */
export function snapRayGridWeighted(
    angles: readonly number[], weights: readonly number[], initialTheta: number, minStrength = 0.68
): RayGridFit | null {
    if (angles.length < 10 || angles.length !== weights.length) return null;
    let wSum = 0;
    for (const w of weights) wSum += Math.max(0, w);
    if (wSum <= 0) return null;
    let best: RayGridFit | null = null;
    for (const K of [36, 54, 72]) {
        let re = 0, im = 0;
        for (let i = 0; i < angles.length; i++) {
            const w = Math.max(0, weights[i]);
            const ph = K * (angles[i] - initialTheta);
            re += w * Math.cos(ph);
            im += w * Math.sin(ph);
        }
        const strength = Math.hypot(re, im) / wSum;
        // 闭式最优相位：避免对 |Σ exp(iK(θ-θ₀))| 做搜索（该模长与 θ₀ 无关，会落到浮点噪声相位）
        const theta = initialTheta + Math.atan2(im, re) / K;
        if (!best || strength > best.strength) best = { K, theta, strength };
    }
    return best && best.strength >= minStrength ? best : null;
}

/** 低分辨率直接识码时把 RGBA 上采样到 ≥512 再检定位环，避免 2–3px 细环断环导致三定位点漏检 */
function detectUpsampledRingLocators(
    rgba: ArrayLike<number> | undefined, bin: Uint8Array, field: Float32Array, w: number, h: number, thresh: number,
    minRingDiam: number, maxRingDiam: number
): LocatorInfo[] {
    const upS = Math.max(w, h) < 512 ? 512 / Math.max(w, h) : 1;
    if (upS <= 1 || !rgba) return findAllConcentricRingLocators(bin, field, w, h, thresh, Math.max(18, minRingDiam), maxRingDiam);
    const uw = Math.round(w * upS), uh = Math.round(h * upS);
    const upRgba = downscaleRgba(rgba, w, h, uw, uh);
    const adapt = buildAdaptiveFieldAndBin(upRgba, uw, uh);
    const upInfo = analyzePixels(upRgba, uw, uh);
    const gBin = new Uint8Array(uw * uh);
    for (let i = 0; i < uw * uh; i++) gBin[i] = upInfo.field[i] >= thresh ? 1 : 0;
    const uMinRing = Math.max(18, minRingDiam * upS), uMaxRing = maxRingDiam * upS;
    const locs = findAllConcentricRingLocators(adapt.bin, adapt.field, uw, uh, 0.5, uMinRing, uMaxRing)
        .concat(findAllConcentricRingLocators(gBin, upInfo.field, uw, uh, thresh, uMinRing, uMaxRing));
    return locs.map(l => ({
        ...l, cx: l.cx / upS, cy: l.cy / upS, innerR: l.innerR / upS,
        ringMidR: l.ringMidR / upS, ringStrokeW: l.ringStrokeW / upS,
        ...(l.ringOutR !== undefined ? { ringOutR: l.ringOutR / upS } : {}),
        maskR: l.maskR / upS
    }));
}

/** 采样原图 RGBA 中连通域的彩色主色（用于 4:30 徽章保留鲜绿/原色） */
function sampleOriginalBadgeColor(
    rgba: ArrayLike<number> | undefined, rw: number, rh: number,
    pixels: readonly GridXY[], fallback: string
): string {
    if (!rgba) return fallback;
    const rList: number[] = [], gList: number[] = [], bList: number[] = [];
    const step = Math.max(1, Math.floor(pixels.length / 900));
    for (let i = 0; i < pixels.length; i += step) {
        const sx = pixels[i][0], sy = pixels[i][1];
        if (sx < 0 || sx >= rw || sy < 0 || sy >= rh) continue;
        const p = (sy * rw + sx) * 4, a = (rgba[p + 3] ?? 255) / 255;
        if (a < 0.5) continue;
        const r = rgba[p] || 0, g = rgba[p + 1] || 0, b = rgba[p + 2] || 0;
        if (Math.max(r, g, b) - Math.min(r, g, b) < 35) continue; // 跳过白色 S 镂空与黑色码点
        rList.push(r); gList.push(g); bList.push(b);
    }
    if (rList.length < 8) return fallback;
    return rgbToHex(median(rList, 7), median(gList, 193), median(bList, 96));
}

export function runHybridRaw(info: QrImageInfo, opts: QrVectorizeOptions, thresh: number, scale: number, offX: number, offY: number): HybridRawResult {
    const { w, h, field, cx, cy, outerR } = info;
    const bin = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) bin[i] = field[i] >= thresh ? 1 : 0;

    // 连通域 + Kåsa 最小二乘圆拟合 + 圆度谐波严格判别；按置信度筛出直角三胞胎并反推亚像素圆心与旋转角
    const pickTriplet = (cands: LocatorInfo[]): { locs: LocatorInfo[]; trip: OrderedLocatorTriplet<LocatorInfo> | null } => {
        const byScore = cands.slice().sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
        const trip = selectRightAngleLocatorTriplet(byScore);
        return { locs: trip ? [trip.TL, trip.TR, trip.BL] : byScore.slice(0, 3), trip };
    };
    let trip: OrderedLocatorTriplet<LocatorInfo> | null = null;
    const minRing = outerR * 0.14, maxRing = outerR * 0.52;
    const ringCands = detectUpsampledRingLocators(info.rgba, bin, field, w, h, thresh, minRing, maxRing);
    let picked = pickTriplet(opts.detectLocators ? mergeUniqueLocators(ringCands) : []);
    let locators = picked.locs;
    trip = picked.trip;
    if (opts.detectLocators && locators.length < 3) {
        // 兼容兜底：极特殊图像回退射线法定位
        const ray = pickTriplet(detectConcentricLocators(field, w, h, cx, cy, outerR, thresh));
        if (ray.locs.length > locators.length) { locators = ray.locs; trip = ray.trip; }
    }
    // 三定位点直角斜边 (TR–BL) 中点为精确圆心，TL→TR 定旋转角 θ₀（兼容任意旋转拍摄）
    const ccx = trip ? trip.cx : cx, ccy = trip ? trip.cy : cy;
    const theta0 = trip ? trip.theta : 0;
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
    // 中心标徽实际半径（径向梯度峰值，工作坐标）提前到掩码之前，保证暗侧阴影/轻微偏心不漏出 Logo 边缘碎片
    const estLogoR = (): number => {
        const r0 = info.outerR * 2 * (opts.logoRadiusPct / 100);
        if (opts.logoMode === 'none' || !info.rgba) return r0;
        const rgba = info.rgba;
        const [bgR, bgG, bgB] = hexRgb(info.bgColor || '#ffffff');
        const distBg = (x: number, y: number): number => {
            const ix = Math.max(0, Math.min(w - 1, Math.round(x)));
            const iy = Math.max(0, Math.min(h - 1, Math.round(y)));
            const i = (iy * w + ix) * 4;
            return Math.hypot((rgba[i] || 0) - bgR, (rgba[i + 1] || 0) - bgG, (rgba[i + 2] || 0) - bgB);
        };
        const radii: number[] = [];
        for (let k = 0; k < 72; k++) {
            const ang = (k / 72) * Math.PI * 2, ca = Math.cos(ang), sa = Math.sin(ang);
            const dIn = distBg(ccx + ca * r0 * 0.62, ccy + sa * r0 * 0.62);
            if (dIn < 25) continue;
            const half = dIn * 0.5;
            let prevR = r0 * 0.62, prevD = dIn, cross = -1;
            for (let r = r0 * 0.62 + 0.5; r <= r0 * 1.35; r += 0.5) {
                const d = distBg(ccx + ca * r, ccy + sa * r);
                if (d < half) { cross = prevR + (prevD - half) / Math.max(1e-3, prevD - d) * (r - prevR); break; }
                prevR = r; prevD = d;
            }
            if (cross > 0) radii.push(cross);
        }
        const medR = median(radii, r0);
        const inl = radii.filter(r => Math.abs(r - medR) <= 2.5);
        return inl.length >= 24 ? median(inl, r0) : r0;
    };
    const logoR = estLogoR();
    // 实测半径 + 安全留白（≥3px 或 0.015*outerR），防止暗侧阴影/轻微偏心导致 Logo 边缘漏出掩码
    const logoClearR = opts.logoMode === 'none'
        ? 0
        : Math.max(outerR * 2 * (opts.logoRadiusPct / 100), logoR + Math.max(3, outerR * 0.015));

    const masked = new Uint8Array(bin);
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            if (logoClearR > 0 && Math.hypot(x - ccx, y - ccy) <= logoClearR) { masked[y * w + x] = 0; continue; }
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
            const dm = Math.hypot(mx - ccx, my - ccy) || 1;
            const urx = (mx - ccx) / dm, ury = (my - ccy) / dm, utx = -ury, uty = urx;
            let rMin = Infinity, rMax = -Infinity, tMin = Infinity, tMax = -Infinity;
            for (const [px, py] of pxList) {
                const dx = px - ccx, dy = py - ccy;
                const rp = dx * urx + dy * ury, tp = dx * utx + dy * uty;
                if (rp < rMin) rMin = rp; if (rp > rMax) rMax = rp;
                if (tp < tMin) tMin = tp; if (tp > tMax) tMax = tp;
            }
            rawBlobs.push({ mx, my, area: pxList.length, urx, ury, utx, uty, rMin, rMax, tMin, tMax, rSpan: rMax - rMin + 1, tSpan: tMax - tMin + 1, tCenter: (tMin + tMax) * 0.5, pixels: pxList });
        }
    }

    const widths = rawBlobs.filter(b => b.tSpan >= 2.5 && b.tSpan < outerR * 0.085).map(b => b.tSpan).sort((a, b) => a - b);
    const widthsMed = widths.length ? widths[Math.floor(widths.length * 0.38)] : Math.max(4, outerR * 0.03);
    /** 沿 (dx,dy) 从 (x,y) 测 field == thresh 等值线亚像素负/正两侧距离与总宽（局部峰值低于阈值返回 null） */
    const contourSpan = (x: number, y: number, dx: number, dy: number, maxR: number): { l: number; r: number; total: number } | null => {
        const v0 = sampleBilinear(field, w, h, x, y);
        if (v0 < thresh) return null;
        let l = 0, r = 0, prevL = v0, prevR = v0;
        const step = 0.1;
        for (let s = step; s <= maxR; s += step) {
            if (!l) {
                const vl = sampleBilinear(field, w, h, x - dx * s, y - dy * s);
                if (vl < thresh) l = (s - step) + step * (prevL - thresh) / Math.max(1e-6, prevL - vl);
                prevL = vl;
            }
            if (!r) {
                const vr = sampleBilinear(field, w, h, x + dx * s, y + dy * s);
                if (vr < thresh) r = (s - step) + step * (prevR - thresh) / Math.max(1e-6, prevR - vr);
                prevR = vr;
            }
            if (l && r) break;
        }
        return l > 0 && r > 0 ? { l, r, total: l + r } : null;
    };
    const contourWidth = (x: number, y: number, dx: number, dy: number, maxR: number): number =>
        contourSpan(x, y, dx, dy, maxR)?.total ?? 0;
    // 全局 unitD 取长径向胶囊与 lSeg 同源的 thresh 等值线横截面宽度中位数（不把四周白底模糊晕影算进去）
    const longCapsW: number[] = [], allFwhm: number[] = [];
    for (const b of rawBlobs) {
        if (b.tSpan < 2.5 || b.tSpan >= outerR * 0.085 || b.rSpan >= outerR * 0.13) continue;
        const density = b.area / (b.rSpan * b.tSpan);
        const isLong = b.rSpan >= Math.max(6, widthsMed * 1.8) && b.rSpan / Math.max(1, b.tSpan) >= 1.7 && density >= 0.4;
        const rAt = (b.rMin + b.rMax) * 0.5, bx = ccx + b.urx * rAt, by = ccy + b.ury * rAt;
        let peak = -1, bestT = b.tCenter;
        for (let t = b.tCenter - 1.5; t <= b.tCenter + 1.5; t += 0.25) {
            const v = sampleBilinear(field, w, h, bx + b.utx * t, by + b.uty * t);
            if (v > peak) { peak = v; bestT = t; }
        }
        const maxR = Math.max(5, widthsMed * 2.2);
        if (peak < thresh) continue;
        const cw = contourWidth(bx + b.utx * bestT, by + b.uty * bestT, b.utx, b.uty, maxR);
        if (cw > 0) { allFwhm.push(cw); if (isLong) longCapsW.push(cw); }
    }
    const rawUnitD = longCapsW.length >= 6 ? median(longCapsW, widthsMed)
        : (allFwhm.length >= 6 ? median(allFwhm, widthsMed) : widthsMed);
    const unitD = Math.max(2, rawUnitD * opts.unitScale), unitR = unitD / 2;

    const circles: HybridRawResult['circles'] = [], capsules: HybridRawResult['capsules'] = [], emblemPrimitives: QrPrimitive[] = [];
    const refineEnd = (urx: number, ury: number, r: number, tOffset: number, dir: number): number => {
        const utx = -ury, uty = urx;
        for (let s = 0.2; s <= Math.max(2, rawUnitD * 0.6); s += 0.2) {
            const v = sampleBilinear(field, w, h, ccx + urx * (r + dir * s) + utx * tOffset, ccy + ury * (r + dir * s) + uty * tOffset);
            if (dir < 0 ? v >= thresh : v < thresh) return r + dir * Math.max(0, s - 0.1);
        }
        return r;
    };
    const emitFromSeg = (urx: number, ury: number, rStart: number, rEnd: number, tOffset: number, blobArea = 0, peak = 0): void => {
        const s0 = refineEnd(urx, ury, rStart + 0.5, tOffset, -1);
        const s1 = refineEnd(urx, ury, rEnd - 0.5, tOffset, 1);
        const start = Math.min(s0, rEnd - 0.5), end = Math.max(s1, rStart + 0.5);
        const len = end - start + 1;
        const utx = -ury, uty = urx;
        // 局部实测：先取峰值平台中点作为种子，再沿径向测亚像素前后边界 (l/r)，避免长胶囊在 field=1.0 平台上锁到内端
        let peakV = -1, rPeakFirst = (start + end) * 0.5, rPeakLast = rPeakFirst;
        for (let r = start - 1; r <= end + 1; r += 0.25) {
            const v = sampleBilinear(field, w, h, ccx + urx * r + utx * tOffset, ccy + ury * r + uty * tOffset);
            if (v > peakV + 1e-4) { peakV = v; rPeakFirst = r; rPeakLast = r; }
            else if (v >= peakV - 1e-4) { rPeakLast = r; }
        }
        const rSeed = (rPeakFirst + rPeakLast) * 0.5;
        const sx = ccx + urx * rSeed + utx * tOffset, sy = ccy + ury * rSeed + uty * tOffset;
        const radSpan = peakV >= thresh ? contourSpan(sx, sy, urx, ury, Math.max(4, len + 4)) : null;
        const measuredLen = radSpan ? radSpan.total : len;
        const rMid = radSpan ? rSeed + (radSpan.r - radSpan.l) * 0.5 : (start + end) * 0.5;
        const qx = ccx + urx * rMid + utx * tOffset, qy = ccy + ury * rMid + uty * tOffset;
        const wSeg = peakV >= thresh ? contourWidth(qx, qy, utx, uty, Math.max(3, unitD * 2.5)) : 0;
        // 弱模糊圆点 lSeg 偏短但原始连通域面积/峰值墨量达标：按全局满直径正圆保留质心，不缩水、不丢点
        const weakDot = len < unitD * 0.45 && blobArea >= rawUnitD * rawUnitD * 0.28 && peak >= thresh * 1.05;
        // 双判据：紧凑上界 + 近 1:1 长宽比，才判正圆；其余（含 1.45D/1.75D 短胶囊）全部保留为径向胶囊
        const isRound = weakDot || (measuredLen <= unitD * 1.28 && measuredLen / Math.max(1e-3, wSeg || unitD) <= 1.26);
        if (isRound) { circles.push({ cx: qx, cy: qy, r: unitR }); return; }
        // 端到端补长只向外侧延伸，严禁对称内扩挤压中心标徽白边
        const totalLen = Math.max(measuredLen, unitD * 1.32);
        const cStart = rMid - totalLen * 0.5, cEnd = cStart + totalLen;
        const capMid = (cStart + cEnd) * 0.5;
        capsules.push({
            cx: ccx + urx * capMid + utx * tOffset, cy: ccy + ury * capMid + uty * tOffset,
            r1: cStart + unitR, r2: cEnd - unitR, len: totalLen,
            angleDeg: (Math.atan2(ury, urx) * 180) / Math.PI, urx, ury, utx, uty, tOffset
        });
    };

    const pcaIsTangential = (b: RawBlob): boolean => {
        if (b.pixels.length < 8) return false;
        let mu20 = 0, mu02 = 0, mu11 = 0;
        for (const [px, py] of b.pixels) { const dx = px - b.mx, dy = py - b.my; mu20 += dx * dx; mu02 += dy * dy; mu11 += dx * dy; }
        const ang = 0.5 * Math.atan2(2 * mu11, mu20 - mu02);
        const ax = Math.cos(ang), ay = Math.sin(ang);
        return Math.abs(ax * b.ury - ay * b.urx) > 0.72;
    };

    for (const b of rawBlobs) {
        if (b.area < Math.max(4, unitD * unitD * 0.2)) continue;
        const fillDensity = b.area / (b.rSpan * b.tSpan);
        // 真正的 4:30 徽章显著大于普通圆点/粘连双点且呈紧凑圆盘或长弧；小数据区连通域一律走轨道拆分，严禁进入轮廓兜底
        const minEmblemArea = rawUnitD * rawUnitD * 12;
        const hasEmblemArea = b.area >= minEmblemArea;
        const maxSpan = Math.max(b.rSpan, b.tSpan);
        // 真正 4:30 徽章：紧凑实心圆盘（面积大且近似等宽高）
        const discLike = hasEmblemArea && b.rSpan >= outerR * 0.14 && b.tSpan >= outerR * 0.14 && Math.abs(b.rSpan - b.tSpan) <= maxSpan * 0.45;
        // 弯曲 S / C 弧标志：切向骨架长且弯曲度显著；拟合失败则退回数据区轨道拆分，绝不走轮廓兜底
        const longArc = pcaIsTangential(b) && b.area >= rawUnitD * rawUnitD * 2.5 && maxSpan >= 3.2 * rawUnitD;
        const shapeGate = (b.tSpan > rawUnitD * 1.75 && fillDensity < 0.72) || b.tSpan > rawUnitD * 2.8 || pcaIsTangential(b);
        const isNonRadialEmblem = opts.preserveEmblem && (discLike || longArc) && shapeGate;
        if (logoClearR > 0 && !discLike && b.rMin <= logoClearR + 2.2) {
            const isThinSliver = b.rSpan < rawUnitD * 0.9 || fillDensity < 0.45;
            const [fgR, fgG, fgB] = hexRgb(opts.color || '#1c2230');
            let sr = 0, sg = 0, sb = 0, sn = 0;
            const step = Math.max(1, Math.floor(b.pixels.length / 40));
            if (info.rgba) {
                for (let pi = 0; pi < b.pixels.length; pi += step) {
                    const idx = (b.pixels[pi][1] * w + b.pixels[pi][0]) * 4;
                    sr += info.rgba[idx] || 0; sg += info.rgba[idx + 1] || 0; sb += info.rgba[idx + 2] || 0; sn++;
                }
            }
            const colorMismatch = sn > 0 && Math.hypot(sr / sn - fgR, sg / sn - fgG, sb / sn - fgB) > 85;
            if (isThinSliver || colorMismatch) continue; // 丢弃被 logoClearR 切剩的 Logo 边缘碎片
        }
        let peak = 0;
        for (let i = 0; i < b.pixels.length; i++) {
            const v = field[b.pixels[i][1] * w + b.pixels[i][0]];
            if (v > peak) peak = v;
        }
        let emblemHandled = false;
        if (isNonRadialEmblem) {
            // 徽章独立原色（默认）或跟随用户前景色；从原图 RGBA 实心区域取中位 RGB
            const badgeColor = opts.preserveBadgeColor
                ? sampleOriginalBadgeColor(info.rgba, w, h, b.pixels, opts.color)
                : opts.color;
            // 1) 官方小程序圆形徽章 + 参数化 S 曲线真镂空（polygon-clipping evenodd 复合路径）
            const badge = fitMiniProgramOuterBadge(field, w, h, b.pixels, thresh, scale, offX, offY, badgeColor, opts.badgeStrokeScale);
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
                emblemPrimitives.push({ kind: 'strokePath', nodes: cap.nodes, strokeWidth: cap.strokeWidth, color: badgeColor, ...(cap.arc ? { arc: cap.arc } : {}) });
                continue;
            }
            // 3) 仅实心圆盘徽章允许轮廓兜底；普通小连通域一律继续走轨道拆分
            if (discLike) {
                const rings = traceBlobSubfieldRings(field, w, h, b.pixels, thresh, scale, offX, offY);
                for (const group of rings) emblemPrimitives.push({ kind: 'path', rings: group, fill: badgeColor });
                emblemHandled = true;
            }
        }
        if (emblemHandled) continue;
        if (b.tSpan <= rawUnitD * 1.75) {
            emitFromSeg(b.urx, b.ury, b.rMin, b.rMax, b.tCenter, b.area, peak);
        } else {
            const numTracks = Math.max(2, Math.round(b.tSpan / rawUnitD)), trackW = b.tSpan / numTracks;
            for (let ti = 0; ti < numTracks; ti++) {
                const tLo = b.tMin + ti * trackW, tHi = tLo + trackW, tMid = (tLo + tHi) * 0.5, rVals: number[] = [];
                for (const [px, py] of b.pixels) {
                    const dx = px - ccx, dy = py - ccy, tp = dx * b.utx + dy * b.uty;
                    if (tp >= tLo && tp < tHi) rVals.push(dx * b.urx + dy * b.ury);
                }
                if (rVals.length < 3) continue;
                rVals.sort((a, b2) => a - b2);
                let s0 = rVals[0], sp = rVals[0];
                for (let i = 1; i < rVals.length; i++) {
                    if (rVals[i] - sp > Math.max(2.2, unitD * 0.45)) { emitFromSeg(b.urx, b.ury, s0, sp, tMid, b.area, peak); s0 = rVals[i]; }
                    sp = rVals[i];
                }
                emitFromSeg(b.urx, b.ury, s0, sp, tMid, b.area, peak);
            }
        }
    }

    const sectorMin: number[] = [];
    for (let s = 0; s < 12; s++) {
        let m = Infinity;
        const inSector = (x: number, y: number): boolean => {
            const deg = (Math.atan2(y - ccy, x - ccx) * 180 / Math.PI + 360 + 15) % 360;
            return Math.floor(deg / 30) === s;
        };
        for (const c of circles) if (inSector(c.cx, c.cy)) m = Math.min(m, Math.hypot(c.cx - ccx, c.cy - ccy) - unitR);
        for (const c of capsules) if (inSector(c.cx, c.cy)) m = Math.min(m, Math.hypot(c.cx - ccx, c.cy - ccy) - c.len * 0.5);
        if (Number.isFinite(m)) sectorMin.push(m);
    }
    const rawRInner = median(sectorMin, logoR + unitD * 0.9);
    const RDataInner = Math.max(rawRInner, logoR + Math.max(unitD * 0.72, (rawRInner - logoR) * 0.9));
    // 温和齐平内渗元素：圆点径向外移、胶囊钳制内端并保持外端，绝不缩小全局尺寸或破坏外圈拓扑
    for (const c of circles) {
        const r = Math.hypot(c.cx - ccx, c.cy - ccy) || 1;
        const rIn = r - unitR;
        if (rIn < RDataInner) {
            const shift = RDataInner - rIn;
            c.cx += (c.cx - ccx) / r * shift; c.cy += (c.cy - ccy) / r * shift;
        }
    }
    for (const c of capsules) {
        const rMid = Math.hypot(c.cx - ccx, c.cy - ccy);
        let rStart = rMid - c.len * 0.5, rEnd = rMid + c.len * 0.5;
        if (rStart < RDataInner) {
            rStart = RDataInner;
            if (rEnd - rStart < unitD * 1.32) rEnd = rStart + unitD * 1.32;
            const mid = (rStart + rEnd) * 0.5;
            c.cx = ccx + c.urx * mid + c.utx * c.tOffset;
            c.cy = ccy + c.ury * mid + c.uty * c.tOffset;
            c.len = rEnd - rStart;
            c.r1 = rStart + unitR; c.r2 = rEnd - unitR;
        }
    }
    // 4:30 绿色徽章保护圈：轻微擦边数据点沿远离徽章方向钳制到 badgeR + 0.5D 外
    if (opts.preserveEmblem) {
        const ba = theta0 + Math.PI / 4, bDist = outerR * 0.72;
        const bx = ccx + Math.cos(ba) * bDist, by = ccy + Math.sin(ba) * bDist;
        const bR = outerR * 0.135 + unitD * 0.5;
        const protect = (o: { cx: number; cy: number }): void => {
            const dx = o.cx - bx, dy = o.cy - by, d = Math.hypot(dx, dy) || 1;
            const need = bR + unitR - d;
            if (need > 0 && need <= unitD * 0.6) {
                const rx = o.cx - ccx, ry = o.cy - ccy, rd = Math.hypot(rx, ry) || 1;
                // 仅在径向向外能远离徽章时外移（避免内侧元素被反向推入 4:30 徽章）
                if (dx * rx + dy * ry > 0) {
                    o.cx += rx / rd * need; o.cy += ry / rd * need;
                }
            }
        };
        for (const c of circles) protect(c);
        for (const c of capsules) protect(c);
    }

    // 官方 36 / 54 / 72 射线角网格吸附：仅用长径向胶囊按长度加权，避免短圆点质心抖动拉低 R(K)
    const angles = [...circles, ...capsules].map(o => Math.atan2(o.cy - ccy, o.cx - ccx));
    const longCaps = capsules.filter(c => c.len >= 1.75 * unitD);
    const rayGrid = longCaps.length >= 10
        ? snapRayGridWeighted(longCaps.map(c => Math.atan2(c.cy - ccy, c.cx - ccx)), longCaps.map(c => c.len), theta0)
        : snapRayGrid(angles, theta0);
    if (rayGrid) {
        const step = Math.PI * 2 / rayGrid.K;
        const rotate = (x: number, y: number, d: number): [number, number] => {
            const c = Math.cos(d), s = Math.sin(d), dx = x - ccx, dy = y - ccy;
            return [ccx + dx * c - dy * s, ccy + dx * s + dy * c];
        };
        for (const o of circles) {
            const a = Math.atan2(o.cy - ccy, o.cx - ccx);
            const k = Math.round((a - rayGrid.theta) / step);
            const [nx, ny] = rotate(o.cx, o.cy, rayGrid.theta + k * step - a);
            o.cx = nx; o.cy = ny;
        }
        for (const c of capsules) {
            const a = Math.atan2(c.cy - ccy, c.cx - ccx);
            const k = Math.round((a - rayGrid.theta) / step);
            const delta = rayGrid.theta + k * step - a;
            const [nx, ny] = rotate(c.cx, c.cy, delta);
            c.cx = nx; c.cy = ny;
            const ca = Math.cos(delta), sa = Math.sin(delta);
            const ux = c.urx * ca - c.ury * sa, uy = c.urx * sa + c.ury * ca;
            c.urx = ux; c.ury = uy; c.utx = -uy; c.uty = ux;
            c.angleDeg = Math.atan2(uy, ux) * 180 / Math.PI;
        }
    }
    const distToCapsuleSeg = (px: number, py: number, cap: HybridRawResult['capsules'][number]): number => {
        const ax = ccx + cap.urx * cap.r1 + cap.utx * cap.tOffset;
        const ay = ccy + cap.ury * cap.r1 + cap.uty * cap.tOffset;
        const bx = ccx + cap.urx * cap.r2 + cap.utx * cap.tOffset;
        const by = ccy + cap.ury * cap.r2 + cap.uty * cap.tOffset;
        const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
        const t = l2 > 1e-6 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2)) : 0;
        return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
    };
    const filteredCircles = circles.filter(dot => {
        const r = Math.hypot(dot.cx - ccx, dot.cy - ccy);
        const nearInnerRim = r - unitR <= RDataInner + 2.0;
        if (!nearInnerRim) return true;
        return !capsules.some(cap => distToCapsuleSeg(dot.cx, dot.cy, cap) < unitD * 0.95);
    });
    return { locators, circles: filteredCircles, capsules, emblemPrimitives, unitD, center: { cx: ccx, cy: ccy, theta: theta0 }, rayGrid };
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
    angleRad: number, sweepDeg: number, mirrorX: boolean,
    stepOverride?: number
): number {
    return scoreWeChatSMaskBatch(holeBin, bw, bh, lcx, lcy, rArc, halfSpine, [strokeR], angleRad, sweepDeg, mirrorX, stepOverride)[0];
}

/** 同一组几何参数下批量评估多个线宽：minD² 仅计算一次，线宽阈值仅做比较 */
function scoreWeChatSMaskBatch(
    holeBin: Uint8Array, bw: number, bh: number,
    lcx: number, lcy: number, rArc: number, halfSpine: number,
    strokeRs: readonly number[],
    angleRad: number, sweepDeg: number, mirrorX: boolean,
    stepOverride?: number
): number[] {
    const ca = Math.cos(angleRad), sa = Math.sin(angleRad);
    const sxSign = mirrorX ? -1 : 1;
    const rad = sweepDeg * Math.PI / 180;
    const endAngU = Math.PI + rad, endAngL = rad;
    const endUx = rArc * Math.cos(endAngU), endUy = rArc * Math.sin(endAngU);
    const endLx = rArc * Math.cos(endAngL), endLy = rArc * Math.sin(endAngL);
    const cRad = Math.cos(rad), sRad = Math.sin(rad), wideSweep = rad >= Math.PI;
    const m = strokeRs.length;
    const r2s = new Float64Array(m);
    let minR2 = Infinity, maxR2 = 0;
    for (let i = 0; i < m; i++) {
        const r = r2s[i] = strokeRs[i] * strokeRs[i];
        if (r < minR2) minR2 = r;
        if (r > maxR2) maxR2 = r;
    }
    const step = stepOverride ?? Math.max(1, Math.floor(Math.min(bw, bh) / 28));
    let maskCount = 0;
    const shapeCounts = new Int32Array(m), interCounts = new Int32Array(m);
    for (let y = 0; y < bh; y += step) {
        const dy = y - lcy;
        for (let x = 0; x < bw; x += step) {
            const dx = x - lcx;
            const isMask = holeBin[y * bw + x] === 1;
            if (isMask) maskCount++;
            const lx = (dx * ca + dy * sa) * sxSign;
            const ly = -dx * sa + dy * ca;
            const cly = Math.max(-halfSpine, Math.min(halfSpine, ly));
            let minD2 = lx * lx + (ly - cly) * (ly - cly);
            if (minD2 > minR2) {
                const udx = lx - rArc, udy = ly + halfSpine;
                // 扇形判据 [0, rad]（省去每像素 atan2）：w = (-udx, -udy)，Δ = angle(w)
                const uCross = -cRad * udy + sRad * udx;
                const uIn = wideSweep ? (udy <= 0 || uCross < 0) : (udy <= 0 && uCross <= 0);
                if (uIn) {
                    const d = Math.sqrt(udx * udx + udy * udy) - rArc;
                    const d2 = d * d;
                    if (d2 < minD2) minD2 = d2;
                } else {
                    const e1 = (udx + rArc) * (udx + rArc) + udy * udy;
                    const eu = udx - endUx, ev = udy - endUy;
                    const d2 = Math.min(e1, eu * eu + ev * ev);
                    if (d2 < minD2) minD2 = d2;
                }
            }
            if (minD2 > minR2) {
                const ldx = lx + rArc, ldy = ly - halfSpine;
                const lCross = cRad * ldy - sRad * ldx;
                const lIn = wideSweep ? (ldy >= 0 || lCross < 0) : (ldy >= 0 && lCross <= 0);
                if (lIn) {
                    const d = Math.sqrt(ldx * ldx + ldy * ldy) - rArc;
                    const d2 = d * d;
                    if (d2 < minD2) minD2 = d2;
                } else {
                    const e1 = (ldx - rArc) * (ldx - rArc) + ldy * ldy;
                    const elx = ldx - endLx, ely = ldy - endLy;
                    const d2 = Math.min(e1, elx * elx + ely * ely);
                    if (d2 < minD2) minD2 = d2;
                }
            }
            if (minD2 <= maxR2) {
                for (let i = 0; i < m; i++) {
                    if (minD2 <= r2s[i]) {
                        shapeCounts[i]++;
                        if (isMask) interCounts[i]++;
                    }
                }
            }
        }
    }
    const res = new Array<number>(m);
    for (let i = 0; i < m; i++) {
        const union = maskCount + shapeCounts[i] - interCounts[i];
        res[i] = union > 0 ? interCounts[i] / union : 0;
    }
    return res;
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
        // 外环直接复用精确 4 节点三次贝塞尔正圆（signedArea > 0）；S 曲线孔洞用 Schneider 最小二乘拟合大幅降点
        const holeRings: QrPathNode[][] = (best as Poly).slice(1).map(ring => {
            const pts = ring.length > 1 && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1]
                ? ring.slice(0, ring.length - 1) : ring;
            return fitClosedRingBeziers(pts, 0.45, 45);
        }).filter(ring => ring.length >= 3);
        const rings = normalizeRingsWinding([circleRing(cx, cy, r), ...holeRings]);
        if (rings.length < 1) return null;
        return { kind: 'path', rings, fill: color, fillRule: 'evenodd' };
    } catch { return null; }
}

export interface BadgeFitResult {
    /** 真镂空徽章图元：外圆 − S 曲线圆头描边（evenodd 复合路径，无描边，跨软件兼容） */
    primitive: QrPrimitive;
    cx: number; cy: number; r: number;
    strokeWidth: number;
    iou: number;
}

/** 从外圆 72 条射线的 80%→20% 过渡带宽度中位数反推图像模糊标准差 σ（抗邻近黑点离群射线） */
function estimateBadgeBlurSigma(
    field: Float32Array, w: number, h: number,
    cx: number, cy: number, r: number, bgField: number, peakField: number
): number {
    const span = peakField - bgField;
    if (span <= 0.08) return 0;
    const lvl80 = bgField + 0.80 * span;
    const lvl20 = bgField + 0.20 * span;
    const maxOff = Math.max(4, Math.min(10, r * 0.22));
    const r0 = Math.max(r * 0.72, r - maxOff);
    const deltas: number[] = [];
    for (let k = 0; k < 72; k++) {
        const ang = (k / 72) * Math.PI * 2, ca = Math.cos(ang), sa = Math.sin(ang);
        let r80 = -1, r20 = -1;
        let prevR = r0, prevV = sampleBilinear(field, w, h, cx + ca * r0, cy + sa * r0);
        for (let rr = r0 + 0.2; rr <= r + maxOff; rr += 0.2) {
            const v = sampleBilinear(field, w, h, cx + ca * rr, cy + sa * rr);
            if (r80 < 0 && prevV >= lvl80 && v < lvl80) {
                r80 = prevR + 0.2 * (prevV - lvl80) / Math.max(1e-6, prevV - v);
            }
            if (r80 >= 0 && r20 < 0 && prevV >= lvl20 && v < lvl20) {
                r20 = prevR + 0.2 * (prevV - lvl20) / Math.max(1e-6, prevV - v);
                break;
            }
            prevR = rr; prevV = v;
        }
        if (r80 >= 0 && r20 > r80) deltas.push(r20 - r80);
    }
    if (deltas.length < 24) return 0;
    deltas.sort((a, b) => a - b);
    // 2 * sqrt(2) * erfinv(0.6) ≈ 1.6832
    return deltas[deltas.length >> 1] / 1.6832;
}

/** 可分离高斯模糊（零填充，适合徽章内部 S 曲线软掩码） */
function blurMaskSeparable(
    src: Float32Array, tmp: Float32Array, dst: Float32Array,
    bw: number, bh: number, kernel: Float32Array, kRad: number
): void {
    for (let y = 0; y < bh; y++) {
        const row = y * bw;
        for (let x = 0; x < bw; x++) {
            let s = 0;
            const k0 = Math.max(-kRad, -x), k1 = Math.min(kRad, bw - 1 - x);
            for (let k = k0; k <= k1; k++) s += src[row + x + k] * kernel[k + kRad];
            tmp[row + x] = s;
        }
    }
    for (let y = 0; y < bh; y++) {
        const k0 = Math.max(-kRad, -y), k1 = Math.min(kRad, bh - 1 - y);
        const row = y * bw;
        for (let x = 0; x < bw; x++) {
            let s = 0;
            for (let k = k0; k <= k1; k++) s += tmp[(y + k) * bw + x] * kernel[k + kRad];
            dst[row + x] = s;
        }
    }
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

    // 局部自归一化：彩色徽章（如微信绿 #07c160）的全局 field 峰值仅约 0.67–0.69，
    // 直接用全局 thresh=0.50 会实际切在 72%–75% 处，导致外圆缩小、白洞 S 胶囊显著变粗
    const badgeVals: number[] = [];
    for (const [px, py] of pixels) {
        if (px >= 0 && px < w && py >= 0 && py < h) badgeVals.push(field[py * w + px]);
    }
    badgeVals.sort((a, b) => a - b);
    const peakField = badgeVals.length ? badgeVals[Math.min(badgeVals.length - 1, Math.floor(badgeVals.length * 0.90))] : 1;
    const bgVals: number[] = [];
    const bgPad = 4;
    for (let y = Math.max(0, y0 - bgPad); y <= Math.min(h - 1, y1 + bgPad); y++) {
        for (let x = Math.max(0, x0 - bgPad); x <= Math.min(w - 1, x1 + bgPad); x++) {
            const lx = x - x0 + pad, ly = y - y0 + pad;
            const inPad = lx >= 0 && lx < pw && ly >= 0 && ly < ph;
            if ((!inPad || ext[ly * pw + lx]) && field[y * w + x] < thresh) bgVals.push(field[y * w + x]);
        }
    }
    bgVals.sort((a, b) => a - b);
    const bgField = bgVals.length >= 16
        ? Math.min(peakField * 0.25, bgVals[Math.floor(bgVals.length * 0.20)])
        : 0;
    const localThresh = Math.max(bgField + 0.08, Math.min(thresh, bgField + (peakField - bgField) * thresh));
    const renorm = peakField > bgField + 0.08 && localThresh < thresh - 0.02;

    if (renorm) {
        // 严格在已封闭的 !ext 内重切孔洞，避免与外部黑色码点连通泄漏
        const refinedHole = new Uint8Array(bw * bh);
        let rArea = 0, rHx = 0, rHy = 0;
        for (let y = 0; y < bh; y++) {
            const fy = y0 + y;
            for (let x = 0; x < bw; x++) {
                if (!ext[(y + pad) * pw + (x + pad)] && field[fy * w + (x0 + x)] < localThresh) {
                    refinedHole[y * bw + x] = 1;
                    rArea++; rHx += x; rHy += y;
                }
            }
        }
        if (rArea >= 12 && rArea / Math.max(1, filledArea) <= 0.65) {
            holeBin.set(refinedHole);
            holeArea = rArea; hxSum = rHx; hySum = rHy;
        }
    }

    const cx0 = x0 + bw * 0.5, cy0 = y0 + bh * 0.5;
    const rOuterSearch = Math.max(bw, bh) * 0.58, rInnerStop = Math.min(bw, bh) * 0.28;
    const maxGrow = Math.max(3.5, Math.max(bw, bh) * 0.08);
    const edgePts: { x: number; y: number }[] = [];
    const N = 72;
    for (let k = 0; k < N; k++) {
        const ang = (k / N) * Math.PI * 2, ca = Math.cos(ang), sa = Math.sin(ang);
        let rHit = -1;
        for (let r = rOuterSearch; r >= rInnerStop; r -= 0.3) {
            if (sampleBilinear(field, w, h, cx0 + ca * r, cy0 + sa * r) >= thresh) { rHit = r; break; }
        }
        if (rHit < 0) continue;
        if (renorm) {
            // 从全局阈值边沿继续向外步进至 localThresh，遇邻近更暗黑码点时立即停止
            let rg = rHit;
            let prevV = sampleBilinear(field, w, h, cx0 + ca * rg, cy0 + sa * rg);
            while (rg + 0.25 <= rHit + maxGrow) {
                const v = sampleBilinear(field, w, h, cx0 + ca * (rg + 0.25), cy0 + sa * (rg + 0.25));
                if (v < localThresh) {
                    const frac = (prevV - localThresh) / Math.max(1e-6, prevV - v);
                    rg += 0.25 * Math.max(0, Math.min(1, frac));
                    break;
                }
                if (v > peakField * 1.12 && v > prevV + 0.02) break;
                prevV = v;
                rg += 0.25;
            }
            rHit = rg;
        }
        edgePts.push({ x: cx0 + ca * rHit, y: cy0 + sa * rHit });
    }
    if (edgePts.length < 36) return null;
    const fit0 = fitCircleLeastSquares(edgePts);
    if (!fit0) return null;
    let fit = fit0;
    let checkPts = edgePts;
    if (renorm) {
        const radii = edgePts.map(p => Math.hypot(p.x - fit0.cx, p.y - fit0.cy));
        const medR = median(radii, fit0.r);
        const tol = Math.max(1.5, medR * 0.06);
        const inliers = edgePts.filter((_, i) => Math.abs(radii[i] - medR) <= tol);
        if (inliers.length >= 36) {
            fit = fitCircleLeastSquares(inliers) || fit0;
            checkPts = inliers;
        }
    }
    let err2 = 0, rMin = Infinity, rMax = 0;
    for (const p of checkPts) {
        const rr = Math.hypot(p.x - fit.cx, p.y - fit.cy), dr = rr - fit.r;
        err2 += dr * dr;
        if (rr < rMin) rMin = rr; if (rr > rMax) rMax = rr;
    }
    const rmsRel = Math.sqrt(err2 / checkPts.length) / Math.max(1, fit.r);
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
    // 距离变换 dtHole 本身已是半线宽：去除过激的 ×0.64 收缩，并将上限从 0.078R 放宽至 0.115R
    const rawStrokeR = sRadii.length >= 3 ? sRadii[Math.floor(sRadii.length * 0.50)] * 0.88 : fit.r * 0.088;
    const estStrokeR = Math.max(fit.r * 0.055, Math.min(fit.r * 0.115, rawStrokeR));

    // 评分中心与实际绘制中心（fit.cx, fit.cy）对齐，除非孔洞明显偏心 (>0.12R)
    const hcx = fit.cx - x0, hcy = fit.cy - y0;
    const fitCx = Math.hypot(hcx - lcx, hcy - lcy) <= fit.r * 0.12 ? hcx : lcx;
    const fitCy = Math.hypot(hcx - lcx, hcy - lcy) <= fit.r * 0.12 ? hcy : lcy;

    const baseAngles = [0, pcaAngle, pcaAngle - Math.PI * 0.5, pcaAngle + Math.PI * 0.5];
    const rArcCands = [fit.r * 0.20, fit.r * 0.24, fit.r * 0.28, fit.r * 0.32];
    const spineCands = [fit.r * 0.08, fit.r * 0.14, fit.r * 0.20, fit.r * 0.25, fit.r * 0.30];
    const stCands = [
        Math.max(fit.r * 0.05, estStrokeR * 0.82),
        estStrokeR * 0.92,
        estStrokeR,
        Math.min(fit.r * 0.12, estStrokeR * 1.10),
        Math.min(fit.r * 0.12, estStrokeR * 1.20)
    ];
    let best = { iou: 0, ang: 0, rA: fit.r * 0.28, hs: fit.r * 0.24, sw: 240, stR: estStrokeR, mirrorX: false };

    // 阶段 1：方向 / 镜像 / 弧半径 / 脊长粗搜索（保持快速 step）
    for (const mirrorX of [false, true]) {
        for (const baseAng of baseAngles) {
            for (const dDeg of [-15, 0, 15]) {
                const ang = baseAng + (dDeg * Math.PI) / 180;
                for (const rA of rArcCands) {
                    for (const hs of spineCands) {
                        const iou = scoreWeChatSMask(holeBin, bw, bh, fitCx, fitCy, rA, hs, estStrokeR, ang, 240, mirrorX);
                        if (iou > best.iou) best = { iou, ang, rA, hs, sw: 240, stR: estStrokeR, mirrorX };
                    }
                }
            }
        }
    }

    // 性能保护：真实 S 徽章粗搜索 IoU 通常 > 0.6；中心彩色 Logo 等非徽章圆盘粗搜索 IoU 很低，
    // 跳过昂贵的全像素细网格与坐标下降，直接走下方非标准徽章兜底
    if (best.iou >= 0.40) {
    // 阶段 2：全像素 step=1 细网格搜索
    const bAng = best.ang, bR = best.rA, bHs = best.hs, bMir = best.mirrorX;
    for (const dDeg of [-8, -4, 0, 4, 8]) {
        const ang = bAng + (dDeg * Math.PI) / 180;
        for (const rA of [bR * 0.88, bR * 0.94, bR, bR * 1.06, bR * 1.12]) {
            for (const hs of [bHs * 0.82, bHs * 0.92, bHs, bHs * 1.12, bHs * 1.22]) {
                for (const sw of [205, 220, 232, 242, 252, 265]) {
                    const ious = scoreWeChatSMaskBatch(holeBin, bw, bh, fitCx, fitCy, rA, hs, stCands, ang, sw, bMir, 1);
                    for (let si = 0; si < stCands.length; si++) {
                        const iou = ious[si];
                        if (iou > best.iou) best = { iou, ang, rA, hs, sw, stR: stCands[si], mirrorX: bMir };
                    }
                }
            }
        }
    }

    // 阶段 3：连续坐标下降精修（角度至 ±1°、线宽 ±0.004R、脊长/半径 ±0.01R、扫角 ±3°）
    const clampR = (v: number): number => Math.max(fit.r * 0.14, Math.min(fit.r * 0.38, v));
    const clampHs = (v: number): number => Math.max(fit.r * 0.02, Math.min(fit.r * 0.36, v));
    const clampSt = (v: number): number => Math.max(fit.r * 0.05, Math.min(fit.r * 0.125, v));
    const clampSw = (v: number): number => Math.max(180, Math.min(280, v));
    for (const frac of [1, 0.45]) {
        const dAng = (4 * frac * Math.PI) / 180;
        const dR = fit.r * 0.02 * frac;
        const dHs = fit.r * 0.025 * frac;
        const dSt = fit.r * 0.01 * frac;
        const dSw = 8 * frac;
        for (const d of [-dAng, dAng]) {
            const ang = best.ang + d;
            const iou = scoreWeChatSMask(holeBin, bw, bh, fitCx, fitCy, best.rA, best.hs, best.stR, ang, best.sw, bMir, 1);
            if (iou > best.iou) best = { ...best, iou, ang };
        }
        for (const d of [-dR, dR]) {
            const rA = clampR(best.rA + d);
            const iou = scoreWeChatSMask(holeBin, bw, bh, fitCx, fitCy, rA, best.hs, best.stR, best.ang, best.sw, bMir, 1);
            if (iou > best.iou) best = { ...best, iou, rA };
        }
        for (const d of [-dHs, dHs]) {
            const hs = clampHs(best.hs + d);
            const iou = scoreWeChatSMask(holeBin, bw, bh, fitCx, fitCy, best.rA, hs, best.stR, best.ang, best.sw, bMir, 1);
            if (iou > best.iou) best = { ...best, iou, hs };
        }
        for (const d of [-dSt, dSt]) {
            const stR = clampSt(best.stR + d);
            const iou = scoreWeChatSMask(holeBin, bw, bh, fitCx, fitCy, best.rA, best.hs, stR, best.ang, best.sw, bMir, 1);
            if (iou > best.iou) best = { ...best, iou, stR };
        }
        for (const d of [-dSw, dSw]) {
            const sw = clampSw(best.sw + d);
            const iou = scoreWeChatSMask(holeBin, bw, bh, fitCx, fitCy, best.rA, best.hs, best.stR, best.ang, sw, bMir, 1);
            if (iou > best.iou) best = { ...best, iou, sw };
        }
    }

    // 阶段 4：模糊感知连续场精修，消除二维高斯模糊造成的圆头端点回缩（清晰图 σ < 0.70 自动跳过）
    if (best.iou >= 0.62) {
        const sigmaEst = estimateBadgeBlurSigma(field, w, h, fit.cx, fit.cy, fit.r, bgField, peakField);
        const fieldSpan = peakField - bgField;
        if (sigmaEst >= 0.70 && fieldSpan > 0.08) {
            const sig = Math.min(4.0, sigmaEst);
            const kRad = Math.max(1, Math.ceil(sig * 2.4));
            const kernel = new Float32Array(kRad * 2 + 1);
            let kSum = 0;
            for (let i = -kRad; i <= kRad; i++) {
                const kv = Math.exp(-(i * i) / (2 * sig * sig));
                kernel[i + kRad] = kv; kSum += kv;
            }
            for (let i = 0; i < kernel.length; i++) kernel[i] /= kSum;

            const nPix = bw * bh;
            const normWhite = new Float32Array(nPix);
            const maskIdx: number[] = [];
            const rLim = fit.r * 0.85;
            for (let y = 0; y < bh; y++) {
                const fy = y0 + y;
                for (let x = 0; x < bw; x++) {
                    const idx = y * bw + x;
                    const v = 1 - (field[fy * w + (x0 + x)] - bgField) / fieldSpan;
                    normWhite[idx] = v < 0 ? 0 : v > 1 ? 1 : v;
                    if (Math.hypot(x - fitCx, y - fitCy) < rLim) maskIdx.push(idx);
                }
            }
            if (maskIdx.length >= 16) {
                const pred = new Float32Array(nPix);
                const tmp = new Float32Array(nPix);
                const blurred = new Float32Array(nPix);
                const evalMse = (rA: number, hs: number, stR: number, ang: number, sw: number): number => {
                    const ca = Math.cos(ang), sa = Math.sin(ang);
                    const sxSign = bMir ? -1 : 1;
                    const rad = sw * Math.PI / 180;
                    const cRad = Math.cos(rad), sRad = Math.sin(rad), wideSweep = rad >= Math.PI;
                    const endUx = rA * Math.cos(Math.PI + rad), endUy = rA * Math.sin(Math.PI + rad);
                    const endLx = rA * Math.cos(rad), endLy = rA * Math.sin(rad);
                    for (let y = 0; y < bh; y++) {
                        const dy = y - fitCy, row = y * bw;
                        for (let x = 0; x < bw; x++) {
                            const dx = x - fitCx;
                            const lx = (dx * ca + dy * sa) * sxSign;
                            const ly = -dx * sa + dy * ca;
                            const cly = Math.max(-hs, Math.min(hs, ly));
                            let minD2 = lx * lx + (ly - cly) * (ly - cly);

                            const udx = lx - rA, udy = ly + hs;
                            const uIn = wideSweep ? (udy <= 0 || -cRad * udy + sRad * udx < 0) : (udy <= 0 && -cRad * udy + sRad * udx <= 0);
                            if (uIn) {
                                const d = Math.hypot(udx, udy) - rA;
                                if (d * d < minD2) minD2 = d * d;
                            } else {
                                const e1 = (udx + rA) * (udx + rA) + udy * udy;
                                const eu = udx - endUx, ev = udy - endUy;
                                const d2 = Math.min(e1, eu * eu + ev * ev);
                                if (d2 < minD2) minD2 = d2;
                            }

                            const ldx = lx + rA, ldy = ly - hs;
                            const lIn = wideSweep ? (ldy >= 0 || cRad * ldy - sRad * ldx < 0) : (ldy >= 0 && cRad * ldy - sRad * ldx <= 0);
                            if (lIn) {
                                const d = Math.hypot(ldx, ldy) - rA;
                                if (d * d < minD2) minD2 = d * d;
                            } else {
                                const e1 = (ldx - rA) * (ldx - rA) + ldy * ldy;
                                const elx = ldx - endLx, ely = ldy - endLy;
                                const d2 = Math.min(e1, elx * elx + ely * ely);
                                if (d2 < minD2) minD2 = d2;
                            }

                            const a = 0.5 + (stR - Math.sqrt(minD2));
                            pred[row + x] = a < 0 ? 0 : a > 1 ? 1 : a;
                        }
                    }
                    blurMaskSeparable(pred, tmp, blurred, bw, bh, kernel, kRad);
                    let sse = 0;
                    for (let i = 0; i < maskIdx.length; i++) {
                        const idx = maskIdx[i];
                        const diff = blurred[idx] - normWhite[idx];
                        sse += diff * diff;
                    }
                    return sse / maskIdx.length;
                };

                let { ang, rA, hs, sw, stR } = best;
                const initE = evalMse(rA, hs, stR, ang, sw);
                let bestE = initE;
                for (const frac of [1, 0.5, 0.25]) {
                    const swSteps = frac === 1
                        ? [-12, -8, -4, 4, 8, 12, 16, 20, 24]
                        : [-6 * frac, -3 * frac, 3 * frac, 6 * frac];
                    for (const ds of swSteps) {
                        const v = clampSw(sw + ds);
                        const e = evalMse(rA, hs, stR, ang, v);
                        if (e < bestE) { bestE = e; sw = v; }
                    }
                    for (const da of [-3 * frac, -1.5 * frac, 1.5 * frac, 3 * frac]) {
                        const v = ang + (da * Math.PI) / 180;
                        const e = evalMse(rA, hs, stR, v, sw);
                        if (e < bestE) { bestE = e; ang = v; }
                    }
                    for (const dr of [-fit.r * 0.02 * frac, fit.r * 0.02 * frac]) {
                        const v = clampR(rA + dr);
                        const e = evalMse(v, hs, stR, ang, sw);
                        if (e < bestE) { bestE = e; rA = v; }
                    }
                    for (const dh of [-fit.r * 0.02 * frac, fit.r * 0.02 * frac]) {
                        const v = clampHs(hs + dh);
                        const e = evalMse(rA, v, stR, ang, sw);
                        if (e < bestE) { bestE = e; hs = v; }
                    }
                    for (const dt of [-fit.r * 0.008 * frac, fit.r * 0.008 * frac]) {
                        const v = clampSt(stR + dt);
                        const e = evalMse(rA, hs, v, ang, sw);
                        if (e < bestE) { bestE = e; stR = v; }
                    }
                }
                if (bestE < initE * 0.99) {
                    best = { ...best, ang, rA, hs, sw, stR };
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

export interface LogoVectorizeMeta {
    logoTypeHint?: 'vector' | 'photo';
    gradientAngleDeg?: number;
    colorCount?: number;
}

/**
 * v9 中心标徽高级矢量化：双边保边预滤波 + ROI 外环背景色采样 + 正圆/圆角矩形底板稳健检测 +
 * 任意角度线性/径向渐变最小二乘拟合 + CIELAB 多色量化 Stacking + 硬角点 Schneider 三次贝塞尔拟合。
 * 全部为纯数据输入输出，无 DOM 依赖；失败时由 vectorizeCenterLogoCircle 回退到 v8 引擎。
 */
function uniformRing(p: GridXY[], step: number): GridXY[] {
    const out: GridXY[] = []; let carry = 0;
    for (let i = 0; i < p.length; i++) {
        const a = p[i], b = p[(i + 1) % p.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
        let d = carry;
        for (; d < L; d += step) out.push([a[0] + (b[0] - a[0]) * d / L, a[1] + (b[1] - a[1]) * d / L]);
        carry = d - L;
    }
    return out;
}

function vectorizeLogoV9(
    srcData: ArrayLike<number>, srcW: number, srcH: number,
    roiX0: number, roiY0: number, roiWW: number, roiHW: number,
    scale: number, offX: number, offY: number,
    transparent: boolean, bgColor: string, meta?: LogoVectorizeMeta,
    flags?: { plateless?: boolean },
    sampleBox?: { x0: number; y0: number; w: number; h: number }
): QrPrimitive[] | null {
    void transparent; void bgColor;
    const S = 320;
    // sampleBox 为 srcData 像素坐标系内的采样窗口（logoRoi.data 已裁剪时取整块 0..width）；
    // roiX0/roiY0/roiWW/roiHW 为工作图坐标系内的物理位置（仅供 mapX/mapY/mapS 输出映射），两者不可混用
    const sb = sampleBox ?? { x0: roiX0, y0: roiY0, w: roiWW, h: roiHW };
    const sup = resampleRgbaBilinear(srcData, srcW, srcH, sb.x0, sb.y0, sb.w, sb.h, S);
    const mapX = (lx: number): number => (roiX0 + (lx / S) * roiWW) * scale + offX;
    const mapY = (ly: number): number => (roiY0 + (ly / S) * roiHW) * scale + offY;
    const mapS = ((roiWW + roiHW) * 0.5 / S) * scale;
    const rgb = bilateralFilterRgb(sup, S, S, 2, 1.6, 28);
    const at = (x: number, y: number): [number, number, number] => {
        const ix = Math.max(0, Math.min(S - 1, Math.round(x))), iy = Math.max(0, Math.min(S - 1, Math.round(y)));
        const p = (iy * S + ix) * 3;
        return [rgb[p], rgb[p + 1], rgb[p + 2]];
    };
    const alphaAt = (x: number, y: number): number => {
        const ix = Math.max(0, Math.min(S - 1, Math.round(x))), iy = Math.max(0, Math.min(S - 1, Math.round(y)));
        return sup[(iy * S + ix) * 4 + 3] ?? 255;
    };
    // 1) ROI 外环背景众数/中位数（不再写死 RGB > 210），支持透明底 Alpha
    const cxS = S * 0.5, cyS = S * 0.5, half = S * 0.5;
    const bgBins = new Map<number, { n: number; r: number; g: number; b: number }>();
    let bgAlpha = 0, bgAlphaN = 0;
    for (let y = 0; y < S; y += 2) for (let x = 0; x < S; x += 2) {
        const rr = Math.hypot(x - cxS, y - cyS);
        if (rr < half * 0.90 || rr > half * 1.38) continue;
        const a = alphaAt(x, y);
        if (a < 40) { bgAlpha++; bgAlphaN++; continue; }
        if (a < 180) continue;
        bgAlphaN++;
        const [r, g, b] = at(x, y);
        const key = (Math.round(r / 8) << 16) | (Math.round(g / 8) << 8) | Math.round(b / 8);
        const e = bgBins.get(key) || { n: 0, r: 0, g: 0, b: 0 };
        e.n++; e.r += r; e.g += g; e.b += b; bgBins.set(key, e);
    }
    const isTransparent = bgAlphaN > 0 && bgAlpha / bgAlphaN > 0.65;
    let bestBin: { n: number; r: number; g: number; b: number } | null = null;
    for (const e of bgBins.values()) if (!bestBin || e.n > bestBin.n) bestBin = e;
    const bgRef: [number, number, number] = bestBin
        ? [bestBin.r / bestBin.n, bestBin.g / bestBin.n, bestBin.b / bestBin.n]
        : [255, 255, 255];
    const colDistBg = (x: number, y: number): number => {
        if (alphaAt(x, y) < 120) return isTransparent ? 0 : 255;
        const [r, g, b] = at(x, y);
        return Math.hypot(r - bgRef[0], g - bgRef[1], b - bgRef[2]);
    };

    // 2) 中心徽章底板连通域（过滤角落漏入的 QR 模块）
    const mask = new Uint8Array(S * S);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) if (colDistBg(x, y) > 34) mask[y * S + x] = 1;
    const vis = new Uint8Array(S * S);
    let best: { minX: number; maxX: number; minY: number; maxY: number; area: number; pix: number[] } | null = null;
    for (let y = Math.max(0, Math.floor(cyS - half * 0.4)); y <= Math.min(S - 1, Math.ceil(cyS + half * 0.4)); y += 3) {
        for (let x = Math.max(0, Math.floor(cxS - half * 0.4)); x <= Math.min(S - 1, Math.ceil(cxS + half * 0.4)); x += 3) {
            const st = y * S + x;
            if (!mask[st] || vis[st]) continue;
            const q = [st]; vis[st] = 1;
            let minX = x, maxX = x, minY = y, maxY = y, area = 0;
            const pix: number[] = [];
            for (let head = 0; head < q.length; head++) {
                const idx = q[head], px = idx % S, py = (idx - px) / S;
                area++; pix.push(idx);
                if (px < minX) minX = px; if (px > maxX) maxX = px;
                if (py < minY) minY = py; if (py > maxY) maxY = py;
                if (px > 0 && mask[idx - 1] && !vis[idx - 1]) { vis[idx - 1] = 1; q.push(idx - 1); }
                if (px < S - 1 && mask[idx + 1] && !vis[idx + 1]) { vis[idx + 1] = 1; q.push(idx + 1); }
                if (py > 0 && mask[idx - S] && !vis[idx - S]) { vis[idx - S] = 1; q.push(idx - S); }
                if (py < S - 1 && mask[idx + S] && !vis[idx + S]) { vis[idx + S] = 1; q.push(idx + S); }
            }
            if (!best || area > best.area) best = { minX, maxX, minY, maxY, area, pix };
        }
    }
    if (!best || best.area < S * S * 0.04) return null;

    // 3) 外洪泛孔洞 + 外向内 72 射线 Kåsa 圆拟合 / 缺角面积圆角矩形
    let bw = best.maxX - best.minX + 1, bh = best.maxY - best.minY + 1;
    let cFill = new Uint8Array(bw * bh);
    for (const idx of best.pix) {
        const px = idx % S, py = (idx - px) / S;
        cFill[(py - best.minY) * bw + (px - best.minX)] = 1;
    }
    const ext = new Uint8Array(bw * bh), qExt: number[] = [];
    for (let x = 0; x < bw; x++) { if (!cFill[x]) { ext[x] = 1; qExt.push(x); } const b = (bh - 1) * bw + x; if (!cFill[b] && !ext[b]) { ext[b] = 1; qExt.push(b); } }
    for (let y = 0; y < bh; y++) { const l = y * bw; if (!cFill[l] && !ext[l]) { ext[l] = 1; qExt.push(l); } const r = y * bw + bw - 1; if (!cFill[r] && !ext[r]) { ext[r] = 1; qExt.push(r); } }
    for (let head = 0; head < qExt.length; head++) {
        const idx = qExt[head], px = idx % bw, py = (idx - px) / bw;
        if (px > 0 && !cFill[idx - 1] && !ext[idx - 1]) { ext[idx - 1] = 1; qExt.push(idx - 1); }
        if (px < bw - 1 && !cFill[idx + 1] && !ext[idx + 1]) { ext[idx + 1] = 1; qExt.push(idx + 1); }
        if (py > 0 && !cFill[idx - bw] && !ext[idx - bw]) { ext[idx - bw] = 1; qExt.push(idx - bw); }
        if (py < bh - 1 && !cFill[idx + bw] && !ext[idx + bw]) { ext[idx + bw] = 1; qExt.push(idx + bw); }
    }
    let filledArea = 0;
    // 外洪泛补洞：白底上的白色图标属于底板内部，必须纳入底板覆盖范围
    for (let i = 0; i < bw * bh; i++) { cFill[i] = ext[i] ? 0 : 1; if (cFill[i]) filledArea++; }
    const fillRatio = filledArea / Math.max(1, bw * bh);
    const bcx = best.minX + bw * 0.5, bcy = best.minY + bh * 0.5;
    const edgePts: { x: number; y: number }[] = [];
    for (let k = 0; k < 72; k++) {
        const ang = (k / 72) * Math.PI * 2, ca = Math.cos(ang), sa = Math.sin(ang);
        for (let r = Math.max(bw, bh) * 0.72; r >= Math.min(bw, bh) * 0.25; r -= 0.6) {
            const lx = Math.round(bcx + ca * r) - best.minX, ly = Math.round(bcy + sa * r) - best.minY;
            if (lx >= 0 && lx < bw && ly >= 0 && ly < bh && !ext[ly * bw + lx]) { edgePts.push({ x: bcx + ca * r, y: bcy + sa * r }); break; }
        }
    }
    let cFit = edgePts.length >= 40 ? fitCircleLeastSquares(edgePts) : null;
    // 3b) 径向色彩梯度峰值边界：上浅下深渐变时固定色差阈值会浅顶内缩/深底外扩，改以 |d(RGB)/dr| 峰值做亚像素圆拟合
    const edgeMedR = median(edgePts.map(p => Math.hypot(p.x - bcx, p.y - bcy)), Math.min(bw, bh) * 0.45);
    const spanR = Math.min(8, edgeMedR * 0.06), rLo = Math.max(2, edgeMedR - spanR), rHi = edgeMedR + spanR;
    const gradMagAt = (x: number, y: number, ca: number, sa: number): number => {
        const [r1, g1, b1] = at(x + ca * 0.75, y + sa * 0.75);
        const [r0, g0, b0] = at(x - ca * 0.75, y - sa * 0.75);
        return Math.hypot(r1 - r0, g1 - g0, b1 - b0);
    };
    const gradPts: { x: number; y: number }[] = [];
    for (let k = 0; k < 72; k++) {
        const ang = (k / 72) * Math.PI * 2, ca = Math.cos(ang), sa = Math.sin(ang);
        let bestR = edgeMedR, bestG = -1;
        for (let r = rLo; r <= rHi; r += 0.5) {
            const g = gradMagAt(bcx + ca * r, bcy + sa * r, ca, sa);
            if (g > bestG) { bestG = g; bestR = r; }
        }
        if (bestR > rLo + 0.5 && bestR < rHi - 0.5) {
            const gm = gradMagAt(bcx + ca * (bestR - 0.5), bcy + sa * (bestR - 0.5), ca, sa);
            const gp = gradMagAt(bcx + ca * (bestR + 0.5), bcy + sa * (bestR + 0.5), ca, sa);
            const denom = gm - 2 * bestG + gp;
            if (Math.abs(denom) > 1e-6) bestR += 0.5 * (gm - gp) / denom;
        }
        gradPts.push({ x: bcx + ca * bestR, y: bcy + sa * bestR });
    }
    const gradRadii = gradPts.map(p => Math.hypot(p.x - bcx, p.y - bcy));
    const medGradR = median(gradRadii, edgeMedR);
    const inlierPts = gradPts.filter((_, i) => Math.abs(gradRadii[i] - medGradR) <= Math.max(3, medGradR * 0.035));
    const gFit = inlierPts.length >= 36 ? fitCircleLeastSquares(inlierPts) : null;
    if (gFit && gFit.r > edgeMedR * 0.85 && gFit.r < edgeMedR * 1.10) {
        let err2 = 0, rMin = Infinity, rMax = 0;
        for (const p of inlierPts) { const rr = Math.hypot(p.x - gFit.cx, p.y - gFit.cy); err2 += (rr - gFit.r) ** 2; if (rr < rMin) rMin = rr; if (rr > rMax) rMax = rr; }
        if (Math.sqrt(err2 / inlierPts.length) / Math.max(1, gFit.r) < 0.048 && rMax / Math.max(1, rMin) < 1.15) cFit = gFit;
    }
    // 剔除局部边缘渗漏/外凸 QR 模块造成的少数离群射线：先按中位半径圈出主圆簇再最小二乘精修
    if (edgePts.length >= 40) {
        const medR0 = median(edgePts.map(p => Math.hypot(p.x - bcx, p.y - bcy)), edgeMedR);
        const mainRays = edgePts.filter(p => Math.abs(Math.hypot(p.x - bcx, p.y - bcy) - medR0) <= medR0 * 0.06);
        if (mainRays.length >= edgePts.length * 0.8) {
            const fc = fitCircleLeastSquares(mainRays);
            if (fc && fc.r > 0) {
                const inner = mainRays.filter(p => Math.abs(Math.hypot(p.x - fc.cx, p.y - fc.cy) - fc.r) <= fc.r * 0.05);
                cFit = inner.length >= edgePts.length * 0.8 ? (fitCircleLeastSquares(inner) || fc) : fc;
            }
        }
    }
    let isCircle = false, rotation = 0;
    if (cFit) {
        let err2 = 0, inliers = 0, rMin = Infinity, rMax = 0;
        for (const p of edgePts) {
            const rr = Math.hypot(p.x - cFit.cx, p.y - cFit.cy);
            if (Math.abs(rr - cFit.r) > cFit.r * 0.06) continue;
            inliers++; err2 += (rr - cFit.r) ** 2; if (rr < rMin) rMin = rr; if (rr > rMax) rMax = rr;
        }
        isCircle = inliers >= Math.max(40, edgePts.length * 0.8)
            && Math.sqrt(err2 / Math.max(1, inliers)) / Math.max(1, cFit.r) < 0.048
            && (rMax / Math.max(1, rMin)) < 1.15;
        // 圆底板内部被外洪泛局部渗入的凹口补回圆盘内，避免距离场把渗漏口当外边界
        if (isCircle) {
            const { cx: fcx, cy: fcy, r: fr } = cFit;
            for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
                if (cFill[y * bw + x]) continue;
                if (Math.hypot(best.minX + x - fcx, best.minY + y - fcy) <= fr - 0.5) cFill[y * bw + x] = 1;
            }
        }
    }
    // 无底板（异形图标/多部件）：保护圆内整体当画布，保留所有部件
    const plateless = !isCircle && fillRatio <= 0.76;
    if (flags) flags.plateless = plateless;
    if (plateless) {
        const R = Math.floor(half / 1.18);
        best.minX = best.minY = Math.round(cxS) - R; best.maxX = best.maxY = Math.round(cxS) + R;
        bw = best.maxX - best.minX + 1; bh = bw; cFill = new Uint8Array(bw * bh);
        for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) if (Math.hypot(x - bw / 2, y - bh / 2) <= bw / 2) cFill[y * bw + x] = 1;
    } else if (!isCircle) {
        // 最小外接旋转角：板边点 PCA 主轴（各向同性方底板不取噪声角）
        let mu20 = 0, mu02 = 0, mu11 = 0;
        for (const p of edgePts) { const dx = p.x - bcx, dy = p.y - bcy; mu20 += dx * dx; mu02 += dy * dy; mu11 += dx * dy; }
        const halfAng = Math.hypot(mu20 - mu02, 2 * mu11) / Math.max(1e-6, mu20 + mu02) < 0.12 ? 0 : 0.5 * Math.atan2(2 * mu11, mu20 - mu02);
        rotation = Math.abs(Math.cos(halfAng)) > 0.999 ? 0 : halfAng * 180 / Math.PI;
    }

    // 4) 底板可见纯色区域线性/径向渐变最小二乘回归（bgAt 与 fill 共用同一模型）
    const box = { x0: best.minX, y0: best.minY, x1: best.maxX, y1: best.maxY };
    const samples: BgSample[] = [];
    const gradMax = (px: number, py: number): number => {
        const ax = at(px + 1, py), bx = at(px - 1, py), ay = at(px, py + 1), by = at(px, py - 1);
        const gx = Math.max(Math.abs(ax[0] - bx[0]), Math.abs(ax[1] - bx[1]), Math.abs(ax[2] - bx[2]));
        const gy = Math.max(Math.abs(ay[0] - by[0]), Math.abs(ay[1] - by[1]), Math.abs(ay[2] - by[2]));
        return Math.hypot(gx, gy);
    };
    const interiorSamples: BgSample[] = [];
    const pdt = new Uint8Array((bw + 2) * (bh + 2));
    for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) pdt[(y + 1) * (bw + 2) + x + 1] = cFill[y * bw + x];
    const edgeDt = computeDistanceTransform(pdt, bw + 2, bh + 2);
    const rimMax = Math.max(8, Math.min(bw, bh) * 0.08);
    if (!plateless) {
        for (let y = best.minY + 2; y <= best.maxY - 2; y += 2) {
            for (let x = best.minX + 2; x <= best.maxX - 2; x += 2) {
                const lx = x - best.minX, ly = y - best.minY;
                if (x < 0 || x >= S || y < 0 || y >= S || !cFill[ly * bw + lx]) continue;
                if (gradMax(x, y) > 26) continue; // 剔除前景边缘混合像素
                const d = edgeDt[(ly + 1) * (bw + 2) + lx + 1];
                if (d < 4) continue;
                const [r, g, b] = at(x, y);
                const s: BgSample = { x, y, r, g, b };
                interiorSamples.push(s);
                if (d <= rimMax) samples.push(s);
            }
        }
    }
    const bgSrc = plateless
        ? Array.from({ length: 24 }, (_, i) => ({ x: cxS + Math.cos(i) * bw * 0.4, y: cyS + Math.sin(i) * bh * 0.4, r: bgRef[0], g: bgRef[1], b: bgRef[2] }))
        : samples.length >= 40 ? samples
            : interiorSamples.length >= 40 ? interiorSamples
                : Array.from({ length: 24 }, (_, i) => ({ x: bcx + Math.cos(i) * bw * 0.4, y: bcy + Math.sin(i) * bh * 0.4, r: bgRef[0], g: bgRef[1], b: bgRef[2] }));
    const bgFit = fitBackgroundGradient(bgSrc, box);
    if (meta) meta.gradientAngleDeg = bgFit.angleDeg;
    const bgAt = (x: number, y: number): [number, number, number] => {
        const c = bgFit.at(x, y);
        return [c.r, c.g, c.b];
    };

    const out: QrPrimitive[] = [];
    if (plateless) {
        /* 无底板：不输出底板图元 */
    } else if (isCircle && cFit) {
        out.push({ kind: 'circle', cx: mapX(cFit.cx), cy: mapY(cFit.cy), r: cFit.r * mapS, fill: bgFit.fill });
    } else {
        const estCornerR = Math.max(0, Math.min(Math.min(bw, bh) * 0.34, Math.sqrt(Math.max(0, bw * bh - filledArea) / 0.8584)));
        out.push({
            kind: 'rect', x: mapX(best.minX), y: mapY(best.minY),
            w: bw * mapS, h: bh * mapS, radius: estCornerR * mapS,
            rotation, fill: bgFit.fill
        });
    }

    // 5) CIELAB 平坦 interiors 多色量化 + 分层 Stacking（杜绝单色糊团与抗锯齿白缝）
    const innerPad = plateless ? 3 : Math.max(2, Math.round(Math.min(bw, bh) * 0.04));
    const fgSamples: BgSample[] = [];
    let highFreq = 0, interiorN = 0;
    const diff = (px: number, py: number): number => { const q = at(px, py), c = bgAt(px, py); return Math.hypot(q[0] - c[0], q[1] - c[1], q[2] - c[2]); };
    for (let y = best.minY + innerPad; y <= best.maxY - innerPad; y++) {
        for (let x = best.minX + innerPad; x <= best.maxX - innerPad; x++) {
            const lx = x - best.minX, ly = y - best.minY;
            if (x < 0 || x >= S || y < 0 || y >= S || !cFill[ly * bw + lx]) continue;
            if (edgeDt[(ly + 1) * (bw + 2) + lx + 1] <= 3) continue;
            const onGrid = ((x - best.minX) & 1) === 0 && ((y - best.minY) & 1) === 0;
            const [r, g, b] = at(x, y);
            const bg = bgAt(x, y);
            const dCol = Math.hypot(r - bg[0], g - bg[1], b - bg[2]);
            if (!onGrid && dCol <= 60) continue;
            const gradMag = gradMax(x, y);
            if (onGrid) { interiorN++; if (gradMag > 35) highFreq++; }
            if (dCol <= 24) continue;
            if (onGrid && gradMag < 18) { fgSamples.push({ x, y, r, g, b }); continue; }
            // 细笔画没有平坦内部：笔画中线（色差脊线）也作为取色样本
            if (dCol > 60 && ((dCol >= diff(x - 1, y) && dCol >= diff(x + 1, y) && dCol - Math.max(diff(x - 3, y), diff(x + 3, y)) > dCol * 0.5)
                || (dCol >= diff(x, y - 1) && dCol >= diff(x, y + 1) && dCol - Math.max(diff(x, y - 3), diff(x, y + 3)) > dCol * 0.5))) {
                fgSamples.push({ x, y, r, g, b });
            }
        }
    }
    if (fgSamples.length < 12) return out;
    const quant = quantizeLabColors(fgSamples, 8, 12);
    const rawCenters = quant.centers.filter(c => c.count >= Math.max(12, fgSamples.length * 0.01));
    if (!rawCenters.length) return out;
    if (meta) {
        meta.colorCount = rawCenters.length;
        const strong = rawCenters.filter(c => c.count > fgSamples.length * 0.02).length;
        meta.logoTypeHint = (strong >= 5 || (highFreq / Math.max(1, interiorN) > 0.26 && strong >= 3)) ? 'photo' : 'vector';
    }
    // 抗锯齿过渡色簇剔除：少数色簇若落在「底色与某主色」或「两个更大主色」连线的中段附近，
    // 说明它只是两种主色的边缘混合像素而非真实平涂色层；不单独建层，交给下方双线性解混表达边缘过渡
    const bgCenter = bgFit.at((box.x0 + box.x1) * 0.5, (box.y0 + box.y1) * 0.5);
    const bgRgb = { r: bgCenter.r, g: bgCenter.g, b: bgCenter.b };
    const onBlendSegment = (c: { r: number; g: number; b: number }, p: { r: number; g: number; b: number }, q: { r: number; g: number; b: number }): boolean => {
        const dx = q.r - p.r, dy = q.g - p.g, dz = q.b - p.b;
        const len2 = dx * dx + dy * dy + dz * dz;
        if (len2 < 900) return false; // 两端颜色太接近（<30）不构成过渡带
        const t = ((c.r - p.r) * dx + (c.g - p.g) * dy + (c.b - p.b) * dz) / len2;
        if (t < 0.15 || t > 0.85) return false;
        const ex = c.r - (p.r + t * dx), ey = c.g - (p.g + t * dy), ez = c.b - (p.b + t * dz);
        return Math.sqrt(ex * ex + ey * ey + ez * ez) < 14;
    };
    const bgBaseRgb = parseHexRgb(bgFit.baseColor) || [bgRgb.r, bgRgb.g, bgRgb.b];
    const bgBase = { r: bgBaseRgb[0], g: bgBaseRgb[1], b: bgBaseRgb[2] };
    // 自包含 RGB → CIELAB（供同色相暗斑合并规则使用，零外部依赖）
    const rgbToLabLocal = (r: number, g: number, b: number): [number, number, number] => {
        const lin = (v: number): number => {
            const x = v / 255;
            return x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
        };
        const R = lin(r), G = lin(g), B = lin(b);
        const fLab = (t: number): number => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
        const fx = fLab((0.4124564 * R + 0.3575761 * G + 0.1804375 * B) / 0.95047);
        const fy = fLab(0.2126729 * R + 0.7151522 * G + 0.0721750 * B);
        const fz = fLab((0.0193339 * R + 0.1191920 * G + 0.9503041 * B) / 1.08883);
        return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
    };

    // 采样底板 5 个代表点，兼容任意方向渐变与屏拍局部暗角
    const bgSampleLabs = plateless ? [] : [
        bgFit.at((box.x0 + box.x1) * 0.5, box.y0 + bh * 0.15),
        bgFit.at((box.x0 + box.x1) * 0.5, (box.y0 + box.y1) * 0.5),
        bgFit.at((box.x0 + box.x1) * 0.5, box.y1 - bh * 0.15),
        bgFit.at(box.x0 + bw * 0.15, (box.y0 + box.y1) * 0.5),
        bgFit.at(box.x1 - bw * 0.15, (box.y0 + box.y1) * 0.5)
    ].map(p => {
        const [L, a, b] = rgbToLabLocal(p.r, p.g, p.b);
        return { L, a, b, C: Math.hypot(a, b), h: ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360 };
    });
    const bgLs = bgSampleLabs.map(s => s.L);
    const bgGradSpanL = bgLs.length ? Math.max(...bgLs) - Math.min(...bgLs) : 0;
    const noisyOrGradientBg = bgGradSpanL >= 8 || highFreq / Math.max(1, interiorN) > 0.18;

    const isSameHueShadowCluster = (cRgb: { r: number; g: number; b: number }): boolean => {
        if (plateless || !noisyOrGradientBg || !bgSampleLabs.length) return false;
        const [cL, ca, cb] = rgbToLabLocal(cRgb.r, cRgb.g, cRgb.b);
        const cC = Math.hypot(ca, cb);
        const cH = ((Math.atan2(cb, ca) * 180) / Math.PI + 360) % 360;
        for (const bg of bgSampleLabs) {
            if (bg.C < 20) continue; // 白/灰中性底板不适用同色相暗斑规则
            let dh = Math.abs(cH - bg.h);
            if (dh > 180) dh = 360 - dh;
            const dL = cL - bg.L;
            const cRatio = cC / bg.C;
            const dE = Math.hypot(dL, ca - bg.a, cb - bg.b);
            if (dh <= 12 && cRatio >= 0.62 && cRatio <= 1.22 && dL >= -18 && dL <= 10 && dE <= 18) {
                return true;
            }
        }
        return false;
    };

    // 先过滤底板近色与抗锯齿过渡簇
    const preFiltered = rawCenters.filter(c => {
        // 有底板时底色已由底层底板图元承载：与底板主色接近的簇是底板透出区域（如白图标上的黑眼睛），
        // 应作为上层镂空而非额外图层压在前景上（否则会产生包裹前景的深色描边晕环与角部噪点）
        if (!plateless && Math.hypot(c.rgb.r - bgBase.r, c.rgb.g - bgBase.g, c.rgb.b - bgBase.b) < 38) return false;
        if (c.count < fgSamples.length * 0.2 && Math.hypot(c.rgb.r - bgRgb.r, c.rgb.g - bgRgb.g, c.rgb.b - bgRgb.b) < 28) return false;
        if (c.count > fgSamples.length * 0.12) return true; // 大占比主色簇始终保留
        const major = rawCenters.filter(o => o !== c && o.count >= c.count * 1.5);
        for (const m of major) {
            if (onBlendSegment(c.rgb, bgRgb, m.rgb)) return false;
            for (const m2 of major) if (m2 !== m && onBlendSegment(c.rgb, m.rgb, m2.rgb)) return false;
        }
        return true;
    });
    // 同色相暗斑合并：至少保留 1 个非暗斑前景簇，绝不把唯一图标删空
    const nonShadowCenters = preFiltered.filter(c => !isSameHueShadowCluster(c.rgb));
    const centers = nonShadowCenters.length ? nonShadowCenters : preFiltered;
    if (!centers.length) return out.length ? out : null;

    // 按面积降序逐层输出闭合轮廓（Stacking）；低层轻微外扩 0.3px 消除抗锯齿白缝
    const ibw = bw - innerPad * 2, ibh = bh - innerPad * 2;
    if (ibw < 8 || ibh < 8) return out;
    const ix0 = best.minX + innerPad, iy0 = best.minY + innerPad;
    // 每像素解混：颜色 ≈ (1-t)·A + t·B，A/B 取自 {底色, 各主色}（外提调色板缓冲避免热循环分配）
    const K = centers.length;
    const cov = centers.map(() => new Float32Array(ibw * ibh));
    const pal: [number, number, number][] = [[0, 0, 0], ...centers.map(c => [c.rgb.r, c.rgb.g, c.rgb.b] as [number, number, number])];
    for (let y = 0; y < ibh; y++) for (let x = 0; x < ibw; x++) {
        const gx = x + ix0, gy = y + iy0;
        if (edgeDt[(gy - best.minY + 1) * (bw + 2) + gx - best.minX + 1] <= 3) continue;
        const p = at(gx, gy);
        const bg = bgAt(gx, gy);
        pal[0][0] = bg[0]; pal[0][1] = bg[1]; pal[0][2] = bg[2];
        let cost = Infinity, A = 0, B = 0, T = 0;
        for (let i = 0; i <= K; i++) {
            const pi = pal[i];
            for (let j = i + 1; j <= K; j++) {
                const pj = pal[j];
                const d0 = pj[0] - pi[0], d1 = pj[1] - pi[1], d2 = pj[2] - pi[2];
                const len = d0 * d0 + d1 * d1 + d2 * d2;
                const dot = (p[0] - pi[0]) * d0 + (p[1] - pi[1]) * d1 + (p[2] - pi[2]) * d2;
                const t = Math.max(0, Math.min(1, dot / Math.max(1, len)));
                const e0 = p[0] - pi[0] - t * d0, e1 = p[1] - pi[1] - t * d1, e2 = p[2] - pi[2] - t * d2;
                const e = 0.05 * t * (1 - t) * len + e0 * e0 + e1 * e1 + e2 * e2;
                if (e < cost) { cost = e; A = i; B = j; T = t; }
            }
        }
        if (A > 0) cov[A - 1][y * ibw + x] += 1 - T;
        if (B > 0) cov[B - 1][y * ibw + x] += T;
    }
    const gaussianBlur2D = (src: Float32Array, width: number, height: number, sigma: number, kRad: number): Float32Array => {
        const kernel: number[] = [];
        let kSum = 0;
        for (let i = -kRad; i <= kRad; i++) {
            const v = Math.exp(-(i * i) / (2 * sigma * sigma));
            kernel.push(v); kSum += v;
        }
        for (let i = 0; i < kernel.length; i++) kernel[i] /= kSum;

        const tmp = new Float32Array(width * height);
        const dst = new Float32Array(width * height);
        for (let y = 0; y < height; y++) {
            const row = y * width;
            for (let x = 0; x < width; x++) {
                let s = 0;
                for (let k = -kRad; k <= kRad; k++) {
                    const nx = Math.max(0, Math.min(width - 1, x + k));
                    s += src[row + nx] * kernel[k + kRad];
                }
                tmp[row + x] = s;
            }
        }
        for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) {
                let s = 0;
                for (let k = -kRad; k <= kRad; k++) {
                    const ny = Math.max(0, Math.min(height - 1, y + k));
                    s += tmp[ny * width + x] * kernel[k + kRad];
                }
                dst[y * width + x] = s;
            }
        }
        return dst;
    };

    /** 平滑 2D Hessian 细缝带增强：法向 NMS + 链长过滤 + 高斯等宽谷底带 + 局部软化 */
    const suppressSeamValleys = (
        src: Float32Array, width: number, height: number, skipAbove?: Uint8Array
    ): { field: Float32Array; hit: boolean } => {
        const sm = gaussianBlur2D(src, width, height, 1.6, 4);
        const rad = 6;
        const seamSigma = 1.9, bandAmp = 0.58, tipSigma = 1.5, minChain = 8;
        const ridge = new Float32Array(width * height);
        const seamPts: { x: number; y: number; tx: number; ty: number; strength: number }[] = [];
        const atSrc = (x: number, y: number): number =>
            src[Math.max(0, Math.min(height - 1, Math.round(y))) * width + Math.max(0, Math.min(width - 1, Math.round(x)))];

        for (let y = rad; y < height - rad; y++) {
            for (let x = rad; x < width - rad; x++) {
                const i = y * width + x;
                if (skipAbove && skipAbove[i]) continue;
                const c = src[i];
                if (c <= 0.20 || c >= 0.88) continue;

                const dxx = sm[i + 1] - 2 * sm[i] + sm[i - 1];
                const dyy = sm[i + width] - 2 * sm[i] + sm[i - width];
                const dxy = 0.25 * (sm[i + width + 1] - sm[i + width - 1] - sm[i - width + 1] + sm[i - width - 1]);
                const tr = dxx + dyy, diff = dxx - dyy;
                const disc = Math.hypot(diff, 2 * dxy);
                const lam1 = 0.5 * (tr + disc), lam2 = 0.5 * (tr - disc);
                if (lam1 <= 0.010 || lam2 >= lam1 * 0.25) continue;

                const gx = 0.5 * (sm[i + 1] - sm[i - 1]);
                const gy = 0.5 * (sm[i + width] - sm[i - width]);
                if (Math.hypot(gx, gy) >= 0.14) continue;

                const theta = 0.5 * Math.atan2(2 * dxy, diff);
                const dx = Math.cos(theta), dy = Math.sin(theta);

                let maxP = 0, maxN = 0;
                for (let s = 1; s <= rad; s++) {
                    const vp = atSrc(x + dx * s, y + dy * s);
                    const vn = atSrc(x - dx * s, y - dy * s);
                    if (vp > maxP) maxP = vp;
                    if (vn > maxN) maxN = vn;
                }
                if (maxP < 0.72 || maxN < 0.72) continue;
                const depth = Math.min(maxP, maxN) - c;
                if (depth < 0.14) continue;

                const tx = -dy, ty = dx;
                let eyeRim = false;
                for (const s of [2, 3, 4]) {
                    const tp = atSrc(x + tx * s, y + ty * s);
                    const tn = atSrc(x - tx * s, y - ty * s);
                    if (Math.min(tp, tn) < 0.22 && Math.max(tp, tn) > 0.65) { eyeRim = true; break; }
                }
                if (eyeRim) continue;
                if (atSrc(x + tx * 2, y + ty * 2) > 0.78 || atSrc(x - tx * 2, y - ty * 2) > 0.78) continue;

                // 沿法向 NMS：确保斜线段也是单像素细脊，高斯卷积后处处等宽
                if (c > atSrc(x + dx, y + dy) + 0.02 || c > atSrc(x - dx, y - dy) + 0.02) continue;

                const strength = Math.min(1, Math.max(0.55, depth / 0.28));
                ridge[i] = Math.max(ridge[i], strength);
                seamPts.push({ x, y, tx, ty, strength });
            }
        }
        if (!seamPts.length) return { field: src, hit: false };

        // 8-连通域链长过滤：清除眼睛/JPEG 边缘 1–7px 孤立伪点
        const vis = new Uint8Array(width * height);
        const keep = new Uint8Array(width * height);
        const stack: number[] = [];
        let keptAny = false;
        for (const pt of seamPts) {
            const st = pt.y * width + pt.x;
            if (vis[st] || ridge[st] <= 0) continue;
            vis[st] = 1;
            stack.length = 0; stack.push(st);
            const comp: number[] = [];
            while (stack.length) {
                const idx = stack.pop()!;
                comp.push(idx);
                const px = idx % width, py = (idx - px) / width;
                for (let ny = Math.max(0, py - 1); ny <= Math.min(height - 1, py + 1); ny++) {
                    for (let nx = Math.max(0, px - 1); nx <= Math.min(width - 1, px + 1); nx++) {
                        const ni = ny * width + nx;
                        if (!vis[ni] && ridge[ni] > 0) { vis[ni] = 1; stack.push(ni); }
                    }
                }
            }
            if (comp.length >= minChain) {
                keptAny = true;
                for (const idx of comp) keep[idx] = 1;
            }
        }
        if (!keptAny) return { field: src, hit: false };
        for (let i = 0; i < ridge.length; i++) if (!keep[i]) ridge[i] = 0;

        // T 型汇入口软延长进 ridge（不再硬写入 0.38 产生折角）
        for (const pt of seamPts) {
            if (!keep[pt.y * width + pt.x]) continue;
            for (const sign of [1, -1]) {
                let hitS = -1;
                for (let s = 1; s <= 5; s++) {
                    const yy = Math.round(pt.y + pt.ty * sign * s);
                    const xx = Math.round(pt.x + pt.tx * sign * s);
                    if (yy >= 0 && yy < height && xx >= 0 && xx < width && src[yy * width + xx] < 0.32) {
                        hitS = s; break;
                    }
                }
                if (hitS >= 2) {
                    for (let s = 1; s < hitS; s++) {
                        const yy = Math.round(pt.y + pt.ty * sign * s);
                        const xx = Math.round(pt.x + pt.tx * sign * s);
                        if (yy >= 0 && yy < height && xx >= 0 && xx < width) {
                            const idx = yy * width + xx;
                            if ((!skipAbove || !skipAbove[idx]) && src[idx] < 0.72) {
                                ridge[idx] = Math.max(ridge[idx], pt.strength * 0.9);
                            }
                        }
                    }
                }
            }
        }

        // 高斯卷积形成平滑等宽谷底带，按 max(理论峰值, p90) 归一化防拐角鼓包
        const rawBand = gaussianBlur2D(ridge, width, height, seamSigma, 5);
        const theoPeak = 1 / (Math.sqrt(2 * Math.PI) * seamSigma);
        const hi: number[] = [];
        for (let i = 0; i < rawBand.length; i++) if (rawBand[i] > theoPeak * 0.4) hi.push(rawBand[i]);
        hi.sort((a, b) => a - b);
        const normPeak = Math.max(theoPeak, hi.length ? hi[Math.floor(hi.length * 0.9)] : theoPeak);

        const out = new Float32Array(src);
        const band = new Float32Array(rawBand.length);
        for (let i = 0; i < out.length; i++) {
            if (skipAbove && skipAbove[i]) continue;
            const b = Math.min(1, rawBand[i] / normPeak);
            band[i] = b;
            out[i] = Math.max(0, Math.min(1, src[i] - bandAmp * b));
        }
        // 仅在细缝带内按权重混入轻量平滑场，消除 Marching Squares 阶梯
        const outSm = gaussianBlur2D(out, width, height, tipSigma, 4);
        for (let i = 0; i < out.length; i++) {
            if (skipAbove && skipAbove[i]) continue;
            const wBlend = Math.min(1, band[i] * 1.35);
            if (wBlend > 0) out[i] = out[i] * (1 - wBlend) + outSm[i] * wBlend;
        }
        return { field: out, hit: true };
    };
    const ringKey = (n: QrPathNode): string => `${n.x},${n.y}`;
    centers.forEach((cluster, layerIdx) => {
        // 下层向上层内部垫 2px 消除接缝（绝不向底色外扩）
        const clean = new Float32Array(cov[layerIdx]);
        const skipAbove = new Uint8Array(ibw * ibh);
        for (let y = 0; y < ibh; y++) for (let x = 0; x < ibw; x++) {
            const i = y * ibw + x;
            let above = 0;
            for (let k = layerIdx + 1; k < K; k++) above += cov[k][i];
            if (above <= 0) continue;
            skipAbove[i] = 1;
            let m = 0;
            for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
                const nx = x + dx, ny = y + dy;
                if (nx >= 0 && nx < ibw && ny >= 0 && ny < ibh) m = Math.max(m, cov[layerIdx][ny * ibw + nx]);
            }
            clean[i] = Math.min(1, clean[i] + Math.min(m, above));
        }
        const seamRes = suppressSeamValleys(clean, ibw, ibh, skipAbove);
        const loops = extractContours(seamRes.field, ibw, ibh, 0.5);
        const taubinIters = seamRes.hit ? 6 : 3;
        const bezierErr = seamRes.hit ? 1.0 : 0.8;
        const rings: QrPathNode[][] = [];
        const circleOf = new Map<string, CircleFit>();
        for (const lp of loops) {
            let a = 0;
            for (let i = 0, j = lp.length - 1; i < lp.length; j = i++) a += lp[j][0] * lp[i][1] - lp[i][0] * lp[j][1];
            if (Math.abs(a * 0.5) < 45) continue;
            const shifted = taubinSmooth(uniformRing(lp, 1), taubinIters).map(pt => [ix0 + pt[0], iy0 + pt[1]] as GridXY);
            const nodes = fitClosedRingBeziers(shifted, bezierErr, 40).map(n => ({
                ...n, x: mapX(n.x), y: mapY(n.y),
                ix: n.ix !== undefined ? mapX(n.ix) : undefined,
                iy: n.iy !== undefined ? mapY(n.iy) : undefined,
                ox: n.ox !== undefined ? mapX(n.ox) : undefined,
                oy: n.oy !== undefined ? mapY(n.oy) : undefined
            }));
            if (nodes.length >= 3) {
                rings.push(nodes);
                const c = fitCircleLeastSquares(shifted.map(q => ({ x: q[0], y: q[1] })));
                if (c && c.r > 0 && Math.sqrt(shifted.reduce((t, q) => t + (Math.hypot(q[0] - c.cx, q[1] - c.cy) - c.r) ** 2, 0) / shifted.length) / c.r < 0.015) {
                    // 同时记录首尾节点键，避免 normalizeRingsWinding 逆序翻转后 outer[0] 失配
                    circleOf.set(ringKey(nodes[0]), c);
                    circleOf.set(ringKey(nodes[nodes.length - 1]), c);
                }
            }
        }
        const cr = cluster.rgb.r, cg = cluster.rgb.g, cb = cluster.rgb.b;
        const fill = (cr > 246 && cg > 246 && cb > 246) ? '#ffffff'
            : (cr < 9 && cg < 9 && cb < 9) ? '#000000'
            : rgbToHex(cr, cg, cb);
        for (const group of groupContourRings(normalizeRingsWinding(rings))) {
            // 几何图元升维：紧凑圆点 → circle；旋转圆角矩形 → rect；均匀弯曲笔画 → strokePath
            const outer = group[0];
            let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
            for (const n of outer) { minX = Math.min(minX, n.x); maxX = Math.max(maxX, n.x); minY = Math.min(minY, n.y); maxY = Math.max(maxY, n.y); }
            const w = maxX - minX, h = maxY - minY;
            const c0 = group.length === 1 ? circleOf.get(ringKey(outer[0])) : undefined;
            const cc = c0 && c0 === circleOf.get(ringKey(outer[outer.length - 1])) ? c0 : undefined;
            if (cc) { out.push({ kind: 'circle', cx: mapX(cc.cx), cy: mapY(cc.cy), r: cc.r * mapS, fill }); continue; }
            // 均匀线宽弯曲笔画（C 弧 / 对勾）优先输出开放圆头描边
            if (group.length === 1 && w > 6 && h > 6) {
                const bin = new Uint8Array(ibw * ibh);
                let x0 = ibw, y0 = ibh, x1 = 0, y1 = 0;
                // 用轮廓锚点反算局部 ROI 索引（mapX/mapY 为线性映射）
                const invX = (n: number): number => ((n - offX) / scale - roiX0) * (S / roiWW) - ix0;
                const invY = (n: number): number => ((n - offY) / scale - roiY0) * (S / roiHW) - iy0;
                const localPts = outer.map(n => [invX(n.x), invY(n.y)] as GridXY);
                for (const [px, py] of localPts) { const ix = Math.round(px), iy = Math.round(py); if (ix < 0 || ix >= ibw || iy < 0 || iy >= ibh) continue; bin[iy * ibw + ix] = 1; if (ix < x0) x0 = ix; if (ix > x1) x1 = ix; if (iy < y0) y0 = iy; if (iy > y1) y1 = iy; }
                if (x1 > x0 && y1 > y0) {
                    const dt = computeDistanceTransform(bin, ibw, ibh);
                    const ds: number[] = [];
                    for (let i = 0; i < bin.length; i++) if (bin[i] && dt[i] > 0.5) ds.push(dt[i]);
                    const mean = ds.length ? ds.reduce((a, c) => a + c, 0) / ds.length : 0;
                    const std = ds.length ? Math.sqrt(ds.reduce((a, c) => a + (c - mean) ** 2, 0) / ds.length) : 99;
                    const longAspect = (x1 - x0) / Math.max(1, y1 - y0);
                    if (ds.length >= 12 && mean >= 1.5 && std / mean < 0.28 && (longAspect > 2.2 || longAspect < 0.45)) {
                        const cap = fitCurvedCapsuleNodes(bin, ibw, ibh, x0, y0, mapS, mapX(ix0), mapY(iy0));
                        if (cap) {
                            // fitCurvedCapsuleNodes 的坐标为 (x*mapS + mapX(ix0))，与 mapX 一致
                            out.push({ kind: 'strokePath', nodes: cap.nodes, strokeWidth: cap.strokeWidth, color: fill, ...(cap.arc ? { arc: cap.arc } : {}) });
                            continue;
                        }
                    }
                }
            }
            out.push({ kind: 'path', rings: group, fill, fillRule: 'evenodd' });
        }
    });
    return out.length ? out : null;
}

/**
 * v8 超采样中心 Logo 矢量化（DOM-free 纯函数版，对齐 `wxacode-svg-studio 最新.html`）：
 * 支持纯色 / 线性渐变（垂直/水平/对角）的圆形、圆角矩形（缺角面积估算圆角半径）与白底独立图标；
 * 连续对比度场 + 3×3 可分离高斯 + Marching Squares 提取完整内外环（保留嵌套孔洞），
 * 圆点输出 circle、轮廓做零收缩 Taubin + RDP 三次贝塞尔拟合，全部以原生 QrPrimitive 表达。
 */
function vectorizeCenterLogoCircleV8(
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

/** 液态连通圆角：对正交网格环仅在外凸角做三次贝塞尔圆角，直边相连、零描边纯填充 */
export function liquidRingNodes(
    ring: readonly GridCell[], modPx: number, qx0: number, qy0: number, radFrac = 0.32
): QrPathNode[] {
    const n = ring.length;
    if (n < 4) return [];
    const r = modPx * radFrac, k = r * BEZIER_KAPPA_LIQ, out: QrPathNode[] = [];
    for (let i = 0; i < n; i++) {
        const prev = ring[(i - 1 + n) % n], cur = ring[i], next = ring[(i + 1) % n];
        const dx1 = cur[0] - prev[0], dy1 = cur[1] - prev[1];
        const dx2 = next[0] - cur[0], dy2 = next[1] - cur[1];
        const l1 = Math.hypot(dx1, dy1) || 1, l2 = Math.hypot(dx2, dy2) || 1;
        const ux1 = dx1 / l1, uy1 = dy1 / l1, ux2 = dx2 / l2, uy2 = dy2 / l2;
        // y 轴向下：叉积 > 0 为顺时针外凸角
        const convex = ux1 * uy2 - uy1 * ux2 > 0.5;
        const cx = qx0 + cur[0] * modPx, cy = qy0 + cur[1] * modPx;
        if (!convex) { out.push({ x: cx, y: cy, nodeType: 'cusp' }); continue; }
        const trim = Math.min(r, l1 * modPx * 0.45, l2 * modPx * 0.45);
        const ex = cx - ux1 * trim, ey = cy - uy1 * trim;
        const sx = cx + ux2 * trim, sy = cy + uy2 * trim;
        out.push({
            x: ex, y: ey, ox: ex + ux2 * k * (trim / Math.max(1e-6, r)),
            oy: ey + uy2 * k * (trim / Math.max(1e-6, r)), nodeType: 'smooth'
        });
        out.push({
            x: sx, y: sy, ix: sx - ux1 * k * (trim / Math.max(1e-6, r)),
            iy: sy - uy1 * k * (trim / Math.max(1e-6, r)), nodeType: 'smooth'
        });
    }
    return out;
}
const BEZIER_KAPPA_LIQ = 0.5522847498307936;

/**
 * 中心标徽纯矢量入口：优先 v9（高清 ROI / 双边保边 / 渐变回归 / 多色 Stacking / Schneider 贝塞尔），
 * 若几何不满足稳健检测则平滑回退到 v8 超采样引擎。
 */
export function vectorizeCenterLogoCircle(
    rgba: ArrayLike<number>, w: number, h: number,
    cx0: number, cy0: number, logoRWork: number,
    scale: number, offX: number, offY: number,
    transparent = false, bgColor = '#ffffff',
    logoRoi?: QrImageInfo['logoRoi'], meta?: LogoVectorizeMeta,
    codeCenter?: { cx: number; cy: number; outerR: number }
): QrPrimitive[] | null {
    if (logoRWork <= 2) return null;
    let srcData: ArrayLike<number> = rgba, srcW = w, srcH = h;
    let roiX0: number, roiY0: number, roiWW: number, roiHW: number;
    if (logoRoi && logoRoi.width >= 16 && logoRoi.height >= 16 && logoRoi.data.length >= logoRoi.width * logoRoi.height * 4) {
        srcData = logoRoi.data; srcW = logoRoi.width; srcH = logoRoi.height;
        roiX0 = logoRoi.srcX0; roiY0 = logoRoi.srcY0; roiWW = logoRoi.srcW; roiHW = logoRoi.srcH;
    } else {
        const span = logoRWork * 1.18;
        roiX0 = Math.max(0, cx0 - span); roiY0 = Math.max(0, cy0 - span);
        roiWW = Math.max(8, Math.min(w, cx0 + span) - roiX0);
        roiHW = Math.max(8, Math.min(h, cy0 + span) - roiY0);
    }
    const v9Flags: { plateless?: boolean } = {};
    const useLogoRoi = !!(logoRoi && logoRoi.width >= 16 && logoRoi.height >= 16 && logoRoi.data.length >= logoRoi.width * logoRoi.height * 4);
    const v9SampleBox = useLogoRoi ? { x0: 0, y0: 0, w: srcW, h: srcH } : undefined;
    const v9 = vectorizeLogoV9(srcData, srcW, srcH, roiX0, roiY0, roiWW, roiHW, scale, offX, offY, transparent, bgColor, meta, v9Flags, v9SampleBox);
    const prims = (v9 && v9.length) ? v9
        : vectorizeCenterLogoCircleV8(rgba, w, h, cx0, cy0, logoRWork, scale, offX, offY, transparent, bgColor);
    // 与太阳码 3 定位环求出的码盘圆心强制同心（仅允许正常渐变/模糊抖动范围）
    if (prims && prims.length && codeCenter && !(v9 && v9.length && v9Flags.plateless)) {
        const tx = codeCenter.cx * scale + offX, ty = codeCenter.cy * scale + offY;
        const base = prims.find(p => p.kind === 'circle' && typeof p.fill === 'object' && p.fill !== null)
            || prims.filter(p => p.kind === 'circle').sort((a, b) => (b.r || 0) - (a.r || 0))[0];
        if (base && base.kind === 'circle') {
            const dx = tx - base.cx, dy = ty - base.cy;
            if (Math.hypot(dx, dy) / Math.max(1e-3, scale) < codeCenter.outerR * 0.06) {
                return translateQrPrimitives(prims, dx, dy);
            }
        }
    }
    return prims;
}

/* -------------------- 主入口：生成矢量场景 -------------------- */

/** 仅平移全部图元坐标（padding 变化时复用缓存的 v9 矢量结果） */
export function translateQrPrimitives(prims: readonly QrPrimitive[], dx: number, dy: number): QrPrimitive[] {
    if (!dx && !dy) return prims.map(p => ({ ...p }));
    return prims.map(p => {
        switch (p.kind) {
            case 'rect': return { ...p, x: p.x + dx, y: p.y + dy };
            case 'circle': return { ...p, cx: p.cx + dx, cy: p.cy + dy };
            case 'line': return { ...p, x1: p.x1 + dx, y1: p.y1 + dy, x2: p.x2 + dx, y2: p.y2 + dy };
            case 'image': return { ...p, x: p.x + dx, y: p.y + dy };
            case 'text': return { ...p, x: p.x + dx, y: p.y + dy };
            case 'path': return {
                ...p,
                rings: p.rings.map(r => r.map(n => ({
                    ...n,
                    ...(n.ix !== undefined && n.iy !== undefined ? { ix: n.ix + dx, iy: n.iy + dy } : {}),
                    ...(n.ox !== undefined && n.oy !== undefined ? { ox: n.ox + dx, oy: n.oy + dy } : {}),
                    x: n.x + dx, y: n.y + dy
                })))
            };
            case 'strokePath': return {
                ...p,
                ...(p.arc ? { arc: { ...p.arc, cx: p.arc.cx + dx, cy: p.arc.cy + dy } } : {}),
                nodes: p.nodes.map(n => ({
                    ...n,
                    ...(n.ix !== undefined && n.iy !== undefined ? { ix: n.ix + dx, iy: n.iy + dy } : {}),
                    ...(n.ox !== undefined && n.oy !== undefined ? { ox: n.ox + dx, oy: n.oy + dy } : {}),
                    x: n.x + dx, y: n.y + dy
                }))
            };
        }
    });
}

/** 与 buildLogoPrimitives 共用的中心 Logo 工作坐标参数，供浏览器层缓存 v9 时精确对齐 */
export function computeLogoWorkArgs(
    info: QrImageInfo, opts: QrVectorizeOptions, engineUsed: 'qr' | 'parametric' | 'contour' | 'barcode'
): { cxWork: number; cyWork: number; logoRWork: number } {
    const isQr = engineUsed === 'qr';
    const logoRWork = isQr
        ? Math.max(info.outerR * 2 * (Math.min(opts.logoRadiusPct, 11.5) / 100), Math.min(info.maxX - info.minX, info.maxY - info.minY) * 0.13)
        : Math.max(info.outerR * 2 * (opts.logoRadiusPct / 100), info.outerR * 0.48);
    return { cxWork: isQr ? info.w / 2 : info.cx, cyWork: isQr ? info.h / 2 : info.cy, logoRWork };
}

function buildLogoPrimitives(
    info: QrImageInfo, opts: QrVectorizeOptions, isQr: boolean,
    scale: number, offX: number, offY: number, totalSize: number, thresh: number,
    centerX?: number, centerY?: number
): { primitives: QrPrimitive[]; logoSvgCenter: { cx: number; cy: number; r: number }; logoTypeHint?: 'vector' | 'photo' } {
    const innerSize = 512;
    const cx = isQr ? totalSize / 2 : (centerX ?? info.cx) * scale + offX;
    const cy = isQr ? totalSize / 2 : (centerY ?? info.cy) * scale + offY;
    const r = isQr ? innerSize * (opts.logoRadiusPct / 100) : info.outerR * 2 * (opts.logoRadiusPct / 100) * scale;
    const logoSvgCenter = { cx, cy, r };
    if (opts.logoMode === 'none') return { primitives: [], logoSvgCenter };

    const prim: QrPrimitive[] = [];
    if (opts.logoMode === 'vector') {
        const pad = Math.max(0, Math.min(256, (totalSize - 512) / 2));
        if (opts.logoVectorCache) {
            const c = opts.logoVectorCache;
            const dy = pad - c.pad;
            return {
                primitives: translateQrPrimitives(c.primitives, dy, dy),
                logoSvgCenter,
                logoTypeHint: c.logoTypeHint
            };
        }
        // v9 高清 ROI 直采纯矢量中心 Logo；失败平滑回退 v8
        const roi = info.logoRoi;
        if (info.rgba || roi) {
            const args = computeLogoWorkArgs(info, opts, isQr ? 'qr' : 'parametric');
            const cxWork = isQr ? args.cxWork : (centerX ?? info.cx);
            const cyWork = isQr ? args.cyWork : (centerY ?? info.cy);
            const meta: LogoVectorizeMeta = {};
            const smart = vectorizeCenterLogoCircle(
                info.rgba || roi!.data, info.rgba ? info.w : roi!.width, info.rgba ? info.h : roi!.height,
                cxWork, cyWork, args.logoRWork, scale, offX, offY, opts.transparent, opts.bgColor, roi, meta,
                centerX !== undefined && centerY !== undefined ? { cx: centerX, cy: centerY, outerR: info.outerR } : undefined
            );
            if (smart && smart.length) return { primitives: smart, logoSvgCenter, logoTypeHint: meta.logoTypeHint };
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

/** auto 引擎结构特征优先判定：先比方形定位点三胞胎与同心圆定位环三胞胎，仅在双方均未检出时回退 cornerFill */
export function classifyAutoEngine(
    info: QrImageInfo, thresh: number, invert = false
): { engine: 'qr' | 'parametric' | 'barcode'; qrScore: number; wxScore: number; reason: string } {
    const { w, h, field } = info;
    const bin = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) bin[i] = field[i] >= thresh ? 1 : 0;
    const adapt = info.rgba ? buildAdaptiveFieldAndBin(info.rgba, w, h) : null;
    const sq = mergeUniqueLocators(
        findSquareFinderCandidates(bin, w, h).concat(adapt ? findSquareFinderCandidates(adapt.bin, w, h) : [])
    );
    const sqTrip = selectRightAngleLocatorTriplet(sq);
    const minRing = Math.max(14, info.outerR * 0.12), maxRing = Math.max(minRing + 8, info.outerR * 0.52);
    const circ = mergeUniqueLocators(
        findAllConcentricRingLocators(bin, field, w, h, thresh, minRing, maxRing)
            .concat(adapt ? findAllConcentricRingLocators(adapt.bin, adapt.field, w, h, 0.5, minRing, maxRing) : [])
    );
    const circTrip = selectRightAngleLocatorTriplet(circ);
    const qrScore = sqTrip ? sqTrip.score + Math.min(2, sq.length * 0.25) : 0;
    const wxScore = circTrip ? circTrip.score + Math.min(2, circ.length * 0.25) : 0;
    if (qrScore >= 6.5 || wxScore >= 6.5) {
        return {
            engine: qrScore >= wxScore ? 'qr' : 'parametric', qrScore, wxScore,
            reason: qrScore >= wxScore ? '方形定位三胞胎命中' : '同心圆定位环三胞胎命中'
        };
    }
    if (info.rgba) {
        const barRegions = detectBarcodeRegions(info.rgba, w, h, { invert });
        if (barRegions.length > 0 && ((qrScore === 0 && wxScore === 0) || (barRegions[0].strict && barRegions[0].score >= 0.9))) {
            return { engine: 'barcode', qrScore, wxScore, reason: '一维条纹结构张量命中' };
        }
    }
    if (qrScore > 0 || wxScore > 0) {
        return {
            engine: qrScore >= wxScore ? 'qr' : 'parametric', qrScore, wxScore,
            reason: qrScore >= wxScore ? '方形定位弱命中' : '同心圆定位环弱命中'
        };
    }
    const fallback = info.cornerFill > 0.36 ? 'qr' : 'parametric';
    return { engine: fallback, qrScore, wxScore, reason: `结构未检出，回退角落填充 ${(info.cornerFill * 100).toFixed(0)}%` };
}

export function vectorizeImage(inputInfo: QrImageInfo, options?: Partial<QrVectorizeOptions>): QrVectorizeResult {
    const opts: QrVectorizeOptions = { ...DEFAULT_VECTORIZE_OPTIONS, ...(options || {}) };
    const auto = opts.engine === 'auto'
        ? (opts.preclassifiedAuto ?? classifyAutoEngine(inputInfo, Math.max(0.01, Math.min(0.99, opts.threshold / 100)), opts.invert))
        : null;
    const engineUsed: 'parametric' | 'qr' | 'contour' | 'barcode' = auto ? auto.engine : (opts.engine as 'parametric' | 'qr' | 'contour' | 'barcode');
    // 调用方未显式指定保护区半径时，按引擎分别采用太阳码 21% / 常规码 11%
    if (!options || options.logoRadiusPct === undefined) {
        opts.logoRadiusPct = engineUsed === 'qr' ? opts.qrLogoRadiusPct : opts.wxaLogoRadiusPct;
    }
    // 常规码统一有效半径：清格与 Logo 底板使用同一个值（qrMode 上限 11.5%，避免静默截断）
    const requestedLogoRadiusPct = opts.logoRadiusPct;
    if (engineUsed === 'qr') opts.logoRadiusPct = Math.min(opts.logoRadiusPct, 11.5);
    const effectiveLogoRadiusPct = opts.logoRadiusPct;
    const info = inputInfo;
    const thresh = Math.max(0.01, Math.min(0.99, opts.threshold / 100));
    const innerSize = 512, pad = Math.max(0, Math.min(256, opts.padding)), totalSize = innerSize + pad * 2;
    const scale = Math.min(innerSize / info.w, innerSize / info.h);
    const offX = pad + (innerSize - info.w * scale) / 2;
    const offY = pad + (innerSize - info.h * scale) / 2;
    const color = opts.color;
    const rawParametric = engineUsed === 'parametric' ? runHybridRaw(info, opts, thresh, scale, offX, offY) : null;
    const centerX = rawParametric?.center.cx ?? info.cx;
    const centerY = rawParametric?.center.cy ?? info.cy;
    const logoCrop = {
        cxNorm: centerX / info.w,
        cyNorm: centerY / info.h,
        radiusNorm: (info.outerR * 2 * (opts.logoRadiusPct / 100)) / Math.min(info.w, info.h)
    };

    if (engineUsed === 'barcode' && (opts.barcodeSource || info.rgba)) {
        const srcData = opts.barcodeSource ? opts.barcodeSource.data : info.rgba!;
        const srcW = opts.barcodeSource ? opts.barcodeSource.width : info.w;
        const srcH = opts.barcodeSource ? opts.barcodeSource.height : info.h;
        const box = opts.barcodeBox ?? (opts.barcodeSource
            ? { x: 0, y: 0, w: srcW, h: srcH }
            : {
                x: Math.max(0, info.minX - 2), y: Math.max(0, info.minY - 2),
                w: Math.max(16, info.maxX - info.minX + 5), h: Math.max(16, info.maxY - info.minY + 5)
            });
        const b = vectorizeBarcodeRegion(srcData, srcW, srcH, box, {
            invert: opts.invert, angle: opts.barcodeAngle,
            color, bgColor: opts.bgColor, transparent: opts.transparent
        });
        return {
            scene: b.scene, engineUsed: 'barcode', likelyQr: false, order: null, matrix: null,
            primitiveCount: b.scene.primitives.length, detail: b.detail, autoColorHex: info.detectedHex,
            logoCrop, logoSvgCenter: { cx: 0, cy: 0, r: 0 },
            effectiveLogoRadiusPct, logoTypeHint: 'vector', rayGrid: null,
            barcodeOk: b.ok !== false
        };
    }

    let primitives: QrPrimitive[] = [];
    let order: number | null = null;
    let matrix: boolean[][] | null = null;
    let detail = '';
    let anchor: QrFinderAnchor | null = null;

    if (engineUsed === 'qr') {
        const sampled = sampleQrMatrixAnchored(info, thresh, opts.qrOrderOverride);
        order = sampled.order;
        anchor = sampled.anchor;
        const N = sampled.order, modPx = innerSize / N;
        const qx0 = pad, qy0 = pad;
        // 严格分类 square / rounded / dots；auto 采用实测风格与实测几何参数，手动指定风格时沿用原图实测占格比
        const detected = sampled.detectedStyle || (sampled.detectedSpacedRounded ? 'rounded' : 'square');
        const autoDetected = opts.qrStyle === 'auto';
        const effectiveStyle: QrScanStyle = opts.qrStyle === 'auto' ? detected : opts.qrStyle;
        const measuredRatio = sampled.measuredDotScale ?? (effectiveStyle === 'dots' ? 0.88 : 0.92);
        // 占格比上限 0.94：即使原图码点几乎填满整格（或手动把方块码改成圆点），也保留可见白缝避免糊成一片
        const dotRatio = Math.max(0.5, Math.min(0.94, measuredRatio));
        const radiusFrac = sampled.measuredRoundedRadius && sampled.measuredRoundedRadius > 0.02
            ? sampled.measuredRoundedRadius : (sampled.detectedSpacedRounded ? 0.24 : 0.28);
        const centerRad = innerSize * (effectiveLogoRadiusPct / 100);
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
        if (effectiveStyle === 'square' || effectiveStyle === 'liquid') {
            // 4-连通域拆块：每个互不相连的区块是独立矢量块，孔洞由 evenodd 保留；liquid 仅外凸角圆角
            const blocks = matrixBlockContours(work);
            for (const b of blocks) {
                const rings: QrPathNode[][] = effectiveStyle === 'liquid'
                    ? [liquidRingNodes(b.outer, modPx, qx0, qy0), ...b.holes.map(h => liquidRingNodes(h, modPx, qx0, qy0))]
                    : [b.outer, ...b.holes].map(ring =>
                        ring.map(([gx, gy]) => ({ x: qx0 + gx * modPx, y: qy0 + gy * modPx }))
                    );
                primitives.push({ kind: 'path', rings, fill: color });
                modCount += b.area;
            }
        } else if (effectiveStyle === 'rounded') {
            const gapFrac = Math.max(0.01, (1 - dotRatio) * 0.5);
            const szFrac = 1 - gapFrac * 2;
            const rx = modPx * szFrac * radiusFrac;
            for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
                if (!work[r][c]) continue;
                primitives.push({ kind: 'rect', x: qx0 + (c + gapFrac) * modPx, y: qy0 + (r + gapFrac) * modPx, w: modPx * szFrac, h: modPx * szFrac, radius: rx, fill: color });
                modCount++;
            }
        } else {
            for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
                if (!work[r][c]) continue;
                primitives.push({ kind: 'circle', cx: qx0 + (c + 0.5) * modPx, cy: qy0 + (r + 0.5) * modPx, r: modPx * dotRatio / 2, fill: color });
                modCount++;
            }
        }
        if (opts.qrRedrawFinders) {
            const decoupled = opts.qrFinderStyle && opts.qrFinderStyle !== 'auto' ? opts.qrFinderStyle : null;
            const finderStyle: QrModuleStyle = decoupled || (effectiveStyle === 'square' ? 'blocks' : effectiveStyle === 'liquid' ? 'rounded' : effectiveStyle);
            primitives.push(...finderPrimitives(qx0, qy0, N, modPx, finderStyle, color));
        }
        const styleLabel = effectiveStyle === 'rounded'
            ? (sampled.detectedSpacedRounded ? '圆角间距(自动)' : autoDetected ? '圆角方块(自动)' : '圆角方块')
            : effectiveStyle === 'dots' ? (autoDetected ? '圆点矩阵(自动)' : '圆点矩阵')
                : effectiveStyle === 'liquid' ? '液态连通圆角' : '标准方块';
        const clampNote = requestedLogoRadiusPct > effectiveLogoRadiusPct
            ? ` · 保护区已限为 ${effectiveLogoRadiusPct.toFixed(1)}%`
            : '';
        const measureNote = effectiveStyle === 'dots' || effectiveStyle === 'rounded'
            ? ` · 实测占格 ${(dotRatio * 100).toFixed(0)}%` : '';
        detail = `常规二维码 · ${N}×${N} ${styleLabel} · 码点 ${modCount}${measureNote}${clampNote}`;
    } else if (engineUsed === 'parametric') {
        const raw = rawParametric!;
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
                    x1: (raw.center.cx + c.urx * c.r1 + c.utx * c.tOffset) * scale + offX,
                    y1: (raw.center.cy + c.ury * c.r1 + c.uty * c.tOffset) * scale + offY,
                    x2: (raw.center.cx + c.urx * c.r2 + c.utx * c.tOffset) * scale + offX,
                    y2: (raw.center.cy + c.ury * c.r2 + c.uty * c.tOffset) * scale + offY,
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

    const logoPart = buildLogoPrimitives(info, opts, engineUsed === 'qr', scale, offX, offY, totalSize, thresh, centerX, centerY);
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
        logoSvgCenter: logoPart.logoSvgCenter,
        anchor,
        effectiveLogoRadiusPct,
        rayGrid: rawParametric?.rayGrid,
        center: rawParametric?.center ? { cx: rawParametric.center.cx, cy: rawParametric.center.cy } : undefined,
        logoTypeHint: logoPart.logoTypeHint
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
