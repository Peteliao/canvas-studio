/* 通用「选择画布图片」弹窗：OCR / 二维码等工具共用，列出当前文档全部图片元素供点选 */
import { state } from './state';
import type { CanvasElement } from './types';

let bound = false;

export function openCanvasImagePicker(
    onPick: (el: CanvasElement) => void,
    hint = '点击缩略图选择画布图片（若已裁剪则按 crop 区域读取）。'
): void {
    const grid = document.getElementById('canvasImagePickerGrid');
    const modal = document.getElementById('canvasImagePickerModal');
    if (!grid || !modal) return;
    if (!bound) {
        bound = true;
        modal.addEventListener('click', e => {
            if (e.target === modal) modal.style.display = 'none';
        });
    }
    const hintEl = modal.querySelector<HTMLElement>('.hint-text');
    if (hintEl) hintEl.textContent = hint;
    grid.textContent = '';
    const imgs = state.model.elements.filter(el => el.type === 'image' && el.image);
    const empty = (text: string): void => {
        const div = document.createElement('div');
        div.className = 'place-image-empty';
        div.textContent = text;
        grid.appendChild(div);
    };
    if (!imgs.length) {
        empty('当前画布还没有图片元素，可先插入图片或使用文件上传');
    } else {
        imgs.forEach(el => {
            const ref = el.image!;
            const url = state.assets[ref.assetId] || state.assets[ref.originalAssetId];
            if (!url) return;
            const item = document.createElement('button');
            item.type = 'button';
            item.className = 'place-image-item';
            item.title = `选择「${el.name || '图片'}」${ref.crop ? '（裁剪区域）' : ''}`;
            const img = document.createElement('img');
            img.className = 'place-image-thumb';
            img.src = url;
            img.alt = el.name || '图片';
            const label = document.createElement('span');
            label.className = 'place-image-name';
            label.textContent = `${el.name || '图片'}${ref.crop ? ' · 已裁剪' : ''}`;
            item.append(img, label);
            item.addEventListener('click', () => {
                modal.style.display = 'none';
                onPick(el);
            });
            grid.appendChild(item);
        });
        if (!grid.children.length) empty('画布图片资源暂不可用，请使用文件上传');
    }
    modal.style.display = 'flex';
}
