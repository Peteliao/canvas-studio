/* 统一「置入图片」弹窗：从画布已有图片或本地文件，把图片置入形状 / 闭合路径。
 * 两种置入方式：
 *  - fill：把图片设为目标元素的 el.image（按轮廓 / 闭合路径裁切，渲染与导出全链路一致）
 *  - clip：新建独立图片元素，目标闭合路径作为剪切蒙版轮廓（clipId） */
import { state } from './state';
import { $, loadImage, readFileAsDataURL, toast, uid } from './utils';
import { buildElement, getEl, selectedEls } from './model';

import { syncElement, renderAll } from './render';
import { commit } from './history';
import { putAsset } from './db';
import { isSvgDataURL, svgUniformFill } from './svg-edit';
import { closeModal } from './cropper';
import { runBusy } from './busy';

export type PlaceImageMode = 'fill' | 'clip';
interface ImageSource { assetId: string; originalAssetId: string; dataURL: string; name: string; }
let targetId: string | null = null;
let mode: PlaceImageMode = 'fill';

/** 收集当前画布上已放置的图片（按 assetId 去重，供「在当前工作区选择内容」使用） */
export function canvasImageSources(): ImageSource[] {
    const seen = new Set<string>();
    const out: ImageSource[] = [];
    state.model.elements.forEach(el => {
        if (!el.image) return;
        const assetId = el.image.assetId;
        const originalAssetId = el.image.originalAssetId || assetId;
        const dataURL = state.assets[assetId] || state.assets[originalAssetId];
        if (!dataURL || seen.has(assetId)) return;
        seen.add(assetId);
        out.push({ assetId, originalAssetId, dataURL, name: el.name || '图片' });
    });
    return out;
}

function renderSources(): void {
    const grid = $('placeImageGrid');
    grid.textContent = '';
    const sources = canvasImageSources();
    if (!sources.length) {
        const empty = document.createElement('div');
        empty.className = 'place-image-empty';
        empty.textContent = '当前画布还没有图片元素，可先插入图片，或从下方「本地文件」选择';
        grid.appendChild(empty);
        return;
    }
    sources.forEach(src => {
        const item = document.createElement('button');
        item.type = 'button';
        item.className = 'place-image-item';
        item.title = `置入「${src.name}」`;
        const img = document.createElement('img');
        img.className = 'place-image-thumb';
        img.src = src.dataURL;
        img.alt = src.name;
        const label = document.createElement('span');
        label.className = 'place-image-name';
        label.textContent = src.name;
        item.append(img, label);
        item.addEventListener('click', () => {
            const pid = state.projectId;
            applyPickedSource(src, targetId, mode);
            if (state.projectId === pid) closeModal('placeImageModal');
        });
        grid.appendChild(item);
    });
}

function syncModeButtons(): void {
    $('placeImageModeSeg').querySelectorAll<HTMLElement>('[data-place-mode]').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.placeMode === mode);
    });
}

/** 打开置入图片弹窗；target 为形状或闭合路径 */
export function openPlaceImageModal(elId?: string | null, initialMode: PlaceImageMode = 'fill'): void {
    const target = elId ? getEl(elId) : selectedEls()[0];
    if (!target) { toast('请先选中一个形状或闭合路径', 'error'); return; }
    if (target.locked) { toast('所选物件已锁定，无法置入图片', 'error'); return; }
    targetId = target.id;
    mode = initialMode;
    const isClosedCurve = target.type === 'curve' && !!target.curve?.closed;
    const clipBtn = $('placeImageModeSeg').querySelector<HTMLElement>('[data-place-mode="clip"]');
    if (clipBtn) clipBtn.style.display = isClosedCurve ? '' : 'none';
    if (!isClosedCurve && mode === 'clip') mode = 'fill';
    syncModeButtons();
    renderSources();
    $('placeImageModal').style.display = 'flex';
}

export function setPlaceImageMode(next: PlaceImageMode): void {
    mode = next;
    syncModeButtons();
}

function applyImageFill(el: ReturnType<typeof getEl>, assetId: string, originalAssetId: string, dataURL: string): void {
    if (!el) return;
    el.image = { assetId, originalAssetId, crop: null };
    el.svgEditable = isSvgDataURL(dataURL);
    if (el.svgEditable) {
        const fill = svgUniformFill(dataURL);
        if (fill) { el.fill.enabled = true; el.fill.color = fill; }
    }
    // 闭合路径置入图片时确保路径处于闭合填充状态，命中测试与导出一致
    if (el.type === 'curve' && el.curve) { el.curve.closed = true; el.curve.filled = true; }
    syncElement(el.id);
}

/** 以闭合路径为剪切蒙版轮廓，新建一张对齐路径包围盒的图片元素 */
function applyImageClipMask(curve: NonNullable<ReturnType<typeof getEl>>, assetId: string, originalAssetId: string): void {
    const img = buildElement('image', curve.x, curve.y);
    img.w = curve.w; img.h = curve.h;
    img.rotation = curve.rotation; img.skewX = curve.skewX; img.skewY = curve.skewY;
    img.flipX = curve.flipX; img.flipY = curve.flipY;
    img.pivotX = curve.pivotX; img.pivotY = curve.pivotY;
    img.zIndex = curve.zIndex + 0.5;
    img.name = '剪切蒙版图片';
    img.image = { assetId, originalAssetId, crop: null };
    img.clipId = curve.id;
    state.model.elements.push(img);
    renderAll();
}

function applyPickedSource(src: ImageSource, elId: string | null, placeMode: PlaceImageMode): void {
    const el = elId ? getEl(elId) : null;
    if (!el) { toast('目标元素已不存在', 'error'); return; }
    if (placeMode === 'clip' && el.type === 'curve' && el.curve?.closed) {
        applyImageClipMask(el, src.assetId, src.originalAssetId);
        commit();
        toast('已按闭合路径建立剪切蒙版图片', 'success');
        return;
    }
    applyImageFill(el, src.assetId, src.originalAssetId, src.dataURL);
    commit();
    toast('图片已置入，可双击继续裁剪', 'success');
}

/** 从本地文件选择并置入 */
export function placeImageFromFile(input: HTMLInputElement): Promise<void> {
    return runBusy(() => placeImageFromFileInner(input));
}

async function placeImageFromFileInner(input: HTMLInputElement): Promise<void> {
    const file = input.files && input.files[0];
    input.value = '';
    if (!file) return;
    const elId = targetId, placeMode = mode, projectId = state.projectId;
    const el = elId ? getEl(elId) : null;
    if (!el) { toast('目标元素已不存在', 'error'); return; }
    try {
        const dataURL = await readFileAsDataURL(file);
        await loadImage(dataURL);
        if (projectId !== state.projectId) { toast('项目已切换，图片置入已取消', 'error'); return; }
        const assetId = uid('img');
        if (!await putAsset(assetId, dataURL)) { toast('图片资源保存失败', 'error'); return; }
        if (projectId !== state.projectId) { toast('项目已切换，图片置入已取消', 'error'); return; }
        const src: ImageSource = { assetId, originalAssetId: assetId, dataURL, name: file.name || '图片' };
        applyPickedSource(src, elId, placeMode);
        closeModal('placeImageModal');
    } catch (e) { toast('图片载入失败：' + (e as Error).message, 'error'); }
}
