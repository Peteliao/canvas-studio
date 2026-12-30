/* 分层混合真矢量 PDF 渲染：几何/文字直接写入 PDF 指令，仅对特效图层按包围盒局部光栅兜底。
 * 无 DOM 依赖（文本测量、字体字节与局部光栅均由调用方注入），可在 Node 单测中直接运行。 */
import type { CanvasElement, Curve, DimensionSpec, Fill, LineSpec, Stroke, TextRun, TextStyle } from './types';
import type { ExportBounds } from './export-bounds';
import { exportInkPadding } from './export-bounds';
import { layoutText } from './text-layout';
import { cornerStateOf, shapePoints } from './shapes';
import { curveFillOn, curvePathD, curveStrokeOn } from './model';
import { curveEndTangents, fillStops, lineHeightFor, wavyDashSpec, wavyGeom } from './style';
import { capMetrics, capShaftInset, capShape } from './linecap-geometry';
import { getAABB } from './geometry';
import { applyAffine, clipMaskIdSet, clipMaskOf, clipPointsForTarget, elementToWorld } from './clip-mask';
import { computeTableLayout, tableDashArray } from './table-core';
import type { TableCellRect } from './table-core';
import { computeDimensionLayout } from './dimension-core';
import { hasLightArcMask, supportsTransparency } from './transparency';
import { textLineBaseline, textLineHeight, underlineSegments } from './text-baseline';
import { parseSvgPath } from './svg-path-parse';
import type { PathSeg } from './svg-path-parse';
import { glyphOutline, parseTTF } from './ttf';
import type { OutlineCmd, ParsedTTF } from './ttf';
import { addPdfImage, pdfNum, PdfFontEmbedder, PdfWriter } from './pdf-core';
import type { PdfRasterImage } from './pdf-core';

export interface PdfTextMetrics {
    /** 文本宽度（px），需与画布/PNG 排版度量一致 */
    width(run: TextRun, style: TextStyle, text: string): number;
    /** 字体盒上升/下降部（px） */
    fontBox(style: TextStyle, run: TextRun): { ascent: number; descent: number };
    inkAscent(run: TextRun, style: TextStyle, text: string): number;
    inkDescent(run: TextRun, style: TextStyle, text: string): number;
}

export interface PdfFontMatch {
    /** 字体缓存键（同一字体同一字重复用） */
    key: string;
    /** PostScript 名（不含子集标签） */
    baseName: string;
    bytes: Uint8Array;
    serif?: boolean;
    /** 该字体本身是否为粗体（false 时加粗请求走描边合成） */
    bold?: boolean;
    /** 发生风格回退时的原字体名（用于界面提示） */
    fallbackFrom?: string | null;
}

export interface PdfFontProvider {
    resolve(stack: string, bold: boolean, italic: boolean): PdfFontMatch | null;
}

export interface PdfRasterRequest {
    element: CanvasElement;
    /** 需栅格化的世界矩形（已裁剪到页面内） */
    rect: ExportBounds;
    dpi: number;
}

export type PdfTextMode = 'text' | 'outline';

export interface PdfScenePage {
    bounds: ExportBounds;
    elements: CanvasElement[];
    /** 画布背景填充；null/undefined = 不绘制背景 */
    background?: Fill | null;
}

export interface PdfVectorDocOptions {
    pages: PdfScenePage[];
    textMode?: PdfTextMode;
    metrics: PdfTextMetrics;
    fonts?: PdfFontProvider;
    rasterize?: (req: PdfRasterRequest) => Promise<PdfRasterImage | null>;
    assets?: Record<string, string>;
    /** 局部光栅兜底 DPI，默认 300 */
    dpi?: number;
    title?: string;
    creator?: string;
}

export interface PdfVectorPageOptions extends Omit<PdfVectorDocOptions, 'pages'> {
    bounds: ExportBounds;
    elements: CanvasElement[];
    background?: Fill | null;
}

/* -------------------- 颜色与路径基础 -------------------- */

interface RGBA { r: number; g: number; b: number; a: number; }

const NAMED_COLORS: Record<string, string> = {
    black: '#000000', white: '#ffffff', red: '#ff0000', green: '#008000', blue: '#0000ff',
    yellow: '#ffff00', cyan: '#00ffff', magenta: '#ff00ff', gray: '#808080', grey: '#808080',
    orange: '#ffa500', purple: '#800080', silver: '#c0c0c0', maroon: '#800000', navy: '#000080'
};

export function parseColor(input: string): RGBA | null {
    let s = (input || '').trim().toLowerCase();
    if (!s || s === 'transparent' || s === 'none') return null;
    if (NAMED_COLORS[s]) s = NAMED_COLORS[s];
    if (s[0] === '#') {
        const h = s.slice(1);
        if (h.length === 3 || h.length === 4) {
            const r = parseInt(h[0] + h[0], 16), g = parseInt(h[1] + h[1], 16), b = parseInt(h[2] + h[2], 16);
            const a = h.length === 4 ? parseInt(h[3] + h[3], 16) / 255 : 1;
            if ([r, g, b].some(Number.isNaN)) return null;
            return { r, g, b, a };
        }
        if (h.length === 6 || h.length === 8) {
            const r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16);
            const a = h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1;
            if ([r, g, b].some(Number.isNaN)) return null;
            return { r, g, b, a };
        }
        return null;
    }
    const m = /^rgba?\(([^)]+)\)$/.exec(s);
    if (m) {
        const parts = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
        if (parts.length < 3 || parts.slice(0, 3).some(v => !Number.isFinite(v))) return null;
        return { r: parts[0], g: parts[1], b: parts[2], a: parts.length >= 4 && Number.isFinite(parts[3]) ? parts[3] : 1 };
    }
    return null;
}

const clamp01 = (v: number): number => Math.max(0, Math.min(1, Number.isFinite(v) ? v : 1));
const fmt = (v: number): string => pdfNum(v, 3);

interface PathBuilder { segs: PathSeg[]; }

function pbMove(p: PathBuilder, x: number, y: number): void { p.segs.push({ op: 'M', x, y }); }
function pbLine(p: PathBuilder, x: number, y: number): void { p.segs.push({ op: 'L', x, y }); }
function pbCubic(p: PathBuilder, x1: number, y1: number, x2: number, y2: number, x: number, y: number): void {
    p.segs.push({ op: 'C', x1, y1, x2, y2, x, y });
}
function pbClose(p: PathBuilder): void { p.segs.push({ op: 'Z' }); }

function segsToPdf(segs: readonly PathSeg[]): string {
    const out: string[] = [];
    for (const s of segs) {
        if (s.op === 'M') out.push(`${fmt(s.x || 0)} ${fmt(s.y || 0)} m`);
        else if (s.op === 'L') out.push(`${fmt(s.x || 0)} ${fmt(s.y || 0)} l`);
        else if (s.op === 'C') out.push(`${fmt(s.x1 || 0)} ${fmt(s.y1 || 0)} ${fmt(s.x2 || 0)} ${fmt(s.y2 || 0)} ${fmt(s.x || 0)} ${fmt(s.y || 0)} c`);
        else out.push('h');
    }
    return out.join('\n');
}

function rectSegs(x: number, y: number, w: number, h: number): PathSeg[] {
    const p: PathBuilder = { segs: [] };
    pbMove(p, x, y); pbLine(p, x + w, y); pbLine(p, x + w, y + h); pbLine(p, x, y + h); pbClose(p);
    return p.segs;
}

function roundedRectSegs(x: number, y: number, w: number, h: number, radius: number): PathSeg[] {
    const r = Math.max(0, Math.min(radius, w / 2, h / 2));
    if (!(r > 0.001)) return rectSegs(x, y, w, h);
    const k = 0.5522847498307936 * r;
    const p: PathBuilder = { segs: [] };
    pbMove(p, x + r, y);
    pbLine(p, x + w - r, y);
    pbCubic(p, x + w - r + k, y, x + w, y + r - k, x + w, y + r);
    pbLine(p, x + w, y + h - r);
    pbCubic(p, x + w, y + h - r + k, x + w - r + k, y + h, x + w - r, y + h);
    pbLine(p, x + r, y + h);
    pbCubic(p, x + r - k, y + h, x, y + h - r + k, x, y + h - r);
    pbLine(p, x, y + r);
    pbCubic(p, x, y + r - k, x + r - k, y, x + r, y);
    pbClose(p);
    return p.segs;
}

function ellipseSegs(cx: number, cy: number, rx: number, ry: number): PathSeg[] {
    const kx = 0.5522847498307936 * rx, ky = 0.5522847498307936 * ry;
    const p: PathBuilder = { segs: [] };
    pbMove(p, cx + rx, cy);
    pbCubic(p, cx + rx, cy + ky, cx + kx, cy + ry, cx, cy + ry);
    pbCubic(p, cx - kx, cy + ry, cx - rx, cy + ky, cx - rx, cy);
    pbCubic(p, cx - rx, cy - ky, cx - kx, cy - ry, cx, cy - ry);
    pbCubic(p, cx + kx, cy - ry, cx + rx, cy - ky, cx + rx, cy);
    pbClose(p);
    return p.segs;
}

/** 局部坐标系（y 向下）中的圆弧 → 三次贝塞尔路径段，sweep 为 a1 - a0（弧度，带符号） */
function arcSegs(cx: number, cy: number, r: number, a0: number, a1: number): PathSeg[] {
    const p: PathBuilder = { segs: [] };
    const sweep = a1 - a0;
    const steps = Math.max(1, Math.ceil(Math.abs(sweep) / (Math.PI / 2)));
    const step = sweep / steps;
    const k = (4 / 3) * Math.tan(step / 4);
    for (let i = 0; i < steps; i++) {
        const t1 = a0 + i * step, t2 = t1 + step;
        const c1 = Math.cos(t1), s1 = Math.sin(t1), c2 = Math.cos(t2), s2 = Math.sin(t2);
        const x1 = cx + r * c1, y1 = cy + r * s1, x2 = cx + r * c2, y2 = cy + r * s2;
        const c1x = x1 - k * r * s1, c1y = y1 + k * r * c1;
        const c2x = x2 + k * r * s2, c2y = y2 - k * r * c2;
        if (i === 0) pbMove(p, x1, y1);
        pbCubic(p, c1x, c1y, c2x, c2y, x2, y2);
    }
    return p.segs;
}

/* -------------------- 渐变（PDF Shading Type 2/3 + 拼接函数） -------------------- */

function gradientColors(f: Fill): { stops: { pos: number; color: RGBA }[]; alpha: number } | null {
    const stops = fillStops(f).slice().sort((a, b) => a.pos - b.pos);
    const out: { pos: number; color: RGBA }[] = [];
    for (const s of stops) {
        const c = parseColor(s.color);
        if (!c) return null;
        // 色标独立透明度无法用单色 shading 精确表达：交由光栅兜底
        if (c.a < 0.999 || (typeof s.alpha === 'number' && s.alpha < 0.999)) return null;
        out.push({ pos: Math.max(0, Math.min(100, s.pos)) / 100, color: { r: c.r, g: c.g, b: c.b, a: 1 } });
    }
    if (out.length < 2) return null;
    return { stops: out, alpha: clamp01(f.alpha) };
}

/** 线性 / 径向渐变是否可写为原生 PDF 渐变（不支持圆锥、椭圆径向与逐色标透明） */
export function fillIsVectorGradient(f: Fill): boolean {
    if (!f.enabled || f.mode === 'solid') return false;
    if (f.mode === 'conic') return false;
    if (f.mode === 'radial' && f.radialSizeX && f.radialSizeY) return false;
    return !!gradientColors(f);
}

/* -------------------- 文档上下文与页面渲染器 -------------------- */

interface FontEntry {
    key: string;
    baseName: string;
    serif: boolean;
    bold: boolean;
    bytes: Uint8Array;
    ttf: ParsedTTF;
    embedder: PdfFontEmbedder | null;
    resourceName: string;
}

class PdfDocContext {
    readonly writer = new PdfWriter();
    readonly textMode: PdfTextMode;
    readonly metrics: PdfTextMetrics;
    readonly fonts?: PdfFontProvider;
    readonly rasterize?: (req: PdfRasterRequest) => Promise<PdfRasterImage | null>;
    readonly assets: Record<string, string>;
    readonly dpi: number;
    private entries = new Map<string, FontEntry | null>();
    private silentEntries = new Map<string, FontEntry | null>();
    private fontCounter = 0;
    private silentCounter = 0;
    private alphaObjs = new Map<number, { name: string; id: number }>();
    private alphaCounter = 0;
    private imageCounter = 0;

    constructor(opts: PdfVectorDocOptions) {
        this.textMode = opts.textMode || 'text';
        this.metrics = opts.metrics;
        this.fonts = opts.fonts;
        this.rasterize = opts.rasterize;
        this.assets = opts.assets || {};
        this.dpi = opts.dpi || 300;
    }

    fontFor(stack: string, bold: boolean, italic: boolean): FontEntry | null {
        const provider = this.fonts;
        if (!provider) return null;
        let match: PdfFontMatch | null = null;
        try { match = provider.resolve(stack, bold, italic); } catch { match = null; }
        if (!match) return null;
        const cacheKey = `${match.key}|${this.textMode}`;
        if (this.entries.has(cacheKey)) return this.entries.get(cacheKey) || null;
        let ttf: ParsedTTF;
        try { ttf = parseTTF(match.bytes); } catch { this.entries.set(cacheKey, null); return null; }
        if (!ttf.hasGlyf) { this.entries.set(cacheKey, null); return null; }
        const resourceName = `F${++this.fontCounter}`;
        let embedder: PdfFontEmbedder | null = null;
        if (this.textMode === 'text') {
            try {
                embedder = new PdfFontEmbedder(this.writer, {
                    resourceName, baseName: match.baseName, bytes: match.bytes, serif: !!match.serif
                });
                if (match.fallbackFrom) embedder.markFallback(match.fallbackFrom);
            } catch {
                this.entries.set(cacheKey, null);
                return null;
            }
        }
        const entry: FontEntry = {
            key: match.key, baseName: match.baseName, serif: !!match.serif,
            bold: !!match.bold, bytes: match.bytes, ttf, embedder, resourceName
        };
        this.entries.set(cacheKey, entry);
        return entry;
    }

    /** 描边/合成加粗专用无 ToUnicode 字体副本：避免重复文本被选中复制 */
    silentFontFor(entry: FontEntry): FontEntry | null {
        if (this.silentEntries.has(entry.key)) return this.silentEntries.get(entry.key) || null;
        if (!entry.embedder) return null;
        const resourceName = `FS${++this.silentCounter}`;
        let embedder: PdfFontEmbedder | null = null;
        try {
            embedder = new PdfFontEmbedder(this.writer, {
                resourceName, baseName: entry.baseName, bytes: entry.bytes,
                serif: entry.serif, silentToUnicode: true
            });
        } catch {
            this.silentEntries.set(entry.key, null);
            return null;
        }
        const silent: FontEntry = {
            key: entry.key, baseName: entry.baseName, serif: entry.serif, bold: entry.bold,
            bytes: entry.bytes, ttf: entry.ttf, embedder, resourceName
        };
        this.silentEntries.set(entry.key, silent);
        return silent;
    }

    alphaName(alpha: number): string {
        const a = Math.round(clamp01(alpha) * 1000) / 1000;
        let rec = this.alphaObjs.get(a);
        if (!rec) {
            const name = `GS${++this.alphaCounter}`;
            const id = this.writer.add(`<< /Type /ExtGState /ca ${pdfNum(a, 3)} /CA ${pdfNum(a, 3)} >>`);
            rec = { name, id };
            this.alphaObjs.set(a, rec);
        }
        return rec.name;
    }

    alphaObjectId(name: string): number {
        for (const rec of this.alphaObjs.values()) if (rec.name === name) return rec.id;
        return 0;
    }

    nextImageName(): string {
        return `Im${++this.imageCounter}`;
    }

    addImage(img: PdfRasterImage): number {
        return addPdfImage(this.writer, img);
    }

    finalizeFonts(): void {
        for (const entry of this.entries.values()) entry?.embedder?.finalize();
        for (const entry of this.silentEntries.values()) entry?.embedder?.finalize();
    }
}

class PageRenderer {
    private doc: PdfDocContext;
    private writer: PdfWriter;
    private bounds: ExportBounds;
    private H: number;
    private ops: string[] = [];
    private fontsUsed = new Map<string, FontEntry>();
    private imagesUsed = new Map<string, number>();
    private alphasUsed = new Set<string>();
    private shadingsUsed = new Map<string, number>();
    private shadingCounter = 0;
    private curAlpha = 1;
    private alphaStack: number[] = [];

    constructor(doc: PdfDocContext, bounds: ExportBounds) {
        this.doc = doc;
        this.writer = doc.writer;
        this.bounds = bounds;
        this.H = bounds.h;
    }

    private emit(s: string): void { this.ops.push(s); }

    private push(): void { this.emit('q'); this.alphaStack.push(this.curAlpha); }
    private pop(): void { this.emit('Q'); this.curAlpha = this.alphaStack.pop() ?? 1; }

    private useAlpha(alpha: number): void {
        const a = Math.round(clamp01(alpha) * 1000) / 1000;
        if (a === this.curAlpha) return;
        this.curAlpha = a;
        const name = this.doc.alphaName(a);
        this.alphasUsed.add(name);
        this.emit(`/${name} gs`);
    }

    private useFont(entry: FontEntry): string {
        this.fontsUsed.set(entry.resourceName, entry);
        return entry.resourceName;
    }

    private fillColor(c: RGBA, alpha: number): void {
        this.useAlpha(alpha * c.a);
        this.emit(`${fmt(c.r / 255)} ${fmt(c.g / 255)} ${fmt(c.b / 255)} rg`);
    }

    private strokeColor(c: RGBA, alpha: number): void {
        this.useAlpha(alpha * c.a);
        this.emit(`${fmt(c.r / 255)} ${fmt(c.g / 255)} ${fmt(c.b / 255)} RG`);
    }

    private paintPath(segs: readonly PathSeg[], op: 'f' | 'S' | 'f*' | 'B' | 'n'): void {
        if (!segs.length) return;
        this.emit(segsToPdf(segs));
        this.emit(op);
    }

    /** 注册渐变 shading（在当前用户空间即元素本地坐标系中生效），返回资源名；失败返回 null */
    private addFillShading(f: Fill, w: number, h: number): { name: string; alpha: number } | null {
        const g = gradientColors(f);
        if (!g) return null;
        const stops = g.stops.map(s => ({ pos: s.pos, color: s.color }));
        // 色标未覆盖 0/1 时按首尾色延展，保证函数区间完整覆盖 [0,1]
        if (stops[0].pos > 0.0001) stops.unshift({ pos: 0, color: stops[0].color });
        if (stops[stops.length - 1].pos < 0.9999) stops.push({ pos: 1, color: stops[stops.length - 1].color });
        // 处理重复位置：相邻相同位置微移，避免函数区间为零
        const pos: number[] = [];
        for (let i = 0; i < stops.length; i++) {
            let p = stops[i].pos;
            if (i > 0 && p <= pos[i - 1]) p = Math.min(1, pos[i - 1] + 1e-4);
            pos.push(p);
        }
        pos[pos.length - 1] = 1;
        let fnId: number;
        if (stops.length === 2) {
            const c0 = stops[0].color, c1 = stops[1].color;
            fnId = this.writer.add(`<< /FunctionType 2 /Domain [0 1] /C0 [${fmt(c0.r / 255)} ${fmt(c0.g / 255)} ${fmt(c0.b / 255)}] /C1 [${fmt(c1.r / 255)} ${fmt(c1.g / 255)} ${fmt(c1.b / 255)}] /N 1 >>`);
        } else {
            const fns: number[] = [];
            for (let i = 0; i < stops.length - 1; i++) {
                const c0 = stops[i].color, c1 = stops[i + 1].color;
                fns.push(this.writer.add(`<< /FunctionType 2 /Domain [0 1] /C0 [${fmt(c0.r / 255)} ${fmt(c0.g / 255)} ${fmt(c0.b / 255)}] /C1 [${fmt(c1.r / 255)} ${fmt(c1.g / 255)} ${fmt(c1.b / 255)}] /N 1 >>`));
            }
            const bounds = pos.slice(1, -1).map(p => pdfNum(p, 5)).join(' ');
            const encode = Array.from({ length: stops.length - 1 }, () => '0 1').join(' ');
            fnId = this.writer.add(`<< /FunctionType 3 /Domain [0 1] /Functions [${fns.map(id => `${id} 0 R`).join(' ')}] /Bounds [${bounds}] /Encode [${encode}] >>`);
        }
        let coords: string;
        if (f.mode === 'radial') {
            const cx = w * f.posX / 100, cy = h * f.posY / 100;
            const r = Math.max(1e-3, Math.max(w, h) * 0.75);
            coords = `${fmt(cx)} ${fmt(cy)} 0 ${fmt(cx)} ${fmt(cy)} ${fmt(r)}`;
            const id = this.writer.add(`<< /ShadingType 3 /ColorSpace /DeviceRGB /Coords [${coords}] /Function ${fnId} 0 R /Extend [true true] >>`);
            const name = `Sh${++this.shadingCounter}`;
            this.shadingsUsed.set(name, id);
            return { name, alpha: g.alpha };
        }
        if (f.mode !== 'linear') return null;
        const rad = f.angle * Math.PI / 180;
        const cx = w / 2, cy = h / 2;
        const len = (Math.abs(w * Math.sin(rad)) + Math.abs(h * Math.cos(rad))) / 2;
        const dx = Math.sin(rad) * len, dy = -Math.cos(rad) * len;
        coords = `${fmt(cx - dx)} ${fmt(cy - dy)} ${fmt(cx + dx)} ${fmt(cy + dy)}`;
        const id = this.writer.add(`<< /ShadingType 2 /ColorSpace /DeviceRGB /Coords [${coords}] /Function ${fnId} 0 R /Extend [true true] >>`);
        const name = `Sh${++this.shadingCounter}`;
        this.shadingsUsed.set(name, id);
        return { name, alpha: g.alpha };
    }

    private paintGradientFill(f: Fill, w: number, h: number, clip: readonly PathSeg[], opacity: number, evenodd = false): boolean {
        const sh = this.addFillShading(f, w, h);
        if (!sh) return false;
        this.push();
        this.emit(segsToPdf(clip));
        this.emit(evenodd ? 'W* n' : 'W n');
        this.useAlpha(opacity * sh.alpha);
        this.emit(`/${sh.name} sh`);
        this.pop();
        return true;
    }

    /** 按填充设置绘制路径（纯色或线性/径向渐变）；返回 false 表示需要光栅兜底 */
    private fillPathWithFill(f: Fill, w: number, h: number, clip: readonly PathSeg[], opacity: number, evenodd = false): boolean {
        if (!f.enabled) return true;
        if (f.mode === 'solid') {
            const c = parseColor(f.color);
            if (!c) return true;
            this.push();
            this.fillColor(c, opacity * clamp01(f.alpha));
            this.paintPath(clip, evenodd ? 'f*' : 'f');
            this.pop();
            return true;
        }
        if (!fillIsVectorGradient(f)) return false;
        return this.paintGradientFill(f, w, h, clip, opacity, evenodd);
    }

    /* ---------- 文字绘制 ---------- */

    private textObject(
        font: PdfFontEmbedder, entry: FontEntry, text: string, x: number, y: number, fontSize: number,
        opts: { color?: RGBA; stroke?: RGBA; alpha: number; mode: 0 | 1 | 2 | 7; lineWidth?: number; letterSpacing?: number; shear?: number }
    ): void {
        const res = this.useFont(entry);
        const ls = opts.letterSpacing || 0;
        const shear = opts.shear || 0;
        this.emit('BT');
        this.emit(`/${res} ${fmt(fontSize)} Tf`);
        if (ls) this.emit(`${fmt(ls)} Tc`);
        this.emit(`${opts.mode} Tr`);
        if (opts.color) this.fillColor(opts.color, opts.alpha);
        if (opts.stroke) this.strokeColor(opts.stroke, opts.alpha);
        if (opts.lineWidth !== undefined) this.emit(`${fmt(opts.lineWidth)} w`);
        this.emit(`1 0 ${fmt(shear)} -1 ${fmt(x)} ${fmt(y)} Tm`);
        this.emit(`${font.encode(text)} Tj`);
        this.emit('ET');
        if (ls) this.emit('0 Tc');
    }

    /** 绘制一段文字（填充 + 可选描边 + 合成加粗）；返回 false 表示字体缺字需兜底 */
    private drawText(
        text: string, x: number, y: number, fontSize: number, entry: FontEntry | null, bold: boolean, italic: boolean,
        color: RGBA | null, alpha: number, opts?: { stroke?: RGBA | null; strokeWidth?: number; strokeAlign?: 'center' | 'inside' | 'outside'; letterSpacing?: number }
    ): boolean {
        if (!text) return true;
        if (!entry) return false;
        for (const ch of text) {
            if (ch === '\n' || ch === '\r') continue;
            if (!entry.ttf.cmap.get(ch.codePointAt(0) || 0)) return false;
        }
        const shear = italic && Math.abs(entry.ttf.italicAngle) < 1 ? 0.2 : 0;
        const ls = opts?.letterSpacing || 0;
        if (this.doc.textMode === 'outline') {
            return this.drawTextOutline(entry, text, x, y, fontSize, color, alpha, { shear, letterSpacing: ls, stroke: opts?.stroke || null, strokeWidth: opts?.strokeWidth || 0, strokeAlign: opts?.strokeAlign || 'center', bold });
        }
        const font = entry.embedder;
        if (!font) return false;
        const silentEntry = this.doc.silentFontFor(entry);
        const silentFont = silentEntry?.embedder || font;
        const silentRes = silentEntry || entry;
        const syntheticBold = bold && !entry.bold;
        const boldW = syntheticBold ? fontSize * 0.032 : 0;
        const st = opts?.stroke && opts.strokeWidth && opts.strokeWidth > 0 ? { color: opts.stroke, width: opts.strokeWidth, align: opts.strokeAlign || 'center' } : null;
        const base = { alpha, letterSpacing: ls, shear };
        if (color && st && st.align === 'center' && !syntheticBold) {
            // 居中描边：Tr 2（填充 + 描边）单次绘制，文本复制不重复
            this.textObject(font, entry, text, x, y, fontSize, {
                ...base, color, stroke: st.color, mode: 2, lineWidth: st.width
            });
            return true;
        }
        if (color) {
            this.textObject(font, entry, text, x, y, fontSize, { ...base, color, mode: 0 });
        }
        if (syntheticBold) {
            const bc = color || { r: 0, g: 0, b: 0, a: 1 };
            this.textObject(silentFont, silentRes, text, x, y, fontSize, { ...base, stroke: bc, mode: 1, lineWidth: boldW });
        }
        if (st) {
            const w = st.align === 'center' ? st.width : st.width * 2;
            if (st.align === 'outside') {
                this.textObject(silentFont, silentRes, text, x, y, fontSize, { ...base, stroke: st.color, mode: 1, lineWidth: w });
                if (color) this.textObject(font, entry, text, x, y, fontSize, { ...base, color, mode: 0 });
            } else if (st.align === 'inside') {
                // 以字形轮廓作为剪切区，描边只保留在内侧
                this.push();
                this.textObject(silentFont, silentRes, text, x, y, fontSize, { ...base, mode: 7 });
                this.textObject(silentFont, silentRes, text, x, y, fontSize, { ...base, stroke: st.color, mode: 1, lineWidth: w });
                this.pop();
            } else {
                this.textObject(silentFont, silentRes, text, x, y, fontSize, { ...base, stroke: st.color, mode: 1, lineWidth: w });
            }
        }
        return true;
    }

    /** 转曲模式：字形轮廓直接转为矢量路径（不嵌入字体、不产生文本对象） */
    private drawTextOutline(
        entry: FontEntry, text: string, x: number, y: number, fontSize: number, color: RGBA | null, alpha: number,
        opts: { shear: number; letterSpacing: number; stroke: RGBA | null; strokeWidth: number; strokeAlign: 'center' | 'inside' | 'outside'; bold: boolean }
    ): boolean {
        const ttf = entry.ttf;
        const scale = fontSize / (ttf.unitsPerEm || 1000);
        const syntheticBold = opts.bold && !entry.bold;
        const all: PathSeg[] = [];
        let penX = 0;
        for (const ch of text) {
            const cp = ch.codePointAt(0) || 0;
            const gid = ttf.cmap.get(cp) || 0;
            if (!gid) return false;
            const cmds = glyphCmds(ttf, gid);
            const ox = x + penX;
            for (const c of cmds) {
                if (c.op === 'Z') { all.push({ op: 'Z' }); continue; }
                const tx = (px: number, py: number): [number, number] => [ox + (px * scale) + opts.shear * (py * scale), y - py * scale];
                if (c.op === 'M') { const [qx, qy] = tx(c.x || 0, c.y || 0); all.push({ op: 'M', x: qx, y: qy }); }
                else if (c.op === 'L') { const [qx, qy] = tx(c.x || 0, c.y || 0); all.push({ op: 'L', x: qx, y: qy }); }
                else if (c.op === 'Q') {
                    const [sx, sy] = tx(c.x || 0, c.y || 0);
                    const [qx, qy] = tx(c.x1 || 0, c.y1 || 0);
                    const cur = lastPoint(all);
                    const c1x = cur[0] + (2 / 3) * (qx - cur[0]), c1y = cur[1] + (2 / 3) * (qy - cur[1]);
                    const c2x = sx + (2 / 3) * (qx - sx), c2y = sy + (2 / 3) * (qy - sy);
                    all.push({ op: 'C', x1: c1x, y1: c1y, x2: c2x, y2: c2y, x: sx, y: sy });
                } else if (c.op === 'C') {
                    const [x1, y1] = tx(c.x1 || 0, c.y1 || 0);
                    const [x2, y2] = tx(c.x2 || 0, c.y2 || 0);
                    const [qx, qy] = tx(c.x || 0, c.y || 0);
                    all.push({ op: 'C', x1, y1, x2, y2, x: qx, y: qy });
                }
            }
            penX += (ttf.advances[gid] / (ttf.unitsPerEm || 1000)) * fontSize + opts.letterSpacing;
        }
        if (!all.length) return true;
        const st = opts.stroke && opts.strokeWidth > 0 ? opts : null;
        if (color) {
            this.fillColor(color, alpha);
            this.paintPath(all, 'f');
        }
        if (syntheticBold) {
            const bc = color || { r: 0, g: 0, b: 0, a: 1 };
            this.strokeColor(bc, alpha);
            this.emit(`${fmt(fontSize * 0.032)} w`);
            this.emit('1 J 1 j');
            this.paintPath(all, 'S');
        }
        if (st) {
            const w = st.strokeAlign === 'center' ? st.strokeWidth : st.strokeWidth * 2;
            this.strokeColor(st.stroke!, alpha);
            this.emit(`${fmt(w)} w`);
            this.emit('1 J 1 j');
            this.paintPath(all, 'S');
        }
        return true;
    }

    /* ---------- 元素分类 ---------- */

    private hasImage(el: CanvasElement): boolean {
        return !!(el.image && this.doc.assets[el.image.assetId]);
    }

    private needsRaster(el: CanvasElement): string | null {
        if (el.type === 'image' || this.hasImage(el)) return 'image';
        if (el.svgEditable) return 'svg';
        if (el.light) return 'light';
        if (el.shadow && el.shadow.enabled) return 'shadow';
        if (el.blendMode && el.blendMode !== 'normal') return 'blend';
        if (el.maskAssetId && this.doc.assets[el.maskAssetId]) return 'mask';
        if (hasLightArcMask(el)) return 'light-arc';
        if (el.transparency && supportsTransparency(el)) return 'transparency';
        const st = el.stroke;
        if (st && st.width > 0 && st.gradient && el.type !== 'table' && el.type !== 'dimension') return 'gradient-stroke';
        if (el.type === 'line' || el.type === 'curve') {
            if (st && st.gradient && el.type === 'line') return 'gradient-stroke';
            if (el.type === 'curve' && curveStrokeOn(el) && st && st.gradient) return 'gradient-stroke';
        }
        if (el.type === 'text') {
            const t = el.text;
            if (!t) return 'text';
            if (el.fill.enabled && el.fill.mode !== 'solid' && !fillIsVectorGradient(el.fill)) return 'gradient-text';
            const hasUncoloredRun = t.runs.some(r => r.text && !r.color);
            if (hasUncoloredRun && el.fill.enabled && el.fill.mode !== 'solid') return 'gradient-text';
            if (!this.textRunsRenderable(t.runs, t.fontFamily, (r) => r.bold || t.fontWeight >= 600, (r) => r.italic)) return 'font-missing';
            return null;
        }
        if (el.type === 'table') {
            if (!el.table) return 'table';
            const spec = el.table;
            const layout = computeTableLayout(spec, el.w, el.h);
            for (const cell of layout.cells) {
                if (!this.textRunsRenderable(cell.runs, cell.fontFamily, r => r.bold || cell.fontWeight >= 600, r => r.italic)) return 'font-missing';
            }
            return null;
        }
        if (el.type === 'dimension') {
            if (!el.dimension) return 'dimension';
            const l = computeDimensionLayout(el.dimension);
            for (const t of l.texts) {
                if (!this.textRunsRenderable([{ text: t.text, bold: false, italic: false, underline: false, color: '' }], t.fontFamily, () => false, () => false)) return 'font-missing';
            }
            return null;
        }
        if (el.type === 'curve') {
            if (curveFillOn(el) && el.fill.mode !== 'solid' && !fillIsVectorGradient(el.fill)) return 'curve-fill';
            return null;
        }
        if (el.fill.enabled && el.fill.mode !== 'solid' && !fillIsVectorGradient(el.fill)) return 'shape-fill';
        if (el.type !== 'rect' && el.type !== 'circle' && el.type !== 'line' && !shapePoints(el)) return 'shape';
        return null;
    }

    private textRunsRenderable(runs: readonly TextRun[], stack: string, boldOf: (r: TextRun) => boolean, italicOf: (r: TextRun) => boolean): boolean {
        for (const run of runs) {
            if (!run.text) continue;
            const entry = this.doc.fontFor(stack, boldOf(run), italicOf(run));
            if (!entry) return false;
            for (const ch of run.text) {
                if (ch === '\n' || ch === '\r') continue;
                if (!entry.ttf.cmap.get(ch.codePointAt(0) || 0)) return false;
            }
        }
        return true;
    }

    /* ---------- 主入口 ---------- */

    async renderElement(el: CanvasElement): Promise<void> {
        const reason = this.needsRaster(el);
        if (reason) { await this.drawRasterElement(el); return; }
        const h = el.type === 'line' ? lineHeightFor(el) : el.h;
        const w = el.w;
        const opacity = clamp01(el.opacity);
        const m = elementToWorld(el, h);
        const sx = el.flipX ? -1 : 1, sy = el.flipY ? -1 : 1;
        const fx = el.flipX ? w : 0, fy = el.flipY ? h : 0;
        const a = m.a * sx, b = m.b * sx, c = m.c * sy, d = m.d * sy;
        const ex = m.a * fx + m.c * fy + m.e - this.bounds.x;
        const ey = this.H + this.bounds.y - (m.b * fx + m.d * fy + m.f);
        // PDF 矩阵（含 y 翻转）：X = a*x + c*y + ex；Y = -b*x - d*y + ey
        const pdfA = a, pdfB = -b, pdfC = c, pdfD = -d;
        this.push();
        this.emit(`${fmt(pdfA)} ${fmt(pdfB)} ${fmt(pdfC)} ${fmt(pdfD)} ${fmt(ex)} ${fmt(ey)} cm`);
        // 剪切蒙版（矢量多边形裁剪）：clipPointsForTarget 返回镜像后的局部坐标，这里还原到未镜像局部系
        const clipMask = el.clipId ? clipMaskOf(el, this.allElements) : null;
        if (clipMask) {
            const pts = clipPointsForTarget(el, clipMask, h);
            if (pts.length >= 3) {
                const cp: PathSeg[] = pts.map((p, i) => {
                    const px = el.flipX ? w - p.x : p.x;
                    const py = el.flipY ? h - p.y : p.y;
                    return i === 0 ? { op: 'M' as const, x: px, y: py } : { op: 'L' as const, x: px, y: py };
                });
                cp.push({ op: 'Z' });
                this.emit(segsToPdf(cp));
                this.emit('W n');
            }
        }
        if (el.type === 'table' && el.table) this.drawTable(el, opacity);
        else if (el.type === 'dimension' && el.dimension) this.drawDimension(el, el.dimension, opacity);
        else if (el.type === 'text' && el.text) this.drawTextElement(el, opacity);
        else if (el.type === 'line' && el.line) this.drawLine(el, el.line, h, opacity);
        else if (el.type === 'curve' && el.curve) this.drawCurve(el, el.curve, opacity);
        else this.drawShape(el, h, opacity);
        this.pop();
    }

    /** 当前页参与渲染的元素列表（用于查找剪切蒙版），由 render() 注入 */
    private allElements: readonly CanvasElement[] = [];

    async render(elements: readonly CanvasElement[]): Promise<void> {
        this.allElements = elements;
        const maskIds = clipMaskIdSet(elements);
        for (const el of elements) {
            if (maskIds.has(el.id) || !el.visible || !el.exportVisible) continue;
            await this.renderElement(el);
        }
    }

    private async drawRasterElement(el: CanvasElement): Promise<void> {
        const cb = this.doc.rasterize;
        if (!cb) return;
        const box = getAABB(el);
        const pad = exportInkPadding(el) + 12;
        const b = this.bounds;
        const rx = Math.max(b.x - 2, box.left - pad);
        const ry = Math.max(b.y - 2, box.top - pad);
        const rr = Math.min(b.x + b.w + 2, box.right + pad);
        const rb = Math.min(b.y + b.h + 2, box.bottom + pad);
        const rect: ExportBounds = { x: rx, y: ry, w: rr - rx, h: rb - ry };
        if (!(rect.w > 0.01) || !(rect.h > 0.01)) return;
        let img: PdfRasterImage | null = null;
        try { img = await cb({ element: el, rect, dpi: this.doc.dpi }); } catch { img = null; }
        if (!img) return;
        const id = this.doc.addImage(img);
        const name = this.doc.nextImageName();
        this.imagesUsed.set(name, id);
        const x0 = rect.x - b.x;
        const yTop = this.H + b.y - rect.y;
        this.push();
        this.emit(`${fmt(rect.w)} 0 0 ${fmt(rect.h)} ${fmt(x0)} ${fmt(yTop - rect.h)} cm`);
        this.emit(`/${name} Do`);
        this.pop();
    }

    /* ---------- 形状 ---------- */

    private shapePath(el: CanvasElement, h: number): PathSeg[] {
        const w = el.w;
        const pts = shapePoints(el);
        if (pts) {
            const segs: PathSeg[] = pts.map((p, i) => ({
                op: i === 0 ? 'M' as const : 'L' as const,
                x: (p[0] / 100) * w,
                y: (p[1] / 100) * h
            }));
            segs.push({ op: 'Z' });
            return segs;
        }
        if (el.type === 'circle') return ellipseSegs(w / 2, h / 2, w / 2, h / 2);
        const cs = cornerStateOf(el);
        const radius = cs.mode === 1 ? cs.size : el.borderRadius;
        return roundedRectSegs(0, 0, w, h, radius);
    }

    private drawShape(el: CanvasElement, h: number, opacity: number): void {
        const w = el.w;
        const path = this.shapePath(el, h);
        const f = el.fill;
        const st = el.stroke && el.stroke.width > 0 ? el.stroke : null;
        // 填充
        if (f.enabled) {
            if (!this.fillPathWithFill(f, w, h, path, opacity)) return;
        }
        if (!st) return;
        this.strokeShapePath(path, st, el, h, opacity, true);
    }

    private strokeShapePath(path: PathSeg[], st: Stroke, el: CanvasElement, h: number, opacity: number, allowInsideClip: boolean): void {
        const sc = parseColor(st.color);
        if (!sc) return;
        const align = st.align || 'center';
        const baseW = Math.min(st.width, 40);
        const lw = align === 'center' ? baseW : baseW * 2;
        const dash = st.style === 'dashed' ? [st.width * 3, st.width * 2] : st.style === 'dotted' ? [st.width, st.width * 1.5] : [];
        this.push();
        if (align === 'inside' && allowInsideClip) {
            this.emit(segsToPdf(path));
            this.emit('W n');
        } else if (align === 'outside' && allowInsideClip) {
            const pad = baseW * 2 + 8;
            const outer = rectSegs(-pad, -pad, el.w + pad * 2, h + pad * 2);
            this.emit(segsToPdf([...outer, ...path]));
            this.emit('W* n');
        }
        this.strokeColor(sc, opacity);
        this.emit(`${fmt(lw)} w`);
        this.emit('1 J 1 j');
        if (dash.length) this.emit(`[${dash.map(v => fmt(v)).join(' ')}] 0 d`);
        this.paintPath(path, 'S');
        this.pop();
    }

    /* ---------- 线条 ---------- */

    private drawLine(el: CanvasElement, ln: LineSpec, h: number, opacity: number): void {
        const w = el.w;
        const y = h / 2;
        const color = parseColor(ln.color);
        if (!color) return;
        const capMode = ln.lineCap || 'round';
        this.strokeColor(color, opacity);
        this.emit(`${fmt(ln.width)} w`);
        this.emit(`${capMode === 'round' ? 1 : 0} J 1 j`);
        if (ln.style === 'wavy') {
            const { amp, period } = wavyGeom(ln);
            const spec = wavyDashSpec(ln);
            if (spec) this.emit(`[${spec.dash.split(/[\s,]+/).filter(Boolean).map(v => fmt(Number(v))).join(' ')}] ${fmt(spec.offset)} d`);
            this.emit(`${ln.dash === 'dashed' ? 0 : (capMode === 'round' ? 1 : 0)} J`);
            const segs: PathSeg[] = [{ op: 'M', x: 0, y }];
            for (let x = 0; x < w; x += period / 2) {
                const cy = y + (Math.floor(x / (period / 2)) % 2 ? amp : -amp);
                segs.push({ op: 'C', x1: x + period / 6, y1: y + (2 / 3) * (cy - y), x2: x + period / 3, y2: y + (2 / 3) * (cy - y), x: x + period / 2, y });
            }
            this.push();
            this.emit(segsToPdf(rectSegs(0, 0, w, h)));
            this.emit('W n');
            this.paintPath(segs, 'S');
            this.pop();
            this.drawCaps(capMetrics(ln), 0, y, false, ln.startCap, color, opacity);
            this.drawCaps(capMetrics(ln), w, y, true, ln.endCap, color, opacity);
            return;
        }
        const dash = ln.style === 'dashed' ? [ln.width * 3, ln.width * 2] : ln.style === 'dotted' ? [ln.width, ln.width * 1.5] : [];
        if (dash.length) this.emit(`[${dash.map(v => fmt(v)).join(' ')}] 0 d`);
        const capExt = capMode === 'round' ? ln.width / 2 : 0;
        const x0 = capShaftInset(ln.startCap, ln) + capExt;
        const x1 = Math.max(x0, w - capShaftInset(ln.endCap, ln) - capExt);
        this.emit(`${fmt(x0)} ${fmt(y)} m ${fmt(x1)} ${fmt(y)} l S`);
        this.emit('[] 0 d');
        this.drawCaps(capMetrics(ln), 0, y, false, ln.startCap, color, opacity);
        this.drawCaps(capMetrics(ln), w, y, true, ln.endCap, color, opacity);
    }

    private drawCaps(
        m: ReturnType<typeof capMetrics>, x: number, y: number,
        mirror: boolean, style: LineSpec['startCap'], color: RGBA, opacity: number
    ): void {
        const shape = capShape(style, m);
        if (!shape) return;
        const segs = parseSvgPath(shape.d);
        if (!segs.length) return;
        this.push();
        this.emit(`${mirror ? -1 : 1} 0 0 1 ${fmt(x)} ${fmt(y)} cm`);
        if (shape.fill) {
            this.fillColor(color, opacity);
            this.paintPath(segs, 'f');
        }
        if (shape.stroke) {
            this.strokeColor(color, opacity);
            this.emit(`${fmt(m.line)} w 1 J 1 j`);
            this.paintPath(segs, 'S');
        }
        this.pop();
    }

    /* ---------- 曲线 ---------- */

    private drawCurve(el: CanvasElement, c: Curve, opacity: number): void {
        const w = el.w, h = el.h;
        const ln = el.line!;
        const d = curvePathD(c, w, h);
        const path = parseSvgPath(d);
        if (!path.length) return;
        const evenodd = (c.fillRule || (c.subpaths && c.subpaths.length ? 'evenodd' : 'nonzero')) === 'evenodd';
        if (curveFillOn(el) && el.fill.enabled) {
            if (!this.fillPathWithFill(el.fill, w, h, path, opacity, evenodd)) return;
        }
        if (curveStrokeOn(el)) {
            const color = parseColor(ln.color);
            if (color) {
                const dash = ln.style === 'dashed' ? [ln.width * 3, ln.width * 2] : ln.style === 'dotted' ? [0.1, ln.width * 1.8] : [];
                const linecap = c.closed || c.lineCap === 'round' ? 1 : 0;
                this.strokeColor(color, opacity);
                this.emit(`${fmt(ln.width)} w ${linecap} J 1 j`);
                if (dash.length) this.emit(`[${dash.map(v => fmt(v)).join(' ')}] 0 d`);
                this.emit(segsToPdf(path));
                this.emit('S');
                this.emit('[] 0 d');
            }
        }
        if (!c.closed) {
            const m = capMetrics(ln);
            const t = curveEndTangents(c, w, h);
            if (t.start && ln.startCap !== 'none') this.drawCurveCap(m, t.start, ln.startCap, colorOf(ln), opacity);
            if (t.end && ln.endCap !== 'none') this.drawCurveCap(m, t.end, ln.endCap, colorOf(ln), opacity);
        }
    }

    private drawCurveCap(m: ReturnType<typeof capMetrics>, pt: { x: number; y: number; angle: number }, style: LineSpec['startCap'], color: RGBA, opacity: number): void {
        const shape = capShape(style, m);
        if (!shape) return;
        const segs = parseSvgPath(shape.d);
        if (!segs.length) return;
        const rad = (pt.angle + 180) * Math.PI / 180;
        const cos = Math.cos(rad), sin = Math.sin(rad);
        this.push();
        this.emit(`${fmt(cos)} ${fmt(sin)} ${fmt(-sin)} ${fmt(cos)} ${fmt(pt.x)} ${fmt(pt.y)} cm`);
        if (shape.fill) {
            this.fillColor(color, opacity);
            this.paintPath(segs, 'f');
        }
        if (shape.stroke) {
            this.strokeColor(color, opacity);
            this.emit(`${fmt(m.line)} w 1 J 1 j`);
            this.paintPath(segs, 'S');
        }
        this.pop();
    }

    /* ---------- 文字元素 ---------- */

    private textInkFit(el: CanvasElement, lines: ReturnType<typeof layoutText>): { padTop: number; padBottom: number } {
        const t = el.text!;
        if (el.legacyTextLayoutPreserved) return { padTop: 0, padBottom: 0 };
        const metrics = this.doc.metrics;
        const lh = textLineHeight(t.fontSize, t.lineHeight, t.lineSpacing);
        let baseline = 0;
        const runs = t.runs.filter(r => r.text);
        for (const run of (runs.length ? runs : [{ text: '', bold: false, italic: false, underline: false, color: '' }])) {
            const box = metrics.fontBox(t, run);
            baseline = Math.max(baseline, textLineBaseline(t.fontSize, t.lineHeight + t.lineSpacing / Math.max(1, t.fontSize), box.ascent, box.descent));
        }
        const first = lines[0] || [], last = lines[lines.length - 1] || [];
        let asc = 0, desc = 0;
        for (const tok of first) {
            if (!tok.text.trim()) continue;
            asc = Math.max(asc, metrics.inkAscent(tok.run, t, tok.text));
        }
        for (const tok of last) {
            if (!tok.text.trim()) continue;
            desc = Math.max(desc, metrics.inkDescent(tok.run, t, tok.text));
            if (tok.run.underline) desc = Math.max(desc, t.fontSize * 0.14 + Math.max(1, t.fontSize / 16));
        }
        const padTop = Math.max(0, asc - baseline);
        const padBottom = Math.max(0, baseline + desc - lh);
        return { padTop, padBottom };
    }

    private drawTextElement(el: CanvasElement, opacity: number): void {
        const t = el.text!;
        const metrics = this.doc.metrics;
        const lines = layoutText(el, t.sizeMode === 'autoWH' ? 1e9 : Math.max(1, el.w), (run, text) => metrics.width(run, t, text));
        const ink = this.textInkFit(el, lines);
        const lh = textLineHeight(t.fontSize, t.lineHeight, t.lineSpacing);
        const st = el.stroke && el.stroke.width > 0 ? el.stroke : null;
        const strokeColor = st ? parseColor(st.color) : null;
        const strokeWidth = st ? Math.min(st.width, 60) : 0;
        const strokeAlign = st ? (st.align || 'center') : 'center';
        const defaultFill = el.fill.enabled && el.fill.mode === 'solid' ? parseColor(el.fill.color) : null;
        let lineY = ink.padTop;
        lines.forEach((tokens, li) => {
            if (li > 0 && tokens.paraStart) lineY += t.paraSpacing;
            const inset = tokens.paraStart ? Math.min(t.indent, el.w) : 0;
            const avail = Math.max(1, el.w - inset);
            const gaps = tokens.length - 1;
            const spacing = t.letterSpacing;
            const total = tokens.reduce((a, tok) => a + tok.w, 0) + Math.max(0, gaps) * spacing;
            const justify = t.align === 'justify' && li < lines.length - 1 && !lines[li].forcedEnd && gaps > 0;
            const extra = justify ? Math.max(0, avail - total) / gaps : 0;
            let x = t.align === 'center' ? inset + (avail - total) / 2 : t.align === 'right' ? el.w - total : inset;
            const tokenX: number[] = [];
            const tokenBaseline: number[] = [];
            const tokenColors: (RGBA | null)[] = [];
            tokens.forEach((tok, ti) => {
                const r = tok.run;
                const bold = r.bold || t.fontWeight >= 600;
                const entry = this.doc.fontFor(t.fontFamily, bold, r.italic);
                const box = metrics.fontBox(t, r);
                const baseline = lineY + textLineBaseline(t.fontSize, t.lineHeight + t.lineSpacing / Math.max(1, t.fontSize), box.ascent, box.descent);
                tokenX[ti] = x;
                tokenBaseline[ti] = baseline;
                const color = r.color ? parseColor(r.color) : defaultFill;
                tokenColors[ti] = color;
                this.drawText(tok.text, x, baseline, t.fontSize, entry, bold, r.italic, color, opacity, {
                    stroke: strokeColor, strokeWidth, strokeAlign, letterSpacing: spacing
                });
                x += tok.w + (ti < tokens.length - 1 ? spacing + extra : 0);
            });
            const segments = underlineSegments(tokens.map(tok => !!tok.run.underline), tokenX, tokens.map(tok => tok.w));
            for (const seg of segments) {
                const color = tokenColors[seg.from] || { r: 0, g: 0, b: 0, a: 1 };
                const ux = seg.x, uy = tokenBaseline[seg.from] + t.fontSize * 0.14;
                const uw = Math.max(1, seg.end - seg.x), uh = Math.max(1, t.fontSize / 16);
                this.fillColor(color, opacity);
                this.paintPath(rectSegs(ux, uy, uw, uh), 'f');
            }
            lineY += lh;
        });
    }

    /* ---------- 原生表格 ---------- */

    private drawTable(el: CanvasElement, opacity: number): void {
        const spec = el.table!;
        const w = el.w, h = el.h;
        const layout = computeTableLayout(spec, w, h);
        const r = Math.min(el.borderRadius || 0, w / 2, h / 2);
        const clip = roundedRectSegs(0, 0, w, h, r);
        this.push();
        this.emit(segsToPdf(clip));
        this.emit('W n');
        // 表格元素自身不铺底色，透明单元格直接透出下层
        for (const cell of layout.cells) {
            if (cell.bgColor && cell.bgColor !== 'transparent') {
                const c = parseColor(cell.bgColor);
                if (c) { this.fillColor(c, opacity); this.paintPath(rectSegs(cell.x, cell.y, cell.w, cell.h), 'f'); }
            }
            if (cell.diagonal > 0) this.drawTableCellDiag(cell, opacity);
            else this.drawTableCellText(cell, opacity);
        }
        for (const b of layout.borders) {
            const c = parseColor(b.color);
            if (!c) continue;
            const dash = tableDashArray(b.width, b.style);
            this.strokeColor(c, opacity);
            this.emit(`${fmt(b.width)} w`);
            if (dash) this.emit(`[${dash}] 0 d`); else this.emit('[] 0 d');
            this.emit(`${fmt(b.x1)} ${fmt(b.y1)} m ${fmt(b.x2)} ${fmt(b.y2)} l S`);
        }
        this.emit('[] 0 d');
        this.pop();
    }

    private drawTableCellDiag(cell: TableCellRect, opacity: number): void {
        const metrics = this.doc.metrics;
        for (const region of cell.diagRegions) {
            if (!region.text.trim()) continue;
            const style: TextStyle = {
                runs: [{ text: region.text, bold: false, italic: false, underline: false, color: '' }],
                fontSize: region.fontSize, fontFamily: cell.fontFamily, fontWeight: cell.fontWeight,
                lineHeight: 1.2, lineSpacing: cell.lineSpacing, letterSpacing: cell.letterSpacing, paraSpacing: 0, indent: 0,
                align: 'center', sizeMode: 'fixed'
            };
            const pseudo = { text: style } as CanvasElement;
            const lines = layoutText(pseudo, Math.max(1, region.w), (run, text) => metrics.width(run, style, text));
            const widths = lines.map(tokens => tokens.reduce((a, tok) => a + tok.w, 0) + Math.max(0, tokens.length - 1) * style.letterSpacing);
            const lh = textLineHeight(region.fontSize, style.lineHeight, style.lineSpacing);
            const blockH = lines.length * lh;
            let ox = region.x, oy = region.y;
            if (region.rotation) {
                const cx = region.x + region.w / 2, cy = region.y + region.h / 2;
                const rad = region.rotation * Math.PI / 180;
                const cos = Math.cos(rad), sin = Math.sin(rad);
                this.push();
                this.emit(`${fmt(cos)} ${fmt(sin)} ${fmt(-sin)} ${fmt(cos)} ${fmt(cx)} ${fmt(cy)} cm`);
                ox = -region.w / 2; oy = -region.h / 2;
            }
            let y = oy + Math.max(0, (region.h - blockH) / 2);
            const baseRun: TextRun = { text: '', bold: false, italic: false, underline: false, color: '' };
            const box = metrics.fontBox(style, baseRun);
            const effLineHeight = style.lineHeight + style.lineSpacing / Math.max(1, region.fontSize);
            const baselineOff = textLineBaseline(region.fontSize, effLineHeight, box.ascent, box.descent);
            const italic = cell.italic === true;
            const spacing = style.letterSpacing;
            lines.forEach((tokens, li) => {
                const width = widths[li] || 0;
                let x = ox + Math.max(0, (region.w - width) / 2);
                const baseline = y + baselineOff;
                tokens.forEach((tok, ti) => {
                    const bold = cell.fontWeight >= 600;
                    const entry = this.doc.fontFor(cell.fontFamily, bold, italic);
                    const color = parseColor(cell.textColor) || { r: 0, g: 0, b: 0, a: 1 };
                    this.drawText(tok.text, x, baseline, region.fontSize, entry, bold, italic, color, opacity, { letterSpacing: spacing });
                    x += tok.w + (ti < tokens.length - 1 ? spacing : 0);
                });
                y += lh;
            });
            if (region.rotation) this.pop();
        }
    }

    private drawTableCellText(cell: TableCellRect, opacity: number): void {
        if (!cell.runs.some(run => run.text)) return;
        const metrics = this.doc.metrics;
        const style: TextStyle = {
            runs: cell.runs, fontSize: cell.fontSize, fontFamily: cell.fontFamily, fontWeight: cell.fontWeight,
            lineHeight: cell.lineHeight, lineSpacing: cell.lineSpacing, letterSpacing: cell.letterSpacing, paraSpacing: 0, indent: 0,
            align: cell.align, sizeMode: 'fixed'
        };
        const maxW = Math.max(1, cell.w - cell.padding * 2);
        const pseudo = { text: style } as CanvasElement;
        const lines = layoutText(pseudo, maxW, (run, text) => metrics.width(run, style, text));
        const widths = lines.map(tokens => tokens.reduce((a, tok) => a + tok.w, 0) + Math.max(0, tokens.length - 1) * style.letterSpacing);
        const lh = textLineHeight(cell.fontSize, style.lineHeight, style.lineSpacing);
        const availW = Math.max(1, cell.w - cell.padding * 2);
        const availH = Math.max(0, cell.h - cell.padTop - cell.padding);
        const blockH = lines.length * lh;
        const vFactor = cell.vAlign === 'top' ? 0 : cell.vAlign === 'bottom' ? 1 : 0.5;
        let y = cell.y + cell.padTop + Math.max(0, availH - blockH) * vFactor;
        const baseRun: TextRun = { text: '', bold: false, italic: false, underline: false, color: '' };
        const box = metrics.fontBox(style, baseRun);
        const effLineHeight = style.lineHeight + style.lineSpacing / Math.max(1, cell.fontSize);
        const baselineOff = textLineBaseline(cell.fontSize, effLineHeight, box.ascent, box.descent);
        const spacing = style.letterSpacing;
        lines.forEach((tokens, li) => {
            const width = widths[li] || 0;
            const hFactor = cell.align === 'center' ? 0.5 : cell.align === 'right' ? 1 : 0;
            let x = cell.x + cell.padding + Math.max(0, availW - width) * hFactor;
            const baseline = y + baselineOff;
            tokens.forEach((tok, ti) => {
                const run = tok.run;
                const bold = run.bold || cell.fontWeight >= 600;
                const entry = this.doc.fontFor(cell.fontFamily, bold, run.italic);
                const color = parseColor(run.color || cell.textColor) || { r: 0, g: 0, b: 0, a: 1 };
                this.drawText(tok.text, x, baseline, cell.fontSize, entry, bold, run.italic, color, opacity, { letterSpacing: spacing });
                if (run.underline) {
                    this.fillColor(color, opacity);
                    this.paintPath(rectSegs(x, baseline + cell.fontSize * 0.14, Math.max(1, tok.w), Math.max(1, cell.fontSize / 16)), 'f');
                }
                x += tok.w + (ti < tokens.length - 1 ? spacing : 0);
            });
            y += lh;
        });
    }

    /* ---------- CAD 标注 ---------- */

    private drawDimension(el: CanvasElement, spec: DimensionSpec, opacity: number): void {
        const layout = computeDimensionLayout(spec);
        const dx = el.x, dy = el.y;
        const color = parseColor(spec.color) || { r: 0, g: 0, b: 0, a: 1 };
        this.strokeColor(color, opacity);
        this.emit('1 J 1 j');
        for (const s of layout.lines) {
            this.emit(`${fmt(s.width)} w`);
            if (s.dash.length) this.emit(`[${s.dash.map(v => fmt(v)).join(' ')}] 0 d`); else this.emit('[] 0 d');
            this.emit(`${fmt(s.x1 - dx)} ${fmt(s.y1 - dy)} m ${fmt(s.x2 - dx)} ${fmt(s.y2 - dy)} l S`);
        }
        this.emit('[] 0 d');
        for (const a of layout.arcs) {
            const segs = arcSegs(a.cx - dx, a.cy - dy, a.r, a.a0, a.a1);
            this.emit(`${fmt(a.width)} w`);
            this.paintPath(segs, 'S');
        }
        this.emit('1 J 1 j');
        for (const c of layout.caps) {
            const cx = c.x - dx, cy = c.y - dy;
            const rad = c.angle * Math.PI / 180;
            const cos = Math.cos(rad), sin = Math.sin(rad);
            const tp = (x: number, y: number): [number, number] => [cx + x * cos - y * sin, cy + x * sin + y * cos];
            const s = c.size, hw = s * 0.3;
            if (c.style === 'arrow') {
                const p: PathBuilder = { segs: [] };
                const a0 = tp(0, 0), a1 = tp(-s, -hw), a2 = tp(-s, hw);
                pbMove(p, a0[0], a0[1]); pbLine(p, a1[0], a1[1]); pbLine(p, a2[0], a2[1]); pbClose(p);
                this.fillColor(color, opacity);
                this.paintPath(p.segs, 'f');
            } else if (c.style === 'arrowOpen') {
                const p: PathBuilder = { segs: [] };
                const a0 = tp(-s, -hw), a1 = tp(0, 0), a2 = tp(-s, hw);
                pbMove(p, a0[0], a0[1]); pbLine(p, a1[0], a1[1]); pbLine(p, a2[0], a2[1]);
                this.strokeColor(color, opacity);
                this.emit(`${fmt(c.width)} w`);
                this.paintPath(p.segs, 'S');
            } else if (c.style === 'tick') {
                const t = s * 0.46;
                const a0 = tp(-t, -t), a1 = tp(t, t);
                this.strokeColor(color, opacity);
                this.emit(`${fmt(c.width * 1.4)} w`);
                this.emit(`${fmt(a0[0])} ${fmt(a0[1])} m ${fmt(a1[0])} ${fmt(a1[1])} l S`);
            } else {
                this.fillColor(color, opacity);
                this.paintPath(ellipseSegs(cx, cy, s * 0.28, s * 0.28), 'f');
            }
        }
        for (const t of layout.texts) {
            const entry = this.doc.fontFor(t.fontFamily, false, false);
            if (!entry) continue;
            const rad = t.angle * Math.PI / 180;
            const cos = Math.cos(rad), sin = Math.sin(rad);
            const lines = t.text.split('\n');
            lines.forEach((lineText, i) => {
                const tw = entry.ttf && this.doc.textMode === 'outline'
                    ? outlineWidth(entry.ttf, lineText, t.fontSize)
                    : (entry.embedder ? entry.embedder.textWidth(lineText, t.fontSize) : 0);
                const shift = t.align === 'center' ? -tw / 2 : t.align === 'right' ? -tw : 0;
                const off = i * t.fontSize * 1.25;
                const lx = t.x - dx + shift * cos - off * sin;
                const ly = t.y - dy + shift * sin + off * cos;
                if (this.doc.textMode === 'outline') {
                    // 旋转文字在转曲模式：以局部矩阵变换后的坐标直接生成路径
                    this.drawRotatedOutline(entry, lineText, lx, ly, t.fontSize, cos, sin, color, opacity);
                } else if (entry.embedder) {
                    const res = this.useFont(entry);
                    this.emit('BT');
                    this.emit(`/${res} ${fmt(t.fontSize)} Tf 0 Tr`);
                    this.fillColor(color, opacity);
                    this.emit(`${fmt(color.r / 255)} ${fmt(color.g / 255)} ${fmt(color.b / 255)} rg`);
                    this.emit(`${fmt(cos)} ${fmt(sin)} ${fmt(sin)} ${fmt(-cos)} ${fmt(lx)} ${fmt(ly)} Tm`);
                    this.emit(`${entry.embedder.encode(lineText)} Tj`);
                    this.emit('ET');
                }
            });
        }
    }

    private drawRotatedOutline(entry: FontEntry, text: string, x: number, y: number, fontSize: number, cos: number, sin: number, color: RGBA, opacity: number): void {
        const ttf = entry.ttf;
        const scale = fontSize / (ttf.unitsPerEm || 1000);
        const all: PathSeg[] = [];
        let penX = 0;
        const map = (px: number, py: number, ox: number): [number, number] => {
            const lx = ox + px * scale;
            const ly = -py * scale;
            return [x + lx * cos - ly * sin, y + lx * sin + ly * cos];
        };
        for (const ch of text) {
            const gid = ttf.cmap.get(ch.codePointAt(0) || 0) || 0;
            if (!gid) continue;
            const ox = penX;
            for (const c of glyphCmds(ttf, gid)) {
                if (c.op === 'Z') { all.push({ op: 'Z' }); continue; }
                if (c.op === 'M' || c.op === 'L') { const [qx, qy] = map(c.x || 0, c.y || 0, ox); all.push({ op: c.op, x: qx, y: qy }); }
                else if (c.op === 'Q') {
                    const [sx, sy] = map(c.x || 0, c.y || 0, ox);
                    const [qx, qy] = map(c.x1 || 0, c.y1 || 0, ox);
                    const cur = lastPoint(all);
                    all.push({ op: 'C', x1: cur[0] + (2 / 3) * (qx - cur[0]), y1: cur[1] + (2 / 3) * (qy - cur[1]), x2: sx + (2 / 3) * (qx - sx), y2: sy + (2 / 3) * (qy - sy), x: sx, y: sy });
                } else if (c.op === 'C') {
                    const [x1, y1] = map(c.x1 || 0, c.y1 || 0, ox);
                    const [x2, y2] = map(c.x2 || 0, c.y2 || 0, ox);
                    const [qx, qy] = map(c.x || 0, c.y || 0, ox);
                    all.push({ op: 'C', x1, y1, x2, y2, x: qx, y: qy });
                }
            }
            penX += (ttf.advances[gid] / (ttf.unitsPerEm || 1000)) * fontSize;
        }
        if (!all.length) return;
        this.fillColor(color, opacity);
        this.paintPath(all, 'f');
    }

    /* ---------- 背景与页面收尾 ---------- */

    renderBackground(fill: Fill | null | undefined): void {
        if (!fill || !fill.enabled) return;
        const w = this.bounds.w, h = this.bounds.h;
        const full = rectSegs(0, 0, w, h);
        if (fill.mode === 'solid') {
            const c = parseColor(fill.color);
            if (!c) return;
            this.fillColor(c, clamp01(fill.alpha));
            this.paintPath(full, 'f');
            return;
        }
        if (fillIsVectorGradient(fill)) {
            this.paintGradientFill(fill, w, h, full, 1);
            return;
        }
        // 圆锥 / 椭圆径向等无法原生表达的底色：退回首色纯色铺底
        const stops = fillStops(fill);
        const c = parseColor(stops[0]?.color || fill.color) || { r: 255, g: 255, b: 255, a: 1 };
        this.fillColor(c, clamp01(fill.alpha));
        this.paintPath(full, 'f');
    }

    content(): string { return this.ops.join('\n') + '\n'; }

    resources(): string {
        const parts: string[] = [];
        if (this.fontsUsed.size) {
            parts.push(`/Font << ${[...this.fontsUsed.entries()].map(([name, e]) => `/${name} ${e.embedder!.fontObjId} 0 R`).join(' ')} >>`);
        }
        if (this.imagesUsed.size) {
            parts.push(`/XObject << ${[...this.imagesUsed.entries()].map(([name, id]) => `/${name} ${id} 0 R`).join(' ')} >>`);
        }
        const gsParts: string[] = [];
        for (const name of this.alphasUsed) {
            const id = this.doc.alphaObjectId(name);
            if (id) gsParts.push(`/${name} ${id} 0 R`);
        }
        if (gsParts.length) parts.push(`/ExtGState << ${gsParts.join(' ')} >>`);
        if (this.shadingsUsed.size) {
            parts.push(`/Shading << ${[...this.shadingsUsed.entries()].map(([name, id]) => `/${name} ${id} 0 R`).join(' ')} >>`);
        }
        return parts.join(' ');
    }
}

function colorOf(ln: LineSpec): RGBA {
    return parseColor(ln.color) || { r: 0, g: 0, b: 0, a: 1 };
}

function lastPoint(segs: readonly PathSeg[]): [number, number] {
    for (let i = segs.length - 1; i >= 0; i--) {
        const s = segs[i];
        if (s.x !== undefined && s.y !== undefined) return [s.x, s.y];
    }
    return [0, 0];
}

/** 字形轮廓命令（字体单位，y 向上） */
function glyphCmds(ttf: ParsedTTF, gid: number): OutlineCmd[] {
    return glyphOutline(ttf, gid);
}

function outlineWidth(ttf: ParsedTTF, text: string, fontSize: number): number {
    let w = 0;
    for (const ch of text) {
        const gid = ttf.cmap.get(ch.codePointAt(0) || 0) || 0;
        w += (ttf.advances[gid] || 0) / (ttf.unitsPerEm || 1000);
    }
    return w * fontSize;
}

/* -------------------- 对外构建入口 -------------------- */

/** 构建多页混合矢量 PDF 字节（字体子集在所有页面渲染完成后统一生成） */
export async function buildVectorPdfBytes(opts: PdfVectorDocOptions): Promise<Uint8Array> {
    if (!opts.pages.length) throw new Error('PDF 至少需要一个页面');
    const doc = new PdfDocContext(opts);
    const pageSpecs: { width: number; height: number; content: string; resources: string }[] = [];
    for (const page of opts.pages) {
        const r = new PageRenderer(doc, page.bounds);
        r.renderBackground(page.background || null);
        await r.render(page.elements);
        pageSpecs.push({ width: page.bounds.w, height: page.bounds.h, content: r.content(), resources: r.resources() });
    }
    doc.finalizeFonts();
    // 页面与字体/图像/渐变共用同一个 PdfWriter（对象号在渲染期间已预留）
    const w = doc.writer;
    const catalogId = w.reserve();
    const pagesId = w.reserve();
    const kids: number[] = [];
    for (const p of pageSpecs) {
        const contentId = w.addStream('', p.content);
        const pageId = w.add(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${pdfNum(p.width)} ${pdfNum(p.height)}] /Resources << ${p.resources} >> /Contents ${contentId} 0 R >>`);
        kids.push(pageId);
    }
    w.set(pagesId, `<< /Type /Pages /Kids [${kids.map(id => `${id} 0 R`).join(' ')}] /Count ${kids.length} >>`);
    w.set(catalogId, `<< /Type /Catalog /Pages ${pagesId} 0 R >>`);
    return w.build(catalogId, { title: opts.title, creator: opts.creator || 'Canvas Studio', producer: 'Canvas Studio PDF Engine' });
}

export async function buildVectorPdfBlob(opts: PdfVectorDocOptions): Promise<Blob> {
    const bytes = await buildVectorPdfBytes(opts);
    return new Blob([bytes as BlobPart], { type: 'application/pdf' });
}

/** 单页混合矢量 PDF（兼容旧调用形态） */
export async function buildVectorPDF(opts: PdfVectorPageOptions): Promise<Blob> {
    return buildVectorPdfBlob({
        ...opts,
        pages: [{ bounds: opts.bounds, elements: opts.elements, background: opts.background }]
    });
}

/** 文本模式导出时的默认纯色回退（供外部判断用） */
export function pdfRasterFallbackReason(el: CanvasElement, assets: Record<string, string> = {}): string | null {
    if (el.type === 'image' || (el.image && assets[el.image.assetId])) return 'image';
    if (el.svgEditable) return 'svg';
    if (el.light) return 'light';
    if (el.shadow && el.shadow.enabled) return 'shadow';
    if (el.blendMode && el.blendMode !== 'normal') return 'blend';
    if (el.maskAssetId && assets[el.maskAssetId]) return 'mask';
    if (hasLightArcMask(el)) return 'light-arc';
    if (el.transparency && supportsTransparency(el)) return 'transparency';
    return null;
}

/** 供测试/外部使用：把局部坐标点应用元素世界变换 */
export function elementLocalToWorld(el: CanvasElement, x: number, y: number): { x: number; y: number } {
    const h = el.type === 'line' ? lineHeightFor(el) : el.h;
    const m = elementToWorld(el, h);
    return applyAffine(m, { x: el.flipX ? el.w - x : x, y: el.flipY ? h - y : y });
}
