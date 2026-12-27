/* CAD 标注画布交互辅助：工具判定、特征捕捉、实时预览、控制手柄与内联文字 */
import { state, nodeMap } from './state';
import type { Interaction } from './types';
import type { CanvasElement, DimensionBinding, DimensionKind, DimensionSpec, Point, SnapPoint, ToolName } from './types';
import {
    defaultDimensionSpec, fitDimensionBox, worldToBindingLocal
} from './dimension-core';
import { computeDimensionLayout } from './dimension-core';
import { dimensionSvgMarkup } from './dimension-render';
import { collectSnapPoints, SNAP_POINT_PX } from './snappoints';
import { clearSnapGuides, drawSnapGuides } from './snap';
import { buildElement, getEl, nextZIndex, selectedEls, sortedElements } from './model';
import { elementWorldToLocal } from './geometry';
import { syncElement, renderAll } from './render';
import { commit, scheduleCommit } from './history';
import { updateUI } from './panel';
import { $opt } from './utils';

const DIM_TOOLS: Partial<Record<ToolName, DimensionKind>> = {
    dimLinear: 'linear', dimAligned: 'aligned', dimAngle: 'angle',
    dimRadius: 'radius', dimDiameter: 'diameter', dimLeader: 'leader'
};

export function isDimensionTool(tool: ToolName = state.tool): boolean {
    return !!DIM_TOOLS[tool];
}
export function dimensionKindOfTool(tool: ToolName = state.tool): DimensionKind {
    return DIM_TOOLS[tool] || 'linear';
}

/** 新标注继承文档默认单位与比例尺 */
export function dimensionDefaults(): DimensionSpec {
    const s = state.settings;
    const spec = defaultDimensionSpec();
    spec.unit = s.dimUnit || 'px';
    spec.pxPerUnit = s.dimPxPerUnit || 1;
    spec.scaleRatio = s.dimScaleRatio || 1;
    spec.color = '#2563eb';
    return spec;
}

/** 创建标注元素：pts 为世界坐标，外框由 fitDimensionBox 紧贴反算，rotation 恒为 0 */
export function createDimensionElement(spec: DimensionSpec, opts: { select?: boolean; commitNow?: boolean; zIndex?: number } = {}): CanvasElement {
    const box = fitDimensionBox(spec);
    const el = buildElement('dimension', box.x, box.y);
    el.w = box.w; el.h = box.h;
    el.rotation = 0;
    el.pivotX = 0.5; el.pivotY = 0.5;
    el.dimension = spec;
    el.fill.enabled = false;
    el.name = `标注 · ${dimensionLabel(spec.kind)}`;
    el.zIndex = opts.zIndex ?? nextZIndex();
    state.model.elements.push(el);
    if (opts.select !== false) state.selection = [el.id];
    renderAll();
    renderDimensionHandles();
    updateUI();
    if (opts.commitNow !== false) commit();
    return el;
}

export function dimensionLabel(kind: DimensionKind): string {
    return { linear: '线性', aligned: '对齐', angle: '角度', radius: '半径', diameter: '直径', leader: '引线' }[kind];
}

/** 更新已有标注点位与外框 */
export function updateDimensionElement(el: CanvasElement, spec: DimensionSpec, commitNow = false): void {
    const box = fitDimensionBox(spec);
    el.dimension = spec;
    el.x = box.x; el.y = box.y; el.w = box.w; el.h = box.h;
    el.rotation = 0;
    syncElement(el.id);
    renderDimensionHandles();
    if (commitNow) commit(); else scheduleCommit(120);
}

/** 画布世界坐标 → 视口坐标 */
export function worldToViewport(p: Point): Point {
    return { x: p.x * state.zoom + state.pan.x, y: p.y * state.zoom + state.pan.y };
}
export function clientToWorldPoint(clientX: number, clientY: number): Point {
    const vr = $opt('viewport')?.getBoundingClientRect();
    const lx = clientX - (vr?.left || 0), ly = clientY - (vr?.top || 0);
    return { x: (lx - state.pan.x) / state.zoom, y: (ly - state.pan.y) / state.zoom };
}

/** 标注特征点优先权重：端点 > 圆心/象限 > 中点 > 其它（黄金分割/画布参考） */
const DIM_SNAP_PRIORITY: Record<SnapPoint['kind'], number> = {
    endpoint: 0, center: 1, quadrant: 1, node: 2, midpoint: 3, golden: 4, canvas: 5
};
const DIM_SNAP_PX = Math.max(SNAP_POINT_PX, 14);

/** 智能捕捉：默认开启特征点捕捉并实时显示端点/中心提示，Alt 临时跳过 */
export function dimensionSnap(
    clientX: number, clientY: number, altKey = false, ignoreIds: Set<string> = new Set(), showIndicator = true
): { point: Point; binding: DimensionBinding | null; snap: SnapPoint | null } {
    const world = clientToWorldPoint(clientX, clientY);
    if (altKey || !state.settings.snap) {
        if (showIndicator) clearSnapGuides();
        return { point: world, binding: null, snap: null };
    }
    const threshold = DIM_SNAP_PX / state.zoom;
    let snap: SnapPoint | null = null;
    let bestScore = Infinity;
    for (const t of collectSnapPoints(ignoreIds)) {
        const dist = Math.hypot(t.x - world.x, t.y - world.y);
        if (dist > threshold) continue;
        // 同距离内优先端点，端点与中心/象限优先于黄金分割等参考点
        const score = dist + (DIM_SNAP_PRIORITY[t.kind] ?? 5) * threshold * 0.18;
        if (score < bestScore) { bestScore = score; snap = t; }
    }
    if (!snap) {
        if (showIndicator) clearSnapGuides();
        return { point: world, binding: null, snap: null };
    }
    if (showIndicator) drawSnapGuides(null, snap);
    const target = snap.elementId ? getEl(snap.elementId) : null;
    const local = target ? worldToBindingLocal(snap, target) : null;
    return {
        point: { x: snap.x, y: snap.y }, snap,
        binding: target && local ? { elId: target.id, localX: local.localX, localY: local.localY } : null
    };
}

/** 半径 / 直径一键绑定圆形或圆角图形 */
export function circleDimensionAt(clientX: number, clientY: number, kind: 'radius' | 'diameter'): CanvasElement | null {
    const world = clientToWorldPoint(clientX, clientY);
    const hit = sortedElements().find(el => {
        if (!el.visible || el.locked) return false;
        const loc = elementWorldToLocal(el, world);
        const rx = el.w / 2, ry = el.h / 2;
        if (el.type === 'circle') return Math.hypot(loc.x - rx, loc.y - ry) <= Math.max(rx, ry) + 8 / state.zoom;
        return false;
    });
    if (!hit) return null;
    const rad = hit.rotation * Math.PI / 180;
    const centerWorld = worldCenterOf(hit);
    const boundary = { x: centerWorld.x + Math.cos(rad) * hit.w / 2, y: centerWorld.y + Math.sin(rad) * hit.h / 2 };
    const spec = dimensionDefaults();
    spec.kind = kind;
    spec.pts = [centerWorld, boundary];
    spec.offset = kind === 'radius' ? 0 : 0;
    spec.bindings = [
        { elId: hit.id, localX: 0.5, localY: 0.5, radius: true },
        { elId: hit.id, localX: 1, localY: 0.5 }
    ];
    return createDimensionElement(spec);
}

function worldCenterOf(el: CanvasElement): Point {
    const h = el.h;
    const px = el.pivotX * el.w, py = el.pivotY * h;
    const a = el.rotation * Math.PI / 180, cos = Math.cos(a), sin = Math.sin(a);
    const dx = el.w / 2 - px, dy = h / 2 - py;
    return { x: el.x + px + dx * cos - dy * sin, y: el.y + py + dx * sin + dy * cos };
}

/** 实时橡皮筋预览（世界坐标 → 视口 SVG） */
export function renderDimensionDraft(spec: DimensionSpec | null): void {
    const layer = $opt('dimensionLayer') as SVGSVGElement | null;
    if (!layer) return;
    layer.textContent = '';
    if (!spec) return;
    layer.setAttribute('viewBox', `0 0 ${Math.max(1, $opt('viewport')?.clientWidth || 1000)} ${Math.max(1, $opt('viewport')?.clientHeight || 1000)}`);
    const markup = dimensionSvgMarkup(spec, 0, 0, '#4f6bff');
    layer.innerHTML = `<g transform="translate(${state.pan.x} ${state.pan.y}) scale(${state.zoom})" opacity="0.85">${markup}</g>`;
}

/** 选中标注时绘制端点 / 偏移控制手柄 */
export function renderDimensionHandles(): void {
    nodeMap.forEach(d => {
        d.querySelectorAll('.dimension-handle').forEach(n => n.remove());
    });
    const sel = selectedEls();
    if (sel.length !== 1 || sel[0].type !== 'dimension' || state.preview) return;
    const el = sel[0];
    const spec = el.dimension;
    if (!spec) return;
    const d = nodeMap.get(el.id);
    if (!d) return;
    const layout = computeDimensionLayout(spec);
    const add = (p: Point, mode: 'pt' | 'offset', index: number): void => {
        const h = document.createElement('div');
        h.className = 'dimension-handle';
        h.dataset.dimHandle = mode;
        h.dataset.index = String(index);
        h.style.left = (p.x - el.x) + 'px';
        h.style.top = (p.y - el.y) + 'px';
        h.title = mode === 'offset' ? '拖动调整尺寸线偏移' : '拖动重选测量点';
        d.appendChild(h);
    };
    layout.points.forEach((p, i) => add(p, 'pt', i));
    add(layout.handle, 'offset', -1);
}

/** 双击标注文字直接修改自定义文案 / 引线说明 */
export function startDimensionTextEdit(el: CanvasElement): void {
    if (el.type !== 'dimension' || !el.dimension || el.locked) return;
    finishDimensionTextEdit();
    const d = nodeMap.get(el.id);
    if (!d) return;
    const layout = computeDimensionLayout(el.dimension);
    const t = layout.texts[0];
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'dimension-inline-input';
    input.value = el.dimension.customText || (t ? t.text : '');
    input.style.left = ((t ? t.x : el.x) - el.x) + 'px';
    input.style.top = ((t ? t.y : el.y) - el.y - el.dimension.fontSize) + 'px';
    input.dataset.dimEdit = el.id;
    d.appendChild(input);
    state.dimensionEditing = { elId: el.id, lineIndex: 0 };
    input.focus();
    input.select();
    input.addEventListener('keydown', e => {
        if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); finishDimensionTextEdit(true); }
        else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finishDimensionTextEdit(false); }
    });
    input.addEventListener('blur', () => finishDimensionTextEdit(true));
}

export function finishDimensionTextEdit(save = true): void {
    const ed = state.dimensionEditing;
    if (!ed) return;
    state.dimensionEditing = null;
    const d = nodeMap.get(ed.elId);
    const el = getEl(ed.elId);
    const input = d?.querySelector<HTMLInputElement>('.dimension-inline-input');
    if (!input) return;
    const value = input.value;
    input.remove();
    if (save && el?.dimension && value !== el.dimension.customText) {
        el.dimension.customText = value;
        updateDimensionElement(el, el.dimension, true);
        updateUI();
    }
}

export function renderAllDimensions(): void {
    renderDimensionHandles();
}

/** 根据当前拉绘状态生成预览 spec（pts 为世界坐标） */
export function dimensionPreviewSpec(it: Extract<Interaction, { kind: 'dimdraw' }>, offset = -36): DimensionSpec {
    const spec = dimensionDefaults();
    spec.kind = it.tool;
    if (it.tool === 'linear') {
        const axis = Math.abs(it.current.x - it.pts[0].x) >= Math.abs(it.current.y - it.pts[0].y) ? 'h' : 'v';
        spec.axis = axis;
        spec.pts = it.pts.length === 2 ? [it.pts[0], it.pts[1]] : [it.pts[0], it.current];
    } else if (it.tool === 'angle') {
        spec.pts = it.pts.length >= 3 ? it.pts.slice(0, 3) : [it.pts[0] || it.current, it.pts[1] || it.current, it.current];
        spec.offset = Math.max(30, Math.abs(offset));
    } else if (it.tool === 'leader') {
        const target = it.pts[0] || it.current;
        const elbow = it.pts[1] || it.current;
        spec.pts = [target, elbow, { x: elbow.x + 60, y: elbow.y }];
        spec.customText = '标注说明';
        spec.textPos = 'outside';
    } else {
        spec.pts = it.pts.length >= 2 ? it.pts.slice(0, 2) : [it.pts[0] || it.current, it.current];
    }
    if (it.tool !== 'angle' && it.tool !== 'leader') spec.offset = offset;
    spec.bindings = it.bindings.slice(0, spec.pts.length);
    return spec;
}

/** 计算指针相对测量基准线的带符号垂直偏移 */
export function dimensionOffsetFromPointer(spec: DimensionSpec, pointer: Point): number {
    const p1 = spec.pts[0], p2 = spec.pts[1];
    if (!p1 || !p2) return spec.offset;
    const dx = p2.x - p1.x, dy = p2.y - p1.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len, ny = dx / len;
    return ((pointer.x - p1.x) * nx + (pointer.y - p1.y) * ny);
}

export function dimensionRequiredPoints(kind: DimensionKind): number {
    return kind === 'leader' ? 1 : kind === 'angle' ? 3 : 2;
}

/** 按当前指针位置计算尺寸线偏移并结算标注（右键 / Enter / 落位左键确认） */
export function commitDimensionDraft(it: Extract<Interaction, { kind: 'dimdraw' }>): CanvasElement | null {
    const required = dimensionRequiredPoints(it.tool);
    if (it.pts.length < required) return null;
    const offset = dimensionOffsetFromPointer(dimensionPreviewSpec(it), it.current);
    const created = commitDimensionDraw(it, offset || undefined);
    state.interaction = null;
    if (created && state.settings.dimContinuous && (it.tool === 'linear' || it.tool === 'aligned') && created.dimension) {
        const spec = created.dimension;
        const last = spec.pts[1], lastB = spec.bindings?.[1] || null;
        state.interaction = { kind: 'dimdraw', tool: it.tool, pts: [last], bindings: [lastB], current: last, snap: null, phase: 'points' };
        renderDimensionDraft(dimensionPreviewSpec(state.interaction, spec.offset));
    }
    return created;
}

/** 取消当前标注草稿并清除捕捉提示 */
export function cancelDimensionDraw(): void {
    if (state.interaction?.kind === 'dimdraw') state.interaction = null;
    renderDimensionDraft(null);
    clearSnapGuides();
}

/** 标注工具的逐点点击流程；返回 true 表示已处理 */
export function dimensionPointerDown(e: PointerEvent): boolean {
    const kind = dimensionKindOfTool(state.tool);
    // 半径 / 直径：直接点中圆形物件一键生成绑定标注
    if ((kind === 'radius' || kind === 'diameter') && !e.altKey) {
        const hit = circleDimensionAt(e.clientX, e.clientY, kind);
        if (hit) return true;
    }
    const snapped = dimensionSnap(e.clientX, e.clientY, e.altKey);
    let it = state.interaction;
    if (!it || it.kind !== 'dimdraw' || it.tool !== kind) {
        it = { kind: 'dimdraw', tool: kind, pts: [], bindings: [], current: snapped.point, snap: snapped.snap, phase: 'points' };
        state.interaction = it;
    }
    // 特征点已点满：左键点击即可把尺寸线落到当前指针位置并确认
    if (it.phase === 'place' || it.pts.length >= dimensionRequiredPoints(kind)) {
        it.current = snapped.point;
        it.snap = snapped.snap;
        commitDimensionDraft(it);
        return true;
    }
    let p = snapped.point;
    // Shift 15° / 正交约束（相对上一点）
    if (e.shiftKey && it.pts.length === 1 && (kind === 'aligned' || kind === 'leader')) {
        const prev = it.pts[0];
        const rad = Math.round(Math.atan2(p.y - prev.y, p.x - prev.x) / (Math.PI / 12)) * (Math.PI / 12);
        const len = Math.hypot(p.x - prev.x, p.y - prev.y);
        p = { x: prev.x + Math.cos(rad) * len, y: prev.y + Math.sin(rad) * len };
        snapped.binding = null;
    }
    it.pts.push(p);
    it.bindings.push(snapped.binding);
    it.current = p;
    it.snap = snapped.snap;
    const required = dimensionRequiredPoints(kind);
    if (it.pts.length >= required) {
        it.phase = 'place';
        renderDimensionDraft(dimensionPreviewSpec(it, -36));
    }
    return true;
}

/** 完成拉绘并生成标注元素 */
export function commitDimensionDraw(it: Extract<Interaction, { kind: 'dimdraw' }>, pointerOffset?: number): CanvasElement | null {
    renderDimensionDraft(null);
    clearSnapGuides();
    const kind = it.tool;
    const required = dimensionRequiredPoints(kind);
    if (it.pts.length < required) return null;
    const spec = dimensionDefaults();
    spec.kind = kind;
    spec.pts = it.pts.slice(0, required);
    spec.bindings = it.bindings.slice(0, required);
    if (kind === 'leader') {
        const elbow = it.current;
        spec.pts = [it.pts[0], elbow, { x: elbow.x + 60, y: elbow.y }];
        spec.bindings = [it.bindings[0] || null, null, null];
    }
    if (kind === 'angle') {
        spec.offset = dimensionOffsetFromPointer(spec, it.current) || 60;
        if (Math.abs(spec.offset) < 18) spec.offset = 60;
    } else if (kind === 'leader') {
        spec.offset = 0;
        spec.customText = '标注说明';
        spec.textPos = 'outside';
    } else if (kind === 'radius') {
        spec.offset = pointerOffset ?? 0;
    } else if (kind === 'diameter') {
        spec.offset = Math.max(0, pointerOffset ?? 0);
    } else {
        spec.offset = pointerOffset ?? dimensionOffsetFromPointer(spec, it.current);
        if (Math.abs(spec.offset) < 2) spec.offset = -36;
        if (kind === 'linear' && Math.abs(it.current.x - it.pts[0].x) >= Math.abs(it.current.y - it.pts[0].y)) spec.axis = 'h';
        else if (kind === 'linear') spec.axis = 'v';
    }
    const el = createDimensionElement(spec);
    if (kind === 'leader') startDimensionTextEdit(el);
    return el;
}
