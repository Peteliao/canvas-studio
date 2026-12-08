/* 剪切蒙版：建立 / 释放（纯编排，动态引入渲染与历史避免循环依赖） */
import { state } from './state';
import { selectedEls, sanitizeClipLinks } from './model';
import { toast } from './utils';

async function refreshAfterChange(message: string): Promise<void> {
    const [{ renderAll }, { commit }, { updateUI }] = await Promise.all([
        import('./render'), import('./history'), import('./panel')
    ]);
    renderAll();
    updateUI();
    commit();
    toast(message, 'success');
}

/** 选中最上层物件作为蒙版轮廓，其余选中物件被其剪切 */
export async function createClipMask(): Promise<void> {
    const els = selectedEls().slice().sort((a, b) => a.zIndex - b.zIndex);
    if (els.length < 2) { toast('请至少选中两个物件：最上层会作为蒙版轮廓', 'error'); return; }
    const mask = els[els.length - 1];
    const targets = els.slice(0, -1);
    targets.forEach(el => { el.clipId = mask.id; });
    // 蒙版本身不再套用其它蒙版，避免链式隐藏
    delete mask.clipId;
    sanitizeClipLinks(state.model.elements);
    await refreshAfterChange(`已建立剪切蒙版：${mask.name || '最上层物件'}（剪切 ${targets.length} 个物件）`);
}

export async function releaseClipMask(): Promise<void> {
    const selected = selectedEls();
    if (!selected.length) { toast('请先选中带有剪切蒙版的物件', 'error'); return; }
    const selectedIds = new Set(selected.map(el => el.id));
    let count = 0;
    selected.forEach(el => { if (el.clipId) { delete el.clipId; count++; } });
    // 选中蒙版元素时，同时释放所有引用它的目标
    state.model.elements.forEach(el => {
        if (el.clipId && selectedIds.has(el.clipId)) { delete el.clipId; count++; }
    });
    if (!count) { toast('所选物件没有可释放的剪切蒙版', 'error'); return; }
    await refreshAfterChange(`已释放 ${count} 处剪切蒙版`);
}
