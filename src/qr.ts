/* 二维码：生成 SVG 图片向量并插入画布 */
import { state } from './state';
import { $, round2, toast, uid } from './utils';
import { buildElement } from './model';
import { renderAll } from './render';
import { commit } from './history';
import { setSelection } from './selection';
import { canvasCenterFor } from './view';
import { putAsset } from './db';
import { qrMatrix, qrSvgDataURL } from './qr-core';
import type { QrEcLevel } from './qr-core';

export function openQrModal(): void {
    $('qrModal').style.display = 'flex';
    const input = $<HTMLTextAreaElement>('qrText');
    window.setTimeout(() => { input.focus(); input.select(); }, 30);
}

export async function insertQr(): Promise<void> {
    const text = $<HTMLTextAreaElement>('qrText').value;
    const ec = ($<HTMLSelectElement>('qrEc').value || 'M') as QrEcLevel;
    const px = Math.min(2000, Math.max(64, Math.round(Number($<HTMLInputElement>('qrSize').value) || 240)));
    const matrix = qrMatrix(text, ec);
    if (!matrix) { toast('请输入要编码的文字（不超过 1500 字符）', 'error'); return; }
    const dataURL = qrSvgDataURL(matrix, '#1c2230', 2);
    const assetId = uid('img');
    if (!await putAsset(assetId, dataURL)) { toast('二维码保存失败，请检查浏览器存储权限', 'error'); return; }
    const pos = canvasCenterFor(px, px);
    const el = buildElement('image', round2(pos.x), round2(pos.y));
    el.w = px; el.h = px;
    el.image = { assetId, originalAssetId: assetId, crop: null };
    el.name = '二维码 ' + (state.model.elements.length + 1);
    state.model.elements.push(el);
    renderAll(); setSelection([el.id]); commit();
    $('qrModal').style.display = 'none';
    toast(`二维码已插入（${matrix.size} × ${matrix.size} 模块，纠错 ${ec}）`, 'success');
}
