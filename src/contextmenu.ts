/* 画布右键快捷菜单：复用 ACTIONS 委托，不改动物件数据 */
import { state } from './state';
import { iconEl } from './utils';
import { selectedEls } from './model';
import { setSelection } from './selection';

interface MenuItem {
    label: string;
    act?: string;
    arg?: string;
    icon?: string;
    danger?: boolean;
    sep?: boolean;
}

let menu: HTMLDivElement | null = null;

export function closeContextMenu(): void {
    if (menu) menu.hidden = true;
}

function ensureMenu(): HTMLDivElement {
    if (menu) return menu;
    menu = document.createElement('div');
    menu.id = 'canvasContextMenu';
    menu.className = 'context-menu';
    menu.hidden = true;
    document.body.appendChild(menu);
    document.addEventListener('pointerdown', e => {
        if (menu && !menu.hidden && !menu.contains(e.target as Node)) closeContextMenu();
    }, true);
    document.addEventListener('keydown', e => {
        if (e.key === 'Escape' && menu && !menu.hidden) {
            e.preventDefault(); e.stopPropagation(); closeContextMenu();
        }
    }, true);
    menu.addEventListener('click', e => {
        if ((e.target as HTMLElement).closest('button[data-act]')) window.setTimeout(closeContextMenu, 0);
    });
    return menu;
}

export function initContextMenu(): void {
    ensureMenu();
}

function isChrome(target: HTMLElement): boolean {
    return !!(target.closest && (target.closest('.topbar') || target.closest('.contextbar') ||
        target.closest('.tool-rail') || target.closest('.inspector') || target.closest('.statusbar') ||
        target.closest('.modal') || target.closest('.toast') || target.closest('.ruler') ||
        target.closest('.selection-tools') || target.closest('.style-brush-menu') ||
        target.closest('.shape-convert-menu') || target.closest('.paint-popover') ||
        target.closest('#canvasContextMenu')));
}

function menuItems(): MenuItem[] {
    const els = selectedEls();
    if (!els.length) return [];
    const allLocked = els.every(e => e.locked);
    const hasText = els.some(e => e.type === 'text');
    const items: MenuItem[] = [
        { label: allLocked ? '解除锁定' : '锁定物件', act: 'toggleLock', icon: allLocked ? 'unlock' : 'lock' },
        { label: '', sep: true },
        { label: '组合', act: 'groupSelected', icon: 'group' },
        { label: '解组', act: 'ungroupSelected', icon: 'ungroup' },
        { label: '', sep: true },
        { label: '创建副本', act: 'duplicateSelected', icon: 'copy' },
        { label: '上移一层', act: 'layer', arg: 'up', icon: 'layer-up' },
        { label: '下移一层', act: 'layer', arg: 'down', icon: 'layer-down' },
        { label: '', sep: true },
        { label: '复制', act: 'copyClipboard', icon: 'copy' },
        { label: '粘贴', act: 'pasteClipboard', icon: 'download' },
        { label: '', sep: true },
        { label: '删除', act: 'deleteSelected', icon: 'trash', danger: true }
    ];
    if (hasText) {
        items.push(
            { label: '', sep: true },
            { label: '字体 · 默认', act: 'setTextStyle', arg: 'font|sans-serif|400', icon: 'font' },
            { label: '字体 · 微软雅黑', act: 'setTextStyle', arg: "font|'Microsoft YaHei', sans-serif|400" },
            { label: '字体 · 宋体', act: 'setTextStyle', arg: "font|'SimSun', serif|400" },
            { label: '字重 · 常规', act: 'setTextStyle', arg: 'weight|400', icon: 'text-height' },
            { label: '字重 · 加粗', act: 'setTextStyle', arg: 'weight|700' },
            { label: '字号 · 16', act: 'setTextStyle', arg: 'size|16', icon: 'text-height' },
            { label: '字号 · 24', act: 'setTextStyle', arg: 'size|24' },
            { label: '字号 · 32', act: 'setTextStyle', arg: 'size|32' },
            { label: '左对齐', act: 'textAlign', arg: 'left', icon: 'align-left' },
            { label: '居中对齐', act: 'textAlign', arg: 'center', icon: 'align-center' },
            { label: '右对齐', act: 'textAlign', arg: 'right', icon: 'align-right' }
        );
    }
    return items;
}

function renderMenu(host: HTMLDivElement, items: MenuItem[]): void {
    host.textContent = '';
    items.forEach(item => {
        if (item.sep) {
            const sep = document.createElement('div');
            sep.className = 'context-menu-sep';
            host.appendChild(sep);
            return;
        }
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.dataset.act = item.act || '';
        if (item.arg !== undefined) btn.dataset.arg = item.arg;
        if (item.danger) btn.className = 'danger';
        if (item.icon) btn.appendChild(iconEl(item.icon));
        const label = document.createElement('span');
        label.textContent = item.label;
        btn.appendChild(label);
        host.appendChild(btn);
    });
}

/** 在画布物件上右键时打开快捷菜单；返回是否已接管本次右键 */
export function openCanvasContextMenu(e: MouseEvent): boolean {
    if (state.preview) return false;
    const target = e.target as HTMLElement;
    if (!target || target.closest('input, textarea, select, [contenteditable="true"]') || isChrome(target)) return false;
    const node = target.closest<HTMLElement>('.canvas-element');
    if (node && state.tool === 'select') {
        const id = node.dataset.id || '';
        if (id && !state.selection.includes(id)) setSelection([id]);
    }
    const items = menuItems();
    if (!items.length) return false;
    const host = ensureMenu();
    renderMenu(host, items);
    host.hidden = false;
    host.style.left = '0px'; host.style.top = '0px';
    const rect = host.getBoundingClientRect();
    const left = Math.max(8, Math.min(e.clientX, window.innerWidth - rect.width - 8));
    const top = Math.max(8, Math.min(e.clientY, window.innerHeight - rect.height - 8));
    host.style.left = left + 'px';
    host.style.top = top + 'px';
    return true;
}
