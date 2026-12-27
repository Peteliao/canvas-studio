/* 线条端点选择：属性面板的两个预览按钮 + 浮层样式网格 */
import { LINE_CAP_LABELS, LINE_CAP_STYLES } from './constants';
import { $opt, clamp, toast } from './utils';
import { makeLine, selectedEls } from './model';
import { syncElement } from './render';
import { scheduleCommit } from './history';
import { capPreviewMarkup } from './linecaps';
import type { CanvasElement, LineCapSide, LineCapStyle } from './types';

let pickSide: LineCapSide = 'start';
let pickAnchor: HTMLButtonElement | null = null;

function capButtons(): { side: LineCapSide; btn: HTMLButtonElement | null }[] {
    return [
        { side: 'start', btn: $opt<HTMLButtonElement>('lineCapStartBtn') },
        { side: 'end', btn: $opt<HTMLButtonElement>('lineCapEndBtn') }
    ];
}

function capOf(el: CanvasElement, side: LineCapSide): LineCapStyle {
    return (side === 'start' ? el.line!.startCap : el.line!.endCap) || 'none';
}

function buttonMarkup(style: LineCapStyle, side: LineCapSide): string {
    return `<svg class="line-cap-preview" viewBox="0 0 64 28" aria-hidden="true">${capPreviewMarkup(style, side)}</svg>`;
}

/** 线条与开放曲线都可显示端点选择；闭合曲线 / 未选中时收起 */
function isCapable(el: CanvasElement | null): el is CanvasElement {
    return !!el && (el.type === 'line' || (el.type === 'curve' && !el.curve?.closed));
}

/** 面板回填：线条 / 开放曲线显示端点选择，其余收起 */
export function syncLineCapControls(el: CanvasElement | null): void {
    const row = $opt('lineCapRow');
    const lineEl = isCapable(el) ? el : null;
    if (row) row.style.display = lineEl ? 'flex' : 'none';
    capButtons().forEach(({ side, btn }) => {
        if (!btn) return;
        const style = lineEl ? capOf(lineEl, side) : 'none';
        btn.innerHTML = buttonMarkup(style, side);
        const label = side === 'start' ? '起点' : '终点';
        btn.title = `${label}样式：${LINE_CAP_LABELS[style]}（点击更换）`;
        btn.setAttribute('aria-label', `${label}样式：${LINE_CAP_LABELS[style]}，点击选择`);
        btn.disabled = !lineEl;
    });
    const swap = $opt<HTMLButtonElement>('lineCapSwapBtn');
    if (swap) swap.disabled = !lineEl;
    if (!lineEl) closeLineCapPicker();
    else if (pickAnchor) syncActiveOption(lineEl);
}

function syncActiveOption(el: CanvasElement): void {
    const grid = $opt('lineCapPopGrid');
    if (!grid) return;
    const active = capOf(el, pickSide);
    grid.querySelectorAll<HTMLElement>('[data-cap]').forEach(b => {
        const on = b.dataset.cap === active;
        b.classList.toggle('active', on);
        b.setAttribute('aria-checked', String(on));
    });
}

function buildGrid(): void {
    const grid = $opt('lineCapPopGrid');
    if (!grid || grid.childElementCount) return;
    LINE_CAP_STYLES.forEach(style => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'cap-opt';
        b.dataset.cap = style;
        b.setAttribute('role', 'radio');
        b.setAttribute('aria-checked', 'false');
        b.title = LINE_CAP_LABELS[style];
        b.setAttribute('aria-label', LINE_CAP_LABELS[style]);
        grid.appendChild(b);
    });
}

function renderGridPreviews(): void {
    const grid = $opt('lineCapPopGrid');
    if (!grid) return;
    grid.querySelectorAll<HTMLElement>('[data-cap]').forEach(b => {
        const style = (b.dataset.cap || 'none') as LineCapStyle;
        b.innerHTML = `<svg viewBox="0 0 64 28" aria-hidden="true">${capPreviewMarkup(style, pickSide)}</svg>`;
    });
}

export function closeLineCapPicker(): void {
    const pop = $opt('lineCapPopover');
    if (pop) pop.hidden = true;
    pickAnchor?.classList.remove('popover-open');
    pickAnchor?.setAttribute('aria-expanded', 'false');
    pickAnchor = null;
}

export function openLineCapPicker(side: LineCapSide, btn: HTMLButtonElement): void {
    const pop = $opt('lineCapPopover');
    const el = selectedEls().find(e => isCapable(e) && !e.locked);
    if (!pop || !el) return;
    const same = !pop.hidden && pickSide === side && pickAnchor === btn;
    if (same) { closeLineCapPicker(); return; }
    closeLineCapPicker();
    pickSide = side;
    pickAnchor = btn;
    buildGrid();
    renderGridPreviews();
    syncActiveOption(el);
    const title = $opt('lineCapPopTitle');
    if (title) title.textContent = side === 'start' ? '起点样式' : '终点样式';
    pop.hidden = false;
    btn.classList.add('popover-open');
    btn.setAttribute('aria-expanded', 'true');
    const r = btn.getBoundingClientRect();
    const pw = pop.offsetWidth || 268, ph = pop.offsetHeight || 132;
    const left = clamp(r.right - pw, 8, Math.max(8, window.innerWidth - pw - 8));
    const below = r.bottom + 8;
    const top = below + ph <= window.innerHeight - 8 ? below : Math.max(8, r.top - ph - 8);
    pop.style.left = Math.round(left) + 'px';
    pop.style.top = Math.round(top) + 'px';
}

export function applyLineCapToSelection(style: LineCapStyle, side: LineCapSide = pickSide): void {
    const els = selectedEls().filter(e => !e.locked && isCapable(e));
    if (!els.length) return;
    els.forEach(e => {
        e.line = makeLine(Object.assign({}, e.line, side === 'start' ? { startCap: style } : { endCap: style }));
        syncElement(e.id);
    });
    scheduleCommit();
    syncLineCapControls(els[0]);
}

/** 一键交换起终点方向：支持多选批量操作，并写入历史撤销栈 */
export function swapLineCapForSelection(): void {
    const els = selectedEls().filter(e => !e.locked && isCapable(e));
    if (!els.length) return;
    els.forEach(e => {
        const ln = e.line!;
        e.line = makeLine(Object.assign({}, ln, { startCap: ln.endCap, endCap: ln.startCap }));
        syncElement(e.id);
    });
    scheduleCommit();
    syncLineCapControls(els[0]);
    toast('已交换起终点方向', 'success');
}

export function bindLineCapControls(): void {
    capButtons().forEach(({ side, btn }) => {
        if (!btn) return;
        btn.addEventListener('click', e => {
            e.stopPropagation();
            openLineCapPicker(side, btn);
        });
    });
    $opt('lineCapPopClose')?.addEventListener('click', () => closeLineCapPicker());
    $opt('lineCapPopGrid')?.addEventListener('click', e => {
        const b = (e.target as Element).closest<HTMLElement>('[data-cap]');
        if (!b || !b.dataset.cap) return;
        applyLineCapToSelection(b.dataset.cap as LineCapStyle);
        closeLineCapPicker();
    });
    document.addEventListener('pointerdown', e => {
        const pop = $opt('lineCapPopover');
        if (!pop || pop.hidden) return;
        const t = e.target as Element;
        if (pop.contains(t) || t.closest('#lineCapStartBtn, #lineCapEndBtn')) return;
        closeLineCapPicker();
    });
    document.addEventListener('keydown', e => {
        const pop = $opt('lineCapPopover');
        if (e.key !== 'Escape' || !pop || pop.hidden) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        closeLineCapPicker();
    }, true);
    window.addEventListener('resize', () => closeLineCapPicker());
}
