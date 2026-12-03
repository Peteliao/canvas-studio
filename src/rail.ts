/* 左侧工具架分组：Photoshop 式一级图标 + 二级弹出菜单 */
import { SHAPE_MENU_BASIC, TYPE_LABELS, VECTOR_SHAPE_TYPES } from './constants';
import type { ElementType, ToolName } from './types';
import { $opt, elementIconEl, iconEl } from './utils';
import { EFFECT_PRESETS, effectThumbEl, insertEffectPreset } from './effects';

let shapeBtn: HTMLButtonElement | null = null;
let lineBtn: HTMLButtonElement | null = null;
let effectBtn: HTMLButtonElement | null = null;
let textBtn: HTMLButtonElement | null = null;
let shapeIcon: HTMLElement | null = null;
let lineIcon: HTMLElement | null = null;
let lineLabel: HTMLElement | null = null;
let textIcon: HTMLElement | null = null;
let textLabel: HTMLElement | null = null;
let shapeMenu: HTMLElement | null = null;
let lineMenu: HTMLElement | null = null;
let effectMenu: HTMLElement | null = null;
let textMenu: HTMLElement | null = null;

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

function setLineGlyph(name: 'arrow' | 'line' | 'pen'): void {
    setGlyph(lineIcon, iconEl(name));
    if (lineLabel) lineLabel.textContent = name === 'arrow' ? '箭头' : name === 'pen' ? '钢笔' : '线条';
}

function setTextGlyph(name: 'font' | 'paragraph'): void {
    setGlyph(textIcon, iconEl(name));
    if (textLabel) textLabel.textContent = name === 'paragraph' ? '段落文字' : '文字';
}

function closeMenus(): void {
    [shapeMenu, lineMenu, effectMenu, textMenu].forEach(m => { if (m) m.hidden = true; });
    [shapeBtn, lineBtn, effectBtn, textBtn].forEach(b => {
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

function makeTextItem(act: string, arg: string, icon: 'font' | 'paragraph', label: string, desc: string, hint: string): HTMLButtonElement {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'rail-menu-item text-tool-item';
    b.dataset.act = act;
    b.dataset.arg = arg;
    b.dataset.tool = arg;
    b.setAttribute('role', 'menuitem');
    b.title = `${label}（${hint}）`;
    const badge = document.createElement('span');
    badge.className = 'text-tool-icon';
    badge.appendChild(iconEl(icon));
    const copy = document.createElement('span');
    copy.className = 'text-tool-copy';
    const title = document.createElement('strong');
    title.textContent = label;
    const sub = document.createElement('small');
    sub.textContent = desc;
    copy.append(title, sub);
    const key = document.createElement('kbd');
    key.textContent = hint;
    b.append(badge, copy, key);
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

function buildLineMenu(host: HTMLElement): void {
    const items: { act: string; arg: 'arrow' | 'line' | 'pen'; label: string; hint: string }[] = [
        { act: 'addShape', arg: 'arrow', label: '箭头', hint: '' },
        { act: 'addShape', arg: 'line', label: '线条', hint: '' },
        { act: 'setTool', arg: 'pen', label: '钢笔', hint: 'P' }
    ];
    items.forEach(it => {
        const item = makeItem(it.act, it.arg, iconEl(it.arg), it.label, it.hint || undefined);
        item.addEventListener('click', () => { setLineGlyph(it.arg); closeMenus(); });
        host.appendChild(item);
    });
    host.style.gridTemplateColumns = 'repeat(3, 64px)';
}

function buildTextMenu(host: HTMLElement): void {
    const items: { act: string; arg: 'text' | 'paragraphText'; label: string; desc: string; hint: string; icon: 'font' | 'paragraph' }[] = [
        { act: 'setTool', arg: 'text', label: '单行文字', desc: '标题与短句 · 宽度随内容增长', hint: 'T', icon: 'font' },
        { act: 'setTool', arg: 'paragraphText', label: '段落文字', desc: '拖出文本框 · 按框宽自动换行', hint: 'Shift+T', icon: 'paragraph' }
    ];
    items.forEach(it => {
        const item = makeTextItem(it.act, it.arg, it.icon, it.label, it.desc, it.hint);
        item.addEventListener('click', () => { setTextGlyph(it.icon); syncTextMenuActive(it.arg); closeMenus(); });
        host.appendChild(item);
    });
}

function syncTextMenuActive(name: ToolName): void {
    if (!textMenu) return;
    textMenu.querySelectorAll<HTMLElement>('.rail-menu-item[data-arg]').forEach(item => {
        item.classList.toggle('active', item.dataset.arg === name);
    });
}

/** 工具切换时同步线条组与文字组图标 */
export function syncRailGroupForTool(name: ToolName): void {
    if (name === 'pen') setLineGlyph('pen');
    if (name === 'text') setTextGlyph('font');
    if (name === 'paragraphText') setTextGlyph('paragraph');
    syncTextMenuActive(name);
}

export function closeRailMenus(): void { closeMenus(); }

export function initRail(): void {
    shapeBtn = $opt<HTMLButtonElement>('railShapeBtn');
    lineBtn = $opt<HTMLButtonElement>('railLineBtn');
    effectBtn = $opt<HTMLButtonElement>('railEffectBtn');
    textBtn = $opt<HTMLButtonElement>('railText');
    shapeIcon = $opt('railShapeIcon');
    lineIcon = $opt('railLineIcon');
    lineLabel = $opt('railLineLabel');
    textIcon = $opt('railTextIcon');
    textLabel = $opt('railTextLabel');
    shapeMenu = $opt('railShapeMenu');
    lineMenu = $opt('railLineMenu');
    effectMenu = $opt('railEffectMenu');
    textMenu = $opt('railTextMenu');
    if (!shapeBtn || !lineBtn || !effectBtn || !textBtn || !shapeMenu || !lineMenu || !effectMenu || !textMenu) return;
    buildShapeMenu(shapeMenu);
    buildLineMenu(lineMenu);
    buildEffectMenu(effectMenu);
    buildTextMenu(textMenu);
    setGlyph(shapeIcon, iconEl('square'));
    setGlyph(lineIcon, iconEl('line'));
    setGlyph(textIcon, iconEl('font'));

    shapeBtn.addEventListener('click', e => { e.stopPropagation(); openMenu(shapeMenu, shapeBtn); });
    lineBtn.addEventListener('click', e => { e.stopPropagation(); openMenu(lineMenu, lineBtn); });
    effectBtn.addEventListener('click', e => { e.stopPropagation(); openMenu(effectMenu, effectBtn); });
    textBtn.addEventListener('click', e => { e.stopPropagation(); openMenu(textMenu, textBtn); });

    document.addEventListener('click', e => {
        const t = e.target as Node;
        if (shapeMenu!.contains(t) || lineMenu!.contains(t) || effectMenu!.contains(t) || textMenu!.contains(t) ||
            shapeBtn!.contains(t) || lineBtn!.contains(t) || effectBtn!.contains(t) || textBtn!.contains(t)) return;
        closeMenus();
    });
    document.addEventListener('keydown', e => {
        if (e.key !== 'Escape') return;
        if (!shapeMenu!.hidden || !lineMenu!.hidden || !effectMenu!.hidden || !textMenu!.hidden) { closeMenus(); e.stopPropagation(); }
    }, true);
    document.addEventListener('scroll', closeMenus, true);
    window.addEventListener('resize', closeMenus);
}
