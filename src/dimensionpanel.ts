/* 右侧检查器「标注参数」卡片：类型/单位比例尺/端符/文字/关联绑定与拆分 */
import { state } from './state';
import type { CanvasElement, DimensionCap, DimensionKind, DimensionSpec, DimensionTextPos, DimensionUnit, DimensionAxis } from './types';
import { $opt, clamp, round2, toast } from './utils';
import { buildElement, selectedEls } from './model';
import { computeDimensionLayout, fitDimensionBox } from './dimension-core';
import { updateDimensionElement, renderDimensionHandles } from './dimension';
import { renderAll, applySelectionClasses } from './render';
import { commit } from './history';
import { saveSettings } from './db';
import { updateUI } from './panel';

function dimEl(): CanvasElement | null {
    const els = selectedEls();
    return els.length === 1 && els[0].type === 'dimension' && els[0].dimension ? els[0] : null;
}

function update(fn: (spec: DimensionSpec) => DimensionSpec | void): void {
    const el = dimEl();
    if (!el?.dimension || el.locked) return;
    const next = fn({ ...el.dimension, pts: el.dimension.pts.slice(), bindings: (el.dimension.bindings || []).slice() });
    updateDimensionElement(el, next || el.dimension, true);
    updateUI();
}

export function syncDimensionPanel(): void {
    const card = $opt('dimensionPanelCard');
    if (!card) return;
    const el = dimEl();
    card.style.display = el ? 'block' : 'none';
    if (!el?.dimension) return;
    const d = el.dimension;
    const locked = el.locked;
    const val = (id: string, v: string | number | boolean): void => {
        const node = $opt<HTMLElement>(id);
        if (!node) return;
        if (typeof v === 'boolean' && node instanceof HTMLInputElement && node.type === 'checkbox') node.checked = v;
        else if ('value' in node) (node as HTMLInputElement).value = String(v);
        else node.textContent = String(v);
        if ('disabled' in node) (node as HTMLInputElement).disabled = locked;
    };
    val('dimKind', d.kind);
    val('dimAxis', d.axis || 'auto');
    val('dimUnit', d.unit);
    val('dimPxPerUnit', d.pxPerUnit);
    val('dimScaleRatio', d.scaleRatio);
    val('dimPrecision', d.precision);
    val('dimShowUnit', d.showUnit);
    val('dimCap', d.capStyle);
    val('dimTextPos', d.textPos);
    val('dimPrefix', d.prefix);
    val('dimSuffix', d.suffix);
    val('dimCustomText', d.customText);
    val('dimLineWidth', d.lineWidth);
    val('dimColor', d.color);
    val('dimFontSize', d.fontSize);
    val('dimExtGap', d.extGap);
    val('dimExtOvershoot', d.extOvershoot);
    val('dimCenterMark', d.centerMark);
    card.querySelectorAll<HTMLElement>('[data-dim-scale]').forEach(b => {
        b.classList.toggle('active', Number(b.dataset.dimScale) === d.scaleRatio);
    });
    const bound = (d.bindings || []).filter(Boolean).length;
    val('dimBindHint', bound ? `关联绑定 ${bound} 点` : '自由标注');
    const unbind = $opt<HTMLButtonElement>('dimUnbindBtn');
    if (unbind) unbind.disabled = locked || bound === 0;
    const axis = $opt<HTMLSelectElement>('dimAxis');
    if (axis) axis.disabled = locked || d.kind !== 'linear';
}

/** 将标注拆分为独立线条与文字图元 */
function explodeDimension(el: CanvasElement): void {
    if (!el.dimension) return;
    const l = computeDimensionLayout(el.dimension);
    const created: CanvasElement[] = [];
    const add = (proto: CanvasElement): void => {
        proto.x = round2(proto.x + el.x);
        proto.y = round2(proto.y + el.y);
        proto.zIndex = el.zIndex + created.length + 1;
        proto.name = '标注 · ' + proto.name;
        created.push(proto);
    };
    const makeLine = (x1: number, y1: number, x2: number, y2: number, width: number, color: string): void => {
        const len = Math.hypot(x2 - x1, y2 - y1);
        if (len < 0.01) return;
        const p = buildElement('line', Math.min(x1, x2), Math.min(y1, y2));
        p.w = Math.max(1, len); p.h = width;
        p.rotation = Math.atan2(y2 - y1, x2 - x1) * 180 / Math.PI;
        p.pivotX = 0; p.pivotY = 0.5;
        p.line = { style: 'solid', width, color, wavyAmp: 5, dash: 'solid', startCap: 'none', endCap: 'none', wavyFreq: 1, lineCap: 'butt' };
        p.fill.enabled = false;
        add(p);
    };
    for (const s of l.lines) makeLine(s.x1, s.y1, s.x2, s.y2, s.width, el.dimension.color);
    for (const a of l.arcs) {
        const steps = 16;
        for (let i = 0; i < steps; i++) {
            const t0 = a.a0 + (a.a1 - a.a0) * i / steps;
            const t1 = a.a0 + (a.a1 - a.a0) * (i + 1) / steps;
            makeLine(a.cx + Math.cos(t0) * a.r, a.cy + Math.sin(t0) * a.r,
                a.cx + Math.cos(t1) * a.r, a.cy + Math.sin(t1) * a.r, a.width, el.dimension.color);
        }
    }
    for (const c of l.caps) {
        const rad = c.angle * Math.PI / 180, cos = Math.cos(rad), sin = Math.sin(rad);
        const pt = (lx: number, ly: number): [number, number] => [c.x + lx * cos - ly * sin, c.y + lx * sin + ly * cos];
        if (c.style === 'arrow') {
            const [x0, y0] = pt(0, 0), [x1, y1] = pt(-c.size, -c.size * 0.3), [x2, y2] = pt(-c.size, c.size * 0.3);
            const p = buildElement('triangle', Math.min(x0, x1, x2), Math.min(y0, y1, y2));
            p.w = Math.max(2, Math.max(x0, x1, x2) - Math.min(x0, x1, x2));
            p.h = Math.max(2, Math.max(y0, y1, y2) - Math.min(y0, y1, y2));
            p.fill = { ...p.fill, color: el.dimension.color, enabled: true, mode: 'solid' };
            add(p);
        } else if (c.style === 'arrowOpen') {
            const [x0, y0] = pt(0, 0), [x1, y1] = pt(-c.size, -c.size * 0.3), [x2, y2] = pt(-c.size, c.size * 0.3);
            makeLine(x1, y1, x0, y0, c.width, el.dimension.color);
            makeLine(x0, y0, x2, y2, c.width, el.dimension.color);
        } else if (c.style === 'tick') {
            const t = c.size * 0.46;
            const [x1, y1] = pt(-t, -t), [x2, y2] = pt(t, t);
            makeLine(x1, y1, x2, y2, c.width * 1.4, el.dimension.color);
        } else {
            const p = buildElement('circle', c.x - c.size * 0.28, c.y - c.size * 0.28);
            p.w = p.h = c.size * 0.56;
            p.fill = { ...p.fill, color: el.dimension.color, enabled: true, mode: 'solid' };
            add(p);
        }
    }
    for (const t of l.texts) {
        const p = buildElement('text', t.x - (t.align === 'center' ? t.w / 2 : t.align === 'right' ? t.w : 0), t.y - t.fontSize);
        p.w = Math.max(10, t.w); p.h = Math.max(10, t.h);
        p.rotation = t.angle;
        p.text = {
            runs: [{ text: t.text, bold: false, italic: false, underline: false, color: t.color }],
            fontSize: t.fontSize, fontFamily: t.fontFamily, fontWeight: 400,
            lineHeight: 1.25, lineSpacing: 0, letterSpacing: 0, paraSpacing: 0, indent: 0,
            align: t.align, sizeMode: 'fixed'
        };
        p.fill = { ...p.fill, color: t.color, enabled: true, mode: 'solid' };
        add(p);
    }
    state.model.elements = state.model.elements.filter(e => e.id !== el.id);
    state.model.elements.push(...created);
    renderAll();
    state.selection = created.map(c => c.id);
    applySelectionClasses();
    renderDimensionHandles();
    updateUI();
    commit();
    toast(`已将标注拆分为 ${created.length} 个独立元素`, 'success');
}

export function initDimensionPanel(): void {
    const on = (id: string, fn: () => void): void => { $opt(id)?.addEventListener('change', fn); };
    on('dimKind', () => update(d => { d.kind = ($opt<HTMLSelectElement>('dimKind')?.value || 'linear') as DimensionKind; return d; }));
    on('dimAxis', () => update(d => { d.axis = ($opt<HTMLSelectElement>('dimAxis')?.value || 'auto') as DimensionAxis; return d; }));
    on('dimUnit', () => update(d => {
        d.unit = ($opt<HTMLSelectElement>('dimUnit')?.value || 'px') as DimensionUnit;
        d.pxPerUnit = state.settings.dimUnit === d.unit ? state.settings.dimPxPerUnit : (d.unit === 'mm' ? 10 : 1);
        return d;
    }));
    on('dimPxPerUnit', () => update(d => { d.pxPerUnit = clamp(Number($opt<HTMLInputElement>('dimPxPerUnit')?.value) || 1, 0.001, 1000000); return d; }));
    on('dimScaleRatio', () => update(d => { d.scaleRatio = clamp(Number($opt<HTMLInputElement>('dimScaleRatio')?.value) || 1, 0.001, 1000000); return d; }));
    on('dimPrecision', () => update(d => { d.precision = clamp(Number($opt<HTMLSelectElement>('dimPrecision')?.value) || 0, 0, 3); return d; }));
    on('dimShowUnit', () => update(d => { d.showUnit = !!$opt<HTMLInputElement>('dimShowUnit')?.checked; return d; }));
    on('dimCap', () => update(d => { d.capStyle = ($opt<HTMLSelectElement>('dimCap')?.value || 'arrow') as DimensionCap; return d; }));
    on('dimTextPos', () => update(d => { d.textPos = ($opt<HTMLSelectElement>('dimTextPos')?.value || 'break') as DimensionTextPos; return d; }));
    on('dimPrefix', () => update(d => { d.prefix = $opt<HTMLInputElement>('dimPrefix')?.value || ''; return d; }));
    on('dimSuffix', () => update(d => { d.suffix = $opt<HTMLInputElement>('dimSuffix')?.value || ''; return d; }));
    on('dimCustomText', () => update(d => { d.customText = $opt<HTMLInputElement>('dimCustomText')?.value || ''; return d; }));
    on('dimLineWidth', () => update(d => { d.lineWidth = clamp(Number($opt<HTMLInputElement>('dimLineWidth')?.value) || 1.5, 0.2, 20); return d; }));
    on('dimColor', () => update(d => { d.color = $opt<HTMLInputElement>('dimColor')?.value || '#2563eb'; return d; }));
    on('dimFontSize', () => update(d => { d.fontSize = clamp(Number($opt<HTMLInputElement>('dimFontSize')?.value) || 14, 6, 120); return d; }));
    on('dimExtGap', () => update(d => { d.extGap = clamp(Number($opt<HTMLInputElement>('dimExtGap')?.value) || 0, 0, 200); return d; }));
    on('dimExtOvershoot', () => update(d => { d.extOvershoot = clamp(Number($opt<HTMLInputElement>('dimExtOvershoot')?.value) || 0, 0, 200); return d; }));
    on('dimCenterMark', () => update(d => { d.centerMark = !!$opt<HTMLInputElement>('dimCenterMark')?.checked; return d; }));
    $opt('dimensionPanelCard')?.addEventListener('click', e => {
        const scaleBtn = (e.target as HTMLElement).closest<HTMLElement>('[data-dim-scale]');
        if (scaleBtn) { update(d => { d.scaleRatio = Number(scaleBtn.dataset.dimScale) || 1; return d; }); return; }
        const id = (e.target as HTMLElement).closest<HTMLElement>('button')?.id;
        if (id === 'dimUnbindBtn') {
            update(d => { d.bindings = d.pts.map(() => null); return d; });
            toast('已解除该标注的全部关联绑定', 'success');
        } else if (id === 'dimExplodeBtn') {
            const el = dimEl();
            if (el) explodeDimension(el);
        } else if (id === 'dimSetDefaultBtn') {
            update(d => {
                state.settings.dimUnit = d.unit;
                state.settings.dimPxPerUnit = d.pxPerUnit;
                state.settings.dimScaleRatio = d.scaleRatio;
                saveSettings();
                return d;
            });
            toast('已设为文档默认单位与比例尺，新标注自动继承', 'success');
        } else if (id === 'dimApplyAllBtn') {
            const cur = dimEl()?.dimension;
            if (!cur) return;
            state.settings.dimUnit = cur.unit;
            state.settings.dimPxPerUnit = cur.pxPerUnit;
            state.settings.dimScaleRatio = cur.scaleRatio;
            saveSettings();
            state.model.elements.forEach(el => {
                if (el.type !== 'dimension' || !el.dimension || el.locked) return;
                el.dimension.unit = cur.unit;
                el.dimension.pxPerUnit = cur.pxPerUnit;
                el.dimension.scaleRatio = cur.scaleRatio;
                const box = fitDimensionBox(el.dimension);
                el.x = box.x; el.y = box.y; el.w = box.w; el.h = box.h;
            });
            renderAll(); renderDimensionHandles(); updateUI(); commit();
            toast('已将当前单位与比例尺应用到全部标注', 'success');
        }
    });
}
