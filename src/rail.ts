/* 左侧工具架分组：Photoshop 式一级图标 + 二级弹出菜单 */
import { SHAPE_MENU_BASIC, TYPE_LABELS, VECTOR_SHAPE_TYPES } from './constants';
import { state } from './state';
import type { ElementType, ToolName } from './types';
import { $opt, elementIconEl, iconEl } from './utils';
import { EFFECT_PRESETS, effectThumbEl, insertEffectPreset } from './effects';
import { LIGHT_PRESETS, lightThumbEl, insertLightPreset } from './lighting';
import { setTool } from './tools';
import { insertTableElement } from './elements';
import { MAX_TABLE_COLS, MAX_TABLE_ROWS } from './table-core';
import { openTableImportModal } from './tablepanel';
import { saveSettings } from './db';
import type { TablePreset } from './types';

// 记忆上次使用的文字工具（单行 / 段落），供 #railText 单击直达
let lastTextTool: 'text' | 'paragraphText' = 'text';
// 记忆上次使用的线条绘制工具（直线 / 箭头线 / 钢笔），供 #railLineBtn 单击直达
let lastLineTool: 'line' | 'arrowLine' | 'pen' = 'line';

let shapeBtn: HTMLButtonElement | null = null;
let lineBtn: HTMLButtonElement | null = null;
let effectBtn: HTMLButtonElement | null = null;
let lightBtn: HTMLButtonElement | null = null;
let textBtn: HTMLButtonElement | null = null;
let shapeIcon: HTMLElement | null = null;
let lineIcon: HTMLElement | null = null;
let lineLabel: HTMLElement | null = null;
let textIcon: HTMLElement | null = null;
let textLabel: HTMLElement | null = null;
let shapeMenu: HTMLElement | null = null;
let lineMenu: HTMLElement | null = null;
let effectMenu: HTMLElement | null = null;
let lightMenu: HTMLElement | null = null;
let textMenu: HTMLElement | null = null;
let tableBtn: HTMLButtonElement | null = null;
let tableMenu: HTMLElement | null = null;
let dimBtn: HTMLButtonElement | null = null;
let dimMenu: HTMLElement | null = null;
let tablePreset: TablePreset = 'grid';

function setGlyph(slot: HTMLElement | null, node: SVGElement): void {
    if (!slot) return;
    slot.textContent = '';
    slot.appendChild(node);
}

function setShapeGlyph(type: ElementType): void {
    setGlyph(shapeIcon, elementIconEl(type));
    const label = shapeBtn && shapeBtn.lastElementChild;
    if (label) label.textContent = TYPE_LABELS[type] || '形状';
}

function setLineGlyph(name: 'line' | 'arrowLine' | 'pen' | 'blockArrow'): void {
    setGlyph(lineIcon, name === 'blockArrow' ? elementIconEl('arrow') : iconEl(name === 'arrowLine' ? 'arrow' : name));
    if (lineLabel) lineLabel.textContent = name === 'arrowLine' ? '箭头线' : name === 'pen' ? '钢笔'
        : name === 'blockArrow' ? '箭头块' : '直线';
}

function setTextGlyph(name: 'font' | 'paragraph'): void {
    setGlyph(textIcon, iconEl(name));
    if (textLabel) textLabel.textContent = name === 'paragraph' ? '段落文字' : '文字';
}

function closeMenus(): void {
    [shapeMenu, lineMenu, effectMenu, lightMenu, textMenu, tableMenu, dimMenu].forEach(m => { if (m) m.hidden = true; });
    [shapeBtn, lineBtn, effectBtn, lightBtn, textBtn, tableBtn, dimBtn].forEach(b => {
        if (!b) return;
        b.classList.remove('menu-open');
        b.setAttribute('aria-expanded', 'false');
    });
}

function positionMenu(menu: HTMLElement, btn: HTMLElement): void {
    const r = btn.getBoundingClientRect();
    menu.style.visibility = 'hidden';
    menu.style.left = '0px';
    menu.style.top = '0px';
    const mw = menu.offsetWidth, mh = menu.offsetHeight;
    let left = r.right + 8;
    let top = r.top;
    if (left + mw > window.innerWidth - 8) left = Math.max(8, r.left - mw - 8);
    if (top + mh > window.innerHeight - 8) top = Math.max(8, window.innerHeight - mh - 8);
    menu.style.left = Math.round(left) + 'px';
    menu.style.top = Math.round(top) + 'px';
    menu.style.visibility = '';
}

function openMenu(menu: HTMLElement | null, btn: HTMLButtonElement | null): void {
    if (!menu || !btn) return;
    const willOpen = menu.hidden;
    closeMenus();
    if (!willOpen) return;
    menu.hidden = false;
    btn.classList.add('menu-open');
    btn.setAttribute('aria-expanded', 'true');
    positionMenu(menu, btn);
}

function makeItem(act: string, arg: string, icon: SVGElement, label: string, hint?: string): HTMLButtonElement {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'rail-menu-item';
    b.dataset.act = act;
    b.dataset.arg = arg;
    b.setAttribute('role', 'menuitem');
    b.title = label + (hint ? ' ' + hint : '');
    b.appendChild(icon);
    const span = document.createElement('span');
    span.textContent = label;
    b.appendChild(span);
    if (hint) {
        const k = document.createElement('kbd');
        k.textContent = hint;
        b.appendChild(k);
    }
    return b;
}

function buildShapeMenu(host: HTMLElement): void {
    const order: ElementType[] = [...SHAPE_MENU_BASIC, ...VECTOR_SHAPE_TYPES];
    order.forEach(type => {
        const item = makeItem('addShape', type, elementIconEl(type), TYPE_LABELS[type] || type);
        item.addEventListener('click', () => { setShapeGlyph(type); closeMenus(); });
        host.appendChild(item);
    });
    host.style.gridTemplateColumns = 'repeat(4, 60px)';
}

function buildEffectMenu(host: HTMLElement): void {
    EFFECT_PRESETS.forEach(p => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'rail-menu-item';
        b.dataset.effect = p.key;
        b.setAttribute('role', 'menuitem');
        b.title = p.label + '：' + p.desc + '（插入后选中点色板即可换色）';
        b.appendChild(effectThumbEl(p));
        const span = document.createElement('span');
        span.textContent = p.label;
        b.appendChild(span);
        b.addEventListener('click', () => { closeMenus(); insertEffectPreset(p); });
        host.appendChild(b);
    });
    host.style.gridTemplateColumns = 'repeat(4, 62px)';
}

function buildLightMenu(host: HTMLElement): void {
    LIGHT_PRESETS.forEach(p => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'rail-menu-item';
        b.dataset.light = p.key;
        b.setAttribute('role', 'menuitem');
        b.title = p.label + '：' + p.desc + '（插入后可在右侧「光照参数」调氛围与强度）';
        b.appendChild(lightThumbEl(p));
        const span = document.createElement('span');
        span.textContent = p.label;
        b.appendChild(span);
        b.addEventListener('click', () => { closeMenus(); insertLightPreset(p); });
        host.appendChild(b);
    });
    host.style.gridTemplateColumns = 'repeat(3, 68px)';
}

function buildLineMenu(host: HTMLElement): void {
    const items: { act: string; arg: string; glyph: string; label: string; hint: string; tool?: boolean }[] = [
        { act: 'setTool', arg: 'line', glyph: 'line', label: '直线', hint: 'L', tool: true },
        { act: 'setTool', arg: 'arrowLine', glyph: 'arrow', label: '箭头线', hint: '', tool: true },
        { act: 'setTool', arg: 'pen', glyph: 'pen', label: '钢笔', hint: 'P', tool: true },
        { act: 'addShape', arg: 'arrow', glyph: 'blockArrow', label: '块状箭头', hint: '' }
    ];
    items.forEach(it => {
        const icon = it.glyph === 'blockArrow' ? elementIconEl('arrow') : iconEl(it.glyph);
        const item = makeItem(it.act, it.arg, icon, it.label, it.hint || undefined);
        if (it.tool) item.dataset.tool = it.arg;
        item.addEventListener('click', () => {
            if (it.tool) {
                const name = it.arg as 'line' | 'arrowLine' | 'pen';
                lastLineTool = name;
                setLineGlyph(name);
            } else {
                setLineGlyph('blockArrow');
            }
            syncLineMenuActive(state.tool);
            closeMenus();
        });
        host.appendChild(item);
    });
    host.style.gridTemplateColumns = 'repeat(2, 98px)';
}

function syncLineMenuActive(name: ToolName): void {
    if (!lineMenu) return;
    lineMenu.querySelectorAll<HTMLElement>('.rail-menu-item[data-tool]').forEach(item => {
        item.classList.toggle('active', item.dataset.tool === name);
    });
}

function buildTextMenu(host: HTMLElement): void {
    const items: { act: string; arg: 'text' | 'paragraphText'; label: string; hint: string; icon: 'font' | 'paragraph' }[] = [
        { act: 'setTool', arg: 'text', label: '单行文字', hint: 'T', icon: 'font' },
        { act: 'setTool', arg: 'paragraphText', label: '段落文字', hint: 'Shift+T', icon: 'paragraph' }
    ];
    items.forEach(it => {
        const item = makeItem(it.act, it.arg, iconEl(it.icon), it.label, it.hint);
        item.dataset.tool = it.arg;
        item.addEventListener('click', () => { setTextGlyph(it.icon); syncTextMenuActive(it.arg); closeMenus(); });
        host.appendChild(item);
    });
    host.style.gridTemplateColumns = '168px';
}

function syncTextMenuActive(name: ToolName): void {
    if (!textMenu) return;
    textMenu.querySelectorAll<HTMLElement>('.rail-menu-item[data-arg]').forEach(item => {
        item.classList.toggle('active', item.dataset.arg === name);
    });
}

/** 8×8 悬停网格 + 4 种风格预设快捷入口 + 粘贴建表 */
function buildTableMenu(host: HTMLElement): void {
    const presets: { key: TablePreset; label: string }[] = [
        { key: 'grid', label: '网格表' },
        { key: 'threeLine', label: '三线表' },
        { key: 'card', label: '斑马卡片' },
        { key: 'minimal', label: '极简横线' }
    ];
    host.innerHTML = `<div class="table-grid-head"><span>选择表格尺寸</span><span class="value-tag" id="tblGridLabel">4 行 × 5 列</span></div>`
        + `<div class="table-size-row">`
        + `<label for="tblRowsInput">行</label><input type="number" id="tblRowsInput" class="num-mini" min="1" max="${MAX_TABLE_ROWS}" step="1" value="4" aria-label="表格行数">`
        + `<label for="tblColsInput">列</label><input type="number" id="tblColsInput" class="num-mini" min="1" max="${MAX_TABLE_COLS}" step="1" value="5" aria-label="表格列数">`
        + `<button type="button" class="text-btn table-size-insert" id="tblSizeInsert">插入表格</button>`
        + `</div>`
        + `<div class="table-grid-picker" id="tblGridPicker" role="grid" aria-label="8 行 8 列网格（也可手动输入行数、列数）"></div>`
        + `<div class="table-preset-row" id="tblPresetRow">${presets.map(p => `<button type="button" class="table-preset-btn" data-preset="${p.key}">${p.label}</button>`).join('')}</div>`
        + `<button type="button" class="text-btn table-paste-btn" id="tblPasteBtn"><svg class="ic"><use href="#i-clipboard"/></svg> 从 Excel / CSV / Markdown 粘贴建表</button>`;
    const picker = host.querySelector<HTMLElement>('#tblGridPicker')!;
    const label = host.querySelector<HTMLElement>('#tblGridLabel')!;
    const rowsInput = host.querySelector<HTMLInputElement>('#tblRowsInput')!;
    const colsInput = host.querySelector<HTMLInputElement>('#tblColsInput')!;
    const cells: HTMLButtonElement[] = [];
    for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'table-grid-cell';
            b.dataset.r = String(r); b.dataset.c = String(c);
            b.setAttribute('aria-label', `${r + 1} 行 × ${c + 1} 列`);
            picker.appendChild(b);
            cells.push(b);
            b.addEventListener('mouseenter', () => paintTableGrid(r, c, true));
            b.addEventListener('focus', () => paintTableGrid(r, c, true));
            b.addEventListener('click', () => {
                insertTableElement(r + 1, c + 1, tablePreset);
                closeMenus();
            });
        }
    }
    const clampSize = (): { rows: number; cols: number } => {
        const rows = Math.max(1, Math.min(MAX_TABLE_ROWS, Math.round(Number(rowsInput.value) || 1)));
        const cols = Math.max(1, Math.min(MAX_TABLE_COLS, Math.round(Number(colsInput.value) || 1)));
        return { rows, cols };
    };
    const paintTableGrid = (r: number, c: number, syncInputs = true): void => {
        const rows = Math.max(1, Math.min(MAX_TABLE_ROWS, Math.round(r) + 1));
        const cols = Math.max(1, Math.min(MAX_TABLE_COLS, Math.round(c) + 1));
        label.textContent = `${rows} 行 × ${cols} 列`;
        cells.forEach(b => b.classList.toggle('on', Number(b.dataset.r) < Math.min(rows, 8) && Number(b.dataset.c) < Math.min(cols, 8)));
        if (syncInputs) {
            rowsInput.value = String(rows);
            colsInput.value = String(cols);
        }
    };
    const paintFromInputs = (): void => {
        const { rows, cols } = clampSize();
        paintTableGrid(rows - 1, cols - 1, false);
    };
    const insertFromInputs = (): void => {
        const { rows, cols } = clampSize();
        rowsInput.value = String(rows);
        colsInput.value = String(cols);
        insertTableElement(rows, cols, tablePreset);
        closeMenus();
    };
    [rowsInput, colsInput].forEach(inp => {
        inp.addEventListener('input', paintFromInputs);
        inp.addEventListener('change', () => { paintFromInputs(); });
        inp.addEventListener('keydown', e => {
            if (e.key === 'Enter') { e.preventDefault(); insertFromInputs(); }
        });
    });
    host.querySelector<HTMLElement>('#tblSizeInsert')?.addEventListener('click', insertFromInputs);
    paintTableGrid(3, 4);
    host.querySelector<HTMLElement>('#tblPresetRow')?.addEventListener('click', e => {
        const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-preset]');
        if (!btn) return;
        const preset = btn.dataset.preset as TablePreset;
        tablePreset = preset;
        host.querySelectorAll('.table-preset-btn').forEach(b => b.classList.toggle('active', b === btn));
        insertTableElement(4, 5, preset);
        closeMenus();
    });
    host.querySelector<HTMLElement>('#tblPasteBtn')?.addEventListener('click', () => {
        closeMenus();
        openTableImportModal();
    });
}

/** CAD 标注二级菜单：6 种标注 + 连续标注模式开关 */
function buildDimMenu(host: HTMLElement): void {
    const items: { tool: ToolName; label: string }[] = [
        { tool: 'dimLinear', label: '线性标注（水平/垂直）' },
        { tool: 'dimAligned', label: '对齐标注（斜距）' },
        { tool: 'dimAngle', label: '角度标注' },
        { tool: 'dimRadius', label: '半径标注（点圆一键）' },
        { tool: 'dimDiameter', label: '直径标注（点圆一键）' },
        { tool: 'dimLeader', label: '引线批注' }
    ];
    host.innerHTML = `<div class="table-grid-head"><span>CAD 标注工具</span><span class="value-tag">智能捕捉</span></div>`
        + `<div class="dim-menu-items">${items.map(it => `<button type="button" class="text-btn dim-menu-item" data-tool="${it.tool}"><svg class="ic"><use href="#i-dimension"/></svg>${it.label}</button>`).join('')}</div>`
        + `<label class="switch-row"><input type="checkbox" id="dimContinuousChk" ${state.settings.dimContinuous ? 'checked' : ''}><span>连续标注模式</span></label>`;
    host.querySelectorAll<HTMLElement>('[data-tool]').forEach(b => {
        b.addEventListener('click', () => { setTool(b.dataset.tool as ToolName); closeMenus(); });
    });
    host.querySelector<HTMLInputElement>('#dimContinuousChk')?.addEventListener('change', e => {
        state.settings.dimContinuous = (e.target as HTMLInputElement).checked;
        saveSettings();
        const top = document.getElementById('btnDimContinuous');
        if (top) top.setAttribute('aria-pressed', String(state.settings.dimContinuous));
    });
}

/** 工具切换时同步线条组与文字组图标 */
export function syncRailGroupForTool(name: ToolName): void {
    if (dimBtn) dimBtn.classList.toggle('active', /^dim(Linear|Aligned|Angle|Radius|Diameter|Leader)$/.test(name));
    if (name === 'pen' || name === 'line' || name === 'arrowLine') {
        lastLineTool = name;
        setLineGlyph(name);
    }
    syncLineMenuActive(name);
    if (name === 'text') { lastTextTool = 'text'; setTextGlyph('font'); }
    if (name === 'paragraphText') { lastTextTool = 'paragraphText'; setTextGlyph('paragraph'); }
    syncTextMenuActive(name);
}

export function closeRailMenus(): void { closeMenus(); }

export function initRail(): void {
    shapeBtn = $opt<HTMLButtonElement>('railShapeBtn');
    lineBtn = $opt<HTMLButtonElement>('railLineBtn');
    effectBtn = $opt<HTMLButtonElement>('railEffectBtn');
    lightBtn = $opt<HTMLButtonElement>('railLightBtn');
    textBtn = $opt<HTMLButtonElement>('railText');
    shapeIcon = $opt('railShapeIcon');
    lineIcon = $opt('railLineIcon');
    lineLabel = $opt('railLineLabel');
    textIcon = $opt('railTextIcon');
    textLabel = $opt('railTextLabel');
    shapeMenu = $opt('railShapeMenu');
    lineMenu = $opt('railLineMenu');
    effectMenu = $opt('railEffectMenu');
    lightMenu = $opt('railLightMenu');
    textMenu = $opt('railTextMenu');
    tableBtn = $opt<HTMLButtonElement>('railTableBtn');
    tableMenu = $opt('railTableMenu');
    dimBtn = $opt<HTMLButtonElement>('railDimBtn');
    dimMenu = $opt('railDimMenu');
    if (!shapeBtn || !lineBtn || !effectBtn || !lightBtn || !textBtn || !shapeMenu || !lineMenu || !effectMenu || !lightMenu || !textMenu || !tableBtn || !tableMenu || !dimBtn || !dimMenu) return;
    buildShapeMenu(shapeMenu);
    buildLineMenu(lineMenu);
    buildEffectMenu(effectMenu);
    buildLightMenu(lightMenu);
    buildTextMenu(textMenu);
    buildTableMenu(tableMenu);
    buildDimMenu(dimMenu);
    setGlyph(shapeIcon, iconEl('square'));
    setLineGlyph('line');
    setGlyph(textIcon, iconEl('font'));

    shapeBtn.addEventListener('click', e => { e.stopPropagation(); openMenu(shapeMenu, shapeBtn); });
    // 线条按钮：未处于线条工具时单击直达上次记忆的绘制工具（直线 / 箭头线 / 钢笔）；
    // 已激活时再次点击、点击右下角标区域或右键展开菜单切换 4 个子项
    lineBtn.addEventListener('click', e => {
        e.stopPropagation();
        const inLineTool = state.tool === 'line' || state.tool === 'arrowLine' || state.tool === 'pen';
        const rect = lineBtn!.getBoundingClientRect();
        const onCorner = e.clientX >= rect.right - 16 && e.clientY >= rect.bottom - 16;
        if (inLineTool || onCorner) openMenu(lineMenu, lineBtn);
        else setTool(lastLineTool);
    });
    lineBtn.addEventListener('contextmenu', e => {
        e.preventDefault();
        e.stopPropagation();
        openMenu(lineMenu, lineBtn);
    });
    tableBtn.addEventListener('click', e => { e.stopPropagation(); openMenu(tableMenu, tableBtn); });
    dimBtn.addEventListener('click', e => { e.stopPropagation(); openMenu(dimMenu, dimBtn); });
    effectBtn.addEventListener('click', e => { e.stopPropagation(); openMenu(effectMenu, effectBtn); });
    lightBtn.addEventListener('click', e => { e.stopPropagation(); openMenu(lightMenu, lightBtn); });
    // 文字按钮：未处于文字工具时单击直达上次记忆的文字工具；已在文字工具时再次点击、
    // 点击右下角角标区域或右键才展开二级菜单切换「单行 / 段落」
    textBtn.addEventListener('click', e => {
        e.stopPropagation();
        const inTextTool = state.tool === 'text' || state.tool === 'paragraphText';
        const rect = textBtn!.getBoundingClientRect();
        const onCorner = e.clientX >= rect.right - 16 && e.clientY >= rect.bottom - 16;
        if (inTextTool || onCorner) openMenu(textMenu, textBtn);
        else setTool(lastTextTool);
    });
    textBtn.addEventListener('contextmenu', e => {
        e.preventDefault();
        e.stopPropagation();
        openMenu(textMenu, textBtn);
    });

    document.addEventListener('click', e => {
        const t = e.target as Node;
        if (shapeMenu!.contains(t) || lineMenu!.contains(t) || effectMenu!.contains(t) || lightMenu!.contains(t) || textMenu!.contains(t) || tableMenu!.contains(t) || dimMenu!.contains(t) ||
            shapeBtn!.contains(t) || lineBtn!.contains(t) || effectBtn!.contains(t) || lightBtn!.contains(t) || textBtn!.contains(t) || tableBtn!.contains(t) || dimBtn!.contains(t)) return;
        closeMenus();
    });
    document.addEventListener('keydown', e => {
        if (e.key !== 'Escape') return;
        if (!shapeMenu!.hidden || !lineMenu!.hidden || !effectMenu!.hidden || !lightMenu!.hidden || !textMenu!.hidden || !tableMenu!.hidden || !dimMenu!.hidden) { closeMenus(); e.stopPropagation(); }
    }, true);
    document.addEventListener('scroll', closeMenus, true);
    window.addEventListener('resize', closeMenus);
}
