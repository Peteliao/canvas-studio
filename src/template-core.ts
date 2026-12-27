/* 轻量原生矢量模板引擎：纯数据 + 纯函数（无 DOM 依赖）
 * ---------------------------------------------------------------
 * 与「外置大图 HTML 模板」互补：不依赖 PNG/WebP 二进制，也不依赖重型字体文件，
 * 直接以画布原生图元（矩形 / 圆形 / 星形 / 三角形 / 线条+箭头 / 文本 / 光照 / 真二维码）描述版式。
 * 同一份数据同时驱动：
 *   1) 画布导入（buildVectorElements → CanvasElement[]，全部可单独编辑）
 *   2) 工作台缩略图与大图预览（vectorTemplateSvg → SVG 字符串，零二进制体积）
 */
import type { CanvasElement, ElementType, FontWeight, GradientStop, LineCapStyle, StrokeStyle, TableAlign, TablePreset, TableSpec, TableVAlign, TextAlign, TextRun } from './types';
import { buildElement, makeFill, makeLine, makeShadow, makeStroke } from './model';
import { cellText, computeTableLayout, createTable, mergeTableCells, normalizeRatios, tableDashArray } from './table-core';
import { round2, uid } from './utils';
import { mixHex } from './color-utils';
import { QR_DEMO_URL, matrixBlockContours, qrMatrix } from './qr-core';

export type VectorGroup = 'poster-plus' | 'social' | 'landscape' | 'infographic' | 'print';

/** 调色板色键；fill / stroke 既可写色键，也可直接写 #rrggbb */
export type VectorPaletteKey = 'bg' | 'surface' | 'accent' | 'accent2' | 'ink' | 'muted' | 'line';

export interface VectorPalette {
    id: string;
    name: string;
    bg: string;
    surface: string;
    accent: string;
    accent2: string;
    ink: string;
    muted: string;
    line: string;
}

export type VectorElementType = 'rect' | 'circle' | 'star' | 'triangle' | 'line' | 'text' | 'qr' | 'light' | 'table';

/** 模板表格单元格局部覆盖（align/vAlign/字重/字号/颜色/底色/顶部内边距） */
export interface VectorTableCellOverride {
    align?: TableAlign;
    vAlign?: TableVAlign;
    bold?: boolean;
    fontWeight?: FontWeight;
    fontSize?: number;
    color?: string;
    bgColor?: string;
    padTop?: number;
}

/** 模板原生表格规格：色键在构建时解析，支持列样式、单格样式与矩形合并 */
export interface VectorTableSpec {
    rows: string[][];
    colWidths?: number[];
    rowHeights?: number[];
    presetStyle?: TablePreset;
    headerRows?: number;
    headerCols?: number;
    zebra?: boolean;
    headerBg?: string;
    headerTextColor?: string;
    evenBg?: string;
    oddBg?: string;
    borderColor?: string;
    borderWidth?: number;
    borderStyle?: StrokeStyle;
    cellPadding?: number;
    cellPaddingTop?: number;
    lineHeight?: number;
    fontFamily?: string;
    fontSize?: number;
    textColor?: string;
    colStyles?: Record<number, VectorTableCellOverride>;
    cellStyles?: Record<string, VectorTableCellOverride>;
    merge?: { r1: number; c1: number; r2: number; c2: number }[];
}

export interface VectorShadowSpec {
    x: number;
    y: number;
    blur: number;
    color: string;
    opacity: number;
}

export interface VectorElementSpec {
    type: VectorElementType;
    /** 模板原始坐标系（左上角为原点） */
    x: number;
    y: number;
    w: number;
    h: number;
    /** 填充色：色键或 #rrggbb；缺省 = 无填充 */
    fill?: string;
    /** 描边色：色键或 #rrggbb */
    stroke?: string;
    strokeWidth?: number;
    /** 圆角（rect） */
    radius?: number;
    rotation?: number;
    opacity?: number;
    /** 文本 */
    text?: string;
    fontSize?: number;
    fontWeight?: FontWeight;
    fontFamily?: string;
    align?: TextAlign;
    lineHeight?: number;
    letterSpacing?: number;
    name?: string;
    /** 线宽（line）；缺省用 h */
    lineWidth?: number;
    startCap?: LineCapStyle;
    endCap?: LineCapStyle;
    dash?: 'solid' | 'dashed' | 'dotted';
    /** 多边形形状参数（star: points / inner；triangle: apex） */
    shapeParams?: Record<string, number>;
    shadow?: VectorShadowSpec;
    /** 原生表格数据（type === 'table'） */
    table?: VectorTableSpec;
    /** 内置光照效果 */
    lightKind?: 'point' | 'spot' | 'rays' | 'rim' | 'flare';
    lightMood?: string;
    lightIntensity?: number;
    lightFeather?: number;
    lightBlend?: 'normal' | 'screen' | 'overlay';
    /** 二维码内容（留空则用模板默认文案或占位方块） */
    qrText?: string;
    qrDark?: string;
    qrLight?: string;
}

export interface VectorTemplate {
    id: string;
    no: string;
    name: string;
    en: string;
    desc: string;
    tags: string[];
    group: VectorGroup;
    w: number;
    h: number;
    palettes: VectorPalette[];
    elements: VectorElementSpec[];
}

export const DEFAULT_SANS = '"Noto Sans SC", sans-serif';
export const DEFAULT_SERIF = '"Noto Serif SC", serif';

/** 二维码缺省内容（导入时可被工作台的「替换二维码内容」覆盖），统一为项目测试地址 */
export const VECTOR_QR_DEFAULT = QR_DEMO_URL;

/* -------------------- 基础工具 -------------------- */
export function resolveVectorColor(pal: VectorPalette, value: string | undefined, fallback = '#1c2230'): string {
    if (!value) return fallback;
    if (value.charAt(0) === '#') return value;
    const key = value as VectorPaletteKey;
    const v = (pal as unknown as Record<string, string>)[key];
    return typeof v === 'string' && v ? v : fallback;
}

/** 'none' / 'transparent' 表示不填充（不能落到深色兜底色，否则整块被涂黑） */
export function isNoFill(value: string | undefined): boolean {
    return !value || value === 'none' || value === 'transparent';
}

export function vectorPaletteOf(tpl: VectorTemplate, index: number): VectorPalette {
    const p = tpl.palettes[Math.max(0, Math.min(index, tpl.palettes.length - 1))];
    return p || tpl.palettes[0];
}

/** 比例标签（3:4 / 1:1 / 16:9 …） */
export function vectorRatioLabel(w: number, h: number): string {
    const g = (n: number): number => Math.round(n);
    const d = (a: number, b: number): number => (b === 0 ? a : g((a / b) * 100) / 100);
    const known: [number, number][] = [[1, 1], [3, 4], [4, 3], [9, 16], [16, 9], [2, 3], [3, 2], [4, 5], [5, 4], [2, 1], [1, 2]];
    for (const [a, b] of known) {
        if (Math.abs(d(w, h) - d(a, b)) < 0.02) return `${a}:${b}`;
    }
    const r = d(w, h);
    return `${String(r).replace(/\.0+$/, '')}:1`;
}

/* -------------------- 内置光照效果 -------------------- */
interface LightMoodDef { core: string; halo: string; }
const LIGHT_MOODS: Record<string, LightMoodDef> = {
    sun: { core: '#fff9e6', halo: '#ffb547' },
    stage: { core: '#ffffff', halo: '#cfe4ff' },
    sunset: { core: '#ffe8c8', halo: '#ff6b4a' },
    cyber: { core: '#eafbff', halo: '#8b5cf6' },
    neon: { core: '#ffebfa', halo: '#f43f9e' },
    moon: { core: '#f2f8ff', halo: '#60a5fa' }
};
const RADIAL_POS = [0, 10, 24, 42, 62, 82, 100];
const RADIAL_ALPHA = [1, 0.88, 0.64, 0.38, 0.16, 0.04, 0];

/** 多色标同色相衰减：纯白热核 → 氛围色 → 同色相全透明（与画布光照链路一致） */
export function vectorLightStops(mood: string, intensity: number, gain = 1): GradientStop[] {
    const def = LIGHT_MOODS[mood] || LIGHT_MOODS.sun;
    const scale = Math.max(0, Math.min(2, (intensity / 100) * gain));
    return RADIAL_POS.map((p, i) => ({
        color: i === 0 ? def.core : mixHex(def.core, def.halo, Math.min(1, p / 70)),
        pos: p,
        alpha: RADIAL_ALPHA[i] * scale
    }));
}

/* -------------------- 二维码块（4-连通域轮廓） -------------------- */
export interface QrBlockShape {
    /** 外环（模块网格坐标） */
    outer: [number, number][];
    /** 孔洞环 */
    holes: [number, number][][];
}

/** 生成二维码的 4-连通域矢量块（真实矢量，非位图） */
export function qrBlockShapes(text: string, ec: 'L' | 'M' | 'Q' | 'H' = 'M'): { size: number; blocks: QrBlockShape[] } | null {
    const m = qrMatrix((text || '').trim(), ec);
    if (!m) return null;
    const contours = matrixBlockContours(m.cells);
    return {
        size: m.size,
        blocks: contours.map(c => ({ outer: c.outer, holes: c.holes }))
    };
}

/* -------------------- 星形 / 三角点位 -------------------- */
function starPoints(points: number, inner: number): string {
    const n = Math.max(3, Math.min(20, Math.round(points)));
    const innerR = 50 * Math.max(5, Math.min(95, inner)) / 100;
    const out: string[] = [];
    for (let i = 0; i < n * 2; i++) {
        const a = (-90 + i * 180 / n) * Math.PI / 180;
        const r = i % 2 === 0 ? 50 : innerR;
        out.push(`${round2(50 + r * Math.cos(a))},${round2(50 + r * Math.sin(a))}`);
    }
    return out.join(' ');
}
function trianglePoints(apex: number): string {
    const x = Math.max(0, Math.min(100, apex));
    return `${round2(x)},0 0,100 100,100`;
}

/* -------------------- 画布元素构建 -------------------- */
export interface VectorBuildOptions {
    /** 相对模板原始尺寸的缩放 */
    scale?: number;
    /** 导入后左上角的画布坐标 */
    originX?: number;
    originY?: number;
    /** 起始 zIndex */
    zBase?: number;
    /** 二维码内容（覆盖模板内的 qrText） */
    qrText?: string;
}

function specText(spec: VectorElementSpec): string {
    return (spec.text ?? '').replace(/\r\n?/g, '\n');
}

function resolveTableColor(pal: VectorPalette, value: string | undefined, fallback: string): string {
    if (isNoFill(value)) return 'transparent';
    return resolveVectorColor(pal, value, fallback);
}

/** 将模板表格描述编译为规范 TableSpec（与画布原生表格完全同一数据模型） */
export function buildVectorTableSpec(vt: VectorTableSpec, pal: VectorPalette, scale: number): TableSpec {
    const nRows = Math.max(1, vt.rows.length);
    const nCols = Math.max(1, ...vt.rows.map(r => r.length));
    const spec = createTable(nRows, nCols, vt.presetStyle ?? 'minimal');
    const color = (v: string | undefined, d: string): string => resolveTableColor(pal, v, d);
    Object.assign(spec, {
        colWidths: normalizeRatios(vt.colWidths, nCols),
        rowHeights: normalizeRatios(vt.rowHeights, nRows),
        headerRows: vt.headerRows ?? 0,
        headerCols: vt.headerCols ?? 0,
        zebra: vt.zebra ?? false,
        headerBg: color(vt.headerBg, spec.headerBg),
        headerTextColor: color(vt.headerTextColor, spec.headerTextColor),
        evenBg: color(vt.evenBg, 'transparent'),
        oddBg: color(vt.oddBg, 'transparent'),
        borderColor: color(vt.borderColor, spec.borderColor),
        borderWidth: Math.max(0, (vt.borderWidth ?? 0) * scale),
        borderStyle: vt.borderStyle ?? 'solid',
        cellPadding: Math.max(0, (vt.cellPadding ?? 0) * scale),
        fontFamily: vt.fontFamily || DEFAULT_SANS,
        fontSize: Math.max(6, (vt.fontSize ?? spec.fontSize) * scale),
        textColor: color(vt.textColor, resolveVectorColor(pal, 'ink')),
        lineHeight: vt.lineHeight ?? 1.35
    });
    const applyOverride = (r: number, c: number, ov: VectorTableCellOverride): void => {
        const cell = spec.cells[r][c];
        if (!cell) return;
        if (ov.align) cell.align = ov.align;
        if (ov.vAlign) cell.vAlign = ov.vAlign;
        if (ov.bold !== undefined) cell.bold = ov.bold;
        if (ov.fontWeight !== undefined) cell.fontWeight = ov.fontWeight;
        if (ov.fontSize !== undefined) cell.fontSize = ov.fontSize * scale;
        if (ov.color !== undefined) cell.textColor = color(ov.color, spec.textColor);
        if (ov.bgColor !== undefined) cell.bgColor = color(ov.bgColor, 'transparent');
        if (ov.padTop !== undefined) cell.padTop = ov.padTop * scale;
    };
    for (let r = 0; r < nRows; r++) {
        for (let c = 0; c < nCols; c++) {
            const text = vt.rows[r]?.[c] ?? '';
            const runs: TextRun[] = text ? [{ text, bold: false, italic: false, underline: false, color: '' }] : [];
            spec.cells[r][c].runs = runs;
            spec.cells[r][c].bgColor = 'transparent';
            if (vt.cellPaddingTop !== undefined) spec.cells[r][c].padTop = vt.cellPaddingTop * scale;
            if (vt.colStyles?.[c]) applyOverride(r, c, vt.colStyles[c]);
            if (vt.cellStyles?.[`${r},${c}`]) applyOverride(r, c, vt.cellStyles[`${r},${c}`]);
        }
    }
    for (const m of vt.merge || []) {
        const merged = mergeTableCells(spec, m);
        spec.cells = merged.cells;
    }
    return spec;
}

/** 构建单个模板元素（qr 会返回多个矢量块元素） */
function buildVectorElement(
    spec: VectorElementSpec, pal: VectorPalette, scale: number, ox: number, oy: number, z: number, qrOverride: string
): CanvasElement[] {
    const x = round2(ox + spec.x * scale);
    const y = round2(oy + spec.y * scale);
    const w = Math.max(1, round2(spec.w * scale));
    const h = Math.max(1, round2(spec.h * scale));
    const opacity = spec.opacity ?? 1;
    const fillColor = isNoFill(spec.fill) ? '' : resolveVectorColor(pal, spec.fill);
    const strokeColor = isNoFill(spec.stroke) ? '' : resolveVectorColor(pal, spec.stroke);

    if (spec.type === 'qr') {
        const text = (qrOverride || spec.qrText || VECTOR_QR_DEFAULT).trim();
        const shapes = qrBlockShapes(text);
        if (!shapes) return [];
        const dark = resolveVectorColor(pal, spec.qrDark || 'ink', '#1c2230');
        const mod = w / shapes.size;
        const out: CanvasElement[] = [];
        shapes.blocks.forEach((blk, i) => {
            const xs = blk.outer.map(p => p[0]);
            const ys = blk.outer.map(p => p[1]);
            const minX = Math.min(...xs), maxX = Math.max(...xs);
            const minY = Math.min(...ys), maxY = Math.max(...ys);
            const bw = Math.max(1, (maxX - minX) * mod * scale);
            const bh = Math.max(1, (maxY - minY) * mod * scale);
            const el = buildElement('curve', round2(x + minX * mod * scale), round2(y + minY * mod * scale));
            el.w = round2(bw);
            el.h = round2(bh);
            el.zIndex = z + i;
            el.opacity = opacity;
            el.name = '二维码 · 矢量块';
            el.fill = makeFill({ mode: 'solid', color: dark, enabled: true });
            const norm = (gx: number, gy: number): { x: number; y: number } => ({
                x: round2((gx - minX) / Math.max(0.0001, maxX - minX) * 100) / 100,
                y: round2((gy - minY) / Math.max(0.0001, maxY - minY) * 100) / 100
            });
            const toNodes = (ring: [number, number][]) => ring.map(p => {
                const n = norm(p[0], p[1]);
                return { x: n.x, y: n.y, ix: n.x, iy: n.y, ox: n.x, oy: n.y, t: 'cusp' as const };
            });
            const nodes = toNodes(blk.outer);
            const subpaths = blk.holes.map(h => ({ nodes: toNodes(h) }));
            el.curve = {
                nodes, closed: true, filled: true, strokeOn: false,
                ...(subpaths.length ? { subpaths } : {})
            };
            out.push(el);
        });
        return out;
    }

    if (spec.type === 'table' && spec.table) {
        const el = buildElement('table', x, y);
        el.w = w;
        el.h = h;
        el.zIndex = z;
        el.rotation = spec.rotation ?? 0;
        el.opacity = opacity;
        el.name = spec.name || '模板表格';
        el.table = buildVectorTableSpec(spec.table, pal, scale);
        el.fill.enabled = false; // 单元格背景由 table 自身控制，不额外铺底色
        el.borderRadius = 0;
        return [el];
    }

    const type: ElementType = spec.type === 'light' ? 'circle' : spec.type;
    const el = buildElement(type, x, y);
    el.w = w;
    el.h = h;
    el.zIndex = z;
    el.rotation = spec.rotation ?? 0;
    el.opacity = opacity;
    el.name = spec.name || (spec.type === 'text' ? '模板文字' : '模板图形');

    if (spec.type === 'text') {
        const fs = (spec.fontSize ?? 32) * scale;
        const color = fillColor || resolveVectorColor(pal, 'ink');
        const weight = spec.fontWeight ?? 400;
        el.text = {
            runs: [{
                text: specText(spec), bold: weight >= 700, italic: false, underline: false, color
            }],
            fontSize: round2(fs),
            fontFamily: spec.fontFamily || DEFAULT_SANS,
            fontWeight: weight,
            lineHeight: spec.lineHeight ?? 1.25,
            lineSpacing: 0,
            letterSpacing: round2((spec.letterSpacing ?? 0) * scale),
            paraSpacing: 0,
            indent: 0,
            align: spec.align ?? 'left',
            sizeMode: 'fixed'
        };
        el.fill = makeFill({ mode: 'solid', color, enabled: true });
        el.borderRadius = 0;
        // 保留模板原始版式：避免编辑器「自动贴合文字」重算框高，把选框撑到画布外面
        el.legacyTextLayoutPreserved = true;
        return [el];
    }

    if (spec.type === 'line') {
        const lw = Math.max(1, Math.min(50, (spec.lineWidth ?? spec.h ?? 4) * scale));
        el.line = makeLine({
            style: 'solid',
            width: lw,
            color: fillColor || strokeColor || resolveVectorColor(pal, 'ink'),
            startCap: spec.startCap ?? 'none',
            endCap: spec.endCap ?? 'none',
            dash: spec.dash ?? 'solid'
        });
        el.h = lw;
        el.fill.enabled = false;
        el.borderRadius = 0;
        return [el];
    }

    if (spec.type === 'light') {
        const mood = spec.lightMood ?? 'cyber';
        const intensity = spec.lightIntensity ?? 100;
        const stops = vectorLightStops(mood, intensity, 1);
        el.fill = makeFill({
            mode: 'radial', stops,
            color: stops[0].color, start: stops[0].color, end: stops[stops.length - 1].color,
            angle: 90, posX: 50, posY: 50, alpha: 1
        });
        el.light = {
            kind: spec.lightKind ?? 'point',
            role: 'core',
            mood,
            intensity,
            feather: spec.lightFeather ?? 70,
            gain: 1,
            groupId: uid('lg')
        };
        el.blendMode = spec.lightBlend ?? 'normal';
        el.shadow = makeShadow({ enabled: false, type: 'glow', color: '#ffffff', x: 0, y: 0, blur: 0, opacity: 0 });
        return [el];
    }

    // 常规图形：矩形 / 圆形 / 星形 / 三角形
    if (fillColor) el.fill = makeFill({ mode: 'solid', color: fillColor, enabled: true });
    else el.fill.enabled = false;
    if (strokeColor) {
        el.stroke = makeStroke({
            color: strokeColor,
            width: Math.max(0, Math.min(60, (spec.strokeWidth ?? 2) * scale)),
            align: 'center',
            style: spec.dash ?? 'solid'
        });
    }
    if (spec.type === 'rect') el.borderRadius = round2((spec.radius ?? 0) * scale);
    else el.borderRadius = 0;
    if (spec.shapeParams) el.shapeParams = { ...spec.shapeParams };
    if (spec.shadow) {
        el.shadow = makeShadow({
            enabled: true, type: 'drop',
            x: round2(spec.shadow.x * scale), y: round2(spec.shadow.y * scale),
            blur: round2(spec.shadow.blur * scale),
            color: spec.shadow.color, opacity: spec.shadow.opacity
        });
    }
    return [el];
}

/** 把一套原生矢量模板展开为画布可编辑元素 */
export function buildVectorElements(
    tpl: VectorTemplate, paletteIdx: number, opts: VectorBuildOptions = {}
): CanvasElement[] {
    const pal = vectorPaletteOf(tpl, paletteIdx);
    const scale = opts.scale ?? 1;
    const ox = opts.originX ?? 0;
    const oy = opts.originY ?? 0;
    const qrText = (opts.qrText ?? '').trim();
    let z = opts.zBase ?? 1;
    const out: CanvasElement[] = [];
    for (const spec of tpl.elements) {
        const made = buildVectorElement(spec, pal, scale, ox, oy, z, qrText);
        if (!made.length) continue;
        z += made.length;
        out.push(...made);
    }
    return out;
}

/* -------------------- SVG 预览渲染 -------------------- */
function esc(s: string): string {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function arrowHead(x: number, y: number, size: number): string {
    return `${round2(x)},${round2(y)} ${round2(x - size)},${round2(y - size * 0.62)} ${round2(x - size)},${round2(y + size * 0.62)}`;
}

/**
 * 渲染原生矢量模板为 SVG 字符串（缩略图 / 大图预览共用，无需任何二进制资源）
 */
/** 多张模板卡片同时内联挂载 DOM 时，渐变/滤镜 ID 必须全局唯一 */
let vTemplateDefSeq = 0;

export function vectorTemplateSvg(
    tpl: VectorTemplate, paletteIdx: number,
    opts: { qrText?: string; className?: string; maxW?: number; maxH?: number } = {}
): string {
    const pal = vectorPaletteOf(tpl, paletteIdx);
    const qrText = (opts.qrText ?? '').trim();
    const defs: string[] = [];
    const body: string[] = [];
    const defSeq = () => ++vTemplateDefSeq;
    // 固有尺寸：内联 SVG 没有 width/height 时在弹性容器里会塌成 0×0，这里给出可缩放的显示尺寸
    const maxW = opts.maxW ?? 320;
    const maxH = opts.maxH ?? 240;
    const fitK = Math.min(maxW / Math.max(1, tpl.w), maxH / Math.max(1, tpl.h));
    const dispW = Math.max(1, Math.round(tpl.w * fitK));
    const dispH = Math.max(1, Math.round(tpl.h * fitK));

    for (const spec of tpl.elements) {
        const fill = isNoFill(spec.fill) ? 'none' : resolveVectorColor(pal, spec.fill);
        const stroke = isNoFill(spec.stroke) ? 'none' : resolveVectorColor(pal, spec.stroke);
        const sw = spec.strokeWidth ?? 2;
        const op = spec.opacity ?? 1;
        const rot = spec.rotation ?? 0;
        const rotAttr = rot ? ` transform="rotate(${round2(rot)} ${round2(spec.x + spec.w / 2)} ${round2(spec.y + spec.h / 2)})"` : '';
        const opAttr = op !== 1 ? ` opacity="${round2(op)}"` : '';
        const strokeAttr = stroke !== 'none'
            ? ` stroke="${stroke}" stroke-width="${round2(sw)}"` + (spec.dash && spec.dash !== 'solid' ? ` stroke-dasharray="${spec.dash === 'dashed' ? '8 6' : '1 6'}"` : '')
            : '';

        if (spec.type === 'rect') {
            body.push(`<rect x="${round2(spec.x)}" y="${round2(spec.y)}" width="${round2(spec.w)}" height="${round2(spec.h)}"` +
                (spec.radius ? ` rx="${round2(spec.radius)}" ry="${round2(spec.radius)}"` : '') +
                ` fill="${fill}"${strokeAttr}${opAttr}${rotAttr}/>`);
        } else if (spec.type === 'circle') {
            body.push(`<ellipse cx="${round2(spec.x + spec.w / 2)}" cy="${round2(spec.y + spec.h / 2)}"` +
                ` rx="${round2(spec.w / 2)}" ry="${round2(spec.h / 2)}" fill="${fill}"${strokeAttr}${opAttr}${rotAttr}/>`);
        } else if (spec.type === 'star' || spec.type === 'triangle') {
            const pts = spec.type === 'star'
                ? starPoints(spec.shapeParams?.points ?? 5, spec.shapeParams?.inner ?? 37)
                : trianglePoints(spec.shapeParams?.apex ?? 50);
            const abs = pts.split(' ').map(p => {
                const [px, py] = p.split(',').map(Number);
                return `${round2(spec.x + px / 100 * spec.w)},${round2(spec.y + py / 100 * spec.h)}`;
            }).join(' ');
            body.push(`<polygon points="${abs}" fill="${fill}"${strokeAttr}${opAttr}${rotAttr}/>`);
        } else if (spec.type === 'line') {
            const lw = spec.lineWidth ?? spec.h ?? 4;
            const color = fill !== 'none' ? fill : (stroke !== 'none' ? stroke : resolveVectorColor(pal, 'ink'));
            const x2 = spec.x + spec.w;
            body.push(`<line x1="${round2(spec.x)}" y1="${round2(spec.y + lw / 2)}" x2="${round2(x2)}" y2="${round2(spec.y + lw / 2)}"` +
                ` stroke="${color}" stroke-width="${round2(lw)}" stroke-linecap="round"` +
                (spec.dash && spec.dash !== 'solid' ? ` stroke-dasharray="${spec.dash === 'dashed' ? '10 8' : '1 8'}"` : '') +
                `${opAttr}${rotAttr}/>`);
            if (spec.endCap && spec.endCap !== 'none') {
                const s = Math.max(8, lw * 2.4);
                body.push(`<polygon points="${arrowHead(x2, spec.y + lw / 2, s)}" fill="${color}"${opAttr}/>`);
            }
        } else if (spec.type === 'table' && spec.table) {
            const layout = computeTableLayout(buildVectorTableSpec(spec.table, pal, 1), spec.w, spec.h);
            for (const b of layout.borders) {
                const dash = tableDashArray(b.width, b.style);
                body.push(`<line x1="${round2(spec.x + b.x1)}" y1="${round2(spec.y + b.y1)}" x2="${round2(spec.x + b.x2)}" y2="${round2(spec.y + b.y2)}"`
                    + ` stroke="${b.color}" stroke-width="${round2(b.width)}"${dash ? ` stroke-dasharray="${dash}"` : ''}${opAttr}/>`);
            }
            for (const cell of layout.cells) {
                if (cell.bgColor && cell.bgColor !== 'transparent') {
                    body.push(`<rect x="${round2(spec.x + cell.x)}" y="${round2(spec.y + cell.y)}" width="${round2(cell.w)}" height="${round2(cell.h)}" fill="${cell.bgColor}"${opAttr}/>`);
                }
                const txt = cellText({ runs: cell.runs, rowSpan: 1, colSpan: 1 });
                if (!txt.trim()) continue;
                const lh = cell.fontSize * cell.lineHeight;
                const availH = Math.max(0, cell.h - cell.padTop - cell.padding);
                const vFactor = cell.vAlign === 'top' ? 0 : cell.vAlign === 'bottom' ? 1 : 0.5;
                const top = cell.y + cell.padTop + Math.max(0, availH - lh) * vFactor;
                const anchor = cell.align === 'center' ? 'middle' : cell.align === 'right' ? 'end' : 'start';
                const tx = cell.align === 'center' ? spec.x + cell.x + cell.w / 2
                    : cell.align === 'right' ? spec.x + cell.x + cell.w - cell.padding
                        : spec.x + cell.x + cell.padding;
                const baseline = spec.y + top + cell.fontSize * 0.86;
                const tspans = txt.split('\n').map((ln, i) =>
                    `<tspan x="${round2(tx)}" y="${round2(baseline + i * lh)}">${esc(ln)}</tspan>`).join('');
                body.push(`<text font-family="${esc(cell.fontFamily)}" font-size="${round2(cell.fontSize)}"`
                    + ` font-weight="${cell.fontWeight}" fill="${cell.textColor}" text-anchor="${anchor}"${opAttr}>${tspans}</text>`);
            }
        } else if (spec.type === 'text') {
            const fs = spec.fontSize ?? 32;
            const lh = spec.lineHeight ?? 1.25;
            const align = spec.align ?? 'left';
            const color = fill !== 'none' ? fill : resolveVectorColor(pal, 'ink');
            const anchor = align === 'center' ? 'middle' : align === 'right' ? 'end' : 'start';
            const tx = align === 'center' ? spec.x + spec.w / 2 : align === 'right' ? spec.x + spec.w : spec.x;
            const lines = specText(spec).split('\n');
            const weight = spec.fontWeight ?? 400;
            const tspans = lines.map((ln, i) =>
                `<tspan x="${round2(tx)}" y="${round2(spec.y + fs * 0.86 + i * fs * lh)}">${esc(ln)}</tspan>`).join('');
            body.push(`<text font-family="${esc(spec.fontFamily || DEFAULT_SANS)}" font-size="${round2(fs)}"` +
                ` font-weight="${weight}" fill="${color}" text-anchor="${anchor}"${opAttr}${rotAttr}>${tspans}</text>`);
        } else if (spec.type === 'qr') {
            const text = (qrText || spec.qrText || VECTOR_QR_DEFAULT).trim();
            const shapes = qrBlockShapes(text);
            const dark = resolveVectorColor(pal, spec.qrDark || 'ink', '#1c2230');
            if (shapes) {
                const mod = spec.w / shapes.size;
                const parts: string[] = [];
                shapes.blocks.forEach(blk => {
                    const rings = [blk.outer, ...blk.holes];
                    rings.forEach(ring => {
                        if (ring.length < 3) return;
                        const d = ring.map((p, i) => {
                            const px = spec.x + p[0] * mod;
                            const py = spec.y + p[1] * mod;
                            return `${i === 0 ? 'M' : 'L'}${round2(px)} ${round2(py)}`;
                        }).join(' ') + ' Z';
                        parts.push(d);
                    });
                });
                body.push(`<path d="${parts.join(' ')}" fill="${dark}" fill-rule="evenodd"${opAttr}/>`);
            }
        } else if (spec.type === 'light') {
            const id = 'vlight' + defSeq();
            const stops = vectorLightStops(spec.lightMood ?? 'cyber', spec.lightIntensity ?? 100, 1);
            const stopMarkup = stops.map(s =>
                `<stop offset="${round2(s.pos)}%" stop-color="${s.color}" stop-opacity="${round2(s.alpha ?? 1)}"/>`).join('');
            defs.push(`<radialGradient id="${id}" cx="50%" cy="50%" r="50%">${stopMarkup}</radialGradient>`);
            defs.push(`<filter id="${id}f" x="-60%" y="-60%" width="220%" height="220%">` +
                `<feGaussianBlur stdDeviation="${round2(Math.max(4, spec.w * 0.06))}"/></filter>`);
            body.push(`<ellipse cx="${round2(spec.x + spec.w / 2)}" cy="${round2(spec.y + spec.h / 2)}"` +
                ` rx="${round2(spec.w / 2)}" ry="${round2(spec.h / 2)}" fill="url(#${id})" filter="url(#${id}f)"${opAttr}/>`);
        }
    }

    return `<svg xmlns="http://www.w3.org/2000/svg" width="${dispW}" height="${dispH}" viewBox="0 0 ${tpl.w} ${tpl.h}"`
        + (opts.className ? ` class="${esc(opts.className)}"` : '')
        + ` preserveAspectRatio="xMidYMid meet" role="img" aria-label="${esc(tpl.name)}">`
        + (defs.length ? `<defs>${defs.join('')}</defs>` : '')
        + body.join('')
        + '</svg>';
}

/** 原生矢量模板库的静态数据（与引擎分离，便于按需加载与测试） */
export { VECTOR_TEMPLATES } from './template-vector-data';
