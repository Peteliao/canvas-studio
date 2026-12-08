/* 图标库：浏览内置单色图标并插入画布（插入后可随填充换色） */
import { state } from './state';
import { $, round2, toast, uid } from './utils';
import { buildElement } from './model';
import { renderAll } from './render';
import { commit } from './history';
import { setSelection } from './selection';
import { canvasCenterFor } from './view';
import { putAsset } from './db';
import { LIBRARY_ICONS, buildIconSvgDataURL, filterLibraryIcons } from './icon-core';

export function openIconLibrary(): void {
    renderIconLibrary();
    $('iconLibraryModal').style.display = 'flex';
    const search = $<HTMLInputElement>('iconSearchInput');
    window.setTimeout(() => search.focus(), 30);
}

export function renderIconLibrary(): void {
    const grid = $('iconLibraryGrid');
    const query = $<HTMLInputElement>('iconSearchInput').value;
    const icons = filterLibraryIcons(query);
    grid.textContent = '';
    icons.forEach(icon => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'library-tile';
        btn.dataset.act = 'insertLibraryIcon';
        btn.dataset.arg = icon.id;
        btn.title = `${icon.name}（${icon.id}）`;
        const img = document.createElement('img');
        img.src = buildIconSvgDataURL(icon);
        img.alt = icon.name;
        const label = document.createElement('span');
        label.textContent = icon.name;
        btn.append(img, label);
        grid.appendChild(btn);
    });
    const empty = $('iconLibraryEmpty');
    empty.style.display = icons.length ? 'none' : 'block';
    $('iconLibraryCount').textContent = `共 ${icons.length} / ${LIBRARY_ICONS.length} 个图标`;
}

export async function insertLibraryIcon(id: string): Promise<void> {
    const icon = LIBRARY_ICONS.find(i => i.id === id);
    if (!icon) return;
    const size = 96;
    const assetId = uid('img');
    if (!await putAsset(assetId, buildIconSvgDataURL(icon))) {
        toast('图标资源保存失败，请检查浏览器存储权限', 'error');
        return;
    }
    const pos = canvasCenterFor(size, size);
    const el = buildElement('image', round2(pos.x), round2(pos.y));
    el.w = size; el.h = size;
    el.image = { assetId, originalAssetId: assetId, crop: null };
    el.svgEditable = true;
    el.fill.enabled = true;
    el.fill.color = '#1c2230';
    el.name = '图标 · ' + icon.name;
    state.model.elements.push(el);
    renderAll(); setSelection([el.id]); commit();
    $('iconLibraryModal').style.display = 'none';
    toast(`已插入图标「${icon.name}」，用填充色即可换色`, 'success');
}
