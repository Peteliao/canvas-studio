import { state } from './state';
import { shapePoints } from './shapes';
import { finite, round2 } from './utils';
import { curveFillOn, curvePathD, curveStrokeOn } from './model';
import { fillStops, gradientDefMarkup, hexToRgba, lineHeightFor, strokeDefMarkup, wavyDashSpec, wavyGeom } from './style';
import { lightBlurPx } from './light-blur';
import { capShaftInset, curveCapsMarkup, lineCapPaint, lineCapsMarkup } from './linecaps';
import { canvasTextWidth, textInkFit, textMeasureCtx } from './render';
import { layoutText } from './exporter';
import { textLineHeight } from './text-baseline';
import type { ExportBounds } from './export-bounds';
import type { CanvasElement, Fill } from './types';
import { svgAssetURL } from './svg-edit';
import { transparencyMaskStops, supportsTransparency, lightArcMaskPaths } from './transparency';
import { clipMaskIdSet, clipPathD, clipPointsForTarget } from './clip-mask';
export { buildPDF, buildPDFDocument } from './pdf-core';
export { buildVectorPDF, buildVectorPdfBlob, buildVectorPdfBytes } from './pdf-vector';
export type { PdfFontMatch, PdfFontProvider, PdfRasterRequest, PdfScenePage, PdfTextMetrics, PdfTextMode, PdfVectorDocOptions } from './pdf-vector';
import { imageFitOf } from './image-fit';
import { computeTableLayout, tableDashArray } from './table-core';
import { dimensionSvgMarkup } from './dimension-render';
import { tableCellTextLayout, tableDiagLabelLayout } from './render';
import { textLineBaseline } from './text-baseline';

function xmlEscape(s: string): string {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

export function fillDefs(id: string, f: Fill): { def: string; ref: string } {
    if (!f.enabled) return { def: '', ref: 'none' };
    if (f.mode === 'solid') return { def: '', ref: hexToRgba(f.color, finite(f.alpha, 1)) };
    const def = gradientDefMarkup(id, f.mode, f.angle, f.posX, f.posY, fillStops(f), finite(f.alpha, 1),
        f.radialSizeX, f.radialSizeY);
    return { def, ref: `url(#${id})` };
}

function shapeSVG(el: CanvasElement, ref: string, strokeRef: string, idx: number, defs: string[]): string {
    const st = el.stroke && el.stroke.width > 0 ? el.stroke : null;
    const align = st ? (st.align || 'center') : 'center';
    const paint = (fill: string, extra = ''): string => {
        const dyn = shapePoints(el);
        if (dyn) {
            const pts = dyn.map(([x, y]) => `${x * el.w / 100},${y * el.h / 100}`).join(' ');
            return `<polygon points="${pts}" fill="${fill}"${extra}/>`;
        }
        if (el.type === 'circle') return `<ellipse cx="${el.w / 2}" cy="${el.h / 2}" rx="${el.w / 2}" ry="${el.h / 2}" fill="${fill}"${extra}/>`;
        return `<rect x="0" y="0" width="${el.w}" height="${el.h}" rx="${el.borderRadius}" fill="${fill}"${extra}/>`;
    };
    const strokeAttr = !st ? '' : ` stroke="${strokeRef}" stroke-width="${align === 'center' ? st.width : st.width * 2}"`
        + (st.style === 'dashed' ? ' stroke-dasharray="8 5"' : st.style === 'dotted' ? ' stroke-dasharray="2 4"' : '');
    const base = paint(ref, strokeAttr);
    if (!st || align === 'center') return base;
    const pad = st.width * 2 + 4;
    if (align === 'inside') {
        defs.push(`<clipPath id="sc${idx}" clipPathUnits="userSpaceOnUse">${paint('#000')}</clipPath>`);
        return `<g clip-path="url(#sc${idx})">${base}</g>`;
    }
    defs.push(`<mask id="sm${idx}" maskUnits="userSpaceOnUse" x="${-pad}" y="${-pad}" width="${el.w + pad * 2}" height="${el.h + pad * 2}">`
        + `<rect x="${-pad}" y="${-pad}" width="${el.w + pad * 2}" height="${el.h + pad * 2}" fill="#fff"/>${paint('#000')}</mask>`);
    // 遮罩只能套在描边上，否则字形内的填充也会被黑色遮掉
    return paint(ref) + `<g mask="url(#sm${idx})">${paint('none', strokeAttr + ' stroke-linejoin="round"')}</g>`;
}

/** 原生表格纯矢量导出：clipPath(圆角) + rect(底色) + line(边框) + text(文本行) */
function tableSVG(el: CanvasElement, idx: number, defs: string[]): string {
    const spec = el.table!;
    const layout = computeTableLayout(spec, el.w, el.h);
    const cid = 'tblclip' + idx;
    const r = Math.min(el.borderRadius || 0, el.w / 2, el.h / 2);
    defs.push(`<clipPath id="${cid}" clipPathUnits="userSpaceOnUse"><rect x="0" y="0" width="${round2(el.w)}" height="${round2(el.h)}" rx="${round2(r)}"/></clipPath>`);
    const out: string[] = [];
    // 表格元素自身不铺底色，仅输出单元格底色 / 文本 / 边框
    const ctx = textMeasureCtx();
    for (const cell of layout.cells) {
        if (cell.bgColor && cell.bgColor !== 'transparent') {
            out.push(`<rect x="${round2(cell.x)}" y="${round2(cell.y)}" width="${round2(cell.w)}" height="${round2(cell.h)}" fill="${cell.bgColor}"/>`);
        }
        if (cell.diagonal > 0) {
            for (const region of cell.diagRegions) {
                if (!region.text.trim()) continue;
                const l = tableDiagLabelLayout(cell, region, ctx);
                if (!l.lines.length) continue;
                const blockH = l.lines.length * l.lh;
                let y = region.y + Math.max(0, (region.h - blockH) / 2);
                ctx.font = `${cell.fontWeight} ${region.fontSize}px ${cell.fontFamily}`;
                const m = ctx.measureText('中文Hg');
                const ascent = m.fontBoundingBoxAscent || m.actualBoundingBoxAscent || region.fontSize * 0.85;
                const descent = m.fontBoundingBoxDescent || m.actualBoundingBoxDescent || region.fontSize * 0.15;
                const effLineHeight = l.style.lineHeight + l.style.lineSpacing / Math.max(1, region.fontSize);
                const baselineOff = textLineBaseline(region.fontSize, effLineHeight, ascent, descent);
                const spans: string[] = [];
                const spacing = l.style.letterSpacing;
                l.lines.forEach((tokens, li) => {
                    const width = l.widths[li] || 0;
                    let x = region.x + Math.max(0, (region.w - width) / 2);
                    const baseline = round2(y + baselineOff);
                    tokens.forEach((tok, ti) => {
                        const attrs = [`x="${round2(x)}"`, `y="${baseline}"`, `fill="${cell.textColor}"`];
                        if (cell.italic) attrs.push('font-style="italic"');
                        if (cell.underline) attrs.push('text-decoration="underline"');
                        spans.push(`<tspan ${attrs.join(' ')}>${xmlEscape(tok.text)}</tspan>`);
                        x += tok.w + (ti < tokens.length - 1 ? spacing : 0);
                    });
                    y += l.lh;
                });
                if (spans.length) {
                    const lsAttr = spacing ? ` letter-spacing="${round2(spacing)}"` : '';
                    const textEl = `<text font-family="${xmlEscape(cell.fontFamily)}" font-size="${round2(region.fontSize)}" font-weight="${cell.fontWeight}"${lsAttr} dominant-baseline="alphabetic">${spans.join('')}</text>`;
                    if (region.rotation) {
                        const cx = round2(region.x + region.w / 2), cy = round2(region.y + region.h / 2);
                        out.push(`<g transform="rotate(${round2(region.rotation)} ${cx} ${cy})">${textEl}</g>`);
                    } else {
                        out.push(textEl);
                    }
                }
            }
            continue;
        }
        if (!cell.runs.some(run => run.text)) continue;
        const l = tableCellTextLayout(cell, ctx);
        const availW = Math.max(1, cell.w - cell.padding * 2);
        const availH = Math.max(0, cell.h - cell.padTop - cell.padding);
        const blockH = l.lines.length * l.lh;
        const vFactor = cell.vAlign === 'top' ? 0 : cell.vAlign === 'bottom' ? 1 : 0.5;
        let y = cell.y + cell.padTop + Math.max(0, availH - blockH) * vFactor;
        ctx.font = `${cell.fontWeight} ${cell.fontSize}px ${cell.fontFamily}`;
        const m = ctx.measureText('中文Hg');
        const ascent = m.fontBoundingBoxAscent || m.actualBoundingBoxAscent || cell.fontSize * 0.85;
        const descent = m.fontBoundingBoxDescent || m.actualBoundingBoxDescent || cell.fontSize * 0.15;
        const effLineHeight = l.style.lineHeight + l.style.lineSpacing / Math.max(1, cell.fontSize);
        const baselineOff = textLineBaseline(cell.fontSize, effLineHeight, ascent, descent);
        const spans: string[] = [];
        const spacing = l.style.letterSpacing;
        l.lines.forEach((tokens, li) => {
            const width = l.widths[li] || 0;
            const hFactor = cell.align === 'center' ? 0.5 : cell.align === 'right' ? 1 : 0;
            let x = cell.x + cell.padding + Math.max(0, availW - width) * hFactor;
            const baseline = round2(y + baselineOff);
            tokens.forEach((tok, ti) => {
                const rr = tok.run;
                const attrs = [`x="${round2(x)}"`, `y="${baseline}"`];
                attrs.push(`font-weight="${rr.bold ? 700 : cell.fontWeight}"`);
                if (rr.italic) attrs.push('font-style="italic"');
                if (rr.underline) attrs.push('text-decoration="underline"');
                if (rr.color || cell.textColor) attrs.push(`fill="${rr.color || cell.textColor}"`);
                spans.push(`<tspan ${attrs.join(' ')}>${xmlEscape(tok.text)}</tspan>`);
                x += tok.w + (ti < tokens.length - 1 ? spacing : 0);
            });
            y += l.lh;
        });
        if (spans.length) {
            const lsAttr = spacing ? ` letter-spacing="${round2(spacing)}"` : '';
            out.push(`<text font-family="${xmlEscape(cell.fontFamily)}" font-size="${round2(cell.fontSize)}" font-weight="${cell.fontWeight}"${lsAttr} dominant-baseline="alphabetic">${spans.join('')}</text>`);
        }
    }
    for (const b of layout.borders) {
        const dash = tableDashArray(b.width, b.style);
        out.push(`<line x1="${round2(b.x1)}" y1="${round2(b.y1)}" x2="${round2(b.x2)}" y2="${round2(b.y2)}" `
            + `stroke="${b.color}" stroke-width="${round2(b.width)}"${dash ? ` stroke-dasharray="${dash}"` : ''}/>`);
    }
    return `<g clip-path="url(#${cid})">${out.join('')}</g>`;
}

export interface SVGExportOpts { bounds: ExportBounds; elements: CanvasElement[]; transparent?: boolean; }

export function buildSVG(opts: SVGExportOpts): string {
    const b = opts.bounds, els = opts.elements;
    const defs: string[] = [], masks: string[] = [];
    const body: string[] = [];
    if (!opts.transparent) {
        const bg = fillDefs('svgBg', state.model.canvas.background);
        defs.push(bg.def);
        body.push(`<rect x="0" y="0" width="${b.w}" height="${b.h}" fill="${bg.ref}"/>`);
    }
    const maskIds = clipMaskIdSet(els);
    els.forEach((el, i) => {
        if (maskIds.has(el.id) || !el.exportVisible || !el.visible) return;
        const h = el.type === 'line' ? lineHeightFor(el) : el.h;
        const tx = el.x - b.x, ty = el.y - b.y;
        const px = el.pivotX * el.w, py = el.pivotY * h;
        const kx = Math.tan((el.skewX || 0) * Math.PI / 180);
        const ky = Math.tan((el.skewY || 0) * Math.PI / 180);
        const skew = (kx || ky) ? ` skewX(${el.skewX}) skewY(${el.skewY})` : '';
        const flip = (el.flipX || el.flipY)
            ? ` translate(${el.flipX ? el.w : 0} ${el.flipY ? h : 0}) scale(${el.flipX ? -1 : 1} ${el.flipY ? -1 : 1})`
            : '';
        const transform = `translate(${tx + px} ${ty + py}) rotate(${el.rotation})${skew} translate(${-px} ${-py})${flip}`;
        const opacity = ` opacity="${el.opacity}"`;
        const blend = el.blendMode && el.blendMode !== 'normal' ? ` style="mix-blend-mode:${el.blendMode}"` : '';
        const drop = el.shadow && el.shadow.enabled
            ? `<feDropShadow dx="${el.shadow.type === 'glow' ? 0 : el.shadow.x}" dy="${el.shadow.type === 'glow' ? 0 : el.shadow.y}" stdDeviation="${el.shadow.blur / 3}" flood-color="${el.shadow.color}" flood-opacity="${el.shadow.opacity}"/>` : '';
        const blurPx = el.light ? lightBlurPx(el.light) : 0;
        const blur = blurPx > 0
            ? `<feGaussianBlur stdDeviation="${round2(blurPx)}"/>` : '';
        // 滤镜区域按元素实际像素尺寸 + 3.5σ 外扩，避免 streak / ray 等细长发光元素被矩形截断
        const dropPx = drop ? el.shadow.blur / 3 * 3.5 + Math.abs(el.shadow.x) + Math.abs(el.shadow.y) : 0;
        const padX = Math.ceil(blurPx * 3.5 + dropPx) + 2;
        const padY = Math.ceil(blurPx * 3.5 + dropPx) + 2;
        const filterMarkup = (drop || blur)
            ? `<filter id="sh${i}" filterUnits="userSpaceOnUse" x="${round2(-padX)}" y="${round2(-padY)}"`
                + ` width="${round2(el.w + padX * 2)}" height="${round2(h + padY * 2)}" color-interpolation-filters="sRGB">${blur}${drop}</filter>` : '';
        if (filterMarkup) defs.push(filterMarkup);
        const filter = filterMarkup ? ` filter="url(#sh${i})"` : '';
        let inner = '';
        if (el.type === 'table' && el.table) {
            inner = tableSVG(el, i, defs);
        } else if (el.type === 'dimension' && el.dimension) {
            inner = dimensionSvgMarkup(el.dimension, el.x, el.y);
        } else if (el.type === 'text') {
            const t = el.text!;
            const ctx = textMeasureCtx();
            const lines = layoutText(el, el.w, (run, text) => canvasTextWidth(ctx, t, run, text));
            const ink = textInkFit(el, lines);
            const lh = textLineHeight(t.fontSize, t.lineHeight, t.lineSpacing);
            const buildSpans = (mask: boolean, maskFill = '#fff'): string => {
                const out: string[] = [];
                let lineY = ink.padTop;
                lines.forEach((tokens, li) => {
                    if (li > 0 && tokens.paraStart) lineY += t.paraSpacing;
                    const inset = tokens.paraStart ? Math.min(t.indent, el.w) : 0;
                    const avail = Math.max(1, el.w - inset);
                    const gaps = tokens.length - 1;
                    // 与画布 / PNG 导出一致：字间距只计在 token 之间，末 token 右侧不计
                    const total = tokens.reduce((a, tok) => a + tok.w, 0) + Math.max(0, gaps) * t.letterSpacing;
                    const justify = t.align === 'justify' && li < lines.length - 1 && !lines[li].forcedEnd && gaps > 0;
                    const extra = justify ? Math.max(0, avail - total) / gaps : 0;
                    let x = t.align === 'center' ? inset + (avail - total) / 2 : t.align === 'right' ? el.w - total : inset;
                    const y = round2(lineY);
                    tokens.forEach((tok, ti) => {
                        const r = tok.run;
                        const attrs = ` x="${round2(x)}" y="${y}"`;
                        const weight = r.bold ? 700 : t.fontWeight;
                        const style = r.italic ? ' font-style="italic"' : '';
                        const deco = r.underline ? ' text-decoration="underline"' : '';
                        const fill = mask ? ` fill="${maskFill}"` : (r.color ? ` fill="${r.color}"` : '');
                        out.push(`<tspan${attrs} font-weight="${weight}"${style}${deco}${fill}>${xmlEscape(tok.text)}</tspan>`);
                        x += tok.w + (ti < tokens.length - 1 ? t.letterSpacing + extra : 0);
                    });
                    lineY += lh;
                });
                return out.join('');
            };
            const head = `<text font-family="${xmlEscape(t.fontFamily)}" font-size="${t.fontSize}" font-weight="${t.fontWeight}" letter-spacing="${t.letterSpacing}" dominant-baseline="text-before-edge"`;
            const tf = fillDefs('tf' + i, el.fill);
            if (tf.def) defs.push(tf.def);
            const fill = ` fill="${tf.ref}"`;
            const st = el.stroke && el.stroke.width > 0 ? el.stroke : null;
            if (!st) {
                inner = `${head}${fill}>${buildSpans(false)}</text>`;
            } else {
                const align = st.align || 'center';
                let strokeRef = st.color;
                if (st.gradient) {
                    defs.push(strokeDefMarkup('ts' + i, st.gradient));
                    strokeRef = `url(#ts${i})`;
                }
                const sw = align === 'center' ? st.width : st.width * 2;
                if (align === 'inside') {
                    defs.push(`<mask id="tm${i}" maskUnits="userSpaceOnUse" x="0" y="0" width="${el.w}" height="${el.h}"><text font-family="${xmlEscape(t.fontFamily)}" font-size="${t.fontSize}" font-weight="${t.fontWeight}" letter-spacing="${t.letterSpacing}" dominant-baseline="text-before-edge" fill="#fff">${buildSpans(true)}</text></mask>`);
                    inner = `${head}${fill}>${buildSpans(false)}</text>`
                        + `<g mask="url(#tm${i})">${head} fill="none" stroke="${strokeRef}" stroke-width="${sw}" stroke-linejoin="round">${buildSpans(false)}</text></g>`;
                } else if (align === 'outside') {
                    const pad = sw + 6;
                    defs.push(`<mask id="tm${i}" maskUnits="userSpaceOnUse" x="${-pad}" y="${-pad}" width="${el.w + pad * 2}" height="${el.h + pad * 2}">`
                        + `<rect x="${-pad}" y="${-pad}" width="${el.w + pad * 2}" height="${el.h + pad * 2}" fill="#fff"/>`
                        + `<text font-family="${xmlEscape(t.fontFamily)}" font-size="${t.fontSize}" font-weight="${t.fontWeight}" letter-spacing="${t.letterSpacing}" dominant-baseline="text-before-edge" fill="#000">${buildSpans(true, '#000')}</text></mask>`);
                    inner = `${head}${fill}>${buildSpans(false)}</text>`
                        + `<g mask="url(#tm${i})">${head} fill="none" stroke="${strokeRef}" stroke-width="${sw}" stroke-linejoin="round">${buildSpans(false)}</text></g>`;
                } else {
                    inner = `${head}${fill} stroke="${strokeRef}" stroke-width="${sw}" stroke-linejoin="round">${buildSpans(false)}</text>`;
                }
            }
        } else if (el.type === 'line') {
            const ln = el.line!, y = h / 2;
            // 线条渐变：写入 <defs>，描边用 url(#…) 引用
            const sg = el.stroke && el.stroke.gradient ? el.stroke.gradient : null;
            let linePaint = ln.color;
            if (sg) {
                defs.push(strokeDefMarkup('lg' + i, sg));
                linePaint = `url(#lg${i})`;
            }
            const capsMarkup = lineCapsMarkup(ln, el.w, h, lineCapPaint(ln, sg, 'start'), lineCapPaint(ln, sg, 'end'));
            if (ln.style === 'wavy') {
                const { amp, period } = wavyGeom(ln);
                const spec = wavyDashSpec(ln);
                let d = `M 0 ${round2(y)}`;
                for (let x = 0; x < el.w; x += period / 2) {
                    d += ` Q ${round2(x + period / 4)} ${round2(y + (Math.floor(x / (period / 2)) % 2 ? amp : -amp))} ${round2(x + period / 2)} ${round2(y)}`;
                }
                const dash = spec ? ` stroke-dasharray="${spec.dash}" stroke-dashoffset="${spec.offset}"` : '';
                const cap = ln.dash === 'dashed' ? 'butt' : (ln.lineCap || 'round');
                // 与编辑器/PNG 一致：波形超出元素宽度的部分裁掉
                defs.push(`<clipPath id="lc${i}"><rect x="0" y="0" width="${el.w}" height="${h}"/></clipPath>`);
                inner = `<g clip-path="url(#lc${i})"><path d="${d}" fill="none" stroke="${linePaint}" stroke-width="${ln.width}" stroke-linecap="${cap}"${dash}/></g>${capsMarkup}`;
            } else {
                const dash = ln.style === 'dashed' ? ' stroke-dasharray="10 6"' : ln.style === 'dotted' ? ' stroke-dasharray="2 4"' : '';
                // 与画布 CSS / PNG 导出一致：round 端帽多伸出半个线宽，线身中心需再内缩 ln.width/2
                const capMode = ln.lineCap || 'round';
                const capExt = capMode === 'round' ? ln.width / 2 : 0;
                const x0 = capShaftInset(ln.startCap, ln) + capExt;
                const x1 = Math.max(x0, el.w - capShaftInset(ln.endCap, ln) - capExt);
                inner = `<line x1="${round2(x0)}" y1="${y}" x2="${round2(x1)}" y2="${y}" stroke="${linePaint}" stroke-width="${ln.width}" stroke-linecap="${capMode}"${dash}/>${capsMarkup}`;
            }
        } else if (el.type === 'curve') {
            const ln = el.line!;
            const dash = ln.style === 'dashed' ? ` stroke-dasharray="${ln.width * 3} ${ln.width * 2}"`
                : ln.style === 'dotted' ? ` stroke-dasharray="0.1 ${ln.width * 1.8}"` : '';
            const fd = curveFillOn(el) ? fillDefs('g' + i, el.fill) : null;
            if (fd && fd.def) defs.push(fd.def);
            let strokeRef = ln.color;
            if (curveStrokeOn(el) && el.stroke.gradient) {
                defs.push(strokeDefMarkup('cs' + i, el.stroke.gradient));
                strokeRef = `url(#cs${i})`;
            }
            const linecap = el.curve?.closed || el.curve?.lineCap === 'round' ? 'round' : 'butt';
            const sg = curveStrokeOn(el) ? el.stroke?.gradient : null;
            const capsMarkup = el.curve && !el.curve.closed
                ? curveCapsMarkup(ln, el.curve, el.w, el.h, lineCapPaint(ln, sg, 'start'), lineCapPaint(ln, sg, 'end'))
                : '';
            const d = curvePathD(el.curve, el.w, el.h);
            const imgURL = el.curve?.closed && el.image && state.assets[el.image.assetId]
                ? (el.svgEditable ? state.assets[el.image.originalAssetId] : state.assets[el.image.assetId])
                : null;
            let imageMarkup = '';
            if (imgURL) {
                const fit = imageFitOf(el.image!);
                const par = fit === 'fill' ? 'none' : fit === 'cover' ? 'xMidYMid slice' : 'xMidYMid meet';
                const cid = 'cim' + i;
                defs.push(`<clipPath id="${cid}" clipPathUnits="userSpaceOnUse"><path d="${d}" fill-rule="${el.curve?.fillRule || (el.curve?.subpaths?.length ? 'evenodd' : 'nonzero')}"/></clipPath>`);
                imageMarkup = `<image x="0" y="0" width="${el.w}" height="${el.h}" preserveAspectRatio="${par}" clip-path="url(#${cid})" href="${xmlEscape(svgAssetURL(el, imgURL))}"/>`;
            }
            inner = `${imageMarkup}<path d="${d}" fill="${imgURL ? 'none' : (fd ? fd.ref : 'none')}" fill-rule="${el.curve?.fillRule || (el.curve?.subpaths?.length ? 'evenodd' : 'nonzero')}" stroke="${strokeRef}" stroke-width="${curveStrokeOn(el) ? ln.width : 0}" stroke-linecap="${linecap}" stroke-linejoin="round"${dash}/>${capsMarkup}`;
        } else if (el.image && state.assets[el.image.assetId]) {
            const source = el.svgEditable ? state.assets[el.image.originalAssetId] : state.assets[el.image.assetId];
            const fit = imageFitOf(el.image);
            const par = fit === 'fill' ? 'none' : fit === 'cover' ? 'xMidYMid slice' : 'xMidYMid meet';
            inner = `<image x="0" y="0" width="${el.w}" height="${el.h}" preserveAspectRatio="${par}" href="${xmlEscape(svgAssetURL(el, source))}"/>`;
        } else {
            const f = fillDefs('g' + i, el.fill);
            defs.push(f.def);
            let strokeRef = el.stroke.color;
            if (el.stroke.gradient) {
                defs.push(strokeDefMarkup('s' + i, el.stroke.gradient));
                strokeRef = `url(#s${i})`;
            }
            inner = shapeSVG(el, f.ref, strokeRef, i, defs);
            // 轮廓逆光：开口月牙弧光遮罩（白色可见 / 黑色隐藏，内建高斯柔化避免硬切弧边）
            const arcPaths = lightArcMaskPaths(el, el.w, h);
            if (arcPaths) {
                const aid = 'arc' + i;
                defs.push(`<filter id="arcf${i}" x="-50%" y="-50%" width="200%" height="200%">`
                    + `<feGaussianBlur stdDeviation="${arcPaths.blur}"/></filter>`);
                defs.push(`<mask id="${aid}" maskUnits="userSpaceOnUse" x="0" y="0" width="${el.w}" height="${h}">`
                    + `<rect x="0" y="0" width="${el.w}" height="${h}" fill="black"/>`
                    + `<path d="${arcPaths.d}" fill="white" filter="url(#arcf${i})"/></mask>`);
                inner = `<g mask="url(#${aid})">${inner}</g>`;
            }
        }
        let maskAttr = '';
        if (el.maskAssetId && state.assets[el.maskAssetId]) {
            const mid = 'm' + i;
            masks.push(`<mask id="${mid}"><image x="0" y="0" width="${el.w}" height="${el.h}" href="${state.assets[el.maskAssetId]}"/></mask>`);
            maskAttr = ` mask="url(#${mid})"`;
        }
        // 剪切蒙版：轮廓位于元素本地坐标，随外层 transform 一起变换
        const clipMask = el.clipId ? els.find(e => e.id === el.clipId) : null;
        if (clipMask) {
            const d = clipPathD(clipPointsForTarget(el, clipMask, h));
            if (d) {
                defs.push(`<clipPath id="cp${i}" clipPathUnits="userSpaceOnUse"><path d="${d}"/></clipPath>`);
                inner = `<g clip-path="url(#cp${i})">${inner}</g>`;
            }
        }
        // 统一透明度蒙版：填充、图片、曲线与描边一并渐隐，保留原填充渐变方向；与月牙遮罩 / 剪切蒙版分层嵌套取交集
        if (el.transparency && supportsTransparency(el)) {
            const t = el.transparency;
            const stopXml = transparencyMaskStops(t, '#ffffff').map(s => {
                const sa = Math.round(Math.max(0, Math.min(1, finite(s.alpha, 1))) * 10000) / 10000;
                return `<stop offset="${round2(s.pos)}%" stop-color="#ffffff"${sa < 1 ? ` stop-opacity="${sa}"` : ''}/>`;
            }).join('');
            if (t.mode === 'radial') {
                defs.push(`<radialGradient id="tmg${i}" gradientUnits="userSpaceOnUse" cx="${round2(el.w * t.posX / 100)}" cy="${round2(h * t.posY / 100)}" r="${round2(Math.max(el.w, h) * 0.75)}">${stopXml}</radialGradient>`);
            } else {
                const rad = t.angle * Math.PI / 180, sin = Math.sin(rad), cos = Math.cos(rad);
                const len = Math.max(1e-6, (Math.abs(el.w * sin) + Math.abs(h * cos)) / 2);
                const cx = el.w / 2, cy = h / 2, dx = sin * len, dy = -cos * len;
                defs.push(`<linearGradient id="tmg${i}" gradientUnits="userSpaceOnUse" x1="${round2(cx - dx)}" y1="${round2(cy - dy)}" x2="${round2(cx + dx)}" y2="${round2(cy + dy)}">${stopXml}</linearGradient>`);
            }
            const mp = Math.ceil((el.stroke && el.type !== 'line' ? Math.min(el.stroke.width, 60) : 0) + 8);
            const mw = round2(el.w + mp * 2), mh = round2(h + mp * 2);
            defs.push(`<mask id="tmask${i}" maskUnits="userSpaceOnUse" x="${-mp}" y="${-mp}" width="${mw}" height="${mh}" style="mask-type:alpha"><rect x="${-mp}" y="${-mp}" width="${mw}" height="${mh}" fill="url(#tmg${i})"/></mask>`);
            inner = `<g mask="url(#tmask${i})">${inner}</g>`;
        }
        body.push(`<g transform="${transform}"${opacity}${blend}${filter}${maskAttr}>${inner}</g>`);
    });
    return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${b.w}" height="${b.h}" viewBox="0 0 ${b.w} ${b.h}"><defs>${defs.join('')}${masks.join('')}</defs>${body.join('')}</svg>`;
}
