import { MAX_CANVAS_SIDE, lengthInputToPx } from './constants';
import type { CanvasElement, ElementType } from './types';
import { state } from './state';
import { $, clamp, deepCopy, finite, round2, toast, uid } from './utils';
import { buildElement, getEl, nextZIndex, rekeyLightClones, sanitizeClipLinks, sanitizeLightBindings, selectedEls, validateElement } from './model';
import { lineHeightFor, scaleVisualStyle, visualStrokeScale } from './style';
import { renderAll, syncCanvasSize, syncElement, syncElementTransform, syncElementsTransform, updateTextStats, rememberTextAutoMode, repairTextFit } from './render';
import { commit, scheduleCommit } from './history';
import { canvasCenterFor } from './view';
import { selectionAABB, setPivot } from './geometry';
import { setSelection } from './selection';
import { updatePropPanel, updateUI } from './panel';
import { syncGeoInputs, syncPivotInputs } from './interaction';
import { drawMeasure } from './measure';
import { canConvertToCurve, convertShapeToCurve } from './convert-curve';
import { syncBoundRimLights } from './lighting';
import { applyTablePreset, createTable } from './table-core';
import { sanitizeDimensionBindings, syncBoundDimensions } from './dimension-core';
import type { TablePreset, TableSpec } from './types';

export function convertSelectedToCurve(): void {
    const els = selectedEls().filter(e => !e.locked && canConvertToCurve(e));
    if (!els.length) { toast('所选元素不支持转换为曲线', 'error'); return; }
    const done = els.filter(e => convertShapeToCurve(e));
    if (!done.length) { toast('形状轮廓无法转换为曲线', 'error'); return; }
    done.forEach(e => syncElement(e.id));
    state.nodeSel = null;
    renderAll(); updateUI(); commit();
    toast(`已转换 ${done.length} 个形状为曲线，可编辑节点`, 'success');
}

export function addShape(type: ElementType): void {
    const proto = buildElement(type, 0, 0);
    if (proto.type === 'text') repairTextFit([proto]);
    const pos = canvasCenterFor(proto.w, proto.type === 'line' ? lineHeightFor(proto) : proto.h);
    proto.x = round2(pos.x); proto.y = round2(pos.y);
    state.model.elements.push(proto);
    renderAll();
    setSelection([proto.id]);
    commit();
}

/** 在画布中心插入原生表格（支持自定义解析后的 TableSpec 与风格预设） */
export function insertTableElement(rows: number, cols: number, preset: TablePreset = 'grid', customSpec?: TableSpec): void {
    const proto = buildElement('table', 0, 0);
    proto.table = customSpec ? (preset === 'grid' ? customSpec : applyTablePreset(customSpec, preset)) : createTable(rows, cols, preset);
    const spec = proto.table!;
    proto.w = Math.round(clamp(spec.cols * 96, 260, 960));
    proto.h = Math.round(clamp(spec.rows * 44, 132, 660));
    const pos = canvasCenterFor(proto.w, proto.h);
    proto.x = round2(pos.x); proto.y = round2(pos.y);
    state.model.elements.push(proto);
    renderAll();
    setSelection([proto.id]);
    commit();
}

export function deleteSelected(): void {
    const removable = selectedEls().filter(e => !e.locked).map(e => e.id);
    const lockedCount = state.selection.length - removable.length;
    if (!removable.length) {
        if (lockedCount) toast('选中的元素已锁定，无法删除', 'error');
        return;
    }
    state.model.elements = state.model.elements.filter(e => !removable.includes(e.id));
    sanitizeClipLinks(state.model.elements);
    sanitizeLightBindings(state.model.elements);
    sanitizeDimensionBindings(state.model.elements);
    state.selection = [];
    renderAll(); updateUI();
    commit();
    if (lockedCount) toast(`已删除 ${removable.length} 个元素，${lockedCount} 个锁定元素被保留`, 'success');
}

export function duplicateSelected(): void {
    const src = selectedEls();
    if (!src.length) return;
    const idMap = new Map(src.map(e => [e.id, uid('el')]));
    const clones = src.map(e => {
        const c = deepCopy(e);
        c.id = idMap.get(e.id)!; c.x = round2(c.x + 20); c.y = round2(c.y + 20);
        c.zIndex = nextZIndex(); c.locked = false;
        // 副本默认脱离原组合、关联与组件，是否建立同步由用户显式操作
        c.groupId = null; c.linkId = null;
        c.componentId = null; c.componentInstanceId = null; c.componentSourceId = null;
        // 蒙版与目标同时复制时，副本内部保持剪切关系
        if (c.clipId) {
            if (idMap.has(c.clipId)) c.clipId = idMap.get(c.clipId)!;
            else delete c.clipId;
        }
        if (c.dimension?.bindings) {
            c.dimension.bindings = c.dimension.bindings.map(b => {
                if (!b) return null;
                return idMap.has(b.elId) ? { ...b, elId: idMap.get(b.elId)! } : null;
            });
        }
        return validateElement(c);
    });
    // 光组副本：重生成 groupId 并同步平移 origin / target，避免与原件联动
    rekeyLightClones(clones, src, idMap);
    state.model.elements.push(...clones);
    sanitizeClipLinks(state.model.elements);
    renderAll(); setSelection(clones.map(c => c.id)); commit();
}

/** Alt+拖动时先复制一份再拖副本：与原件同坐标，返回副本供拖动交互使用 */
export function cloneSelectedInPlace(): CanvasElement[] {
    const src = selectedEls();
    if (!src.length) return [];
    const idMap = new Map(src.map(e => [e.id, uid('el')]));
    const clones = src.map(e => {
        const c = deepCopy(e);
        c.id = idMap.get(e.id)!;
        // 与原件完全重合，zIndex 提到最上层方便随后单独选取
        c.zIndex = nextZIndex();
        c.locked = false;
        c.groupId = null; c.linkId = null;
        c.componentId = null; c.componentInstanceId = null; c.componentSourceId = null;
        if (c.clipId) {
            if (idMap.has(c.clipId)) c.clipId = idMap.get(c.clipId)!;
            else delete c.clipId;
        }
        if (c.dimension?.bindings) {
            c.dimension.bindings = c.dimension.bindings.map(b => {
                if (!b) return null;
                return idMap.has(b.elId) ? { ...b, elId: idMap.get(b.elId)! } : null;
            });
        }
        return validateElement(c);
    });
    rekeyLightClones(clones, src, idMap);
    state.model.elements.push(...clones);
    sanitizeClipLinks(state.model.elements);
    renderAll();
    commit();
    return clones;
}

export function toggleLock(): void {
    const els = selectedEls(); if (!els.length) return;
    const allLocked = els.every(e => e.locked);
    els.forEach(e => { e.locked = !allLocked; syncElement(e.id); });
    updateUI(); commit();
}

export function toggleExportVisibility(): void {
    const els = selectedEls(); if (!els.length) return;
    const visible = $<HTMLInputElement>('chkExportVisible').checked;
    els.forEach(e => { e.exportVisible = visible; syncElement(e.id); });
    commit();
}

export function centerOnCanvas(): void {
    const els = selectedEls().filter(e => !e.locked);
    if (!els.length) return;
    const box = selectionAABB();
    if (!box) return;
    const dx = (state.model.canvas.w - box.w) / 2 - box.left;
    const dy = (state.model.canvas.h - box.h) / 2 - box.top;
    els.forEach(e => { e.x = round2(e.x + dx); e.y = round2(e.y + dy); });
    syncElementsTransform(els.map(e => e.id));
    if (els.length === 1) syncGeoInputs(els[0]);
    commit();
}

export function updateGeo(type: 'x' | 'y' | 'w' | 'h' | 'r'): void {
    if (state.selection.length !== 1) return;
    const el = getEl(state.selection[0]);
    if (!el) return;
    if (el.locked) { toast('元素已锁定，无法修改', 'error'); updatePropPanel(el); return; }
    const map = { x: 'geoX', y: 'geoY', w: 'geoW', h: 'geoH', r: 'geoR' } as const;
    const value = finite($<HTMLInputElement>(map[type]).value, NaN);
    if (Number.isNaN(value)) return;
    const ratioLocked = state.geoRatioLocked && el.type !== 'line';
    const ratio = ratioLocked ? el.w / Math.max(1, lineHeightFor(el)) : state.geoRatio;
    if (ratioLocked) state.geoRatio = ratio;
    const oldW = el.w, oldH = lineHeightFor(el);
    const visualBase = ratioLocked && (type === 'w' || type === 'h')
        ? { strokeWidth: el.stroke ? el.stroke.width : 0, lineWidth: el.line ? el.line.width : 0, borderRadius: el.borderRadius || 0 }
        : null;
    if (type === 'x') el.x = value;
    else if (type === 'y') el.y = value;
    else     if (type === 'w') {
        el.w = Math.max(1, value);
        if (ratioLocked) {
            el.h = round2(Math.max(1, el.w / ratio));
            const partner = $<HTMLInputElement>('geoH');
            if (document.activeElement !== partner) partner.value = String(Math.round(el.h));
        }
    } else if (type === 'h') {
        el.h = Math.max(1, value);
        if (ratioLocked) {
            el.w = round2(Math.max(1, el.h * ratio));
            const partner = $<HTMLInputElement>('geoW');
            if (document.activeElement !== partner) partner.value = String(Math.round(el.w));
        }
    } else if (type === 'r') { el.rotation = value; }
    if (visualBase) scaleVisualStyle(el, visualBase, visualStrokeScale(el.w / oldW, lineHeightFor(el) / oldH));
    if (el.type === 'text' && (type === 'w' || type === 'h') && el.text!.sizeMode !== 'fixed') {
        rememberTextAutoMode(el);
        el.text!.sizeMode = 'fixed';
        $<HTMLSelectElement>('textSizeMode').value = 'fixed';
    }
    if (el.type === 'text') updateTextStats(el);
    if (syncBoundDimensions(state.model.elements, el => syncElement(el.id))) renderAll();
    if (type === 'w' || type === 'h') syncElement(el.id);
    else syncElementTransform(el.id);
    drawMeasure();
    scheduleCommit();
}

export function updatePivotInput(axis: 'x' | 'y'): void {
    if (state.selection.length !== 1) return;
    const el = getEl(state.selection[0]);
    if (!el || el.locked) { if (el) syncPivotInputs(el); return; }
    const v = finite($<HTMLInputElement>(axis === 'x' ? 'pivotXInput' : 'pivotYInput').value, 50);
    if (axis === 'x') setPivot(el, v / 100, el.pivotY, true);
    else setPivot(el, el.pivotX, v / 100, true);
    syncElementTransform(el.id);
    syncGeoInputs(el);
    drawMeasure();
    scheduleCommit();
}

export function resetPivot(): void {
    const els = selectedEls().filter(e => !e.locked);
    if (!els.length) return;
    els.forEach(el => {
        setPivot(el, 0.5, 0.5, true);
        syncElementTransform(el.id);
    });
    if (els.length === 1) syncGeoInputs(els[0]);
    drawMeasure();
    commit();
    toast('旋转中心已复位到元素正中', 'success');
}

export function moveSelected(dx: number, dy: number): void {
    const els = selectedEls().filter(e => !e.locked);
    if (!els.length) return;
    els.forEach(e => { e.x = round2(e.x + dx); e.y = round2(e.y + dy); });
    syncElementsTransform(els.map(e => e.id));
    syncBoundRimLights(els.map(e => e.id));
    if (els.length === 1) syncGeoInputs(els[0]);
    drawMeasure();
    scheduleCommit(160);
}

export function setCanvasSizePx(widthPx: number, heightPx: number): void {
    const c = state.model.canvas;
    c.w = Math.round(clamp(widthPx, 1, MAX_CANVAS_SIDE) * 100) / 100;
    c.h = Math.round(clamp(heightPx, 1, MAX_CANVAS_SIDE) * 100) / 100;
    syncCanvasSize();
    drawMeasure();
    scheduleCommit();
}

export function resizeCanvasSize(source?: string): void {
    const c = state.model.canvas;
    const unit = state.moveStepUnit || 'px';
    let w = lengthInputToPx($<HTMLInputElement>('canvasW').value, c.w, unit);
    let h = lengthInputToPx($<HTMLInputElement>('canvasH').value, c.h, unit);
    w = clamp(w, 1, MAX_CANVAS_SIDE); h = clamp(h, 1, MAX_CANVAS_SIDE);
    if (state.canvasRatioLocked) {
        if (source === 'w') h = clamp(w / state.canvasRatio, 1, MAX_CANVAS_SIDE);
        else if (source === 'h') w = clamp(h * state.canvasRatio, 1, MAX_CANVAS_SIDE);
    }
    setCanvasSizePx(w, h);
}