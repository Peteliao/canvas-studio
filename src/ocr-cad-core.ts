/* Canvas Studio · CAD 工程图纸矢量化核心（纯算法、零 DOM 依赖）
 * 移植自「indexCAD 识别能力升级为可导出的完整矢量化工作流.html」并升级为可单测的 RGBA 输入：
 *   - 抠除 OCR 文字框后提取水平/垂直实线与虚线（含断线桥接）
 *   - 由 H/V 实线配对闭合矩形、由连通域半径方差提取圆/弧
 *   - 对剩余像素按 30/45/60/120/135/150° 执行粗粒度 Hough 方向投影，补全倒角/加强筋斜线
 *   - 工程标注正则解析并按空间距离关联最近图元
 *   - 一键导出标准 AutoCAD R12 DXF（Y 轴翻转 + DASHED 线型 + 5 图层）与分层矢量 SVG
 */

export interface OcrCadLine {
    kind: 'H' | 'V' | 'D';
    style: 'solid' | 'dashed';
    x1: number; y1: number; x2: number; y2: number;
    len: number;
    angleDeg: number;
}

export interface OcrCadRect { x: number; y: number; w: number; h: number; }
export interface OcrCadCircle { cx: number; cy: number; r: number; circularity: number; }

export interface OcrCadAnnotation {
    type: string;
    label: string;
    value: string;
    fullText: string;
    origIdx: number;
    cx: number;
    cy: number;
    linkedTo: string | null;
}

export interface OcrCadLink {
    ax: number; ay: number; tx: number; ty: number;
    type: string; value: string;
}

export interface OcrCadResult {
    isDarkBg: boolean;
    lines: OcrCadLine[];
    solidCount: number;
    dashedCount: number;
    diagCount: number;
    rects: OcrCadRect[];
    circles: OcrCadCircle[];
    annotations: OcrCadAnnotation[];
    links: OcrCadLink[];
}

/** 最小接口：兼容 OcrRecItem 与纯测试夹具 */
export interface OcrCadTextItem {
    normText?: string;
    text?: string;
    origIdx?: number;
    rx0?: number; ry0?: number; rx1?: number; ry1?: number;
    rcx?: number; rcy?: number;
    h?: number;
    angle?: number;
    unclipQuad?: readonly (readonly [number, number])[];
}

export const CAD_ANNO_RULES: readonly { type: string; label: string; regex: RegExp }[] = [
    { type: 'DIA', label: '直径/孔', regex: /[ØΦφ]\s?\d+(?:\.\d+)?(?:\s?(?:H\d|g\d|±\s?\d+(?:\.\d+)?))?/gi },
    // 半径：仅匹配 R18 / R18.0 / R 5 等工程写法，避免 PCB 位号 R1 与普通文本 "r 5" 误匹配
    { type: 'RAD', label: '半径', regex: /\bR(?:\s?\d+\.\d+|\s\d+|\s?\d{2,})(?![\dA-Za-z])/g },
    // 螺纹：支持 4-M6 / M12 / M6×1.0，排除独立型号 M3 等短字母数字
    { type: 'THREAD', label: '螺纹', regex: /(?:\b\d+[-×x]\s?M\d+(?:[×x]\d+(?:\.\d+)?)?\b|\bM\d{2,}(?:[×x]\d+(?:\.\d+)?)?\b|\bM\d+[×x]\d+(?:\.\d+)?\b)/gi },
    // 倒角：要求 C2×45° 形式，排除 PCB 位号 C2
    { type: 'CHAMFER', label: '倒角', regex: /\bC\d+(?:\.\d+)?\s*[×x]\s*\d+(?:°)?/gi },
    { type: 'ROUGH', label: '粗糙度', regex: /\bRa\s?\d+(?:\.\d+)?/gi },
    { type: 'TOL', label: '公差', regex: /±\s?\d+(?:\.\d+)?/g },
    { type: 'ANGLE', label: '角度', regex: /\b\d+(?:\.\d+)?°/g },
    { type: 'SCALE', label: '比例/图号', regex: /(?:SCALE\s+\d+:\d+|DWG:\s?[A-Z0-9-]+|REV\s+[A-Z0-9]+)/gi },
    { type: 'DIM', label: '尺寸', regex: /\b\d{2,4}(?:\.\d+)?(?:\s?mm)?\b/gi }
];

/** 统计工程标注命中次数（供智能场景分类使用） */
export function cadAnnotationHitCount(text: string): number {
    let hits = 0;
    for (const r of CAD_ANNO_RULES.slice(0, 8)) {
        r.regex.lastIndex = 0;
        hits += (text.match(r.regex) || []).length;
    }
    return hits;
}

/** 强工程特征命中数（直径/公差/粗糙度/比例图号），用于自动触发 CAD 矢量化 */
export function cadStrongAnnotationCount(text: string): number {
    let hits = 0;
    for (const r of CAD_ANNO_RULES) {
        if (r.type !== 'DIA' && r.type !== 'TOL' && r.type !== 'ROUGH' && r.type !== 'SCALE') continue;
        r.regex.lastIndex = 0;
        hits += (text.match(r.regex) || []).length;
    }
    return hits;
}

export function parseCadAnnotations(items: readonly OcrCadTextItem[]): OcrCadAnnotation[] {
    const annos: OcrCadAnnotation[] = [];
    for (const it of items) {
        const txt = (it.normText || it.text || '').trim();
        if (!txt) continue;
        let matched: { type: string; label: string; value: string } | null = null;
        for (const r of CAD_ANNO_RULES) {
            r.regex.lastIndex = 0;
            const m = txt.match(r.regex);
            if (m && m.length) {
                matched = { type: r.type, label: r.label, value: m[0].trim() };
                break;
            }
        }
        if (matched) {
            const bb = textItemBox(it);
            annos.push({
                ...matched,
                fullText: txt,
                origIdx: it.origIdx ?? -1,
                cx: it.rcx ?? (bb.x0 + bb.x1) * 0.5,
                cy: it.rcy ?? (bb.y0 + bb.y1) * 0.5,
                linkedTo: null
            });
        }
    }
    return annos;
}

function textItemBox(it: OcrCadTextItem): { x0: number; y0: number; x1: number; y1: number } {
    if (it.rx0 !== undefined && it.ry0 !== undefined && it.rx1 !== undefined && it.ry1 !== undefined) {
        return { x0: it.rx0, y0: it.ry0, x1: it.rx1, y1: it.ry1 };
    }
    if (it.unclipQuad?.length) {
        const xs = it.unclipQuad.map(p => p[0]), ys = it.unclipQuad.map(p => p[1]);
        return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
    }
    return { x0: 0, y0: 0, x1: 0, y1: 0 };
}

interface HSeg { y: number; x1: number; x2: number; isDashed: boolean; ySum?: number; wSum?: number; }
interface VSeg { x: number; y1: number; y2: number; isDashed: boolean; xSum?: number; wSum?: number; }

/**
 * 从原始 RGBA 像素中提取 CAD 矢量图元。
 * @param rgba 原始画布 RGBA 像素（长度 >= origW * origH * 4）
 * @param origW 原始宽度
 * @param origH 原始高度
 * @param ocrItems 已完成后处理的 OCR 条目（含 rx0/ry0/rx1/ry1/rcx/rcy）
 * @param opts maxDim 分析用下采样长边上限（默认 640）
 */
export function analyzeCadDrawing(
    rgba: Uint8ClampedArray, origW: number, origH: number,
    ocrItems: readonly OcrCadTextItem[] = [], opts: { maxDim?: number } = {}
): OcrCadResult {
    const maxDim = opts.maxDim ?? 640;
    const scale = Math.min(1, maxDim / Math.max(origW, origH, 1));
    const sw = Math.max(32, Math.round(origW * scale));
    const sh = Math.max(32, Math.round(origH * scale));

    // 区域极值下采样：浅底取块内最小亮度、暗底取块内最大亮度，保留 1px 细线/边框不丢失
    const minLum = new Uint8Array(sw * sh).fill(255);
    const maxLum = new Uint8Array(sw * sh);
    let lumSum = 0;
    for (let y = 0; y < sh; y++) {
        const sy0 = Math.min(origH - 1, Math.floor(y / scale));
        const sy1 = Math.min(origH, Math.max(sy0 + 1, Math.ceil((y + 1) / scale)));
        for (let x = 0; x < sw; x++) {
            const sx0 = Math.min(origW - 1, Math.floor(x / scale));
            const sx1 = Math.min(origW, Math.max(sx0 + 1, Math.ceil((x + 1) / scale)));
            let lo = 255, hi = 0;
            for (let yy = sy0; yy < sy1; yy++) {
                const row = yy * origW;
                for (let xx = sx0; xx < sx1; xx++) {
                    const si = (row + xx) * 4;
                    const lum = Math.round(0.299 * rgba[si] + 0.587 * rgba[si + 1] + 0.114 * rgba[si + 2]);
                    if (lum < lo) lo = lum;
                    if (lum > hi) hi = lum;
                }
            }
            const idx = y * sw + x;
            minLum[idx] = lo;
            maxLum[idx] = hi;
            lumSum += (lo + hi) * 0.5;
        }
    }
    const isDarkBg = lumSum / (sw * sh) < 115;
    const ink = new Uint8Array(sw * sh);
    for (let i = 0; i < sw * sh; i++) {
        ink[i] = isDarkBg ? (maxLum[i] > 120 ? 1 : 0) : (minLum[i] < 150 ? 1 : 0);
    }

    // 抠除 OCR 文字框，避免笔画被误识别成线段或圆
    for (const it of ocrItems) {
        const bb = textItemBox(it);
        const x0 = Math.max(0, Math.floor((bb.x0 - 3) * scale));
        const y0 = Math.max(0, Math.floor((bb.y0 - 3) * scale));
        const x1 = Math.min(sw - 1, Math.ceil((bb.x1 + 3) * scale));
        const y1 = Math.min(sh - 1, Math.ceil((bb.y1 + 3) * scale));
        for (let y = y0; y <= y1; y++) {
            const row = y * sw;
            for (let x = x0; x <= x1; x++) ink[row + x] = 0;
        }
    }

    const lines: OcrCadLine[] = [];
    const minLineLen = Math.max(24, Math.round(Math.min(sw, sh) * 0.085));

    // 水平线段（实线 + 虚线，通过断线桥接扫描）
    const hRows: HSeg[] = [];
    for (let y = 1; y < sh - 1; y++) {
        let x = 0;
        const row = y * sw;
        while (x < sw) {
            if (!ink[row + x]) { x++; continue; }
            const start = x;
            let end = x, gap = 0, inkPx = 0, transitions = 0, prevOn = 1;
            while (x < sw) {
                const on = ink[row + x];
                if (on) {
                    inkPx++; end = x; gap = 0;
                    if (!prevOn) transitions++;
                } else {
                    gap++;
                    if (gap > 10) break;
                }
                prevOn = on; x++;
            }
            const segLen = end - start;
            if (segLen >= minLineLen && inkPx / Math.max(1, segLen) > 0.30) {
                hRows.push({ y, x1: start, x2: end, isDashed: transitions >= 3 && inkPx / segLen < 0.80 });
            }
        }
    }
    hRows.sort((a, b) => a.y - b.y || a.x1 - b.x1);
    const mergedH: HSeg[] = [];
    const hBuckets = new Map<number, HSeg[]>();
    const SEG_BUCKET = 4;
    for (const s of hRows) {
        const b = Math.floor(s.y / SEG_BUCKET);
        let hit: HSeg | undefined;
        for (let k = b - 1; k <= b + 1 && !hit; k++) {
            const list = hBuckets.get(k);
            if (!list) continue;
            for (const m of list) {
                if (Math.abs(m.y - s.y) <= 3 && Math.max(m.x1, s.x1) <= Math.min(m.x2, s.x2) + 8) { hit = m; break; }
            }
        }
        if (hit) {
            const sLen = Math.max(1, s.x2 - s.x1);
            hit.x1 = Math.min(hit.x1, s.x1);
            hit.x2 = Math.max(hit.x2, s.x2);
            // 长度加权平均 y，避免重心随遍历顺序偏移
            hit.ySum = (hit.ySum ?? hit.y * (hit.wSum ?? 1)) + s.y * sLen;
            hit.wSum = (hit.wSum ?? 1) + sLen;
            hit.y = hit.ySum / hit.wSum;
            hit.isDashed = hit.isDashed || s.isDashed;
        } else {
            const seg: HSeg = { ...s, ySum: s.y * Math.max(1, s.x2 - s.x1), wSum: Math.max(1, s.x2 - s.x1) };
            mergedH.push(seg);
            const list = hBuckets.get(Math.floor(seg.y / SEG_BUCKET));
            if (list) list.push(seg); else hBuckets.set(Math.floor(seg.y / SEG_BUCKET), [seg]);
        }
    }
    for (const m of mergedH) {
        lines.push({
            kind: 'H', style: m.isDashed ? 'dashed' : 'solid',
            x1: m.x1 / scale, y1: m.y / scale, x2: m.x2 / scale, y2: m.y / scale,
            len: (m.x2 - m.x1) / scale, angleDeg: 0
        });
    }

    // 垂直线段（实线 + 虚线）
    const vCols: VSeg[] = [];
    for (let x = 1; x < sw - 1; x++) {
        let y = 0;
        while (y < sh) {
            if (!ink[y * sw + x]) { y++; continue; }
            const start = y;
            let end = y, gap = 0, inkPx = 0, transitions = 0, prevOn = 1;
            while (y < sh) {
                const on = ink[y * sw + x];
                if (on) {
                    inkPx++; end = y; gap = 0;
                    if (!prevOn) transitions++;
                } else {
                    gap++;
                    if (gap > 10) break;
                }
                prevOn = on; y++;
            }
            const segLen = end - start;
            if (segLen >= minLineLen && inkPx / Math.max(1, segLen) > 0.30) {
                vCols.push({ x, y1: start, y2: end, isDashed: transitions >= 3 && inkPx / segLen < 0.80 });
            }
        }
    }
    vCols.sort((a, b) => a.x - b.x || a.y1 - b.y1);
    const mergedV: VSeg[] = [];
    const vBuckets = new Map<number, VSeg[]>();
    for (const s of vCols) {
        const b = Math.floor(s.x / SEG_BUCKET);
        let hit: VSeg | undefined;
        for (let k = b - 1; k <= b + 1 && !hit; k++) {
            const list = vBuckets.get(k);
            if (!list) continue;
            for (const m of list) {
                if (Math.abs(m.x - s.x) <= 3 && Math.max(m.y1, s.y1) <= Math.min(m.y2, s.y2) + 8) { hit = m; break; }
            }
        }
        if (hit) {
            const sLen = Math.max(1, s.y2 - s.y1);
            hit.y1 = Math.min(hit.y1, s.y1);
            hit.y2 = Math.max(hit.y2, s.y2);
            hit.xSum = (hit.xSum ?? hit.x * (hit.wSum ?? 1)) + s.x * sLen;
            hit.wSum = (hit.wSum ?? 1) + sLen;
            hit.x = hit.xSum / hit.wSum;
            hit.isDashed = hit.isDashed || s.isDashed;
        } else {
            const seg: VSeg = { ...s, xSum: s.x * Math.max(1, s.y2 - s.y1), wSum: Math.max(1, s.y2 - s.y1) };
            mergedV.push(seg);
            const list = vBuckets.get(Math.floor(seg.x / SEG_BUCKET));
            if (list) list.push(seg); else vBuckets.set(Math.floor(seg.x / SEG_BUCKET), [seg]);
        }
    }
    for (const m of mergedV) {
        lines.push({
            kind: 'V', style: m.isDashed ? 'dashed' : 'solid',
            x1: m.x / scale, y1: m.y1 / scale, x2: m.x / scale, y2: m.y2 / scale,
            len: (m.y2 - m.y1) / scale, angleDeg: 90
        });
    }

    // 由水平/垂直实线配对识别闭合矩形框
    const rects: OcrCadRect[] = [];
    const solidH = mergedH.filter(l => !l.isDashed);
    const solidV = mergedV.filter(l => !l.isDashed);
    for (let i = 0; i < solidH.length; i++) {
        for (let j = i + 1; j < solidH.length; j++) {
            const top = solidH[i], bot = solidH[j];
            const rh = bot.y - top.y;
            if (rh < 28 || rh > sh * 0.96) continue;
            const xL = Math.max(top.x1, bot.x1), xR = Math.min(top.x2, bot.x2);
            if (xR - xL < 28) continue;
            const hasL = solidV.some(v => Math.abs(v.x - xL) <= 10 && v.y1 <= top.y + 10 && v.y2 >= bot.y - 10);
            const hasR = solidV.some(v => Math.abs(v.x - xR) <= 10 && v.y1 <= top.y + 10 && v.y2 >= bot.y - 10);
            if (hasL && hasR) {
                const rx = xL / scale, ry = top.y / scale, rw = (xR - xL) / scale, rhScaled = rh / scale;
                const dup = rects.some(r => Math.abs(r.x - rx) < 16 && Math.abs(r.y - ry) < 16 && Math.abs(r.w - rw) < 20 && Math.abs(r.h - rhScaled) < 20);
                if (!dup) rects.push({ x: rx, y: ry, w: rw, h: rhScaled });
            }
        }
    }

    // 连通域径向方差检测圆/弧；先轻度剥离已确认长直线（避免中心线穿越导致连通域粘连），
    // 再对剩余弧段用最小二乘圆拟合兜底，使穿越中心线的圆孔也能被检出
    const circleInk = new Uint8Array(ink);
    for (const m of mergedH) {
        const y0 = Math.max(0, Math.round(m.y) - 1), y1 = Math.min(sh - 1, Math.round(m.y) + 1);
        const x0 = Math.max(0, Math.floor(m.x1)), x1 = Math.min(sw - 1, Math.ceil(m.x2));
        for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) circleInk[y * sw + x] = 0;
    }
    for (const m of mergedV) {
        const x0 = Math.max(0, Math.round(m.x) - 1), x1 = Math.min(sw - 1, Math.round(m.x) + 1);
        const y0 = Math.max(0, Math.floor(m.y1)), y1 = Math.min(sh - 1, Math.ceil(m.y2));
        for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) circleInk[y * sw + x] = 0;
    }
    const circles: OcrCadCircle[] = [];
    const addCircle = (ccx: number, ccy: number, cr: number, circularity: number): void => {
        const dup = circles.some(c => Math.hypot(c.cx - ccx, c.cy - ccy) < 18 && Math.abs(c.r - cr) < 12);
        if (!dup) circles.push({ cx: ccx, cy: ccy, r: cr, circularity });
    };
    const fitCircleKasa = (pts: [number, number][]): { cx: number; cy: number; r: number; rms: number; coverage: number } | null => {
        const n = pts.length;
        if (n < 6) return null;
        let mx = 0, my = 0;
        for (const [px, py] of pts) { mx += px; my += py; }
        mx /= n; my /= n;
        let Suu = 0, Suv = 0, Svv = 0, Suuu = 0, Svvv = 0, Suvv = 0, Svuu = 0;
        for (const [px, py] of pts) {
            const u = px - mx, v = py - my;
            const uu = u * u, vv = v * v;
            Suu += uu; Suv += u * v; Svv += vv;
            Suuu += uu * u; Svvv += vv * v; Suvv += uu * v; Svuu += v * uu;
        }
        const det = Suu * Svv - Suv * Suv;
        if (Math.abs(det) < 1e-6) return null;
        const b1 = 0.5 * (Suuu + Suvv), b2 = 0.5 * (Svvv + Svuu);
        const uc = (b1 * Svv - b2 * Suv) / det;
        const vc = (Suu * b2 - Suv * b1) / det;
        const cx = mx + uc, cy = my + vc;
        let rSum = 0;
        const angleBins = new Uint8Array(36);
        for (const [px, py] of pts) {
            const dx = px - cx, dy = py - cy;
            rSum += Math.hypot(dx, dy);
            const ang = Math.atan2(dy, dx);
            angleBins[Math.floor(((ang + Math.PI) / (2 * Math.PI)) * 36) % 36] = 1;
        }
        const r = rSum / n;
        let rmsSum = 0;
        for (const [px, py] of pts) { const d = Math.hypot(px - cx, py - cy) - r; rmsSum += d * d; }
        let covered = 0;
        for (const b of angleBins) covered += b;
        return { cx, cy, r, rms: Math.sqrt(rmsSum / n), coverage: covered / 36 };
    };
    /** 三点外接圆：用于校验 Kasa 拟合在短弧上的病态半径偏移（短弧 Kasa 会显著低估半径） */
    const fitCircleFrom3 = (pts: [number, number][]): { cx: number; cy: number; r: number } | null => {
        const n = pts.length;
        if (n < 3) return null;
        const step = Math.max(1, Math.floor(n / 64));
        const sub: [number, number][] = [];
        for (let i = 0; i < n; i += step) sub.push(pts[i]);
        if (sub.length < 3) return null;
        let ai = 0, bi = 1, maxD = -1;
        for (let i = 0; i < sub.length; i++) {
            for (let j = i + 1; j < sub.length; j++) {
                const d = (sub[i][0] - sub[j][0]) ** 2 + (sub[i][1] - sub[j][1]) ** 2;
                if (d > maxD) { maxD = d; ai = i; bi = j; }
            }
        }
        const a = sub[ai], b = sub[bi];
        let ci = -1, maxLineDist = -1;
        const abx = b[0] - a[0], aby = b[1] - a[1];
        const abLen = Math.hypot(abx, aby);
        if (abLen < 1e-6) return null;
        for (let i = 0; i < sub.length; i++) {
            if (i === ai || i === bi) continue;
            const d = Math.abs((sub[i][0] - a[0]) * aby - (sub[i][1] - a[1]) * abx) / abLen;
            if (d > maxLineDist) { maxLineDist = d; ci = i; }
        }
        if (ci < 0 || maxLineDist < 0.5) return null;
        const c = sub[ci];
        const d = 2 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1]));
        if (Math.abs(d) < 1e-6) return null;
        const a2 = a[0] * a[0] + a[1] * a[1], b2 = b[0] * b[0] + b[1] * b[1], c2 = c[0] * c[0] + c[1] * c[1];
        const cx = (a2 * (b[1] - c[1]) + b2 * (c[1] - a[1]) + c2 * (a[1] - b[1])) / d;
        const cy = (a2 * (c[0] - b[0]) + b2 * (a[0] - c[0]) + c2 * (b[0] - a[0])) / d;
        return { cx, cy, r: Math.hypot(a[0] - cx, a[1] - cy) };
    };
    const visited = new Uint8Array(sw * sh);
    const qx = new Int32Array(sw * sh);
    const qy = new Int32Array(sw * sh);
    for (let sy = 2; sy < sh - 2; sy++) {
        for (let sx = 2; sx < sw - 2; sx++) {
            const sidx = sy * sw + sx;
            if (!circleInk[sidx] || visited[sidx]) continue;
            let head = 0, tail = 0;
            qx[tail] = sx; qy[tail] = sy; tail++;
            visited[sidx] = 1;
            let minX = sx, maxX = sx, minY = sy, maxY = sy;
            const samplePts: [number, number][] = [];
            while (head < tail && tail < 6000) {
                const x = qx[head], y = qy[head]; head++;
                if (x < minX) minX = x; if (x > maxX) maxX = x;
                if (y < minY) minY = y; if (y > maxY) maxY = y;
                if (head % 2 === 0) samplePts.push([x, y]);
                for (let dy = -1; dy <= 1; dy++) {
                    const ny = y + dy;
                    if (ny < 0 || ny >= sh) continue;
                    for (let dx = -1; dx <= 1; dx++) {
                        const nx = x + dx;
                        if (nx < 0 || nx >= sw) continue;
                        const ni = ny * sw + nx;
                        if (circleInk[ni] && !visited[ni]) {
                            visited[ni] = 1; qx[tail] = nx; qy[tail] = ny; tail++;
                        }
                    }
                }
            }
            const bw = maxX - minX, bh = maxY - minY;
            if (tail < 14 || bw < 10 || bh < 10 || bw > sw * 0.6 || bh > sh * 0.6) continue;
            let accepted = false;
            // 路径 1：完整圆/近圆连通域径向方差
            const ratio = bw / Math.max(1, bh);
            if (ratio >= 0.72 && ratio <= 1.38) {
                const cx = (minX + maxX) * 0.5, cy = (minY + maxY) * 0.5;
                const rs = samplePts.map(([px, py]) => Math.hypot(px - cx, py - cy));
                if (rs.length) {
                    const meanR = rs.reduce((a, b) => a + b, 0) / rs.length;
                    if (meanR >= 7) {
                        const variance = rs.reduce((a, r) => a + (r - meanR) * (r - meanR), 0) / rs.length;
                        const cv = Math.sqrt(variance) / meanR;
                        if (cv < 0.145) {
                            addCircle(cx / scale, cy / scale, meanR / scale, Math.max(0, 1 - cv));
                            accepted = true;
                        }
                    }
                }
            }
            // 路径 2：中心线穿越圆被剥离后的弧段，用最小二乘圆拟合兜底（残差 + 半径上限 + 角度覆盖 + 三点外接圆一致性）
            if (!accepted && samplePts.length >= 8) {
                const fit = fitCircleKasa(samplePts);
                const tri = fit ? fitCircleFrom3(samplePts) : null;
                if (fit && tri && fit.r >= 7 && fit.r <= Math.max(bw, bh) * 2.5
                    && fit.rms / fit.r <= 0.12 && fit.coverage >= 0.18
                    && Math.abs(fit.r - tri.r) <= 0.15 * tri.r
                    && Math.hypot(fit.cx - tri.cx, fit.cy - tri.cy) <= 0.2 * tri.r) {
                    addCircle(fit.cx / scale, fit.cy / scale, fit.r / scale, Math.max(0, 1 - fit.rms / fit.r));
                }
            }
        }
    }

    // 斜线 / 倒角 / 加强筋：抠除 OCR 文字与已提取的 H/V 线段，按 6 个方向做 Hough 投影
    const diagInk = new Uint8Array(ink);
    for (const ln of lines) {
        const x0 = Math.max(0, Math.floor(Math.min(ln.x1, ln.x2) * scale) - 3);
        const x1 = Math.min(sw - 1, Math.ceil(Math.max(ln.x1, ln.x2) * scale) + 3);
        const y0 = Math.max(0, Math.floor(Math.min(ln.y1, ln.y2) * scale) - 3);
        const y1 = Math.min(sh - 1, Math.ceil(Math.max(ln.y1, ln.y2) * scale) + 3);
        for (let y = y0; y <= y1; y++) {
            const row = y * sw;
            for (let x = x0; x <= x1; x++) diagInk[row + x] = 0;
        }
    }
    const diagAngles = [30, 45, 60, 120, 135, 150];
    const diagCountBefore = lines.length;
    type DiagPt = { x: number; y: number; rho: number; t: number };
    for (const deg of diagAngles) {
        const rad = (deg * Math.PI) / 180;
        const cos = Math.cos(rad), sin = Math.sin(rad);
        const allPts: DiagPt[] = [];
        for (let y = 2; y < sh - 2; y += 2) {
            const rOff = y * sw;
            for (let x = 2; x < sw - 2; x += 2) {
                if (!diagInk[rOff + x]) continue;
                allPts.push({ x, y, rho: x * cos + y * sin, t: -sin * x + cos * y });
            }
        }
        if (allPts.length < 14) continue;
        // 按连续 rho 聚类（容差 5px）合并压在分箱边界的同一条斜线，避免被劈成两段
        allPts.sort((a, b) => a.rho - b.rho);
        const clusters: DiagPt[][] = [];
        let cur: DiagPt[] = [];
        let minRho = 0;
        for (const p of allPts) {
            if (!cur.length) { cur = [p]; minRho = p.rho; continue; }
            if (p.rho - minRho <= 5) cur.push(p);
            else { clusters.push(cur); cur = [p]; minRho = p.rho; }
        }
        if (cur.length) clusters.push(cur);
        for (const pts of clusters) {
            if (pts.length < 10) continue;
            // 沿切线方向 (-sin, cos) 排序后做连续段聚合
            pts.sort((a, b) => a.t - b.t);
            let segStart = pts[0], prev = pts[0], count = 1;
            const flush = (endPt: DiagPt, cnt: number): void => {
                const lenPx = Math.hypot(endPt.x - segStart.x, endPt.y - segStart.y);
                if (cnt >= 10 && lenPx >= Math.max(22, minLineLen * 0.65)) {
                    const x1 = segStart.x / scale, y1 = segStart.y / scale;
                    const x2 = endPt.x / scale, y2 = endPt.y / scale;
                    // 双向端点去重：顺序互换的重复斜线也视为同一条
                    const dup = lines.some(l => l.kind === 'D'
                        && ((Math.hypot(l.x1 - x1, l.y1 - y1) < 20 && Math.hypot(l.x2 - x2, l.y2 - y2) < 20)
                            || (Math.hypot(l.x1 - x2, l.y1 - y2) < 20 && Math.hypot(l.x2 - x1, l.y2 - y1) < 20)));
                    // deg 为 Hough 法线方向角，实际线段方向角需 +90° 并归一化到 [0,180)
                    const segAngle = (deg + 90) % 180;
                    if (!dup) lines.push({ kind: 'D', style: 'solid', x1, y1, x2, y2, len: lenPx / scale, angleDeg: segAngle });
                }
            };
            for (let i = 1; i < pts.length; i++) {
                const d = Math.hypot(pts[i].x - prev.x, pts[i].y - prev.y);
                if (d <= 12) { prev = pts[i]; count++; }
                else { flush(prev, count); segStart = pts[i]; prev = pts[i]; count = 1; }
            }
            flush(prev, count);
        }
    }
    const diagCount = lines.length - diagCountBefore;

    // 工程标注解析与最近图元关联（含斜线）
    const annotations = parseCadAnnotations(ocrItems);
    const links: OcrCadLink[] = [];
    for (const a of annotations) {
        let bestDist = Infinity;
        let target: { label: string; tx: number; ty: number } | null = null;
        for (let ci = 0; ci < circles.length; ci++) {
            const cir = circles[ci];
            const d = Math.abs(Math.hypot(a.cx - cir.cx, a.cy - cir.cy) - cir.r);
            const bias = a.type === 'DIA' || a.type === 'RAD' || a.type === 'THREAD' ? 0.55 : 1.0;
            if (d * bias < bestDist && d < 180) {
                bestDist = d * bias;
                target = { label: `圆 #${ci + 1} (r=${Math.round(cir.r)})`, tx: cir.cx, ty: cir.cy };
            }
        }
        for (let li = 0; li < lines.length; li++) {
            const ln = lines[li];
            // 点到线段最近垂距（而非中点距离），保证长线两端附近的标注正确关联
            const dx = ln.x2 - ln.x1, dy = ln.y2 - ln.y1;
            const len2 = dx * dx + dy * dy;
            let t = len2 > 1e-9 ? ((a.cx - ln.x1) * dx + (a.cy - ln.y1) * dy) / len2 : 0;
            t = Math.max(0, Math.min(1, t));
            const px = ln.x1 + t * dx, py = ln.y1 + t * dy;
            const d = Math.hypot(a.cx - px, a.cy - py);
            if (d < bestDist && d < 140) {
                bestDist = d;
                const dir = ln.kind === 'D' ? `斜线 ${ln.angleDeg}°` : ln.kind === 'H' ? '水平' : '垂直';
                target = { label: `${dir}${ln.style === 'dashed' ? '虚' : '实'}线 #${li + 1} (${Math.round(ln.len)}px)`, tx: px, ty: py };
            }
        }
        if (target) {
            a.linkedTo = target.label;
            links.push({ ax: a.cx, ay: a.cy, tx: target.tx, ty: target.ty, type: a.type, value: a.value });
        }
    }

    const solidCount = lines.filter(l => l.style === 'solid').length;
    const dashedCount = lines.filter(l => l.style === 'dashed').length;
    return { isDarkBg, lines, solidCount, dashedCount, diagCount, rects, circles, annotations, links };
}

/** 判断线段是否与某个已闭合矩形的边重合（导出/导入去重用） */
export function isRectEdgeLine(ln: OcrCadLine, rects: readonly OcrCadRect[], tol = 3): boolean {
    const isH = ln.kind === 'H' || Math.abs(ln.y1 - ln.y2) <= 1;
    const isV = ln.kind === 'V' || Math.abs(ln.x1 - ln.x2) <= 1;
    for (const r of rects) {
        const x0 = r.x, y0 = r.y, x1 = r.x + r.w, y1 = r.y + r.h;
        if (isH) {
            const y = (ln.y1 + ln.y2) * 0.5;
            if (Math.abs(y - y0) <= tol || Math.abs(y - y1) <= tol) {
                const a = Math.min(ln.x1, ln.x2), b = Math.max(ln.x1, ln.x2);
                if (Math.abs(a - x0) <= tol && Math.abs(b - x1) <= tol) return true;
            }
        }
        if (isV) {
            const x = (ln.x1 + ln.x2) * 0.5;
            if (Math.abs(x - x0) <= tol || Math.abs(x - x1) <= tol) {
                const a = Math.min(ln.y1, ln.y2), b = Math.max(ln.y1, ln.y2);
                if (Math.abs(a - y0) <= tol && Math.abs(b - y1) <= tol) return true;
            }
        }
    }
    return false;
}

export interface CadDxfExportOptions {
    /** R12 ASCII 兼容：为 true 时将非 ASCII 字符（Ø/中文）转义为 \U+XXXX（默认 false 保持原始文本兼容） */
    asciiEscape?: boolean;
}

function escapeDxfAscii(text: string): string {
    let out = '';
    for (const ch of text) {
        const cp = ch.codePointAt(0) ?? 0;
        if (cp < 128) out += ch;
        else if (cp <= 0xFFFF) out += `\\U+${cp.toString(16).toUpperCase().padStart(4, '0')}`;
        else {
            const hi = 0xD800 + ((cp - 0x10000) >> 10);
            const lo = 0xDC00 + ((cp - 0x10000) & 0x3FF);
            out += `\\U+${hi.toString(16).toUpperCase().padStart(4, '0')}\\U+${lo.toString(16).toUpperCase().padStart(4, '0')}`;
        }
    }
    return out;
}

/** 标准 AutoCAD R12 (AC1009) DXF：屏幕 Y 轴翻转 + DASHED 线型 + 5 个独立图层。
 *  注意：R12 原生为 ASCII 编码，Ø/中文等非 ASCII 字符在旧版 CAD 中可能乱码；可传 opts.asciiEscape=true 使用 \U+XXXX 转义。 */
export function exportCadToDXF(
    cad: OcrCadResult, ocrItems: readonly OcrCadTextItem[], origH: number, opts: CadDxfExportOptions = {}
): string {
    const f = (n: number): string => Number(n).toFixed(2);
    const fy = (y: number): string => (origH - y).toFixed(2);
    const safeTxt = (t: string): string => {
        const clean = String(t || '').replace(/[\r\n]+/g, ' ').trim();
        return opts.asciiEscape ? escapeDxfAscii(clean) : clean;
    };
    const out: string[] = [
        '0', 'SECTION', '2', 'HEADER',
        '9', '$ACADVER', '1', 'AC1009',
        '0', 'ENDSEC',
        '0', 'SECTION', '2', 'TABLES',
        '0', 'TABLE', '2', 'LTYPE', '70', '1',
        '0', 'LTYPE', '2', 'DASHED', '70', '0', '3', 'Dashed __ __ __', '72', '65', '73', '2', '40', '10.0', '49', '6.0', '49', '-4.0',
        '0', 'ENDTAB',
        '0', 'TABLE', '2', 'LAYER', '70', '5',
        '0', 'LAYER', '2', 'OUTLINE', '70', '0', '62', '7', '6', 'CONTINUOUS',
        '0', 'LAYER', '2', 'CENTER_DASH', '70', '0', '62', '2', '6', 'DASHED',
        '0', 'LAYER', '2', 'CIRCLES', '70', '0', '62', '1', '6', 'CONTINUOUS',
        '0', 'LAYER', '2', 'RECTS', '70', '0', '62', '3', '6', 'CONTINUOUS',
        '0', 'LAYER', '2', 'TEXT', '70', '0', '62', '4', '6', 'CONTINUOUS',
        '0', 'ENDTAB',
        '0', 'ENDSEC',
        '0', 'SECTION', '2', 'ENTITIES'
    ];

    for (const ln of cad.lines) {
        // 已由 RECTS 图层闭合矩形表达的 4 条边不再重复输出为独立 LINE
        if (isRectEdgeLine(ln, cad.rects)) continue;
        out.push(
            '0', 'LINE', '8', ln.style === 'dashed' ? 'CENTER_DASH' : 'OUTLINE',
            '10', f(ln.x1), '20', fy(ln.y1), '30', '0.0',
            '11', f(ln.x2), '21', fy(ln.y2), '31', '0.0'
        );
    }
    for (const r of cad.rects) {
        const pts: [number, number][] = [
            [r.x, r.y], [r.x + r.w, r.y], [r.x + r.w, r.y + r.h], [r.x, r.y + r.h]
        ];
        for (let i = 0; i < 4; i++) {
            const a = pts[i], b = pts[(i + 1) % 4];
            out.push(
                '0', 'LINE', '8', 'RECTS',
                '10', f(a[0]), '20', fy(a[1]), '30', '0.0',
                '11', f(b[0]), '21', fy(b[1]), '31', '0.0'
            );
        }
    }
    for (const cir of cad.circles) {
        out.push(
            '0', 'CIRCLE', '8', 'CIRCLES',
            '10', f(cir.cx), '20', fy(cir.cy), '30', '0.0',
            '40', f(cir.r)
        );
    }
    for (const it of ocrItems) {
        const txt = safeTxt(it.normText || it.text || '');
        if (!txt) continue;
        const [tx, ty] = it.unclipQuad ? it.unclipQuad[3] : [it.rx0 ?? 0, it.ry1 ?? 0];
        const th = Math.max(8, Math.round((it.h || 14) * 0.85));
        const rotDeg = (-((it.angle || 0) * 180) / Math.PI).toFixed(1);
        out.push(
            '0', 'TEXT', '8', 'TEXT',
            '10', f(tx), '20', fy(ty), '30', '0.0',
            '40', f(th), '50', rotDeg, '1', txt
        );
    }
    out.push('0', 'ENDSEC', '0', 'EOF');
    return out.join('\r\n');
}

/** 分层矢量 SVG：<g id="lines"> / rects / circles / text，可直接拖入矢量排版软件继续编辑 */
export function exportCadToSVG(
    cad: OcrCadResult, ocrItems: readonly OcrCadTextItem[], origW: number, origH: number
): string {
    const esc = (str: string): string => String(str || '')
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const linesSvg = cad.lines.filter(ln => !isRectEdgeLine(ln, cad.rects)).map(ln =>
        `<line x1="${ln.x1.toFixed(1)}" y1="${ln.y1.toFixed(1)}" x2="${ln.x2.toFixed(1)}" y2="${ln.y2.toFixed(1)}" stroke="${ln.style === 'dashed' ? '#d97706' : '#0f172a'}" stroke-width="${ln.style === 'dashed' ? 1.2 : 1.6}"${ln.style === 'dashed' ? ' stroke-dasharray="10,5,3,5"' : ''} />`
    ).join('\n    ');
    const rectsSvg = cad.rects.map(r =>
        `<rect x="${r.x.toFixed(1)}" y="${r.y.toFixed(1)}" width="${r.w.toFixed(1)}" height="${r.h.toFixed(1)}" fill="none" stroke="#059669" stroke-width="1.5" />`
    ).join('\n    ');
    const circlesSvg = cad.circles.map(c =>
        `<circle cx="${c.cx.toFixed(1)}" cy="${c.cy.toFixed(1)}" r="${c.r.toFixed(1)}" fill="none" stroke="#e11d48" stroke-width="1.6" />`
    ).join('\n    ');
    const textSvg = ocrItems.map(it => {
        const txt = (it.normText || it.text || '').trim();
        if (!txt) return '';
        const [tx, ty] = it.unclipQuad ? it.unclipQuad[3] : [it.rx0 ?? 0, it.ry1 ?? 0];
        const fs = Math.max(10, Math.round((it.h || 14) * 0.85));
        // 与 DXF 50 组码对齐：SVG rotate 角度与 DXF 旋转角一致（屏幕坐标系取反）
        const rotDeg = (-((it.angle || 0) * 180) / Math.PI).toFixed(1);
        return `<text x="${tx.toFixed(1)}" y="${ty.toFixed(1)}" font-family="Inter, monospace" font-size="${fs}" fill="#1e293b" transform="rotate(${rotDeg} ${tx.toFixed(1)} ${ty.toFixed(1)})">${esc(txt)}</text>`;
    }).filter(Boolean).join('\n    ');

    return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${origW} ${origH}" width="${origW}" height="${origH}">
  <rect width="100%" height="100%" fill="#ffffff" />
  <g id="lines">
    ${linesSvg}
  </g>
  <g id="rects">
    ${rectsSvg}
  </g>
  <g id="circles">
    ${circlesSvg}
  </g>
  <g id="text">
    ${textSvg}
  </g>
</svg>`;
}
