/* 等分参考线：弹窗设置份数与边距，一键在选区或画布内生成参考线 */
import { state } from './state';
import { $, round2, toast, uid } from './utils';
import { selectionAABB } from './geometry';
import { drawGuides } from './guides';
import { commit } from './history';
import { saveSettings } from './db';
import { setToggleButton } from './theme';
import { normalizeDivide, dividePositions } from './divide-core';
import type { DivideAxis } from './divide-core';

export function openDivideModal(): void {
    const box = selectionAABB();
    const hint = $('divideScopeHint');
    if (hint) {
        hint.textContent = box
            ? `将在选区内等分（${Math.round(box.w)} × ${Math.round(box.h)}）`
            : `未选中物件：将在整个画布内等分（${Math.round(state.model.canvas.w)} × ${Math.round(state.model.canvas.h)}）`;
    }
    $('divideModal').style.display = 'flex';
}

export function applyDivideGuides(): void {
    const axis = $<HTMLSelectElement>('divideAxis').value === 'h' ? 'h' : 'v';
    const parts = Number($<HTMLInputElement>('divideParts').value);
    const inset = Number($<HTMLInputElement>('divideInset').value);
    const opt = normalizeDivide({ axis: axis as DivideAxis, parts, inset });
    const box = selectionAABB();
    const left = box ? box.left : 0;
    const top = box ? box.top : 0;
    const w = box ? box.w : state.model.canvas.w;
    const h = box ? box.h : state.model.canvas.h;
    const positions = dividePositions(opt.axis === 'v' ? left : top, opt.axis === 'v' ? w : h, opt.parts, opt.inset);
    if (!positions.length) { toast('等分区间过小，请减少边距或份数', 'error'); return; }
    state.model.guides = state.model.guides || [];
    positions.forEach(pos => {
        state.model.guides!.push({
            id: uid('gd'),
            angle: opt.axis === 'v' ? 90 : 0,
            x: round2(opt.axis === 'v' ? pos : left),
            y: round2(opt.axis === 'v' ? top : pos)
        });
    });
    if (state.settings.guideLines === false) {
        state.settings.guideLines = true;
        saveSettings();
        setToggleButton('btnGuideLines', true);
    }
    drawGuides();
    commit();
    $('divideModal').style.display = 'none';
    toast(`已生成 ${positions.length} 条等分参考线（${opt.parts} 等分）`, 'success');
}
