/* 光照画布手柄：在视口层绘制聚光灯 / 体积光的光源起点与照射目标点 */
import { SVG_NS } from './constants';
import type { CanvasElement } from './types';
import { state } from './state';
import { round2 } from './utils';
import { getEl } from './model';

/** 取选中物件所属的光组主元素（多部件光组整体选中时同样显示手柄） */
export function selectedLightRig(): CanvasElement | null {
    if (state.preview || !state.selection.length) return null;
    const els = state.selection.map(id => getEl(id));
    if (els.some(e => !e || !e.light)) return null;
    const first = els[0]!;
    if (!first.light!.origin || !first.light!.target) return null;
    const gid = first.light!.groupId;
    if (els.some(e => e!.light!.groupId !== gid || !e!.light!.origin || !e!.light!.target)) return null;
    return first;
}

export function drawLightRig(): void {
    const layer = document.getElementById('lightRigLayer') as SVGSVGElement | null;
    if (!layer) return;
    layer.textContent = '';
    const el = selectedLightRig();
    if (!el || !el.light) return;
    const o = el.light.origin!, t = el.light.target!;
    const X = (v: number) => round2(v * state.zoom + state.pan.x);
    const Y = (v: number) => round2(v * state.zoom + state.pan.y);
    const svg = (name: string, attrs: Record<string, string | number>): SVGElement => {
        const n = document.createElementNS(SVG_NS, name);
        Object.entries(attrs).forEach(([k, v]) => n.setAttribute(k, String(v)));
        return n;
    };
    layer.appendChild(svg('line', { x1: X(o.x), y1: Y(o.y), x2: X(t.x), y2: Y(t.y), class: 'light-rig-axis' }));
    ([['origin', o], ['target', t]] as const).forEach(([handle, p]) => {
        layer.appendChild(svg('circle', {
            cx: X(p.x), cy: Y(p.y), r: handle === 'origin' ? 7 : 8,
            class: `light-rig-handle ${handle}`, 'data-id': el.id, 'data-handle': handle
        }));
        const lbl = svg('text', { x: X(p.x) + 12, y: Y(p.y) - 10, class: 'light-rig-label' });
        lbl.textContent = handle === 'origin' ? '光源' : '目标';
        layer.appendChild(lbl);
    });
}
