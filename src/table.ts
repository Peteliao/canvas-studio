/* 原生表格画布交互：命中测试、单元格选区、内联编辑、分隔线拖拽与颜料桶填色 */
import { state, nodeMap } from './state';
import type { CanvasElement, Point, TableCell } from './types';
import { computeTableLayout, cellText, cloneSpec } from './table-core';
import type { CellRange } from './table-core';
import { elementWorldToLocal } from './geometry';
import { viewportRect } from './view';
import { getEl, snapshotJSON } from './model';
import { commit, headSnapshotJSON, historyContainsElement, scheduleCommit } from './history';
import { syncElement } from './render';
import { updateUI } from './panel';
import { $ } from './utils';

export type TableHit =
    | { kind: 'cell'; r: number; c: number; range: CellRange }
    | { kind: 'colDivider'; index: number }
    | { kind: 'rowDivider'; index: number }
    | { kind: 'none' };

let selChangeHook: (() => void) | null = null;
export function onTableSelectionChange(fn: (() => void) | null): void { selChangeHook = fn; }

/** 指针位置 → 元素内容局部坐标（兼容旋转 / 倾斜 / 镜像 / 缩放） */
function localOf(el: CanvasElement, clientX: number, clientY: number): Point {
    const vr = viewportRect();
    const world = { x: (clientX - vr.left - state.pan.x) / state.zoom, y: (clientY - vr.top - state.pan.y) / state.zoom };
    return elementWorldToLocal(el, world);
}

/** 命中测试：优先内部行/列分隔线（命中容差按缩放换算），其次单元格（含合并区锚点） */
export function tableHitTest(el: CanvasElement, clientX: number, clientY: number, dividerTol = 5): TableHit {
    if (el.type !== 'table' || !el.table) return { kind: 'none' };
    const p = localOf(el, clientX, clientY);
    const tol = dividerTol / Math.max(0.1, state.zoom);
    const layout = computeTableLayout(el.table, el.w, el.h);
    if (p.x >= 0 && p.x <= el.w && p.y >= 0 && p.y <= el.h) {
        for (let i = 1; i < layout.colX.length - 1; i++) {
            if (Math.abs(p.x - layout.colX[i]) <= tol) return { kind: 'colDivider', index: i };
        }
        for (let i = 1; i < layout.rowY.length - 1; i++) {
            if (Math.abs(p.y - layout.rowY[i]) <= tol) return { kind: 'rowDivider', index: i };
        }
    }
    for (const cell of layout.cells) {
        if (p.x >= cell.x && p.x < cell.x + cell.w && p.y >= cell.y && p.y < cell.y + cell.h) {
            return {
                kind: 'cell', r: cell.r, c: cell.c,
                range: { r1: cell.r, c1: cell.c, r2: cell.r + cell.rowSpan - 1, c2: cell.c + cell.colSpan - 1 }
            };
        }
    }
    return { kind: 'none' };
}

export function getTableSel(elId?: string): CellRange | null {
    const s = state.tableCellSel;
    if (!s || (elId && s.elId !== elId)) return null;
    return { r1: s.r1, c1: s.c1, r2: s.r2, c2: s.c2 };
}

export function isTableEditing(elId?: string): boolean {
    const e = state.tableEditingCell;
    return !!(state.isTextEditing && e && (!elId || e.elId === elId));
}

/** 设置选区并高亮 DOM 单元格 */
export function setTableSel(elId: string, r1: number, c1: number, r2: number, c2: number): void {
    const el = getEl(elId);
    if (!el?.table) return;
    const rows = el.table.rows, cols = el.table.cols;
    const cl = (v: number, hi: number) => Math.max(0, Math.min(hi - 1, v));
    state.tableCellSel = { elId, r1: cl(Math.min(r1, r2), rows), c1: cl(Math.min(c1, c2), cols), r2: cl(Math.max(r1, r2), rows), c2: cl(Math.max(c1, c2), cols) };
    paintTableSel();
    selChangeHook?.();
}

export function clearTableSel(): void {
    if (!state.tableCellSel) return;
    state.tableCellSel = null;
    paintTableSel();
    selChangeHook?.();
}

/** 把矩形选区扩展到整块合并单元格 */
export function expandSelToMerges(el: CanvasElement, range: CellRange): CellRange {
    if (!el.table) return range;
    let r1 = Math.min(range.r1, range.r2), r2 = Math.max(range.r1, range.r2);
    let c1 = Math.min(range.c1, range.c2), c2 = Math.max(range.c1, range.c2);
    let changed = true;
    while (changed) {
        changed = false;
        for (let r = r1; r <= r2; r++) {
            for (let c = c1; c <= c2; c++) {
                const cell = el.table!.cells[r]?.[c];
                if (!cell) continue;
                const [ar, ac] = cell.mergedBy || [r, c];
                const anchor = el.table!.cells[ar]?.[ac];
                const er = ar + (anchor?.rowSpan || 1) - 1;
                const ec = ac + (anchor?.colSpan || 1) - 1;
                if (ar < r1 || er > r2 || ac < c1 || ec > c2) {
                    r1 = Math.min(r1, ar); c1 = Math.min(c1, ac); r2 = Math.max(r2, er); c2 = Math.max(c2, ec);
                    changed = true;
                }
            }
        }
    }
    return { r1, c1, r2, c2 };
}

export function paintTableSel(): void {
    const s = state.tableCellSel;
    nodeMap.forEach((d, id) => {
        d.querySelectorAll<HTMLElement>('.table-cell').forEach(cell => {
            cell.classList.remove('table-sel');
            if (s && s.elId === id) {
                const r = Number(cell.dataset.r), c = Number(cell.dataset.c);
                if (r >= s.r1 && r <= s.r2 && c >= s.c1 && c <= s.c2) cell.classList.add('table-sel');
            }
        });
    });
}

/** 悬停提示（颜料桶或内部行列分隔线光标） */
export function updateTableCursor(el: CanvasElement | null, clientX: number, clientY: number): boolean {
    nodeMap.forEach(d => d.classList.remove('table-resizing-x', 'table-resizing-y'));
    dClearHover();
    $('viewport').style.cursor = '';
    if (!el || el.type !== 'table' || !el.table) return false;
    const d = nodeMap.get(el.id);
    if (!d) return false;
    if (state.tool === 'bucket') {
        const hit = tableHitTest(el, clientX, clientY, 0);
        if (hit.kind === 'cell') {
            const cell = d.querySelector<HTMLElement>(`.table-cell[data-r="${hit.r}"][data-c="${hit.c}"]`);
            if (cell) cell.classList.add('table-hover');
            $('viewport').style.cursor = 'crosshair';
            return true;
        }
        return false;
    }
    if (state.tool === 'select' && !el.locked && state.selection.length === 1 && state.selection[0] === el.id) {
        const hit = tableHitTest(el, clientX, clientY);
        if (hit.kind === 'colDivider') { d.classList.add('table-resizing-x'); $('viewport').style.cursor = 'col-resize'; return true; }
        if (hit.kind === 'rowDivider') { d.classList.add('table-resizing-y'); $('viewport').style.cursor = 'row-resize'; return true; }
    }
    return false;
}
function dClearHover(): void {
    nodeMap.forEach(d => d.querySelectorAll('.table-hover').forEach(n => n.classList.remove('table-hover')));
}

/** 颜料桶给单个单元格上色，返回是否实际变化 */
export function paintTableBucketCell(el: CanvasElement, clientX: number, clientY: number, fillColor: string): boolean {
    if (el.type !== 'table' || !el.table) return false;
    const hit = tableHitTest(el, clientX, clientY, 0);
    if (hit.kind !== 'cell') return false;
    const next = cloneSpec(el.table);
    const cell = next.cells[hit.r][hit.c];
    const [ar, ac] = cell.mergedBy || [hit.r, hit.c];
    // 颜料桶填色槽设为“无填充”时，单元格显式设为 transparent（区别于删除覆盖回到表头/斑马默认色）
    const bg = fillColor === 'none' ? 'transparent' : fillColor;
    if (next.cells[ar][ac].bgColor === bg) return false;
    next.cells[ar][ac].bgColor = bg;
    el.table = next;
    syncElement(el.id);
    paintTableSel();
    return true;
}

/* -------------------- 内联编辑 -------------------- */
let editOriginal: string = '';
let suppressBlur = false;
let diagEditor: HTMLTextAreaElement | null = null;
let diagEditorInput: (() => void) | null = null;
let diagEditorKey: ((e: KeyboardEvent) => void) | null = null;

export function startTableCellEdit(el: CanvasElement, r: number, c: number, caret?: { clientX: number; clientY: number }): void {
    if (el.type !== 'table' || !el.table || el.locked) return;
    finishTableCellEdit(true);
    const cell = el.table.cells[r]?.[c];
    if (!cell) return;
    const [ar, ac] = cell.mergedBy || [r, c];
    setTableSel(el.id, ar, ac, ar, ac);
    const d = nodeMap.get(el.id);
    const td = d?.querySelector<HTMLElement>(`.table-cell[data-r="${ar}"][data-c="${ac}"]`);
    if (!td) return;
    if ((el.table.cells[ar][ac].diagonal || 0) > 0) {
        startTableDiagEdit(el, ar, ac, td);
        return;
    }
    const text = td.querySelector<HTMLElement>('.table-cell-text');
    if (!text) return;
    state.isTextEditing = true;
    state.editingId = null;
    state.tableEditingCell = { elId: el.id, r: ar, c: ac };
    td.classList.add('editing');
    text.setAttribute('contenteditable', 'true');
    text.textContent = cellText(el.table.cells[ar][ac]);
    editOriginal = text.textContent || '';
    text.focus();
    // 双击落点定位光标；双击空白格或 Tab 进入时置于末尾
    if (caret) {
        const doc = document as Document & { caretRangeFromPoint?: (x: number, y: number) => Range | null };
        try {
            const range = doc.caretRangeFromPoint?.(caret.clientX, caret.clientY);
            if (range && text.contains(range.startContainer)) {
                const sel = window.getSelection();
                sel?.removeAllRanges(); sel?.addRange(range);
            } else placeCaretEnd(text);
        } catch { placeCaretEnd(text); }
    } else placeCaretEnd(text);

    text.addEventListener('input', onCellInput);
    text.addEventListener('keydown', onCellKeyDown);
    text.onblur = () => { if (!suppressBlur) finishTableCellEdit(); };
}

/** 斜线表头单元格的内联编辑：多行 textarea，每行对应一个斜线区域 */
function startTableDiagEdit(el: CanvasElement, r: number, c: number, td: HTMLElement): void {
    if (!el.table) return;
    const ta = document.createElement('textarea');
    ta.className = 'table-diag-editor';
    ta.spellcheck = false;
    ta.value = cellText(el.table.cells[r][c]);
    ta.placeholder = '每行对应一个斜线区域（从上到下）';
    ta.title = '每行对应一个斜线区域，Ctrl+Enter 完成，Tab 切格，Esc 退出';
    td.appendChild(ta);
    state.isTextEditing = true;
    state.editingId = null;
    state.tableEditingCell = { elId: el.id, r, c };
    td.classList.add('editing');
    editOriginal = ta.value;
    diagEditor = ta;
    const onInput = (): void => {
        const cur = getEl(el.id);
        const cellNow = cur?.table?.cells[r][c];
        if (!cellNow) return;
        cellNow.runs = ta.value ? [{ text: ta.value, bold: false, italic: false, underline: false, color: '' }] : [];
        scheduleCommit(350);
    };
    const onKey = (e: KeyboardEvent): void => {
        e.stopPropagation();
        if (e.key === 'Escape') { e.preventDefault(); finishTableCellEdit(); return; }
        if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); finishTableCellEdit(); return; }
        if (e.key === 'Tab') {
            e.preventDefault();
            const cur = getEl(el.id);
            if (!cur?.table) return;
            const next = nextTableCell(cur, r, c, e.shiftKey ? -1 : 1);
            finishTableCellEdit(true);
            if (next) startTableCellEdit(cur, next.r, next.c);
        }
    };
    diagEditorInput = onInput;
    diagEditorKey = onKey;
    ta.addEventListener('input', onInput);
    ta.addEventListener('keydown', onKey);
    ta.onblur = () => { if (!suppressBlur) finishTableCellEdit(); };
    ta.focus();
    try { ta.setSelectionRange(ta.value.length, ta.value.length); } catch { /* ignore */ }
}

function placeCaretEnd(node: HTMLElement): void {
    const sel = window.getSelection();
    if (!sel) return;
    const range = document.createRange();
    range.selectNodeContents(node);
    range.collapse(false);
    sel.removeAllRanges(); sel.addRange(range);
}

function onCellInput(): void {
    const ed = state.tableEditingCell;
    if (!ed) return;
    const el = getEl(ed.elId);
    const d = nodeMap.get(ed.elId);
    const td = d?.querySelector<HTMLElement>(`.table-cell[data-r="${ed.r}"][data-c="${ed.c}"]`);
    const text = td?.querySelector<HTMLElement>('.table-cell-text');
    if (!el?.table || !text) return;
    el.table.cells[ed.r][ed.c].runs = [{ text: text.textContent || '', bold: false, italic: false, underline: false, color: '' }];
    scheduleCommit(350);
}

function onCellKeyDown(e: KeyboardEvent): void {
    if (e.key === 'Escape') {
        e.preventDefault(); e.stopPropagation();
        finishTableCellEdit();
        return;
    }
    if (e.key === 'Tab') {
        e.preventDefault(); e.stopPropagation();
        const ed = state.tableEditingCell;
        const el = ed ? getEl(ed.elId) : null;
        if (!el?.table || !ed) return;
        const next = nextTableCell(el, ed.r, ed.c, e.shiftKey ? -1 : 1);
        finishTableCellEdit(true);
        if (next) startTableCellEdit(el, next.r, next.c);
    }
}

/** 行优先顺序寻找下一个/上一个未被合并覆盖的单元格 */
function nextTableCell(el: CanvasElement, r: number, c: number, dir: 1 | -1): { r: number; c: number } | null {
    if (!el.table) return null;
    const { rows, cols } = el.table;
    const total = rows * cols;
    let idx = r * cols + c + dir;
    while (idx >= 0 && idx < total) {
        const nr = Math.floor(idx / cols), nc = idx % cols;
        if (!el.table.cells[nr][nc].mergedBy) return { r: nr, c: nc };
        idx += dir;
    }
    return null;
}

export function finishTableCellEdit(silent = false): void {
    const ed = state.tableEditingCell;
    if (!ed) return;
    const el = getEl(ed.elId);
    const d = nodeMap.get(ed.elId);
    const td = d?.querySelector<HTMLElement>(`.table-cell[data-r="${ed.r}"][data-c="${ed.c}"]`);
    if (diagEditor) {
        const ta = diagEditor;
        const value = ta.value.replace(/\r\n?/g, '\n');
        suppressBlur = true;
        state.tableEditingCell = null;
        state.isTextEditing = false;
        state.editingId = null;
        let changed = false;
        if (diagEditorInput) ta.removeEventListener('input', diagEditorInput);
        if (diagEditorKey) ta.removeEventListener('keydown', diagEditorKey);
        ta.onblur = null;
        ta.remove();
        td?.classList.remove('editing');
        if (el?.table) {
            if (value !== editOriginal) {
                el.table.cells[ed.r][ed.c].runs = value ? [{ text: value, bold: false, italic: false, underline: false, color: '' }] : [];
                changed = true;
            }
            syncElement(el.id);
            paintTableSel();
        }
        diagEditor = null;
        diagEditorInput = null;
        diagEditorKey = null;
        editOriginal = '';
        suppressBlur = false;
        if (changed && !silent && snapshotJSON() !== headSnapshotJSON()) commit();
        else if (changed) scheduleCommit(60);
        updateUI();
        return;
    }
    const text = td?.querySelector<HTMLElement>('.table-cell-text');
    suppressBlur = true;
    state.tableEditingCell = null;
    state.isTextEditing = false;
    state.editingId = null;
    let changed = false;
    if (el?.table && text) {
        text.removeEventListener('input', onCellInput);
        text.removeEventListener('keydown', onCellKeyDown);
        text.onblur = null;
        text.removeAttribute('contenteditable');
        td?.classList.remove('editing');
        const value = (text.textContent || '').replace(/\r\n?/g, '\n');
        if (value !== editOriginal) {
            el.table.cells[ed.r][ed.c].runs = value ? [{ text: value, bold: false, italic: false, underline: false, color: '' }] : [];
            changed = true;
        }
        syncElement(el.id);
        paintTableSel();
    }
    editOriginal = '';
    suppressBlur = false;
    if (changed && !silent && snapshotJSON() !== headSnapshotJSON()) commit();
    else if (changed) scheduleCommit(60);
    updateUI();
}

/** 选区范围内的单元格回调（自动跳过被合并覆盖格，并回写锚点） */
export function forEachSelectedCell(el: CanvasElement, fn: (cell: TableCell, r: number, c: number) => void): void {
    const sel = getTableSel(el.id);
    if (!sel || !el.table) return;
    const r1 = Math.min(sel.r1, sel.r2), r2 = Math.max(sel.r1, sel.r2);
    const c1 = Math.min(sel.c1, sel.c2), c2 = Math.max(sel.c1, sel.c2);
    for (let r = r1; r <= r2; r++) {
        for (let c = c1; c <= c2; c++) {
            const cell = el.table.cells[r]?.[c];
            if (!cell || cell.mergedBy) continue;
            fn(cell, r, c);
        }
    }
}

/** 表格结构变更后统一收口：刷新 DOM、检查器与撤销栈 */
export function applyTableMutation(el: CanvasElement, nextSpec: ReturnType<typeof cloneSpec>, commitNow = true): void {
    el.table = nextSpec;
    const sel = getTableSel(el.id);
    if (sel) {
        const r2 = Math.min(sel.r2, nextSpec.rows - 1), c2 = Math.min(sel.c2, nextSpec.cols - 1);
        setTableSel(el.id, Math.min(sel.r1, r2), Math.min(sel.c1, c2), r2, c2);
    }
    syncElement(el.id);
    paintTableSel();
    updateUI();
    if (commitNow) commit();
    else scheduleCommit(120);
}

export function tableHistoryChanged(id: string): boolean {
    return historyContainsElement(id) || snapshotJSON() !== headSnapshotJSON();
}
