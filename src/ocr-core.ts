/* PP-OCRv6 三段式流水线纯算法核心（DOM-free，主线程 / Worker / 单测共用） */
import { cadAnnotationHitCount } from './ocr-cad-core';
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

export type Pair = [number, number];
export type Quad = [Pair, Pair, Pair, Pair];
export type OcrTier = 'tiny' | 'small' | 'medium';
export type CtcDecoder = 'greedy' | 'beam3' | 'beam5';

export interface OcrDetParams {
    limit_side_len: number;
    thresh: number;
    box_thresh: number;
    unclip_ratio: number;
    min_size: number;
    nms_iou: number;
    use_dilation: boolean;
    max_candidates: number;
    tiny_boost: boolean;
}
export interface OcrRecParams {
    drop_score: number;
    vert_ratio: number;
    decoder: CtcDecoder;
    show_dropped: boolean;
}
export interface OcrPostParams {
    deskew: boolean;
    xycut: boolean;
    merge_hyphen: boolean;
    norm_fullwidth: boolean;
    line_overlap: number;
    col_gap: number;
}
export interface OcrBox {
    id: number;
    rawQuad: Quad;
    unclipQuad: Quad;
    score: number;
    area: number;
    w: number;
    h: number;
    angle: number;
    tinyBoosted?: boolean;
    forcedDir?: 'auto' | 'none' | 'ccw' | 'cw' | 'flip180';
}
export interface OcrChar {
    ch: string;
    t: number;
    prob: number;
}
export interface OcrRecItem extends OcrBox {
    detScore: number;
    recW: number;
    T: number;
    rotated: boolean;
    orientLabel?: 'normal' | 'ccw' | 'cw' | 'flip180';
    cropRgba: Uint8ClampedArray;
    cropW: number;
    cropH: number;
    text: string;
    score: number;
    geoScore: number;
    chars: OcrChar[];
    dropped: boolean;
    origIdx?: number;
    normText?: string;
    rx0?: number; ry0?: number; rx1?: number; ry1?: number;
    rectW?: number; rectH?: number; rcx?: number; rcy?: number;
    order?: number;
    visual?: OcrVisualStyle;
}
export interface OcrEntity { type: string; value: string; tag: string; }
export interface OcrStructuredLine {
    groupIndex: number;
    isNewPara: boolean;
    isNewCol: boolean;
    colLabel: string;
    entries: { id: number; origIdx: number; order: number; text: string; score: number; dropped: boolean }[];
}
export interface OcrParagraph { groupIndex: number; text: string; }
/** 表格网格线段：pos 为线条坐标（横线 y / 竖线 x），start/end 为线段起止（原图像素坐标） */
export interface GridLineSegment {
    pos: number;
    start: number;
    end: number;
}
export interface TableGridLines {
    hLines: number[];
    vLines: number[];
    hSegments: GridLineSegment[];
    vSegments: GridLineSegment[];
}
export interface OcrTableCell {
    text: string;
    origIdx: number;
    row: number;
    col: number;
    /** 跨列数（锚点单元格有效，默认 1） */
    colSpan: number;
    /** 跨行数（锚点单元格有效；缺省视为 1，兼容旧数据） */
    rowSpan?: number;
    hidden: boolean;
    /** 被合并覆盖格所属锚点坐标（锚点自身为空） */
    anchorRow?: number;
    anchorCol?: number;
    /** 采样得到的单元格底色（近白色不填，交给表格主题） */
    bgColor?: string;
}
export interface OcrTableResult {
    method: 'bordered' | 'borderless';
    nRows: number;
    nCols: number;
    rowYs: number[];
    colXs: number[];
    matrix: OcrTableCell[][];
    csvText: string;
    mdTable: string;
    filledCount: number;
    /** 推断出的表头行数（0 或 1；缺省由导入端按首行特征推断） */
    headerRows?: number;
    /** 有线表的实际横/竖线段（含分段），用于预览与结构校验 */
    hSegments?: GridLineSegment[];
    vSegments?: GridLineSegment[];
}
export interface OcrHybridBlock {
    type: 'text' | 'table';
    lines?: OcrStructuredLine[];
    table?: OcrTableResult;
}
export interface OcrPostResult {
    skewDeg: number;
    columns: OcrRecItem[][];
    colDividers: number[];
    tableResult: OcrTableResult | null;
    /** 单图可检出多个表格区块（无线表多段行带 / 有线表单表）；tableResult 为其中第一个 */
    tableResults?: OcrTableResult[];
    orderedItems: OcrRecItem[];
    paragraphs: OcrParagraph[];
    structuredLines: OcrStructuredLine[];
    hybridBlocks: OcrHybridBlock[];
    entities: OcrEntity[];
    plainText: string;
    markdown: string;
    redactedText: string;
    jsonText: string;
}
export interface OcrVisualStyle {
    textColor: string;
    bgColor: string;
    fontSize: number;
    fontWeight: 400 | 700;
    inkDensity: number;
}
export interface OcrParagraphRegion {
    text: string;
    quad: Quad;
    bbox: { x0: number; y0: number; x1: number; y1: number };
    angle: number;
    visual: OcrVisualStyle;
    itemIndices: number[];
}
export interface OcrQuality { J: number; avgRec: number; validRatio: number; fragRatio: number; diag: string; }

export const IMAGENET_MEAN = [0.485, 0.456, 0.406] as const;
export const IMAGENET_STD = [0.229, 0.224, 0.225] as const;
export const DICT_LEN = 18708;
export const CTC_CLASSES = DICT_LEN + 2; // 0 = blank, 1..18708 = dict, 18709 = space

/** Tiny 保持原版 FP32 权重以确保极致稳定；Small / Medium 为 FP16 权重存储优化版（FP32 IO 与敏感层，WebGPU 优先 + WASM 兜底） */
export const TIER_INFO: Record<OcrTier, { label: string; params: string; languages: string; det: string; rec: string; weights: 'FP32' | 'FP16' }> = {
    tiny: { label: 'Tiny 1.5M', params: '1.5M', languages: '49 语言（不含日文）', det: '0.43M', rec: '1.10M', weights: 'FP32' },
    small: { label: 'Small 7.7M', params: '7.7M', languages: '50 语言', det: '2.45M', rec: '5.27M', weights: 'FP16' },
    medium: { label: 'Medium 34.5M', params: '34.5M', languages: '50 语言', det: '15.49M', rec: '19.12M', weights: 'FP16' }
};

/** WebGPU 软件适配器特征：命中即拒绝 WebGPU、自动走 WASM，避免 SwiftShader 等软件渲染导致推理慢约 20 倍 */
export const SOFTWARE_GPU_PATTERN = /swiftshader|llvmpipe|softpipe|lavapipe|basic render|warp|cpu/i;

export interface WebGpuAdapterInfoLike {
    vendor?: string;
    architecture?: string;
    description?: string;
    device?: string;
}

export interface WebGpuAdapterLike {
    isFallbackAdapter?: boolean;
    info?: WebGpuAdapterInfoLike | null;
}

/** 拼接 vendor/architecture/description/device 判定是否为软件模拟适配器 */
export function isSoftwareWebGpuAdapter(info: WebGpuAdapterInfoLike | null | undefined): boolean {
    if (!info) return false;
    const combined = [info.vendor, info.architecture, info.description, info.device]
        .filter((v): v is string => typeof v === 'string')
        .join(' ');
    return SOFTWARE_GPU_PATTERN.test(combined);
}

/** 仅接受真实硬件 WebGPU 适配器：拒绝 fallback 与软件模拟适配器 */
export function shouldAcceptWebGpuAdapter(
    adapter: WebGpuAdapterLike | null | undefined, info?: WebGpuAdapterInfoLike | null
): boolean {
    if (!adapter || adapter.isFallbackAdapter === true) return false;
    return !isSoftwareWebGpuAdapter(info ?? adapter.info);
}

export const DEFAULT_DET_PARAMS: OcrDetParams = {
    limit_side_len: 960, thresh: 0.30, box_thresh: 0.60, unclip_ratio: 1.50,
    min_size: 6, nms_iou: 0.45, use_dilation: true, max_candidates: 1000, tiny_boost: true
};
export const DEFAULT_REC_PARAMS: OcrRecParams = {
    drop_score: 0.50, vert_ratio: 1.50, decoder: 'greedy', show_dropped: true
};
export const DEFAULT_POST_PARAMS: OcrPostParams = {
    deskew: true, xycut: true, merge_hyphen: true, norm_fullwidth: true,
    line_overlap: 0.45, col_gap: 1.8
};

// ---------------------------------------------------------------------------
// 1. Geometry & DBNet post-processing
// ---------------------------------------------------------------------------
export function polygonArea(pts: Pair[]): number {
    let a = 0;
    for (let i = 0; i < pts.length; i++) {
        const j = (i + 1) % pts.length;
        a += pts[i][0] * pts[j][1] - pts[j][0] * pts[i][1];
    }
    return Math.abs(a) * 0.5;
}

export function polygonPerimeter(pts: Pair[]): number {
    let p = 0;
    for (let i = 0; i < pts.length; i++) {
        const j = (i + 1) % pts.length;
        p += Math.hypot(pts[j][0] - pts[i][0], pts[j][1] - pts[i][1]);
    }
    return p;
}

export function convexHull(points: Pair[]): Pair[] {
    if (points.length <= 3) return points.slice();
    const sorted = points.slice().sort((a, b) => a[0] === b[0] ? a[1] - b[1] : a[0] - b[0]);
    const cross = (o: Pair, a: Pair, b: Pair) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lower: Pair[] = [];
    for (const p of sorted) {
        while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
        lower.push(p);
    }
    const upper: Pair[] = [];
    for (let i = sorted.length - 1; i >= 0; i--) {
        const p = sorted[i];
        while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
        upper.push(p);
    }
    lower.pop();
    upper.pop();
    return lower.concat(upper);
}

export function orderPointsClockwise(pts: Pair[]): Quad {
    const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
    const cy = pts.reduce((s, p) => s + p[1], 0) / pts.length;
    const sorted = pts.slice().sort((a, b) => Math.atan2(a[1] - cy, a[0] - cx) - Math.atan2(b[1] - cy, b[0] - cx));
    let minIdx = 0, minVal = Infinity;
    for (let i = 0; i < Math.min(4, sorted.length); i++) {
        const v = sorted[i][0] + sorted[i][1];
        if (v < minVal) { minVal = v; minIdx = i; }
    }
    const out: Pair[] = [];
    for (let i = 0; i < 4; i++) out.push(sorted[(minIdx + i) % 4]);
    return out as Quad;
}

export function minAreaRect(hull: Pair[]): { quad: Quad; width: number; height: number; area: number; angle: number } {
    if (hull.length < 3) {
        const xs = hull.map(p => p[0]), ys = hull.map(p => p[1]);
        const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
        return { quad: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], width: x1 - x0, height: y1 - y0, area: (x1 - x0) * (y1 - y0), angle: 0 };
    }
    let bestArea = Infinity;
    let bestQuad: Quad = [[0, 0], [0, 0], [0, 0], [0, 0]];
    for (let i = 0; i < hull.length; i++) {
        const p1 = hull[i], p2 = hull[(i + 1) % hull.length];
        const dx = p2[0] - p1[0], dy = p2[1] - p1[1];
        const len = Math.hypot(dx, dy);
        if (len < 1e-6) continue;
        const ux = dx / len, uy = dy / len;
        const vx = -uy, vy = ux;
        let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
        for (const p of hull) {
            const u = p[0] * ux + p[1] * uy;
            const v = p[0] * vx + p[1] * vy;
            if (u < minU) minU = u;
            if (u > maxU) maxU = u;
            if (v < minV) minV = v;
            if (v > maxV) maxV = v;
        }
        const w = maxU - minU, h = maxV - minV, area = w * h;
        if (area < bestArea) {
            bestArea = area;
            bestQuad = [
                [minU * ux + minV * vx, minU * uy + minV * vy],
                [maxU * ux + minV * vx, maxU * uy + minV * vy],
                [maxU * ux + maxV * vx, maxU * uy + maxV * vy],
                [minU * ux + maxV * vx, minU * uy + maxV * vy]
            ];
        }
    }
    const ordered = orderPointsClockwise(bestQuad);
    const edgeW = Math.hypot(ordered[1][0] - ordered[0][0], ordered[1][1] - ordered[0][1]);
    const edgeH = Math.hypot(ordered[3][0] - ordered[0][0], ordered[3][1] - ordered[0][1]);
    let angle = Math.atan2(ordered[1][1] - ordered[0][1], ordered[1][0] - ordered[0][0]);
    if (angle > Math.PI / 2) angle -= Math.PI;
    if (angle < -Math.PI / 2) angle += Math.PI;
    return { quad: ordered, width: edgeW, height: edgeH, area: bestArea, angle };
}

export function unclipPolygon(quad: Quad, unclipRatio: number): Quad {
    const area = polygonArea(quad);
    const peri = polygonPerimeter(quad);
    if (peri < 1e-5 || unclipRatio <= 1.001) return quad.map(p => [p[0], p[1]] as Pair) as Quad;
    // 经验系数 0.65 对应 PP-OCRv6 det.onnx 的收缩概率图标定：默认 1.5 时实际外扩约 0.325×area/peri，
    // 盲目改为标准 DBNet 系数会导致相邻文本行严重粘连，故保留该系数并在此说明。
    const dist = (area * (unclipRatio - 1.0) * 0.65) / peri;
    const n = quad.length;
    const cx = quad.reduce((s, p) => s + p[0], 0) / n;
    const cy = quad.reduce((s, p) => s + p[1], 0) / n;
    const lines: { x: number; y: number; dx: number; dy: number }[] = [];
    for (let i = 0; i < n; i++) {
        const a = quad[i], b = quad[(i + 1) % n];
        const dx = b[0] - a[0], dy = b[1] - a[1];
        const len = Math.hypot(dx, dy) || 1;
        let nx = dy / len, ny = -dx / len;
        const mx = (a[0] + b[0]) * 0.5 - cx, my = (a[1] + b[1]) * 0.5 - cy;
        if (nx * mx + ny * my < 0) { nx = -nx; ny = -ny; }
        lines.push({ x: a[0] + nx * dist, y: a[1] + ny * dist, dx: dx / len, dy: dy / len });
    }
    const out: Pair[] = [];
    for (let i = 0; i < n; i++) {
        const l1 = lines[(i - 1 + n) % n], l2 = lines[i];
        const denom = l1.dx * l2.dy - l1.dy * l2.dx;
        if (Math.abs(denom) < 1e-4) {
            out.push([l2.x, l2.y]);
        } else {
            const t = ((l2.x - l1.x) * l2.dy - (l2.y - l1.y) * l2.dx) / denom;
            let ix = l1.x + t * l1.dx, iy = l1.y + t * l1.dy;
            const ox = quad[i][0], oy = quad[i][1];
            const offLen = Math.hypot(ix - ox, iy - oy);
            const maxMiter = dist * 2.5;
            if (offLen > maxMiter) {
                ix = ox + (ix - ox) * (maxMiter / offLen);
                iy = oy + (iy - oy) * (maxMiter / offLen);
            }
            out.push([ix, iy]);
        }
    }
    return orderPointsClockwise(out);
}

export function pointInQuad(px: number, py: number, q: readonly Pair[]): boolean {
    let inside = false;
    for (let i = 0, j = q.length - 1; i < q.length; j = i++) {
        const xi = q[i][0], yi = q[i][1], xj = q[j][0], yj = q[j][1];
        if (((yi > py) !== (yj > py)) && (px < ((xj - xi) * (py - yi)) / ((yj - yi) || 1e-9) + xi)) inside = !inside;
    }
    return inside;
}

export function bboxOfQuad(q: readonly Pair[]): { x0: number; y0: number; x1: number; y1: number; w: number; h: number } {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of q) {
        if (p[0] < x0) x0 = p[0];
        if (p[1] < y0) y0 = p[1];
        if (p[0] > x1) x1 = p[0];
        if (p[1] > y1) y1 = p[1];
    }
    return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0 };
}

export function boxIoU(a: ReturnType<typeof bboxOfQuad>, b: ReturnType<typeof bboxOfQuad>): number {
    const inter = Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
    const union = a.w * a.h + b.w * b.h - inter;
    return union > 0 ? inter / union : 0;
}

export function boxContainment(a: ReturnType<typeof bboxOfQuad>, b: ReturnType<typeof bboxOfQuad>): number {
    const inter = Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
    const minArea = Math.min(a.w * a.h, b.w * b.h);
    return minArea > 0 ? inter / minArea : 0;
}

export function nmsBoxes(boxes: OcrBox[], iouThresh: number): OcrBox[] {
    const sorted = boxes.slice().sort((a, b) => (b.score - a.score) || (b.area - a.area));
    const keep: OcrBox[] = [];
    for (const box of sorted) {
        const bb = bboxOfQuad(box.unclipQuad);
        let suppressed = false;
        for (const k of keep) {
            const kb = bboxOfQuad(k.unclipQuad);
            if (boxIoU(bb, kb) > iouThresh || boxContainment(bb, kb) > 0.78) { suppressed = true; break; }
        }
        if (!suppressed) keep.push(box);
    }
    return keep;
}

export function boxScoreFast(probMap: Float32Array, w: number, h: number, quad: readonly Pair[]): number {
    let minX = w - 1, maxX = 0, minY = h - 1, maxY = 0;
    for (const p of quad) {
        minX = Math.min(minX, Math.floor(p[0]));
        maxX = Math.max(maxX, Math.ceil(p[0]));
        minY = Math.min(minY, Math.floor(p[1]));
        maxY = Math.max(maxY, Math.ceil(p[1]));
    }
    minX = Math.max(0, minX); maxX = Math.min(w - 1, maxX);
    minY = Math.max(0, minY); maxY = Math.min(h - 1, maxY);
    let sum = 0, count = 0;
    const step = (maxX - minX) * (maxY - minY) > 12000 ? 2 : 1;
    // 零旋转 / 轴对齐框直接走扫描线统计，跳过逐像素 pointInQuad
    const axisAligned = quad.length === 4
        && Math.abs(quad[0][1] - quad[1][1]) <= 0.5 && Math.abs(quad[3][1] - quad[2][1]) <= 0.5
        && Math.abs(quad[0][0] - quad[3][0]) <= 0.5 && Math.abs(quad[1][0] - quad[2][0]) <= 0.5;
    if (axisAligned) {
        for (let y = minY; y <= maxY; y += step) {
            const row = y * w;
            for (let x = minX; x <= maxX; x += step) { sum += probMap[row + x]; count++; }
        }
        return count > 0 ? sum / count : 0;
    }
    for (let y = minY; y <= maxY; y += step) {
        for (let x = minX; x <= maxX; x += step) {
            if (pointInQuad(x, y, quad)) { sum += probMap[y * w + x]; count++; }
        }
    }
    return count > 0 ? sum / count : 0;
}

export function dilateBinary3x3(src: Uint8Array, w: number, h: number): Uint8Array {
    const dst = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
        const y0 = Math.max(0, y - 1), y1 = Math.min(h - 1, y + 1);
        for (let x = 0; x < w; x++) {
            if (src[y * w + x]) { dst[y * w + x] = 1; continue; }
            const x0 = Math.max(0, x - 1), x1 = Math.min(w - 1, x + 1);
            let found = 0;
            for (let yy = y0; yy <= y1 && !found; yy++) {
                const row = yy * w;
                for (let xx = x0; xx <= x1; xx++) if (src[row + xx]) { found = 1; break; }
            }
            dst[y * w + x] = found;
        }
    }
    return dst;
}

export function connectedComponents8(bin: Uint8Array, w: number, h: number, maxComponents = 1000): { pts: Pair[]; count: number }[] {
    const visited = new Uint8Array(w * h);
    const queue = new Int32Array(w * h); // 扁平索引 y * w + x，单数组队列减少分配
    const comps: { pts: Pair[]; count: number }[] = [];
    for (let sy = 0; sy < h; sy++) {
        for (let sx = 0; sx < w; sx++) {
            const sidx = sy * w + sx;
            if (!bin[sidx] || visited[sidx]) continue;
            let head = 0, tail = 0;
            queue[tail++] = sidx;
            visited[sidx] = 1;
            const borderPts: Pair[] = [];
            let count = 0;
            while (head < tail) {
                const idx = queue[head++];
                const y = (idx / w) | 0, x = idx - y * w;
                count++;
                let isBorder = false;
                for (let dy = -1; dy <= 1; dy++) {
                    const ny = y + dy;
                    if (ny < 0 || ny >= h) { isBorder = true; continue; }
                    for (let dx = -1; dx <= 1; dx++) {
                        if (dx === 0 && dy === 0) continue;
                        const nx = x + dx;
                        if (nx < 0 || nx >= w) { isBorder = true; continue; }
                        const nidx = ny * w + nx;
                        if (!bin[nidx]) isBorder = true;
                        else if (!visited[nidx]) { visited[nidx] = 1; queue[tail++] = nidx; }
                    }
                }
                if (isBorder) borderPts.push([x, y]);
            }
            if (count >= 12 && count < w * h * 0.45) comps.push({ pts: borderPts, count });
        }
    }
    // 不按扫描顺序早退：超上限时按像素面积降序保留前 maxComponents 个，避免顶部噪点淹没下半页正文
    if (comps.length > maxComponents) {
        comps.sort((a, b) => b.count - a.count);
        comps.length = maxComponents;
    }
    return comps;
}

/** WebGPU 推理尺寸分桶：收敛为少数离散档位，避免动态宽高反复重编译 Shader */
export const DET_BUCKET_SIZES = [320, 512, 640, 800, 960, 1280, 1600] as const;
export const REC_WIDTH_BUCKETS = [64, 128, 192, 256, 384, 512, 768, 1024, 1536, 2400] as const;

/** 向上对齐到最近的离散桶；超出最大桶时按 align 倍数向上对齐 */
export function bucketSize(size: number, buckets: readonly number[], align = 64): number {
    for (const b of buckets) if (size <= b) return b;
    return Math.max(align, Math.ceil(size / align) * align);
}

export const recBucketWidth = (width: number): number => bucketSize(Math.max(1, width), REC_WIDTH_BUCKETS, 64);

/**
 * 计算检测缩放与补白尺寸。bucketed=true（WebGPU 模式）时 padW/padH 对齐到离散分桶，
 * 右侧/底部以白色像素填充；坐标映射始终严格使用 resizeW/resizeH，保证 0 误差。
 */
export function computeDetResize(origW: number, origH: number, limitSideLen: number, bucketed = false): {
    resizeW: number; resizeH: number; padW: number; padH: number; scaleX: number; scaleY: number;
} {
    let ratio = 1.0;
    if (Math.max(origW, origH) > limitSideLen) ratio = limitSideLen / Math.max(origW, origH);
    const resizeW = Math.max(32, Math.round(origW * ratio));
    const resizeH = Math.max(32, Math.round(origH * ratio));
    const padW = bucketed ? bucketSize(resizeW, DET_BUCKET_SIZES, 64) : Math.ceil(resizeW / 32) * 32;
    const padH = bucketed ? bucketSize(resizeH, DET_BUCKET_SIZES, 64) : Math.ceil(resizeH / 32) * 32;
    return { resizeW, resizeH, padW, padH, scaleX: origW / resizeW, scaleY: origH / resizeH };
}

export interface DbPostResult {
    boxes: OcrBox[];
    binaryMap: Uint8Array;
    funnel: { cc: number; sizeOk: number; scoreOk: number; final: number };
}

/** 从 DBNet 概率图（padW×padH）重建原图坐标文本框；可复用于零冗余参数迭代 */
export function dbPostProcess(
    probMap: Float32Array, padW: number, padH: number, p: OcrDetParams,
    scaleX: number, scaleY: number, origW: number, offsetY = 0,
    idStart = 1, origH?: number
): DbPostResult {
    let bin: Uint8Array = new Uint8Array(padW * padH);
    for (let i = 0; i < probMap.length; i++) bin[i] = probMap[i] > p.thresh ? 1 : 0;
    if (p.use_dilation) bin = dilateBinary3x3(bin, padW, padH);
    const comps = connectedComponents8(bin, padW, padH, p.max_candidates);
    let sizeOk = 0, scoreOk = 0;
    const boxes: OcrBox[] = [];
    for (const comp of comps) {
        const rect = minAreaRect(convexHull(comp.pts));
        if (Math.min(rect.width, rect.height) < p.min_size) continue;
        sizeOk++;
        const score = boxScoreFast(probMap, padW, padH, rect.quad);
        if (score < p.box_thresh) continue;
        scoreOk++;
        const unclipped = unclipPolygon(rect.quad, p.unclip_ratio);
        const clampX = (x: number) => Math.max(0, Math.min(origW, x * scaleX));
        const clampY = (y: number) => {
            const v = y * scaleY + offsetY;
            return Math.max(0, origH !== undefined ? Math.min(origH, v) : v);
        };
        const rawOrig = rect.quad.map(([x, y]) => [clampX(x), clampY(y)] as Pair) as Quad;
        const unclipOrig = unclipped.map(([x, y]) => [clampX(x), clampY(y)] as Pair) as Quad;
        boxes.push({
            id: 0, rawQuad: rawOrig, unclipQuad: unclipOrig, score,
            area: rect.area * scaleX * scaleY, w: rect.width * scaleX, h: rect.height * scaleY, angle: rect.angle
        });
    }
    const final = nmsBoxes(boxes, p.nms_iou).map((b, i) => ({ ...b, id: idStart + i }));
    return { boxes: final, binaryMap: bin, funnel: { cc: comps.length, sizeOk, scoreOk, final: final.length } };
}

export interface TinyBoostRoi {
    rgba: Uint8ClampedArray;
    width: number;
    height: number;
    scale: number;
    pad: number;
    roiTop: number;
    roiLeft: number;
    origW: number;
    origH: number;
}

/** 底部 12%（0.88 起）高分辨率 2× ROI：16px 白边 + 双线性插值 + 轻度对比度拉伸，专救超小字与贴边漏检；bounds 用于仅裁取未覆盖墨迹区 */
export function prepareBottomTinyBoostRoi(
    src: Uint8ClampedArray, origW: number, origH: number, pad = 16,
    bounds?: { x0: number; y0: number; x1: number; y1: number }
): TinyBoostRoi | null {
    const defaultTop = Math.floor(origH * 0.88);
    const roiLeft = bounds ? clamp(Math.floor(bounds.x0), 0, origW - 1) : 0;
    const roiTop = bounds ? clamp(Math.floor(bounds.y0), defaultTop, origH - 1) : defaultTop;
    const roiRight = bounds ? clamp(Math.ceil(bounds.x1), roiLeft + 16, origW) : origW;
    const roiW = roiRight - roiLeft;
    const roiH = origH - roiTop;
    if (roiH < 24 || roiW < 16) return null;
    const scale = clamp(1600 / Math.max(roiW, roiH), 1.5, 2.2);
    const drawW = Math.round(roiW * scale), drawH = Math.round(roiH * scale);
    const rw = drawW + pad * 2, rh = drawH + pad * 2;
    const out = new Uint8ClampedArray(rw * rh * 4);
    out.fill(255);
    const alpha = 1.28;
    for (let y = 0; y < drawH; y++) {
        // 双线性采样（像素中心对齐），消除 2× 上采样锯齿阶梯
        const fy = Math.max(roiTop, Math.min(origH - 1, roiTop + (y + 0.5) / scale - 0.5));
        const y0 = Math.floor(fy), y1 = Math.min(origH - 1, y0 + 1), ty = fy - y0;
        for (let x = 0; x < drawW; x++) {
            const fx = Math.max(roiLeft, Math.min(origW - 1, roiLeft + (x + 0.5) / scale - 0.5));
            const x0 = Math.floor(fx), x1 = Math.min(origW - 1, x0 + 1), tx = fx - x0;
            const i00 = (y0 * origW + x0) * 4, i10 = (y0 * origW + x1) * 4;
            const i01 = (y1 * origW + x0) * 4, i11 = (y1 * origW + x1) * 4;
            const di = ((y + pad) * rw + (x + pad)) * 4;
            out[di + 3] = 255;
            for (let c = 0; c < 3; c++) {
                const v0 = src[i00 + c] * (1 - tx) + src[i10 + c] * tx;
                const v1 = src[i01 + c] * (1 - tx) + src[i11 + c] * tx;
                const sample = v0 * (1 - ty) + v1 * ty;
                const v = (sample - 185) * alpha + 185;
                out[di + c] = v < 0 ? 0 : (v > 255 ? 255 : v);
            }
        }
    }
    return { rgba: out, width: rw, height: rh, scale, pad, roiTop, roiLeft, origW, origH };
}

/** 扫描底部 12% 中未被首轮检测框覆盖的墨迹；无墨迹返回 null（跳过二次 det.onnx），否则返回紧凑包围盒 */
export function findBottomUncoveredInk(
    rgba: Uint8ClampedArray, origW: number, origH: number, boxes: readonly OcrBox[]
): { x0: number; y0: number; x1: number; y1: number } | null {
    const roiTop = Math.floor(origH * 0.88);
    const roiH = origH - roiTop;
    if (roiH < 24 || origW < 16) return null;
    const covered = new Uint8Array(origW * roiH);
    for (const b of boxes) {
        let minX = origW, maxX = 0, minY = origH, maxY = 0;
        for (const [x, y] of b.unclipQuad) {
            if (x < minX) minX = x; if (x > maxX) maxX = x;
            if (y < minY) minY = y; if (y > maxY) maxY = y;
        }
        const cx0 = Math.max(0, Math.floor(minX) - 2), cx1 = Math.min(origW - 1, Math.ceil(maxX) + 2);
        const cy0 = Math.max(roiTop, Math.floor(minY) - 2), cy1 = Math.min(origH - 1, Math.ceil(maxY) + 2);
        for (let y = cy0; y <= cy1; y++) {
            const row = (y - roiTop) * origW;
            for (let x = cx0; x <= cx1; x++) covered[row + x] = 1;
        }
    }
    let uncovered = 0, ink = 0, x0 = origW, y0 = origH, x1 = 0, y1 = 0;
    const step = 2;
    for (let y = roiTop; y < origH; y += step) {
        const row = (y - roiTop) * origW;
        const yR = Math.min(origH - 1, y + step);
        for (let x = 0; x < origW; x += step) {
            if (covered[row + x]) continue;
            uncovered++;
            const i = (y * origW + x) * 4;
            const iR = (y * origW + Math.min(origW - 1, x + step)) * 4;
            const iD = (yR * origW + x) * 4;
            const lum = 0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2];
            const lumR = 0.299 * rgba[iR] + 0.587 * rgba[iR + 1] + 0.114 * rgba[iR + 2];
            const lumD = 0.299 * rgba[iD] + 0.587 * rgba[iD + 1] + 0.114 * rgba[iD + 2];
            if (Math.abs(lum - lumR) + Math.abs(lum - lumD) > 28) {
                ink++;
                if (x < x0) x0 = x; if (x > x1) x1 = x;
                if (y < y0) y0 = y; if (y > y1) y1 = y;
            }
        }
    }
    if (ink / Math.max(1, uncovered) < 0.002) return null;
    const margin = 16;
    return {
        x0: Math.max(0, x0 - margin), y0: Math.max(roiTop, y0 - margin),
        x1: Math.min(origW, x1 + margin), y1: Math.min(origH, y1 + margin)
    };
}

/** 增强重检专用的更低阈值 / 更小最小尺寸 / 更大外扩参数 */
export function tinyBoostDetParams(base: OcrDetParams): OcrDetParams {
    return {
        ...base,
        limit_side_len: Math.max(base.limit_side_len, 1600),
        thresh: Math.max(0.14, Number((base.thresh * 0.62).toFixed(2))),
        box_thresh: Math.max(0.28, Number((base.box_thresh * 0.60).toFixed(2))),
        min_size: 3,
        unclip_ratio: Math.max(1.85, Number((base.unclip_ratio + 0.25).toFixed(2))),
        use_dilation: true
    };
}

/** 将 2× ROI 检测框映射回原图坐标，并过滤过窄碎框 */
export function mapBoostBoxesToOrig(boxes: OcrBox[], roi: TinyBoostRoi): OcrBox[] {
    const inv = 1 / roi.scale;
    const mapPt = ([x, y]: Pair): Pair => [
        Math.max(0, Math.min(roi.origW, (roi.roiLeft || 0) + (x - roi.pad) * inv)),
        Math.max(0, Math.min(roi.origH, roi.roiTop + (y - roi.pad) * inv))
    ];
    return boxes.map(b => ({
        ...b,
        rawQuad: b.rawQuad.map(mapPt) as Quad,
        unclipQuad: b.unclipQuad.map(mapPt) as Quad,
        w: b.w * inv,
        h: b.h * inv,
        area: b.area * inv * inv,
        tinyBoosted: true
    })).filter(b => b.h >= 4 && b.w >= 12);
}

// ---------------------------------------------------------------------------
// 2. Perspective warp & CTC decoding (pure pixel, no DOM)
// ---------------------------------------------------------------------------
export function solve8x8(A: number[][], b: number[]): number[] {
    const n = 8;
    const M = A.map((row, i) => [...row, b[i]]);
    for (let i = 0; i < n; i++) {
        let maxRow = i;
        for (let r = i + 1; r < n; r++) if (Math.abs(M[r][i]) > Math.abs(M[maxRow][i])) maxRow = r;
        [M[i], M[maxRow]] = [M[maxRow], M[i]];
        const pivot = M[i][i] || 1e-12;
        for (let c = i; c <= n; c++) M[i][c] /= pivot;
        for (let r = 0; r < n; r++) {
            if (r === i) continue;
            const factor = M[r][i];
            for (let c = i; c <= n; c++) M[r][c] -= factor * M[i][c];
        }
    }
    return M.map(row => row[n]);
}

/** 目标矩形 (0..dstW, 0..dstH) -> 源四边形 [TL, TR, BR, BL] 的逆单应矩阵 */
export function computeInverseHomography(dstW: number, dstH: number, srcQuad: readonly Pair[]): number[] {
    const dstPts: Pair[] = [[0, 0], [dstW, 0], [dstW, dstH], [0, dstH]];
    const A: number[][] = [], b: number[] = [];
    for (let i = 0; i < 4; i++) {
        const [x, y] = dstPts[i], [u, v] = srcQuad[i];
        A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
        A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
    }
    const h = solve8x8(A, b);
    return [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], 1];
}

export type WarpRotDir = 'auto' | 'none' | 'ccw' | 'cw' | 'flip180';

export interface WarpResult {
    rgba: Uint8ClampedArray;
    width: number;
    height: number;
    recW: number;
    rotated: boolean;
    orientLabel: 'normal' | 'ccw' | 'cw' | 'flip180';
    T: number;
}

/** 纯像素逆单应双线性透视矫正；竖排支持 CCW/CW/180° 方向与横向留白扩展；越界填充可指定背景色（默认白色） */
export function warpPerspectiveBilinearPixels(
    src: Uint8ClampedArray, sw: number, sh: number, quad: readonly Pair[],
    outH = 48, maxOutW = 2400, vertRatio = 1.5, rotDir: WarpRotDir = 'auto',
    bgColor: readonly [number, number, number] = [255, 255, 255]
): WarpResult {
    const wTop = Math.hypot(quad[1][0] - quad[0][0], quad[1][1] - quad[0][1]);
    const wBot = Math.hypot(quad[2][0] - quad[3][0], quad[2][1] - quad[3][1]);
    const hLeft = Math.hypot(quad[3][0] - quad[0][0], quad[3][1] - quad[0][1]);
    const hRight = Math.hypot(quad[2][0] - quad[1][0], quad[2][1] - quad[1][1]);
    const cropW = Math.max(4, Math.round(Math.max(wTop, wBot)));
    const cropH = Math.max(4, Math.round(Math.max(hLeft, hRight)));
    const isVertical = (cropH / cropW) > vertRatio;
    // 仅在实际执行 90° 旋转时互换宽高；flip180 只做 180° 翻转，保持原长宽比
    const rotated = rotDir === 'ccw' || rotDir === 'cw' || (rotDir === 'auto' && isVertical);
    const dstW = rotated ? cropH : cropW;
    const dstH = rotated ? cropW : cropH;
    // 细长竖排框横向留白 1.18×，避免装饰线与字边被裁切
    let workQuad: readonly Pair[] = quad;
    if (isVertical) {
        const cx = quad.reduce((acc, p) => acc + p[0], 0) / 4;
        const cy = quad.reduce((acc, p) => acc + p[1], 0) / 4;
        workQuad = quad.map(([x, y]) => [cx + (x - cx) * 1.18, cy + (y - cy) * 1.03]);
    }
    const recW = Math.max(32, Math.min(maxOutW, Math.ceil((outH * dstW) / dstH)));
    const dData = new Uint8ClampedArray(recW * outH * 4);
    let q: readonly Pair[] = workQuad;
    let orientLabel: WarpResult['orientLabel'] = 'normal';
    if (rotDir === 'cw') {
        q = [workQuad[3], workQuad[0], workQuad[1], workQuad[2]];
        orientLabel = 'cw';
    } else if (rotDir === 'ccw' || (rotDir === 'auto' && isVertical)) {
        q = [workQuad[1], workQuad[2], workQuad[3], workQuad[0]];
        orientLabel = 'ccw';
    } else if (rotDir === 'flip180') {
        q = [workQuad[2], workQuad[3], workQuad[0], workQuad[1]];
        orientLabel = 'flip180';
    }
    // 仅拷贝该文本框的最小外接矩形 ROI（±2px 边距），避免每个框都按整图尺寸采样
    let roiX0 = sw, roiY0 = sh, roiX1 = 0, roiY1 = 0;
    for (const [px, py] of q) {
        if (px < roiX0) roiX0 = px;
        if (py < roiY0) roiY0 = py;
        if (px > roiX1) roiX1 = px;
        if (py > roiY1) roiY1 = py;
    }
    roiX0 = Math.max(0, Math.floor(roiX0) - 2);
    roiY0 = Math.max(0, Math.floor(roiY0) - 2);
    roiX1 = Math.min(sw, Math.ceil(roiX1) + 2);
    roiY1 = Math.min(sh, Math.ceil(roiY1) + 2);
    const rw = Math.max(2, roiX1 - roiX0), rh = Math.max(2, roiY1 - roiY0);
    const roi = new Uint8ClampedArray(rw * rh * 4);
    for (let row = 0; row < rh; row++) {
        const si = ((roiY0 + row) * sw + roiX0) * 4;
        roi.set(src.subarray(si, si + rw * 4), row * rw * 4);
    }
    const localQ = q.map(([px, py]) => [px - roiX0, py - roiY0] as Pair);
    const H = computeInverseHomography(recW, outH, localQ);
    for (let y = 0; y < outH; y++) {
        for (let x = 0; x < recW; x++) {
            const denom = H[6] * x + H[7] * y + H[8] || 1e-9;
            const sx = (H[0] * x + H[1] * y + H[2]) / denom;
            const sy = (H[3] * x + H[4] * y + H[5]) / denom;
            const di = (y * recW + x) * 4;
            if (sx < 0 || sx >= rw - 1 || sy < 0 || sy >= rh - 1) {
                dData[di] = bgColor[0]; dData[di + 1] = bgColor[1]; dData[di + 2] = bgColor[2]; dData[di + 3] = 255;
                continue;
            }
            const x0 = sx | 0, y0 = sy | 0;
            const fx = sx - x0, fy = sy - y0;
            const i00 = (y0 * rw + x0) * 4, i10 = i00 + 4, i01 = i00 + rw * 4, i11 = i01 + 4;
            for (let ch = 0; ch < 3; ch++) {
                const v0 = roi[i00 + ch] * (1 - fx) + roi[i10 + ch] * fx;
                const v1 = roi[i01 + ch] * (1 - fx) + roi[i11 + ch] * fx;
                dData[di + ch] = Math.round(v0 * (1 - fy) + v1 * fy);
            }
            dData[di + 3] = 255;
        }
    }
    return { rgba: dData, width: recW, height: outH, recW, rotated, orientLabel, T: Math.floor((recW + 3) / 8) };
}

// 256 级通道归一化 LUT：与原始逐像素公式逐位一致，消除内层循环浮点除法
const REC_NORM_LUT = new Float32Array(256);
for (let v = 0; v < 256; v++) REC_NORM_LUT[v] = (v / 255 - 0.5) / 0.5;
const DET_NORM_LUT = [0, 1, 2].map(c => {
    const lut = new Float32Array(256);
    for (let v = 0; v < 256; v++) lut[v] = (v / 255 - IMAGENET_MEAN[c]) / IMAGENET_STD[c];
    return lut;
});
const DET_WHITE = [0, 1, 2].map(c => (1 - IMAGENET_MEAN[c]) / IMAGENET_STD[c]);

/** 白底补白后的检测张量 BGR CHW，ImageNet 归一化；1:1 尺寸走查表精确路径，缩放时面积平均/双线性保留细笔画 */
export function buildDetTensorCHW(rgba: Uint8ClampedArray, sw: number, sh: number, padW: number, padH: number, resizeW = padW, resizeH = padH): Float32Array {
    const hw = padW * padH;
    const chw = new Float32Array(3 * hw);
    const rw = Math.max(1, resizeW), rh = Math.max(1, resizeH);
    const whiteB = DET_WHITE[0], whiteG = DET_WHITE[1], whiteR = DET_WHITE[2];
    if (rw === sw && rh === sh) {
        const lutB = DET_NORM_LUT[0], lutG = DET_NORM_LUT[1], lutR = DET_NORM_LUT[2];
        for (let y = 0; y < padH; y++) {
            const outsideY = y >= rh;
            const sy = Math.min(sh - 1, y);
            const srcRow = sy * sw * 4;
            const row = y * padW;
            for (let x = 0; x < padW; x++) {
                const di = row + x;
                if (outsideY || x >= rw) {
                    chw[di] = whiteB; chw[hw + di] = whiteG; chw[2 * hw + di] = whiteR;
                    continue;
                }
                const si = srcRow + x * 4;
                chw[di] = lutB[rgba[si + 2]];
                chw[hw + di] = lutG[rgba[si + 1]];
                chw[2 * hw + di] = lutR[rgba[si]];
            }
        }
        return chw;
    }
    const meanB = IMAGENET_MEAN[0], meanG = IMAGENET_MEAN[1], meanR = IMAGENET_MEAN[2];
    const stdB = IMAGENET_STD[0], stdG = IMAGENET_STD[1], stdR = IMAGENET_STD[2];
    if (rw <= sw && rh <= sh) {
        // 面积平均下采样：块内均值保留 1px 细笔画与浅灰小字，避免最近邻跳行丢字
        for (let y = 0; y < padH; y++) {
            const row = y * padW;
            if (y >= rh) {
                for (let x = 0; x < padW; x++) { chw[row + x] = whiteB; chw[hw + row + x] = whiteG; chw[2 * hw + row + x] = whiteR; }
                continue;
            }
            const sy0 = Math.min(sh - 1, Math.floor(y * sh / rh));
            const sy1 = Math.min(sh, Math.max(sy0 + 1, Math.floor((y + 1) * sh / rh)));
            for (let x = 0; x < padW; x++) {
                const di = row + x;
                if (x >= rw) {
                    chw[di] = whiteB; chw[hw + di] = whiteG; chw[2 * hw + di] = whiteR;
                    continue;
                }
                const sx0 = Math.min(sw - 1, Math.floor(x * sw / rw));
                const sx1 = Math.min(sw, Math.max(sx0 + 1, Math.floor((x + 1) * sw / rw)));
                let sumB = 0, sumG = 0, sumR = 0, cnt = 0;
                for (let yy = sy0; yy < sy1; yy++) {
                    const base = yy * sw * 4;
                    for (let xx = sx0; xx < sx1; xx++) {
                        const si = base + xx * 4;
                        sumR += rgba[si]; sumG += rgba[si + 1]; sumB += rgba[si + 2];
                        cnt++;
                    }
                }
                const inv = 1 / Math.max(1, cnt);
                chw[di] = (sumB * inv / 255 - meanB) / stdB;
                chw[hw + di] = (sumG * inv / 255 - meanG) / stdG;
                chw[2 * hw + di] = (sumR * inv / 255 - meanR) / stdR;
            }
        }
        return chw;
    }
    // 上采样：双线性插值避免锯齿阶梯
    for (let y = 0; y < padH; y++) {
        const row = y * padW;
        if (y >= rh) {
            for (let x = 0; x < padW; x++) { chw[row + x] = whiteB; chw[hw + row + x] = whiteG; chw[2 * hw + row + x] = whiteR; }
            continue;
        }
        const fy = Math.max(0, Math.min(sh - 1, (y + 0.5) * sh / rh - 0.5));
        const y0 = Math.floor(fy), y1 = Math.min(sh - 1, y0 + 1), ty = fy - y0;
        for (let x = 0; x < padW; x++) {
            const di = row + x;
            if (x >= rw) {
                chw[di] = whiteB; chw[hw + di] = whiteG; chw[2 * hw + di] = whiteR;
                continue;
            }
            const fx = Math.max(0, Math.min(sw - 1, (x + 0.5) * sw / rw - 0.5));
            const x0 = Math.floor(fx), x1 = Math.min(sw - 1, x0 + 1), tx = fx - x0;
            const i00 = (y0 * sw + x0) * 4, i10 = (y0 * sw + x1) * 4;
            const i01 = (y1 * sw + x0) * 4, i11 = (y1 * sw + x1) * 4;
            const sample = (ch: number): number => {
                const v0 = rgba[i00 + ch] * (1 - tx) + rgba[i10 + ch] * tx;
                const v1 = rgba[i01 + ch] * (1 - tx) + rgba[i11 + ch] * tx;
                return v0 * (1 - ty) + v1 * ty;
            };
            chw[di] = (sample(2) / 255 - meanB) / stdB;
            chw[hw + di] = (sample(1) / 255 - meanG) / stdG;
            chw[2 * hw + di] = (sample(0) / 255 - meanR) / stdR;
        }
    }
    return chw;
}

/** 识别张量 BGR CHW，(p/255 - 0.5) / 0.5（256 级 LUT）；可选 padWidth 分桶宽度与 padValue 填充值（深色底采样背景） */
export function buildRecTensorCHW(rgba: Uint8ClampedArray, w: number, h: number, padWidth?: number, padValue = 1): Float32Array {
    const outW = padWidth && padWidth > w ? padWidth : w;
    const hw = outW * h;
    const chw = new Float32Array(3 * hw);
    if (outW !== w) chw.fill(padValue);
    for (let r = 0; r < h; r++) {
        const srcRow = r * w;
        const dstRow = r * outW;
        for (let x = 0; x < w; x++) {
            const si = (srcRow + x) * 4;
            const di = dstRow + x;
            chw[di] = REC_NORM_LUT[rgba[si + 2]];
            chw[hw + di] = REC_NORM_LUT[rgba[si + 1]];
            chw[2 * hw + di] = REC_NORM_LUT[rgba[si]];
        }
    }
    return chw;
}

/**
 * 按宽度升序分桶动态组批；返回原索引。
 * bucketed=false（WASM）：同批 maxW <= minW*1.5 且总像素预算 maxW*count <= 3200（48*3200*48 面积上限），上限 12 条；
 * bucketed=true（WebGPU）：同批严格归属同一 REC_WIDTH_BUCKETS 离散桶，保证 Shader 仅编译一次即高速复用。
 */
export function groupRecBatches<T extends { width: number }>(items: readonly T[], bucketed = false): number[][] {
    const widthOf = (it: T): number => bucketed ? recBucketWidth(it.width) : Math.max(1, it.width);
    const order = items.map((_, i) => i).sort((a, b) => widthOf(items[a]) - widthOf(items[b]) || items[a].width - items[b].width || a - b);
    const batches: number[][] = [];
    let cur: number[] = [];
    let minW = 0, maxW = 0, curBucket = -1;
    const flush = (): void => { if (cur.length) { batches.push(cur); cur = []; } };
    for (const idx of order) {
        const w = widthOf(items[idx]);
        const bucket = bucketed ? recBucketWidth(items[idx].width) : -1;
        const nextMax = Math.max(maxW, w);
        // 单批总宽度预算 <= 3200（对应 48×3200 面积量纲）：宽行 2400px 单独成批，窄行最多 12 条
        if (cur.length && (cur.length >= 12 || (bucketed && bucket !== curBucket) || (!bucketed && nextMax > minW * 1.5) || nextMax * (cur.length + 1) > 3200)) {
            flush();
            minW = w; maxW = w; curBucket = bucket;
        } else {
            if (!cur.length) { minW = w; curBucket = bucket; }
            maxW = nextMax;
        }
        cur.push(idx);
    }
    flush();
    return batches;
}

/** 将多条已归一化的 CHW 文本行拼成 [N,3,H,w] 批量张量，右侧按 padValue 补齐（默认白色 1；深色底可传采样背景归一化值） */
export function buildRecBatchTensor(
    items: readonly { chw: Float32Array; width: number; padValue?: number }[], h = 48, bucketWidth?: number
): { data: Float32Array; n: number; h: number; w: number } {
    const n = items.length;
    const maxItemW = Math.max(1, ...items.map(it => it.width));
    const w = bucketWidth ? Math.max(bucketWidth, maxItemW) : maxItemW;
    const plane = w * h;
    const data = new Float32Array(n * 3 * plane);
    data.fill(1);
    items.forEach((it, idx) => {
        const srcPlane = it.width * h;
        const base = idx * 3 * plane;
        const padValue = it.padValue === undefined ? 1 : it.padValue;
        if (padValue !== 1) data.fill(padValue, base, base + 3 * plane);
        for (let c = 0; c < 3; c++) {
            for (let r = 0; r < h; r++) {
                data.set(it.chw.subarray(c * srcPlane + r * it.width, c * srcPlane + (r + 1) * it.width),
                    base + c * plane + r * w);
            }
        }
    });
    return { data, n, h, w };
}

export function ctcDecodeReal(
    logits: Float32Array | number[], T: number, C: number, dict: readonly string[], mode: CtcDecoder = 'greedy'
): { text: string; score: number; geoScore: number; chars: OcrChar[] } {
    const idxToChar = (idx: number): string => {
        if (idx === 0 || idx === C - 1) return idx === C - 1 ? ' ' : '';
        return dict[idx - 1] !== undefined ? dict[idx - 1] : '';
    };
    // PP-OCRv6 rec.onnx 已内置 softmax 输出概率；兼容原始 logits 导出
    let probNormalized = true;
    for (let t = 0; t < Math.min(T, 3); t++) {
        const offset = t * C;
        let sum = 0;
        for (let c = 0; c < C; c++) {
            const v = logits[offset + c];
            if (!Number.isFinite(v) || v < 0 || v > 1.0001) { probNormalized = false; break; }
            sum += v;
        }
        if (!probNormalized || Math.abs(sum - 1) > 0.05) { probNormalized = false; break; }
    }
    const topProbsInto = (offset: number, topK: number, out: [number, number][]): void => {
        out.length = 0;
        if (probNormalized) {
            for (let c = 0; c < C; c++) {
                const pr = logits[offset + c];
                if (out.length < topK) {
                    out.push([c, pr]);
                    if (out.length === topK) out.sort((a, b) => b[1] - a[1]);
                } else if (pr > out[topK - 1][1]) {
                    out[topK - 1] = [c, pr];
                    out.sort((a, b) => b[1] - a[1]);
                }
            }
            if (out.length && out.length < topK) out.sort((a, b) => b[1] - a[1]);
            return;
        }
        // !probNormalized：先在原始 logits 上选出 topK（避免逐类 exp 与每帧排序临时数组），仅对 topK 求概率
        for (let c = 0; c < C; c++) {
            const v = logits[offset + c];
            if (out.length < topK) {
                out.push([c, v]);
                if (out.length === topK) out.sort((a, b) => b[1] - a[1]);
            } else if (v > out[topK - 1][1]) {
                out[topK - 1] = [c, v];
                out.sort((a, b) => b[1] - a[1]);
            }
        }
        if (out.length && out.length < topK) out.sort((a, b) => b[1] - a[1]);
        const maxV = out.length ? out[0][1] : -Infinity;
        let expSum = 0;
        for (let c = 0; c < C; c++) expSum += Math.exp(logits[offset + c] - maxV);
        const denom = expSum || 1;
        for (let i = 0; i < out.length; i++) out[i][1] = Math.exp(out[i][1] - maxV) / denom;
    };
    if (mode === 'greedy') {
        // 零分配 argmax：不构造 topK 数组、不排序；仅非 blank 且非重复帧计算一次 expSum
        let prev = -1;
        const chars: OcrChar[] = [];
        let sumP = 0, logSum = 0;
        for (let t = 0; t < T; t++) {
            const offset = t * C;
            let maxIdx = 0, maxV = logits[offset] ?? -Infinity;
            for (let c = 1; c < C; c++) {
                const v = logits[offset + c];
                if (v > maxV) { maxV = v; maxIdx = c; }
            }
            if (maxIdx !== 0 && maxIdx !== prev) {
                const ch = idxToChar(maxIdx);
                if (ch !== '') {
                    let prob: number;
                    if (probNormalized) {
                        prob = maxV;
                    } else {
                        let expSum = 0;
                        for (let c = 0; c < C; c++) expSum += Math.exp(logits[offset + c] - maxV);
                        prob = 1 / (expSum || 1);
                    }
                    chars.push({ ch, t, prob }); sumP += prob; logSum += Math.log(Math.max(prob, 1e-7));
                }
            }
            prev = maxIdx;
        }
        const n = chars.length;
        return { text: chars.map(c => c.ch).join(''), score: n > 0 ? sumP / n : 0, geoScore: n > 0 ? Math.exp(logSum / n) : 0, chars };
    }
    const beamW = mode === 'beam5' ? 5 : 3;
    const topK = 8;
    type Beam = { pb: number; pnb: number; chars: OcrChar[]; pathP: number };
    let beams = new Map<string, Beam>([['', { pb: 1, pnb: 0, chars: [], pathP: 1 }]]);
    const top: [number, number][] = [];
    for (let t = 0; t < T; t++) {
        topProbsInto(t * C, topK, top);
        const next = new Map<string, Beam>();
        const getOrCreate = (key: string, baseChars: OcrChar[], pathP: number): Beam => {
            let b = next.get(key);
            if (!b) {
                b = { pb: 0, pnb: 0, chars: baseChars, pathP };
                next.set(key, b);
            } else if (pathP > b.pathP) {
                // 合并同前缀时保留最佳路径概率对应的字符序列，避免先到达的低概率路径覆盖高概率路径
                b.chars = baseChars;
                b.pathP = pathP;
            }
            return b;
        };
        for (const [prefix, val] of beams.entries()) {
            const total = val.pb + val.pnb;
            // 以码点级 lastCh 比较，避免代理对字符被 prefix[prefix.length - 1] 截断
            const lastCh = val.chars.length ? val.chars[val.chars.length - 1].ch : '';
            for (const [cIdx, pr] of top) {
                const pathP = val.pathP * pr;
                if (cIdx === 0) { getOrCreate(prefix, val.chars, pathP).pb += total * pr; continue; }
                const ch = idxToChar(cIdx);
                if (!ch) continue;
                if (ch === lastCh) {
                    getOrCreate(prefix, val.chars, pathP).pnb += val.pnb * pr;
                    getOrCreate(prefix + ch, [...val.chars, { ch, t, prob: pr }], pathP).pnb += val.pb * pr;
                } else {
                    getOrCreate(prefix + ch, [...val.chars, { ch, t, prob: pr }], pathP).pnb += total * pr;
                }
            }
        }
        const ranked = Array.from(next.entries()).sort((a, b) => (b[1].pb + b[1].pnb) - (a[1].pb + a[1].pnb)).slice(0, beamW);
        const norm = ranked.reduce((s, [, v]) => s + v.pb + v.pnb, 0) || 1;
        beams = new Map(ranked.map(([k, v]) => [k, { pb: v.pb / norm, pnb: v.pnb / norm, chars: v.chars, pathP: v.pathP / norm }]));
    }
    const [bestText, bestVal] = Array.from(beams.entries())[0] || ['', { chars: [] as OcrChar[] }];
    const n = bestVal.chars.length;
    const sumP = bestVal.chars.reduce((s, c) => s + c.prob, 0);
    const logSum = bestVal.chars.reduce((s, c) => s + Math.log(Math.max(c.prob, 1e-7)), 0);
    return { text: bestText, score: n > 0 ? sumP / n : 0, geoScore: n > 0 ? Math.exp(logSum / n) : 0, chars: bestVal.chars };
}

// ---------------------------------------------------------------------------
// 3. Stage 3 post-processing: deskew / XY-Cut / line cluster / entities
// ---------------------------------------------------------------------------
export function toHalfWidth(str: string): string {
    return str.replace(/[\uFF01-\uFF5E]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0)).replace(/\u3000/g, ' ');
}
export function isCJK(ch: string): boolean { return /[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/.test(ch); }
export function smartJoin(a: string, b: string): string {
    if (!a) return b;
    if (!b) return a;
    const last = a[a.length - 1], first = b[0];
    if (isCJK(last) && isCJK(first)) return a + b;
    if (/[\s\-/([{"'“（【《]$/.test(a) || /^[\s.,;:!?)\]}"'”），。；：！？】》]/.test(b)) return a + b;
    return a + ' ' + b;
}
export function rotatePoint(x: number, y: number, cx: number, cy: number, rad: number): Pair {
    const dx = x - cx, dy = y - cy, c = Math.cos(rad), s = Math.sin(rad);
    return [cx + dx * c - dy * s, cy + dx * s + dy * c];
}
export function estimateMedianSkew(items: OcrRecItem[]): number {
    const angles: number[] = [];
    for (const it of items) {
        if (it.rotated) continue;
        const deg = (it.angle * 180) / Math.PI;
        if (Math.abs(deg) <= 35 && it.w > it.h * 1.2) angles.push(deg);
    }
    if (!angles.length) return 0;
    angles.sort((a, b) => a - b);
    return angles[Math.floor(angles.length / 2)];
}
export function detectColumnsXYCut(items: OcrRecItem[], imgW: number, colGapRatio: number): {
    groups: OcrRecItem[][];
    dividers: number[];
    meta?: { kind: 'span' | 'column'; colIndex: number }[];
} {
    if (items.length < 4 || imgW <= 0) return { groups: [items], dividers: [] };
    const avgCharW = Math.max(8, items.reduce((s, it) => s + (it.rectW || 0) / Math.max(1, (it.text || '').length), 0) / items.length);
    const minGap = avgCharW * colGapRatio;
    const bins = Math.max(64, Math.min(400, Math.round(imgW / 3)));
    const scale = bins / imgW;
    const widths = items.map(it => it.rectW || 0).sort((a, b) => a - b);
    const medianW = widths[Math.floor(widths.length / 2)] || 1;
    const findDividers = (bodyItems: OcrRecItem[], maxCrossRatio: number, minGutterPx: number): number[] => {
        if (bodyItems.length < 4) return [];
        const bOcc = new Int32Array(bins);
        let bMin = bins, bMax = 0;
        for (const it of bodyItems) {
            const b0 = Math.max(0, Math.floor((it.rx0 || 0) * scale));
            const b1 = Math.min(bins - 1, Math.ceil((it.rx1 || 0) * scale));
            bMin = Math.min(bMin, b0); bMax = Math.max(bMax, b1);
            for (let b = b0; b <= b1; b++) bOcc[b]++;
        }
        const out: number[] = [];
        let runStart = -1;
        for (let b = bMin; b <= bMax; b++) {
            if (bOcc[b] === 0) { if (runStart === -1) runStart = b; }
            else if (runStart !== -1) {
                const gapPx = (b - runStart) / scale;
                const leftRatio = (runStart - bMin) / Math.max(1, bMax - bMin);
                const rightRatio = (bMax - b) / Math.max(1, bMax - bMin);
                if (gapPx >= Math.max(minGap, minGutterPx) && leftRatio > 0.18 && rightRatio > 0.18) {
                    const splitX = ((runStart + b) * 0.5) / scale;
                    const crossRatio = items.filter(it => (it.rx0 || 0) < splitX - 4 && (it.rx1 || 0) > splitX + 4).length / Math.max(1, items.length);
                    if (crossRatio <= maxCrossRatio && bodyItems.filter(it => (it.rcx || 0) < splitX).length >= 3 && bodyItems.filter(it => (it.rcx || 0) >= splitX).length >= 3) {
                        out.push(splitX);
                    }
                }
                runStart = -1;
            }
        }
        return out;
    };
    // 贴合真实双栏排版：沟槽下限取平均字宽×colGapRatio 与图宽 3% 的较大值（4–6% 真实沟槽可检出）
    const minGutter = Math.max(minGap, imgW * 0.03);
    let dividers = findDividers(items.filter(it => (it.rectW || 0) < imgW * 0.58), 0.3, minGutter);
    if (!dividers.length) {
        // 兜底重检要求更宽沟槽与更低跨栏占比，避免表格/票据被误判为多栏
        dividers = findDividers(items.filter(it => (it.rectW || 0) < Math.min(imgW * 0.58, medianW * 1.4)), 0.2, Math.max(minGap * 2, imgW * 0.045));
    }
    if (!dividers.length) return { groups: [items], dividers: [] };
    // 非表格/票据防误判：多列短格或大量“同行多短格”行视为表格，不做分栏重排
    const isTableLike = (): boolean => {
        const shortRatio = items.filter(it => (it.rectW || 0) < imgW * 0.16).length / items.length;
        if (dividers.length >= 2 && shortRatio > 0.5) return true;
        // 栏宽严重失衡（如“左品名右金额”发票，右金额栏极窄）视为票据/键值排版而非双栏正文
        if (dividers.length === 1) {
            const col0W = dividers[0] - Math.min(...items.map(it => it.rx0 ?? 0));
            const col1W = Math.max(...items.map(it => it.rx1 ?? 0)) - dividers[0];
            const maxW = Math.max(col0W, col1W);
            if (maxW > 0 && Math.min(col0W, col1W) / maxW < 0.4) return true;
        }
        const sorted = items.slice().sort((a, b) => (a.ry0 || 0) - (b.ry0 || 0));
        const rows: OcrRecItem[][] = [];
        let cur: OcrRecItem[] = [];
        let curY0 = 0, curY1 = 0;
        for (const it of sorted) {
            const y0 = it.ry0 || 0, y1 = it.ry1 || 0;
            const overlap = Math.min(y1, curY1) - Math.max(y0, curY0);
            const minH = Math.max(1, Math.min(y1 - y0, curY1 - curY0));
            if (cur.length && overlap / minH >= 0.45) {
                cur.push(it); curY0 = Math.min(curY0, y0); curY1 = Math.max(curY1, y1);
            } else {
                if (cur.length) rows.push(cur);
                cur = [it]; curY0 = y0; curY1 = y1;
            }
        }
        if (cur.length) rows.push(cur);
        const colSpan = imgW / (dividers.length + 1);
        let multiRows = 0, multiShortRows = 0;
        for (const row of rows) {
            if (row.length < 2) continue;
            multiRows++;
            if (row.every(it => (it.rectW || 0) < colSpan * 0.55)) multiShortRows++;
        }
        const avgChars = items.reduce((s, it) => s + (it.text || '').length, 0) / items.length;
        if (multiShortRows >= 3 && avgChars <= 14) return true;
        return multiRows >= 3 && multiShortRows / Math.max(1, multiRows) > 0.6;
    };
    if (isTableLike()) return { groups: [items], dividers: [] };

    // Y→X 两层 XY-Cut：通栏标题/页脚作为横向分隔块，仅在其间区段内做竖切并保持原始阅读顺序
    const isSpan = (it: OcrRecItem): boolean =>
        dividers.some(dx => (it.rx0 || 0) < dx - 4 && (it.rx1 || 0) > dx + 4);
    const spanItems = items.filter(isSpan).sort((a, b) => (a.ry0 || 0) - (b.ry0 || 0));
    const spanBlocks: { items: OcrRecItem[]; y0: number; y1: number; center: number }[] = [];
    for (const it of spanItems) {
        const y0 = it.ry0 || 0, y1 = it.ry1 || 0;
        const last = spanBlocks[spanBlocks.length - 1];
        if (last && y0 <= last.y1 + 2) {
            last.items.push(it);
            last.y1 = Math.max(last.y1, y1);
        } else {
            spanBlocks.push({ items: [it], y0, y1, center: (y0 + y1) * 0.5 });
        }
    }
    spanBlocks.forEach(b => { b.center = (b.y0 + b.y1) * 0.5; });
    const nonSpan = items.filter(it => !isSpan(it));
    const segs: OcrRecItem[][] = Array.from({ length: spanBlocks.length + 1 }, () => []);
    for (const it of nonSpan) {
        const cy = it.rcy ?? ((it.ry0 || 0) + (it.ry1 || 0)) * 0.5;
        let k = 0;
        for (const b of spanBlocks) if (b.center < cy) k++;
        segs[k].push(it);
    }
    const groups: OcrRecItem[][] = [];
    const meta: { kind: 'span' | 'column'; colIndex: number }[] = [];
    for (let k = 0; k <= spanBlocks.length; k++) {
        const seg = segs[k];
        if (seg.length) {
            const cols: OcrRecItem[][] = Array.from({ length: dividers.length + 1 }, () => []);
            for (const it of seg) {
                let ci = 0;
                const cx = it.rcx ?? ((it.rx0 || 0) + (it.rx1 || 0)) * 0.5;
                while (ci < dividers.length && cx >= dividers[ci]) ci++;
                cols[ci].push(it);
            }
            cols.forEach((col, ci) => {
                if (!col.length) return;
                groups.push(col);
                meta.push({ kind: 'column', colIndex: ci });
            });
        }
        if (k < spanBlocks.length) {
            groups.push(spanBlocks[k].items);
            meta.push({ kind: 'span', colIndex: -1 });
        }
    }
    if (!groups.length) return { groups: [items], dividers: [] };
    return { groups, dividers, meta };
}

export function clusterIntoLines(items: OcrRecItem[], lineOverlapThresh: number): { items: OcrRecItem[]; y0: number; y1: number; avgH: number }[] {
    const sorted = items.slice().sort((a, b) => (a.rcy || 0) - (b.rcy || 0));
    const lines: { items: OcrRecItem[]; y0: number; y1: number; avgH: number }[] = [];
    for (const it of sorted) {
        let bestLine: typeof lines[number] | null = null, bestOverlap = 0;
        for (const ln of lines) {
            const overlap = Math.min(it.ry1 || 0, ln.y1) - Math.max(it.ry0 || 0, ln.y0);
            const minH = Math.max(1, Math.min(it.rectH || 1, ln.avgH));
            const ratio = overlap / minH;
            if (ratio >= lineOverlapThresh && ratio > bestOverlap) { bestOverlap = ratio; bestLine = ln; }
        }
        if (bestLine) {
            bestLine.items.push(it);
            bestLine.y0 = Math.min(bestLine.y0, it.ry0 || 0);
            bestLine.y1 = Math.max(bestLine.y1, it.ry1 || 0);
            bestLine.avgH = bestLine.items.reduce((s, x) => s + (x.rectH || 0), 0) / bestLine.items.length;
        } else lines.push({ items: [it], y0: it.ry0 || 0, y1: it.ry1 || 0, avgH: it.rectH || 1 });
    }
    lines.sort((a, b) => a.y0 - b.y0);
    for (const ln of lines) ln.items.sort((a, b) => (a.rx0 || 0) - (b.rx0 || 0));
    return lines;
}

export function extractEntities(text: string): { entities: OcrEntity[]; redacted: string } {
    const rules: { type: string; regex: RegExp }[] = [
        { type: 'URL', regex: /https?:\/\/[^\s，。；;]+/gi },
        { type: 'EMAIL', regex: /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g },
        { type: 'DATE', regex: /\b\d{4}[-/.]\d{2}[-/.]\d{2}\b/g },
        // 同时兼容千分位与不带千分位的大额数字，避免 ¥1060.00 被截断成 ¥106
        { type: 'AMOUNT', regex: /[¥￥$]\s?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?/g },
        { type: 'PHONE', regex: /(?:\+?\d{2,3}[-\s]?)?\d{3}[-\s]?\d{3,4}[-\s]?\d{3,4}/g },
        { type: 'SERIAL', regex: /\b(?:NO\.?\s?)?[A-Z0-9]{2,}-\d{3,}(?:-[A-Z0-9]+)?\b/g }
    ];
    const isDateLike = (val: string): boolean => /^\d{4}[-/.]\d{1,2}[-/.]\d{1,2}$/.test(val);
    const isLikelyPhone = (val: string): boolean => {
        if (isDateLike(val)) return false;
        const digits = val.replace(/\D/g, '');
        // 排除过短短号 / 超长校验码（身份证、银行卡、发票校验码等）
        if (digits.length < 7 || digits.length > 13) return false;
        if (/^\d{5,6}$/.test(digits)) return false;
        return true;
    };
    const entities: OcrEntity[] = [];
    const seen = new Set<string>();
    const spans: { start: number; end: number; tag: string }[] = [];
    let idx = 1;
    for (const r of rules) {
        r.regex.lastIndex = 0;
        for (const m of text.matchAll(r.regex)) {
            const raw = m[0];
            const val = raw.trim();
            if (val.length < 4 || seen.has(val)) continue;
            if (r.type === 'PHONE' && !isLikelyPhone(val)) continue;
            if (r.type === 'DATE' && !isDateLike(val)) continue;
            const lead = raw.length - raw.trimStart().length;
            const start = (m.index ?? 0) + lead;
            const end = start + val.length;
            // 按原文本区间去重：已落入前序匹配（通常为更长值）的区间直接跳过，防止短值子串误伤长值
            if (spans.some(s => start < s.end && end > s.start)) continue;
            seen.add(val);
            const tag = `[${r.type}_${idx++}]`;
            entities.push({ type: r.type, value: val, tag });
            spans.push({ start, end, tag });
        }
    }
    // 从后往前按区间替换，避免 split/join 破坏已生成的 [TYPE_N] 标签或短值误伤长值
    let redacted = text;
    for (const s of spans.slice().sort((a, b) => b.start - a.start)) {
        redacted = redacted.slice(0, s.start) + s.tag + redacted.slice(s.end);
    }
    return { entities, redacted };
}

export function clusterCoords1D(vals: number[], tol = 8): number[] {
    if (!vals.length) return [];
    const sorted = vals.slice().sort((a, b) => a - b);
    const groups: number[][] = [[sorted[0]]];
    for (let i = 1; i < sorted.length; i++) {
        const last = groups[groups.length - 1];
        if (sorted[i] - last[last.length - 1] <= tol) last.push(sorted[i]);
        else groups.push([sorted[i]]);
    }
    return groups.map(g => g.reduce((a, b) => a + b, 0) / g.length);
}

interface RawLineRun { pos: number; start: number; end: number; }

/** 将同方向游程按位置聚类为线条坐标，并把同一线条上重叠/邻近的区间合并为带起止端点的线段 */
function clusterLineRuns(raw: RawLineRun[], posTol: number, joinTol: number): { positions: number[]; segments: RawLineRun[] } {
    if (!raw.length) return { positions: [], segments: [] };
    const sorted = raw.slice().sort((a, b) => a.pos - b.pos || a.start - b.start);
    const groups: RawLineRun[][] = [];
    let cur: RawLineRun[] = [sorted[0]];
    for (let i = 1; i < sorted.length; i++) {
        // 与相邻游程比较，避免容差链式漂移把多条细线并成一条
        if (sorted[i].pos - sorted[i - 1].pos > posTol) { groups.push(cur); cur = []; }
        cur.push(sorted[i]);
    }
    groups.push(cur);
    const positions: number[] = [];
    const segments: RawLineRun[] = [];
    for (const g of groups) {
        let wSum = 0, pSum = 0;
        for (const r of g) { const w = r.end - r.start + 1; wSum += w; pSum += r.pos * w; }
        const pos = pSum / Math.max(1, wSum);
        positions.push(pos);
        const ivs = g.map(r => [r.start, r.end] as [number, number]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
        let [cs, ce] = ivs[0];
        for (let i = 1; i < ivs.length; i++) {
            const [s, e] = ivs[i];
            if (s <= ce + 1 + joinTol) { if (e > ce) ce = e; }
            else { segments.push({ pos, start: cs, end: ce }); cs = s; ce = e; }
        }
        segments.push({ pos, start: cs, end: ce });
    }
    return { positions, segments };
}

function nearAnyValue(v: number, sorted: number[], tol: number): boolean {
    for (let i = 0; i < sorted.length; i++) if (Math.abs(sorted[i] - v) <= tol) return true;
    return false;
}

/**
 * 游程形态学线检测：暗像素掩码上提取全部横/竖游程并聚类为带起止端点的线段。
 * 支持 1px 浅灰细线（亮度 238~251）与分段竖线（简历表单内部竖线被通栏标题打断），
 * 并用“端点落在正交线条上 / 长度占比”校验剔除文字笔画造成的伪线段。
 */
export function detectTableGridLinesPixels(
    rgba: Uint8ClampedArray, origW: number, origH: number, maxDim = 960, skewDeg = 0
): TableGridLines {
    const scale = Math.min(1, maxDim / Math.max(origW, origH));
    const sw = Math.max(2, Math.round(origW * scale)), sh = Math.max(2, Math.round(origH * scale));
    // 原图缩略亮度：区域最小亮度下采样保留 1px 浅灰细边框；小倾角时沿纠偏方向采样
    const lumMap = new Float32Array(sw * sh);
    const useSkew = Math.abs(skewDeg) > 0.3 && Math.abs(skewDeg) < 12;
    if (useSkew) {
        const rad = (skewDeg * Math.PI) / 180;
        const cos = Math.cos(rad), sin = Math.sin(rad);
        const ox = origW * 0.5, oy = origH * 0.5;
        const half = 0.5 / scale;
        const offsets: [number, number][] = [[0, 0], [half, 0], [-half, 0], [0, half], [0, -half]];
        for (let y = 0; y < sh; y++) {
            for (let x = 0; x < sw; x++) {
                const u = (x + 0.5) / scale - ox, v = (y + 0.5) / scale - oy;
                let lo = 255;
                for (const [dx, dy] of offsets) {
                    const rx = Math.round(ox + u * cos - v * sin + dx * cos - dy * sin);
                    const ry = Math.round(oy + u * sin + v * cos + dx * sin + dy * cos);
                    const sx = rx < 0 ? 0 : (rx >= origW ? origW - 1 : rx);
                    const sy = ry < 0 ? 0 : (ry >= origH ? origH - 1 : ry);
                    const i = (sy * origW + sx) * 4;
                    const lum = 0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2];
                    if (lum < lo) lo = lum;
                }
                lumMap[y * sw + x] = lo;
            }
        }
    } else {
        for (let y = 0; y < sh; y++) {
            const sy0 = Math.min(origH - 1, Math.floor(y / scale));
            const sy1 = Math.min(origH, Math.max(sy0 + 1, Math.floor((y + 1) / scale)));
            for (let x = 0; x < sw; x++) {
                const sx0 = Math.min(origW - 1, Math.floor(x / scale));
                const sx1 = Math.min(origW, Math.max(sx0 + 1, Math.floor((x + 1) / scale)));
                let lo = 255;
                for (let yy = sy0; yy < sy1; yy++) {
                    const row = yy * origW;
                    for (let xx = sx0; xx < sx1; xx++) {
                        const i = (row + xx) * 4;
                        const lum = 0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2];
                        if (lum < lo) lo = lum;
                    }
                }
                lumMap[y * sw + x] = lo;
            }
        }
    }
    // 暗像素掩码：强暗像素直接入掩码；浅灰像素按正交方向单侧邻域对比（不含中心）判定，
    // 既能稳定检出亮度 238~251 的 1px 细线，也能识别白色→灰色标题带的分界行
    const dark = new Uint8Array(sw * sh);
    for (let y = 0; y < sh; y++) {
        const row = y * sw;
        for (let x = 0; x < sw; x++) {
            const lum = lumMap[row + x];
            if (lum < 175) { dark[row + x] = 1; continue; }
            if (lum >= 252) continue;
            let up = 0, dn = 0, lf = 0, rt = 0, upN = 0, dnN = 0, lfN = 0, rtN = 0;
            for (let d = 1; d <= 3; d++) {
                if (y - d >= 0) { up += lumMap[(y - d) * sw + x]; upN++; }
                if (y + d < sh) { dn += lumMap[(y + d) * sw + x]; dnN++; }
                if (x - d >= 0) { lf += lumMap[row + x - d]; lfN++; }
                if (x + d < sw) { rt += lumMap[row + x + d]; rtN++; }
            }
            const hc = Math.max(upN ? up / upN : 255, dnN ? dn / dnN : 255) - lum;
            const vc = Math.max(lfN ? lf / lfN : 255, rtN ? rt / rtN : 255) - lum;
            if (hc > 6 || vc > 6) dark[row + x] = 1;
        }
    }
    // 填充横线与竖线交叉处被邻域对比抵消的 ≤2px 断点，避免交叉点斩断长游程
    const src = dark.slice();
    for (let y = 0; y < sh; y++) {
        const row = y * sw;
        for (let x = 2; x < sw - 2; x++) {
            if (src[row + x]) continue;
            if (src[row + x - 1] && src[row + x + 1]) dark[row + x] = 1;
            else if (src[row + x - 2] && src[row + x - 1] && src[row + x + 1] && src[row + x + 2]) dark[row + x] = 1;
        }
    }
    for (let x = 0; x < sw; x++) {
        for (let y = 2; y < sh - 2; y++) {
            if (src[y * sw + x]) continue;
            if (src[(y - 1) * sw + x] && src[(y + 1) * sw + x]) dark[y * sw + x] = 1;
            else if (src[(y - 2) * sw + x] && src[(y - 1) * sw + x] && src[(y + 1) * sw + x] && src[(y + 2) * sw + x]) dark[y * sw + x] = 1;
        }
    }

    // 线条最大厚度（下采样坐标）：实心深色表头/图片色块厚度远大于此值，避免被逐行扫成密集网格线
    const maxLineThick = Math.max(4, Math.round(8 * scale));
    const thicknessV = (x: number, y: number): number => {
        let t = 1;
        for (let yy = y - 1; yy >= 0 && dark[yy * sw + x]; yy--) t++;
        for (let yy = y + 1; yy < sh && dark[yy * sw + x]; yy++) t++;
        return t;
    };
    const thicknessH = (x: number, y: number): number => {
        let t = 1;
        for (let xx = x - 1; xx >= 0 && dark[y * sw + xx]; xx--) t++;
        for (let xx = x + 1; xx < sw && dark[y * sw + xx]; xx++) t++;
        return t;
    };
    const minHRun = Math.max(24, Math.round(sw * 0.04));
    const minVRun = Math.max(12, Math.round(sh * 0.02));
    // 逐行/逐列扫描全部游程（而非仅最长一条）；厚度采样取最小值，避免采样点落在正交线交叉处误杀分段线
    const hRaw: RawLineRun[] = [];
    for (let y = 0; y < sh; y++) {
        const row = y * sw;
        let x = 0;
        while (x < sw) {
            if (!dark[row + x]) { x++; continue; }
            const start = x;
            while (x < sw && dark[row + x]) x++;
            const end = x - 1;
            if (end - start + 1 < minHRun) continue;
            let minThick = Infinity;
            for (let k = 0; k < 5; k++) {
                const t = thicknessV(Math.round(start + (end - start) * k / 4), y);
                if (t < minThick) minThick = t;
            }
            if (minThick <= maxLineThick) hRaw.push({ pos: y, start, end });
        }
    }
    const vRaw: RawLineRun[] = [];
    for (let x = 0; x < sw; x++) {
        let y = 0;
        while (y < sh) {
            if (!dark[y * sw + x]) { y++; continue; }
            const start = y;
            while (y < sh && dark[y * sw + x]) y++;
            const end = y - 1;
            if (end - start + 1 < minVRun) continue;
            let minThick = Infinity;
            for (let k = 0; k < 5; k++) {
                const t = thicknessH(x, Math.round(start + (end - start) * k / 4));
                if (t < minThick) minThick = t;
            }
            if (minThick <= maxLineThick) vRaw.push({ pos: x, start, end });
        }
    }
    const posTol = Math.max(2, Math.round(3 * scale));
    const joinTol = Math.max(2, Math.round(4 * scale));
    const hCl = clusterLineRuns(hRaw, posTol, joinTol);
    const vCl = clusterLineRuns(vRaw, posTol, joinTol);
    const snapTol = Math.max(2, Math.round(4 * scale));
    // 竖线校验：两端都必须落在强横线（≥ 图宽 15%）上，剔除标题/正文的竖笔画
    const strongHPos: number[] = [];
    for (const s of hCl.segments) {
        if (s.end - s.start + 1 >= Math.max(sw * 0.15, 30) && !strongHPos.some(p => Math.abs(p - s.pos) < 1e-6)) strongHPos.push(s.pos);
    }
    const vValid = vCl.segments.filter(s => nearAnyValue(s.start, strongHPos, snapTol) && nearAnyValue(s.end, strongHPos, snapTol));
    const vValidPos: number[] = [];
    for (const s of vValid) if (!vValidPos.some(p => Math.abs(p - s.pos) < 1e-6)) vValidPos.push(s.pos);
    const frameW = vValidPos.length >= 2 ? Math.max(...vValidPos) - Math.min(...vValidPos) : sw;
    // 横线校验：两端都落在有效竖线上，或长度 ≥ 表格宽度 25%，剔除文字横笔画
    const hValid = hCl.segments.filter(s =>
        (nearAnyValue(s.start, vValidPos, snapTol) && nearAnyValue(s.end, vValidPos, snapTol))
        || (s.end - s.start + 1) >= frameW * 0.25);
    const hValidPos: number[] = [];
    for (const s of hValid) if (!hValidPos.some(p => Math.abs(p - s.pos) < 1e-6)) hValidPos.push(s.pos);
    // 严格校验失败时回退为未校验的原始线段，保持旧版宽松行为（交由无线表兜底）
    const useValid = hValidPos.length >= 3 && vValidPos.length >= 3;
    const hSegs = useValid ? hValid : hCl.segments;
    const vSegs = useValid ? vValid : vCl.segments;
    const toOrig = (s: RawLineRun): GridLineSegment => ({
        pos: s.pos / scale,
        start: s.start / scale,
        end: (s.end + 1) / scale
    });
    const hSegments = hSegs.map(toOrig);
    const vSegments = vSegs.map(toOrig);
    const uniqSorted = (vals: number[]): number[] => {
        const sorted = vals.slice().sort((a, b) => a - b);
        const out: number[] = [];
        for (const v of sorted) if (!out.length || v - out[out.length - 1] > 1e-6) out.push(v);
        return out;
    };
    return {
        hLines: uniqSorted(hSegments.map(s => s.pos)),
        vLines: uniqSorted(vSegments.map(s => s.pos)),
        hSegments,
        vSegments
    };
}

/** 单元格文字整理：折叠 CJK 字符之间的空白（如换行标签“所学专业”+“课 程”→“所学专业课程”） */
function normalizeCellText(text: string): string {
    return text.replace(/([\u4e00-\u9fff])[\s\u3000]+(?=[\u4e00-\u9fff])/g, '$1').trim();
}

/** 单元格背景采样：取区域内出现次数最多的颜色；近白色返回 undefined（交给表格主题） */
function sampleCellBg(
    rgba: Uint8ClampedArray, sw: number, sh: number, x0: number, y0: number, x1: number, y1: number
): string | undefined {
    const ix0 = Math.max(0, Math.floor(x0 + 1)), iy0 = Math.max(0, Math.floor(y0 + 1));
    const ix1 = Math.min(sw - 1, Math.ceil(x1 - 2)), iy1 = Math.min(sh - 1, Math.ceil(y1 - 2));
    if (ix1 - ix0 < 2 || iy1 - iy0 < 2) return undefined;
    const area = (ix1 - ix0 + 1) * (iy1 - iy0 + 1);
    const step = Math.max(1, Math.floor(Math.sqrt(area / 600)));
    const counts = new Map<number, number>();
    let best = -1, bestN = 0;
    for (let y = iy0; y <= iy1; y += step) {
        for (let x = ix0; x <= ix1; x += step) {
            const i = (y * sw + x) * 4;
            // 5bit/通道量化，容忍压缩噪点
            const key = ((rgba[i] >> 3) << 10) | ((rgba[i + 1] >> 3) << 5) | (rgba[i + 2] >> 3);
            const n = (counts.get(key) || 0) + 1;
            counts.set(key, n);
            if (n > bestN) { bestN = n; best = key; }
        }
    }
    if (best < 0) return undefined;
    // 二次采样取胜出桶的真实均值色，避免量化中心偏亮
    let r = 0, g = 0, b = 0, n = 0;
    for (let y = iy0; y <= iy1; y += step) {
        for (let x = ix0; x <= ix1; x += step) {
            const i = (y * sw + x) * 4;
            const key = ((rgba[i] >> 3) << 10) | ((rgba[i + 1] >> 3) << 5) | (rgba[i + 2] >> 3);
            if (key !== best) continue;
            r += rgba[i]; g += rgba[i + 1]; b += rgba[i + 2]; n++;
        }
    }
    if (!n) return undefined;
    r /= n; g /= n; b /= n;
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    return lum >= 249 ? undefined : rgbToHex(r, g, b);
}

/** 表头行推断：首行通栏标题 / 首行底色明显深于其余行 / 首行字高显著大于数据行，才视为表头（不再硬编码 1） */
function inferTableHeaderRows(
    matrix: OcrTableCell[][], nRows: number, nCols: number, rowYs: number[], items: OcrRecItem[]
): number {
    if (nRows < 2) return 0;
    // 1) 首行为通栏标题（单个跨全表单元格）
    const visible0 = matrix[0].filter(c => !c.hidden);
    if (nCols >= 2 && visible0.length === 1 && (visible0[0].colSpan || 1) >= nCols && visible0[0].text) return 1;
    // 2) 首行底色明显深于其余行（未采样到底色按白色 255 计）
    const rowLum = (ri: number): number | null => {
        const lums: number[] = [];
        for (let c = 0; c < nCols; c++) {
            const cell = matrix[ri][c];
            if (cell.hidden) continue;
            const m = cell.bgColor ? /^#([0-9a-fA-F]{2})([0-9a-fA-F]{2})([0-9a-fA-F]{2})$/.exec(cell.bgColor) : null;
            lums.push(m ? 0.299 * parseInt(m[1], 16) + 0.587 * parseInt(m[2], 16) + 0.114 * parseInt(m[3], 16) : 255);
        }
        if (!lums.length) return null;
        lums.sort((a, b) => a - b);
        return lums[Math.floor(lums.length / 2)];
    };
    const firstLum = rowLum(0);
    const restLums: number[] = [];
    for (let r = 1; r < nRows; r++) { const l = rowLum(r); if (l !== null) restLums.push(l); }
    if (firstLum !== null && restLums.length) {
        restLums.sort((a, b) => a - b);
        if (restLums[Math.floor(restLums.length / 2)] - firstLum >= 12) return 1;
    }
    // 3) 首行字高显著大于其余数据行
    const bandOf = (bands: number[], v: number): number => {
        for (let i = 0; i < bands.length - 1; i++) if (v >= bands[i] && v <= bands[i + 1]) return i;
        return -1;
    };
    const heights: number[][] = Array.from({ length: nRows }, () => []);
    for (const it of items) {
        const r = bandOf(rowYs, it.rcy ?? 0);
        const h = it.rectH ?? it.h ?? 0;
        if (r >= 0 && h > 0) heights[r].push(h);
    }
    const med = (a: number[]): number => {
        if (!a.length) return 0;
        const s = a.slice().sort((x, y) => x - y);
        return s[Math.floor(s.length / 2)];
    };
    const h0 = med(heights[0]);
    const rest: number[] = [];
    for (let r = 1; r < nRows; r++) rest.push(...heights[r]);
    const hRest = med(rest);
    return h0 > 0 && hRest > 0 && h0 >= hRest * 1.18 ? 1 : 0;
}

function finalizeTable(
    method: OcrTableResult['method'], nRows: number, nCols: number, rowYs: number[], colXs: number[],
    matrix: OcrTableCell[][], filledCount: number, headerRows: number,
    hSegments?: GridLineSegment[], vSegments?: GridLineSegment[]
): OcrTableResult {
    const csvText = '\uFEFF' + matrix.map(row =>
        row.map(c => `"${(c.hidden ? '' : c.text).replace(/"/g, '""')}"`).join(',')).join('\n');
    const mdRows: string[] = [];
    matrix.forEach((row, ri) => {
        const vals = row.map(c => (c.hidden ? '' : c.text).replace(/\|/g, '\\|'));
        mdRows.push(`| ${vals.join(' | ')} |`);
        if (ri === 0) mdRows.push(`| ${vals.map(() => '---').join(' | ')} |`);
    });
    return {
        method, nRows, nCols, rowYs, colXs, matrix, csvText, mdTable: mdRows.join('\n'), filledCount,
        headerRows, hSegments, vSegments
    };
}

/** 有线表：由带端点的横竖线段构建网格，并用并查集合并缺失分隔线的相邻格（还原 colSpan/rowSpan 与空网格） */
function buildBorderedTable(
    rgba: Uint8ClampedArray | undefined, origW: number, origH: number, items: OcrRecItem[], lines: TableGridLines
): OcrTableResult | null {
    const rowYs = lines.hLines.slice().sort((a, b) => a - b);
    const colXs = lines.vLines.slice().sort((a, b) => a - b);
    const nRows = rowYs.length - 1, nCols = colXs.length - 1;
    if (nRows < 1 || nCols < 1) return null;
    const posTol = Math.max(2, Math.min(8, Math.round(Math.min(origW, origH) * 0.008)));
    const coverTol = Math.max(3, Math.min(12, Math.round(Math.min(origW, origH) * 0.012)));
    // 线段按所在坐标归组，避免逐格重复扫描全部线段
    const groupByPos = (bands: number[], segs: GridLineSegment[]): GridLineSegment[][] => {
        const groups: GridLineSegment[][] = Array.from({ length: bands.length }, () => []);
        for (const s of segs) {
            let best = -1, bestD = Infinity;
            for (let i = 0; i < bands.length; i++) {
                const d = Math.abs(bands[i] - s.pos);
                if (d < bestD) { bestD = d; best = i; }
            }
            if (best >= 0 && bestD <= posTol) groups[best].push(s);
        }
        return groups;
    };
    const hByRow = groupByPos(rowYs, lines.hSegments);
    const vByCol = groupByPos(colXs, lines.vSegments);
    // 某条横/竖分隔线是否完整覆盖对应基本格边界
    const hasH = (ri: number, ci: number): boolean => {
        const x0 = colXs[ci], x1 = colXs[ci + 1];
        return hByRow[ri].some(s => s.start <= x0 + coverTol && s.end >= x1 - coverTol);
    };
    const hasV = (ci: number, ri: number): boolean => {
        const y0 = rowYs[ri], y1 = rowYs[ri + 1];
        return vByCol[ci].some(s => s.start <= y0 + coverTol && s.end >= y1 - coverTol);
    };
    // 并查集：相邻基本格之间没有分隔线段 → 合并为同一真实单元格
    const total = nRows * nCols;
    const parent = new Int32Array(total);
    for (let i = 0; i < total; i++) parent[i] = i;
    const find = (a: number): number => {
        let r = a;
        while (parent[r] !== r) r = parent[r];
        while (parent[a] !== r) { const next = parent[a]; parent[a] = r; a = next; }
        return r;
    };
    const union = (a: number, b: number): void => {
        const ra = find(a), rb = find(b);
        if (ra !== rb) parent[rb] = ra;
    };
    for (let r = 0; r < nRows; r++) {
        for (let c = 0; c < nCols; c++) {
            const id = r * nCols + c;
            if (c + 1 < nCols && !hasV(c + 1, r)) union(id, id + 1);
            if (r + 1 < nRows && !hasH(r + 1, c)) union(id, id + nCols);
        }
    }
    // OCR 项按中心点落入的基本格归组（合并格内文字随后按锚点矩形聚合）
    const cellItems: OcrRecItem[][] = Array.from({ length: total }, () => []);
    const bandIndex = (bands: number[], v: number): number => {
        let lo = 0, hi = bands.length - 2;
        while (lo <= hi) {
            const mid = (lo + hi) >> 1;
            if (v < bands[mid]) hi = mid - 1;
            else if (v > bands[mid + 1]) lo = mid + 1;
            else return mid;
        }
        return -1;
    };
    for (const it of items) {
        const cx = it.rcx ?? 0, cy = it.rcy ?? 0;
        const r = bandIndex(rowYs, cy), c = bandIndex(colXs, cx);
        if (r >= 0 && c >= 0) cellItems[r * nCols + c].push(it);
    }
    interface Comp { root: number; r0: number; c0: number; r1: number; c1: number; count: number; }
    const compMap = new Map<number, Comp>();
    for (let r = 0; r < nRows; r++) {
        for (let c = 0; c < nCols; c++) {
            const root = find(r * nCols + c);
            const cp = compMap.get(root);
            if (!cp) compMap.set(root, { root, r0: r, c0: c, r1: r, c1: c, count: 1 });
            else {
                cp.r0 = Math.min(cp.r0, r); cp.c0 = Math.min(cp.c0, c);
                cp.r1 = Math.max(cp.r1, r); cp.c1 = Math.max(cp.c1, c);
                cp.count++;
            }
        }
    }
    const matrix: OcrTableCell[][] = Array.from({ length: nRows }, (_, ri) =>
        Array.from({ length: nCols }, (_, ci) => ({
            text: '', origIdx: -1, row: ri, col: ci, rowSpan: 1, colSpan: 1, hidden: false
        })));
    let filledCount = 0;
    const setAnchor = (r0: number, c0: number, r1: number, c1: number, list: OcrRecItem[]): void => {
        list.sort((a, b) => (a.ry0 || 0) - (b.ry0 || 0) || (a.rx0 || 0) - (b.rx0 || 0));
        const text = normalizeCellText(list.reduce((acc, x) => smartJoin(acc, x.normText || ''), ''));
        if (text) filledCount++;
        const bg = rgba ? sampleCellBg(rgba, origW, origH, colXs[c0], rowYs[r0], colXs[c1 + 1], rowYs[r1 + 1]) : undefined;
        const anchor = matrix[r0][c0];
        anchor.text = text;
        anchor.origIdx = list.length ? (list[0].origIdx ?? -1) : -1;
        anchor.rowSpan = r1 - r0 + 1;
        anchor.colSpan = c1 - c0 + 1;
        anchor.hidden = false;
        anchor.bgColor = bg;
        anchor.anchorRow = undefined;
        anchor.anchorCol = undefined;
        for (let rr = r0; rr <= r1; rr++) {
            for (let cc = c0; cc <= c1; cc++) {
                if (rr === r0 && cc === c0) continue;
                const covered = matrix[rr][cc];
                covered.text = '';
                covered.origIdx = -1;
                covered.rowSpan = 1;
                covered.colSpan = 1;
                covered.hidden = true;
                covered.anchorRow = r0;
                covered.anchorCol = c0;
                covered.bgColor = bg;
            }
        }
    };
    const comps = Array.from(compMap.values()).sort((a, b) => a.r0 - b.r0 || a.c0 - b.c0);
    for (const cp of comps) {
        const rows = cp.r1 - cp.r0 + 1, cols = cp.c1 - cp.c0 + 1;
        if (cp.count !== rows * cols) {
            // 非矩形合并区（L 形等无法用 rowSpan/colSpan 表达）：拆回基本格，保证结构合法
            for (let rr = cp.r0; rr <= cp.r1; rr++) {
                for (let cc = cp.c0; cc <= cp.c1; cc++) {
                    if (find(rr * nCols + cc) !== cp.root) continue;
                    setAnchor(rr, cc, rr, cc, cellItems[rr * nCols + cc].slice());
                }
            }
            continue;
        }
        const compCells: { r: number; c: number; items: OcrRecItem[] }[] = [];
        for (let rr = cp.r0; rr <= cp.r1; rr++) {
            for (let cc = cp.c0; cc <= cp.c1; cc++) {
                const list = cellItems[rr * nCols + cc];
                if (list.length) compCells.push({ r: rr, c: cc, items: list });
            }
        }
        // 兼容旧行为：整行合并但两段文字分置左右两端（页脚/合计行）时，按文字位置在最后一列切分
        if (cp.r0 === cp.r1 && cols >= 4 && compCells.length === 2
            && compCells[0].c <= cp.c0 + 1 && compCells[1].c === cp.c1) {
            setAnchor(cp.r0, cp.c0, cp.r1, cp.c1 - 1, compCells[0].items.slice());
            setAnchor(cp.r0, cp.c1, cp.r1, cp.c1, compCells[1].items.slice());
        } else {
            setAnchor(cp.r0, cp.c0, cp.r1, cp.c1, compCells.flatMap(x => x.items));
        }
    }
    if (filledCount < 4) return null;
    const headerRows = inferTableHeaderRows(matrix, nRows, nCols, rowYs, items);
    return finalizeTable('bordered', nRows, nCols, rowYs, colXs, matrix, filledCount, headerRows, lines.hSegments, lines.vSegments);
}

/** 无线表：对一段连续多格行带做列投影谷值切列，生成单个表格结果 */
function buildBorderlessBand(
    origW: number, rows: { items: OcrRecItem[]; y0: number; y1: number }[], items: OcrRecItem[]
): OcrTableResult | null {
    if (rows.length < 3) return null;
    const tableItems = rows.flatMap(r => r.items);
    const bins = 200, scale = bins / origW;
    const occ = new Int32Array(bins);
    for (const it of tableItems) {
        const b0 = Math.max(0, Math.floor((it.rx0 || 0) * scale));
        const b1 = Math.min(bins - 1, Math.ceil((it.rx1 || 0) * scale));
        for (let b = b0; b <= b1; b++) occ[b]++;
    }
    const cuts: number[] = [];
    let start = -1;
    for (let b = 0; b < bins; b++) {
        if (occ[b] === 0) { if (start === -1) start = b; }
        else if (start !== -1) {
            // 忽略首尾页边空白，仅内部谷值作为列分隔
            if (start > 0 && b < bins && b - start >= 3) cuts.push(((start + b) * 0.5) / scale);
            start = -1;
        }
    }
    if (cuts.length < 1) return null;
    const colXs = [0, ...cuts, origW];
    const rowYs = [rows[0].y0 - 4];
    for (let i = 0; i < rows.length - 1; i++) rowYs.push((rows[i].y1 + rows[i + 1].y0) * 0.5);
    rowYs.push(rows[rows.length - 1].y1 + 4);
    const nRows = rowYs.length - 1, nCols = colXs.length - 1;
    if (nRows < 2 || nCols < 2) return null;
    const cells: OcrRecItem[][][] = Array.from({ length: nRows }, () =>
        Array.from({ length: nCols }, () => [] as OcrRecItem[]));
    for (const it of items) {
        if ((it.rcy || 0) < rowYs[0] - 6 || (it.rcy || 0) > rowYs[nRows] + 6) continue;
        if ((it.rcx || 0) < colXs[0] - 6 || (it.rcx || 0) > colXs[nCols] + 6) continue;
        let r = -1, c = -1;
        for (let ri = 0; ri < nRows; ri++) if ((it.rcy || 0) >= rowYs[ri] && (it.rcy || 0) <= rowYs[ri + 1]) { r = ri; break; }
        for (let ci = 0; ci < nCols; ci++) if ((it.rcx || 0) >= colXs[ci] && (it.rcx || 0) <= colXs[ci + 1]) { c = ci; break; }
        if (r >= 0 && c >= 0) cells[r][c].push(it);
    }
    let filledCount = 0;
    const matrix: OcrTableCell[][] = cells.map((row, ri) => row.map((list, ci) => {
        list.sort((a, b) => (a.ry0 || 0) - (b.ry0 || 0) || (a.rx0 || 0) - (b.rx0 || 0));
        const text = normalizeCellText(list.reduce((acc, x) => smartJoin(acc, x.normText || ''), ''));
        if (text) filledCount++;
        return {
            text, origIdx: list.length ? (list[0].origIdx ?? -1) : -1,
            row: ri, col: ci, rowSpan: 1, colSpan: 1, hidden: false
        };
    }));
    for (let ri = 0; ri < nRows; ri++) {
        const nonEmpty = matrix[ri].filter(c => c.text.length > 0);
        // 页脚/汇总行文本中心可能落在第 1 列（左对齐短文本），允许 col <= 1
        if (nonEmpty.length === 2 && nCols >= 4 && nonEmpty[0].col <= 1 && nonEmpty[1].col === nCols - 1) {
            const src = matrix[ri][nonEmpty[0].col];
            matrix[ri][0].text = src.text;
            matrix[ri][0].origIdx = src.origIdx;
            matrix[ri][0].colSpan = nCols - 1;
            for (let ci = 1; ci < nCols - 1; ci++) {
                matrix[ri][ci].hidden = true;
                matrix[ri][ci].anchorRow = ri;
                matrix[ri][ci].anchorCol = 0;
            }
        } else if (nonEmpty.length === 1 && nCols >= 3 && nonEmpty[0].col <= 1) {
            const src = matrix[ri][nonEmpty[0].col];
            matrix[ri][0].text = src.text;
            matrix[ri][0].origIdx = src.origIdx;
            matrix[ri][0].colSpan = nCols;
            for (let ci = 1; ci < nCols; ci++) {
                matrix[ri][ci].hidden = true;
                matrix[ri][ci].anchorRow = ri;
                matrix[ri][ci].anchorCol = 0;
            }
        }
    }
    if (filledCount < 4) return null;
    const headerRows = inferTableHeaderRows(matrix, nRows, nCols, rowYs, items);
    return finalizeTable('borderless', nRows, nCols, rowYs, colXs, matrix, filledCount, headerRows);
}

/** 无线表回退：提取所有连续多格行带（不再只取最长一段），每段独立投影成表，支持单图多表格区块 */
function buildBorderlessTables(origW: number, items: OcrRecItem[]): OcrTableResult[] {
    const allRows = clusterIntoLines(items, 0.45);
    if (allRows.length < 3) return [];
    // 跨全宽标题/备注行会打断行带，剔除后再按连续多格行带分段
    const isRowCandidate = (ln: { items: OcrRecItem[] }): boolean =>
        ln.items.length >= 2
        && Math.max(...ln.items.map(it => (it.rx1 || 0) - (it.rx0 || 0))) < origW * 0.78;
    const bands: { start: number; len: number }[] = [];
    let curStart = -1, curLen = 0;
    allRows.forEach((ln, i) => {
        if (isRowCandidate(ln)) {
            if (curStart < 0) { curStart = i; curLen = 0; }
            curLen++;
        } else {
            if (curLen >= 3) bands.push({ start: curStart, len: curLen });
            curStart = -1; curLen = 0;
        }
    });
    if (curLen >= 3) bands.push({ start: curStart, len: curLen });
    const out: OcrTableResult[] = [];
    for (const b of bands) {
        const table = buildBorderlessBand(origW, allRows.slice(b.start, b.start + b.len), items);
        if (table) out.push(table);
    }
    return out;
}

/** 双策略表格识别（可多表）：有线表分段网格重建（并查集还原合并单元格）+ 无线表多段行带投影；结果按 Y 排序 */
export function recognizeTableStructures(
    rgba: Uint8ClampedArray | undefined, origW: number, origH: number, items: OcrRecItem[],
    skewDeg = 0
): OcrTableResult[] {
    if (items.length < 4 || origW <= 0 || origH <= 0) return [];
    if (rgba) {
        const lines = detectTableGridLinesPixels(rgba, origW, origH, 960, skewDeg);
        if (lines.hLines.length >= 3 && lines.vLines.length >= 3 && lines.hSegments.length && lines.vSegments.length) {
            const table = buildBorderedTable(rgba, origW, origH, items, lines);
            if (table) return [table];
        }
    }
    return buildBorderlessTables(origW, items);
}

/** 双策略表格识别（兼容入口）：返回第一个/主表格 */
export function recognizeTableStructure(
    rgba: Uint8ClampedArray | undefined, origW: number, origH: number, items: OcrRecItem[], skewDeg = 0
): OcrTableResult | null {
    return recognizeTableStructures(rgba, origW, origH, items, skewDeg)[0] ?? null;
}

/**
 * 混合版面智能解析：按 Y 阅读顺序把自由文本行与内嵌表格（可多张）融合为统一文档流，
 * 标题/日期/备注等表格外文字不再丢失，Markdown 同步按序输出内嵌表格。
 */
export function buildHybridDocument(
    structuredLines: OcrStructuredLine[], tableResult: OcrTableResult | OcrTableResult[] | null | undefined,
    orderedItems: OcrRecItem[]
): { blocks: OcrHybridBlock[]; markdown: string } {
    const blocks: OcrHybridBlock[] = [];
    // 预建 id → item 映射，消除逐行 orderedItems.find() 的 O(N²) 查找
    const itemById = new Map<number, OcrRecItem>();
    for (const it of orderedItems) if (!itemById.has(it.id)) itemById.set(it.id, it);
    const tables = (Array.isArray(tableResult) ? tableResult : tableResult ? [tableResult] : [])
        .filter((t): t is OcrTableResult => !!t && t.rowYs.length > 0 && t.colXs.length > 0)
        .slice()
        .sort((a, b) => a.rowYs[0] - b.rowYs[0]);
    if (tables.length) {
        // 每条自由文本行按 Y 归入：第一张表之前 / 相邻两表之间 / 最后一张表之后
        const segments: OcrStructuredLine[][] = Array.from({ length: tables.length + 1 }, () => []);
        for (const ln of structuredLines) {
            const matched = ln.entries.map(en => itemById.get(en.id)).filter((x): x is OcrRecItem => !!x);
            if (!matched.length) continue;
            const ly = matched.reduce((s, it) => s + (it.rcy ?? 0), 0) / matched.length;
            let inside = false;
            let seg = 0;
            for (let ti = 0; ti < tables.length; ti++) {
                const t = tables[ti];
                const tx0 = t.colXs[0], tx1 = t.colXs[t.nCols];
                const ty0 = t.rowYs[0], ty1 = t.rowYs[t.nRows];
                const insideX = matched.every(it => (it.rcx ?? 0) >= tx0 - 8 && (it.rcx ?? 0) <= tx1 + 8);
                const insideY = ly >= ty0 - 6 && ly <= ty1 + 6;
                if (insideX && insideY) { inside = true; break; }
                if (ly > ty1) seg = ti + 1;
            }
            if (inside) continue;
            segments[seg].push(ln);
        }
        for (let ti = 0; ti < tables.length; ti++) {
            if (segments[ti].length) blocks.push({ type: 'text', lines: segments[ti] });
            blocks.push({ type: 'table', table: tables[ti] });
        }
        if (segments[tables.length].length) blocks.push({ type: 'text', lines: segments[tables.length] });
    } else if (structuredLines.length) {
        blocks.push({ type: 'text', lines: structuredLines });
    }
    const renderLinesMd = (lines: OcrStructuredLine[]): string => {
        const parts: string[] = [];
        let cur = '';
        let prevCol = '';
        for (const ln of lines) {
            if (ln.colLabel && ln.colLabel !== prevCol) {
                if (cur) { parts.push(cur); cur = ''; }
                parts.push(`### ${ln.colLabel}`);
                prevCol = ln.colLabel;
            }
            let lineText = '';
            for (const e of ln.entries) lineText = smartJoin(lineText, e.text);
            if (!lineText) continue;
            if (ln.isNewPara && cur) {
                parts.push(cur);
                cur = lineText;
            } else if (cur) {
                cur = smartJoin(cur, lineText);
            } else {
                cur = lineText;
            }
        }
        if (cur) parts.push(cur);
        return parts.join('\n\n');
    };
    const markdown = blocks.map(b => b.type === 'table'
        ? (b.table?.mdTable || '')
        : renderLinesMd(b.lines || [])
    ).filter(Boolean).join('\n\n').trim();
    return { blocks, markdown };
}

export function postProcessOcr(
    items: OcrRecItem[], origW: number, origH: number, pp: OcrPostParams, tier: OcrTier,
    useXyCut = true, rgba?: Uint8ClampedArray
): OcrPostResult {
    const kept = items.filter(it => !it.dropped);
    const skewDeg = pp.deskew ? estimateMedianSkew(kept) : 0;
    const skewRad = (-skewDeg * Math.PI) / 180;
    const cx = origW / 2, cy = origH / 2;
    const deskewed = kept.map(it => {
        const pts = it.unclipQuad.map(([x, y]) => pp.deskew ? rotatePoint(x, y, cx, cy, skewRad) : [x, y]) as Quad;
        const bb = bboxOfQuad(pts);
        const normText = pp.norm_fullwidth ? toHalfWidth(it.text) : it.text;
        return {
            ...it, normText,
            rx0: bb.x0, ry0: bb.y0, rx1: bb.x1, ry1: bb.y1,
            rectW: bb.w, rectH: bb.h, rcx: (bb.x0 + bb.x1) * 0.5, rcy: (bb.y0 + bb.y1) * 0.5
        };
    });
    const isUltraTall = origW > 0 && origH / origW > 2.4;
    const colResult: { groups: OcrRecItem[][]; dividers: number[]; meta?: { kind: 'span' | 'column'; colIndex: number }[] } =
        (pp.xycut && useXyCut && !isUltraTall)
            ? detectColumnsXYCut(deskewed, origW, pp.col_gap) : { groups: [deskewed], dividers: [] };
    const orderedItems: OcrRecItem[] = [];
    const paragraphs: OcrParagraph[] = [];
    const structuredLines: OcrStructuredLine[] = [];
    const itemOrigIdxMap = new Map(items.map((x, idx) => [x.id, idx]));
    let orderIdx = 1;
    const hasHeader = colResult.groups.length > colResult.dividers.length + 1;
    colResult.groups.forEach((group, gIdx) => {
        const lines = clusterIntoLines(group, pp.line_overlap);
        let currentPara: string[] = [];
        let prevLine: typeof lines[number] | null = null;
        const flushPara = () => {
            if (!currentPara.length) return;
            let joined = '';
            for (let i = 0; i < currentPara.length; i++) {
                const lineText = currentPara[i];
                if (i === 0) joined = lineText;
                else if (pp.merge_hyphen && /[A-Za-z]-$/.test(joined) && /^[A-Za-z]/.test(lineText)) joined = joined.slice(0, -1) + lineText;
                else joined = smartJoin(joined, lineText);
            }
            paragraphs.push({ groupIndex: gIdx, text: joined });
            currentPara = [];
        };
        const groupMeta = colResult.meta?.[gIdx];
        const colLabel = colResult.dividers.length > 0
            ? (groupMeta
                ? (groupMeta.kind === 'span' ? (gIdx === 0 ? '标题区' : '通栏') : `第 ${groupMeta.colIndex + 1} 栏`)
                : (gIdx === 0 && hasHeader ? '标题区' : `第 ${hasHeader ? gIdx : gIdx + 1} 栏`))
            : '';
        for (const ln of lines) {
            let lineStr = '';
            const entries: OcrStructuredLine['entries'] = [];
            for (const it of ln.items) {
                it.order = orderIdx++;
                orderedItems.push(it);
                lineStr = smartJoin(lineStr, it.normText || '');
                entries.push({ id: it.id, origIdx: itemOrigIdxMap.get(it.id) ?? -1, order: it.order, text: it.normText || '', score: it.score, dropped: false });
            }
            let isNewPara = false;
            if (prevLine) {
                const gap = ln.y0 - prevLine.y1;
                if (gap > Math.max(prevLine.avgH, ln.avgH) * 0.72) { flushPara(); isNewPara = true; }
            } else if (gIdx > 0) isNewPara = true;
            structuredLines.push({
                groupIndex: gIdx, isNewPara,
                isNewCol: prevLine === null && gIdx > 0 && colResult.dividers.length > 0,
                colLabel,
                entries
            });
            currentPara.push(lineStr);
            prevLine = ln;
        }
        flushPara();
    });
    const plainText = paragraphs.map(p => p.text).join('\n\n');
    const mdLines: string[] = [];
    let lastCol = -1;
    for (const p of paragraphs) {
        if (colResult.dividers.length > 0 && p.groupIndex !== lastCol) {
            const groupMeta = colResult.meta?.[p.groupIndex];
            if (groupMeta) {
                if (groupMeta.kind === 'span') mdLines.push(p.groupIndex === 0 ? '## 标题区' : '\n## 通栏');
                else mdLines.push(`\n### 第 ${groupMeta.colIndex + 1} 栏`);
            } else if (p.groupIndex === 0 && hasHeader) mdLines.push('## 标题区');
            else mdLines.push(`\n### 第 ${hasHeader ? p.groupIndex : p.groupIndex + 1} 栏`);
            lastCol = p.groupIndex;
        }
        mdLines.push(p.text);
    }
    const tableResults = recognizeTableStructures(rgba, origW, origH, deskewed, skewDeg);
    const tableResult = tableResults[0] ?? null;
    const hybrid = buildHybridDocument(structuredLines, tableResults, orderedItems);
    const { entities, redacted } = extractEntities(plainText);
    const jsonObj = {
        model: `PP-OCRv6_${tier}`,
        image_size: [origW, origH],
        skew_deg: Number(skewDeg.toFixed(2)),
        columns_detected: colResult.dividers.length + 1,
        table: tableResult ? {
            method: tableResult.method, rows: tableResult.nRows, cols: tableResult.nCols,
            cells: tableResult.matrix.map(r => r.filter(c => !c.hidden).map(c => ({
                text: c.text, colSpan: c.colSpan, rowSpan: c.rowSpan || 1
            })))
        } : null,
        table_count: tableResults.length,
        entities,
        lines: orderedItems.map(it => ({
            order: it.order, text: it.normText,
            rec_score: Number(it.score.toFixed(4)),
            det_score: Number((it.detScore ?? it.score).toFixed(4)),
            rotated: it.rotated,
            poly: it.unclipQuad.map(([x, y]) => [Math.round(x), Math.round(y)])
        }))
    };
    return {
        skewDeg, columns: colResult.groups, colDividers: colResult.dividers, tableResult, tableResults,
        orderedItems, paragraphs, structuredLines, hybridBlocks: hybrid.blocks, entities,
        plainText, markdown: tableResults.length ? hybrid.markdown : mdLines.join('\n\n').trim(), redactedText: redacted,
        jsonText: JSON.stringify(jsonObj, null, 2)
    };
}

export function evaluatePipelineQuality(items: OcrRecItem[]): OcrQuality {
    const n = items.length;
    if (n === 0) return { J: -1, avgRec: 0, validRatio: 0, fragRatio: 0, diag: 'under_recall' };
    const kept = items.filter(it => !it.dropped).length;
    const avgRec = items.reduce((s, x) => s + x.score, 0) / n;
    const validRatio = kept / n;
    const fragRatio = items.filter(it => Math.min(it.w, it.h) < 12 || it.area < 260).length / n;
    const J = 0.55 * avgRec + 0.35 * validRatio - 0.18 * fragRatio;
    let diag = 'good';
    if (n < 3) diag = 'under_recall';
    else if (fragRatio > 0.32) diag = 'fragmented';
    else if (avgRec < 0.78 || validRatio < 0.75) diag = 'low_conf_clip';
    return { J, avgRec, validRatio, fragRatio, diag };
}

export function analyzeImageComplexityPixels(rgba: Uint8ClampedArray, w: number, h: number): { tier: OcrTier; reason: string; edgeDensity: number; aspect: number; area: number } {
    const aspect = Math.max(h / Math.max(1, w), w / Math.max(1, h));
    const area = w * h;
    const sw = Math.min(240, w);
    const sh = Math.min(480, Math.max(48, Math.round(h * (sw / Math.max(1, w)))));
    // 预计算坐标映射 LUT，消除内层像素循环每像素 4 次浮点乘除取整
    const sxLut = new Int32Array(sw), sx1Lut = new Int32Array(sw);
    const syLut = new Int32Array(sh), sy1Lut = new Int32Array(sh);
    for (let x = 0; x < sw; x++) {
        sxLut[x] = Math.min(w - 1, Math.floor(x * w / sw));
        sx1Lut[x] = Math.min(w - 1, Math.floor((x + 1) * w / sw));
    }
    for (let y = 0; y < sh; y++) {
        syLut[y] = Math.min(h - 1, Math.floor(y * h / sh));
        sy1Lut[y] = Math.min(h - 1, Math.floor((y + 1) * h / sh));
    }
    let strongEdges = 0;
    for (let y = 1; y < sh - 1; y++) {
        const syRow = syLut[y] * w, syDRow = sy1Lut[y] * w;
        for (let x = 1; x < sw - 1; x++) {
            const sx = sxLut[x], sxR = sx1Lut[x];
            const i = (syRow + sx) * 4, iR = (syRow + sxR) * 4, iD = (syDRow + sx) * 4;
            const lum = 0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2];
            const lumR = 0.299 * rgba[iR] + 0.587 * rgba[iR + 1] + 0.114 * rgba[iR + 2];
            const lumD = 0.299 * rgba[iD] + 0.587 * rgba[iD + 1] + 0.114 * rgba[iD + 2];
            if (Math.abs(lum - lumR) + Math.abs(lum - lumD) > 42) strongEdges++;
        }
    }
    const edgeDensity = strongEdges / Math.max(1, sw * sh);
    if (aspect > 3.5 || area > 2000000 || edgeDensity > 0.28) {
        return {
            tier: 'medium', edgeDensity, aspect, area,
            reason: aspect > 3.5 ? `超长图 1:${aspect.toFixed(1)}` : (edgeDensity > 0.28 ? `高复杂度纹理 (${(edgeDensity * 100).toFixed(1)}%)` : `高分辨率 ${(area / 1e6).toFixed(1)}MP`)
        };
    }
    if (edgeDensity < 0.11 && area <= 650000) return { tier: 'tiny', edgeDensity, aspect, area, reason: `简洁低噪图 (${(edgeDensity * 100).toFixed(1)}%)` };
    return { tier: 'small', edgeDensity, aspect, area, reason: `平衡场景 (${(edgeDensity * 100).toFixed(1)}%)` };
}

// ---------------------------------------------------------------------------
// 4. Visual attribute sampling (pure pixel)
// ---------------------------------------------------------------------------
export function rgbToHex(r: number, g: number, b: number): string {
    const h = (v: number) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0');
    return `#${h(r)}${h(g)}${h(b)}`;
}

/** 256 槽直方图求中位数：O(N) 零堆排序，等价于对 0..255 整数排序后取 floor(n/2) 位 */
function histogramMedianFromHist(hist: Uint32Array, n: number): number {
    if (!n) return 0;
    const k = Math.floor(n / 2);
    let cum = 0;
    for (let v = 0; v < 256; v++) {
        cum += hist[v];
        if (cum > k) return v;
    }
    return 255;
}

/** 从文本框内部与外环采样文字主色、底色、估算字号与字重（直接累加直方图，无中间像素数组） */
export function sampleTextStyle(rgba: Uint8ClampedArray, sw: number, sh: number, quad: readonly Pair[]): OcrVisualStyle {
    const bb = bboxOfQuad(quad);
    const pad = Math.max(3, Math.min(12, Math.round(Math.min(bb.w, bb.h) * 0.25)));
    const bgHistR = new Uint32Array(256), bgHistG = new Uint32Array(256), bgHistB = new Uint32Array(256);
    let bgCount = 0;
    const step = bb.w * bb.h > 20000 ? 2 : 1; // 大文本框均匀降采样，保持颜色分布
    for (let y = Math.max(0, Math.floor(bb.y0 - pad)); y <= Math.min(sh - 1, Math.ceil(bb.y1 + pad)); y += step) {
        for (let x = Math.max(0, Math.floor(bb.x0 - pad)); x <= Math.min(sw - 1, Math.ceil(bb.x1 + pad)); x += step) {
            if (pointInQuad(x, y, quad)) continue;
            const i = (y * sw + x) * 4;
            bgHistR[rgba[i]]++; bgHistG[rgba[i + 1]]++; bgHistB[rgba[i + 2]]++;
            bgCount++;
        }
    }
    const bg = {
        r: histogramMedianFromHist(bgHistR, bgCount),
        g: histogramMedianFromHist(bgHistG, bgCount),
        b: histogramMedianFromHist(bgHistB, bgCount)
    };
    const bgLum = 0.299 * bg.r + 0.587 * bg.g + 0.114 * bg.b;
    const inkHistR = new Uint32Array(256), inkHistG = new Uint32Array(256), inkHistB = new Uint32Array(256);
    let inkColorCount = 0, inkCount = 0, total = 0;
    for (let y = Math.max(0, Math.floor(bb.y0)); y <= Math.min(sh - 1, Math.ceil(bb.y1)); y += step) {
        for (let x = Math.max(0, Math.floor(bb.x0)); x <= Math.min(sw - 1, Math.ceil(bb.x1)); x += step) {
            if (!pointInQuad(x, y, quad)) continue;
            total++;
            const i = (y * sw + x) * 4;
            const r = rgba[i], g = rgba[i + 1], b = rgba[i + 2];
            const lum = 0.299 * r + 0.587 * g + 0.114 * b;
            const contrast = Math.abs(lum - bgLum);
            if (contrast > 48) {
                inkCount++;
                if ((bgLum >= 128 && lum < bgLum) || (bgLum < 128 && lum > bgLum)) {
                    inkHistR[r]++; inkHistG[g]++; inkHistB[b]++;
                    inkColorCount++;
                }
            }
        }
    }
    const text = inkColorCount > 0
        ? {
            r: histogramMedianFromHist(inkHistR, inkColorCount),
            g: histogramMedianFromHist(inkHistG, inkColorCount),
            b: histogramMedianFromHist(inkHistB, inkColorCount)
        }
        : (bgLum > 128 ? { r: 17, g: 24, b: 39 } : { r: 248, g: 250, b: 252 });
    const inkDensity = total > 0 ? inkCount / total : 0;
    const fontSize = clamp(Math.round(bb.h * 0.78), 6, 240);
    return {
        textColor: rgbToHex(text.r, text.g, text.b),
        bgColor: rgbToHex(bg.r, bg.g, bg.b),
        fontSize,
        fontWeight: inkDensity > 0.27 ? 700 : 400,
        inkDensity
    };
}

/** 多行段落视觉聚合：字号取单行中位数、颜色/底色取加权众数，避免用整段包围盒高度放大字号 */
function aggregateParagraphVisual(
    lineVisuals: OcrVisualStyle[], lineWeights: number[], fallback: OcrVisualStyle
): OcrVisualStyle {
    if (!lineVisuals.length) return fallback;
    const sizes = lineVisuals.map(v => v.fontSize).sort((a, b) => a - b);
    const fontSize = sizes[Math.floor(sizes.length / 2)];
    const pickMode = (key: 'textColor' | 'bgColor'): string => {
        const counts = new Map<string, number>();
        for (let i = 0; i < lineVisuals.length; i++) {
            const c = lineVisuals[i][key];
            if (!/^#[0-9a-fA-F]{6}$/.test(c)) continue;
            counts.set(c, (counts.get(c) || 0) + Math.max(1, lineWeights[i] || 1));
        }
        let best = fallback[key], bestN = -1;
        counts.forEach((n, c) => { if (n > bestN) { bestN = n; best = c; } });
        return best;
    };
    let boldWeight = 0, totalWeight = 0;
    for (let i = 0; i < lineVisuals.length; i++) {
        const w = Math.max(1, lineWeights[i] || 1);
        totalWeight += w;
        if (lineVisuals[i].fontWeight >= 700) boldWeight += w;
    }
    const densities = lineVisuals.map(v => v.inkDensity).sort((a, b) => a - b);
    return {
        textColor: pickMode('textColor'),
        bgColor: pickMode('bgColor'),
        fontSize: clamp(Math.round(fontSize), 6, 240),
        fontWeight: boldWeight * 2 > totalWeight ? 700 : 400,
        inkDensity: densities[Math.floor(densities.length / 2)] ?? fallback.inkDensity
    };
}

/** 按 XY-Cut 分栏 + 行聚类 + 段落间距聚类为段落文本框区域 */
export function clusterBoxesToParagraphs(
    items: OcrRecItem[], origW: number, origH: number, pp: OcrPostParams,
    rgba?: Uint8ClampedArray, postOverride?: OcrPostResult
): OcrParagraphRegion[] {
    const post = postOverride || postProcessOcr(items, origW, origH, pp, 'small', true);
    interface Chunk {
        text: string;
        entries: OcrStructuredLine['entries'];
        lineVisuals: OcrVisualStyle[];
        lineWeights: number[];
        lineCount: number;
    }
    const chunks: Chunk[] = [];
    for (const ln of post.structuredLines) {
        const text = ln.entries.map(e => e.text).join(' ');
        // 关键修复：逐“行”采样单行样式，绝不能用合并后的整段大包围盒高度估算字号
        let lineVisual: OcrVisualStyle | null = null;
        if (rgba) {
            const lineItems = ln.entries.map(e => items[e.origIdx]).filter((it): it is OcrRecItem => !!it);
            if (lineItems.length) {
                const lbb = bboxOfQuad(lineItems.flatMap(it => it.unclipQuad));
                const lquad = orderPointsClockwise([[lbb.x0, lbb.y0], [lbb.x1, lbb.y0], [lbb.x1, lbb.y1], [lbb.x0, lbb.y1]]);
                lineVisual = sampleTextStyle(rgba, origW, origH, lquad);
            }
        }
        const last = chunks[chunks.length - 1];
        if (last && !ln.isNewPara) {
            last.text = last.text ? smartJoin(last.text, text) : text;
            last.entries.push(...ln.entries);
            if (lineVisual) { last.lineVisuals.push(lineVisual); last.lineWeights.push(text.length); }
            last.lineCount++;
        } else {
            chunks.push({
                text, entries: ln.entries.slice(),
                lineVisuals: lineVisual ? [lineVisual] : [], lineWeights: [text.length], lineCount: 1
            });
        }
    }
    const out: OcrParagraphRegion[] = [];
    for (const chunk of chunks) {
        const partItems = chunk.entries.map(e => items[e.origIdx]).filter((it): it is OcrRecItem => !!it);
        if (!partItems.length) continue;
        const bb = bboxOfQuad(partItems.flatMap(it => it.unclipQuad));
        const quad = orderPointsClockwise([[bb.x0, bb.y0], [bb.x1, bb.y0], [bb.x1, bb.y1], [bb.x0, bb.y1]]);
        const angle = partItems.reduce((s, it) => s + it.angle, 0) / partItems.length;
        // 回退估算按“实际行数”均分高度，而非按文本框个数（一行多框时会把字号算小）
        const rowH = Math.max(1, bb.h / Math.max(1, chunk.lineCount));
        const fallback: OcrVisualStyle = {
            textColor: '#111827', bgColor: '#ffffff', fontSize: clamp(Math.round(rowH * 0.8), 8, 120),
            fontWeight: 400, inkDensity: 0.2
        };
        const visual = rgba ? aggregateParagraphVisual(chunk.lineVisuals, chunk.lineWeights, fallback) : fallback;
        out.push({
            text: chunk.text, quad, bbox: bb, angle, visual,
            itemIndices: chunk.entries.map(e => e.origIdx).filter(i => i >= 0)
        });
    }
    return out;
}

// ---------------------------------------------------------------------------
// 5. Local text erasure inpainting (pure pixel)
// ---------------------------------------------------------------------------
function pointToSegmentDistance(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
    const dx = bx - ax, dy = by - ay;
    const len2 = dx * dx + dy * dy;
    if (len2 <= 1e-9) return Math.hypot(px - ax, py - ay);
    let t = ((px - ax) * dx + (py - ay) * dy) / len2;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/** 像素到旋转四边形四条边的真实最小垂距（用于旋转文本羽化） */
function quadEdgeDistance(px: number, py: number, quad: readonly Pair[]): number {
    let min = Infinity;
    for (let i = 0; i < quad.length; i++) {
        const a = quad[i], b = quad[(i + 1) % quad.length];
        const d = pointToSegmentDistance(px, py, a[0], a[1], b[0], b[1]);
        if (d < min) min = d;
    }
    return min;
}

/** 依据文本框外圈背景色，对框内做平滑过渡填充生成干净去字底图 */
export function eraseTextRegions(
    rgba: Uint8ClampedArray, sw: number, sh: number, quads: readonly Quad[],
    ringPad = 6, feather = 3
): Uint8ClampedArray {
    const out = new Uint8ClampedArray(rgba);
    quads.forEach((quad, qi) => {
        const bb = bboxOfQuad(quad);
        const x0 = Math.max(0, Math.floor(bb.x0 - ringPad - feather));
        const x1 = Math.min(sw - 1, Math.ceil(bb.x1 + ringPad + feather));
        const y0 = Math.max(0, Math.floor(bb.y0 - ringPad - feather));
        const y1 = Math.min(sh - 1, Math.ceil(bb.y1 + ringPad + feather));
        const ringHistR = new Uint32Array(256), ringHistG = new Uint32Array(256), ringHistB = new Uint32Array(256);
        let ringCount = 0;
        const ringStep = bb.w * bb.h > 20000 ? 2 : 1;
        for (let y = y0; y <= y1; y += ringStep) {
            for (let x = x0; x <= x1; x += ringStep) {
                if (pointInQuad(x, y, quad)) continue;
                // 跳过其他文本框内部像素，避免紧邻文本行污染背景中位数
                let inOther = false;
                for (let oi = 0; oi < quads.length; oi++) {
                    if (oi !== qi && pointInQuad(x, y, quads[oi])) { inOther = true; break; }
                }
                if (inOther) continue;
                const dx = Math.max(bb.x0 - x, 0, x - bb.x1), dy = Math.max(bb.y0 - y, 0, y - bb.y1);
                if (Math.hypot(dx, dy) > ringPad + feather) continue;
                const i = (y * sw + x) * 4;
                ringHistR[rgba[i]]++; ringHistG[rgba[i + 1]]++; ringHistB[rgba[i + 2]]++;
                ringCount++;
            }
        }
        const bg = {
            r: histogramMedianFromHist(ringHistR, ringCount),
            g: histogramMedianFromHist(ringHistG, ringCount),
            b: histogramMedianFromHist(ringHistB, ringCount)
        };
        for (let y = y0; y <= y1; y++) {
            for (let x = x0; x <= x1; x++) {
                if (!pointInQuad(x, y, quad)) continue;
                // 羽化按像素到旋转四边形四边的真实最小垂距计算
                const edgeDist = quadEdgeDistance(x, y, quad);
                const edge = Math.max(0, Math.min(1, edgeDist / Math.max(1, feather)));
                const i = (y * sw + x) * 4;
                // 中心完全用背景色覆盖，靠近边界处与原像素做轻量羽化
                out[i] = Math.round(rgba[i] * (1 - edge) + bg.r * edge);
                out[i + 1] = Math.round(rgba[i + 1] * (1 - edge) + bg.g * edge);
                out[i + 2] = Math.round(rgba[i + 2] * (1 - edge) + bg.b * edge);
                out[i + 3] = 255;
            }
        }
    });
    return out;
}

// ---------------------------------------------------------------------------
// 11. Intelligent scene classification & preset routing (pure, DOM-free)
// ---------------------------------------------------------------------------
export type OcrSceneId = 'cad' | 'table' | 'receipt' | 'twocol' | 'skew' | 'industrial' | 'longpage' | 'general';
export interface OcrSceneResult {
    id: OcrSceneId;
    label: string;
    conf: number;
    reason: string;
    scores: Record<OcrSceneId, number>;
}
export interface OcrScenePreset {
    label: string;
    outTab: 'text' | 'md' | 'redact' | 'table' | 'csv' | 'json' | 'cad';
    quickMode: 'list' | 'full';
    showTable: boolean;
    showCad?: boolean;
    activeStage?: 3;
}
export const SCENE_META: Record<OcrSceneId, OcrScenePreset> = {
    cad:        { label: 'CAD 工程图纸', outTab: 'cad', quickMode: 'list', showTable: false, showCad: true, activeStage: 3 },
    table:      { label: '表格报表', outTab: 'table', quickMode: 'full', showTable: true },
    receipt:    { label: '商业发票', outTab: 'text',  quickMode: 'list', showTable: false },
    twocol:     { label: '双栏论文', outTab: 'md',    quickMode: 'full', showTable: false },
    skew:       { label: '倾斜名片', outTab: 'text',  quickMode: 'list', showTable: false },
    industrial: { label: '工业 PCB', outTab: 'text', quickMode: 'list', showTable: false },
    longpage:   { label: '超长详情/海报', outTab: 'text', quickMode: 'full', showTable: false },
    general:    { label: '通用文档', outTab: 'text',  quickMode: 'full', showTable: false }
};

export interface PreClassifyResult {
    id: OcrSceneId;
    label: string;
    conf: number;
    hint: string;
    ms: number;
}

interface ThumbSceneStats {
    sw: number; sh: number; avgLum: number; darkBg: boolean;
    industrialBgRatio: number; inkRatio: number; longH: number; longV: number;
}

/** 预判与场景分类共用的缩略亮度统计 + 长直线游程检测（含线宽/边缘过滤，避免实心色块被计为长线） */
function computeThumbSceneStats(
    rgba: Uint8ClampedArray, w: number, h: number,
    opts: { minSh: number; maxSh: number; industrialLum: number; inkLum: number }
): ThumbSceneStats {
    const sw = Math.min(160, Math.max(16, w));
    const sh = Math.min(opts.maxSh, Math.max(opts.minSh, Math.round(h * (sw / Math.max(1, w)))));
    let lumSum = 0, industrialBg = 0, inkCount = 0;
    const lums = new Float32Array(sw * sh);
    const sxLut = new Int32Array(sw), syLut = new Int32Array(sh);
    for (let x = 0; x < sw; x++) sxLut[x] = Math.min(w - 1, Math.floor(x * w / sw));
    for (let y = 0; y < sh; y++) syLut[y] = Math.min(h - 1, Math.floor(y * h / sh));
    for (let y = 0; y < sh; y++) {
        const sy = syLut[y];
        for (let x = 0; x < sw; x++) {
            const sx = sxLut[x];
            const i = (sy * w + sx) * 4;
            const r = rgba[i], g = rgba[i + 1], b = rgba[i + 2];
            const lum = 0.299 * r + 0.587 * g + 0.114 * b;
            lums[y * sw + x] = lum;
            lumSum += lum;
            if (lum < opts.industrialLum || (g > r + 18 && g > b + 12) || (b > r + 18 && b > g + 10)) industrialBg++;
            if (lum < opts.inkLum) inkCount++;
        }
    }
    const total = sw * sh;
    const avgLum = lumSum / Math.max(1, total);
    const darkBg = avgLum < 115;
    const inkAt = (i: number): boolean => darkBg ? lums[i] > 120 : lums[i] < 150;
    const maxThick = 3;
    const thickV = (x: number, y: number): number => {
        let t = 1;
        for (let yy = y - 1; yy >= 0 && inkAt(yy * sw + x); yy--) t++;
        for (let yy = y + 1; yy < sh && inkAt(yy * sw + x); yy++) t++;
        return t;
    };
    const thickH = (x: number, y: number): number => {
        let t = 1;
        for (let xx = x - 1; xx >= 0 && inkAt(y * sw + xx); xx--) t++;
        for (let xx = x + 1; xx < sw && inkAt(y * sw + xx); xx++) t++;
        return t;
    };
    let longH = 0, longV = 0;
    const hThresh = Math.floor(sw * 0.42), vThresh = Math.floor(sh * 0.42);
    for (let y = 0; y < sh; y++) {
        let run = 0;
        for (let x = 0; x < sw; x++) {
            run = inkAt(y * sw + x) ? run + 1 : 0;
            if (run === hThresh) {
                const t = Math.min(thickV(x, y), x > 0 ? thickV(x - 1, y) : 99, x > 1 ? thickV(x - 2, y) : 99);
                if (t <= maxThick) longH++;
                run = 0;
            }
        }
    }
    for (let x = 0; x < sw; x++) {
        let run = 0;
        for (let y = 0; y < sh; y++) {
            run = inkAt(y * sw + x) ? run + 1 : 0;
            if (run === vThresh) {
                const t = Math.min(thickH(x, y), y > 0 ? thickH(x, y - 1) : 99, y > 1 ? thickH(x, y - 2) : 99);
                if (t <= maxThick) longV++;
                run = 0;
            }
        }
    }
    return {
        sw, sh, avgLum, darkBg,
        industrialBgRatio: industrialBg / Math.max(1, total),
        inkRatio: inkCount / Math.max(1, total),
        longH, longV
    };
}

/** 上传瞬间毫秒级视觉预判（160px 缩略网格，<4ms）：只提取底色、长直线与网格密度，不跑重型分析 */
export function preClassifyImagePixels(rgba: Uint8ClampedArray, w: number, h: number): PreClassifyResult {
    const t0 = performance.now();
    const stats = computeThumbSceneStats(rgba, w, h, { minSh: 16, maxSh: 160, industrialLum: 120, inkLum: 150 });
    const aspect = h / Math.max(1, w);
    const longH = stats.longH, longV = stats.longV;
    const gridHits = longH + longV;
    const bgRatio = stats.industrialBgRatio;
    const inkRatio = stats.inkRatio;
    let id: OcrSceneId = 'general', conf = 0.45, hint = '视觉初判';
    if (gridHits >= 6 && longH >= 2 && longV >= 2 && inkRatio < 0.35) {
        id = 'cad'; conf = 0.62; hint = `线稿 ${gridHits} 条长直线`;
    } else if (bgRatio > 0.35 && aspect < 2.4) {
        id = 'industrial'; conf = 0.58; hint = '工业底色特征';
    } else if (gridHits >= 6 && aspect < 2.4) {
        id = 'table'; conf = 0.52; hint = '疑似网格版面';
    } else if (aspect > 2.35) {
        id = 'longpage'; conf = 0.55; hint = `超长图 1:${aspect.toFixed(1)}`;
    }
    return { id, label: SCENE_META[id].label, conf, hint, ms: performance.now() - t0 };
}

// 真实中英文场景高频词（不依赖任何演示样本硬编码词）
const RE_RECEIPT = /发票|税号|纳税人|价税合计|校验码|开票|购买方|销售方|收据|小票|实付|单号|流水号|收银|找零|合计金额|税额|Invoice|Tax|Subtotal|Total|Receipt|VAT|¥|￥/gi;
const RE_CARD = /电话|手机|邮箱|地址|官网|微信|经理|总监|工程师|顾问|创始人|有限公司|Tel|Mobile|Email|Web|CEO|Founder|Co\.|Ltd/gi;
const RE_PAPER = /摘要|关键词|引言|结论|参考文献|公式|Abstract|Introduction|Method|Conclusion|References|Figure|Table|arXiv|DOI/gi;
const RE_INDUSTRIAL = /PCB|MCU|VCC|GND|GPIO|UART|SPI|I2C|MODEL|LOT|INPUT|OUTPUT|MFG|\bSN\b|DC\s?\d+V|AC\s?\d+V|IP\d+|CE|RoHS|型号|规格|批次|序列号|额定|功率|电压|电流|出厂|合格/gi;
// 仅保留未被 CAD_ANNO_RULES 覆盖的工程关键词，避免与 cadAnnotationHitCount 重复计数
const RE_CAD_EXTRA = /图号|比例|公差|剖面|粗糙度|倒角|技术要求|DWG|SCALE|REV/gi;
const countMatches = (text: string, re: RegExp): number => (text.match(re) || []).length;

/**
 * 两段式场景识别的第二段：基于轻量像素统计 + 已完成的 Stage3 表格/分栏/实体与真实中英文词频加权。
 * 多特征互斥规则防止带边框发票误判表格、歪拍发票误判名片、规整表格误判 CAD；耗时 < 2ms。
 */
export function classifyDocumentScene(
    rgba: Uint8ClampedArray, w: number, h: number, post: OcrPostResult
): OcrSceneResult {
    const aspect = h / Math.max(1, w);
    // 与 preClassifyImagePixels 共用缩略统计与长直线游程（含线宽过滤）
    const stats = computeThumbSceneStats(rgba, w, h, { minSh: 48, maxSh: 200, industrialLum: 110, inkLum: 150 });
    const avgLum = stats.avgLum;
    const industrialBgRatio = stats.industrialBgRatio;
    const cadLineScore = stats.longH + stats.longV;

    const tb = post.tableResult;
    const skewDeg = Math.abs(post.skewDeg || 0);
    const colCount = post.colDividers.length + 1;
    const txt = post.plainText || '';
    const items = post.orderedItems;
    const avgChars = items.length ? items.reduce((s, it) => s + (it.normText || it.text || '').length, 0) / items.length : 0;
    const entityTypes = new Set(post.entities.map(e => e.type));
    const hasAmount = entityTypes.has('AMOUNT'), hasDate = entityTypes.has('DATE'), hasSerial = entityTypes.has('SERIAL');
    const hasContact = entityTypes.has('EMAIL') || entityTypes.has('PHONE') || entityTypes.has('URL');

    const receiptHits = countMatches(txt, RE_RECEIPT);
    const cardHits = countMatches(txt, RE_CARD);
    const paperHits = countMatches(txt, RE_PAPER);
    const indHits = countMatches(txt, RE_INDUSTRIAL);
    const cadHits = cadAnnotationHitCount(txt) + countMatches(txt, RE_CAD_EXTRA);
    const strongReceipt = receiptHits >= 2 || (receiptHits >= 1 && hasAmount);
    const regularTable = !!tb && tb.nRows >= 3 && tb.nCols >= 3 && tb.filledCount >= 6;
    const avgCellChars = tb && tb.filledCount > 0
        ? tb.matrix.flat().reduce((s, c) => s + c.text.length, 0) / tb.filledCount : 0;

    const scores: Record<OcrSceneId, number> = {
        receipt: strongReceipt
            ? Math.min(0.96, 0.78 + Math.min(0.14, receiptHits * 0.03) + (hasAmount ? 0.05 : 0) + (hasDate ? 0.02 : 0) + (hasSerial ? 0.02 : 0))
            : Math.min(0.55, receiptHits * 0.22 + (hasAmount ? 0.18 : 0)),
        table: tb
            ? (tb.method === 'bordered' ? 0.66 : 0.42) + (tb.filledCount >= 4 ? 0.10 : 0)
                + Math.min(0.16, (tb.nRows * tb.nCols) / 120) + (avgCellChars > 0 && avgCellChars <= 12 ? 0.06 : 0)
            : 0,
        twocol: (colCount >= 2 ? 0.52 + Math.min(0.12, (colCount - 1) * 0.06) : 0)
            + Math.min(0.34, paperHits * 0.12) + (avgChars >= 20 ? 0.08 : 0),
        skew: (cardHits >= 1 || (hasContact && items.length > 0 && items.length <= 22))
            ? Math.min(0.92, 0.55 + Math.min(0.22, cardHits * 0.07) + (hasContact ? 0.08 : 0)
                + (items.length >= 3 && items.length <= 22 ? 0.06 : 0) + (skewDeg >= 2.5 ? Math.min(0.18, (skewDeg - 2.5) * 0.04) : 0))
            : (skewDeg >= 3.2 ? Math.min(0.92, 0.48 + skewDeg * 0.045) : 0),
        industrial: ((industrialBgRatio > 0.28 ? 0.45 : (avgLum < 125 ? 0.20 : 0))
            + Math.min(0.42, indHits * 0.11) + (avgChars > 0 && avgChars <= 22 ? 0.08 : 0)
            + (/[A-Z]{2,}\d{2,}|[A-Z]\d{3,}/.test(txt) ? 0.05 : 0))
            * (avgChars > 35 ? 0.35 : 1) * (avgLum < 125 && indHits === 0 ? 0.2 : 1),
        cad: ((cadHits >= 1 ? Math.min(0.68, 0.42 + Math.min(0.26, cadHits * 0.08)) : 0)
            + Math.min(0.26, cadLineScore * 0.02) + (items.length > 0 && avgChars <= 14 ? 0.06 : 0)),
        longpage: aspect > 2.35 ? Math.min(0.90, 0.62 + (aspect - 2.35) * 0.05) : 0,
        general: 0.30
    };
    // 场景互斥：强发票抑制普通表格与 CAD；强表格 / CAD 抑制名片；规整表格与强发票抑制 CAD
    if (strongReceipt) { scores.table *= 0.30; scores.cad *= 0.25; scores.skew *= 0.30; scores.twocol *= 0.4; }
    if (regularTable) { scores.skew *= 0.35; scores.cad *= 0.35; }
    if (tb && tb.method === 'bordered') scores.skew *= 0.45;
    if (scores.cad >= 0.65 && cadLineScore >= 4) scores.table *= 0.45;
    if (scores.industrial >= 0.65) scores.skew *= 0.45;

    let bestId: OcrSceneId = 'general', bestScore = scores.general;
    for (const id of Object.keys(scores) as OcrSceneId[]) {
        if (scores[id] > bestScore) { bestScore = scores[id]; bestId = id; }
    }
    const conf = Math.min(0.99, Math.max(0.45, bestScore));
    let reason = '综合特征均衡';
    if (bestId === 'receipt') reason = `票据词 ${receiptHits} 处${hasAmount ? ' + 金额实体' : ''}`;
    else if (bestId === 'table' && tb) reason = `${tb.method === 'bordered' ? '有线网格' : '投影网格'} ${tb.nRows}×${tb.nCols}`;
    else if (bestId === 'twocol') reason = `检测到 ${colCount} 栏排版${paperHits ? ` · 学术词 ${paperHits}` : ''}`;
    else if (bestId === 'skew') reason = `名片语义${cardHits ? ` ${cardHits}` : ''}${skewDeg >= 2.5 ? ` · 倾角 ${skewDeg.toFixed(1)}°` : ''}`;
    else if (bestId === 'cad') reason = `工程标注 ${cadHits} 处 · ${cadLineScore} 条长直线`;
    else if (bestId === 'industrial') reason = `工业底色 ${(industrialBgRatio * 100).toFixed(0)}% · 铭牌词 ${indHits}`;
    else if (bestId === 'longpage') reason = `超长竖图 1:${aspect.toFixed(1)}`;
    return { id: bestId, label: SCENE_META[bestId].label, conf, reason, scores };
}
