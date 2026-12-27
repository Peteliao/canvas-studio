/* 右侧检查器「表格参数」卡片：风格、行列合并、单元格样式、CSV 导入导出与拆分 */
import { $, $opt, clamp, downloadBlob, round2, toast } from './utils';
import { state } from './state';
import type { CanvasElement, StrokeStyle, TableAlign, TablePreset, TableVAlign } from './types';
import { selectedEls, buildElement } from './model';
import {
    applyTablePreset, cellText, cloneSpec, computeTableLayout, deleteTableCol, deleteTableRow,
    insertTableCol, insertTableRow, mergeTableCells, parseDelimitedTable, splitTableCell, tableToCsv
} from './table-core';
import { applyTableMutation, clearTableSel, expandSelToMerges, forEachSelectedCell, getTableSel, onTableSelectionChange, setTableSel } from './table';
import { commit } from './history';
import { applySelectionClasses, renderAll } from './render';
import { updateUI } from './panel';

let importMode: 'insert' | 'replace' = 'insert';

function tableEl(): CanvasElement | null {
    const els = selectedEls();
    if (els.length !== 1 || els[0].type !== 'table' || !els[0].table) return null;
    return els[0];
}

export function openTableImportModal(mode: 'insert' | 'replace' = 'insert'): void {
    importMode = mode;
    const modal = $opt('tableImportModal');
    const ta = $<HTMLTextAreaElement>('tableImportText');
    if (!modal) return;
    ta.value = '';
    modal.style.display = 'flex';
    ta.focus();
}

function closeImportModal(): void {
    const m = $opt('tableImportModal');
    if (m) m.style.display = 'none';
}

function applyImport(): void {
    const raw = $<HTMLTextAreaElement>('tableImportText').value;
    if (!raw.trim()) { toast('请先粘贴 Excel / CSV / Markdown 表格文本', 'error'); return; }
    const spec = parseDelimitedTable(raw);
    if (importMode === 'replace') {
        const el = tableEl();
        if (el?.table) {
            const next = cloneSpec(spec);
            next.presetStyle = el.table.presetStyle;
            next.headerBg = el.table.headerBg; next.headerTextColor = el.table.headerTextColor;
            next.evenBg = el.table.evenBg; next.oddBg = el.table.oddBg;
            next.borderColor = el.table.borderColor; next.borderWidth = el.table.borderWidth;
            next.borderStyle = el.table.borderStyle; next.fontFamily = el.table.fontFamily;
            next.fontSize = el.table.fontSize; next.textColor = el.table.textColor;
            next.cellPadding = el.table.cellPadding; next.zebra = el.table.zebra;
            applyTableMutation(el, next, true);
            clearTableSel();
            toast(`已导入 ${spec.rows} 行 × ${spec.cols} 列到当前表格`, 'success');
        }
    } else insertTableFromSpec(spec);
    closeImportModal();
}

/** 粘贴数据直接新建表格元素（不依赖 elements.ts，避免 DOM-free 单测加载副作用） */
function insertTableFromSpec(spec: ReturnType<typeof parseDelimitedTable>): void {
    const proto = buildElement('table', 0, 0);
    proto.table = spec;
    proto.w = Math.round(clamp(spec.cols * 96, 260, 960));
    proto.h = Math.round(clamp(spec.rows * 44, 132, 660));
    const canvas = state.model.canvas;
    proto.x = round2((canvas.w - proto.w) / 2);
    proto.y = round2((canvas.h - proto.h) / 2);
    state.model.elements.push(proto);
    renderAll();
    state.selection = [proto.id];
    applySelectionClasses();
    updateUI();
    commit();
}

/** 修改全局样式字段（不触碰单元格内容） */
function updateGlobal(patch: Partial<CanvasElement['table']>): void {
    const el = tableEl();
    if (!el?.table || el.locked) return;
    applyTableMutation(el, Object.assign(cloneSpec(el.table), patch), true);
}

/** 修改所选单元格（无选区时作用于全部锚点格） */
function updateCells(fn: (cell: NonNullable<CanvasElement['table']>['cells'][number][number]) => void): void {
    const el = tableEl();
    if (!el?.table || el.locked) return;
    const next = cloneSpec(el.table);
    if (getTableSel(el.id)) {
        forEachSelectedCell({ ...el, table: next }, cell => fn(cell));
    } else {
        for (let r = 0; r < next.rows; r++) {
            for (let c = 0; c < next.cols; c++) {
                if (!next.cells[r][c].mergedBy) fn(next.cells[r][c]);
            }
        }
    }
    applyTableMutation(el, next, true);
}

function selectedAnchor(): { r: number; c: number } {
    const sel = state.tableCellSel;
    return sel ? { r: sel.r1, c: sel.c1 } : { r: 0, c: 0 };
}

function runTableAct(act: string): void {
    const el = tableEl();
    if (!el?.table || el.locked) return;
    const spec = el.table;
    const a = selectedAnchor();
    switch (act) {
        case 'insertRowBefore': applyTableMutation(el, insertTableRow(spec, a.r)); break;
        case 'insertRowAfter': applyTableMutation(el, insertTableRow(spec, a.r + 1)); break;
        case 'deleteRow': applyTableMutation(el, deleteTableRow(spec, a.r)); break;
        case 'insertColBefore': applyTableMutation(el, insertTableCol(spec, a.c)); break;
        case 'insertColAfter': applyTableMutation(el, insertTableCol(spec, a.c + 1)); break;
        case 'deleteCol': applyTableMutation(el, deleteTableCol(spec, a.c)); break;
        case 'merge': {
            const sel = getTableSel(el.id);
            if (!sel) { toast('请先框选或 Shift+点击选择至少 2 个单元格', 'error'); return; }
            const range = expandSelToMerges(el, sel);
            if (range.r1 === range.r2 && range.c1 === range.c2) { toast('请选择至少 2 个单元格再合并', 'error'); return; }
            const next = mergeTableCells(spec, range);
            setTableSel(el.id, range.r1, range.c1, range.r1, range.c1);
            applyTableMutation(el, next);
            break;
        }
        case 'split': {
            const cell = spec.cells[a.r]?.[a.c];
            if (!cell) return;
            const next = splitTableCell(spec, ...(cell.mergedBy || [a.r, a.c]) as [number, number]);
            if (next === spec) { toast('所选单元格不是合并单元格', 'error'); return; }
            applyTableMutation(el, next);
            break;
        }
        case 'clearCellBg': updateCells(c => { delete c.bgColor; }); break;
        case 'clearCellColor': updateCells(c => { delete c.textColor; }); break;
        case 'import': openTableImportModal('replace'); break;
        case 'exportCsv': {
            const csv = tableToCsv(spec);
            downloadBlob(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' }), (el.name || 'table').replace(/[\\/:*?"<>|]/g, '_') + '.csv');
            toast('已导出 CSV 文件', 'success');
            break;
        }
        case 'explode': explodeTable(el); break;
    }
}

/** 将表格拆分为独立 rect 底色 + line 边框 + text 文本元素 */
function explodeTable(el: CanvasElement): void {
    if (!el.table) return;
    const layout = computeTableLayout(el.table, el.w, el.h);
    const created: CanvasElement[] = [];
    const add = (proto: CanvasElement): void => {
        proto.x = Math.round((el.x + proto.x) * 100) / 100;
        proto.y = Math.round((el.y + proto.y) * 100) / 100;
        proto.zIndex = el.zIndex + created.length + 1;
        proto.name = '表格' + proto.name;
        created.push(proto);
    };
    // 底色块
    layout.cells.forEach(cell => {
        if (!cell.bgColor || cell.bgColor === 'transparent') return;
        const r = buildElement('rect', cell.x, cell.y);
        r.w = cell.w; r.h = cell.h;
        r.fill = { ...r.fill, color: cell.bgColor, enabled: true, mode: 'solid' };
        add(r);
    });
    // 边框线段
    layout.borders.forEach(b => {
        const isH = Math.abs(b.y1 - b.y2) < 1e-3;
        const l = buildElement('line', Math.min(b.x1, b.x2), Math.min(b.y1, b.y2));
        l.w = Math.max(1, Math.abs(b.x2 - b.x1));
        l.h = b.width;
        l.line = { style: 'solid', width: b.width, color: b.color, wavyAmp: 5, dash: b.style, startCap: 'none', endCap: 'none', wavyFreq: 1, lineCap: 'butt' };
        if (!isH) {
            const len = Math.max(1, Math.abs(b.y2 - b.y1));
            l.rotation = 90;
            l.w = len; l.h = b.width;
            l.x = b.x1 - len / 2;
            l.y = b.y1 + len / 2 - b.width / 2;
        }
        add(l);
    });
    // 文本块
    layout.cells.forEach(cell => {
        const text = cellText({ runs: cell.runs, rowSpan: 1, colSpan: 1 });
        if (!text.trim()) return;
        const t = buildElement('text', cell.x + cell.padding, cell.y + cell.padding);
        t.w = Math.max(4, cell.w - cell.padding * 2);
        t.h = Math.max(4, cell.h - cell.padding * 2);
        t.text = {
            runs: [{ text, bold: cell.bold, italic: false, underline: false, color: cell.textColor }],
            fontSize: cell.fontSize, fontFamily: cell.fontFamily, fontWeight: cell.bold ? 700 : 400,
            lineHeight: 1.35, lineSpacing: 0, letterSpacing: 0, paraSpacing: 0, indent: 0,
            align: cell.align, sizeMode: 'fixed'
        };
        t.fill = { ...t.fill, color: cell.textColor, enabled: true, mode: 'solid' };
        add(t);
    });
    state.model.elements = state.model.elements.filter(x => x.id !== el.id);
    state.model.elements.push(...created);
    clearTableSel();
    renderAll();
    state.selection = created.map(x => x.id);
    applySelectionClasses();
    updateUI();
    commit();
    toast(`已拆分为 ${created.length} 个独立元素`, 'success');
}

function num(id: string, fallback: number): number {
    const v = Number($<HTMLInputElement>(id).value);
    return Number.isFinite(v) ? v : fallback;
}

/** 同步检查器卡片显隐与全部控件值 */
export function syncTablePanel(): void {
    const card = $opt('tablePanelCard');
    if (!card) return;
    const el = tableEl();
    card.style.display = el ? 'block' : 'none';
    if (!el?.table) return;
    const spec = el.table;
    const locked = el.locked;
    const setVal = (id: string, v: string | number | boolean): void => {
        const node = $opt<HTMLInputElement>(id);
        if (!node) return;
        if (typeof v === 'boolean' && node.type === 'checkbox') node.checked = v;
        else node.value = String(v);
        node.disabled = locked;
    };
    setVal('tblHeaderRows', spec.headerRows);
    setVal('tblHeaderCols', spec.headerCols);
    setVal('tblZebra', spec.zebra);
    setVal('tblHeaderBg', spec.headerBg === 'transparent' ? '#ffffff' : spec.headerBg);
    setVal('tblHeaderTextColor', spec.headerTextColor === 'transparent' ? '#000000' : spec.headerTextColor);
    setVal('tblEvenBg', spec.evenBg === 'transparent' ? '#ffffff' : spec.evenBg);
    setVal('tblOddBg', spec.oddBg === 'transparent' ? '#ffffff' : spec.oddBg);
    setVal('tblBorderWidth', spec.borderWidth);
    setVal('tblBorderColor', spec.borderColor === 'transparent' ? '#000000' : spec.borderColor);
    setVal('tblBorderStyle', spec.borderStyle);
    setVal('tblFontFamily', spec.fontFamily);
    setVal('tblFontSize', spec.fontSize);
    setVal('tblCellPadding', spec.cellPadding);
    card.querySelectorAll<HTMLElement>('[data-tbl-preset]').forEach(b =>
        b.classList.toggle('active', b.dataset.tblPreset === spec.presetStyle));
    card.querySelectorAll<HTMLElement>('[data-tbl-act]').forEach(b => { (b as HTMLButtonElement).disabled = locked; });

    const sel = getTableSel(el.id);
    const hint = $opt('tblSelHint');
    const info = $opt('tblSelInfo');
    if (sel) {
        const r1 = Math.min(sel.r1, sel.r2), r2 = Math.max(sel.r1, sel.r2);
        const c1 = Math.min(sel.c1, sel.c2), c2 = Math.max(sel.c1, sel.c2);
        const label = r1 === r2 && c1 === c2 ? `第 ${r1 + 1} 行 · 第 ${c1 + 1} 列` : `R${r1 + 1}–${r2 + 1} × C${c1 + 1}–${c2 + 1}`;
        if (hint) hint.textContent = label;
        if (info) info.textContent = `${label}（${(r2 - r1 + 1) * (c2 - c1 + 1)} 格）· 双击格内编辑，Tab 切格`;
        const cell = spec.cells[r1][c1];
        setVal('tblCellBg', cell.bgColor && cell.bgColor !== 'transparent' ? cell.bgColor : '#ffffff');
        setVal('tblCellTextColor', cell.textColor && cell.textColor !== 'transparent' ? cell.textColor : '#1e293b');
        setVal('tblCellAlign', cell.align || '');
        setVal('tblCellVAlign', cell.vAlign || '');
        setVal('tblCellBold', cell.bold === true);
    } else {
        if (hint) hint.textContent = '全表';
        if (info) info.textContent = '未选单元格：点击或拖拽选区，双击进入内联编辑（Tab 切格 / Esc 退出）';
        setVal('tblCellAlign', ''); setVal('tblCellVAlign', ''); setVal('tblCellBold', false);
    }
    const splitBtn = card.querySelector<HTMLButtonElement>('[data-tbl-act="split"]');
    if (splitBtn && sel) {
        const a = selectedAnchor();
        const c = spec.cells[a.r]?.[a.c];
        const origin = c?.mergedBy || [a.r, a.c];
        const anchor = spec.cells[origin[0]]?.[origin[1]];
        splitBtn.disabled = locked || !anchor || (anchor.rowSpan <= 1 && anchor.colSpan <= 1);
    }
}

export function initTablePanel(): void {
    onTableSelectionChange(syncTablePanel);
    const card = $opt('tablePanelCard');
    card?.addEventListener('click', e => {
        const preset = (e.target as HTMLElement).closest<HTMLElement>('[data-tbl-preset]');
        if (preset?.dataset.tblPreset) {
            const el = tableEl();
            if (el?.table && !el.locked) applyTableMutation(el, applyTablePreset(el.table, preset.dataset.tblPreset as TablePreset));
            return;
        }
        const act = (e.target as HTMLElement).closest<HTMLElement>('[data-tbl-act]');
        if (act?.dataset.tblAct) runTableAct(act.dataset.tblAct);
    });
    const on = (id: string, fn: () => void): void => {
        $opt(id)?.addEventListener('change', fn);
    };
    on('tblHeaderRows', () => updateGlobal({ headerRows: Math.max(0, Math.min(tableEl()!.table!.rows, Math.round(num('tblHeaderRows', 1)))) }));
    on('tblHeaderCols', () => updateGlobal({ headerCols: Math.max(0, Math.min(tableEl()!.table!.cols, Math.round(num('tblHeaderCols', 0)))) }));
    on('tblZebra', () => updateGlobal({ zebra: $<HTMLInputElement>('tblZebra').checked }));
    on('tblHeaderBg', () => updateGlobal({ headerBg: $<HTMLInputElement>('tblHeaderBg').value }));
    on('tblHeaderTextColor', () => updateGlobal({ headerTextColor: $<HTMLInputElement>('tblHeaderTextColor').value }));
    on('tblEvenBg', () => updateGlobal({ evenBg: $<HTMLInputElement>('tblEvenBg').value }));
    on('tblOddBg', () => updateGlobal({ oddBg: $<HTMLInputElement>('tblOddBg').value }));
    on('tblBorderWidth', () => updateGlobal({ borderWidth: Math.max(0, Math.min(12, num('tblBorderWidth', 1))) }));
    on('tblBorderColor', () => updateGlobal({ borderColor: $<HTMLInputElement>('tblBorderColor').value }));
    on('tblBorderStyle', () => updateGlobal({ borderStyle: $<HTMLSelectElement>('tblBorderStyle').value as StrokeStyle }));
    on('tblFontFamily', () => updateGlobal({ fontFamily: $<HTMLInputElement>('tblFontFamily').value.trim() || 'sans-serif' }));
    on('tblFontSize', () => updateGlobal({ fontSize: Math.max(6, Math.min(120, num('tblFontSize', 14))) }));
    on('tblCellPadding', () => updateGlobal({ cellPadding: Math.max(0, Math.min(60, num('tblCellPadding', 8))) }));
    on('tblCellBg', () => { const v = $<HTMLInputElement>('tblCellBg').value; updateCells(c => { c.bgColor = v; }); });
    on('tblCellTextColor', () => { const v = $<HTMLInputElement>('tblCellTextColor').value; updateCells(c => { c.textColor = v; }); });
    on('tblCellAlign', () => { const v = $<HTMLSelectElement>('tblCellAlign').value as TableAlign | ''; updateCells(c => { if (v) c.align = v; else delete c.align; }); });
    on('tblCellVAlign', () => { const v = $<HTMLSelectElement>('tblCellVAlign').value as TableVAlign | ''; updateCells(c => { if (v) c.vAlign = v; else delete c.vAlign; }); });
    on('tblCellBold', () => { const v = $<HTMLInputElement>('tblCellBold').checked; updateCells(c => { c.bold = v; }); });
    $opt('btnTableImportApply')?.addEventListener('click', applyImport);
    $opt('tableImportText')?.addEventListener('keydown', e => {
        if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); applyImport(); }
    });
}
