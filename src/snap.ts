import { state } from './state';
import { $, $opt } from './utils';
import { getAABB, selectionAABB } from './geometry';
import { guideAxis } from './guides';
import { collectSnapPoints, indexSnapTargets, nearestPointSnapIndexed, selectionSnapPoints, SNAP_POINT_PX } from './snappoints';
import type { SnapTargetIndex } from './snappoints';
import type { Interaction, SnapLine, SnapPoint } from './types';

type DragInteraction = Extract<Interaction, { kind: 'drag' }>;
interface DragSnapData {
    sources: SnapPoint[];
    targetIndex: SnapTargetIndex;
    axes: { xs: number[]; ys: number[] };
}
const dragSnapCache = new WeakMap<DragInteraction, DragSnapData>();

function snapDataFor(it: DragInteraction): DragSnapData {
    let data = dragSnapCache.get(it);
    if (!data) {
        const ids = new Set(it.items.map(o => o.id));
        const sources = selectionSnapPoints(it.items);
        const targets = collectSnapPoints(ids);
        data = { sources, targetIndex: indexSnapTargets(targets), axes: snapCandidates(ids) };
        dragSnapCache.set(it, data);
    }
    return data;
}

export function snapCandidates(ignoreIds: Set<string>): { xs: number[]; ys: number[] } {
    const xs = [0, state.model.canvas.w / 2, state.model.canvas.w];
    const ys = [0, state.model.canvas.h / 2, state.model.canvas.h];
    state.model.elements.forEach(e => {
        if (ignoreIds.has(e.id) || !e.visible || (state.isolating && !state.selection.includes(e.id))) return;
        const a = getAABB(e);
        xs.push(a.left, a.cx, a.right); ys.push(a.top, a.cy, a.bottom);
    });
    // 轴线辅助线参与吸附（旋转线不参与，避免斜向吸附干扰）
    (state.model.guides || []).forEach(g => {
        const axis = guideAxis(g);
        if (axis === 'v') xs.push(g.x);
        else if (axis === 'h') ys.push(g.y);
    });
    return { xs, ys };
}

/** 轴吸附方式：特征点 / 轴线参考线 / 网格（距离更近者优先，互不屏蔽） */
type AxisSnap = 'point' | 'axis' | 'grid';

export function applyDragSnap(it: DragInteraction, mx: number, my: number): { mx: number; my: number; guides: SnapLine[]; point: SnapPoint | null; anchor?: SnapPoint } {
    const anchorSource = it.anchor
        ? { ...it.anchor, x: it.anchor.x + mx, y: it.anchor.y + my }
        : null;
    if (!state.settings.snap) return { mx, my, guides: [], point: null, anchor: anchorSource || undefined };
    const { sources, targetIndex, axes } = snapDataFor(it);
    // Ctrl + 手柄拖动：把被抓住的角点 / 边中点作为唯一吸附源，优先精确落到特征点
    const pointSnap = nearestPointSnapIndexed(it.anchor ? [it.anchor] : sources, targetIndex, mx, my, SNAP_POINT_PX / state.zoom);
    if (it.anchor && pointSnap) {
        const ax = mx + pointSnap.dx, ay = my + pointSnap.dy;
        return {
            mx: ax, my: ay, guides: [], point: pointSnap.target,
            anchor: { ...it.anchor, x: it.anchor.x + ax, y: it.anchor.y + ay }
        };
    }
    const { xs, ys } = axes;
    const start = it.startBox || (it.startBox = selectionAABB());
    if (!start) return { mx, my, guides: [], point: null, anchor: anchorSource || undefined };
    const cur = { left: start.left + mx, right: start.right + mx, cx: start.cx + mx,
                  top: start.top + my, bottom: start.bottom + my, cy: start.cy + my };
    const threshold = 6 / state.zoom;
    let bestX: { d: number; v: number } | null = null, bestY: { d: number; v: number } | null = null;
    for (const key of ['left', 'cx', 'right'] as const) {
        for (const v of xs) {
            const d = v - cur[key];
            if (Math.abs(d) <= threshold && (!bestX || Math.abs(d) < Math.abs(bestX.d))) bestX = { d, v };
        }
    }
    for (const key of ['top', 'cy', 'bottom'] as const) {
        for (const v of ys) {
            const d = v - cur[key];
            if (Math.abs(d) <= threshold && (!bestY || Math.abs(d) < Math.abs(bestY.d))) bestY = { d, v };
        }
    }
    // 普通拖动：比较特征点捕捉距离与轴线对齐距离，距离更近者生效；
    // X / Y 各轴独立择优，点捕捉与轴线可同现，不互相屏蔽
    const pointD = pointSnap ? Math.hypot(pointSnap.dx, pointSnap.dy) : Infinity;
    const chooseAxis = (axis: { d: number; v: number } | null): AxisSnap =>
        pointSnap && pointD <= (axis ? Math.abs(axis.d) : Infinity) ? 'point' : axis ? 'axis' : 'grid';
    const winX = chooseAxis(bestX), winY = chooseAxis(bestY);
    const guides: SnapLine[] = [];
    let point: SnapPoint | null = null;
    if (winX === 'point') { mx += pointSnap!.dx; point = pointSnap!.target; }
    else if (winX === 'axis') { mx += bestX!.d; guides.push({ vertical: true, at: bestX!.v }); }
    if (winY === 'point') { my += pointSnap!.dy; point = pointSnap!.target; }
    else if (winY === 'axis') { my += bestY!.d; guides.push({ vertical: false, at: bestY!.v }); }
    // 网格吸附：X / Y 轴独立判断，仅对未被特征点 / 轴线占用的轴生效。
    // 基准取拖拽初始坐标 + 当前总位移（单选取 it.items[0].x/y，多选取选区 start.left/top），
    // 避免误用实时 el.x + mx 造成每帧双倍位移
    if (state.settings.grid) {
        const g = Math.max(1, state.settings.gridSize);
        const baseX = it.items.length === 1 ? it.items[0].x : start.left;
        const baseY = it.items.length === 1 ? it.items[0].y : start.top;
        if (winX === 'grid') {
            const nx = Math.round((baseX + mx) / g) * g;
            mx += nx - (baseX + mx);
        }
        if (winY === 'grid') {
            const ny = Math.round((baseY + my) / g) * g;
            my += ny - (baseY + my);
        }
    }
    return { mx, my, guides, point, anchor: it.anchor ? { ...it.anchor, x: it.anchor.x + mx, y: it.anchor.y + my } : undefined };
}

export function drawSnapGuides(guides: SnapLine[] | null, point?: SnapPoint | null, anchor?: SnapPoint | null): void {
    const layer = $('guidesLayer');
    layer.textContent = '';
    (guides || []).forEach(g => {
        const d = document.createElement('div');
        d.className = 'snap-guide ' + (g.vertical ? 'v' : 'h');
        if (g.vertical) d.style.left = (g.at * state.zoom + state.pan.x) + 'px';
        else d.style.top = (g.at * state.zoom + state.pan.y) + 'px';
        layer.appendChild(d);
    });
    if (anchor) {
        const a = document.createElement('div');
        a.className = 'snap-anchor';
        a.style.left = (anchor.x * state.zoom + state.pan.x) + 'px';
        a.style.top = (anchor.y * state.zoom + state.pan.y) + 'px';
        layer.appendChild(a);
    }
    if (!point) return;
    const p = document.createElement('div');
    p.className = 'snap-point snap-' + point.kind;
    const sx = point.x * state.zoom + state.pan.x;
    p.style.left = sx + 'px';
    p.style.top = (point.y * state.zoom + state.pan.y) + 'px';
    if (sx > layer.clientWidth - 90) p.classList.add('flip');
    const tag = document.createElement('span');
    tag.className = 'snap-point-label';
    tag.textContent = point.label;
    p.appendChild(tag);
    layer.appendChild(p);
}

const ANCHOR_DOT_KINDS = new Set<SnapPoint['kind']>(['center', 'golden', 'quadrant']);
/** Ctrl 锚点候选：中心 / 黄金分割 / 象限点用轻量圆点提示，最近的候选显示类型标签 */
export function drawAnchorCandidates(points: SnapPoint[], hot: SnapPoint | null): void {
    const layer = $opt('anchorsLayer');
    if (!layer) return;
    layer.textContent = '';
    points.forEach(p => {
        if (!ANCHOR_DOT_KINDS.has(p.kind) || p === hot) return;
        const d = document.createElement('div');
        d.className = 'anchor-dot anchor-' + p.kind;
        d.style.left = (p.x * state.zoom + state.pan.x) + 'px';
        d.style.top = (p.y * state.zoom + state.pan.y) + 'px';
        layer.appendChild(d);
    });
    if (!hot) return;
    const p = document.createElement('div');
    p.className = 'snap-point snap-' + hot.kind;
    const sx = hot.x * state.zoom + state.pan.x;
    p.style.left = sx + 'px';
    p.style.top = (hot.y * state.zoom + state.pan.y) + 'px';
    if (sx > layer.clientWidth - 90) p.classList.add('flip');
    const tag = document.createElement('span');
    tag.className = 'snap-point-label';
    tag.textContent = hot.label;
    p.appendChild(tag);
    layer.appendChild(p);
}

export function clearAnchorCandidates(): void { const l = $opt('anchorsLayer'); if (l) l.textContent = ''; }

export function clearSnapGuides(): void { const l = $opt('guidesLayer'); if (l) l.textContent = ''; }