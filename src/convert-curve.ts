/* 形状转曲线：把形状轮廓转成可编辑的贝塞尔节点；曲线剪刀：在节点处断开闭合路径 */
import type { CanvasElement, Curve, CurveNode } from './types';
import { shapePoints } from './shapes';

const round4 = (v: number): number => Math.round(v * 10000) / 10000;

const cuspNode = (x: number, y: number): CurveNode => ({ x: round4(x), y: round4(y), ix: round4(x), iy: round4(y), ox: round4(x), oy: round4(y), t: 'cusp' });

function ellipseNodes(): CurveNode[] {
    const k = 0.2761; // 0.5 * (1 - kappa)
    const node = (x: number, y: number, ix: number, iy: number, ox: number, oy: number): CurveNode =>
        ({ x, y, ix: round4(ix), iy: round4(iy), ox: round4(ox), oy: round4(oy), t: 'smooth' });
    return [
        node(0.5, 0, 0.5 - k, 0, 0.5 + k, 0),
        node(1, 0.5, 1, 0.5 - k, 1, 0.5 + k),
        node(0.5, 1, 0.5 + k, 1, 0.5 - k, 1),
        node(0, 0.5, 0, 0.5 + k, 0, 0.5 - k)
    ];
}

function roundedRectNodes(radius: number): CurveNode[] {
    const k = 0.2761;
    const r = Math.max(0, Math.min(radius, 0.5));
    const rk = r * k;
    const node = (x: number, y: number, ix: number, iy: number, ox: number, oy: number): CurveNode =>
        ({ x: round4(x), y: round4(y), ix: round4(ix), iy: round4(iy), ox: round4(ox), oy: round4(oy), t: 'cusp' });
    return [
        node(1 - r, 0, 1 - r, 0, 1 - r + rk, 0),
        node(1, r, 1, r - rk, 1, r),
        node(1, 1 - r, 1, 1 - r, 1, 1 - r + rk),
        node(1 - r, 1, 1 - r + rk, 1, 1 - r, 1),
        node(r, 1, r, 1, r - rk, 1),
        node(0, 1 - r, 0, 1 - r + rk, 0, 1 - r),
        node(0, r, 0, r, 0, r - rk),
        node(r, 0, r - rk, 0, r, 0)
    ];
}

function outlineNodes(el: CanvasElement): CurveNode[] | null {
    if (el.type === 'circle') {
        const pts = shapePoints(el);
        if (!pts) return ellipseNodes();
        return pts.map(([x, y]) => cuspNode(x / 100, y / 100));
    }
    if (el.type === 'rect') {
        if (el.borderRadius > 0) return roundedRectNodes(el.borderRadius / Math.max(1, Math.min(el.w, el.h)));
        return [cuspNode(0, 0), cuspNode(1, 0), cuspNode(1, 1), cuspNode(0, 1)];
    }
    const pts = shapePoints(el);
    if (!pts || pts.length < 3) return null;
    return pts.map(([x, y]) => cuspNode(x / 100, y / 100));
}

const CONVERTIBLE = new Set<string>([
    'rect', 'circle', 'triangle', 'star', 'arrow', 'hexagon', 'pentagon', 'diamond', 'trapezoid',
    'parallelogram', 'cross', 'semicircle', 'heart', 'cloud', 'moon', 'speech', 'drop', 'blob', 'wave', 'splash'
]);

export function canConvertToCurve(el: CanvasElement): boolean {
    return CONVERTIBLE.has(el.type);
}

/** 原地转换为曲线元素，保留位置、填充与描边外观；返回是否转换成功 */
export function convertShapeToCurve(el: CanvasElement): boolean {
    if (!canConvertToCurve(el)) return false;
    const nodes = outlineNodes(el);
    if (!nodes || nodes.length < 3) return false;
    const filled = el.fill.enabled;
    el.line = {
        style: el.stroke.style,
        width: el.stroke.width,
        color: el.stroke.color,
        wavyAmp: 12,
        dash: 'solid',
        startCap: 'none',
        endCap: 'none'
    };
    const curve: Curve = { nodes, closed: true, filled, strokeOn: el.stroke.width > 0 };
    el.type = 'curve';
    el.curve = curve;
    el.text = null;
    el.image = null;
    el.shapeParams = {};
    el.borderRadius = 0;
    return true;
}

/** 在选中节点处剪开闭合曲线：节点成为新起点，路径保持相同轮廓并变为开放 */
export function scissorCurveAtNode(el: CanvasElement, index: number): boolean {
    const c = el.curve;
    if (el.type !== 'curve' || !c || !c.closed || c.nodes.length < 3) return false;
    if (index < 0 || index >= c.nodes.length) return false;
    c.nodes = c.nodes.slice(index).concat(c.nodes.slice(0, index));
    c.closed = false;
    c.filled = false;
    return true;
}
