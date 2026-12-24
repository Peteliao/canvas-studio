/* 对象捕捉点：端点 / 中线中点 / 中心 / 黄金分割 / 圆心 / 象限点 / 贝塞尔节点 */
import { state } from './state';
import { getEl, curveSegPts, cubicAt } from './model';
import { lineHeightFor } from './style';
import type { CanvasElement, Point, SnapPoint } from './types';

export const SNAP_POINT_PX = 8;
const GOLDEN = [0.382, 0.618];

export interface PointSnapResult { target: SnapPoint; dx: number; dy: number; }
export interface SnapSourceItem { id: string; x: number; y: number; }

function localToWorld(el: CanvasElement, lx: number, ly: number, x: number, y: number): Point {
    const h = lineHeightFor(el);
    if (el.flipX) lx = el.w - lx;
    if (el.flipY) ly = h - ly;
    const rad = el.rotation * Math.PI / 180, cos = Math.cos(rad), sin = Math.sin(rad);
    const px = el.pivotX * el.w, py = el.pivotY * h;
    const dx = lx - px, dy = ly - py;
    return {
        x: x + px + dx * cos - dy * sin,
        y: y + py + dx * sin + dy * cos
    };
}

export function elementSnapPoints(el: CanvasElement, x = el.x, y = el.y, goldenCross = true): SnapPoint[] {
    if (!el.visible) return [];
    const w = el.w, h = lineHeightFor(el), out: SnapPoint[] = [], seen: Point[] = [];
    const add = (lx: number, ly: number, kind: SnapPoint['kind'], label: string): void => {
        const p = localToWorld(el, lx, ly, x, y);
        if (seen.some(q => Math.hypot(q.x - p.x, q.y - p.y) < 0.01)) return;
        seen.push(p);
        out.push({ x: p.x, y: p.y, kind, label, elementId: el.id });
    };
    if (el.type === 'circle') {
        add(w / 2, h / 2, 'center', '圆心');
        add(w / 2, 0, 'quadrant', '象限点');
        add(w, h / 2, 'quadrant', '象限点');
        add(w / 2, h, 'quadrant', '象限点');
        add(0, h / 2, 'quadrant', '象限点');
        return out;
    }
    if (el.type === 'line') {
        add(0, h / 2, 'endpoint', '端点');
        add(w, h / 2, 'endpoint', '端点');
        add(w / 2, h / 2, 'center', '中心');
        GOLDEN.forEach(k => add(w * k, h / 2, 'golden', '黄金分割'));
        return out;
    }
    if (el.type === 'curve' && el.curve) {
        const c = el.curve, nodes = c.nodes;
        nodes.forEach((n, i) => {
            const end = !c.closed && (i === 0 || i === nodes.length - 1);
            add(n.x * w, n.y * h, end ? 'endpoint' : 'node', end ? '端点' : '节点');
        });
        // 曲线的中点与黄金分割点必须落在贝塞尔路径上，不能用外接矩形近似
        const segs = c.closed ? nodes.length : Math.max(0, nodes.length - 1);
        for (let i = 0; i < segs; i++) {
            const j = (i + 1) % nodes.length;
            const pts = curveSegPts(nodes, i, j, w, h);
            const mid = cubicAt(pts[0], pts[1], pts[2], pts[3], 0.5);
            add(mid.x, mid.y, 'midpoint', '中点');
            for (const t of GOLDEN) {
                const p = cubicAt(pts[0], pts[1], pts[2], pts[3], t);
                add(p.x, p.y, 'golden', '黄金分割');
            }
        }
        add(w / 2, h / 2, 'center', '中心');
        return out;
    }
    add(0, 0, 'endpoint', '端点');
    add(w, 0, 'endpoint', '端点');
    add(w, h, 'endpoint', '端点');
    add(0, h, 'endpoint', '端点');
    add(w / 2, h / 2, 'center', '中心');
    add(w / 2, 0, 'midpoint', '中点');
    add(w, h / 2, 'midpoint', '中点');
    add(w / 2, h, 'midpoint', '中点');
    add(0, h / 2, 'midpoint', '中点');
    for (const k of GOLDEN) {
        add(w * k, 0, 'golden', '黄金分割');
        add(w * k, h, 'golden', '黄金分割');
        add(0, h * k, 'golden', '黄金分割');
        add(w, h * k, 'golden', '黄金分割');
    }
    // 元素内部的 4 个黄金分割交叉点：仅锚点模式发射，普通拖动源不发射以免截胡边缘对齐
    if (goldenCross) GOLDEN.forEach(kx => GOLDEN.forEach(ky => add(w * kx, h * ky, 'golden', '黄金分割')));
    return out;
}

export function curveNodeSnapPoint(el: CanvasElement, i: number): SnapPoint | null {
    const nodes = el.curve?.nodes;
    if (el.type !== 'curve' || !nodes || !nodes[i] || !el.visible) return null;
    const n = nodes[i];
    const p = localToWorld(el, n.x * el.w, n.y * el.h, el.x, el.y);
    const end = i === 0 || i === nodes.length - 1;
    return { x: p.x, y: p.y, kind: end ? 'endpoint' : 'node', label: end ? '端点' : '节点', elementId: el.id };
}

export function canvasSnapPoints(): SnapPoint[] {
    const cw = state.model.canvas.w, ch = state.model.canvas.h;
    const out: SnapPoint[] = [
        { x: 0, y: 0, kind: 'canvas', label: '画布角点' },
        { x: cw, y: 0, kind: 'canvas', label: '画布角点' },
        { x: cw, y: ch, kind: 'canvas', label: '画布角点' },
        { x: 0, y: ch, kind: 'canvas', label: '画布角点' },
        { x: cw / 2, y: ch / 2, kind: 'canvas', label: '画布中心' }
    ];
    GOLDEN.forEach(kx => GOLDEN.forEach(ky => {
        out.push({ x: cw * kx, y: ch * ky, kind: 'canvas', label: '画布黄金分割' });
    }));
    return out;
}

export function collectSnapPoints(ignoreIds: Set<string>): SnapPoint[] {
    const out = canvasSnapPoints();
    state.model.elements.forEach(e => {
        if (ignoreIds.has(e.id) || !e.visible || (state.isolating && !state.selection.includes(e.id))) return;
        out.push(...elementSnapPoints(e));
    });
    return out;
}

/** 拖动源特征点：普通拖动不发射内部 4 个黄金分割交叉点（goldenCross=false），锚点拖动由调用方单独构造锚点源 */
export function selectionSnapPoints(items: SnapSourceItem[], goldenCross = false): SnapPoint[] {
    const out: SnapPoint[] = [];
    items.forEach(item => {
        const el = getEl(item.id);
        if (el) out.push(...elementSnapPoints(el, item.x, item.y, goldenCross));
    });
    return out;
}

export function nearestSnapPoint(p: Point, threshold: number, ignoreIds: Set<string>, targets?: SnapPoint[]): SnapPoint | null {
    let best: SnapPoint | null = null, bestD = threshold * threshold;
    (targets || collectSnapPoints(ignoreIds)).forEach(t => {
        const d = (t.x - p.x) ** 2 + (t.y - p.y) ** 2;
        if (d <= bestD) { bestD = d; best = t; }
    });
    return best;
}

export function nearestPointSnap(sources: SnapPoint[], targets: SnapPoint[], mx: number, my: number, threshold: number): PointSnapResult | null {
    let best: PointSnapResult | null = null, bestD = threshold * threshold;
    sources.forEach(s => {
        const sx = s.x + mx, sy = s.y + my;
        targets.forEach(t => {
            const dx = t.x - sx, dy = t.y - sy;
            const d = dx * dx + dy * dy;
            if (d <= bestD) { bestD = d; best = { target: t, dx, dy }; }
        });
    });
    return best;
}

export interface IndexedSnapTarget { point: SnapPoint; order: number; }
export interface SnapTargetIndex { targets: IndexedSnapTarget[]; }

export function indexSnapTargets(targets: readonly SnapPoint[]): SnapTargetIndex {
    return {
        targets: targets.map((point, order) => ({ point, order })).sort((a, b) => a.point.x - b.point.x || a.order - b.order)
    };
}

function lowerBoundX(targets: readonly IndexedSnapTarget[], x: number): number {
    let low = 0, high = targets.length;
    while (low < high) {
        const mid = (low + high) >>> 1;
        if (targets[mid].point.x < x) low = mid + 1;
        else high = mid;
    }
    return low;
}

export function nearestPointSnapIndexed(
    sources: readonly SnapPoint[],
    index: SnapTargetIndex,
    mx: number,
    my: number,
    threshold: number
): PointSnapResult | null {
    let best: PointSnapResult | null = null, bestD = threshold * threshold;
    for (const s of sources) {
        const sx = s.x + mx, sy = s.y + my;
        const start = lowerBoundX(index.targets, sx - threshold);
        let sourceBest: { result: PointSnapResult; d: number; order: number } | null = null;
        for (let i = start; i < index.targets.length; i++) {
            const entry = index.targets[i], t = entry.point;
            if (t.x > sx + threshold) break;
            const dx = t.x - sx, dy = t.y - sy;
            const d = dx * dx + dy * dy;
            if (d > threshold * threshold) continue;
            if (!sourceBest || d < sourceBest.d || (d === sourceBest.d && entry.order > sourceBest.order)) {
                sourceBest = { result: { target: t, dx, dy }, d, order: entry.order };
            }
        }
        if (sourceBest && sourceBest.d <= bestD) {
            bestD = sourceBest.d;
            best = sourceBest.result;
        }
    }
    return best;
}
