import { state } from './state';
import { $, clamp, loadImage, readFileAsDataURL, toast, uid } from './utils';
import { curvePathD, getEl } from './model';
import { shapePoints } from './shapes';
import { lineHeightFor } from './style';
import { syncElement } from './render';
import { commit } from './history';
import { putAsset } from './db';
import type { CanvasElement, CropState, ImageRef } from './types';
import { isSvgDataURL, svgUniformFill } from './svg-edit';
import { runBusy } from './busy';

/** 裁剪输出像素上限，避免超大原图在离屏 Canvas 合成时 OOM */
const MAX_CROP_PIXELS = 4096 * 4096;

let cropState: CropState | null = null;
let cropTargetId: string | null = null;
let cropConfirming = false;
let cropSession = 0;

export function openCropModal(elId: string): void {
    const el = getEl(elId);
    if (!el) return;
    const src = el.image ? state.assets[el.image.originalAssetId] : null;
    if (!src) { replaceImage(el.id); return; }
    showCrop(src, el);
}

export function replaceImage(elId: string | null = cropState?.elId || state.selection[0] || null): void {
    cropTargetId = elId;
    if (!elId) { toast('请先选中一个元素', 'error'); return; }
    $<HTMLInputElement>('cropFileInput').click();
}

export function handleCropFile(input: HTMLInputElement): Promise<void> {
    return runBusy(() => handleCropFileInner(input));
}

async function handleCropFileInner(input: HTMLInputElement): Promise<void> {
    const file = input.files && input.files[0];
    input.value = '';
    if (!file) return;
    const session = cropSession, projectId = state.projectId;
    const targetId = cropState ? cropState.elId : cropTargetId;
    cropTargetId = null;
    if (!targetId) { toast('请先选中一个元素', 'error'); return; }
    try {
        const dataURL = await readFileAsDataURL(file);
        await loadImage(dataURL);
        const el = getEl(targetId);
        if (!el) { toast('目标元素已不存在', 'error'); return; }
        const assetId = uid('img');
        if (!await putAsset(assetId, dataURL)) { toast('图片资源保存失败，请检查浏览器存储权限后重试', 'error'); return; }
        if (session !== cropSession || projectId !== state.projectId) return;
        const pendingImage: ImageRef = { assetId, originalAssetId: assetId, crop: null };
        el.svgEditable = isSvgDataURL(dataURL);
        const svgFill = el.svgEditable ? svgUniformFill(dataURL) : null;
        if (svgFill) { el.fill.enabled = true; el.fill.color = svgFill; }
        showCrop(dataURL, el, pendingImage);
    } catch (e) { toast('图片载入失败：' + (e as Error).message, 'error'); }
}

/** 图片编辑弹窗内按目标轮廓生成遮罩路径：闭合曲线用贝塞尔路径，其余多边形用 shapePoints */
export function cropShapeOverlay(el: CanvasElement): { d: string; w: number; h: number } | null {
    const w = Math.max(1, el.w), h = Math.max(1, el.h);
    if (el.type === 'curve') {
        if (!el.curve?.closed) return null;
        const d = curvePathD(el.curve, w, h);
        return d ? { d, w, h } : null;
    }
    // 圆形由 .crop-frame.circle 呈现，矩形/图片等外框本身即形状
    if (el.type === 'circle' || el.type === 'rect' || el.type === 'image' || el.type === 'text' || el.type === 'line') return null;
    const pts = shapePoints(el);
    if (!pts || pts.length < 3) return null;
    const d = pts.map(([x, y], i) => `${i ? 'L' : 'M'} ${(x / 100 * w).toFixed(2)} ${(y / 100 * h).toFixed(2)}`).join(' ') + ' Z';
    return { d, w, h };
}

function showCrop(src: string, el: CanvasElement, pendingImage: ImageRef | null = null): void {
    const session = ++cropSession;
    $('cropShade').style.display = 'none';
    $('cropModal').style.display = 'flex';
    const img = $<HTMLImageElement>('cropImg');
    const frame = $('cropFrame');
    const shape = $('cropShape');
    frame.classList.toggle('circle', el.type === 'circle');
    // 外框仍是可拖动/缩放的四边形，框内用目标形状遮罩预览最终可见区域
    const overlay = cropShapeOverlay(el);
    frame.classList.toggle('shape-preview', !!overlay);
    if (overlay) {
        shape.setAttribute('viewBox', `0 0 ${overlay.w} ${overlay.h}`);
        shape.innerHTML = `<defs><mask id="cropShapeMask"><rect x="0" y="0" width="${overlay.w}" height="${overlay.h}" fill="#fff"/><path d="${overlay.d}" fill="#000" fill-rule="evenodd"/></mask></defs>`
            + `<rect x="0" y="0" width="${overlay.w}" height="${overlay.h}" fill="rgba(0,0,0,.42)" mask="url(#cropShapeMask)"/>`
            + `<path d="${overlay.d}" fill="none" stroke="#fff" stroke-width="1.5" vector-effect="non-scaling-stroke"/>`;
    } else shape.innerHTML = '';
    const setup = () => {
        if (session !== cropSession || $('cropModal').style.display !== 'flex') return;
        const stage = $('cropStage');
        const iw = img.offsetWidth, ih = img.offsetHeight;
        if (!iw || !ih) return;
        const left = (stage.clientWidth - iw) / 2, top = (stage.clientHeight - ih) / 2;
        const ratio = el.w / Math.max(1, el.type === 'line' ? lineHeightFor(el) : el.h);
        let fw = iw * 0.9, fh = fw / ratio;
        if (fh > ih * 0.9) { fh = ih * 0.9; fw = fh * ratio; }
        const rect = { x: left + (iw - fw) / 2, y: top + (ih - fh) / 2, w: fw, h: fh };
        cropState = {
            elId: el.id, assetId: pendingImage?.assetId || (el.image ? el.image.originalAssetId : null),
            ratio, imgLeft: left, imgTop: top, imgW: iw, imgH: ih,
            naturalW: img.naturalWidth, naturalH: img.naturalHeight, rect, pendingImage
        };
        paintCropFrame();
    };
    img.onload = setup;
    img.src = src;
    if (img.complete && img.naturalWidth) setup();
}

function paintCropFrame(): void {
    if (!cropState) return;
    const r = cropState.rect;
    const f = $('cropFrame');
    f.style.left = r.x + 'px'; f.style.top = r.y + 'px';
    f.style.width = r.w + 'px'; f.style.height = r.h + 'px';
}

/** 窗口尺寸变化后按图片新位置/新尺寸重算裁剪框，避免坐标失准 */
function relayoutCropFrame(): void {
    if (!cropState || $('cropModal').style.display !== 'flex') return;
    const img = $<HTMLImageElement>('cropImg'), stage = $('cropStage');
    const iw = img.offsetWidth, ih = img.offsetHeight;
    if (!iw || !ih) return;
    const c = cropState;
    const left = (stage.clientWidth - iw) / 2, top = (stage.clientHeight - ih) / 2;
    const kx = iw / Math.max(1, c.imgW), ky = ih / Math.max(1, c.imgH);
    const r = c.rect;
    c.rect = { x: left + (r.x - c.imgLeft) * kx, y: top + (r.y - c.imgTop) * ky, w: r.w * kx, h: r.h * ky };
    c.imgLeft = left; c.imgTop = top; c.imgW = iw; c.imgH = ih;
    clampCropRect(); paintCropFrame();
}

function clampCropRect(): void {
    if (!cropState) return;
    const c = cropState, r = c.rect;
    r.w = clamp(r.w, 24, c.imgW); r.h = clamp(r.h, 24, c.imgH);
    r.x = clamp(r.x, c.imgLeft, c.imgLeft + c.imgW - r.w);
    r.y = clamp(r.y, c.imgTop, c.imgTop + c.imgH - r.h);
}

export function setCropRatio(preset: string): void {
    if (!cropState) return;
    const c = cropState;
    if (preset === 'free') c.ratio = 0;
    else if (preset === 'orig') c.ratio = c.naturalW / Math.max(1, c.naturalH);
    else {
        const [a, b] = preset.split(':').map(Number);
        if (!(a > 0) || !(b > 0)) return;
        c.ratio = a / b;
    }
    if (c.ratio) {
        const cx = c.rect.x + c.rect.w / 2, cy = c.rect.y + c.rect.h / 2;
        let w = c.rect.w, h = w / c.ratio;
        if (h > c.imgH) { h = c.imgH; w = h * c.ratio; }
        if (w > c.imgW) { w = c.imgW; h = w / c.ratio; }
        c.rect = { x: cx - w / 2, y: cy - h / 2, w, h };
        clampCropRect();
        paintCropFrame();
    }
    document.querySelectorAll<HTMLElement>('.crop-ratio-btns .mini-btn').forEach(b => {
        b.classList.toggle('active', b.dataset.arg === preset);
    });
}

export function initCropInteraction(): void {
    const frame = $('cropFrame');
    frame.addEventListener('pointerdown', e => {
        if (!cropState) return;
        e.preventDefault(); e.stopPropagation();
        const handle = (e.target as HTMLElement).dataset.h;
        const r = Object.assign({}, cropState.rect);
        state.interaction = {
            kind: 'crop', mode: handle ? 'resize' : 'move', dir: handle || null,
            startX: e.clientX, startY: e.clientY, rect: r
        };
        frame.setPointerCapture(e.pointerId);
    });
    frame.addEventListener('pointermove', e => {
        const it = state.interaction;
        if (!it || it.kind !== 'crop' || !cropState) return;
        const dx = e.clientX - it.startX, dy = e.clientY - it.startY;
        const r = cropState.rect;
        if (it.mode === 'move') {
            r.x = it.rect.x + dx; r.y = it.rect.y + dy;
        } else {
            let { x, y, w, h } = it.rect;
            const dir = it.dir || '';
            if (dir.includes('w')) { x += dx; w -= dx; }
            if (dir.includes('e')) { w += dx; }
            if (dir.includes('n')) { y += dy; h -= dy; }
            if (dir.includes('s')) { h += dy; }
            if (!e.shiftKey && cropState.ratio) {
                h = Math.max(24, w / cropState.ratio);
                if (dir.includes('n')) y = it.rect.y + it.rect.h - h;
            }
            Object.assign(r, { x, y, w, h });
        }
        clampCropRect(); paintCropFrame();
    });
    const stop = () => { if (state.interaction && state.interaction.kind === 'crop') state.interaction = null; };
    frame.addEventListener('pointerup', stop);
    frame.addEventListener('pointercancel', stop);
    window.addEventListener('resize', relayoutCropFrame);
}

export function cropConfirm(): Promise<void> {
    return runBusy(cropConfirmInner);
}

async function cropConfirmInner(): Promise<void> {
    if (!cropState) { closeModal('cropModal'); return; }
    if (cropConfirming) return;
    cropConfirming = true;
    const session = cropSession, projectId = state.projectId;
    try {
        const c = cropState;
        const sx = (c.rect.x - c.imgLeft) / c.imgW * c.naturalW;
        const sy = (c.rect.y - c.imgTop) / c.imgH * c.naturalH;
        const sw = c.rect.w / c.imgW * c.naturalW;
        const sh = c.rect.h / c.imgH * c.naturalH;
        let outW = Math.max(1, Math.round(sw)), outH = Math.max(1, Math.round(sh));
        const cap = Math.min(1, Math.sqrt(MAX_CROP_PIXELS / Math.max(1, outW * outH)));
        if (cap < 1) { outW = Math.max(1, Math.round(outW * cap)); outH = Math.max(1, Math.round(outH * cap)); }
        const canvas = document.createElement('canvas');
        canvas.width = outW; canvas.height = outH;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('Canvas 2D context unavailable');
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage($<HTMLImageElement>('cropImg'), sx, sy, sw, sh, 0, 0, outW, outH);
        const dataURL = canvas.toDataURL('image/png');
        const assetId = uid('crop');
        if (!await putAsset(assetId, dataURL)) { toast('裁剪资源保存失败，请检查浏览器存储权限后重试', 'error'); return; }
        if (session !== cropSession || projectId !== state.projectId || cropState !== c || $('cropModal').style.display !== 'flex') return;
        const el = getEl(c.elId);
        if (!el) { toast('图片元素已不存在', 'error'); return; }
        const originalAssetId = c.pendingImage?.assetId || c.assetId || assetId;
        const prevFit = el.image?.fit;
        el.image = { assetId, originalAssetId, crop: { x: sx, y: sy, w: sw, h: sh } };
        if (prevFit && prevFit !== 'fill') el.image.fit = prevFit;
        const original = state.assets[originalAssetId];
        el.svgEditable = isSvgDataURL(original);
        if (el.svgEditable) {
            const svgFill = svgUniformFill(original);
            if (svgFill) { el.fill.enabled = true; el.fill.color = svgFill; }
        }
        syncElement(el.id);
        closeModal('cropModal');
        commit();
        toast('裁剪已应用，可再次双击继续编辑原图', 'success');
    } catch (e) {
        toast('裁剪失败：' + (e as Error).message, 'error');
    } finally {
        cropConfirming = false;
    }
}

export function closeModal(id: string): void {
    $(id).style.display = 'none';
    if (id === 'cropModal') {
        cropSession++;
        cropState = null;
        $('cropFrame').classList.remove('shape-preview');
        $('cropShape').innerHTML = '';
        $<HTMLImageElement>('cropImg').onload = null;
        if (state.interaction?.kind === 'crop') state.interaction = null;
    }
}
