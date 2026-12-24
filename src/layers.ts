import { state } from './state';
import { $, round2, toast } from './utils';
import { getEl, selectedEls, sortedElements } from './model';
import { renderAll, applySelectionClasses, syncElementsTransform } from './render';
import { commit } from './history';
import { getAABB, normalizeZFromOrder } from './geometry';
import type { AABB, CanvasElement } from './types';

interface AlignUnit { members: CanvasElement[]; box: AABB }

/** 移动后同步绑定轮廓逆光（动态引入避免 Node 纯逻辑测试加载 DOM 渲染模块） */
function syncRimLights(changedIds: string[]): void {
    if (typeof document === 'undefined') return;
    void import('./lighting').then(m => m.syncBoundRimLights(changedIds)).catch(() => {});
}

function unionAABB(members: readonly CanvasElement[]): AABB {
    let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
    members.forEach(el => {
        const b = getAABB(el);
        left = Math.min(left, b.left); top = Math.min(top, b.top);
        right = Math.max(right, b.right); bottom = Math.max(bottom, b.bottom);
    });
    return { left, top, right, bottom, w: right - left, h: bottom - top,
        cx: (left + right) / 2, cy: (top + bottom) / 2 };
}

/** 把选中元素按组合拆成对齐单位：同组成员合并，其余元素各自一个单位 */
function alignUnits(els: readonly CanvasElement[]): AlignUnit[] {
    const groups = new Map<string, CanvasElement[]>();
    els.forEach(el => {
        const key = el.groupId ? 'g:' + el.groupId : 'el:' + el.id;
        const members = groups.get(key);
        if (members) members.push(el);
        else groups.set(key, [el]);
    });
    return Array.from(groups.values(), members => ({ members, box: unionAABB(members) }));
}

export function alignElements(type: string): void {
    const els = selectedEls().filter(e => !e.locked);
    if (!els.length) return;
    // N7：相对画布基准时允许单选，并以整个画布作为对齐框
    const canvasBase = state.alignBase === 'canvas';
    const units = alignUnits(els);
    if (!canvasBase && units.length < 2) return;
    let a: AABB, anchor: AlignUnit | null = null;
    if (canvasBase) {
        a = { left: 0, top: 0, right: state.model.canvas.w, bottom: state.model.canvas.h,
              cx: state.model.canvas.w / 2, cy: state.model.canvas.h / 2,
              w: state.model.canvas.w, h: state.model.canvas.h };
    } else {
        const lastId = [...state.selection].reverse().find(id => units.some(u => u.members.some(m => m.id === id)));
        anchor = units.find(u => u.members.some(m => m.id === lastId)) || units[units.length - 1];
        a = anchor.box;
    }
    const moved: CanvasElement[] = [];
    units.forEach(unit => {
        if (unit === anchor) return;
        const b = unit.box;
        let dx = 0, dy = 0;
        if (type === 'left') dx = a.left - b.left;
        else if (type === 'right') dx = a.right - b.right;
        else if (type === 'center') dx = a.cx - b.cx;
        else if (type === 'top') dy = a.top - b.top;
        else if (type === 'bottom') dy = a.bottom - b.bottom;
        else if (type === 'middle') dy = a.cy - b.cy;
        if (!dx && !dy) return;
        unit.members.forEach(el => {
            el.x = round2(el.x + dx);
            el.y = round2(el.y + dy);
            moved.push(el);
        });
    });
    syncElementsTransform(moved.map(el => el.id));
    syncRimLights(moved.map(el => el.id));
    commit();
}

export function distributeElements(axis: 'h' | 'v'): void {
    const els = selectedEls();
    if (els.length < 3) return;
    if (els.some(e => e.locked)) { toast('选中了锁定元素，无法分布', 'error'); return; }
    // 组合作为整体参与分布：边界取组内成员并集，位移同步应用到全部成员
    const units = alignUnits(els);
    if (units.length < 3) { toast('参与分布的独立对象不足 3 个', 'error'); return; }
    const items = units.map(unit => ({ unit, a: unit.box }));
    const key: 'left' | 'top' = axis === 'h' ? 'left' : 'top';
    const sizeKey: 'w' | 'h' = axis === 'h' ? 'w' : 'h';
    items.sort((p, q) => p.a[key] - q.a[key]);
    const first = items[0], last = items[items.length - 1];
    const totalSize = items.reduce((s, i) => s + i.a[sizeKey], 0);
    const span = (axis === 'h' ? last.a.right - first.a.left : last.a.bottom - first.a.top);
    const gap = (span - totalSize) / (items.length - 1);
    let cursor = first.a[key];
    const moved: CanvasElement[] = [];
    items.forEach(i => {
        const delta = cursor - i.a[key];
        i.unit.members.forEach(el => {
            if (axis === 'h') el.x = round2(el.x + delta);
            else el.y = round2(el.y + delta);
            moved.push(el);
        });
        cursor += i.a[sizeKey] + gap;
    });
    syncElementsTransform(moved.map(el => el.id));
    syncRimLights(moved.map(el => el.id));
    commit();
}

export function layerAction(action: string): void {
    const ids = new Set(state.selection);
    if (!ids.size) return;
    const order = sortedElements();
    const picked = order.filter(e => ids.has(e.id));
    if (!picked.length) return;
    const rest = order.filter(e => !ids.has(e.id));
    const firstIdx = order.findIndex(e => ids.has(e.id));
    if (action === 'top') rest.push(...picked);
    else if (action === 'bottom') rest.unshift(...picked);
    else if (action === 'up') rest.splice(Math.min(firstIdx + 1, rest.length), 0, ...picked);
    else if (action === 'down') rest.splice(Math.max(firstIdx - 1, 0), 0, ...picked);
    normalizeZFromOrder(rest);
    renderAll(); applySelectionClasses(); commit();
}

export function startRelLayer(type: 'under' | 'above'): void {
    if (state.selection.length !== 1) return;
    state.layerPick = { type, id: state.selection[0] };
    $<HTMLButtonElement>('btnRelUnder').disabled = true; $<HTMLButtonElement>('btnRelAbove').disabled = true;
    $('relLayerMsg').style.display = 'block';
    document.body.style.cursor = 'crosshair';
}

export function endRelLayer(): void {
    state.layerPick = null;
    $<HTMLButtonElement>('btnRelUnder').disabled = false; $<HTMLButtonElement>('btnRelAbove').disabled = false;
    $('relLayerMsg').style.display = 'none';
    document.body.style.cursor = 'default';
}

export function handleLayerPick(targetId: string): void {
    const pick = state.layerPick;
    if (!pick) return;
    if (targetId === pick.id) { toast('不能选择自己', 'error'); return; }
    const order = sortedElements().filter(e => e.id !== pick.id);
    const selected = getEl(pick.id);
    const idx = order.findIndex(e => e.id === targetId);
    if (idx < 0 || !selected) { endRelLayer(); return; }
    order.splice(pick.type === 'under' ? idx : idx + 1, 0, selected);
    normalizeZFromOrder(order);
    renderAll(); applySelectionClasses();
    endRelLayer(); commit();
}