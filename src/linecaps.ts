/* 线条端点装饰：颜色、编辑 / SVG 标记与画布绘制 */
import type { LineCapSide, LineCapStyle, LineSpec, StrokeGradient } from './types';
import { sampleGradientStop } from './style';
import { round2 } from './utils';
import { capMetrics, capShape } from './linecap-geometry';
import type { CapMetrics, CapShape } from './linecap-geometry';

export { capInkExtent, capMetrics, capShape, capShaftInset } from './linecap-geometry';
export type { CapMetrics, CapShape } from './linecap-geometry';

/** 渐变线条的端点取首 / 尾色标，纯色线条直接用线色 */
export function lineCapPaint(ln: LineSpec, g: StrokeGradient | null, side: LineCapSide): string {
    if (!g || !g.stops || g.stops.length < 2) return ln.color;
    return sampleGradientStop(g.stops, side === 'start' ? 0 : 100).color;
}

function capAttrs(shape: CapShape, paint: string, m: CapMetrics): string {
    const attrs = [`d="${shape.d}"`];
    attrs.push(shape.fill ? `fill="${paint}"` : 'fill="none"');
    if (shape.stroke) {
        attrs.push(`stroke="${paint}" stroke-width="${round2(m.line)}" stroke-linecap="round" stroke-linejoin="round"`);
    }
    return attrs.join(' ');
}

function capGroup(style: LineCapStyle, side: LineCapSide, ln: LineSpec, x: number, y: number, paint: string): string {
    const m = capMetrics(ln);
    const shape = capShape(style, m);
    if (!shape) return '';
    const scale = side === 'end' ? ' scale(-1 1)' : '';
    return `<g transform="translate(${round2(x)} ${round2(y)})${scale}"><path ${capAttrs(shape, paint, m)}/></g>`;
}

/** 编辑器与 SVG 导出共用：起点 / 终点装饰标记 */
export function lineCapsMarkup(ln: LineSpec, w: number, h: number, startPaint: string, endPaint: string): string {
    const y = h / 2;
    return capGroup(ln.startCap, 'start', ln, 0, y, startPaint)
        + capGroup(ln.endCap, 'end', ln, w, y, endPaint);
}

/** 属性面板与选择弹层的小预览（固定尺寸，不随线宽变化） */
export function capPreviewMarkup(style: LineCapStyle, side: LineCapSide, paint = 'currentColor'): string {
    const x0 = 12, x1 = 52, y = 14;
    const m: CapMetrics = { width: 6, len: 15, half: 7.5, line: 2.2 };
    const shape = capShape(style, m);
    const line = `<line x1="${x0}" y1="${y}" x2="${x1}" y2="${y}" stroke="${paint}" stroke-width="2.2" stroke-linecap="round"/>`;
    if (!shape) return line;
    const x = side === 'start' ? x0 : x1;
    const scale = side === 'end' ? ' scale(-1 1)' : '';
    return line + `<g transform="translate(${x} ${y})${scale}"><path ${capAttrs(shape, paint, m)}/></g>`;
}

/** 画布导出：把端点标记画到 2D 上下文（调用方负责元素变换与阴影状态） */
export function drawLineCaps(ctx: CanvasRenderingContext2D, ln: LineSpec, w: number, h: number,
    startPaint: string, endPaint: string): void {
    const m = capMetrics(ln);
    const y = h / 2;
    ([['start', ln.startCap, 0, startPaint], ['end', ln.endCap, w, endPaint]] as const).forEach(([side, style, x, paint]) => {
        const shape = capShape(style, m);
        if (!shape) return;
        ctx.save();
        ctx.translate(x, y);
        if (side === 'end') ctx.scale(-1, 1);
        const path = new Path2D(shape.d);
        if (shape.fill) {
            ctx.fillStyle = paint;
            ctx.fill(path);
        }
        if (shape.stroke) {
            ctx.strokeStyle = paint;
            ctx.lineWidth = m.line;
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';
            ctx.stroke(path);
        }
        ctx.restore();
    });
}
