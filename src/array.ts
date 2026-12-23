/* 阵列复制：把选区按行列间距批量复制 */
import { state } from './state';
import type { CanvasElement } from './types';
import { $, round2, toast, uid, deepCopy } from './utils';
import { nextZIndex, rekeyLightClones, selectedEls, validateElement, sanitizeClipLinks } from './model';
import { selectionAABB } from './geometry';
import { renderAll } from './render';
import { setSelection } from './selection';
import { commit } from './history';
import { arrayOffsets, normalizeArrayOptions } from './array-core';
import type { ArrayOffset } from './array-core';

export function openArrayModal(): void {
    const sel = selectedEls();
    if (!sel.length) { toast('请先选中要阵列复制的物件', 'error'); return; }
    $('arrayModal').style.display = 'flex';
}

function cloneForOffset(src: CanvasElement[], offset: ArrayOffset): CanvasElement[] {
    const idMap = new Map(src.map(e => [e.id, uid('el')]));
    const groupMap = new Map<string, string>();
    const clones = src.map(e => {
        const c = deepCopy(e);
        c.id = idMap.get(e.id)!;
        c.x = round2(c.x + offset.x);
        c.y = round2(c.y + offset.y);
        c.zIndex = nextZIndex();
        c.locked = false;
        c.linkId = null; c.componentId = null; c.componentInstanceId = null; c.componentSourceId = null;
        if (e.groupId) {
            let gid = groupMap.get(e.groupId);
            if (!gid) { gid = uid('grp'); groupMap.set(e.groupId, gid); }
            c.groupId = gid;
        } else c.groupId = null;
        if (c.clipId) {
            if (idMap.has(c.clipId)) c.clipId = idMap.get(c.clipId)!;
            else delete c.clipId;
        }
        return validateElement(c);
    });
    rekeyLightClones(clones, src, idMap);
    return clones;
}

export function applyArrayDuplicate(): void {
    const src = selectedEls();
    if (!src.length) { toast('请先选中要阵列复制的物件', 'error'); return; }
    const box = selectionAABB();
    if (!box) return;
    const opt = normalizeArrayOptions({
        rows: Number($<HTMLInputElement>('arrayRows').value),
        cols: Number($<HTMLInputElement>('arrayCols').value),
        gapX: Number($<HTMLInputElement>('arrayGapX').value),
        gapY: Number($<HTMLInputElement>('arrayGapY').value)
    });
    if (opt.rows === 1 && opt.cols === 1) { toast('行数与列数至少有一个大于 1', 'error'); return; }
    const offsets = arrayOffsets(box.w, box.h, opt);
    if (!offsets.length) return;
    const clones: CanvasElement[] = [];
    offsets.forEach(offset => clones.push(...cloneForOffset(src, offset)));
    state.model.elements.push(...clones);
    sanitizeClipLinks(state.model.elements);
    renderAll();
    setSelection(clones.map(c => c.id));
    commit();
    $('arrayModal').style.display = 'none';
    toast(`已阵列复制 ${clones.length} 个物件（${opt.rows} 行 × ${opt.cols} 列）`, 'success');
}
