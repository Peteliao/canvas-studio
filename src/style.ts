/* 样式计算：填充 CSS、描边/投影滤镜、波浪线几何 */
import { HEX_RE, SVG_NS, STROKE_SVG_TYPES } from './constants';
import { shapePoints } from './shapes';
import type { CanvasElement, Curve, Fill, FillMode, GradientStop, LineSpec, StrokeAlign, StrokeGradient, Point } from './types';
import { clamp, finite, round2 } from './utils';
import { mixHex } from './color-utils';
export { mixHex } from './color-utils';
export function effectTintColors(base: string, light: number): { start: string; end: string } {
    return { start: mixHex(base, '#ffffff', light), end: mixHex(base, '#000000', 0.1) };
}
/** 透明特效元素换色：以主色重算渐变高光/暗部，保留模式与透明度 */
export function applyEffectTint(el: CanvasElement, base: string): boolean {
    if (typeof el.effectTint !== 'number' || !HEX_RE.test(base)) return false;
    el.fill.enabled = true;
    el.fill.color = base;
    if (el.fill.mode !== 'solid') {
        const c = effectTintColors(base, el.effectTint);
        el.fill.start = c.start;
        el.fill.end = c.end;
        el.fill.stops = [{ color: c.start, pos: 0 }, { color: c.end, pos: 100 }];
    }
    return true;
}
export function hexToRgba(hex: string, alpha: number): string {
    if (!HEX_RE.test(hex)) return hex;
    if (alpha >= 1) return hex;
    const n = parseInt(hex.slice(1), 16);
    return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}
/** 渐变全部色标；旧数据没有 stops 时回退首尾两色 */
export function fillStops(f: Fill): GradientStop[] {
    return f.stops && f.stops.length >= 2 ? f.stops : [{ color: f.start, pos: 0 }, { color: f.end, pos: 100 }];
}
function cssStopList(stops: GradientStop[], alpha: number): string {
    return stops.map(s => `${hexToRgba(s.color, clamp(alpha * finite(s.alpha, 1), 0, 1))} ${round2(s.pos)}%`).join(', ');
}
/** 按位置采样渐变色标（颜色与 alpha 线性插值） */
export function sampleGradientStop(stops: GradientStop[], pos: number): GradientStop {
    const sorted = stops.slice().sort((a, b) => a.pos - b.pos);
    if (!sorted.length) return { color: '#000000', pos, alpha: 1 };
    if (pos <= sorted[0].pos) return { ...sorted[0], pos };
    for (let i = 1; i < sorted.length; i++) {
        const a = sorted[i - 1], b = sorted[i];
        if (pos <= b.pos) {
            const span = b.pos - a.pos;
            const t = span <= 0 ? 1 : (pos - a.pos) / span;
            return {
                color: mixHex(a.color, b.color, t),
                pos,
                alpha: finite(a.alpha, 1) + (finite(b.alpha, 1) - finite(a.alpha, 1)) * t
            };
        }
    }
    return { ...sorted[sorted.length - 1], pos };
}
/** 在 0–100% 范围采样渐变，用于 Canvas/SVG 无法直接接收范围外色标时 */
export function clampGradientStops(stops: GradientStop[], lo = 0, hi = 100): GradientStop[] {
    const sorted = stops.slice().sort((a, b) => a.pos - b.pos);
    const out: GradientStop[] = [sampleGradientStop(sorted, lo)];
    sorted.forEach(s => { if (s.pos > lo + 0.001 && s.pos < hi - 0.001) out.push({ ...s }); });
    out.push(sampleGradientStop(sorted, hi));
    return out.filter((s, i) => i === 0 || Math.abs(s.pos - out[i - 1].pos) > 0.001
        || s.color !== out[i - 1].color || finite(s.alpha, 1) !== finite(out[i - 1].alpha, 1));
}
export function fillToCSS(f: Fill): string {
    if (!f.enabled) return 'transparent';
    const a = clamp(finite(f.alpha, 1), 0, 1);
    if (f.mode === 'linear') return `linear-gradient(${f.angle}deg, ${cssStopList(fillStops(f), a)})`;
    if (f.mode === 'radial') {
        const size = f.radialSizeX && f.radialSizeY ? `${round2(f.radialSizeX)}% ${round2(f.radialSizeY)}% ` : '';
        return `radial-gradient(${size}at ${round2(f.posX)}% ${round2(f.posY)}%, ${cssStopList(fillStops(f), a)})`;
    }
    if (f.mode === 'conic') return `conic-gradient(from ${f.angle}deg at ${f.posX}% ${f.posY}%, ${cssStopList(fillStops(f), a)})`;
    return hexToRgba(f.color, a);
}
/** 画布导出的渐变对象：与 fillToCSS 同一套角度/中心/色标 */
export function canvasGradient(ctx: CanvasRenderingContext2D, mode: FillMode, angle: number, posX: number, posY: number,
    stops: GradientStop[], alpha: number, w: number, h: number,
    radialSizeX?: number, radialSizeY?: number): CanvasGradient | null {
    const a = clamp(finite(alpha, 1), 0, 1);
    const add = (g: CanvasGradient): CanvasGradient => {
        clampGradientStops(stops).forEach(s => g.addColorStop(clamp(s.pos, 0, 100) / 100, hexToRgba(s.color, clamp(a * finite(s.alpha, 1), 0, 1))));
        return g;
    };
    if (mode === 'linear') {
        const rad = angle * Math.PI / 180;
        const cx = w / 2, cy = h / 2;
        const len = (Math.abs(w * Math.sin(rad)) + Math.abs(h * Math.cos(rad))) / 2;
        const dx = Math.sin(rad) * len, dy = -Math.cos(rad) * len;
        return add(ctx.createLinearGradient(cx - dx, cy - dy, cx + dx, cy + dy));
    }
    if (mode === 'radial') {
        const cx = w * posX / 100, cy = h * posY / 100;
        if (radialSizeX && radialSizeY && typeof document !== 'undefined') {
            // 显式椭圆半径：在离屏画布按椭圆缩放绘制后作为图案返回，与 CSS radial-gradient(rx% ry% at …) 一致
            const off = document.createElement('canvas');
            off.width = Math.max(1, Math.ceil(w)); off.height = Math.max(1, Math.ceil(h));
            const octx = off.getContext('2d');
            if (octx) {
                const rx = w * radialSizeX / 100, ry = h * radialSizeY / 100;
                octx.save();
                octx.translate(cx, cy);
                octx.scale(rx, ry);
                const g = add(octx.createRadialGradient(0, 0, 0, 0, 0, 1));
                octx.fillStyle = g;
                octx.fillRect(-cx / rx, -cy / ry, w / rx, h / ry);
                octx.restore();
                return ctx.createPattern(off, 'no-repeat') as unknown as CanvasGradient;
            }
        }
        return add(ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(w, h) * 0.75));
    }
    if (mode === 'conic' && typeof ctx.createConicGradient === 'function') {
        return add(ctx.createConicGradient(angle * Math.PI / 180, w * posX / 100, h * posY / 100));
    }
    return null;
}
/** SVG <defs> 渐变（圆锥渐变以对角线性渐变近似，与现有导出策略一致） */
export function gradientDefMarkup(id: string, mode: FillMode, angle: number, posX: number, posY: number,
    stops: GradientStop[], alpha = 1, radialSizeX?: number, radialSizeY?: number): string {
    const list = clampGradientStops(stops).map(s => {
        const sa = clamp(alpha * finite(s.alpha, 1), 0, 1);
        return `<stop offset="${round2(clamp(s.pos, 0, 100))}%" stop-color="${s.color}"${sa < 1 ? ` stop-opacity="${round2(sa)}"` : ''}/>`;
    }).join('');
    if (mode === 'linear') {
        const rad = angle * Math.PI / 180, dx = Math.sin(rad) * 50, dy = -Math.cos(rad) * 50;
        return `<linearGradient id="${id}" x1="${round2(50 - dx)}%" y1="${round2(50 - dy)}%" x2="${round2(50 + dx)}%" y2="${round2(50 + dy)}%">${list}</linearGradient>`;
    }
    if (mode === 'radial') {
        if (radialSizeX && radialSizeY) {
            const cx = posX / 100, cy = posY / 100, r = radialSizeX / 100;
            const tf = `translate(${round2(cx)} ${round2(cy)}) scale(1 ${round2(radialSizeY / radialSizeX)}) translate(${round2(-cx)} ${round2(-cy)})`;
            return `<radialGradient id="${id}" cx="${round2(cx)}" cy="${round2(cy)}" r="${round2(r)}" gradientTransform="${tf}">${list}</radialGradient>`;
        }
        return `<radialGradient id="${id}" cx="${round2(posX)}%" cy="${round2(posY)}%" r="75%">${list}</radialGradient>`;
    }
    return `<linearGradient id="${id}" x1="0%" y1="0%" x2="100%" y2="100%">${list}</linearGradient>`;
}
export function strokeDefMarkup(id: string, g: StrokeGradient): string {
    return gradientDefMarkup(id, g.mode, g.angle, g.posX, g.posY, g.stops, 1);
}
/** 描边：常规形状用 SVG 轮廓叠加（支持虚线），boolean 用多重 drop-shadow 贴合遮罩；投影基于 alpha。
 *  文本不使用描边扩散（描边走独立画布）；flipActive=false 表示内容层此刻未做镜像变换（如文本编辑中） */
export function shapeFilter(el: CanvasElement, flipActive = true): string {
    const parts: string[] = [];
    const st = el.stroke;
    if (el.type !== 'text' && st && st.width > 0 && !STROKE_SVG_TYPES.includes(el.type)) {
        const w = Math.min(st.width, 12);
        const offsets: [number, number][] = [[w, 0], [-w, 0], [0, w], [0, -w]];
        if (w > 2) offsets.push([w * .7, w * .7], [-w * .7, w * .7], [w * .7, -w * .7], [-w * .7, -w * .7]);
        // 投影滤镜只能用纯色：渐变描边取中间色标近似（SVG 轮廓类型不受影响）
        const paint = st.gradient ? st.gradient.stops[Math.floor(st.gradient.stops.length / 2)].color : st.color;
        offsets.forEach(([x, y]) => parts.push(`drop-shadow(${round2(x)}px ${round2(y)}px 0 ${paint})`));
    }
    const sh = el.shadow;
    if (sh && sh.enabled) {
        // 导出时阴影偏移不受变换矩阵影响；内容层翻转会连滤镜一起镜像，这里取反保持方向一致
        const sx = flipActive && el.flipX ? -1 : 1, sy = flipActive && el.flipY ? -1 : 1;
        const ox = (sh.type === 'glow' ? 0 : sh.x) * sx, oy = (sh.type === 'glow' ? 0 : sh.y) * sy;
        parts.push(`drop-shadow(${round2(ox)}px ${round2(oy)}px ${sh.blur}px ${hexToRgba(sh.color, sh.opacity)})`);
    }
    return parts.join(' ');
}
/** 生成描边 SVG 叠加层的内部标记（像素坐标，支持居外 / 居中 / 居内对齐） */
export function strokeOverlayMarkup(el: CanvasElement, w: number, h: number): string {
    const st = el.stroke;
    if (!st || st.width <= 0 || !STROKE_SVG_TYPES.includes(el.type) || el.svgEditable) return '';
    const align = st.align || 'center';
    const dash = st.style === 'dashed' ? ` stroke-dasharray="${st.width * 3} ${st.width * 2}"`
        : st.style === 'dotted' ? ` stroke-dasharray="0.1 ${st.width * 1.8}" stroke-linecap="round"` : '';
    let defs = '', paint = st.color;
    if (st.gradient) {
        const id = 'stg_' + el.id;
        defs = strokeDefMarkup(id, st.gradient);
        paint = `url(#${id})`;
    }
    const effW = align === 'center' ? st.width : st.width * 2;
    const strokeAttrs = `fill="none" stroke="${paint}" stroke-width="${effW}"${dash}`;
    const shape = (fill: string, extra = ''): string => {
        const pts = shapePoints(el);
        if (pts) return `<polygon points="${pts.map(([x, y]) => `${round2(x * w / 100)},${round2(y * h / 100)}`).join(' ')}" fill="${fill}"${extra}/>`;
        if (el.type === 'circle') return `<ellipse cx="${w / 2}" cy="${h / 2}" rx="${w / 2}" ry="${h / 2}" fill="${fill}"${extra}/>`;
        const rx = Math.min(el.borderRadius, w / 2, h / 2);
        return `<rect x="0" y="0" width="${w}" height="${h}" rx="${rx}" fill="${fill}"${extra}/>`;
    };
    if (align === 'center') {
        return `<defs>${defs}</defs>${shape('none', ' ' + strokeAttrs)}`;
    }
    const pad = st.width * 2 + 4;
    if (align === 'inside') {
        defs += `<clipPath id="stc_${el.id}" clipPathUnits="userSpaceOnUse">${shape('#000')}</clipPath>`;
    } else {
        defs += `<mask id="stm_${el.id}" maskUnits="userSpaceOnUse" x="${round2(-pad)}" y="${round2(-pad)}" width="${round2(w + pad * 2)}" height="${round2(h + pad * 2)}">`
            + `<rect x="${round2(-pad)}" y="${round2(-pad)}" width="${round2(w + pad * 2)}" height="${round2(h + pad * 2)}" fill="#fff"/>`
            + shape('#000') + `</mask>`;
    }
    const clip = align === 'inside' ? ` clip-path="url(#stc_${el.id})"` : ` mask="url(#stm_${el.id})"`;
    return `<defs>${defs}</defs><g${clip}>${shape('none', ' ' + strokeAttrs + ' stroke-linejoin="round"')}</g>`;
}

/** 缩放时的视觉样式倍率：k = sqrt((newW / oldW) * (newH / oldH))，等比时 k 即该比例 */
export function visualStrokeScale(sx: number, sy: number): number {
    const ax = Number.isFinite(sx) && sx > 0 ? sx : 1;
    const ay = Number.isFinite(sy) && sy > 0 ? sy : 1;
    return Math.sqrt(Math.max(1e-4, ax * ay));
}

/** 缩放前记录的描边/线宽/波浪振幅/圆角基准 */
export interface VisualStyleBase {
    strokeWidth: number;
    lineWidth: number;
    wavyAmp: number;
    borderRadius: number;
}

/** 快照元素的视觉样式基准，供后续逐帧按比例还原（避免累乘漂移） */
export function captureVisualStyle(el: CanvasElement): VisualStyleBase {
    return {
        strokeWidth: el.stroke ? el.stroke.width : 0,
        lineWidth: el.line ? el.line.width : 0,
        wavyAmp: el.line ? (el.line.wavyAmp || 0) : 0,
        borderRadius: el.borderRadius || 0
    };
}

/** 描边、线宽与圆角随元素框同步缩放，避免矢量码等比缩小时定位环相对变粗 */
export function scaleVisualStyle(el: CanvasElement, base: VisualStyleBase, scale: number): void {
    const s = Number.isFinite(scale) && scale > 0 ? scale : 1;
    if (el.stroke && base.strokeWidth > 0) el.stroke.width = round2(Math.max(0.1, base.strokeWidth * s));
    if (el.line && base.lineWidth > 0) el.line.width = round2(Math.max(0.1, base.lineWidth * s));
    if (el.line && base.wavyAmp > 0) el.line.wavyAmp = round2(Math.max(0.1, base.wavyAmp * s));
    if (base.borderRadius > 0) el.borderRadius = round2(base.borderRadius * s);
}
/** 试穿高亮的几何边界：深底 + 白底 + 蓝虚线三层「行进蚂蚁」虚线。
 *  线宽与节距按缩放折算回屏幕空间（恒定约 2px 蓝线 / 4.4px 外框），
 *  在深色描边、浅色填充与深色主题上都能一眼看清描边落在轮廓内 / 中 / 外 */
export function boundaryMarkup(el: CanvasElement, w: number, h: number, zoom = 1): string {
    const z = clamp(finite(zoom, 1), 0.05, 16);
    const u = 1 / z;
    const dash = ` stroke-dasharray="${round2(7 * u)} ${round2(5 * u)}"`;
    const pts = shapePoints(el);
    const draw = (stroke: string, width: number): string => {
        const attrs = ` fill="none" stroke="${stroke}" stroke-width="${round2(width)}"${dash}`;
        if (pts) return `<polygon points="${pts.map(([x, y]) => `${round2(x * w / 100)},${round2(y * h / 100)}`).join(' ')}"${attrs}/>`;
        if (el.type === 'circle') return `<ellipse cx="${round2(w / 2)}" cy="${round2(h / 2)}" rx="${round2(w / 2)}" ry="${round2(h / 2)}"${attrs}/>`;
        const rx = Math.min(el.borderRadius, w / 2, h / 2);
        return `<rect x="0" y="0" width="${w}" height="${h}" rx="${round2(rx)}"${attrs}/>`;
    };
    return draw('#10203f', 4.4 * u) + draw('#ffffff', 3.1 * u) + draw('#2f6bff', 2.1 * u);
}
/** 描边对齐高亮：按与真实描边相同的裁切规则画出「描边落点」色带，
 *  三种模式呈现为边界外 / 骑跨边界 / 边界内的可见色块；细描边或零描边也保证屏幕最小可见宽度 */
export function alignZoneMarkup(el: CanvasElement, align: StrokeAlign, w: number, h: number, zoom = 1): string {
    const z = clamp(finite(zoom, 1), 0.05, 16);
    const sw = el.stroke ? Math.max(0, finite(el.stroke.width, 0)) : 0;
    const band = Math.max(sw * z, 7) / z;
    const pts = shapePoints(el);
    const geom = (attrs: string): string => {
        if (pts) return `<polygon points="${pts.map(([x, y]) => `${round2(x * w / 100)},${round2(y * h / 100)}`).join(' ')}" ${attrs}/>`;
        if (el.type === 'circle') return `<ellipse cx="${round2(w / 2)}" cy="${round2(h / 2)}" rx="${round2(w / 2)}" ry="${round2(h / 2)}" ${attrs}/>`;
        const rx = Math.min(el.borderRadius, w / 2, h / 2);
        return `<rect x="0" y="0" width="${w}" height="${h}" rx="${round2(rx)}" ${attrs}/>`;
    };
    const line = geom(`class="ab-zone-line" fill="none" stroke-width="${round2(align === 'center' ? band : band * 2)}" stroke-linejoin="round"`);
    if (align === 'center') return `<g class="ab-zone">${line}</g>`;
    const pad = band * 2 + 8 / z;
    const defs = align === 'inside'
        ? `<clipPath id="abz_${el.id}" clipPathUnits="userSpaceOnUse">${geom('fill="#000"')}</clipPath>`
        : `<mask id="abz_${el.id}" maskUnits="userSpaceOnUse" x="${round2(-pad)}" y="${round2(-pad)}" width="${round2(w + pad * 2)}" height="${round2(h + pad * 2)}">`
            + `<rect x="${round2(-pad)}" y="${round2(-pad)}" width="${round2(w + pad * 2)}" height="${round2(h + pad * 2)}" fill="#fff"/>`
            + geom('fill="#000"') + `</mask>`;
    const clip = align === 'inside' ? ` clip-path="url(#abz_${el.id})"` : ` mask="url(#abz_${el.id})"`;
    return `<defs>${defs}</defs><g class="ab-zone"${clip}>${line}</g>`;
}
export function wavyGeom(line: LineSpec): { amp: number; period: number } {
    const amp = line.width * 0.5 + line.wavyAmp * 1.5;
    const base = Math.max(line.width * 2 + 10, 45 - line.wavyAmp * 1.5);
    const period = base / clamp(finite(line.wavyFreq, 1), 0.5, 3);
    return { amp, period };
}
/** 一个波浪周期（两段二次贝塞尔）的弧长，采样计算 */
export function wavyPeriodLength(period: number, amp: number): number {
    let len = 0;
    const quad = (p0: [number, number], p1: [number, number], p2: [number, number]): void => {
        let px = p0[0], py = p0[1];
        for (let i = 1; i <= 32; i++) {
            const t = i / 32, u = 1 - t;
            const x = u * u * p0[0] + 2 * u * t * p1[0] + t * t * p2[0];
            const y = u * u * p0[1] + 2 * u * t * p1[1] + t * t * p2[1];
            len += Math.hypot(x - px, y - py);
            px = x; py = y;
        }
    };
    quad([0, 0], [period / 4, -amp], [period / 2, 0]);
    quad([period / 2, 0], [period * 3 / 4, amp], [period, 0]);
    return len;
}
/** 波浪线的虚线/点线规格：每周期整数个循环保证 repeat-x 瓦片无缝；
 *  点线再偏移半周期，让圆点远离瓦片接缝，避免圆头帽被裁切 */
export function wavyDashSpec(line: LineSpec): { dash: string; offset: number } | null {
    if (line.style !== 'wavy' || !line.dash || line.dash === 'solid') return null;
    const { amp, period } = wavyGeom(line);
    const L = wavyPeriodLength(period, amp);
    if (line.dash === 'dashed') return { dash: `${round2(L / 8)} ${round2(L / 8)}`, offset: 0 };
    const n = Math.max(4, Math.floor(L / (0.1 + line.width * 1.2 + 0.5)));
    const gap = round2(L / n - 0.1);
    return { dash: `0.1 ${gap}`, offset: round2((0.1 + gap) / 2) };
}
/** 描边渐变 → 填充对象：线条复用填充的 CSS / 画布 / SVG 渐变管线 */
export function gradientToFill(g: StrokeGradient, fallback: string): Fill {
    const stops = g.stops && g.stops.length >= 2 ? g.stops : [{ color: fallback, pos: 0 }, { color: fallback, pos: 100 }];
    return {
        enabled: true,
        mode: g.mode,
        color: stops[0].color,
        start: stops[0].color,
        end: stops[stops.length - 1].color,
        stops,
        angle: g.angle,
        posX: g.posX,
        posY: g.posY,
        alpha: 1
    };
}
/** 渐变线条的虚线遮罩（按线宽换算节距，与画布 / SVG 导出的虚线密度对应） */
export function lineDashMask(line: LineSpec): string {
    const w = Math.max(1, line.width);
    return `repeating-linear-gradient(to right, #000 0 ${round2(w * 3)}px, transparent ${round2(w * 3)}px ${round2(w * 5)}px)`;
}
/** 渐变线条的点线遮罩：圆点尺寸与间距随线宽变化 */
export function lineDotMask(line: LineSpec): { image: string; size: string } {
    const w = Math.max(1, line.width);
    const r = round2(w / 2);
    return {
        image: `radial-gradient(circle at 50% 50%, #000 ${r}px, transparent ${r}px)`,
        size: `${round2(w * 2.2)}px 100%`
    };
}
/** 波浪线渐变：整条线渲染成一张 SVG（渐变沿整条线铺开，避免平铺重复） */
export function wavyGradientDataURI(line: LineSpec, g: StrokeGradient, w: number, h: number): string {
    const stroke = line.width;
    const { amp, period } = wavyGeom(line);
    const cy = h / 2;
    let d = `M 0 ${round2(cy)}`;
    for (let x = 0; x < w; x += period / 2) {
        d += ` Q ${round2(x + period / 4)} ${round2(cy + (Math.floor(x / (period / 2)) % 2 ? amp : -amp))} ${round2(x + period / 2)} ${round2(cy)}`;
    }
    const spec = wavyDashSpec(line);
    const dash = spec ? ` stroke-dasharray="${spec.dash}" stroke-dashoffset="${spec.offset}"` : '';
    const cap = line.dash === 'dashed' ? 'butt' : (line.lineCap || 'round');
    const svg = `<svg xmlns="${SVG_NS}" width="${round2(Math.max(1, w))}" height="${round2(Math.max(1, h))}">`
        + `<defs>${strokeDefMarkup('lwg', g)}</defs>`
        + `<path d="${d}" fill="none" stroke="url(#lwg)" stroke-width="${stroke}" stroke-linecap="${cap}"${dash}/>`
        + '</svg>';
    return 'data:image/svg+xml,' + encodeURIComponent(svg);
}
export function wavyDataURI(line: LineSpec): string {
    const stroke = line.width;
    const { amp, period } = wavyGeom(line);
    const h = Math.max(stroke * 4, amp * 2 + stroke * 2);
    const cy = h / 2;
    const spec = wavyDashSpec(line);
    const cap = line.dash === 'dashed' ? 'butt' : (line.lineCap || 'round');
    const dash = spec ? ` stroke-dasharray="${spec.dash}" stroke-dashoffset="${spec.offset}"` : '';
    const svg = `<svg xmlns="${SVG_NS}" width="${period}" height="${h}"><path d="M 0 ${cy} Q ${period / 4} ${cy - amp}, ${period / 2} ${cy} T ${period} ${cy}" fill="none" stroke="${line.color}" stroke-width="${stroke}" stroke-linecap="${cap}"${dash}/></svg>`;
    return 'data:image/svg+xml,' + encodeURIComponent(svg);
}
export function lineHeightFor(el: CanvasElement): number {
    if (el.type !== 'line') return el.h;
    const ln = el.line!;
    return ln.style === 'wavy'
        ? Math.max(ln.width * 4, (ln.width * 0.5 + ln.wavyAmp * 1.5) * 2 + ln.width * 2)
        : Math.max(1, ln.width);
}

/** 画布背景偏暗时新插入线条默认用浅色，避免深底上的黑线看不见（参考 lighting.ts 的亮度公式） */
export function defaultLineColor(bg: Fill): string {
    const hex = bg.mode === 'solid' ? bg.color
        : (bg.stops && bg.stops.length ? bg.stops[Math.floor(bg.stops.length / 2)].color : bg.color);
    const m = /^#([0-9a-f]{6})$/i.exec(hex || '');
    if (!m) return '#000000';
    const n = parseInt(m[1], 16);
    const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
    return (0.2126 * r + 0.7152 * g + 0.0722 * b) < 0.45 ? '#e2e8f0' : '#000000';
}

/** 开放曲线首尾锚点的切线角（度）：优先用出/入控制柄，退化时取相邻锚点方向。
 *  返回起点 / 终点在元素本地像素坐标下的位置与朝向（指向路径外侧的切线方向）。 */
export function curveEndTangents(c: Curve, w: number, h: number): {
    start: { x: number; y: number; angle: number } | null;
    end: { x: number; y: number; angle: number } | null;
} {
    const n = c.nodes;
    if (!n || n.length < 2 || c.closed) return { start: null, end: null };
    const first = n[0], last = n[n.length - 1];
    const p = (x: number, y: number): Point => ({ x: x * w, y: y * h });
    const s = p(first.x, first.y), e = p(last.x, last.y);
    // 起点切线：从出柄指向锚点（即沿路径外侧方向）
    let sdx = (first.x - first.ox) * w, sdy = (first.y - first.oy) * h;
    if (Math.hypot(sdx, sdy) < 1e-4) {
        sdx = s.x - p(n[1].x, n[1].y).x;
        sdy = s.y - p(n[1].x, n[1].y).y;
    }
    // 终点切线：从入柄指向锚点（沿路径前进方向的外侧）
    let edx = (last.x - last.ix) * w, edy = (last.y - last.iy) * h;
    if (Math.hypot(edx, edy) < 1e-4) {
        edx = e.x - p(n[n.length - 2].x, n[n.length - 2].y).x;
        edy = e.y - p(n[n.length - 2].x, n[n.length - 2].y).y;
    }
    return {
        start: Math.hypot(sdx, sdy) > 1e-4 ? { x: s.x, y: s.y, angle: Math.atan2(sdy, sdx) * 180 / Math.PI } : null,
        end: Math.hypot(edx, edy) > 1e-4 ? { x: e.x, y: e.y, angle: Math.atan2(edy, edx) * 180 / Math.PI } : null
    };
}