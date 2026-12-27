import { state } from './state';
import type { CanvasElement, ImageFit, ImageRef } from './types';
import { $, loadImage, round2, toast, uid } from './utils';
import { decodeImageFile, type DecodedImage, type DecodedPsdLayer } from './imageimport';
import { buildElement, getEl, selectedEls } from './model';
import { renderAll, syncElement } from './render';
import { commit, scheduleCommit } from './history';
import { canvasCenterFor } from './view';
import { setSelection } from './selection';
import { putAsset } from './db';
import { clientToWorld } from './interaction';
import { isSvgDataURL, svgUniformFill } from './svg-edit';
import { withImageFit } from './image-fit';
import { openCropModal } from './cropper';
import { openQrModal, qrLoadSelectedImage } from './qr';

export function addImage(): void { $<HTMLInputElement>('imageInput').click(); }

export function updateImageFit(fit: ImageFit): void {
    const el = selectedEls().find(e => e.type === 'image' && e.image && !e.locked);
    if (!el) return;
    el.image = withImageFit(el.image!, fit);
    syncElement(el.id);
    scheduleCommit();
}

export function imageOriginalRatio(ref: ImageRef, naturalW: number, naturalH: number): number {
    if (ref.crop && ref.crop.w > 0 && ref.crop.h > 0) return ref.crop.w / ref.crop.h;
    return naturalH > 0 && naturalW > 0 ? naturalW / naturalH : 1;
}

export function openSelectedImageCrop(): void {
    const el = selectedEls().find(e => e.type === 'image' && e.image);
    if (!el) { toast('请先选中一张图片', 'error'); return; }
    openCropModal(el.id);
}

/** 保持当前宽度，按原始图片（或当前裁剪区域）的宽高比调整高度 */
export async function restoreSelectedImageRatio(): Promise<void> {
    const el = selectedEls().find(e => e.type === 'image' && e.image && !e.locked);
    if (!el || !el.image) { toast('请先选中一张未锁定的图片', 'error'); return; }
    const id = el.id;
    const ref = el.image;
    const src = state.assets[ref.originalAssetId] || state.assets[ref.assetId];
    if (!src) { toast('未找到该图片的原图资源', 'error'); return; }
    try {
        const img = await loadImage(src);
        const target = getEl(id);
        if (!target || !target.image || target.locked) return;
        const naturalW = img.naturalWidth || img.width, naturalH = img.naturalHeight || img.height;
        const ratio = imageOriginalRatio(target.image, naturalW, naturalH);
        target.h = Math.max(1, round2(target.w / ratio));
        syncElement(target.id);
        const geoH = $<HTMLInputElement>('geoH');
        if (document.activeElement !== geoH) geoH.value = String(Math.round(target.h));
        scheduleCommit();
        toast('已恢复原图比例', 'success');
    } catch { toast('原图尺寸读取失败，无法恢复比例', 'error'); }
}

export function openSelectedImageQrScan(): void {
    const el = selectedEls().find(e => e.type === 'image' && e.image);
    if (!el) { toast('请先选中一张图片', 'error'); return; }
    openQrModal({ initialTab: 'scan' });
    void qrLoadSelectedImage();
}

export async function handleImageUpload(input: HTMLInputElement): Promise<void> {
    const file = input.files && input.files[0];
    input.value = '';
    if (!file) return;
    const projectId = state.projectId;
    try {
        const decoded = await decodeImageFile(file);
        if (projectId !== state.projectId) { toast('项目已切换，已取消图片导入', 'error'); return; }
        await insertDecodedImage(file.name, decoded);
    } catch (e) {
        toast('图片载入失败：' + (e as Error).message, 'error');
    }
}

export async function insertDecodedImage(fileName: string, decoded: DecodedImage, clientX?: number, clientY?: number): Promise<boolean> {
    const projectId = state.projectId;
    const layers = decoded.layers?.length ? decoded.layers : null;
    const maxDim = layers ? 800 : 400;
    const scale = Math.min(1, maxDim / Math.max(1, decoded.width, decoded.height));
    const width = Math.max(1, round2(decoded.width * scale));
    const height = Math.max(1, round2(decoded.height * scale));
    const world = clientX === undefined ? canvasCenterFor(width, height) : clientToWorld(clientX, clientY!);
    const originX = world.x;
    const originY = world.y;
    const assetIds = new Map<string, string>();
    const resources: { key: string; dataURL: string | null }[] = layers
        ? layers.map(layer => ({ key: layer.key, dataURL: layer.dataURL }))
        : [{ key: 'composite', dataURL: decoded.dataURL }];
    for (const resource of resources) {
        if (!resource.dataURL) throw new Error('图片数据为空');
        const assetId = uid('img');
        if (!await putAsset(assetId, resource.dataURL)) {
            toast('图片资源保存失败，请检查浏览器存储权限后重试', 'error');
            return false;
        }
        assetIds.set(resource.key, assetId);
        if (projectId !== state.projectId) { toast('项目已切换，已取消图片导入', 'error'); return false; }
    }
    const elements: CanvasElement[] = [];
    const groupIds = new Map<string, string>();
    const addLayer = (layer: DecodedPsdLayer): void => {
        const el = buildElement('image', round2(originX + layer.left * scale), round2(originY + layer.top * scale));
        el.w = Math.max(1, round2(layer.width * scale));
        el.h = Math.max(1, round2(layer.height * scale));
        const assetId = assetIds.get(layer.key)!;
        el.image = { assetId, originalAssetId: assetId, crop: null };
        el.name = layer.name.slice(0, 80);
        el.visible = layer.visible;
        el.opacity = layer.opacity;
        el.blendMode = layer.blendMode;
        if (layer.groupKey) {
            let groupId = groupIds.get(layer.groupKey);
            if (!groupId) { groupId = uid('grp'); groupIds.set(layer.groupKey, groupId); }
            el.groupId = groupId;
        }
        elements.push(el);
    };
    if (layers) layers.slice().reverse().forEach(addLayer);
    else {
        const el = buildElement('image', round2(originX), round2(originY));
        el.w = width; el.h = height;
        const assetId = assetIds.get('composite')!;
        el.image = { assetId, originalAssetId: assetId, crop: null };
        el.svgEditable = isSvgDataURL(decoded.dataURL!);
        const svgFill = el.svgEditable ? svgUniformFill(decoded.dataURL!) : null;
        if (svgFill) {
            el.fill.enabled = true;
            el.fill.color = svgFill;
        }
        el.name = fileName.slice(0, 60);
        elements.push(el);
    }
    state.model.elements.push(...elements);
    renderAll(); setSelection(elements.map(el => el.id)); commit();
    if (layers) {
        const groups = decoded.groupCount ? ` · ${decoded.groupCount} 个组` : '';
        const notice = decoded.notice ? `；${decoded.notice}` : '';
        toast(`PSD 已导入 ${elements.length} 个图层${groups}${notice}`, 'success');
    } else if (decoded.notice) toast(`${decoded.notice}；已插入合成图`, 'success');
    else if (elements[0].svgEditable) toast('SVG 已插入，选中后按 Ctrl+Shift+G 可解组为原生矢量元素', 'success');
    else toast('图片已插入，双击可二次裁剪', 'success');
    return true;
}
