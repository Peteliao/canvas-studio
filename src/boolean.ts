import { state } from './state';
import { shapePoints } from './shapes';
import { toast } from './utils';
import { buildElement, sanitizeClipLinks, sanitizeLightBindings, selectedEls } from './model';
import { renderAll } from './render';
import { commit } from './history';
import { combineVectorShapes, validateBooleanElements } from './vector-boolean';
import { setSelection } from './selection';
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
    const sorted = els.slice().sort((a, b) => a.zIndex - b.zIndex);
    const err = validateBooleanElements(sorted);
    if (err) { toast(err, 'error'); return; }
    try {
        const results = combineVectorShapes(op, sorted);
        if (!results.length) { toast('这些形状没有可见的布尔结果', 'error'); return; }
        const maxZ = sorted[sorted.length - 1].zIndex;
        const created: CanvasElement[] = results.map(r => {
            const result = buildElement('curve', r.x, r.y);
            Object.assign(result, r);
            result.zIndex = maxZ;
            return result;
        });
        const ids = new Set(els.map(e => e.id));
        const insertAt = state.model.elements.findIndex(e => e.zIndex > maxZ);
        state.model.elements = state.model.elements.filter(e => !ids.has(e.id));
        state.model.elements.splice(insertAt < 0 ? state.model.elements.length : insertAt, 0, ...created);
        sanitizeClipLinks(state.model.elements);
        sanitizeLightBindings(state.model.elements);
        setSelection(created.map(e => e.id));
        state.nodeSel = created.length === 1 ? { id: created[0].id, i: 0, indices: [0] } : null;
        renderAll(); commit();
        toast(created.length > 1
            ? `矢量布尔运算完成，生成 ${created.length} 个独立可编辑图形`
            : '矢量布尔运算完成，可继续编辑节点', 'success');
    } catch (error) {
        toast((error as Error).message || '矢量布尔运算失败，原图形已保留', 'error');
    }
}
