/* 线条端点装饰：颜色、编辑 / SVG 标记与画布绘制 */
import type { LineCapSide, LineCapStyle, LineSpec, StrokeGradient } from './types';
import { curveEndTangents, sampleGradientStop } from './style';
import { round2 } from './utils';
import { capMetrics, capShape, capShaftInsetMetrics } from './linecap-geometry';
import type { CapMetrics, CapShape } from './linecap-geometry';
import type { Curve } from './types';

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

/** 属性面板与选择弹层的小预览（固定尺寸，不随线宽变化；线身按端点让位缩进，所见即所得） */
export function capPreviewMarkup(style: LineCapStyle, side: LineCapSide, paint = 'currentColor'): string {
    const x0 = 12, x1 = 52, y = 14;
    const m: CapMetrics = { width: 6, len: 15, half: 7.5, line: 2.2 };
    const shape = capShape(style, m);
    // 预览线宽 2.2 且 round 端帽，中心端点需再让出半个线宽，保证可见线身不越入装饰轮廓
    const inset = shape ? capShaftInsetMetrics(style, m) + 1.1 : 0;
    const lx0 = side === 'start' ? x0 + inset : x0;
    const lx1 = side === 'end' ? x1 - inset : x1;
    const line = `<line x1="${round2(lx0)}" y1="${y}" x2="${round2(lx1)}" y2="${y}" stroke="${paint}" stroke-width="2.2" stroke-linecap="round"/>`;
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
        paintCapPath(ctx, shape, paint, m);
        ctx.restore();
    });
}

function paintCapPath(ctx: CanvasRenderingContext2D, shape: CapShape, paint: string, m: CapMetrics): void {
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
}

/** 开放曲线端点标记：按首尾切线方向旋转，装饰尖端朝曲线外侧、装饰体朝向路径内侧。
 *  局部坐标的 +x 为装饰体方向，-x 为尖端指向；切线角 θ 指向外侧，故旋转 θ+180°。 */
function curveCapEntries(c: Curve, w: number, h: number, ln: LineSpec): {
    style: LineCapStyle; x: number; y: number; angle: number; paintSide: 'start' | 'end';
}[] {
    if (c.closed) return [];
    const t = curveEndTangents(c, w, h);
    const out: { style: LineCapStyle; x: number; y: number; angle: number; paintSide: 'start' | 'end' }[] = [];
    if (t.start && ln.startCap !== 'none') out.push({ style: ln.startCap, x: t.start.x, y: t.start.y, angle: t.start.angle + 180, paintSide: 'start' });
    if (t.end && ln.endCap !== 'none') out.push({ style: ln.endCap, x: t.end.x, y: t.end.y, angle: t.end.angle + 180, paintSide: 'end' });
    return out;
}

/** 编辑器 / SVG 导出共用：开放曲线首尾切线方向的端点装饰标记 */
export function curveCapsMarkup(ln: LineSpec, c: Curve, w: number, h: number, startPaint: string, endPaint: string): string {
    const m = capMetrics(ln);
    return curveCapEntries(c, w, h, ln).map(e => {
        const shape = capShape(e.style, m);
        if (!shape) return '';
        const paint = e.paintSide === 'start' ? startPaint : endPaint;
        return `<g transform="translate(${round2(e.x)} ${round2(e.y)}) rotate(${round2(e.angle)})"><path ${capAttrs(shape, paint, m)}/></g>`;
    }).join('');
}

/** PNG / PDF 导出：沿开放曲线首尾切线方向绘制端点装饰 */
export function drawCurveCaps(ctx: CanvasRenderingContext2D, ln: LineSpec, c: Curve, w: number, h: number,
    startPaint: string, endPaint: string): void {
    const m = capMetrics(ln);
    curveCapEntries(c, w, h, ln).forEach(e => {
        const shape = capShape(e.style, m);
        if (!shape) return;
        ctx.save();
        ctx.translate(e.x, e.y);
        ctx.rotate(e.angle * Math.PI / 180);
        paintCapPath(ctx, shape, e.paintSide === 'start' ? startPaint : endPaint, m);
        ctx.restore();
    });
}
