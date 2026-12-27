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
    { type: 'RAD', label: '半径', regex: /\bR\s?\d+(?:\.\d+)?/gi },
    { type: 'THREAD', label: '螺纹', regex: /\b(?:\d+[-×x])?M\d+(?:[×x]\d+(?:\.\d+)?)?/gi },
    { type: 'CHAMFER', label: '倒角', regex: /\bC\d+(?:\.\d+)?(?:[×x]\d+°?)?/gi },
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

interface HSeg { y: number; x1: number; x2: number; isDashed: boolean; }
interface VSeg { x: number; y1: number; y2: number; isDashed: boolean; }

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
    const rgbData = new Uint8Array(sw * sh * 3);

    let lumSum = 0;
    for (let y = 0; y < sh; y++) {
        const sy = Math.min(origH - 1, Math.floor(y / scale));
        for (let x = 0; x < sw; x++) {
            const sx = Math.min(origW - 1, Math.floor(x / scale));
            const si = (sy * origW + sx) * 4;
            const di = (y * sw + x) * 3;
            rgbData[di] = rgba[si]; rgbData[di + 1] = rgba[si + 1]; rgbData[di + 2] = rgba[si + 2];
            lumSum += 0.299 * rgba[si] + 0.587 * rgba[si + 1] + 0.114 * rgba[si + 2];
        }
    }
    const isDarkBg = lumSum / (sw * sh) < 115;
    const ink = new Uint8Array(sw * sh);
    for (let i = 0; i < sw * sh; i++) {
        const lum = 0.299 * rgbData[i * 3] + 0.587 * rgbData[i * 3 + 1] + 0.114 * rgbData[i * 3 + 2];
        ink[i] = isDarkBg ? (lum > 120 ? 1 : 0) : (lum < 150 ? 1 : 0);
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
    for (const s of hRows) {
        const hit = mergedH.find(m => Math.abs(m.y - s.y) <= 3 && Math.max(m.x1, s.x1) <= Math.min(m.x2, s.x2) + 8);
        if (hit) {
            hit.x1 = Math.min(hit.x1, s.x1);
            hit.x2 = Math.max(hit.x2, s.x2);
            hit.y = (hit.y + s.y) * 0.5;
            hit.isDashed = hit.isDashed || s.isDashed;
        } else mergedH.push({ ...s });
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
    for (const s of vCols) {
        const hit = mergedV.find(m => Math.abs(m.x - s.x) <= 3 && Math.max(m.y1, s.y1) <= Math.min(m.y2, s.y2) + 8);
        if (hit) {
            hit.y1 = Math.min(hit.y1, s.y1);
            hit.y2 = Math.max(hit.y2, s.y2);
            hit.x = (hit.x + s.x) * 0.5;
            hit.isDashed = hit.isDashed || s.isDashed;
        } else mergedV.push({ ...s });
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

    // 连通域径向方差检测圆/弧（std(r)/mean(r) < 0.145）
    const circles: OcrCadCircle[] = [];
    const visited = new Uint8Array(sw * sh);
    const qx = new Int32Array(sw * sh);
    const qy = new Int32Array(sw * sh);
    for (let sy = 2; sy < sh - 2; sy += 2) {
        for (let sx = 2; sx < sw - 2; sx += 2) {
            const sidx = sy * sw + sx;
            if (!ink[sidx] || visited[sidx]) continue;
            let head = 0, tail = 0;
            qx[tail] = sx; qy[tail] = sy; tail++;
            visited[sidx] = 1;
            let minX = sx, maxX = sx, minY = sy, maxY = sy;
            const samplePts: [number, number][] = [];
            while (head < tail && tail < 4500) {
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
                        if (ink[ni] && !visited[ni]) {
                            visited[ni] = 1; qx[tail] = nx; qy[tail] = ny; tail++;
                        }
                    }
                }
            }
            const bw = maxX - minX, bh = maxY - minY;
            if (tail < 24 || bw < 16 || bh < 16 || bw > sw * 0.6 || bh > sh * 0.6) continue;
            const ratio = bw / Math.max(1, bh);
            if (ratio < 0.72 || ratio > 1.38) continue;
            const cx = (minX + maxX) * 0.5, cy = (minY + maxY) * 0.5;
            const rs = samplePts.map(([px, py]) => Math.hypot(px - cx, py - cy));
            if (!rs.length) continue;
            const meanR = rs.reduce((a, b) => a + b, 0) / rs.length;
            if (meanR < 7) continue;
            const variance = rs.reduce((a, r) => a + (r - meanR) * (r - meanR), 0) / rs.length;
            const cv = Math.sqrt(variance) / meanR;
            if (cv < 0.145) {
                const ccx = cx / scale, ccy = cy / scale, cr = meanR / scale;
                const dup = circles.some(c => Math.hypot(c.cx - ccx, c.cy - ccy) < 18 && Math.abs(c.r - cr) < 12);
                if (!dup) circles.push({ cx: ccx, cy: ccy, r: cr, circularity: Math.max(0, 1 - cv) });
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
    for (const deg of diagAngles) {
        const rad = (deg * Math.PI) / 180;
        const cos = Math.cos(rad), sin = Math.sin(rad);
        const bins = new Map<number, [number, number][]>();
        for (let y = 2; y < sh - 2; y += 2) {
            const rOff = y * sw;
            for (let x = 2; x < sw - 2; x += 2) {
                if (!diagInk[rOff + x]) continue;
                const rho = Math.round((x * cos + y * sin) / 4);
                let bucket = bins.get(rho);
                if (!bucket) { bucket = []; bins.set(rho, bucket); }
                bucket.push([x, y]);
            }
        }
        for (const pts of bins.values()) {
            if (pts.length < 14) continue;
            // 沿切线方向 (-sin, cos) 排序后做连续段聚合
            pts.sort((a, b) => (-sin * a[0] + cos * a[1]) - (-sin * b[0] + cos * b[1]));
            let segStart = pts[0], prev = pts[0], count = 1;
            const flush = (endPt: [number, number], cnt: number): void => {
                const lenPx = Math.hypot(endPt[0] - segStart[0], endPt[1] - segStart[1]);
                if (cnt >= 10 && lenPx >= Math.max(22, minLineLen * 0.65)) {
                    const x1 = segStart[0] / scale, y1 = segStart[1] / scale;
                    const x2 = endPt[0] / scale, y2 = endPt[1] / scale;
                    const dup = lines.some(l => l.kind === 'D'
                        && Math.hypot(l.x1 - x1, l.y1 - y1) < 20 && Math.hypot(l.x2 - x2, l.y2 - y2) < 20);
                    if (!dup) lines.push({ kind: 'D', style: 'solid', x1, y1, x2, y2, len: lenPx / scale, angleDeg: deg });
                }
            };
            for (let i = 1; i < pts.length; i++) {
                const d = Math.hypot(pts[i][0] - prev[0], pts[i][1] - prev[1]);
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
            const mx = (ln.x1 + ln.x2) * 0.5, my = (ln.y1 + ln.y2) * 0.5;
            const d = Math.hypot(a.cx - mx, a.cy - my);
            if (d < bestDist && d < 140) {
                bestDist = d;
                const dir = ln.kind === 'D' ? `斜线 ${ln.angleDeg}°` : ln.kind === 'H' ? '水平' : '垂直';
                target = { label: `${dir}${ln.style === 'dashed' ? '虚' : '实'}线 #${li + 1} (${Math.round(ln.len)}px)`, tx: mx, ty: my };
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

/** 标准 AutoCAD R12 (AC1009) DXF：屏幕 Y 轴翻转 + DASHED 线型 + 5 个独立图层 */
export function exportCadToDXF(cad: OcrCadResult, ocrItems: readonly OcrCadTextItem[], origH: number): string {
    const f = (n: number): string => Number(n).toFixed(2);
    const fy = (y: number): string => (origH - y).toFixed(2);
    const safeTxt = (t: string): string => String(t || '').replace(/[\r\n]+/g, ' ').trim();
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
    const linesSvg = cad.lines.map(ln =>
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
        return `<text x="${tx.toFixed(1)}" y="${ty.toFixed(1)}" font-family="Inter, monospace" font-size="${fs}" fill="#1e293b">${esc(txt)}</text>`;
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
