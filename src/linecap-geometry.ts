/* 线条端点装饰的纯几何：不依赖应用状态，供渲染与导出边界共用 */
import type { LineCapStyle, LineSpec } from './types';

export interface CapMetrics {
    /** 线宽（像素） */
    width: number;
    /** 端点装饰沿线条方向的长度 */
    len: number;
    /** 端点装饰的横向半宽 */
    half: number;
    /** 开口 / 空心描边的线宽 */
    line: number;
}

export interface CapShape {
    d: string;
    fill: boolean;
    stroke: boolean;
}

const r2 = (n: number): number => Math.round(n * 100) / 100;

/** 端点尺寸随线宽等比变化，细线也保持可辨认；描边粗细不超过线身，避免 1px 细线端点比线身更粗 */
export function capMetrics(ln: LineSpec): CapMetrics {
    const width = Math.max(1, ln.width);
    const len = Math.max(9, width * 3);
    const line = width <= 1.5 ? width : Math.max(1.2, Math.min(width * 0.55, 10));
    return { width, len, half: len / 2, line };
}

/** 端点路径：坐标原点即线条端点，装饰向左（远离线条）展开，终点侧整体镜像 */
export function capShape(style: LineCapStyle, m: CapMetrics): CapShape | null {
    const L = r2(m.len), H = r2(m.half);
    const Hw = r2(m.half * 1.3);
    switch (style) {
        case 'arrow':
            return { d: `M ${L} ${-H} L 0 0 L ${L} ${H}`, fill: false, stroke: true };
        case 'arrowSolid':
            return { d: `M 0 0 L ${L} ${-H} L ${r2(L * 0.72)} 0 L ${L} ${H} Z`, fill: true, stroke: false };
        case 'arrowWide':
            return { d: `M 0 0 L ${L} ${-Hw} L ${r2(L * 0.58)} 0 L ${L} ${Hw} Z`, fill: true, stroke: false };
        case 'chevronDouble':
            return {
                d: `M ${L} ${-H} L 0 0 L ${L} ${H} M ${r2(L * 0.3)} ${-H} L ${r2(-L * 0.7)} 0 L ${r2(L * 0.3)} ${H}`,
                fill: false, stroke: true
            };
        case 'triangle':
            return { d: `M 0 0 L ${L} ${-H} L ${L} ${H} Z`, fill: true, stroke: false };
        case 'triangleHollow':
            return { d: `M 0 0 L ${L} ${-H} L ${L} ${H} Z`, fill: false, stroke: true };
        case 'bar':
            return { d: `M 0 ${-H} L 0 ${H}`, fill: false, stroke: true };
        case 'square':
        case 'squareHollow':
            return {
                d: `M ${-H} ${-H} L ${H} ${-H} L ${H} ${H} L ${-H} ${H} Z`,
                fill: style === 'square', stroke: style === 'squareHollow'
            };
        case 'circle':
        case 'circleHollow':
            return {
                d: `M ${-H} 0 A ${H} ${H} 0 1 0 ${H} 0 A ${H} ${H} 0 1 0 ${-H} 0 Z`,
                fill: style === 'circle', stroke: style === 'circleHollow'
            };
        case 'diamond':
        case 'diamondHollow':
            return {
                d: `M ${-H} 0 L 0 ${-H} L ${H} 0 L 0 ${H} Z`,
                fill: style === 'diamond', stroke: style === 'diamondHollow'
            };
        default:
            return null;
    }
}

const SHAPE_CAPS: LineCapStyle[] = ['square', 'squareHollow', 'circle', 'circleHollow', 'diamond', 'diamondHollow'];

/** 线身需要让出的长度（基于端点几何度量，供画布渲染、三端导出与选择器预览共用）：
 *  圆点 / 方块 / 菱形以端点为中心，空心款让到轮廓外缘；
 *  空心三角让到其底边（绝不穿入空心内部）；
 *  箭头 / 双箭头 / 实心三角微调缩进，避免圆头线端捅出 (0,0) 尖端；
 *  实心箭头让到凹槽内侧，避免粗线露头。 */
export function capShaftInsetMetrics(style: LineCapStyle, m: CapMetrics): number {
    if (style === 'none' || style === 'bar') return 0;
    switch (style) {
        case 'triangleHollow':
            return m.len;
        case 'arrow':
        case 'chevronDouble':
        case 'triangle':
            return m.line * 0.65;
        case 'arrowSolid':
        case 'arrowWide':
            return m.len * 0.55;
        default:
            if (SHAPE_CAPS.includes(style)) {
                const hollow = style.endsWith('Hollow');
                return hollow ? m.half + m.width / 2 : m.half * 0.8;
            }
            return 0;
    }
}

/** 线身需要让出的长度：圆点 / 方块 / 菱形以端点为中心，空心款让到轮廓外缘 */
export function capShaftInset(style: LineCapStyle, ln: LineSpec): number {
    return capShaftInsetMetrics(style, capMetrics(ln));
}

/** 端点装饰超出线条包围盒的最大距离，用于导出留白 */
export function capInkExtent(style: LineCapStyle, ln: LineSpec): number {
    if (style === 'none') return 0;
    const m = capMetrics(ln);
    if (style === 'chevronDouble') return r2(m.len * 0.7 + m.line);
    return r2(m.half + m.line / 2);
}
