import { TYPE_LABELS } from './constants';
import { state } from './state';
import { $, appPrompt, elementIconEl, iconEl, toast, uid } from './utils';
import { expandAtomicUnits, getEl, sanitizeClipLinks, sanitizeLightBindings, selectedEls, sortedElements } from './model';
import { applySelectionClasses, renderAll, syncElement } from './render';
import { commit } from './history';
import { normalizeZFromOrder } from './geometry';
import { setSelection } from './selection';
import { updateUI } from './panel';
import { setInspectorFolded, switchTab } from './tools';
import { matchesLayerFilter, rangeIds, type LayerTypeFilter } from './layer-filter';
import { clipMaskIdSet } from './clip-mask';
import type { CanvasElement } from './types';
import { ungroupSvgImage } from './svg-ungroup';

function layerIcon(el: CanvasElement): SVGElement { return el.groupId ? iconEl('group') : elementIconEl(el.type); }

let layerAnchorId: string | null = null;

export function renderLayerList(): void {
    const host = $('layerList');
    const q = $<HTMLInputElement>('layerSearch').value || '';
    const type = ($<HTMLSelectElement>('layerTypeFilter').value || '') as LayerTypeFilter;
    host.textContent = '';
    const list = sortedElements().slice().reverse();
    const filtered = list.filter(e => matchesLayerFilter(e, q, type));
    $('layerCountBadge').textContent = String(state.model.elements.length);
    if (!filtered.length) {
        const d = document.createElement('div'); d.className = 'layer-empty';
        d.textContent = q || type ? '没有匹配的图层' : '画布上还没有元素';
        host.appendChild(d); return;
    }
    const sel = new Set(state.selection);
    const maskIds = clipMaskIdSet(state.model.elements);
    filtered.forEach(el => {
        const row = document.createElement('div');
        row.className = 'layer-row' + (sel.has(el.id) ? ' selected' : '') + (el.visible ? '' : ' hidden-layer');
        row.dataset.id = el.id; row.draggable = !el.locked;
        row.setAttribute('role', 'option'); row.setAttribute('aria-selected', String(sel.has(el.id)));
        row.tabIndex = 0;
        if (el.groupId) {
            const ind = document.createElement('div'); ind.className = 'group-indent'; row.appendChild(ind);
        }
        const thumb = document.createElement('div'); thumb.className = 'layer-thumb';
        thumb.appendChild(layerIcon(el)); row.appendChild(thumb);
        const meta = document.createElement('div'); meta.className = 'layer-meta';
        const nm = document.createElement('div'); nm.className = 'layer-name'; nm.textContent = el.name || TYPE_LABELS[el.type];
        const sub = document.createElement('div'); sub.className = 'layer-sub';
        const clipNote = el.clipId ? ' · 剪切' : maskIds.has(el.id) ? ' · 蒙版' : '';
        sub.textContent = `${TYPE_LABELS[el.type] || el.type} · ${Math.round(el.w)}×${Math.round(el.h)}` + (el.groupId ? ' · 组内' : '') + (el.componentId ? (el.componentInstanceId ? ' · 组件实例' : ' · 组件主件') : '') + clipNote;
        meta.appendChild(nm); meta.appendChild(sub); row.appendChild(meta);
        const act = document.createElement('div'); act.className = 'layer-actions';
        const mk = (icon: string, title: string, fn: () => void, danger?: boolean) => {
            const b = document.createElement('button'); b.className = 'layer-mini' + (danger ? ' danger' : '');
            b.title = title; b.setAttribute('aria-label', title); b.appendChild(iconEl(icon));
            b.addEventListener('click', ev => { ev.stopPropagation(); fn(); });
            act.appendChild(b); return b;
        };
        mk(el.visible ? 'eye' : 'eye-off', el.visible ? '隐藏图层' : '显示图层', () => toggleLayerVisible(el.id));
        mk(el.locked ? 'lock' : 'unlock', el.locked ? '解锁图层' : '锁定图层', () => toggleLayerLock(el.id));
        mk('tag', '重命名', () => renameLayer(el.id));
        mk('trash', '删除图层', () => deleteLayer(el.id), true);
        row.appendChild(act);
        row.addEventListener('click', e => {
            if (e.shiftKey && layerAnchorId) {
                const range = rangeIds(filtered.map(item => item.id), layerAnchorId, el.id);
                if (range) {
                    setSelection(expandGroupIds(range));
                    setInspectorFolded(false);
                    switchTab('layers');
                    return;
                }
            }
            const multi = e.ctrlKey || e.metaKey;
            const ids = multi ? state.selection.slice() : [];
            const i = ids.indexOf(el.id);
            if (i >= 0) ids.splice(i, 1); else ids.push(el.id);
            layerAnchorId = el.id;
            setSelection(expandGroupIds(ids));
            setInspectorFolded(false);
            switchTab('layers');
        });
        row.addEventListener('dblclick', () => renameLayer(el.id));
        row.addEventListener('keydown', e => {
            if (e.target !== row) { e.stopPropagation(); return; }
            if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); row.click(); }
            else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); e.stopPropagation(); deleteLayer(el.id); }
        });
        row.addEventListener('dragstart', e => {
            e.dataTransfer!.setData('text/plain', el.id);
            e.dataTransfer!.effectAllowed = 'move';
            row.style.opacity = '.5';
        });
        row.addEventListener('dragend', () => { row.style.opacity = ''; });
        row.addEventListener('dragover', e => { e.preventDefault(); row.classList.add('drag-over'); });
        row.addEventListener('dragleave', () => row.classList.remove('drag-over'));
        row.addEventListener('drop', e => {
            e.preventDefault(); row.classList.remove('drag-over');
            const srcId = e.dataTransfer!.getData('text/plain');
            if (srcId && srcId !== el.id) reorderLayer(srcId, el.id);
        });
        host.appendChild(row);
    });
}

function reorderLayer(srcId: string, targetId: string): void {
    const order = sortedElements();
    const from = order.findIndex(e => e.id === srcId);
    if (from < 0) return;
    const [moved] = order.splice(from, 1);
    const to = order.findIndex(e => e.id === targetId);
    order.splice(to < 0 ? order.length : to, 0, moved);
    normalizeZFromOrder(order);
    renderAll(); applySelectionClasses(); commit();
    toast('图层顺序已调整', 'success');
}

function toggleLayerVisible(id: string): void {
    const el = getEl(id); if (!el) return;
    el.visible = !el.visible; syncElement(id); renderLayerList(); commit();
}

function toggleLayerLock(id: string): void {
    const el = getEl(id); if (!el) return;
    el.locked = !el.locked; syncElement(id); renderLayerList(); updateUI(); commit();
}

async function renameLayer(id: string): Promise<void> {
    const el = getEl(id); if (!el) return;
    const name = await appPrompt('输入图层名称：', el.name || TYPE_LABELS[el.type], { title: '重命名图层' });
    if (!name) return;
    el.name = name.trim().slice(0, 80) || el.name;
    renderLayerList(); commit(); toast('已重命名', 'success');
}

export function renameSelected(): void {
    if (state.selection.length !== 1) { toast('请先选中一个图层', 'error'); return; }
    renameLayer(state.selection[0]);
}

function deleteLayer(id: string): void {
    const el = getEl(id); if (!el) return;
    if (el.locked) { toast('图层已锁定，无法删除', 'error'); return; }
    // 光组按原子联动单元整体删除，避免残留散件
    const unit = new Set(expandAtomicUnits([id]));
    state.model.elements = state.model.elements.filter(e => !unit.has(e.id));
    sanitizeClipLinks(state.model.elements);
    sanitizeLightBindings(state.model.elements);
    state.selection = state.selection.filter(x => !unit.has(x));
    if (layerAnchorId && unit.has(layerAnchorId)) layerAnchorId = null;
    renderAll(); updateUI(); commit();
}

/* -------------------- N2 组合 / 解组 -------------------- */
export function expandGroupIds(ids: string[]): string[] {
    const out = new Set(ids);
    const groups = new Set(ids.map(getEl).filter((e): e is CanvasElement => !!e).map(e => e.groupId).filter((g): g is string => !!g));
    if (!groups.size) return ids.slice();
    state.model.elements.forEach(e => { if (e.groupId && groups.has(e.groupId)) out.add(e.id); });
    return Array.from(out);
}

export function groupSelected(): void {
    const els = selectedEls();
    if (els.length < 2) { toast('请至少选中两个元素再组合', 'error'); return; }
    if (els.some(el => !!el.componentId)) { toast('组件主件或实例请先脱离组件再组合', 'error'); return; }
    const gid = uid('grp');
    els.forEach(e => { e.groupId = gid; syncElement(e.id); });
    renderAll(); applySelectionClasses(); commit();
    toast(`已将 ${els.length} 个元素组合`, 'success');
}

export function ungroupSelected(): void {
    const sel = selectedEls();
    // SVG 图片解组：直接展开为原生可编辑矢量元素（无需先成组，一次 Ctrl+Shift+G 即可）
    const svgEls = sel.filter(e => {
        if (e.type !== 'image' || !e.image) return false;
        const src = state.assets[e.image.originalAssetId] || state.assets[e.image.assetId] || '';
        return !!e.svgEditable || /^data:image\/svg\+xml[;,]/i.test(src);
    });
    const els = sel.filter(e => !!e.groupId);
    if (!svgEls.length && !els.length) { toast('选中的元素不在组合中', 'error'); return; }
    if (els.some(el => !!el.componentId)) { toast('组件实例请使用「脱离组件」，不要直接解组', 'error'); return; }
    const removedSvgIds = new Set<string>();
    const expandedIds: string[] = [];
    for (const imgEl of svgEls) {
        const native = ungroupSvgImage(imgEl);
        if (!native || !native.length) continue;
        const idx = state.model.elements.findIndex(e => e.id === imgEl.id);
        if (idx < 0) continue;
        state.model.elements.splice(idx, 1, ...native);
        removedSvgIds.add(imgEl.id);
        native.forEach(e => expandedIds.push(e.id));
    }
    els.forEach(e => { if (!removedSvgIds.has(e.id)) { e.groupId = null; syncElement(e.id); } });
    if (removedSvgIds.size) {
        sanitizeClipLinks(state.model.elements);
        sanitizeLightBindings(state.model.elements);
        layerAnchorId = null;
    }
    if (expandedIds.length) {
        state.selection = state.selection.filter(id => !removedSvgIds.has(id)).concat(expandedIds);
    }
    renderAll(); applySelectionClasses(); commit();
    if (expandedIds.length) toast(`SVG 已解组为 ${expandedIds.length} 个原生矢量元素`, 'success');
    else toast(`已解组 ${els.length} 个元素`, 'success');
}

export function expandAllGroups(): void {
    const ids = expandGroupIds(state.selection.length ? state.selection : state.model.elements.map(e => e.id));
    setSelection(ids); setInspectorFolded(false); switchTab('layers');
    toast('已展开全部组合', 'success');
}