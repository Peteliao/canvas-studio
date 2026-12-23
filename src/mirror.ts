/* 翻转与沿轴镜像：内容镜像存为 flipX/flipY；沿轴镜像按世界反射重建几何 */
import { SVG_NS } from './constants';
import { state } from './state';
import { $, deepCopy, round2, toast, uid } from './utils';
import { getEl, nextZIndex, rekeyLightClones, validateElement } from './model';
import { renderAll, syncElement, syncElementsTransform } from './render';
import { commit } from './history';
import { viewportRect } from './view';
import { drawMeasure } from './measure';
import { nearestSnapPoint, SNAP_POINT_PX } from './snappoints';
import { mirrorElementThroughAxis, type MirrorAxis } from './mirror-geometry';
import { setSelection } from './selection';
import type { CanvasElement, MirrorItem, Point, SnapPoint } from './types';

const DEG = Math.PI / 180;

function clientToWorld(clientX: number, clientY: number): Point {
    const vr = viewportRect();
    return {
        x: (clientX - vr.left - state.pan.x) / state.zoom,
        y: (clientY - vr.top - state.pan.y) / state.zoom
    };
}

function unlockableSelection(): CanvasElement[] {
    return state.selection.map(getEl).filter((e): e is CanvasElement => !!e && !e.locked);
}

/** 左右翻转 / 上下翻转：切换内容镜像标记（选框与手柄方向不变） */
export function flipSelected(axis: 'x' | 'y'): void {
    const els = unlockableSelection();
    if (!els.length) { toast('请先选中未锁定的物件', 'error'); return; }
    els.forEach(el => {
        if (axis === 'x') el.flipX = !el.flipX;
        else el.flipY = !el.flipY;
        syncElement(el.id);
    });
    commit();
    toast(axis === 'x' ? '已左右翻转' : '已上下翻转', 'success');
}

/** 右键菜单入口：进入待命状态，下一次在画布上拖拽画出镜像轴；copy=true 时保留原件、生成镜像副本 */
export function startMirrorPending(copy = false): void {
    if (state.mirrorPending) { cancelMirror(); return; }
    if (!unlockableSelection().length) { toast('请先选中要镜像的物件', 'error'); return; }
    state.mirrorPending = true;
    state.mirrorCopy = copy;
    $('viewport').classList.add('mirror-pending');
    toast('在画布上拖拽画出镜像轴（Shift 吸附 15°，Alt 关闭捕捉）'
        + (copy ? '，松手后生成镜像副本' : '，松手完成') + '，Esc 取消', 'success');
}

export function cancelMirror(): void {
    const it = state.interaction;
    if (it && it.kind === 'mirroraxis') {
        restoreMirrorItems(it.items);
        syncMirrorItems(it.items);
        state.interaction = null;
    }
    state.mirrorPending = false;
    state.mirrorCopy = false;
    $('viewport').classList.remove('mirror-pending');
    clearMirrorOverlay();
    const tip = $('sizeTooltip');
    if (tip) tip.style.display = 'none';
    drawMeasure();
}

/** 捕捉点命中：返回世界坐标与命中的捕捉点（Alt 或关闭智能捕捉时返回原始坐标） */
function snappedWorld(e: PointerEvent, ignoreIds: Set<string>): { p: Point; snap: SnapPoint | null } {
    const w = clientToWorld(e.clientX, e.clientY);
    if (state.settings.snap && !e.altKey) {
        const t = nearestSnapPoint(w, SNAP_POINT_PX / state.zoom, ignoreIds);
        if (t) return { p: { x: t.x, y: t.y }, snap: t };
    }
    return { p: w, snap: null };
}

/** 待命阶段悬停预览：指针靠近捕捉点时显示捕捉标记，不改变任何几何 */
export function previewMirrorSnap(e: PointerEvent): void {
    const { snap } = snappedWorld(e, new Set());
    drawMirrorOverlay(null, snap);
}

/** 开始拖出镜像轴：记录选中物件的原始几何用于逐帧重算与取消恢复 */
export function beginMirrorAxis(e: PointerEvent): void {
    state.mirrorPending = false;
    $('viewport').classList.remove('mirror-pending');
    // 起点阶段物件尚未移动，全部物件（含被镜像的选中件）都可作为捕捉目标
    const origin = snappedWorld(e, new Set()).p;
    const items: MirrorItem[] = unlockableSelection().map(el => ({
        id: el.id, x: el.x, y: el.y, rotation: el.rotation,
        skewX: el.skewX || 0, skewY: el.skewY || 0, flipX: el.flipX, flipY: el.flipY
    }));
    if (!items.length) { cancelMirror(); return; }
    state.interaction = { kind: 'mirroraxis', start: origin, current: origin, active: false, copy: state.mirrorCopy, snap: null, items };
    e.preventDefault();
}

function mirrorAxisFrom(it: { start: Point; current: Point }, snap: boolean): MirrorAxis | null {
    const dx = it.current.x - it.start.x, dy = it.current.y - it.start.y;
    if (Math.hypot(dx, dy) * state.zoom < 6) return null;
    let angle = Math.atan2(dy, dx) / DEG;
    if (snap) angle = Math.round(angle / 15) * 15;
    return { x: it.start.x, y: it.start.y, angle };
}

function restoreMirrorItems(items: MirrorItem[]): void {
    items.forEach(o => {
        const el = getEl(o.id);
        if (!el) return;
        el.x = o.x; el.y = o.y; el.rotation = o.rotation;
        el.skewX = o.skewX; el.skewY = o.skewY;
        el.flipX = o.flipX; el.flipY = o.flipY;
    });
}

function syncMirrorItems(items: MirrorItem[]): void {
    syncElementsTransform(items.map(o => o.id));
    drawMeasure();
}

export function updateMirrorAxis(e: PointerEvent): void {
    const it = state.interaction;
    if (!it || it.kind !== 'mirroraxis') return;
    // 被镜像的物件正在跟随预览移动，轴向端点不再捕捉它们的原始位置
    const ignored = new Set(it.items.map(o => o.id));
    const { p, snap } = snappedWorld(e, ignored);
    it.current = p;
    it.snap = snap;
    // 命中捕捉点时端点精确落位，不再做 Shift 角度取整
    const axis = mirrorAxisFrom(it, !snap && e.shiftKey);
    restoreMirrorItems(it.items);
    if (!axis) {
        syncMirrorItems(it.items);
        drawMirrorOverlay(null, snap);
        const tipNone = $('sizeTooltip');
        if (tipNone) tipNone.style.display = 'none';
        return;
    }
    it.active = true;
    it.items.forEach(o => {
        const el = getEl(o.id);
        if (el) mirrorElementThroughAxis(el, axis);
    });
    syncMirrorItems(it.items);
    drawMirrorOverlay(axis, snap);
    const tip = $('sizeTooltip');
    if (tip) {
        tip.style.display = 'block';
        tip.style.left = (e.clientX + 15) + 'px';
        tip.style.top = (e.clientY + 15) + 'px';
        tip.textContent = `镜像轴 ∠ ${((Math.round(axis.angle) % 180) + 180) % 180}°${it.copy ? ' · 将创建副本' : ''}`;
    }
}

export function finishMirrorAxis(e?: PointerEvent): void {
    const it = state.interaction;
    if (!it || it.kind !== 'mirroraxis') return;
    clearMirrorOverlay();
    const tip = $('sizeTooltip');
    if (tip) tip.style.display = 'none';
    const cancelled = e?.type === 'pointercancel';
    if (it.active && !cancelled) {
        if (it.copy) {
            // 副本快照当前的镜像几何，原件恢复原位后并入模型
            const sources = it.items.map(o => getEl(o.id)).filter((el): el is CanvasElement => !!el);
            const idMap = new Map<string, string>();
            const clones = sources.map(el => {
                const c = validateElement(deepCopy(el));
                c.id = uid('el'); c.zIndex = nextZIndex(); c.locked = false;
                c.groupId = null; c.linkId = null;
                c.componentId = null; c.componentInstanceId = null; c.componentSourceId = null;
                idMap.set(el.id, c.id);
                return c;
            });
            // 光组镜像副本：重生成 groupId，origin/target 已在快照中反射，bindId 映射到副本
            rekeyLightClones(clones, sources, idMap);
            restoreMirrorItems(it.items);
            state.model.elements.push(...clones);
            renderAll();
            setSelection(clones.map(c => c.id));
        }
    } else {
        // 轴线未成形 / 手势被系统取消：恢复原状，不留下改动
        restoreMirrorItems(it.items);
        syncMirrorItems(it.items);
    }
    state.interaction = null;
    state.mirrorPending = false;
    state.mirrorCopy = false;
    $('viewport').classList.remove('mirror-pending');
    commit();
    if (it.active && !cancelled) toast(it.copy ? '已生成镜像副本' : '已沿轴线镜像', 'success');
}

function clearMirrorOverlay(): void {
    const layer = $('guidesLayer');
    if (layer) layer.textContent = '';
}

function drawMirrorOverlay(axis: MirrorAxis | null, snap: SnapPoint | null): void {
    const layer = $('guidesLayer');
    if (!layer) return;
    layer.textContent = '';
    if (axis) {
        const vr = viewportRect();
        const ax = state.pan.x + axis.x * state.zoom;
        const ay = state.pan.y + axis.y * state.zoom;
        const rad = axis.angle * DEG;
        const len = vr.width + vr.height;
        const dx = Math.cos(rad) * len, dy = Math.sin(rad) * len;
        const svg = document.createElementNS(SVG_NS, 'svg');
        svg.setAttribute('class', 'mirror-guide');
        const line = document.createElementNS(SVG_NS, 'line');
        line.setAttribute('x1', String(round2(ax - dx))); line.setAttribute('y1', String(round2(ay - dy)));
        line.setAttribute('x2', String(round2(ax + dx))); line.setAttribute('y2', String(round2(ay + dy)));
        svg.appendChild(line);
        const dot = document.createElementNS(SVG_NS, 'circle');
        dot.setAttribute('cx', String(round2(ax))); dot.setAttribute('cy', String(round2(ay)));
        dot.setAttribute('r', '4');
        svg.appendChild(dot);
        layer.appendChild(svg);
    }
    if (!snap) return;
    const p = document.createElement('div');
    p.className = 'snap-point snap-' + snap.kind;
    const sx = snap.x * state.zoom + state.pan.x;
    p.style.left = sx + 'px';
    p.style.top = (snap.y * state.zoom + state.pan.y) + 'px';
    if (sx > layer.clientWidth - 90) p.classList.add('flip');
    const tag = document.createElement('span');
    tag.className = 'snap-point-label';
    tag.textContent = snap.label;
    p.appendChild(tag);
    layer.appendChild(p);
}
