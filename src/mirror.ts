/* 翻转与沿轴镜像：内容镜像存为 flipX/flipY；沿轴镜像按世界反射重建几何 */
import { SVG_NS } from './constants';
import { state } from './state';
import { $, round2, toast } from './utils';
import { getEl } from './model';
import { syncElement, syncElementsTransform } from './render';
import { commit } from './history';
import { viewportRect } from './view';
import { drawMeasure } from './measure';
import { mirrorElementThroughAxis, type MirrorAxis } from './mirror-geometry';
import type { CanvasElement, MirrorItem, Point } from './types';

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

/** 右键菜单入口：进入待命状态，下一次在画布上拖拽画出镜像轴 */
export function startMirrorPending(): void {
    if (state.mirrorPending) { cancelMirror(); return; }
    if (!unlockableSelection().length) { toast('请先选中要镜像的物件', 'error'); return; }
    state.mirrorPending = true;
    $('viewport').classList.add('mirror-pending');
    toast('在画布上拖拽画出镜像轴：Shift 吸附 15°，松手完成，Esc 取消', 'success');
}

export function cancelMirror(): void {
    const it = state.interaction;
    if (it && it.kind === 'mirroraxis') {
        restoreMirrorItems(it.items);
        syncMirrorItems(it.items);
        state.interaction = null;
    }
    state.mirrorPending = false;
    $('viewport').classList.remove('mirror-pending');
    clearMirrorOverlay();
    const tip = $('sizeTooltip');
    if (tip) tip.style.display = 'none';
    drawMeasure();
}

/** 开始拖出镜像轴：记录选中物件的原始几何用于逐帧重算与取消恢复 */
export function beginMirrorAxis(e: PointerEvent): void {
    state.mirrorPending = false;
    $('viewport').classList.remove('mirror-pending');
    const origin = clientToWorld(e.clientX, e.clientY);
    const items: MirrorItem[] = unlockableSelection().map(el => ({
        id: el.id, x: el.x, y: el.y, rotation: el.rotation,
        skewX: el.skewX || 0, skewY: el.skewY || 0, flipX: el.flipX, flipY: el.flipY
    }));
    if (!items.length) { cancelMirror(); return; }
    state.interaction = { kind: 'mirroraxis', start: origin, current: origin, active: false, items };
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
    it.current = clientToWorld(e.clientX, e.clientY);
    const axis = mirrorAxisFrom(it, e.shiftKey);
    restoreMirrorItems(it.items);
    if (!axis) {
        syncMirrorItems(it.items);
        clearMirrorOverlay();
        const tip = $('sizeTooltip');
        if (tip) tip.style.display = 'none';
        return;
    }
    it.active = true;
    it.items.forEach(o => {
        const el = getEl(o.id);
        if (el) mirrorElementThroughAxis(el, axis);
    });
    syncMirrorItems(it.items);
    drawMirrorOverlay(axis);
    const tip = $('sizeTooltip');
    if (tip) {
        tip.style.display = 'block';
        tip.style.left = (e.clientX + 15) + 'px';
        tip.style.top = (e.clientY + 15) + 'px';
        tip.textContent = `镜像轴 ∠ ${((Math.round(axis.angle) % 180) + 180) % 180}°`;
    }
}

export function finishMirrorAxis(e?: PointerEvent): void {
    const it = state.interaction;
    if (!it || it.kind !== 'mirroraxis') return;
    clearMirrorOverlay();
    const cancelled = e?.type === 'pointercancel';
    if (!it.active || cancelled) {
        // 轴线未成形 / 手势被系统取消：恢复原状，不留下改动
        restoreMirrorItems(it.items);
        syncMirrorItems(it.items);
    }
    state.interaction = null;
    state.mirrorPending = false;
    $('viewport').classList.remove('mirror-pending');
    commit();
    if (it.active && !cancelled) toast('已沿轴线镜像', 'success');
}

function clearMirrorOverlay(): void {
    const layer = $('guidesLayer');
    if (layer) layer.textContent = '';
}

function drawMirrorOverlay(axis: MirrorAxis): void {
    const layer = $('guidesLayer');
    if (!layer) return;
    layer.textContent = '';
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
