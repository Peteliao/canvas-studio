import { EXPORT_BLEND, MAX_EXPORT_PIXELS } from './constants';
import { state } from './state';
import { $, $opt, clamp, downloadBlob, finite, loadImage, toast } from './utils';
import { curveFillOn, curveStrokeOn, selectedEls, sortedElements } from './model';
import { canvasGradient, fillStops, hexToRgba, lineHeightFor, wavyDashSpec, wavyGeom } from './style';
import { capShaftInset, drawCurveCaps, drawLineCaps, lineCapPaint } from './linecaps';
import { canvasTextWidth, repairTextFit, measureTextDom, textInkFit, textMeasureCtx } from './render';
import { textLineBaseline, textLineHeight, underlineSegments } from './text-baseline';
import { getAABB } from './geometry';
import { shapePath } from './boolean';
import { buildSVG } from './vector-export';
import { lightBlurPx } from './light-blur';
import { buildPDFDocument, zlibStore } from './pdf-core';
import type { PdfRasterImage } from './pdf-core';
import { buildVectorPdfBlob } from './pdf-vector';
import type { PdfRasterRequest, PdfScenePage, PdfTextMetrics, PdfTextMode } from './pdf-vector';
import { createPdfFontProvider, pdfFontFallbacks, preloadPdfFonts } from './pdf-fonts';
import { batchExport, updateExportSummary } from './actions';
import { exportInkPadding, padExportBounds, rasterExportScale, unionExportBounds } from './export-bounds';
import { svgAssetURL } from './svg-edit';
import { transparencyMaskStops, supportsTransparency, hasLightArcMask, lightArcMaskPaths } from './transparency';
import { clipMaskIdSet, clipMaskOf, clipPointsForTarget } from './clip-mask';
import { syncActivePageToModel, sortedPageElements } from './page-model';
import { runBusy } from './busy';
import { fitDrawRect, imageFitOf } from './image-fit';
import { computeTableLayout, tableDashArray } from './table-core';
import { dimensionDrawCanvas } from './dimension-render';
import type { TableCellRect } from './table-core';
import { tableCellTextLayout, tableDiagLabelLayout } from './render';
import type { ExportBounds } from './export-bounds';
import type { CanvasElement, Fill, TextLine, TextRun, TextStyle } from './types';
export interface ExportOpts {
    transparent?: boolean;
    elements?: CanvasElement[];
    bounds?: ExportBounds;
    opaqueBackground?: string | null;
    backgroundFill?: Fill;
    /** 复用调用方提供的画布（如吸管取样画布），避免反复分配大画布 */
    canvas?: HTMLCanvasElement;
    /** 仅在指定世界矩形内绘制画布背景（吸管取样画布大于画板时，画板外保持透明） */
    backgroundRect?: { x: number; y: number; w: number; h: number };
}

export function paintFill(ctx: CanvasRenderingContext2D, fill: Fill, w: number, h: number): void {
    if (!fill.enabled) { ctx.fillStyle = 'rgba(0,0,0,0)'; return; }
    if (fill.mode === 'solid') { ctx.fillStyle = hexToRgba(fill.color, finite(fill.alpha, 1)); return; }
    const stops = fillStops(fill), alpha = finite(fill.alpha, 1);
    const g = canvasGradient(ctx, fill.mode, fill.angle, fill.posX, fill.posY, stops, alpha, w, h,
        fill.radialSizeX, fill.radialSizeY)
        || canvasGradient(ctx, 'linear', 135, 50, 50, stops, alpha, w, h);
    if (g) ctx.fillStyle = g;
}

export function fontForRun(run: TextRun, t: TextStyle): string {
    return `${run.italic ? 'italic ' : ''}${run.bold ? 700 : t.fontWeight} ${t.fontSize}px ${t.fontFamily}`;
}

import { layoutText } from './text-layout';
export { layoutText } from './text-layout';

type TextPaintMode = 'fill' | 'stroke' | 'mask';

function textPaintStyle(ctx: CanvasRenderingContext2D, el: CanvasElement, color: string, paint: TextPaintMode): string | CanvasGradient {
    const f = el.fill;
    const base = color || 'rgba(0,0,0,0)';
    const hasFillGradient = paint === 'fill' && !color && f.enabled && f.mode !== 'solid' && f.stops && f.stops.length >= 2;
    if (!hasFillGradient) return base;
    return canvasGradient(ctx, f.mode, f.angle, f.posX, f.posY, fillStops(f), finite(f.alpha, 1), el.w, el.h,
        f.radialSizeX, f.radialSizeY) || base;
}

export function drawTextRuns(ctx: CanvasRenderingContext2D, el: CanvasElement, mode: TextPaintMode = 'fill', maxW = el.w): void {
    const t = el.text!;
    const lh = textLineHeight(t.fontSize, t.lineHeight, t.lineSpacing);
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    ctx.lineJoin = 'round';
    const lines = layoutText(el, maxW, (run, text) => canvasTextWidth(ctx, t, run, text));
    const ink = textInkFit(el, lines);
    let y = ink.padTop;
    lines.forEach((tokens, lineIndex) => {
        if (lineIndex > 0 && tokens.paraStart) y += t.paraSpacing;
        const inset = tokens.paraStart ? Math.min(t.indent, el.w) : 0;
        const avail = Math.max(1, el.w - inset);
        const gaps = tokens.length - 1;
        const spacing = t.letterSpacing;
        // 行宽计入 token 之间的字间距，末 token 右侧不再多算 1× letterSpacing
        const total = tokens.reduce((a, tok) => a + tok.w, 0) + Math.max(0, gaps) * spacing;
        const justify = t.align === 'justify' && lineIndex < lines.length - 1 && !lines[lineIndex].forcedEnd && gaps > 0;
        const extra = justify ? Math.max(0, avail - total) / gaps : 0;
        let x = t.align === 'center' ? inset + (avail - total) / 2 : t.align === 'right' ? el.w - total : inset;
        const tokenX: number[] = [];
        const tokenBaseline: number[] = [];
        tokens.forEach((tok, ti) => {
            const r = tok.run;
            ctx.font = fontForRun(r, t);
            const m = ctx.measureText('中文Hg');
            const ascent = m.fontBoundingBoxAscent || m.actualBoundingBoxAscent || t.fontSize * 0.85;
            const descent = m.fontBoundingBoxDescent || m.actualBoundingBoxDescent || t.fontSize * 0.15;
            const baseline = y + textLineBaseline(t.fontSize, t.lineHeight + t.lineSpacing / Math.max(1, t.fontSize), ascent, descent);
            tokenX[ti] = x;
            tokenBaseline[ti] = baseline;
            if (mode === 'fill') {
                const runColor = r.color || (el.fill.enabled && el.fill.mode === 'solid' ? el.fill.color : '');
                ctx.fillStyle = textPaintStyle(ctx, el, runColor, mode);
            }
            else if (mode === 'mask') ctx.fillStyle = '#000';
            // 逐字符绘制以支持字间距：字间距只加在字符之间，末字右侧不加
            const chars = Array.from(tok.text);
            let cx = x;
            chars.forEach((ch, ci) => {
                if (mode === 'stroke') ctx.strokeText(ch, cx, baseline);
                else ctx.fillText(ch, cx, baseline);
                cx += ctx.measureText(ch).width;
                if (ci < chars.length - 1) cx += spacing;
            });
            x += tok.w + (ti < tokens.length - 1 ? spacing + extra : 0);
        });
        // 连续带下划线的相邻 token 合并为一整段，避免字间距 / 两端对齐时下划线断成虚线
        if (mode === 'fill') {
            const segments = underlineSegments(tokens.map(tok => !!tok.run.underline), tokenX, tokens.map(tok => tok.w));
            segments.forEach(seg => {
                const r0 = tokens[seg.from].run;
                const runColor = r0.color || (el.fill.enabled && el.fill.mode === 'solid' ? el.fill.color : '');
                ctx.fillStyle = textPaintStyle(ctx, el, runColor, mode);
                ctx.fillRect(seg.x, tokenBaseline[seg.from] + t.fontSize * 0.14, Math.max(1, seg.end - seg.x), Math.max(1, t.fontSize / 16));
            });
        }
        y += lh;
    });
}

export interface TextStrokeLayers { pad: number; scale: number; w: number; h: number; fill: HTMLCanvasElement; stroke: HTMLCanvasElement; }

/** 文本描边分层渲染：填充层 + 描边层（外/内对齐用字形遮罩裁掉半边线宽） */
export function textStrokeLayers(el: CanvasElement, scale: number): TextStrokeLayers | null {
    const st = el.stroke;
    if (!st || st.width <= 0 || el.type !== 'text') return null;
    const s = clamp(finite(scale, 1), 0.25, 4);
    const padPx = Math.max(1, Math.ceil((Math.min(st.width, 60) + 8) * s));
    const dom = measureTextDom(el, el.text!.sizeMode === 'autoWH' ? null : el.w);
    const textW = Math.max(el.w, el.text!.sizeMode === 'autoWH' ? dom.w + 2 : el.w);
    const textH = Math.max(el.h, dom.h);
    const cw = Math.max(1, Math.round(textW * s)) + padPx * 2;
    const ch = Math.max(1, Math.round(textH * s)) + padPx * 2;
    const make = (): [HTMLCanvasElement, CanvasRenderingContext2D] => {
        const c = document.createElement('canvas');
        c.width = cw; c.height = ch;
        const c2 = c.getContext('2d');
        if (!c2) throw new Error('Canvas 2D context unavailable');
        c2.scale(s, s);
        c2.translate(padPx / s, padPx / s);
        c2.textBaseline = 'top';
        return [c, c2];
    };
    const [fill, fc] = make();
    drawTextRuns(fc, el, 'fill', textW);
    const [stroke, sc2] = make();
    const stW = Math.min(st.width, 60);
    const eff = st.align === 'center' ? stW : stW * 2;
    sc2.strokeStyle = (st.gradient && canvasGradient(sc2, st.gradient.mode, st.gradient.angle, st.gradient.posX, st.gradient.posY, st.gradient.stops, 1, el.w, el.h)) || st.color;
    sc2.lineWidth = eff;
    drawTextRuns(sc2, el, 'stroke', textW);
    if (st.align !== 'center') {
        // 字形遮罩必须整段一次性合成：逐字 destination-in 会让相邻字形取交集而清空描边层
        const [mask, mc] = make();
        drawTextRuns(mc, el, 'mask', textW);
        sc2.save();
        sc2.setTransform(1, 0, 0, 1, 0, 0);
        sc2.globalCompositeOperation = st.align === 'outside' ? 'destination-out' : 'destination-in';
        sc2.drawImage(mask, 0, 0);
        sc2.restore();
    }
    return { pad: padPx / s, scale: s, w: textW, h: textH, fill, stroke };
}

function drawTextElement(ctx: CanvasRenderingContext2D, el: CanvasElement): void {
    const layers = textStrokeLayers(el, ctx.__exportScale || 1);
    if (!layers) { drawTextRuns(ctx, el); return; }
    ctx.drawImage(layers.fill, -layers.pad, -layers.pad, layers.w + layers.pad * 2, layers.h + layers.pad * 2);
    ctx.save();
    ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetX = 0; ctx.shadowOffsetY = 0;
    ctx.drawImage(layers.stroke, -layers.pad, -layers.pad, layers.w + layers.pad * 2, layers.h + layers.pad * 2);
    ctx.restore();
}

function drawLineElement(ctx: CanvasRenderingContext2D, el: CanvasElement): void {
    const ln = el.line!;
    const h = lineHeightFor(el);
    // 描边渐变：与编辑器中线条的 CSS 渐变共用同一套角度 / 中心 / 色标
    const sg = el.stroke && el.stroke.gradient ? el.stroke.gradient : null;
    const grad = sg ? canvasGradient(ctx, sg.mode, sg.angle, sg.posX, sg.posY, sg.stops, 1, el.w, h) : null;
    const startPaint = lineCapPaint(ln, sg, 'start');
    const endPaint = lineCapPaint(ln, sg, 'end');
    const capMode = ln.lineCap || 'round';
    ctx.strokeStyle = grad || ln.color;
    ctx.lineWidth = ln.width;
    ctx.lineCap = capMode;
    const y = h / 2;
    if (ln.style === 'wavy') {
        const { amp, period } = wavyGeom(ln);
        const spec = wavyDashSpec(ln);
        if (spec) {
            ctx.setLineDash(spec.dash.split(' ').map(Number));
            ctx.lineDashOffset = spec.offset;
            ctx.lineCap = ln.dash === 'dashed' ? 'butt' : capMode;
        }
        ctx.beginPath(); ctx.moveTo(0, y);
        for (let x = 0; x < el.w; x += period / 2) {
            ctx.quadraticCurveTo(x + period / 4, y + (Math.floor(x / (period / 2)) % 2 ? amp : -amp), x + period / 2, y);
        }
        ctx.stroke();
        ctx.setLineDash([]); ctx.lineDashOffset = 0; ctx.lineCap = 'round';
        drawLineCaps(ctx, ln, el.w, h, startPaint, endPaint);
        return;
    }
    if (ln.style === 'dashed') ctx.setLineDash([ln.width * 3, ln.width * 2]);
    else if (ln.style === 'dotted') ctx.setLineDash([ln.width, ln.width * 1.5]);
    else ctx.setLineDash([]);
    // 圆点 / 方块类端点让线身停在装饰轮廓处；round 端帽额外多伸出半个线宽，butt 无需补偿
    const capExt = capMode === 'round' ? ln.width / 2 : 0;
    const x0 = capShaftInset(ln.startCap, ln) + capExt;
    const x1 = el.w - capShaftInset(ln.endCap, ln) - capExt;
    ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(Math.max(x0, x1), y); ctx.stroke();
    ctx.setLineDash([]);
    drawLineCaps(ctx, ln, el.w, h, startPaint, endPaint);
}

async function drawCurveElement(ctx: CanvasRenderingContext2D, el: CanvasElement): Promise<void> {
    const ln = el.line!, c = el.curve!, w = el.w, h = el.h;
    const nodes = c.nodes;
    if (!nodes || nodes.length < 2) return;
    const sg = curveStrokeOn(el) ? el.stroke?.gradient : null;
    ctx.strokeStyle = (sg && canvasGradient(ctx, sg.mode, sg.angle, sg.posX, sg.posY, sg.stops, 1, w, h)) || ln.color;
    ctx.lineWidth = ln.width;
    ctx.lineCap = c.closed || c.lineCap === 'round' ? 'round' : 'butt';
    ctx.lineJoin = 'round';
    if (ln.style === 'dashed') ctx.setLineDash([ln.width * 3, ln.width * 2]);
    else if (ln.style === 'dotted') ctx.setLineDash([0.1, ln.width * 1.8]);
    else ctx.setLineDash([]);
    const rings = [nodes, ...(c.subpaths || []).map(p => p.nodes)].filter(r => r && r.length >= 2);
    const seg = (a: typeof nodes[0], b: typeof nodes[0]) => {
        const flat = Math.abs(a.ox - a.x) < 1e-6 && Math.abs(a.oy - a.y) < 1e-6 &&
            Math.abs(b.ix - b.x) < 1e-6 && Math.abs(b.iy - b.y) < 1e-6;
        if (flat) ctx.lineTo(b.x * w, b.y * h);
        else ctx.bezierCurveTo(a.ox * w, a.oy * h, b.ix * w, b.iy * h, b.x * w, b.y * h);
    };
    ctx.beginPath();
    for (const ring of rings) {
        ctx.moveTo(ring[0].x * w, ring[0].y * h);
        for (let i = 1; i < ring.length; i++) seg(ring[i - 1], ring[i]);
        if (c.closed && ring.length > 1) { seg(ring[ring.length - 1], ring[0]); ctx.closePath(); }
    }
    const imgURL = c.closed && el.image
        ? (el.svgEditable ? state.assets[el.image.originalAssetId] : state.assets[el.image.assetId]) || null
        : null;
    if (imgURL) {
        ctx.save();
        ctx.clip(c.subpaths && c.subpaths.length ? 'evenodd' : 'nonzero');
        try {
            const source = el.svgEditable ? svgAssetURL(el, imgURL) : imgURL;
            const img = await loadImage(source);
            const iw = img.naturalWidth || img.width || el.w;
            const ih = img.naturalHeight || img.height || el.h;
            const r = fitDrawRect(iw, ih, el.w, el.h, imageFitOf(el.image!));
            ctx.drawImage(img, r.x, r.y, r.w, r.h);
        } catch (err) { console.warn('曲线图片渲染失败', (err as Error).message); }
        ctx.restore();
    } else if (curveFillOn(el)) {
        ctx.save();
        paintFill(ctx, el.fill, w, h);
        ctx.fill(c.subpaths && c.subpaths.length ? 'evenodd' : 'nonzero');
        ctx.restore();
    }
    if (curveStrokeOn(el)) ctx.stroke();
    ctx.setLineDash([]);
    if (!c.closed) {
        drawCurveCaps(ctx, ln, c, w, h,
            lineCapPaint(ln, sg, 'start'), lineCapPaint(ln, sg, 'end'));
    }
}

/** 表格文本绘制：逐字符叠加字间距，与编辑器 / SVG / PDF 排版一致 */
function drawTableTokens(ctx: CanvasRenderingContext2D, tokens: TextLine, startX: number, baseline: number,
    fontSize: number, style: TextStyle, fallbackColor: string): void {
    const spacing = style.letterSpacing;
    let x = startX;
    tokens.forEach((tok, ti) => {
        const run = tok.run;
        ctx.font = fontForRun(run, style);
        ctx.fillStyle = run.color || fallbackColor;
        let cx = x;
        const chars = Array.from(tok.text);
        chars.forEach((ch, ci) => {
            ctx.fillText(ch, cx, baseline);
            cx += ctx.measureText(ch).width;
            if (ci < chars.length - 1) cx += spacing;
        });
        if (run.underline) {
            ctx.fillRect(x, baseline + fontSize * 0.14, Math.max(1, tok.w), Math.max(1, fontSize / 16));
        }
        x += tok.w + (ti < tokens.length - 1 ? spacing : 0);
    });
}

/** 原生表格光栅导出：圆角裁切 + 单元格底色 + 多行文本 + 边框线段，全部复用 computeTableLayout */
export function drawTableElement(ctx: CanvasRenderingContext2D, el: CanvasElement): void {
    if (!el.table) return;
    const layout = computeTableLayout(el.table, el.w, el.h);
    ctx.save();
    shapePath(ctx, el, el.w, el.h);
    ctx.clip();
    // 表格元素自身不铺底色，空白区域直接透出画布背景下层
    const drawDiagLabels = (cell: TableCellRect): void => {
        for (const region of cell.diagRegions) {
            if (!region.text.trim()) continue;
            const l = tableDiagLabelLayout(cell, region, ctx);
            if (!l.lines.length) continue;
            const blockH = l.lines.length * l.lh;
            let ox = region.x, oy = region.y;
            if (region.rotation) {
                const cx = region.x + region.w / 2, cy = region.y + region.h / 2;
                ctx.save();
                ctx.translate(cx, cy);
                ctx.rotate(region.rotation * Math.PI / 180);
                ox = -region.w / 2; oy = -region.h / 2;
            }
            let y = oy + Math.max(0, (region.h - blockH) / 2);
            const baseFont = `${cell.fontWeight} ${region.fontSize}px ${cell.fontFamily}`;
            ctx.font = baseFont;
            const m = ctx.measureText('中文Hg');
            const ascent = m.fontBoundingBoxAscent || m.actualBoundingBoxAscent || region.fontSize * 0.85;
            const descent = m.fontBoundingBoxDescent || m.actualBoundingBoxDescent || region.fontSize * 0.15;
            const effLineHeight = l.style.lineHeight + l.style.lineSpacing / Math.max(1, region.fontSize);
            const baselineOff = textLineBaseline(region.fontSize, effLineHeight, ascent, descent);
            ctx.textBaseline = 'alphabetic';
            ctx.textAlign = 'left';
            l.lines.forEach((tokens, i) => {
                const width = l.widths[i] || 0;
                const x = ox + Math.max(0, (region.w - width) / 2);
                const baseline = y + baselineOff;
                drawTableTokens(ctx, tokens, x, baseline, region.fontSize, l.style, cell.textColor);
                y += l.lh;
            });
            if (region.rotation) ctx.restore();
        }
    };
    const drawCellText = (cell: TableCellRect): void => {
        if (cell.diagonal > 0) { drawDiagLabels(cell); return; }
        const l = tableCellTextLayout(cell, ctx);
        if (!l.lines.length || !cell.runs.some(r => r.text)) return;
        const availW = Math.max(1, cell.w - cell.padding * 2);
        const availH = Math.max(0, cell.h - cell.padTop - cell.padding);
        const blockH = l.lines.length * l.lh;
        const vFactor = cell.vAlign === 'top' ? 0 : cell.vAlign === 'bottom' ? 1 : 0.5;
        let y = cell.y + cell.padTop + Math.max(0, availH - blockH) * vFactor;
        const baseFont = `${cell.fontWeight} ${cell.fontSize}px ${cell.fontFamily}`;
        ctx.font = baseFont;
        const m = ctx.measureText('中文Hg');
        const ascent = m.fontBoundingBoxAscent || m.actualBoundingBoxAscent || cell.fontSize * 0.85;
        const descent = m.fontBoundingBoxDescent || m.actualBoundingBoxDescent || cell.fontSize * 0.15;
        const effLineHeight = l.style.lineHeight + l.style.lineSpacing / Math.max(1, cell.fontSize);
        const baselineOff = textLineBaseline(cell.fontSize, effLineHeight, ascent, descent);
        ctx.textBaseline = 'alphabetic';
        ctx.textAlign = 'left';
        l.lines.forEach((tokens, i) => {
            const width = l.widths[i] || 0;
            const hFactor = cell.align === 'center' ? 0.5 : cell.align === 'right' ? 1 : 0;
            const x = cell.x + cell.padding + Math.max(0, availW - width) * hFactor;
            const baseline = y + baselineOff;
            drawTableTokens(ctx, tokens, x, baseline, cell.fontSize, l.style, cell.textColor);
            y += l.lh;
        });
    };
    layout.cells.forEach(cell => {
        if (cell.bgColor && cell.bgColor !== 'transparent') {
            ctx.fillStyle = cell.bgColor;
            ctx.fillRect(cell.x, cell.y, cell.w, cell.h);
        }
        drawCellText(cell);
    });
    layout.borders.forEach(b => {
        ctx.strokeStyle = b.color;
        ctx.lineWidth = b.width;
        const dash = tableDashArray(b.width, b.style);
        ctx.setLineDash(dash ? dash.split(' ').map(Number) : []);
        ctx.beginPath();
        ctx.moveTo(b.x1, b.y1);
        ctx.lineTo(b.x2, b.y2);
        ctx.stroke();
    });
    ctx.setLineDash([]);
    ctx.restore();
}

async function drawElementContent(c: CanvasRenderingContext2D, el: CanvasElement): Promise<void> {
    if (el.type === 'line') { drawLineElement(c, el); return; }
    if (el.type === 'curve') { await drawCurveElement(c, el); return; }
    if (el.type === 'text') { drawTextElement(c, el); return; }
    if (el.type === 'table') { drawTableElement(c, el); return; }
    if (el.type === 'dimension') { if (el.dimension) dimensionDrawCanvas(c, el.dimension, el.x, el.y); return; }
    c.save();
    shapePath(c, el, el.w, el.h);
    c.clip();
    if (el.image && state.assets[el.image.assetId]) {
        try {
            const source = el.svgEditable ? state.assets[el.image.originalAssetId] : state.assets[el.image.assetId];
            const img = await loadImage(svgAssetURL(el, source));
            const iw = img.naturalWidth || img.width || el.w;
            const ih = img.naturalHeight || img.height || el.h;
            const r = fitDrawRect(iw, ih, el.w, el.h, imageFitOf(el.image));
            c.drawImage(img, r.x, r.y, r.w, r.h);
        } catch (err) { console.warn('图片渲染失败', (err as Error).message); }
    } else {
        c.save();
        paintFill(c, el.fill, el.w, el.h);
        c.fillRect(0, 0, el.w, el.h);
        c.restore();
    }
    c.restore();
}

export async function drawExportElement(ctx: CanvasRenderingContext2D, el: CanvasElement, originX?: number, originY?: number): Promise<void> {
    const h = el.type === 'line' ? lineHeightFor(el) : el.h;
    // Canvas 的 ctx.filter blur 以设备像素计、不随 CTM 缩放：按导出倍率补偿，2x/3x 导出才与画布同观感
    const sc = ctx.__exportScale || 1;
    ctx.save();
    ctx.globalAlpha = el.opacity;
    // 光照羽化 = 真实高斯模糊（PDF 走同一套光栅链路）
    if (el.light) ctx.filter = `blur(${lightBlurPx(el.light) * sc}px)`;
    if (el.blendMode && el.blendMode !== 'normal' && EXPORT_BLEND[el.blendMode]) {
        ctx.globalCompositeOperation = EXPORT_BLEND[el.blendMode];
    }
    // N5：投影
    if (el.shadow && el.shadow.enabled) {
        const sc = ctx.__exportScale || 1;
        ctx.shadowColor = hexToRgba(el.shadow.color, el.shadow.opacity);
        ctx.shadowBlur = el.shadow.blur * sc;
        ctx.shadowOffsetX = (el.shadow.type === 'glow' ? 0 : el.shadow.x) * sc;
        ctx.shadowOffsetY = (el.shadow.type === 'glow' ? 0 : el.shadow.y) * sc;
    }
    ctx.translate((el.x - (originX || 0)) + el.pivotX * el.w, (el.y - (originY || 0)) + el.pivotY * h);
    ctx.rotate(el.rotation * Math.PI / 180);
    const kx = Math.tan(clamp(finite(el.skewX, 0), -85, 85) * Math.PI / 180);
    const ky = Math.tan(clamp(finite(el.skewY, 0), -85, 85) * Math.PI / 180);
    if (kx || ky) ctx.transform(1, ky, kx, 1, 0, 0);
    ctx.translate(-el.pivotX * el.w, -el.pivotY * h);
    // 内容镜像：围绕元素框中心翻转后绘制
    if (el.flipX || el.flipY) {
        ctx.translate(el.flipX ? el.w : 0, el.flipY ? h : 0);
        ctx.scale(el.flipX ? -1 : 1, el.flipY ? -1 : 1);
    }

    // 剪切蒙版：轮廓换算到元素本地坐标后裁剪内容与描边
    const clipMask = el.clipId ? clipMaskOf(el, state.model.elements) : null;
    if (clipMask) {
        const pts = clipPointsForTarget(el, clipMask, h);
        if (pts.length >= 3) {
            const path = new Path2D();
            pts.forEach((p, i) => { if (i === 0) path.moveTo(p.x, p.y); else path.lineTo(p.x, p.y); });
            path.closePath();
            ctx.clip(path);
        }
    }

    const hasAssetMask = !!(el.maskAssetId && state.assets[el.maskAssetId]);
    const hasArcMask = hasLightArcMask(el);
    const t = el.transparency;
    const hasTransMask = !!(t && supportsTransparency(el));
    if (hasAssetMask || hasArcMask || hasTransMask) {
        // 统一透明度/资产/月牙蒙版：内容 + 描边先画入离屏画布，依次 destination-in 取交集后再贴回主画布。
        // 外扩 pad 容纳居外描边与描边渐变；外层 ctx.filter / 阴影 / 不透明度在 drawImage 时统一作用于已蒙版结果。
        const stW = el.stroke && el.stroke.width > 0 && el.type !== 'text' && el.type !== 'line' && !el.svgEditable
            ? Math.min(el.stroke.width, 40) : 0;
        const pad = Math.ceil(stW * 1.5 + 24);
        const off = document.createElement('canvas');
        off.width = Math.max(1, Math.round((el.w + pad * 2) * sc));
        off.height = Math.max(1, Math.round((h + pad * 2) * sc));
        const oc = off.getContext('2d');
        if (!oc) throw new Error('Canvas 2D context unavailable');
        oc.setTransform(sc, 0, 0, sc, pad * sc, pad * sc);
        await drawElementContent(oc, el);
        drawShapeStroke(oc, el, h);

        if (hasAssetMask) {
            try {
                const maskImg = await loadImage(state.assets[el.maskAssetId!]);
                oc.setTransform(1, 0, 0, 1, 0, 0);
                oc.globalCompositeOperation = 'destination-in';
                oc.drawImage(maskImg, pad * sc, pad * sc, el.w * sc, h * sc);
            } catch (err) { console.warn('遮罩渲染失败', (err as Error).message); }
        }
        const paths = hasArcMask ? lightArcMaskPaths(el, el.w, h) : null;
        if (paths) {
            // 遮罩先羽化再取交集：与 CSS mask-image / SVG <mask> 里的 feGaussianBlur 保持一致
            const mc = document.createElement('canvas');
            mc.width = off.width; mc.height = off.height;
            const mctx = mc.getContext('2d');
            if (mctx) {
                mctx.setTransform(sc, 0, 0, sc, pad * sc, pad * sc);
                mctx.filter = `blur(${paths.blur * sc}px)`;
                mctx.fillStyle = '#ffffff';
                mctx.fill(new Path2D(paths.d));
                oc.setTransform(1, 0, 0, 1, 0, 0);
                oc.globalCompositeOperation = 'destination-in';
                oc.drawImage(mc, 0, 0);
            }
        }
        if (t && hasTransMask) {
            const tc = document.createElement('canvas');
            tc.width = off.width; tc.height = off.height;
            const tctx = tc.getContext('2d');
            if (tctx) {
                tctx.setTransform(sc, 0, 0, sc, pad * sc, pad * sc);
                const g = canvasGradient(tctx, t.mode, t.angle, t.posX, t.posY, transparencyMaskStops(t, '#ffffff'), 1, el.w, h);
                if (g) {
                    tctx.fillStyle = g;
                    tctx.fillRect(-pad, -pad, el.w + pad * 2, h + pad * 2);
                    oc.setTransform(1, 0, 0, 1, 0, 0);
                    oc.globalCompositeOperation = 'destination-in';
                    oc.drawImage(tc, 0, 0);
                }
            }
        }
        oc.globalCompositeOperation = 'source-over';
        ctx.drawImage(off, -pad, -pad, el.w + pad * 2, h + pad * 2);
    } else {
        await drawElementContent(ctx, el);
        drawShapeStroke(ctx, el, h);
    }
    ctx.restore();
}

/** 描边（支持居外 / 居中 / 居内三种对齐）：与内容共用同一离屏层，保证透明蒙版同步作用于描边 */
function drawShapeStroke(ctx: CanvasRenderingContext2D, el: CanvasElement, h: number): void {
    if (!el.stroke || el.stroke.width <= 0 || el.type === 'text' || el.type === 'line' || el.type === 'dimension' || el.svgEditable) return;
    ctx.save();
    ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetX = 0; ctx.shadowOffsetY = 0;
    const st = el.stroke, align = st.align || 'center';
    const sg = st.gradient;
    ctx.strokeStyle = (sg && canvasGradient(ctx, sg.mode, sg.angle, sg.posX, sg.posY, sg.stops, 1, el.w, h)) || st.color;
    const baseW = Math.min(st.width, 40);
    ctx.lineWidth = align === 'center' ? baseW : baseW * 2;
    if (st.style === 'dashed') ctx.setLineDash([st.width * 3, st.width * 2]);
    else if (st.style === 'dotted') ctx.setLineDash([st.width, st.width * 1.5]);
    if (align !== 'center') {
        const pad = baseW * 2 + 8;
        shapePath(ctx, el, el.w, el.h);
        if (align === 'outside') {
            ctx.rect(-pad, -pad, el.w + pad * 2, h + pad * 2);
            ctx.clip('evenodd');
        } else {
            ctx.clip();
        }
    }
    shapePath(ctx, el, el.w, el.h);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
}

export async function renderModelToCanvas(scale: number, opts?: ExportOpts): Promise<HTMLCanvasElement> {
    // 等待内置字体加载完成，避免首次使用思源字体导出时回退到系统字体
    if (typeof document.fonts !== 'undefined' && document.fonts.ready) await document.fonts.ready;
    const o = opts || {};
    const list = o.elements || sortedElements();
    // 字体加载后重新按最终字体测量文本，避免导出换行/尺寸与画布显示不一致
    repairTextFit(list);
    const bounds = o.bounds || { x: 0, y: 0, w: state.model.canvas.w, h: state.model.canvas.h };
    const c = o.canvas || document.createElement('canvas');
    c.width = Math.max(1, Math.round(bounds.w * scale));
    c.height = Math.max(1, Math.round(bounds.h * scale));
    const ctx = c.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable');
    ctx.__exportScale = scale;
    ctx.scale(scale, scale);
    if (o.opaqueBackground) { ctx.fillStyle = o.opaqueBackground; ctx.fillRect(0, 0, bounds.w, bounds.h); }
    else if (o.backgroundRect) {
        // 只画板范围内铺背景，画板外保持透明（供吸管取样还原舞台底色）
        const r = o.backgroundRect;
        ctx.save();
        ctx.translate(r.x - bounds.x, r.y - bounds.y);
        paintFill(ctx, o.backgroundFill || state.model.canvas.background, r.w, r.h);
        ctx.fillRect(0, 0, r.w, r.h);
        ctx.restore();
    }
    else if (!o.transparent) {
        paintFill(ctx, o.backgroundFill || state.model.canvas.background, bounds.w, bounds.h);
        ctx.fillRect(0, 0, bounds.w, bounds.h);
    }
    const maskIds = clipMaskIdSet(list);
    for (const el of list) {
        if (maskIds.has(el.id) || !el.exportVisible || !el.visible) continue;
        await drawExportElement(ctx, el, bounds.x, bounds.y);
    }
    return c;
}

export function exportBoundsFor(scope: string): ExportBounds | null {
    if (scope !== 'selection') return { x: 0, y: 0, w: state.model.canvas.w, h: state.model.canvas.h };
    const sel = selectedEls().filter(e => e.exportVisible && e.visible);
    if (!sel.length) return null;
    return unionExportBounds(sel.map(el => padExportBounds(getAABB(el), exportInkPadding(el))), 0);
}

export function exportElementsFor(scope: string): CanvasElement[] {
    return scope === 'selection' ? selectedEls().filter(e => e.exportVisible && e.visible) : sortedElements();
}

export function showExportModal(): void {
    $<HTMLInputElement>('exportW').value = String(Math.round(state.model.canvas.w));
    $('exportModal').style.display = 'flex';
    updateExportSummary();
}

export function canvasToBlob(canvas: HTMLCanvasElement, mime: string, quality?: number): Promise<Blob> {
    return new Promise((resolve, reject) => {
        canvas.toBlob(b => b ? resolve(b) : reject(new Error('图片编码失败')), mime, quality);
    });
}

function makePdfTextMetrics(): PdfTextMetrics {
    const ctx = textMeasureCtx();
    return {
        width(run, style, text) { return canvasTextWidth(ctx, style, run, text); },
        fontBox(style, run) {
            ctx.font = fontForRun(run, style);
            const m = ctx.measureText('中文Hg');
            return {
                ascent: m.fontBoundingBoxAscent || m.actualBoundingBoxAscent || style.fontSize * 0.85,
                descent: m.fontBoundingBoxDescent || m.actualBoundingBoxDescent || style.fontSize * 0.15
            };
        },
        inkAscent(run, style, text) {
            ctx.font = fontForRun(run, style);
            return ctx.measureText(text).actualBoundingBoxAscent || 0;
        },
        inkDescent(run, style, text) {
            ctx.font = fontForRun(run, style);
            return ctx.measureText(text).actualBoundingBoxDescent || 0;
        }
    };
}

async function deflateBytes(data: Uint8Array): Promise<Uint8Array> {
    if (typeof CompressionStream !== 'undefined') {
        try {
            const stream = new Blob([data as BlobPart]).stream().pipeThrough(new CompressionStream('deflate'));
            return new Uint8Array(await new Response(stream).arrayBuffer());
        } catch { /* 回退 stored zlib */ }
    }
    return zlibStore(data);
}

/** 局部光栅兜底：按元素包围盒以高 DPI 绘制并压缩为 PDF 图像（RGB + 可选 SMask） */
async function rasterizeElementForPdf(req: PdfRasterRequest): Promise<PdfRasterImage | null> {
    const { element: el, rect, dpi } = req;
    let scale = dpi / 96;
    scale = Math.min(scale, 4096 / Math.max(1, rect.w), 4096 / Math.max(1, rect.h), Math.sqrt(6_000_000 / Math.max(1, rect.w * rect.h)));
    if (!(scale > 0.1)) scale = 0.1;
    const cw = Math.max(1, Math.ceil(rect.w * scale));
    const ch = Math.max(1, Math.ceil(rect.h * scale));
    const c = document.createElement('canvas');
    c.width = cw; c.height = ch;
    const ctx = c.getContext('2d');
    if (!ctx) return null;
    ctx.__exportScale = scale;
    ctx.setTransform(scale, 0, 0, scale, -rect.x * scale, -rect.y * scale);
    try {
        await drawExportElement(ctx, el, 0, 0);
    } catch (err) {
        console.warn('PDF 局部光栅化失败：', (err as Error).message);
        return null;
    }
    let img: ImageData;
    try { img = ctx.getImageData(0, 0, cw, ch); } catch { return null; }
    const src = img.data;
    const n = cw * ch;
    const rgb = new Uint8Array(n * 3);
    const alpha = new Uint8Array(n);
    let hasAlpha = false;
    for (let i = 0, p = 0, a = 0; i < n; i++, p += 3, a += 4) {
        rgb[p] = src[a]; rgb[p + 1] = src[a + 1]; rgb[p + 2] = src[a + 2];
        const av = src[a + 3];
        alpha[i] = av;
        if (av < 255) hasAlpha = true;
    }
    const data = await deflateBytes(rgb);
    const smask = hasAlpha ? await deflateBytes(alpha) : undefined;
    return { width: cw, height: ch, format: 'raw', data, smask };
}

export interface VectorPdfResult { blob: Blob; fallbacks: string[]; }

/** 构建真矢量混合 PDF：字体按需预加载、局部光栅兜底、回退字体提示 */
export async function renderVectorPdf(pages: PdfScenePage[], opts?: { textMode?: PdfTextMode; title?: string }): Promise<VectorPdfResult> {
    if (typeof document.fonts !== 'undefined' && document.fonts.ready) await document.fonts.ready;
    const all = pages.flatMap(p => p.elements);
    repairTextFit(all);
    await preloadPdfFonts(all);
    const fallbacks = pdfFontFallbacks(all);
    const blob = await buildVectorPdfBlob({
        pages,
        textMode: opts?.textMode === 'outline' ? 'outline' : 'text',
        metrics: makePdfTextMetrics(),
        fonts: createPdfFontProvider(),
        rasterize: rasterizeElementForPdf,
        assets: state.assets,
        dpi: 300,
        title: opts?.title,
        creator: 'Canvas Studio'
    });
    return { blob, fallbacks };
}

function pdfTextModeOf(): PdfTextMode | 'image' {
    const v = $opt<HTMLSelectElement>('exportPdfTextMode')?.value || 'text';
    return v === 'outline' || v === 'image' ? v : 'text';
}

function pdfModeLabel(mode: PdfTextMode | 'image'): string {
    return mode === 'outline' ? '纯矢量轮廓 · 文字已转曲' : mode === 'image' ? '高清图像模式' : '矢量文字 · 可复制';
}

export function doExport(): Promise<void> {
    return runBusy(doExportInternal);
}

async function doExportInternal(): Promise<void> {
    const exportW = Number($<HTMLInputElement>('exportW').value);
    if (!Number.isFinite(exportW) || !Number.isInteger(exportW) || exportW < 16 || exportW > 16000) {
        toast('导出宽度必须是 16–16000 之间的整数', 'error'); return;
    }
    const format = $<HTMLSelectElement>('exportFormat').value;
    const scope = $<HTMLSelectElement>('exportScope').value;
    const transparent = $<HTMLInputElement>('exportTransparent').checked;
    const pdfTextMode = pdfTextModeOf();
    const quality = clamp(finite($<HTMLInputElement>('exportQuality').value, 92), 10, 100) / 100;
    const name = ($<HTMLInputElement>('exportName').value || 'design').trim().replace(/[\\/:*?"<>|]/g, '_');
    const btn = document.querySelector<HTMLButtonElement>('[data-act="doExport"]');
    if (btn) btn.disabled = true;
    try {
        if (scope === 'batch') { await batchExport(name, format, transparent, quality); return; }
        if (scope === 'document' && format === 'pdf') {
            syncActivePageToModel(state.model);
            const pages=state.model.pages || [];
            if(!pages.length) throw new Error('文档中没有可导出的页面');
            if (pdfTextMode !== 'image') {
                const scenePages: PdfScenePage[] = pages.map(page => ({
                    bounds: { x: 0, y: 0, w: page.canvas.w, h: page.canvas.h },
                    elements: sortedPageElements(page),
                    background: page.canvas.background
                }));
                const { blob, fallbacks } = await renderVectorPdf(scenePages, { textMode: pdfTextMode, title: name });
                downloadBlob(blob, name + '.pdf');
                toast(`已导出 PDF（${pages.length} 页 · ${pdfModeLabel(pdfTextMode)}${fallbacks.length ? ' · 字体回退：' + fallbacks.join('、') : ''}）`, 'success');
                $('exportModal').style.display = 'none';
                return;
            }
            const pdfPages=[];
            for(const page of pages){
                const w=exportW,h=Math.max(1,Math.round(exportW*page.canvas.h/page.canvas.w));
                if(w*h>MAX_EXPORT_PIXELS) throw new Error(`页面「${page.name}」导出尺寸过大，请调低导出宽度`);
                const bounds={x:0,y:0,w:page.canvas.w,h:page.canvas.h};
                const large=await renderModelToCanvas(rasterExportScale(bounds,exportW/page.canvas.w),{bounds,elements:sortedPageElements(page),backgroundFill:page.canvas.background});
                const final=document.createElement('canvas');final.width=w;final.height=h;
                const ctx=final.getContext('2d');if(!ctx)throw new Error('Canvas 2D context unavailable');
                ctx.fillStyle='#fff';ctx.fillRect(0,0,w,h);ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';ctx.drawImage(large,0,0,w,h);
                pdfPages.push({jpegDataURL:final.toDataURL('image/jpeg',quality),w,h});
            }
            downloadBlob(buildPDFDocument(pdfPages),name+'.pdf');
            toast(`已导出 PDF（${pages.length} 页 · ${pdfModeLabel('image')}）`,'success');$('exportModal').style.display='none';return;
        }
        if (typeof document.fonts !== 'undefined' && document.fonts.ready) await document.fonts.ready;
        const elements = exportElementsFor(scope);
        // 先按最终字体修复文本框，再计算边界，避免倾斜文本的 AABB 与绘制尺寸不一致
        repairTextFit(elements);
        const bounds = exportBoundsFor(scope);
        if (!bounds || bounds.w <= 0 || bounds.h <= 0) { toast('请先选中要导出的元素', 'error'); return; }
        if (format === 'svg') {
            const svg = buildSVG({ bounds, elements, transparent });
            downloadBlob(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }), name + '.svg');
            toast(`已导出 SVG（${Math.round(bounds.w)}×${Math.round(bounds.h)}）`, 'success');
        } else if (format === 'pdf' && pdfTextMode !== 'image') {
            const background = state.model.canvas.background && state.model.canvas.background.enabled ? state.model.canvas.background : null;
            const { blob, fallbacks } = await renderVectorPdf([{ bounds, elements, background }], { textMode: pdfTextMode, title: name });
            downloadBlob(blob, name + '.pdf');
            toast(`已导出 PDF（${Math.round(bounds.w)}×${Math.round(bounds.h)} · ${pdfModeLabel(pdfTextMode)}${fallbacks.length ? ' · 字体回退：' + fallbacks.join('、') : ''}）`, 'success');
        } else {
            const targetH = Math.max(1, Math.round(exportW * bounds.h / bounds.w));
            const targetPixels = exportW * targetH;
            if (targetPixels > MAX_EXPORT_PIXELS) { toast(`导出尺寸过大（${exportW}×${targetH}），请将宽度调小`, 'error'); return; }
            const superSample = clamp(Math.sqrt((MAX_EXPORT_PIXELS * 4) / targetPixels), 1, 3);
            const scale = rasterExportScale(bounds, exportW / bounds.w * superSample);
            const opaque = (format === 'jpeg' || format === 'pdf') ? '#ffffff' : null;
            const large = await renderModelToCanvas(scale, { transparent: transparent && !opaque, opaqueBackground: opaque, bounds, elements });
            const final = document.createElement('canvas');
            final.width = exportW; final.height = targetH;
            const ctx = final.getContext('2d');
            if (!ctx) throw new Error('Canvas 2D context unavailable');
            ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
            ctx.drawImage(large, 0, 0, exportW, targetH);
            if (format === 'pdf') {
                const jpeg = final.toDataURL('image/jpeg', quality);
                const pdf = buildPDFDocument([{ jpegDataURL: jpeg, w: exportW, h: targetH }]);
                downloadBlob(pdf, name + '.pdf');
                toast(`已导出 PDF（${exportW}×${targetH} · ${pdfModeLabel('image')}）`, 'success');
            } else {
                const mime = format === 'jpeg' ? 'image/jpeg' : format === 'webp' ? 'image/webp' : 'image/png';
                let blob = await canvasToBlob(final, mime, quality);
                if (mime === 'image/webp' && blob.type !== 'image/webp') {
                    toast('当前浏览器不支持 WebP，已改用 PNG', 'error');
                    blob = await canvasToBlob(final, 'image/png');
                    downloadBlob(blob, name + '.png');
                } else {
                    downloadBlob(blob, name + '.' + (format === 'jpeg' ? 'jpg' : format));
                }
                toast(`已导出 ${format.toUpperCase()}（${exportW}×${targetH}）`, 'success');
            }
        }
        $('exportModal').style.display = 'none';
    } catch (e) {
        console.warn('导出失败：', (e as Error).message);
        toast('导出失败：' + (e as Error).message, 'error');
    } finally {
        if (btn) btn.disabled = false;
    }
}
