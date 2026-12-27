/* 检查器中的形状特征参数卡片：通用角点处理 + 按选中类型动态生成滑块 + 数值输入 */
import { $, clamp, finite, round2 } from './utils';
import { state } from './state';
import { getEl } from './model';
import { syncElement } from './render';
import { scheduleCommit } from './history';
import { cornerStateOf, shapeParamSpecs, supportsCornerTreatment } from './shapes';
import type { ShapeParamSpec } from './shapes';
import type { CanvasElement, ElementType } from './types';

let builtType: ElementType | null = null;

function valueOf(el: CanvasElement, spec: ShapeParamSpec): number {
    const v = el.shapeParams[spec.key];
    return typeof v === 'number' && Number.isFinite(v) ? v : spec.def;
}

function buildRows(specs: ShapeParamSpec[]): void {
    const rows = $('shapeParamRows');
    rows.innerHTML = '';
    specs.forEach(spec => {
        const row = document.createElement('div');
        row.className = 'shape-param-row';
        row.dataset.key = spec.key;
        row.innerHTML =
            `<span class="control-label">${spec.label}</span>` +
            `<input type="range" class="shape-param-range" min="${spec.min}" max="${spec.max}" step="${spec.step}" aria-label="${spec.label}">` +
            `<input type="number" class="num-mini shape-param-num" min="${spec.min}" max="${spec.max}" step="${spec.step}" aria-label="${spec.label}数值">` +
            `<span class="shape-param-unit">${spec.unit || ''}</span>`;
        rows.appendChild(row);
    });
}

function syncCornerControls(el: CanvasElement | null): void {
    const ctrl = $('shapeCornerControls');
    const capable = !!el && !el.light && supportsCornerTreatment(el.type);
    ctrl.style.display = capable ? 'block' : 'none';
    if (!capable || !el) return;
    const { mode, size } = cornerStateOf(el);
    const seg = $('cornerModeSeg');
    seg.querySelectorAll<HTMLElement>('[data-corner-mode]').forEach(btn => {
        btn.classList.toggle('active', Number(btn.dataset.cornerMode) === mode);
    });
    seg.querySelectorAll<HTMLButtonElement>('button').forEach(btn => { btn.disabled = !!el.locked; });
    $('cornerSizeRow').style.display = mode > 0 ? 'flex' : 'none';
    const shown = Math.max(1, Math.min(500, Math.round(size > 0 ? size : 20)));
    const range = $<HTMLInputElement>('cornerSizeRange');
    const num = $<HTMLInputElement>('cornerSizeNum');
    if (document.activeElement !== range) range.value = String(shown);
    if (document.activeElement !== num) num.value = String(shown);
    range.disabled = !!el.locked;
    num.disabled = !!el.locked;
}

/** 统一角点处理：0 = 直角、1 = 圆角、2 = 倒直角；size 为沿邻边切除的像素长度 */
export function applyCornerTreatmentParam(mode: number, size?: number): void {
    if (state.selection.length !== 1) return;
    const el = getEl(state.selection[0]);
    if (!el || el.locked || !supportsCornerTreatment(el.type)) return;
    const prev = cornerStateOf(el);
    const m = clamp(Math.round(mode), 0, 2);
    const s = m === 0 ? 0 : clamp(Math.round(round2(size ?? (prev.size > 0 ? prev.size : 20))), 1, 500);
    el.shapeParams.cornerMode = m;
    el.shapeParams.cornerSize = s;
    // 矩形/位图圆角继续驱动 borderRadius，保持原生精确圆弧与全链路兼容；倒直角/直角清零
    if (el.type === 'rect' || el.type === 'image') el.borderRadius = m === 1 ? s : 0;
    syncElement(el.id);
    scheduleCommit(120);
    syncCornerControls(el);
}

export function syncShapeParamPanel(el: CanvasElement | null): void {
    const card = $('shapeParamCard');
    const cornerCapable = !!el && !el.light && supportsCornerTreatment(el.type);
    const specs = el && !el.light ? shapeParamSpecs(el.type) : null;
    const visibleSpecs = specs ? specs.filter(s => s.key !== 'corner') : [];
    if (!el || (!cornerCapable && !visibleSpecs.length)) {
        card.style.display = 'none';
        builtType = null;
        $('shapeParamRows').innerHTML = '';
        syncCornerControls(null);
        return;
    }
    card.style.display = 'block';
    if (el.type !== builtType) {
        buildRows(visibleSpecs);
        builtType = el.type;
    }
    $('shapeParamHint').textContent = cornerCapable
        ? '直角 / 圆角 / 倒直角对所有硬角形状通用 · 实时生效'
        : '基于基础轮廓实时调整 · 导出与画布一致';
    syncCornerControls(el);
    const rows = $('shapeParamRows');
    visibleSpecs.forEach(spec => {
        const row = rows.querySelector<HTMLElement>(`.shape-param-row[data-key="${spec.key}"]`);
        if (!row) return;
        const v = valueOf(el, spec);
        const range = row.querySelector<HTMLInputElement>('.shape-param-range');
        const num = row.querySelector<HTMLInputElement>('.shape-param-num');
        if (range && document.activeElement !== range) range.value = String(v);
        if (num && document.activeElement !== num) num.value = String(round2(v));
        if (range) range.disabled = el.locked;
        if (num) num.disabled = el.locked;
    });
}

function applyParam(el: CanvasElement, spec: ShapeParamSpec, raw: string): void {
    if (el.locked) return;
    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) return;
    const v = clamp(round2(parsed), spec.min, spec.max);
    el.shapeParams[spec.key] = v;
    const row = $('shapeParamRows').querySelector<HTMLElement>(`.shape-param-row[data-key="${spec.key}"]`);
    if (row) {
        const range = row.querySelector<HTMLInputElement>('.shape-param-range');
        const num = row.querySelector<HTMLInputElement>('.shape-param-num');
        if (range && document.activeElement !== range) range.value = String(v);
        if (num && document.activeElement !== num) num.value = String(v);
    }
    syncElement(el.id);
    scheduleCommit(120);
}

function targetRow(e: Event): { el: CanvasElement; spec: ShapeParamSpec; input: HTMLInputElement } | null {
    const input = e.target as HTMLElement;
    if (!(input instanceof HTMLInputElement)) return null;
    const row = input.closest<HTMLElement>('.shape-param-row');
    if (!row || !row.dataset.key) return null;
    if (state.selection.length !== 1) return null;
    const el = getEl(state.selection[0]);
    if (!el) return null;
    const spec = shapeParamSpecs(el.type)?.find(s => s.key === row.dataset.key);
    return spec ? { el, spec, input } : null;
}

function bindCornerSizeInput(id: string): void {
    const input = $<HTMLInputElement>(id);
    const other = $<HTMLInputElement>(id === 'cornerSizeRange' ? 'cornerSizeNum' : 'cornerSizeRange');
    input.addEventListener('input', () => {
        const raw = Number(input.value);
        if (!Number.isFinite(raw)) return;
        const v = clamp(Math.round(raw), 1, 500);
        if (document.activeElement !== other) other.value = String(v);
        if (state.selection.length !== 1) return;
        const el = getEl(state.selection[0]);
        if (!el) return;
        applyCornerTreatmentParam(Math.max(1, cornerStateOf(el).mode), v);
    });
    input.addEventListener('change', () => {
        const v = clamp(Math.round(finite(Number(input.value), 20)), 1, 500);
        input.value = String(v);
        if (document.activeElement !== other) other.value = String(v);
    });
}

export function bindShapeParamControls(): void {
    const rows = $('shapeParamRows');
    rows.addEventListener('input', e => {
        const t = targetRow(e);
        if (!t) return;
        applyParam(t.el, t.spec, t.input.value);
    });
    rows.addEventListener('change', e => {
        const t = targetRow(e);
        if (!t || t.input.type !== 'number') return;
        const v = clamp(round2(Number(t.input.value)), t.spec.min, t.spec.max);
        if (Number.isFinite(v)) t.input.value = String(v);
    });
    $('cornerModeSeg').addEventListener('click', e => {
        const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-corner-mode]');
        if (!btn) return;
        applyCornerTreatmentParam(Number(btn.dataset.cornerMode));
    });
    bindCornerSizeInput('cornerSizeRange');
    bindCornerSizeInput('cornerSizeNum');
}
