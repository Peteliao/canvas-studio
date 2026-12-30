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
import { syncTableFontSelect } from './fonts';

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
            next.colStripe = el.table.colStripe; next.colStripeHeader = el.table.colStripeHeader;
            next.evenColBg = el.table.evenColBg; next.oddColBg = el.table.oddColBg;
            next.borderColor = el.table.borderColor; next.borderWidth = el.table.borderWidth;
            next.borderStyle = el.table.borderStyle; next.fontFamily = el.table.fontFamily;
            next.fontSize = el.table.fontSize; next.textColor = el.table.textColor;
            next.cellPadding = el.table.cellPadding; next.zebra = el.table.zebra;
            next.lineSpacing = el.table.lineSpacing; next.letterSpacing = el.table.letterSpacing;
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

/** 修改全局样式字段（不触碰单元格内容）；live 预览只排程提交，松手/确认时再落历史 */
function updateGlobal(patch: Partial<CanvasElement['table']>, commitNow = true): void {
    const el = tableEl();
    if (!el?.table || el.locked) return;
    applyTableMutation(el, Object.assign(cloneSpec(el.table), patch), commitNow);
}

/** 修改所选单元格（无选区时作用于全部锚点格） */
function updateCells(fn: (cell: NonNullable<CanvasElement['table']>['cells'][number][number]) => void, commitNow = true): void {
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
    applyTableMutation(el, next, commitNow);
}

function selectedAnchor(): { r: number; c: number } {
    const sel = state.tableCellSel;
    return sel ? { r: sel.r1, c: sel.c1 } : { r: 0, c: 0 };
}

/** 收集选区（无选区时为全表）内所有合并单元格的锚点坐标 */
function mergedAnchorsInRange(spec: NonNullable<CanvasElement['table']>, sel: ReturnType<typeof getTableSel>): [number, number][] {
    const anchors: [number, number][] = [];
    const seen = new Set<string>();
    const consider = (r: number, c: number): void => {
        const cell = spec.cells[r]?.[c];
        if (!cell) return;
        const origin = cell.mergedBy || [r, c];
        const key = origin[0] + ',' + origin[1];
        if (seen.has(key)) return;
        seen.add(key);
        const anchor = spec.cells[origin[0]]?.[origin[1]];
        if (anchor && ((anchor.rowSpan || 1) > 1 || (anchor.colSpan || 1) > 1)) anchors.push([origin[0], origin[1]]);
    };
    if (!sel) {
        for (let r = 0; r < spec.rows; r++) {
            for (let c = 0; c < spec.cols; c++) consider(r, c);
        }
        return anchors;
    }
    const r1 = Math.min(sel.r1, sel.r2), r2 = Math.max(sel.r1, sel.r2);
    const c1 = Math.min(sel.c1, sel.c2), c2 = Math.max(sel.c1, sel.c2);
    for (let r = r1; r <= r2; r++) {
        for (let c = c1; c <= c2; c++) consider(r, c);
    }
    return anchors;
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
            const sel = getTableSel(el.id);
            const targets = mergedAnchorsInRange(spec, sel);
            if (!targets.length) {
                toast(sel ? '所选单元格不是合并单元格，无需拆分；请选中合并单元格或选中整个表格拆分全部' : '表格中没有合并单元格可拆分', 'error');
                return;
            }
            let next = spec;
            for (const [r, c] of targets) next = splitTableCell(next, r, c);
            applyTableMutation(el, next);
            toast(`已拆分 ${targets.length} 个合并单元格`, 'success');
            break;
        }
        case 'transparentCellBg': updateCells(c => { c.bgColor = 'transparent'; }); break;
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
        const dx = b.x2 - b.x1, dy = b.y2 - b.y1;
        const len = Math.max(1, Math.hypot(dx, dy));
        const angle = Math.atan2(dy, dx) * 180 / Math.PI;
        const l = buildElement('line', 0, 0);
        l.w = len; l.h = b.width;
        l.rotation = angle;
        l.x = (b.x1 + b.x2) / 2 - len / 2;
        l.y = (b.y1 + b.y2) / 2 - b.width / 2;
        l.line = { style: 'solid', width: b.width, color: b.color, wavyAmp: 5, dash: b.style, startCap: 'none', endCap: 'none', wavyFreq: 1, lineCap: 'butt' };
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
            runs: cell.runs.map(r => ({
                text: r.text, bold: !!r.bold, italic: !!r.italic, underline: !!r.underline, color: r.color || cell.textColor
            })),
            fontSize: cell.fontSize, fontFamily: cell.fontFamily, fontWeight: cell.fontWeight,
            lineHeight: cell.lineHeight, lineSpacing: cell.lineSpacing, letterSpacing: cell.letterSpacing,
            paraSpacing: 0, indent: 0, align: cell.align, sizeMode: 'fixed'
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

/** 按字体家族回显下拉框；缺失时临时插入当前字体项，避免静默跳回默认 */
function syncFontSelectValue(select: HTMLSelectElement | null, family: string | null | undefined, missingSuffix: string): void {
    if (!select) return;
    select.querySelectorAll('option[data-missing-font]').forEach(o => o.remove());
    if (!family) { select.value = ''; return; }
    const options = Array.from(select.options);
    const lower = family.toLowerCase();
    const match = options.find(o => !!o.value && o.value.split('|')[0] === family)
        || options.find(o => !!o.value && o.value.split('|')[0].toLowerCase() === lower);
    if (match) { select.value = match.value; return; }
    const opt = document.createElement('option');
    opt.value = family + '|400';
    opt.textContent = family + missingSuffix;
    opt.dataset.missingFont = '1';
    select.appendChild(opt);
    select.value = opt.value;
}

function parseFontFamily(raw: string | null | undefined): string {
    const family = String(raw || '').split('|')[0]?.trim() || 'sans-serif';
    return family.slice(0, 199);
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
    setVal('tblHeaderBg', spec.headerBg === 'transparent' ? '#ffffff' : spec.headerBg);
    setVal('tblHeaderTextColor', spec.headerTextColor === 'transparent' ? '#000000' : spec.headerTextColor);
    setVal('tblEvenBg', spec.evenBg === 'transparent' ? '#ffffff' : spec.evenBg);
    setVal('tblOddBg', spec.oddBg === 'transparent' ? '#ffffff' : spec.oddBg);
    setVal('tblColStripe', spec.colStripe === true);
    setVal('tblEvenColBg', spec.evenColBg === 'transparent' ? '#ffffff' : spec.evenColBg);
    setVal('tblOddColBg', spec.oddColBg === 'transparent' ? '#ffffff' : spec.oddColBg);
    setVal('tblColStripeHeader', spec.colStripeHeader === true);
    setVal('tblBorderWidth', spec.borderWidth);
    setVal('tblBorderColor', spec.borderColor === 'transparent' ? '#000000' : spec.borderColor);
    setVal('tblBorderStyle', spec.borderStyle);
    const fontSel = $opt<HTMLSelectElement>('tblFontFamily');
    if (fontSel) {
        fontSel.disabled = locked;
        syncFontSelectValue(fontSel, spec.fontFamily, '（当前）');
        fontSel.disabled = locked;
    }
    setVal('tblFontSize', spec.fontSize);
    setVal('tblCellPadding', spec.cellPadding);
    setVal('tblLineSpacing', spec.lineSpacing ?? 0);
    setVal('tblLetterSpacing', spec.letterSpacing ?? 0);
    card.querySelectorAll<HTMLElement>('[data-tbl-preset]').forEach(b =>
        b.classList.toggle('active', b.dataset.tblPreset === spec.presetStyle));
    card.querySelectorAll<HTMLElement>('[data-tbl-act]').forEach(b => { (b as HTMLButtonElement).disabled = locked; });

    const sel = getTableSel(el.id);
    const hint = $opt('tblSelHint');
    const info = $opt('tblSelInfo');
    let sampleCell: NonNullable<CanvasElement['table']>['cells'][number][number] | null = null;
    if (sel) {
        const r1 = Math.min(sel.r1, sel.r2), r2 = Math.max(sel.r1, sel.r2);
        const c1 = Math.min(sel.c1, sel.c2), c2 = Math.max(sel.c1, sel.c2);
        const label = r1 === r2 && c1 === c2 ? `第 ${r1 + 1} 行 · 第 ${c1 + 1} 列` : `R${r1 + 1}–${r2 + 1} × C${c1 + 1}–${c2 + 1}`;
        if (hint) hint.textContent = label;
        if (info) info.textContent = `${label}（${(r2 - r1 + 1) * (c2 - c1 + 1)} 格）· 双击格内编辑，Tab 切格`;
        const cell = spec.cells[r1][c1];
        sampleCell = cell || null;
        setVal('tblCellBg', cell.bgColor && cell.bgColor !== 'transparent' ? cell.bgColor : '#ffffff');
        setVal('tblCellTextColor', cell.textColor && cell.textColor !== 'transparent' ? cell.textColor : '#1e293b');
        setVal('tblCellAlign', cell.align || '');
        setVal('tblCellVAlign', cell.vAlign || '');
    } else {
        if (hint) hint.textContent = '全表';
        if (info) info.textContent = '未选单元格：点击或拖拽选区，双击进入内联编辑（Tab 切格 / Esc 退出）';
        setVal('tblCellAlign', ''); setVal('tblCellVAlign', '');
        for (const row of spec.cells) {
            const found = row.find(c => !c.mergedBy);
            if (found) { sampleCell = found; break; }
        }
    }
    // 单元格字体 / 字号 / 加粗 / 倾斜 / 下划线回显（未选单元格时按全表首个锚点格展示）
    const cellFontSel = $opt<HTMLSelectElement>('tblCellFontFamily');
    if (cellFontSel) {
        syncFontSelectValue(cellFontSel, sampleCell?.fontFamily || null, '（单元格字体）');
        cellFontSel.disabled = locked;
    }
    const cellSizeInput = $opt<HTMLInputElement>('tblCellFontSize');
    if (cellSizeInput) {
        cellSizeInput.value = sampleCell?.fontSize !== undefined && sampleCell?.fontSize !== null ? String(sampleCell.fontSize) : '';
        cellSizeInput.placeholder = String(spec.fontSize);
        cellSizeInput.disabled = locked;
    }
    const cellLineSpacingInput = $opt<HTMLInputElement>('tblCellLineSpacing');
    if (cellLineSpacingInput) {
        cellLineSpacingInput.value = sampleCell?.lineSpacing !== undefined && sampleCell?.lineSpacing !== null ? String(sampleCell.lineSpacing) : '';
        cellLineSpacingInput.placeholder = String(spec.lineSpacing ?? 0);
        cellLineSpacingInput.disabled = locked;
    }
    const cellLetterSpacingInput = $opt<HTMLInputElement>('tblCellLetterSpacing');
    if (cellLetterSpacingInput) {
        cellLetterSpacingInput.value = sampleCell?.letterSpacing !== undefined && sampleCell?.letterSpacing !== null ? String(sampleCell.letterSpacing) : '';
        cellLetterSpacingInput.placeholder = String(spec.letterSpacing ?? 0);
        cellLetterSpacingInput.disabled = locked;
    }
    const headerCell = sel ? (Math.min(sel.r1, sel.r2) < spec.headerRows || Math.min(sel.c1, sel.c2) < spec.headerCols) : false;
    const effWeight = sampleCell
        ? (sampleCell.fontWeight ?? (typeof sampleCell.bold === 'boolean' ? (sampleCell.bold ? 700 : 400) : (headerCell ? 700 : 400)))
        : 400;
    const setToggle = (id: string, active: boolean): void => {
        const b = $opt<HTMLButtonElement>(id);
        if (!b) return;
        b.classList.toggle('active', active);
        b.setAttribute('aria-pressed', String(active));
        b.disabled = locked;
    };
    setToggle('tblCellBold', effWeight >= 600);
    setToggle('tblCellItalic', sampleCell?.italic === true);
    setToggle('tblCellUnderline', sampleCell?.underline === true);

    // 斜线表头：数量与区域文字（每行映射一个区域）
    const diagSel = $opt<HTMLSelectElement>('tblCellDiagonal');
    const diagText = $opt<HTMLTextAreaElement>('tblCellDiagText');
    const singleSel = !!sel && sel.r1 === sel.r2 && sel.c1 === sel.c2;
    const diagN = sampleCell?.diagonal || 0;
    if (diagSel) {
        diagSel.value = String(diagN);
        diagSel.disabled = locked;
    }
    const diagLayoutSel = $opt<HTMLSelectElement>('tblCellDiagLayout');
    if (diagLayoutSel) {
        diagLayoutSel.value = sampleCell?.diagonalLayout === 'radial' ? 'radial' : 'horizontal';
        diagLayoutSel.disabled = locked || diagN === 0;
    }
    if (diagText) {
        diagText.disabled = locked || !singleSel || diagN === 0;
        const typingDiag = typeof document !== 'undefined' && document.activeElement === diagText;
        if (!typingDiag) diagText.value = diagN > 0 ? cellText(sampleCell || undefined) : '';
        diagText.placeholder = diagN > 0
            ? (singleSel ? `每行对应一个斜线区域（共 ${diagN + 1} 个区域，从上到下）` : '请单选一个单元格编辑斜线文字')
            : '先选择斜线数量，再输入斜线区域文字（每行对应一个区域，从上到下）';
    }
    // 单元格透明底色：选中格看首个锚点格；未选单元格时作用于全表，需全部已显式透明才高亮
    const transparentBtn = card.querySelector<HTMLButtonElement>('[data-tbl-act="transparentCellBg"]');
    const selectedCell = sel ? spec.cells[Math.min(sel.r1, sel.r2)]?.[Math.min(sel.c1, sel.c2)] : null;
    const cellTransparent = sel
        ? selectedCell?.bgColor === 'transparent'
        : spec.cells.every(row => row.every(c => !!c.mergedBy || c.bgColor === 'transparent'));
    if (transparentBtn) {
        transparentBtn.classList.toggle('active', cellTransparent);
        transparentBtn.setAttribute('aria-pressed', String(cellTransparent));
        transparentBtn.disabled = locked;
        transparentBtn.title = cellTransparent
            ? '当前为透明色（透出画布与下层物件）；点选颜色或恢复默认可覆盖'
            : '设为透明色（透出画布与下层物件）';
    }
    const cellBgInput = $opt<HTMLInputElement>('tblCellBg');
    if (cellBgInput) cellBgInput.title = cellTransparent ? '当前为透明色；选择颜色将覆盖透明' : '所选单元格底色';
    const splitBtn = card.querySelector<HTMLButtonElement>('[data-tbl-act="split"]');
    if (splitBtn) {
        // 始终可点击：选中合并区时拆分该合并区；选中整表时拆分全表所有合并区；无合并时给出提示
        splitBtn.disabled = locked;
        splitBtn.title = sel
            ? '拆分选区内的合并单元格（未合并单元格会提示无法拆分）'
            : '当前为整表选区：拆分表格内全部合并单元格';
    }
}

export function initTablePanel(): void {
    syncTableFontSelect();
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
    // 颜色 / 数值实时预览：input 事件即时改画布并排程提交，change 落定历史
    const onLive = (id: string, apply: (raw: string, commitNow: boolean) => void): void => {
        const node = $opt<HTMLInputElement>(id);
        if (!node) return;
        node.addEventListener('input', () => apply(node.value, false));
        node.addEventListener('change', () => apply(node.value, true));
    };
    on('tblHeaderRows', () => updateGlobal({ headerRows: Math.max(0, Math.min(tableEl()!.table!.rows, Math.round(num('tblHeaderRows', 1)))) }));
    on('tblHeaderCols', () => updateGlobal({ headerCols: Math.max(0, Math.min(tableEl()!.table!.cols, Math.round(num('tblHeaderCols', 0)))) }));
    on('tblColStripe', () => updateGlobal({ colStripe: $<HTMLInputElement>('tblColStripe').checked }));
    on('tblColStripeHeader', () => updateGlobal({ colStripeHeader: $<HTMLInputElement>('tblColStripeHeader').checked }));
    onLive('tblHeaderBg', (v, commitNow) => updateGlobal({ headerBg: v }, commitNow));
    onLive('tblHeaderTextColor', (v, commitNow) => updateGlobal({ headerTextColor: v }, commitNow));
    onLive('tblEvenBg', (v, commitNow) => updateGlobal({ evenBg: v }, commitNow));
    onLive('tblOddBg', (v, commitNow) => updateGlobal({ oddBg: v }, commitNow));
    onLive('tblEvenColBg', (v, commitNow) => updateGlobal({ evenColBg: v, colStripe: true }, commitNow));
    onLive('tblOddColBg', (v, commitNow) => updateGlobal({ oddColBg: v, colStripe: true }, commitNow));
    on('tblBorderWidth', () => updateGlobal({ borderWidth: Math.max(0, Math.min(12, num('tblBorderWidth', 1))) }));
    onLive('tblBorderColor', (v, commitNow) => updateGlobal({ borderColor: v }, commitNow));
    on('tblBorderStyle', () => updateGlobal({ borderStyle: $<HTMLSelectElement>('tblBorderStyle').value as StrokeStyle }));
    on('tblFontFamily', () => updateGlobal({ fontFamily: parseFontFamily($<HTMLSelectElement>('tblFontFamily').value) }));
    on('tblFontSize', () => updateGlobal({ fontSize: Math.max(6, Math.min(120, num('tblFontSize', 14))) }));
    on('tblCellPadding', () => updateGlobal({ cellPadding: Math.max(0, Math.min(60, num('tblCellPadding', 8))) }));
    on('tblLineSpacing', () => updateGlobal({ lineSpacing: Math.max(0, Math.min(100, num('tblLineSpacing', 0))) }));
    on('tblLetterSpacing', () => updateGlobal({ letterSpacing: Math.max(-10, Math.min(60, num('tblLetterSpacing', 0))) }));
    onLive('tblCellBg', (v, commitNow) => updateCells(c => { c.bgColor = v; }, commitNow));
    onLive('tblCellTextColor', (v, commitNow) => updateCells(c => { c.textColor = v; }, commitNow));
    on('tblCellAlign', () => { const v = $<HTMLSelectElement>('tblCellAlign').value as TableAlign | ''; updateCells(c => { if (v) c.align = v; else delete c.align; }); });
    on('tblCellVAlign', () => { const v = $<HTMLSelectElement>('tblCellVAlign').value as TableVAlign | ''; updateCells(c => { if (v) c.vAlign = v; else delete c.vAlign; }); });
    on('tblCellFontFamily', () => {
        const raw = $<HTMLSelectElement>('tblCellFontFamily').value;
        updateCells(c => { if (raw) c.fontFamily = parseFontFamily(raw); else delete c.fontFamily; });
    });
    on('tblCellFontSize', () => {
        const trimmed = $<HTMLInputElement>('tblCellFontSize').value.trim();
        const n = Number(trimmed);
        updateCells(c => {
            if (trimmed === '' || !Number.isFinite(n)) delete c.fontSize;
            else c.fontSize = Math.max(6, Math.min(200, n));
        });
    });
    on('tblCellLineSpacing', () => {
        const trimmed = $<HTMLInputElement>('tblCellLineSpacing').value.trim();
        const n = Number(trimmed);
        updateCells(c => {
            if (trimmed === '' || !Number.isFinite(n)) delete c.lineSpacing;
            else c.lineSpacing = Math.max(0, Math.min(100, n));
        });
    });
    on('tblCellLetterSpacing', () => {
        const trimmed = $<HTMLInputElement>('tblCellLetterSpacing').value.trim();
        const n = Number(trimmed);
        updateCells(c => {
            if (trimmed === '' || !Number.isFinite(n)) delete c.letterSpacing;
            else c.letterSpacing = Math.max(-10, Math.min(60, n));
        });
    });
    const bindCellToggle = (id: string, apply: (cell: NonNullable<CanvasElement['table']>['cells'][number][number], on: boolean) => void): void => {
        const btn = $opt<HTMLButtonElement>(id);
        btn?.addEventListener('click', e => {
            e.preventDefault();
            e.stopPropagation();
            if (btn.disabled) return;
            const next = !btn.classList.contains('active');
            updateCells(c => apply(c, next));
        });
    };
    bindCellToggle('tblCellBold', (c, on) => { c.bold = on; c.fontWeight = on ? 700 : 400; });
    bindCellToggle('tblCellItalic', (c, on) => { c.italic = on; });
    bindCellToggle('tblCellUnderline', (c, on) => { c.underline = on; });
    on('tblCellDiagonal', () => {
        const n = Math.max(0, Math.min(4, Math.round(Number($<HTMLSelectElement>('tblCellDiagonal').value) || 0)));
        updateCells(c => {
            if (n > 0) c.diagonal = n;
            else delete c.diagonal;
        });
    });
    on('tblCellDiagLayout', () => {
        const layout = $<HTMLSelectElement>('tblCellDiagLayout').value === 'radial' ? 'radial' : 'horizontal';
        updateCells(c => {
            if ((c.diagonal || 0) > 0) c.diagonalLayout = layout;
        });
    });
    const diagText = $opt<HTMLTextAreaElement>('tblCellDiagText');
    diagText?.addEventListener('input', () => {
        const el = tableEl();
        if (!el?.table || el.locked) return;
        const sel = getTableSel(el.id);
        if (!sel || sel.r1 !== sel.r2 || sel.c1 !== sel.c2) return;
        const next = cloneSpec(el.table);
        const cell = next.cells[sel.r1]?.[sel.c1];
        if (!cell || cell.mergedBy) return;
        const value = diagText.value.replace(/\r\n?/g, '\n');
        cell.runs = value ? [{ text: value, bold: false, italic: false, underline: false, color: '' }] : [];
        applyTableMutation(el, next, false);
    });
    $opt('btnTableImportApply')?.addEventListener('click', applyImport);
    $opt('tableImportText')?.addEventListener('keydown', e => {
        if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); applyImport(); }
    });
}
