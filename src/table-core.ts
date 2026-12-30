/* 原生表格纯布局与结构引擎：零 DOM 依赖，编辑器 DOM / PNG / SVG / PDF 四端唯一几何来源 */
import type {
    FontWeight, StrokeStyle, TableAlign, TableCell, TablePreset, TableSpec, TableVAlign, TextRun
} from './types';

export const MAX_TABLE_ROWS = 100;
export const MAX_TABLE_COLS = 30;
export const MAX_TABLE_DIAGONAL = 4;
const MIN_DIAG_FONT = 4;
const MIN_RATIO = 0.02;
const PRESETS: TablePreset[] = ['grid', 'threeLine', 'card', 'minimal'];
const ALIGNS: TableAlign[] = ['left', 'center', 'right'];
const VALIGNS: TableVAlign[] = ['top', 'middle', 'bottom'];
const BORDER_STYLES: StrokeStyle[] = ['solid', 'dashed', 'dotted'];
const FONT_WEIGHTS: FontWeight[] = [100, 300, 400, 500, 600, 700, 900];

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const finite = (v: unknown, d: number): number => {
    if (v === '' || v === null || v === undefined) return d;
    const n = Number(v);
    return Number.isFinite(n) ? n : d;
};
const round9 = (v: number): number => Math.round(v * 1e9) / 1e9;
const round3 = (v: number): number => Math.round(v * 1000) / 1000;
const HEX_RE = /^#[0-9a-fA-F]{6}$/;
const color = (v: unknown, d: string): string => {
    if (typeof v === 'string' && (v === 'transparent' || HEX_RE.test(v))) return v;
    return d;
};
const enumOf = <T extends string>(list: T[], v: unknown, d: T): T => (list.includes(v as T) ? (v as T) : d);
const rec = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? v as Record<string, unknown> : {});

export interface TableCellRect {
    r: number;
    c: number;
    x: number;
    y: number;
    w: number;
    h: number;
    rowSpan: number;
    colSpan: number;
    bgColor: string;
    textColor: string;
    align: TableAlign;
    vAlign: TableVAlign;
    fontSize: number;
    bold: boolean;
    fontWeight: FontWeight;
    lineHeight: number;
    lineSpacing: number;
    letterSpacing: number;
    padTop: number;
    padding: number;
    runs: TextRun[];
    fontFamily: string;
    italic: boolean;
    underline: boolean;
    isHeader: boolean;
    /** 斜线表头数量（0 表示普通单元格） */
    diagonal: number;
    /** 斜线表头各区域自适应标签框与字号 */
    diagRegions: TableDiagRegion[];
}

export interface TableDiagRegion {
    /** 未旋转文字框左上角（旋转模式下为绕中心旋转前的框位置） */
    x: number;
    y: number;
    w: number;
    h: number;
    /** 文字旋转角度（度，顺时针为正；水平模式为 0） */
    rotation: number;
    fontSize: number;
    text: string;
}

export interface TableBorderLine {
    x1: number;
    y1: number;
    x2: number;
    y2: number;
    width: number;
    color: string;
    style: StrokeStyle;
}

export interface TableLayout {
    cells: TableCellRect[];
    borders: TableBorderLine[];
    /** 列边缘 x 坐标，长度 cols + 1；末项严格等于 w */
    colX: number[];
    /** 行边缘 y 坐标，长度 rows + 1；末项严格等于 h */
    rowY: number[];
    width: number;
    height: number;
}

export interface CellRange { r1: number; c1: number; r2: number; c2: number; }

/** 四端统一的边框虚线 / 点线节奏 */
export function tableDashArray(width: number, style: StrokeStyle): string {
    if (style === 'dashed') return `${round3(width * 3)} ${round3(width * 2)}`;
    if (style === 'dotted') return `${round3(Math.max(0.1, width * 0.1))} ${round3(width * 1.8)}`;
    return '';
}

/** 归一化占比数组，保证长度与 sum === 1 */
export function normalizeRatios(raw: unknown, count: number, min = MIN_RATIO): number[] {
    const n = Math.max(1, Math.round(count));
    const src = Array.isArray(raw) ? raw : [];
    const vals: number[] = [];
    for (let i = 0; i < n; i++) {
        vals.push(Math.max(min, finite(src[i], 1 / n)));
    }
    const sum = vals.reduce((a, b) => a + b, 0);
    const out = vals.map(v => v / sum);
    let acc = 0;
    for (let i = 0; i < n - 1; i++) {
        out[i] = round9(out[i]);
        acc += out[i];
    }
    out[n - 1] = round9(Math.max(min / 2, 1 - acc));
    // 末项四舍五入后仍可能与 1 有 1e-6 偏差，强制补齐
    const total = out.reduce((a, b) => a + b, 0);
    out[n - 1] = round9(out[n - 1] + (1 - total));
    return out;
}

export interface TablePresetStyle {
    zebra: boolean;
    headerBg: string;
    headerTextColor: string;
    evenBg: string;
    oddBg: string;
    borderColor: string;
    borderWidth: number;
    borderStyle: StrokeStyle;
    cellPadding: number;
    fontSize: number;
    textColor: string;
}

export function presetStyleOf(preset: TablePreset): TablePresetStyle {
    switch (preset) {
        case 'threeLine':
            return {
                zebra: false, headerBg: '#ffffff', headerTextColor: '#111827',
                evenBg: '#ffffff', oddBg: '#ffffff', borderColor: '#111827',
                borderWidth: 1, borderStyle: 'solid', cellPadding: 8, fontSize: 14, textColor: '#1f2937'
            };
        case 'card':
            return {
                zebra: true, headerBg: '#2563eb', headerTextColor: '#ffffff',
                evenBg: '#ffffff', oddBg: '#f1f5f9', borderColor: '#dbeafe',
                borderWidth: 1, borderStyle: 'solid', cellPadding: 10, fontSize: 14, textColor: '#1e293b'
            };
        case 'minimal':
            return {
                zebra: false, headerBg: '#ffffff', headerTextColor: '#0f172a',
                evenBg: '#ffffff', oddBg: '#ffffff', borderColor: '#cbd5e1',
                borderWidth: 1, borderStyle: 'solid', cellPadding: 8, fontSize: 14, textColor: '#334155'
            };
        default:
            return {
                zebra: false, headerBg: '#f1f5f9', headerTextColor: '#0f172a',
                evenBg: '#ffffff', oddBg: '#ffffff', borderColor: '#94a3b8',
                borderWidth: 1, borderStyle: 'solid', cellPadding: 8, fontSize: 14, textColor: '#1e293b'
            };
    }
}

export function makeEmptyCell(): TableCell {
    return { runs: [], rowSpan: 1, colSpan: 1, mergedBy: null };
}

const cloneRuns = (runs: TextRun[]): TextRun[] => runs.map(r => ({
    text: r.text, bold: !!r.bold, italic: !!r.italic, underline: !!r.underline,
    color: typeof r.color === 'string' && (r.color === '' || HEX_RE.test(r.color)) ? r.color : ''
}));

/** 单元格纯文本（合并锚点读取自身 runs，被合并格为空） */
export function cellText(cell: TableCell | undefined): string {
    if (!cell) return '';
    return (cell.runs || []).map(r => r.text).join('').replace(/\r\n?/g, '\n');
}

/** 以纯文本替换单元格内容，返回新 spec（不修改输入） */
export function setCellText(spec: TableSpec, r: number, c: number, text: string): TableSpec {
    if (r < 0 || r >= spec.rows || c < 0 || c >= spec.cols) return spec;
    const next = cloneSpec(spec);
    const cell = next.cells[r][c];
    if (cell.mergedBy) {
        const [ar, ac] = cell.mergedBy;
        next.cells[ar][ac].runs = [{ text, bold: false, italic: false, underline: false, color: '' }];
    } else {
        cell.runs = [{ text, bold: false, italic: false, underline: false, color: '' }];
    }
    return next;
}

export function cloneSpec(spec: TableSpec): TableSpec {
    return {
        ...spec,
        colWidths: spec.colWidths.slice(),
        rowHeights: spec.rowHeights.slice(),
        cells: spec.cells.map(row => row.map(c => ({
            ...c,
            mergedBy: c.mergedBy ? [c.mergedBy[0], c.mergedBy[1]] : null,
            runs: cloneRuns(c.runs || [])
        })))
    };
}

/** 创建指定维度的表格；presetStyle 决定初始配色与线型 */
export function createTable(rows: number, cols: number, presetStyle: TablePreset = 'grid'): TableSpec {
    const r = clamp(Math.round(finite(rows, 3)), 1, MAX_TABLE_ROWS);
    const c = clamp(Math.round(finite(cols, 4)), 1, MAX_TABLE_COLS);
    const preset = enumOf(PRESETS, presetStyle, 'grid');
    const st = presetStyleOf(preset);
    const cells: TableCell[][] = [];
    for (let i = 0; i < r; i++) {
        const row: TableCell[] = [];
        for (let j = 0; j < c; j++) row.push(makeEmptyCell());
        cells.push(row);
    }
    return {
        rows: r, cols: c,
        colWidths: normalizeRatios(null, c),
        rowHeights: normalizeRatios(null, r),
        cells,
        presetStyle: preset,
        headerRows: 1,
        headerCols: 0,
        zebra: st.zebra,
        headerBg: st.headerBg,
        headerTextColor: st.headerTextColor,
        evenBg: st.evenBg,
        oddBg: st.oddBg,
        colStripe: false,
        colStripeHeader: false,
        evenColBg: '#ffffff',
        oddColBg: '#f1f5f9',
        borderColor: st.borderColor,
        borderWidth: st.borderWidth,
        borderStyle: st.borderStyle,
        cellPadding: st.cellPadding,
        fontFamily: 'sans-serif',
        fontSize: st.fontSize,
        textColor: st.textColor
    };
}

/** 一键切换风格预设：保留表格内容与行列结构 */
export function applyTablePreset(spec: TableSpec, preset: TablePreset): TableSpec {
    const next = cloneSpec(spec);
    const st = presetStyleOf(enumOf(PRESETS, preset, 'grid'));
    next.presetStyle = enumOf(PRESETS, preset, 'grid');
    Object.assign(next, st);
    return next;
}

/** 从 anchor[r][c]（每个格指向所属合并锚点）重建所有合并格的 rowSpan / colSpan / mergedBy，保证一致性 */
function rebuildSpans(cells: TableCell[][], anchors: [number, number][][], rows: number, cols: number): TableCell[][] {
    const out: TableCell[][] = [];
    for (let r = 0; r < rows; r++) {
        const row: TableCell[] = [];
        for (let c = 0; c < cols; c++) {
            const a = anchors[r][c];
            const cell = cells[r]?.[c] || makeEmptyCell();
            row.push({ ...cell, mergedBy: a[0] === r && a[1] === c ? null : [a[0], a[1]], rowSpan: 1, colSpan: 1 });
        }
        out.push(row);
    }
    // 锚点跨度 = 相同 anchor 的连续行列范围
    for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
            const a = anchors[r][c];
            if (a[0] !== r || a[1] !== c) continue;
            let spanR = 1;
            while (r + spanR < rows && anchors[r + spanR][c][0] === r && anchors[r + spanR][c][1] === c) spanR++;
            let spanC = 1;
            while (c + spanC < cols && anchors[r][c + spanC][0] === r && anchors[r][c + spanC][1] === c) spanC++;
            out[r][c].rowSpan = spanR;
            out[r][c].colSpan = spanC;
        }
    }
    return out;
}

/** 存档清洗：夹取数值、归一化占比、修复合并单元格坐标与跨度一致性 */
export function sanitizeTableSpec(raw: unknown): TableSpec {
    const o = rec(raw);
    const rows = clamp(Math.round(finite(o.rows, 3)), 1, MAX_TABLE_ROWS);
    const cols = clamp(Math.round(finite(o.cols, 4)), 1, MAX_TABLE_COLS);
    const preset = enumOf(PRESETS, o.presetStyle, 'grid');
    const st = presetStyleOf(preset);
    const base = createTable(rows, cols, preset);
    const rawCells = Array.isArray(o.cells) ? o.cells : [];
    const cells: TableCell[][] = [];
    for (let r = 0; r < rows; r++) {
        const rowRaw = Array.isArray(rawCells[r]) ? rawCells[r] as unknown[] : [];
        const row: TableCell[] = [];
        for (let c = 0; c < cols; c++) {
            const cr = rec(rowRaw[c]);
            const runsRaw = Array.isArray(cr.runs) ? cr.runs.slice(0, 200) : [];
            const runs: TextRun[] = runsRaw.slice(0, 50).map(item => {
                const rr = rec(item);
                return {
                    text: typeof rr.text === 'string' ? rr.text.slice(0, 4000).replace(/\r\n?/g, '\n') : '',
                    bold: rr.bold === true, italic: rr.italic === true, underline: rr.underline === true,
                    color: typeof rr.color === 'string' && (rr.color === '' || HEX_RE.test(rr.color)) ? rr.color : ''
                };
            });
            const cell: TableCell = {
                runs,
                rowSpan: 1, colSpan: 1, mergedBy: null
            };
            if (cr.bgColor !== undefined) cell.bgColor = color(cr.bgColor, '');
            if (cr.textColor !== undefined) cell.textColor = color(cr.textColor, '');
            if (ALIGNS.includes(cr.align as TableAlign)) cell.align = cr.align as TableAlign;
            if (VALIGNS.includes(cr.vAlign as TableVAlign)) cell.vAlign = cr.vAlign as TableVAlign;
            if (typeof cr.bold === 'boolean') cell.bold = cr.bold;
            if (FONT_WEIGHTS.includes(cr.fontWeight as FontWeight)) cell.fontWeight = cr.fontWeight as FontWeight;
            if (cr.fontSize !== undefined) cell.fontSize = clamp(round3(finite(cr.fontSize, base.fontSize)), 6, 200);
            if (cr.padTop !== undefined) cell.padTop = clamp(round3(finite(cr.padTop, 0)), 0, 200);
            if (typeof cr.fontFamily === 'string' && cr.fontFamily.length > 0 && cr.fontFamily.length < 200) cell.fontFamily = cr.fontFamily;
            if (cr.lineHeight !== undefined && cr.lineHeight !== null) cell.lineHeight = clamp(round3(finite(cr.lineHeight, 1.35)), 0.8, 3);
            if (typeof cr.italic === 'boolean') cell.italic = cr.italic;
            if (typeof cr.underline === 'boolean') cell.underline = cr.underline;
            if (cr.lineSpacing !== undefined && cr.lineSpacing !== null) cell.lineSpacing = clamp(round3(finite(cr.lineSpacing, 0)), 0, 100);
            if (cr.letterSpacing !== undefined && cr.letterSpacing !== null) cell.letterSpacing = clamp(round3(finite(cr.letterSpacing, 0)), -10, 60);
            const diag = clamp(Math.round(finite(cr.diagonal, 0)), 0, MAX_TABLE_DIAGONAL);
            if (diag > 0) cell.diagonal = diag;
            if (cr.diagonalLayout === 'radial' || cr.diagonalLayout === 'horizontal') cell.diagonalLayout = cr.diagonalLayout;
            row.push(cell);
        }
        cells.push(row);
    }
    const anchors: [number, number][][] = [];
    for (let r = 0; r < rows; r++) {
        const row: [number, number][] = [];
        for (let c = 0; c < cols; c++) {
            const cr = rec(rec(rawCells[r])[c]);
            let anchor: [number, number] = [r, c];
            if (Array.isArray(cr.mergedBy) && cr.mergedBy.length === 2) {
                const mr = Math.round(finite(cr.mergedBy[0], r));
                const mc = Math.round(finite(cr.mergedBy[1], c));
                if (mr >= 0 && mr < rows && mc >= 0 && mc < cols && !(mr === r && mc === c)) anchor = [mr, mc];
            }
            row.push(anchor);
        }
        anchors.push(row);
    }
    // 若同一行内声明了跨度的旧存档，按 rowSpan/colSpan 补齐锚点覆盖范围
    for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
            const cr = rec(rec(rawCells[r])[c]);
            const sr = clamp(Math.round(finite(cr.rowSpan, 1)), 1, rows - r);
            const sc = clamp(Math.round(finite(cr.colSpan, 1)), 1, cols - c);
            if (sr > 1 || sc > 1) {
                for (let dr = 0; dr < sr; dr++) {
                    for (let dc = 0; dc < sc; dc++) {
                        if (dr || dc) anchors[r + dr][c + dc] = [r, c];
                    }
                }
            }
        }
    }
    const fixedCells = rebuildSpans(cells, anchors, rows, cols);
    // 锚点文字为空但周边被合并格带文字时，保留锚点文字；被合并格文字并入锚点
    for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
            const cell = fixedCells[r][c];
            if (!cell.mergedBy) continue;
            const [ar, ac] = cell.mergedBy;
            const t = cellText(cell);
            if (t) {
                const anchor = fixedCells[ar][ac];
                const at = cellText(anchor);
                if (!at) anchor.runs = cell.runs;
                cell.runs = [];
            }
        }
    }
    return {
        rows, cols,
        colWidths: normalizeRatios(o.colWidths, cols),
        rowHeights: normalizeRatios(o.rowHeights, rows),
        cells: fixedCells,
        presetStyle: preset,
        headerRows: clamp(Math.round(finite(o.headerRows, 1)), 0, rows),
        headerCols: clamp(Math.round(finite(o.headerCols, 0)), 0, cols),
        zebra: typeof o.zebra === 'boolean' ? o.zebra : st.zebra,
        headerBg: color(o.headerBg, st.headerBg),
        headerTextColor: color(o.headerTextColor, st.headerTextColor),
        evenBg: color(o.evenBg, st.evenBg),
        oddBg: color(o.oddBg, st.oddBg),
        colStripe: o.colStripe === true,
        colStripeHeader: o.colStripeHeader === true,
        evenColBg: color(o.evenColBg, '#ffffff'),
        oddColBg: color(o.oddColBg, '#f1f5f9'),
        borderColor: color(o.borderColor, st.borderColor),
        borderWidth: clamp(round3(finite(o.borderWidth, st.borderWidth)), 0, 12),
        borderStyle: enumOf(BORDER_STYLES, o.borderStyle, st.borderStyle),
        cellPadding: clamp(round3(finite(o.cellPadding, st.cellPadding)), 0, 60),
        fontFamily: typeof o.fontFamily === 'string' && o.fontFamily.length < 200 ? o.fontFamily : 'sans-serif',
        fontSize: clamp(round3(finite(o.fontSize, st.fontSize)), 6, 120),
        textColor: color(o.textColor, st.textColor),
        lineHeight: o.lineHeight !== undefined ? clamp(round3(finite(o.lineHeight, 1.35)), 0.8, 3) : undefined,
        lineSpacing: o.lineSpacing !== undefined ? clamp(round3(finite(o.lineSpacing, 0)), 0, 100) : undefined,
        letterSpacing: o.letterSpacing !== undefined ? clamp(round3(finite(o.letterSpacing, 0)), -10, 60) : undefined
    };
}


interface DiagPoint { x: number; y: number; }

/** 三角形在水平线 y 处的截线区间 */
function triangleXRange(a: DiagPoint, b: DiagPoint, c: DiagPoint, y: number): [number, number] | null {
    const xs: number[] = [];
    const edges: [DiagPoint, DiagPoint][] = [[a, b], [b, c], [c, a]];
    for (const [p1, p2] of edges) {
        if (Math.abs(p1.y - p2.y) < 1e-9) {
            if (Math.abs(y - p1.y) < 1e-6) { xs.push(p1.x, p2.x); }
            continue;
        }
        const t = (y - p1.y) / (p2.y - p1.y);
        if (t >= -1e-6 && t <= 1 + 1e-6) xs.push(p1.x + (p2.x - p1.x) * t);
    }
    if (xs.length < 2) return null;
    return [Math.min(...xs), Math.max(...xs)];
}

/** 在三角形斜线区域内求面积最大的轴对齐文字框（按水平带扫描），并限制在单元格内边距范围内 */
function triangleLabelBox(a: DiagPoint, b: DiagPoint, c: DiagPoint,
    bounds: { minX: number; minY: number; maxX: number; maxY: number }): { x: number; y: number; w: number; h: number } {
    const ys = [a.y, b.y, c.y];
    const yMin = Math.max(Math.min(...ys), bounds.minY);
    const yMax = Math.min(Math.max(...ys), bounds.maxY);
    if (yMax <= yMin) {
        const cx = (a.x + b.x + c.x) / 3, cy = (a.y + b.y + c.y) / 3;
        return { x: cx - 1, y: cy - 1, w: 2, h: 2 };
    }
    const STEPS = 24;
    let best = { area: -1, x: 0, y: yMin, w: 0, h: yMax - yMin };
    for (let i = 0; i < STEPS; i++) {
        const ya = yMin + (yMax - yMin) * i / STEPS;
        for (let j = i + 1; j <= STEPS; j++) {
            const yb = yMin + (yMax - yMin) * j / STEPS;
            if (yb <= ya) continue;
            let left = -Infinity, right = Infinity, ok = true;
            const probes = [ya, yb, ...ys.filter(v => v > ya + 1e-9 && v < yb - 1e-9)];
            for (const y of probes) {
                const range = triangleXRange(a, b, c, y);
                if (!range) { ok = false; break; }
                left = Math.max(left, Math.max(range[0], bounds.minX));
                right = Math.min(right, Math.min(range[1], bounds.maxX));
            }
            if (!ok || right <= left) continue;
            const area = (right - left) * (yb - ya);
            if (area > best.area) best = { area, x: left, y: ya, w: right - left, h: yb - ya };
        }
    }
    if (best.area <= 0) {
        const cx = (a.x + b.x + c.x) / 3, cy = (a.y + b.y + c.y) / 3;
        return { x: cx - 1, y: cy - 1, w: 2, h: 2 };
    }
    // 微小内缩，避免文字框尖角恰好压在斜线上
    const inset = Math.min(0.5, best.w / 8, best.h / 8);
    const w = Math.max(1, best.w - inset * 2);
    const h = Math.max(1, best.h - inset * 2);
    return { x: best.x + inset, y: best.y + inset, w, h };
}

/** 估算给定字号下的换行行数（宽字符 1.02em、窄字符 0.62em 保守估计，并预留安全边距） */
function estimateDiagLines(text: string, fs: number, boxW: number, boxH: number,
    letterSpacing = 0, lineSpacing = 0): { lines: number; fits: boolean } {
    const usable = Math.max(1, boxW - 2);
    let lineCount = 0;
    let ok = true;
    for (const para of text.split('\n')) {
        let lines = 1;
        let w = 0;
        for (const ch of para) {
            const cp = ch.codePointAt(0) || 0;
            const cw = cp > 0x2e7f ? fs * 1.02 : (ch === ' ' ? fs * 0.35 : fs * 0.62);
            const gap = w > 0 ? letterSpacing : 0;
            if (cw > usable + 0.01) ok = false;
            if (w > 0 && w + gap + cw > usable + 0.01) { lines++; w = cw; } else w += gap + cw;
        }
        lineCount += lines;
    }
    const lineBox = fs * 1.2 + Math.max(0, lineSpacing);
    const fits = ok && lineCount * lineBox + 0.6 <= boxH + 0.01;
    return { lines: lineCount, fits };
}

/** 为整个斜线表头选择统一字号：所有区域共用同一字号，取能完整容纳全部文字的最大值 */
function fitDiagFontSize(labels: string[], boxes: Array<{ w: number; h: number }>, baseFont: number,
    letterSpacing = 0, lineSpacing = 0): number {
    const active = labels
        .map((text, i) => ({ text, box: boxes[i] }))
        .filter(item => !!item.text.trim());
    if (!active.length) return round3(Math.max(MIN_DIAG_FONT, baseFont));
    const maxFs = Math.max(MIN_DIAG_FONT, baseFont);
    let best: { fs: number; score: number } | null = null;
    for (let fs = maxFs; fs >= MIN_DIAG_FONT - 1e-6; fs -= 0.5) {
        let fitsAll = true;
        let worstLines = 1;
        for (const item of active) {
            const est = estimateDiagLines(item.text, fs, item.box.w, item.box.h, letterSpacing, lineSpacing);
            if (!est.fits) { fitsAll = false; break; }
            worstLines = Math.max(worstLines, est.lines);
        }
        if (!fitsAll) continue;
        // 尽量让所有区域都单行显示，避免为了大字把某个区域拆成孤字多行
        const score = worstLines <= 1 ? fs : fs / (1 + 0.5 * (worstLines - 1));
        if (!best || score > best.score + 1e-9) best = { fs, score };
    }
    return best ? round3(best.fs) : MIN_DIAG_FONT;
}

/** 文字在 1px 字号下的最宽单行估算宽度（宽字符 1.02em、窄字符 0.62em） */
function diagTextUnitWidth(text: string): number {
    let maxW = 0;
    for (const para of text.split('\n')) {
        let w = 0;
        for (const ch of para) {
            const cp = ch.codePointAt(0) || 0;
            w += cp > 0x2e7f ? 1.02 : (ch === ' ' ? 0.35 : 0.62);
        }
        maxW = Math.max(maxW, w);
    }
    return Math.max(1, maxW);
}

/** 在三角形斜线区域内求沿辐射方向旋转的文字框：按文字长宽比选可容纳字号最大的矩形 */
function radialRegion(p0: DiagPoint, bk: DiagPoint, bk1: DiagPoint,
    bounds: { minX: number; minY: number; maxX: number; maxY: number },
    text: string, letterSpacing = 0, lineSpacing = 0): { x: number; y: number; w: number; h: number; rotation: number } {
    const l1 = Math.hypot(bk.x - p0.x, bk.y - p0.y);
    const l2 = Math.hypot(bk1.x - p0.x, bk1.y - p0.y);
    if (l1 < 1e-6 || l2 < 1e-6) {
        const box = triangleLabelBox(p0, bk, bk1, bounds);
        return { ...box, rotation: 0 };
    }
    const d1 = { x: (bk.x - p0.x) / l1, y: (bk.y - p0.y) / l1 };
    const d2 = { x: (bk1.x - p0.x) / l2, y: (bk1.y - p0.y) / l2 };
    let sx = d1.x + d2.x, sy = d1.y + d2.y;
    const sn = Math.hypot(sx, sy);
    if (sn < 1e-6) {
        const box = triangleLabelBox(p0, bk, bk1, bounds);
        return { ...box, rotation: 0 };
    }
    sx /= sn; sy /= sn;
    let theta = Math.atan2(sy, sx);
    // 文字保持正立易读：旋转角归一化到 (-90°, 90°]
    if (theta > Math.PI / 2) theta -= Math.PI;
    else if (theta <= -Math.PI / 2) theta += Math.PI;
    const ux = Math.cos(theta), uy = Math.sin(theta);
    const vx = -uy, vy = ux;
    const toLocal = (pt: DiagPoint): DiagPoint => {
        const dx = pt.x - p0.x, dy = pt.y - p0.y;
        return { x: dx * ux + dy * uy, y: dx * vx + dy * vy };
    };
    const la = toLocal(p0), lb = toLocal(bk), lc = toLocal(bk1);
    const ys = [la.y, lb.y, lc.y];
    const yMin = Math.min(...ys), yMax = Math.max(...ys);
    const unitW = diagTextUnitWidth(text);
    const maxChars = text.split('\n').reduce((m, para) => Math.max(m, Array.from(para).length), 0);
    const toScreen = (lx: number, ly: number): DiagPoint => ({
        x: p0.x + ux * lx + vx * ly,
        y: p0.y + uy * lx + vy * ly
    });
    const cornersInside = (lx0: number, lx1: number, ly0: number, ly1: number): boolean => {
        const pts = [toScreen(lx0, ly0), toScreen(lx1, ly0), toScreen(lx0, ly1), toScreen(lx1, ly1)];
        return pts.every(pt => pt.x >= bounds.minX - 1e-6 && pt.x <= bounds.maxX + 1e-6
            && pt.y >= bounds.minY - 1e-6 && pt.y <= bounds.maxY + 1e-6);
    };
    // 在局部坐标系扫描水平带：以“可容纳字号 = min(宽度/文字宽度, 高度/行高)”为目标
    const STEPS = 28;
    const inset = 1;
    let best: { score: number; x: number; y: number; w: number; h: number } | null = null;
    for (let i = 0; i < STEPS; i++) {
        if (yMax <= yMin) break;
        const ya = yMin + (yMax - yMin) * i / STEPS;
        for (let j = i + 1; j <= STEPS; j++) {
            const yb = yMin + (yMax - yMin) * j / STEPS;
            if (yb <= ya) continue;
            let left = -Infinity, right = Infinity, ok = true;
            const probes = [ya, yb, ...ys.filter(v => v > ya + 1e-9 && v < yb - 1e-9)];
            for (const y of probes) {
                const range = triangleXRange(la, lb, lc, y);
                if (!range) { ok = false; break; }
                left = Math.max(left, range[0]);
                right = Math.min(right, range[1]);
            }
            if (!ok || right <= left) continue;
            let l = left + inset, r = right - inset, t = ya + inset, b = yb - inset;
            if (r - l <= 0.5 || b - t <= 0.5) continue;
            if (!cornersInside(l, r, t, b)) {
                // 越出单元格内边距时优先收窄文字长度（保持行高），仍放不下再整体等比缩小
                const cx = (l + r) / 2, cy = (t + b) / 2;
                let lo = 0, hi = 1;
                for (let k = 0; k < 18; k++) {
                    const mid = (lo + hi) / 2;
                    if (cornersInside(cx - (cx - l) * mid, cx + (r - cx) * mid, t, b)) lo = mid; else hi = mid;
                }
                if (lo > 0.15) {
                    l = cx - (cx - l) * lo; r = cx + (r - cx) * lo;
                } else {
                    let loS = 0, hiS = 1;
                    const hw = (r - l) / 2, hh = (b - t) / 2;
                    for (let k = 0; k < 18; k++) {
                        const mid = (loS + hiS) / 2;
                        if (cornersInside(cx - hw * mid, cx + hw * mid, cy - hh * mid, cy + hh * mid)) loS = mid; else hiS = mid;
                    }
                    if (loS <= 0.15) continue;
                    l = cx - hw * loS; r = cx + hw * loS;
                    t = cy - hh * loS; b = cy + hh * loS;
                }
            }
            const w = r - l;
            const h = b - t;
            if (w <= 0.5 || h <= 0.5) continue;
            const widthBudget = w - Math.max(0, maxChars - 1) * letterSpacing;
            const heightBudget = h - Math.max(0, lineSpacing) - 0.6;
            const score = Math.min(widthBudget / unitW, heightBudget / 1.2);
            if (!best || score > best.score + 1e-9) {
                best = { score, x: l, y: t, w, h };
            }
        }
    }
    if (!best) {
        // 极小格兜底：退化为最大内接矩形并在必要时缩放到单元格内边距
        const inf = 1e9;
        let rect = triangleLabelBox(la, lb, lc, { minX: -inf, minY: -inf, maxX: inf, maxY: inf });
        const lcx = rect.x + rect.w / 2, lcy = rect.y + rect.h / 2;
        const center = toScreen(lcx, lcy);
        const inside = (hw: number, hh: number): boolean => cornersInside(
            lcx - hw, lcx + hw, lcy - hh, lcy + hh);
        let hw = rect.w / 2, hh = rect.h / 2;
        if (!inside(hw, hh)) {
            let lo = 0, hi = 1;
            for (let i = 0; i < 20; i++) {
                const mid = (lo + hi) / 2;
                if (inside(hw * mid, hh * mid)) lo = mid; else hi = mid;
            }
            hw *= lo; hh *= lo;
        }
        if (hw <= 0.5 || hh <= 0.5) {
            const box = triangleLabelBox(p0, bk, bk1, bounds);
            return { ...box, rotation: 0 };
        }
        return {
            x: center.x - hw, y: center.y - hh, w: hw * 2, h: hh * 2,
            rotation: round3(theta * 180 / Math.PI)
        };
    }
    const lcx = best.x + best.w / 2, lcy = best.y + best.h / 2;
    const center = toScreen(lcx, lcy);
    return {
        x: center.x - best.w / 2, y: center.y - best.h / 2, w: best.w, h: best.h,
        rotation: round3(theta * 180 / Math.PI)
    };
}

/** 生成单元格斜线表头几何：N 条斜线从左上角放射到右/下边，划分 N+1 个文字区域 */
function buildDiagonal(cellX: number, cellY: number, cellW: number, cellH: number, n: number, text: string,
    baseFont: number, lineColor: string, lineWidth: number, layout: 'horizontal' | 'radial' = 'horizontal',
    lineSpacing = 0, letterSpacing = 0): { lines: TableBorderLine[]; regions: TableDiagRegion[] } {
    const p0: DiagPoint = { x: cellX, y: cellY };
    const far: DiagPoint[] = [{ x: cellX + cellW, y: cellY }];
    for (let i = 1; i <= n; i++) {
        const t = i / (n + 1);
        if (t <= 0.5) far.push({ x: cellX + cellW, y: cellY + cellH * (2 * t) });
        else far.push({ x: cellX + cellW * (2 * (1 - t)), y: cellY + cellH });
    }
    far.push({ x: cellX, y: cellY + cellH });
    const lines: TableBorderLine[] = [];
    for (let i = 1; i <= n; i++) {
        lines.push({
            x1: p0.x, y1: p0.y, x2: far[i].x, y2: far[i].y,
            width: Math.max(1, lineWidth), color: lineColor, style: 'solid'
        });
    }
    const rawLabels = text.replace(/\r\n?/g, '\n').split('\n');
    const labels: string[] = [];
    for (let i = 0; i <= n; i++) labels.push(rawLabels[i] ?? '');
    if (rawLabels.length > n + 1) labels[n] = rawLabels.slice(n).join('\n');
    // 文字框与单元格四边至少保留 pad 间距，避免贴边或被边框裁切；内缩边界内直接求最大可用文字框
    let pad = Math.max(3, Math.min(5, Math.min(cellW, cellH) * 0.055));
    pad = Math.min(pad, cellW / 4, cellH / 4);
    const bounds = { minX: cellX + pad, minY: cellY + pad, maxX: cellX + cellW - pad, maxY: cellY + cellH - pad };
    const boxes = labels.map((label, i) => layout === 'radial'
        ? radialRegion(p0, far[i], far[i + 1], bounds, label, letterSpacing, lineSpacing)
        : { ...triangleLabelBox(p0, far[i], far[i + 1], bounds), rotation: 0 });
    // 同一单元格内所有斜线区域文字使用统一字号，避免各区域一大一小
    const commonFont = fitDiagFontSize(labels, boxes, baseFont, letterSpacing, lineSpacing);
    const regions: TableDiagRegion[] = labels.map((label, i) => ({
        x: boxes[i].x, y: boxes[i].y, w: boxes[i].w, h: boxes[i].h,
        rotation: boxes[i].rotation,
        fontSize: commonFont,
        text: label
    }));
    return { lines, regions };
}

/** 唯一几何入口：所有可见单元格矩形 + 边框线段 */
export function computeTableLayout(spec: TableSpec, w: number, h: number): TableLayout {
    const width = Math.max(1, finite(w, 1));
    const height = Math.max(1, finite(h, 1));
    const rows = spec.rows, cols = spec.cols;
    const colX = [0];
    let acc = 0;
    for (let c = 0; c < cols - 1; c++) {
        acc += spec.colWidths[c] || 0;
        colX.push(round9(acc * width));
    }
    colX.push(width);
    const rowY = [0];
    acc = 0;
    for (let r = 0; r < rows - 1; r++) {
        acc += spec.rowHeights[r] || 0;
        rowY.push(round9(acc * height));
    }
    rowY.push(height);

    const cells: TableCellRect[] = [];
    const diagBorders: TableBorderLine[] = [];
    for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
            const cell = spec.cells[r]?.[c];
            if (!cell || (cell.mergedBy && (cell.mergedBy[0] !== r || cell.mergedBy[1] !== c))) continue;
            const rowSpan = clamp(cell.rowSpan || 1, 1, rows - r);
            const colSpan = clamp(cell.colSpan || 1, 1, cols - c);
            const isHeader = r < spec.headerRows || c < spec.headerCols;
            // 底色优先级：单元格显式覆盖 > 列交替底色（表头是否参与由 colStripeHeader 决定）> 表头底色 / 行交替底色
            const colOn = spec.colStripe === true;
            const colBandApplies = colOn && (!isHeader || spec.colStripeHeader === true);
            const baseBg = colBandApplies
                ? (c % 2 === 0 ? spec.evenColBg : spec.oddColBg)
                : (isHeader ? spec.headerBg : (r % 2 === 0 ? spec.evenBg : spec.oddBg));
            const bg = cell.bgColor !== undefined && cell.bgColor !== null ? cell.bgColor : baseBg;
            const textColor = cell.textColor !== undefined && cell.textColor !== null ? cell.textColor
                : isHeader ? spec.headerTextColor : spec.textColor;
            const cellItalic = cell.italic === true;
            const cellUnderline = cell.underline === true;
            const runs = (cell.runs || []).map(run => (cellItalic || cellUnderline)
                ? { ...run, italic: run.italic || cellItalic, underline: run.underline || cellUnderline }
                : run);
            const cellX = colX[c], cellY = rowY[r];
            const cellW = Math.max(0, colX[Math.min(cols, c + colSpan)] - colX[c]);
            const cellH = Math.max(0, rowY[Math.min(rows, r + rowSpan)] - rowY[r]);
            const cellFontSize = cell.fontSize !== undefined && cell.fontSize !== null ? cell.fontSize : spec.fontSize;
            const cellLineSpacing = cell.lineSpacing !== undefined && cell.lineSpacing !== null ? cell.lineSpacing : (spec.lineSpacing ?? 0);
            const cellLetterSpacing = cell.letterSpacing !== undefined && cell.letterSpacing !== null ? cell.letterSpacing : (spec.letterSpacing ?? 0);
            const diagCount = clamp(Math.round(finite(cell.diagonal, 0)), 0, MAX_TABLE_DIAGONAL);
            const diag = diagCount > 0
                ? buildDiagonal(cellX, cellY, cellW, cellH, diagCount, cellText(cell), cellFontSize,
                    spec.borderColor === 'transparent' ? textColor : spec.borderColor,
                    spec.borderWidth > 0 ? spec.borderWidth : 1,
                    cell.diagonalLayout === 'radial' ? 'radial' : 'horizontal',
                    cellLineSpacing, cellLetterSpacing)
                : { lines: [], regions: [] };
            if (diag.lines.length) diagBorders.push(...diag.lines);
            cells.push({
                r, c,
                x: cellX, y: cellY,
                w: cellW,
                h: cellH,
                rowSpan, colSpan,
                bgColor: bg,
                textColor,
                align: cell.align || (c < spec.headerCols ? 'center' : 'left'),
                vAlign: cell.vAlign || 'middle',
                fontSize: cellFontSize,
                bold: typeof cell.bold === 'boolean' ? cell.bold : isHeader,
                fontWeight: cell.fontWeight ?? (typeof cell.bold === 'boolean' ? (cell.bold ? 700 : 400) : (isHeader ? 700 : 400)),
                lineHeight: cell.lineHeight ?? spec.lineHeight ?? 1.35,
                lineSpacing: cellLineSpacing,
                letterSpacing: cellLetterSpacing,
                padTop: cell.padTop ?? 0,
                padding: spec.cellPadding,
                runs,
                fontFamily: cell.fontFamily || spec.fontFamily,
                italic: cellItalic,
                underline: cellUnderline,
                isHeader,
                diagonal: diagCount,
                diagRegions: diag.regions
            });
        }
    }

    // 边框生成：按风格决定线集，合并跨过的内部线段自动省略
    const borders: TableBorderLine[] = [];
    const bw = spec.borderWidth;
    const bc = spec.borderColor;
    const bs = spec.borderStyle;
    const push = (x1: number, y1: number, x2: number, y2: number, width = bw, style = bs): void => {
        if (width <= 0) return;
        borders.push({ x1, y1, x2, y2, width, color: bc, style });
    };
    const anchorAt = (r: number, c: number): [number, number] => {
        const cell = spec.cells[r]?.[c];
        return cell?.mergedBy ? [cell.mergedBy[0], cell.mergedBy[1]] : [r, c];
    };
    /** 列边界 c 是否被第 r 行的某个横向合并格跨过 */
    const crossesCol = (r: number, c: number): boolean => {
        const [ar, ac] = anchorAt(r, c - 1);
        if (ac < c && (spec.cells[ar]?.[ac]?.colSpan || 1) > c - ac) return true;
        const [ar2, ac2] = anchorAt(r, c);
        return ac2 < c && (spec.cells[ar2]?.[ac2]?.colSpan || 1) > c - ac2;
    };
    /** 行边界 r 是否被第 c 列的某个纵向合并格跨过 */
    const crossesRow = (r: number, c: number): boolean => {
        const [ar, ac] = anchorAt(r - 1, c);
        if (ar < r && (spec.cells[ar]?.[ac]?.rowSpan || 1) > r - ar) return true;
        const [ar2, ac2] = anchorAt(r, c);
        return ar2 < r && (spec.cells[ar2]?.[ac2]?.rowSpan || 1) > r - ar2;
    };
    if (spec.presetStyle === 'threeLine') {
        const bold = Math.max(2, bw * 2);
        push(0, 0, width, 0, bold);
        push(0, height, width, height, bold);
        if (spec.headerRows > 0 && spec.headerRows < rows) {
            push(0, rowY[spec.headerRows], width, rowY[spec.headerRows], Math.max(1.5, bw * 1.5));
        }
    } else if (spec.presetStyle === 'minimal') {
        for (let r = 1; r < rows; r++) {
            for (let c = 0; c < cols; c++) {
                if (!crossesRow(r, c)) push(colX[c], rowY[r], colX[c + 1], rowY[r]);
            }
        }
    } else if (spec.presetStyle === 'card') {
        for (let r = 1; r < rows; r++) {
            for (let c = 0; c < cols; c++) {
                if (!crossesRow(r, c)) push(colX[c], rowY[r], colX[c + 1], rowY[r], Math.max(0.5, bw * 0.6));
            }
        }
        const thin = Math.max(0.5, bw * 0.6);
        push(0, 0, width, 0, thin); push(0, height, width, height, thin);
        push(0, 0, 0, height, thin); push(width, 0, width, height, thin);
    } else {
        // grid：完整网格（含外框），尊重合并跨度
        push(0, 0, width, 0); push(0, height, width, height);
        push(0, 0, 0, height); push(width, 0, width, height);
        for (let c = 1; c < cols; c++) {
            for (let r = 0; r < rows; r++) {
                if (!crossesCol(r, c)) push(colX[c], rowY[r], colX[c], rowY[r + 1]);
            }
        }
        for (let r = 1; r < rows; r++) {
            for (let c = 0; c < cols; c++) {
                if (!crossesRow(r, c)) push(colX[c], rowY[r], colX[c + 1], rowY[r]);
            }
        }
    }
    // 斜线表头线条追加在边框之后，四端共用同一几何
    borders.push(...diagBorders);
    return { cells, borders, colX, rowY, width, height };
}

function anchorsOf(spec: TableSpec): [number, number][][] {
    const out: [number, number][][] = [];
    for (let r = 0; r < spec.rows; r++) {
        const row: [number, number][] = [];
        for (let c = 0; c < spec.cols; c++) {
            const cell = spec.cells[r][c];
            row.push(cell.mergedBy ? [cell.mergedBy[0], cell.mergedBy[1]] : [r, c]);
        }
        out.push(row);
    }
    return out;
}

function normalizeRange(spec: TableSpec, range: CellRange): CellRange {
    return {
        r1: clamp(Math.min(range.r1, range.r2), 0, spec.rows - 1),
        c1: clamp(Math.min(range.c1, range.c2), 0, spec.cols - 1),
        r2: clamp(Math.max(range.r1, range.r2), 0, spec.rows - 1),
        c2: clamp(Math.max(range.c1, range.c2), 0, spec.cols - 1)
    };
}

/** 合并矩形选区：自动闭合与已有合并区的交集，文字汇总到左上角锚点 */
export function mergeTableCells(spec: TableSpec, range: CellRange): TableSpec {
    let sel = normalizeRange(spec, range);
    if (sel.r1 === sel.r2 && sel.c1 === sel.c2) return cloneSpec(spec);
    const anchors = anchorsOf(spec);
    // 闭包扩展：选区触及已有合并单元格时纳入整块，避免出现悬空 mergedBy
    let changed = true;
    while (changed) {
        changed = false;
        for (let r = 0; r < spec.rows; r++) {
            for (let c = 0; c < spec.cols; c++) {
                if (r < sel.r1 || r > sel.r2 || c < sel.c1 || c > sel.c2) continue;
                const [ar, ac] = anchors[r][c];
                const spanR = spec.cells[ar][ac].rowSpan || 1;
                const spanC = spec.cells[ar][ac].colSpan || 1;
                const er = ar + spanR - 1, ec = ac + spanC - 1;
                if (ar < sel.r1 || er > sel.r2 || ac < sel.c1 || ec > sel.c2) {
                    sel = { r1: Math.min(sel.r1, ar), c1: Math.min(sel.c1, ac), r2: Math.max(sel.r2, er), c2: Math.max(sel.c2, ec) };
                    changed = true;
                }
            }
        }
    }
    const next = cloneSpec(spec);
    const target: [number, number] = [sel.r1, sel.c1];
    const texts: string[] = [];
    for (let r = sel.r1; r <= sel.r2; r++) {
        for (let c = sel.c1; c <= sel.c2; c++) {
            const t = cellText(next.cells[r][c]).trim();
            if (t) texts.push(t);
            anchors[r][c] = target;
        }
    }
    // 被覆盖格先清空为空白，再重建跨度，避免拆分后旧文字/旧样式“复活”
    for (let r = sel.r1; r <= sel.r2; r++) {
        for (let c = sel.c1; c <= sel.c2; c++) {
            if (r !== sel.r1 || c !== sel.c1) next.cells[r][c] = makeEmptyCell();
        }
    }
    next.cells = rebuildSpans(next.cells, anchors, next.rows, next.cols);
    const anchor = next.cells[sel.r1][sel.c1];
    anchor.runs = texts.length ? [{ text: texts.join('\n'), bold: false, italic: false, underline: false, color: '' }] : [];
    return next;
}

/** 拆分合并单元格：仅恢复目标合并区覆盖范围内的格子，其余合并区保持原样 */
export function splitTableCell(spec: TableSpec, r: number, c: number): TableSpec {
    if (r < 0 || r >= spec.rows || c < 0 || c >= spec.cols) return cloneSpec(spec);
    const cell = spec.cells[r][c];
    const origin = cell.mergedBy ? cell.mergedBy : [r, c];
    const anchor = spec.cells[origin[0]]?.[origin[1]];
    if (!anchor || (anchor.rowSpan <= 1 && anchor.colSpan <= 1)) return cloneSpec(spec);
    const next = cloneSpec(spec);
    const anchors = anchorsOf(next);
    const r2 = Math.min(next.rows - 1, origin[0] + (anchor.rowSpan || 1) - 1);
    const c2 = Math.min(next.cols - 1, origin[1] + (anchor.colSpan || 1) - 1);
    for (let rr = origin[0]; rr <= r2; rr++) {
        for (let cc = origin[1]; cc <= c2; cc++) {
            anchors[rr][cc] = [rr, cc];
            // 拆出的被覆盖格恢复为空白独立单元格，锚点保留内容与样式
            if (rr !== origin[0] || cc !== origin[1]) next.cells[rr][cc] = makeEmptyCell();
        }
    }
    next.cells = rebuildSpans(next.cells, anchors, next.rows, next.cols);
    return next;
}

/** 插入行：合并区跨过插入位置时自动扩展，mergedBy 坐标同步重映射 */
export function insertTableRow(spec: TableSpec, at: number): TableSpec {
    if (spec.rows >= MAX_TABLE_ROWS) return cloneSpec(spec);
    const pos = clamp(Math.round(finite(at, spec.rows)), 0, spec.rows);
    const next = createTable(spec.rows + 1, spec.cols, spec.presetStyle);
    Object.assign(next, {
        ...spec,
        rows: spec.rows + 1,
        colWidths: spec.colWidths.slice(),
        rowHeights: [],
        cells: [],
        headerRows: spec.headerRows + (pos < spec.headerRows ? 1 : 0)
    });
    // 行高：按插入点邻近行均分出一份
    const heights = spec.rowHeights.slice();
    const ref = pos < spec.rows ? heights[pos] : (heights[heights.length - 1] || 1 / spec.rows);
    heights.splice(pos, 0, ref);
    next.rowHeights = normalizeRatios(heights, spec.rows + 1);

    const oldAnchors = anchorsOf(spec);
    const anchors: [number, number][][] = [];
    for (let r = 0; r < next.rows; r++) {
        const row: [number, number][] = [];
        for (let c = 0; c < spec.cols; c++) {
            if (r === pos) {
                // 插入行若落在某纵向合并区内部，则归属该合并区
                let inherited: [number, number] | null = null;
                if (pos > 0) {
                    const [ar, ac] = oldAnchors[pos - 1][c];
                    if (ar < pos && spec.cells[ar][ac].rowSpan > pos - ar) inherited = [ar, ac];
                }
                row.push(inherited || [pos, c]);
            } else {
                const origR = r < pos ? r : r - 1;
                const [ar, ac] = oldAnchors[origR][c];
                row.push([ar >= pos ? ar + 1 : ar, ac]);
            }
        }
        anchors.push(row);
    }
    const cells: TableCell[][] = [];
    for (let r = 0; r < next.rows; r++) {
        const row: TableCell[] = [];
        for (let c = 0; c < spec.cols; c++) {
            if (r === pos && anchors[r][c][0] === pos) row.push(makeEmptyCell());
            else {
                const origR = r < pos ? r : r - 1;
                row.push({ ...spec.cells[origR][c], mergedBy: null, runs: cloneRuns(spec.cells[origR][c].runs || []) });
            }
        }
        cells.push(row);
    }
    next.cells = rebuildSpans(cells, anchors, next.rows, next.cols);
    return next;
}

/** 插入列：合并区跨过插入位置时自动扩展，mergedBy 坐标同步重映射 */
export function insertTableCol(spec: TableSpec, at: number): TableSpec {
    if (spec.cols >= MAX_TABLE_COLS) return cloneSpec(spec);
    const pos = clamp(Math.round(finite(at, spec.cols)), 0, spec.cols);
    const next = createTable(spec.rows, spec.cols + 1, spec.presetStyle);
    Object.assign(next, {
        ...spec,
        cols: spec.cols + 1,
        rowHeights: spec.rowHeights.slice(),
        colWidths: [],
        cells: [],
        headerCols: spec.headerCols + (pos < spec.headerCols ? 1 : 0)
    });
    const widths = spec.colWidths.slice();
    const ref = pos < spec.cols ? widths[pos] : (widths[widths.length - 1] || 1 / spec.cols);
    widths.splice(pos, 0, ref);
    next.colWidths = normalizeRatios(widths, spec.cols + 1);

    const oldAnchors = anchorsOf(spec);
    const anchors: [number, number][][] = [];
    for (let r = 0; r < spec.rows; r++) {
        const row: [number, number][] = [];
        for (let c = 0; c < next.cols; c++) {
            if (c === pos) {
                let inherited: [number, number] | null = null;
                if (pos > 0) {
                    const [ar, ac] = oldAnchors[r][pos - 1];
                    if (ac < pos && spec.cells[ar][ac].colSpan > pos - ac) inherited = [ar, ac];
                }
                row.push(inherited || [r, pos]);
            } else {
                const origC = c < pos ? c : c - 1;
                const [ar, ac] = oldAnchors[r][origC];
                row.push([ar, ac >= pos ? ac + 1 : ac]);
            }
        }
        anchors.push(row);
    }
    const cells: TableCell[][] = [];
    for (let r = 0; r < spec.rows; r++) {
        const row: TableCell[] = [];
        for (let c = 0; c < next.cols; c++) {
            if (c === pos && anchors[r][c][1] === pos) row.push(makeEmptyCell());
            else {
                const origC = c < pos ? c : c - 1;
                row.push({ ...spec.cells[r][origC], mergedBy: null, runs: cloneRuns(spec.cells[r][origC].runs || []) });
            }
        }
        cells.push(row);
    }
    next.cells = rebuildSpans(cells, anchors, next.rows, next.cols);
    return next;
}

/** 删除行：被删除的合并锚点迁移到同块内最近的存活行，span 与 mergedBy 全量重算 */
export function deleteTableRow(spec: TableSpec, at: number): TableSpec {
    if (spec.rows <= 1) return cloneSpec(spec);
    const pos = clamp(Math.round(finite(at, spec.rows)), 0, spec.rows - 1);
    const next = createTable(spec.rows - 1, spec.cols, spec.presetStyle);
    Object.assign(next, {
        ...spec,
        rows: spec.rows - 1,
        colWidths: spec.colWidths.slice(),
        rowHeights: normalizeRatios(spec.rowHeights.filter((_, i) => i !== pos), spec.rows - 1),
        cells: [],
        headerRows: clamp(spec.headerRows - (pos < spec.headerRows ? 1 : 0), 0, spec.rows - 1)
    });
    const oldAnchors = anchorsOf(spec);
    const anchors: [number, number][][] = [];
    const cells: TableCell[][] = [];
    for (let r = 0; r < next.rows; r++) {
        const origR = r < pos ? r : r + 1;
        const aRow: [number, number][] = [];
        const cRow: TableCell[] = [];
        for (let c = 0; c < spec.cols; c++) {
            const [ar, ac] = oldAnchors[origR][c];
            let nar = ar < pos ? ar : ar - 1;
            if (ar === pos) {
                const span = spec.cells[ar][ac].rowSpan || 1;
                const end = Math.min(spec.rows - 1, ar + span - 1);
                const survivor = end > pos ? pos + 1 : -1;
                nar = survivor > pos ? survivor - 1 : r;
            }
            aRow.push([nar, ac]);
            cRow.push({ ...spec.cells[origR][c], mergedBy: null, runs: cloneRuns(spec.cells[origR][c].runs || []) });
        }
        anchors.push(aRow);
        cells.push(cRow);
    }
    next.cells = rebuildSpans(cells, anchors, next.rows, next.cols);
    return next;
}

/** 删除列：被删除的合并锚点迁移到同块内最近的存活列，span 与 mergedBy 全量重算 */
export function deleteTableCol(spec: TableSpec, at: number): TableSpec {
    if (spec.cols <= 1) return cloneSpec(spec);
    const pos = clamp(Math.round(finite(at, spec.cols)), 0, spec.cols - 1);
    const next = createTable(spec.rows, spec.cols - 1, spec.presetStyle);
    Object.assign(next, {
        ...spec,
        cols: spec.cols - 1,
        rowHeights: spec.rowHeights.slice(),
        colWidths: normalizeRatios(spec.colWidths.filter((_, i) => i !== pos), spec.cols - 1),
        cells: [],
        headerCols: clamp(spec.headerCols - (pos < spec.headerCols ? 1 : 0), 0, spec.cols - 1)
    });
    const oldAnchors = anchorsOf(spec);
    const anchors: [number, number][][] = [];
    const cells: TableCell[][] = [];
    for (let r = 0; r < spec.rows; r++) {
        const aRow: [number, number][] = [];
        const cRow: TableCell[] = [];
        for (let c = 0; c < next.cols; c++) {
            const origC = c < pos ? c : c + 1;
            const [ar, ac] = oldAnchors[r][origC];
            let nac = ac < pos ? ac : ac - 1;
            if (ac === pos) {
                const span = spec.cells[ar][ac].colSpan || 1;
                const end = Math.min(spec.cols - 1, ac + span - 1);
                const survivor = end > pos ? pos + 1 : -1;
                nac = survivor > pos ? survivor - 1 : c;
            }
            aRow.push([ar, nac]);
            cRow.push({ ...spec.cells[r][origC], mergedBy: null, runs: cloneRuns(spec.cells[r][origC].runs || []) });
        }
        anchors.push(aRow);
        cells.push(cRow);
    }
    next.cells = rebuildSpans(cells, anchors, next.rows, next.cols);
    return next;
}

/** 拖拽分隔线：按新的归一化边界重算两侧相邻列/行比例（总和恒为 1） */
export function resizeTableDivider(spec: TableSpec, axis: 'col' | 'row', index: number, fraction: number): TableSpec {
    const next = cloneSpec(spec);
    const ratios = axis === 'col' ? next.colWidths : next.rowHeights;
    const n = ratios.length;
    const boundary = clamp(index, 1, n - 1);
    const pos = clamp(fraction, MIN_RATIO * boundary, 1 - MIN_RATIO * (n - boundary));
    const left = ratios.slice(0, boundary);
    const right = ratios.slice(boundary);
    const lSum = left.reduce((a, b) => a + b, 0);
    const rSum = right.reduce((a, b) => a + b, 0);
    const out = left.map(v => v / lSum * pos).concat(right.map(v => v / rSum * (1 - pos)));
    const normalized = normalizeRatios(out, n);
    if (axis === 'col') next.colWidths = normalized;
    else next.rowHeights = normalized;
    return next;
}

/* -------------------- 导入 / 导出 -------------------- */

/** 带引号字段跨行的完整 CSV 解析 */
function parseCSVAll(raw: string): string[][] {
    const rows: string[][] = [];
    let row: string[] = [];
    let cur = '';
    let quoted = false;
    const text = raw.replace(/^\uFEFF/, '');
    const pushCell = (): void => { row.push(cur.trim()); cur = ''; };
    const pushRow = (): void => { pushCell(); if (row.some(v => v !== '')) rows.push(row); row = []; };
    for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        if (quoted) {
            if (ch === '"') {
                if (text[i + 1] === '"') { cur += '"'; i++; }
                else quoted = false;
            } else cur += ch;
        } else if (ch === '"' && cur === '') {
            quoted = true;
        } else if (ch === ',') {
            pushCell();
        } else if (ch === '\n' || ch === '\r') {
            if (ch === '\r' && text[i + 1] === '\n') i++;
            pushRow();
        } else cur += ch;
    }
    if (cur || row.length) pushRow();
    return rows;
}

/** 解析 Excel TSV / CSV / Markdown 表格文本，输出规范 TableSpec */
export function parseDelimitedTable(raw: string): TableSpec {
    const clean = String(raw || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim();
    if (!clean) return createTable(3, 3, 'grid');
    const lines = clean.split('\n').filter(l => l.trim() !== '');
    let data: string[][] = [];
    const sepLine = lines.length > 1 && /^\s*\|?[\s:|-]+\|?\s*$/.test(lines[1]) && lines[1].includes('-');

    if (sepLine || (lines[0].includes('|') && lines.length > 1 && lines.every(l => l.includes('|')))) {
        // Markdown 表格：首行表头，第二行分隔线，其余为数据
        const splitMD = (line: string): string[] => {
            let s = line.trim();
            if (s.startsWith('|')) s = s.slice(1);
            if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1);
            return s.split(/(?<!\\)\|/).map(v => v.replace(/\\\|/g, '|').trim());
        };
        data = lines.filter((_, i) => i !== 1).map(splitMD);
    } else if (clean.includes('\t')) {
        data = lines.map(l => l.split('\t').map(v => v.trim()));
    } else {
        data = parseCSVAll(clean);
    }
    if (!data.length) return createTable(3, 3, 'grid');
    const r = Math.min(MAX_TABLE_ROWS, Math.max(1, data.length));
    const c = Math.min(MAX_TABLE_COLS, Math.max(1, ...data.map(row => row.length)));
    const spec = createTable(r, c, 'grid');
    for (let i = 0; i < r; i++) {
        for (let j = 0; j < c; j++) {
            const text = (data[i]?.[j] || '').trim();
            if (text) spec.cells[i][j].runs = [{ text, bold: false, italic: false, underline: false, color: '' }];
        }
    }
    return spec;
}

/** 导出 CSV：合并单元格仅由锚点输出一次，含逗号/引号/换行的字段自动加引号 */
export function tableToCsv(spec: TableSpec): string {
    const quote = (s: string): string => (/[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s);
    const rows: string[] = [];
    for (let r = 0; r < spec.rows; r++) {
        const cols: string[] = [];
        for (let c = 0; c < spec.cols; c++) {
            const cell = spec.cells[r]?.[c];
            if (!cell || (cell.mergedBy && (cell.mergedBy[0] !== r || cell.mergedBy[1] !== c))) {
                cols.push('');
            } else cols.push(quote(cellText(cell)));
        }
        rows.push(cols.join(','));
    }
    return rows.join('\n');
}
