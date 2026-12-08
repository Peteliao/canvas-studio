/* 模板库：把内置版式实例化为画布元素 */
import { state } from './state';
import type { CanvasElement } from './types';
import { $, round2, toast } from './utils';
import { buildElement } from './model';
import { applyAutoSize, renderAll } from './render';
import { commit } from './history';
import { setSelection } from './selection';
import { canvasCenterFor } from './view';
import { CANVAS_TEMPLATES } from './template-core';
import type { CanvasTemplate } from './template-core';

export function openTemplateLibrary(): void {
    renderTemplateLibrary();
    $('templateLibraryModal').style.display = 'flex';
}

export function renderTemplateLibrary(): void {
    const grid = $('templateLibraryGrid');
    grid.textContent = '';
    CANVAS_TEMPLATES.forEach(t => {
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'template-card';
        card.dataset.act = 'insertTemplate';
        card.dataset.arg = t.id;
        const preview = document.createElement('div');
        preview.className = 'template-preview';
        preview.style.aspectRatio = `${t.w} / ${t.h}`;
        const colors = t.elements.slice(0, 3).map(e => e.fill || '#e4e7f0');
        preview.style.background = `linear-gradient(135deg, ${colors[0]} 0 45%, ${colors[1] || colors[0]} 45% 72%, ${colors[2] || colors[0]} 72%)`;
        const name = document.createElement('span');
        name.className = 'template-name';
        name.textContent = t.name;
        const desc = document.createElement('span');
        desc.className = 'template-desc';
        desc.textContent = `${t.desc} · ${t.w}×${t.h}`;
        card.append(preview, name, desc);
        grid.appendChild(card);
    });
}

function buildTemplateElements(t: CanvasTemplate): CanvasElement[] {
    const pos = canvasCenterFor(t.w, t.h);
    const ox = round2(pos.x);
    const oy = round2(pos.y);
    const els = t.elements.map(s => {
        const el = buildElement(s.type, round2(ox + s.x), round2(oy + s.y));
        el.w = s.w; el.h = s.h;
        el.name = s.name || el.name;
        el.opacity = s.opacity === undefined ? 1 : s.opacity;
        el.rotation = s.rotation || 0;
        if (s.fill) {
            el.fill.enabled = true;
            el.fill.color = s.fill;
        }
        if (s.type === 'rect') el.borderRadius = s.radius || 0;
        if (s.type === 'text' && el.text) {
            el.text.runs = [{ text: s.text || '文本', bold: false, italic: false, underline: false, color: '' }];
            el.text.fontSize = s.fontSize || 32;
            el.text.fontWeight = s.fontWeight || 400;
            el.text.align = s.align || 'left';
            el.text.lineHeight = s.lineHeight || 1.25;
            el.text.sizeMode = 'autoH';
            applyAutoSize(el);
        }
        return el;
    });
    return els;
}

export function insertTemplate(id: string): void {
    const t = CANVAS_TEMPLATES.find(x => x.id === id);
    if (!t) return;
    const els = buildTemplateElements(t);
    state.model.elements.push(...els);
    renderAll();
    setSelection(els.map(e => e.id));
    commit();
    $('templateLibraryModal').style.display = 'none';
    toast(`已插入模板「${t.name}」（${els.length} 个元素）`, 'success');
}
