import { state } from './state';
import { shapePoints } from './shapes';
import { finite, round2 } from './utils';
import { curveFillOn, curvePathD, curveStrokeOn } from './model';
import { fillStops, gradientDefMarkup, hexToRgba, lineHeightFor, strokeDefMarkup, wavyDashSpec, wavyGeom } from './style';
import { lightBlurPx } from './light-blur';
import { capShaftInset, lineCapPaint, lineCapsMarkup } from './linecaps';
import { canvasTextWidth, textInkFit, textMeasureCtx } from './render';
import { layoutText } from './exporter';
import { textLineHeight } from './text-baseline';
import type { ExportBounds } from './export-bounds';
import type { CanvasElement, Fill } from './types';
import { svgAssetURL } from './svg-edit';
import { transparencyStops, visualFill, lightArcMaskPaths } from './transparency';
import { clipMaskIdSet, clipPathD, clipPointsForTarget } from './clip-mask';
export { buildPDF, buildPDFDocument } from './pdf-core';
import { imageFitOf } from './image-fit';

function xmlEscape(s: string): string {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

export function fillDefs(id: string, f: Fill): { def: string; ref: string } {
    if (!f.enabled) return { def: '', ref: 'none' };
    if (f.mode === 'solid') return { def: '', ref: hexToRgba(f.color, finite(f.alpha, 1)) };
    const def = gradientDefMarkup(id, f.mode, f.angle, f.posX, f.posY, fillStops(f), finite(f.alpha, 1));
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
    const maskIds = clipMaskIdSet(state.model.elements);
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
        if (el.type === 'text') {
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
            if (el.transparency) {
                const t = el.transparency;
                const stops = transparencyStops(t).map(s => ({ ...s, color: '#ffffff' }));
                defs.push(gradientDefMarkup(`tmg${i}`, t.mode, t.angle, t.posX, t.posY, stops, 1));
                defs.push(`<mask id="txtm${i}" maskUnits="userSpaceOnUse" x="0" y="0" width="${el.w}" height="${el.h}" style="mask-type:alpha"><rect x="0" y="0" width="${el.w}" height="${el.h}" fill="url(#tmg${i})"/></mask>`);
                inner = `<g mask="url(#txtm${i})">${inner}</g>`;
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
                const cap = ln.dash === 'dashed' ? 'butt' : 'round';
                // 与编辑器/PNG 一致：波形超出元素宽度的部分裁掉
                defs.push(`<clipPath id="lc${i}"><rect x="0" y="0" width="${el.w}" height="${h}"/></clipPath>`);
                inner = `<g clip-path="url(#lc${i})"><path d="${d}" fill="none" stroke="${linePaint}" stroke-width="${ln.width}" stroke-linecap="${cap}"${dash}/></g>${capsMarkup}`;
            } else {
                const dash = ln.style === 'dashed' ? ' stroke-dasharray="10 6"' : ln.style === 'dotted' ? ' stroke-dasharray="2 4"' : '';
                const x0 = capShaftInset(ln.startCap, ln);
                const x1 = Math.max(x0, el.w - capShaftInset(ln.endCap, ln));
                inner = `<line x1="${round2(x0)}" y1="${y}" x2="${round2(x1)}" y2="${y}" stroke="${linePaint}" stroke-width="${ln.width}" stroke-linecap="round"${dash}/>${capsMarkup}`;
            }
        } else if (el.type === 'curve') {
            const ln = el.line!;
            const dash = ln.style === 'dashed' ? ` stroke-dasharray="${ln.width * 3} ${ln.width * 2}"`
                : ln.style === 'dotted' ? ` stroke-dasharray="0.1 ${ln.width * 1.8}"` : '';
            const fd = curveFillOn(el) ? fillDefs('g' + i, visualFill(el)) : null;
            if (fd && fd.def) defs.push(fd.def);
            let strokeRef = ln.color;
            if (curveStrokeOn(el) && el.stroke.gradient) {
                defs.push(strokeDefMarkup('cs' + i, el.stroke.gradient));
                strokeRef = `url(#cs${i})`;
            }
            const linecap = el.curve?.closed ? 'round' : 'butt';
            inner = `<path d="${curvePathD(el.curve, el.w, el.h)}" fill="${fd ? fd.ref : 'none'}" fill-rule="${el.curve?.subpaths?.length ? 'evenodd' : 'nonzero'}" stroke="${strokeRef}" stroke-width="${curveStrokeOn(el) ? ln.width : 0}" stroke-linecap="${linecap}" stroke-linejoin="round"${dash}/>`;
        } else if (el.image && state.assets[el.image.assetId]) {
            const source = el.svgEditable ? state.assets[el.image.originalAssetId] : state.assets[el.image.assetId];
            const fit = imageFitOf(el.image);
            const par = fit === 'fill' ? 'none' : fit === 'cover' ? 'xMidYMid slice' : 'xMidYMid meet';
            inner = `<image x="0" y="0" width="${el.w}" height="${el.h}" preserveAspectRatio="${par}" href="${xmlEscape(svgAssetURL(el, source))}"/>`;
        } else {
            const f = fillDefs('g' + i, visualFill(el));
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
        const clipMask = el.clipId ? state.model.elements.find(e => e.id === el.clipId) : null;
        if (clipMask) {
            const d = clipPathD(clipPointsForTarget(el, clipMask, h));
            if (d) {
                defs.push(`<clipPath id="cp${i}" clipPathUnits="userSpaceOnUse"><path d="${d}"/></clipPath>`);
                inner = `<g clip-path="url(#cp${i})">${inner}</g>`;
            }
        }
        body.push(`<g transform="${transform}"${opacity}${blend}${filter}${maskAttr}>${inner}</g>`);
    });
    return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${b.w}" height="${b.h}" viewBox="0 0 ${b.w} ${b.h}"><defs>${defs.join('')}${masks.join('')}</defs>${body.join('')}</svg>`;
}
