import { state } from './state';
import { shapePoints } from './shapes';
import { deepCopy, toast } from './utils';
import { buildElement, nextZIndex, selectedEls } from './model';
import { renderAll } from './render';
import { commit } from './history';
import { updateUI } from './panel';
import { combineVectorShapes } from './vector-boolean';
import type { CanvasElement } from './types';

export function shapePath(ctx: CanvasRenderingContext2D, el: CanvasElement, w: number, h: number): void {
    ctx.beginPath();
    const pts = shapePoints(el);
    if (pts) {
        pts.forEach((p, i) => { const x = p[0] / 100 * w, y = p[1] / 100 * h; if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); });
        ctx.closePath();
    } else if (el.type === 'circle') {
        ctx.ellipse(w / 2, h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
    } else if (ctx.roundRect && el.borderRadius > 0) {
        ctx.roundRect(0, 0, w, h, Math.min(el.borderRadius, w / 2, h / 2));
    } else ctx.rect(0, 0, w, h);
}

export function performBoolean(op: string): void {
    const els = selectedEls();
    if (els.length < 2) { toast('请至少选择两个元素进行布尔运算', 'error'); return; }
    if (els.some(e => e.locked)) { toast('选中了锁定元素，无法进行布尔运算', 'error'); return; }
    if (els.some(e => e.type === 'curve' && !e.curve?.closed)) {
        toast('开放曲线不能参与布尔运算，请先闭合路径', 'error'); return;
    }
    if (els.some(e => ['text', 'image', 'line', 'boolean'].includes(e.type))) {
        toast('矢量布尔目前只支持闭合形状和曲线，文本、图片、线条及旧布尔对象暂不支持', 'error'); return;
    }
    try {
        const sorted = els.slice().sort((a,b)=>a.zIndex-b.zIndex);
        const results = combineVectorShapes(op, sorted);
        if (!results.length) { toast('这些形状没有可见的布尔结果', 'error'); return; }
        const base = sorted[0];
        const result = buildElement('curve', results[0].x, results[0].y);
        Object.assign(result, results[0]);
        result.fill = deepCopy(base.fill); result.fill.enabled = true;
        result.stroke.width = 0; result.curve!.strokeOn = false;
        result.zIndex = nextZIndex(); result.name = '矢量布尔结果';
        const ids = new Set(els.map(e=>e.id));
        state.model.elements = state.model.elements.filter(e=>!ids.has(e.id));
        state.model.elements.push(result); state.selection=[result.id]; state.nodeSel={id:result.id,i:0,indices:[0]};
        renderAll(); updateUI(); commit(); toast('矢量布尔运算完成，可继续编辑节点', 'success');
        return;
    } catch (error) {
        toast((error as Error).message || '矢量布尔运算失败，原图形已保留', 'error');
        return;
    }
}
