/* 画布右键快捷菜单：复用 ACTIONS 委托，不改动物件数据 */
import { state } from './state';
import { iconEl } from './utils';
import { selectedEls } from './model';
import { setSelection } from './selection';
import { canConvertToCurve } from './convert-curve';
import { linkCompatibility } from './linked';
import { warmOcrEngine } from './ocr';
import type { CanvasElement } from './types';

interface MenuItem {
    label: string;
    act?: string;
    arg?: string;
    icon?: string;
    danger?: boolean;
    sep?: boolean;
    subId?: string;
    sub?: MenuItem[];
}

let menu: HTMLDivElement | null = null;
let submenu: HTMLDivElement | null = null;
let submenuAnchor: HTMLElement | null = null;
const submenuData = new Map<string, MenuItem[]>();

export function closeContextMenu(): void {
    if (submenu) submenu.hidden = true;
    submenuAnchor = null;
    if (menu) menu.hidden = true;
}

function closeSubmenu(): void {
    if (submenu) submenu.hidden = true;
    submenuAnchor = null;
}

function ensureMenu(): HTMLDivElement {
    if (menu) return menu;
    menu = document.createElement('div');
    menu.id = 'canvasContextMenu';
    menu.className = 'context-menu';
    menu.hidden = true;
    document.body.appendChild(menu);
    document.addEventListener('pointerdown', e => {
        const t = e.target as Node;
        if (menu && !menu.hidden && !menu.contains(t) && !(submenu && submenu.contains(t))) closeContextMenu();
    }, true);
    document.addEventListener('keydown', e => {
        if (e.key === 'Escape' && menu && !menu.hidden) {
            e.preventDefault(); e.stopPropagation(); closeContextMenu();
        }
    }, true);
    menu.addEventListener('click', e => {
        const t = e.target as HTMLElement;
        const subBtn = t.closest<HTMLElement>('button[data-submenu]');
        if (subBtn) { openSubmenu(subBtn, subBtn.dataset.submenu || ''); return; }
        if (t.closest('button[data-act]')) window.setTimeout(closeContextMenu, 0);
    });
    menu.addEventListener('pointerover', e => {
        const btn = (e.target as HTMLElement).closest<HTMLElement>('button[data-submenu]');
        if (btn && btn !== submenuAnchor) openSubmenu(btn, btn.dataset.submenu || '');
        else if (!btn && submenu && !submenu.hidden) closeSubmenu();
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

/** 空白画布右键：粘贴、视图与辅助开关 */
function canvasMenuItems(): MenuItem[] {
    return [
        { label: '粘贴', act: 'pasteClipboard', icon: 'clipboard' },
        { label: '原位粘贴', act: 'pasteInPlace', icon: 'clipboard' },
        { label: '全选', act: 'selectAll', icon: 'square' },
        { label: '', sep: true },
        { label: '适应屏幕', act: 'fitToScreen', icon: 'fit' },
        { label: '复位视图 (100%)', act: 'resetView', icon: 'center' },
        { label: '', sep: true },
        { label: '显示网格', act: 'toggleGrid', icon: 'grid' },
        { label: '智能捕捉', act: 'toggleSnap', icon: 'magnet' },
        { label: '尺寸标注', act: 'toggleGuides', icon: 'move' },
        { label: '', sep: true },
        { label: '插入二维码…', act: 'openQr', icon: 'qr' },
        { label: '图标库…', act: 'openIconLibrary', icon: 'library' },
        { label: '模板库…', act: 'openTemplateLibrary', icon: 'template' }
    ];
}

function menuItems(): MenuItem[] {
    const els = selectedEls();
    if (!els.length) return canvasMenuItems();
    const allLocked = els.every(e => e.locked);
    const hasText = els.some(e => e.type === 'text');
    const singleImage = els.length === 1 && els[0].type === 'image' && !!els[0].image;
    const curve = els.length === 1 && els[0].type === 'curve' ? els[0] : null;
    const selectedIds = new Set(els.map(e => e.id));
    const canReleaseClip = els.some(e => !!e.clipId) ||
        state.model.elements.some(e => !!e.clipId && selectedIds.has(e.clipId));
    const items: MenuItem[] = [
        { label: allLocked ? '解除锁定' : '锁定物件', act: 'toggleLock', icon: allLocked ? 'unlock' : 'lock' },
        { label: '', sep: true },
        { label: '组合', act: 'groupSelected', icon: 'group' },
        { label: '解组', act: 'ungroupSelected', icon: 'ungroup' },
        { label: '', sep: true },
        { label: '左右翻转', act: 'flipHorizontal', icon: 'flip-h' },
        { label: '上下翻转', act: 'flipVertical', icon: 'flip-v' },
        { label: '沿轴镜像', act: 'mirrorAxis', icon: 'mirror-axis' },
        { label: '镜像副本', act: 'mirrorAxisCopy', icon: 'mirror-copy' },
        { label: '', sep: true },
        { label: '创建副本', act: 'duplicateSelected', icon: 'copy' },
        { label: '阵列复制…', act: 'openArray', icon: 'array' },
        { label: '', sep: true },
        { label: '置顶', act: 'layer', arg: 'top', icon: 'layer-top' },
        { label: '上移一层', act: 'layer', arg: 'up', icon: 'layer-up' },
        { label: '下移一层', act: 'layer', arg: 'down', icon: 'layer-down' },
        { label: '置底', act: 'layer', arg: 'bottom', icon: 'layer-bottom' },
        { label: '', sep: true },
        { label: '复制', act: 'copyClipboard', icon: 'copy' },
        { label: '粘贴', act: 'pasteClipboard', icon: 'clipboard' },
        { label: '原位粘贴', act: 'pasteInPlace', icon: 'clipboard' },
        { label: '', sep: true },
        { label: '等分参考线…', act: 'openDivide', icon: 'ruler' },
        { label: '建立剪切蒙版', act: 'createClipMask', icon: 'clip-mask' },
        { label: '释放剪切蒙版', act: 'releaseClipMask', icon: 'clip-mask' },
        { label: '转为曲线', act: 'convertToCurve', icon: 'curve' },
        { label: '剪刀剪开路径', act: 'curveOp', arg: 'scissor', icon: 'scissors' },
        { label: '', sep: true },
        { label: '删除', act: 'deleteSelected', icon: 'trash', danger: true }
    ];
    if (linkCompatibility().ok) {
        const at = items.findIndex(i => i.act === 'createClipMask');
        items.splice(at, 0,
            { label: '关联副本', act: 'linkSelected', icon: 'link' },
            { label: '创建组件', act: 'createComponent', icon: 'layers' });
    }
    if (els.length < 2) items.splice(items.findIndex(i => i.act === 'createClipMask'), 1);
    if (!canReleaseClip) items.splice(items.findIndex(i => i.act === 'releaseClipMask'), 1);
    if (!els.some(e => !e.locked && canConvertToCurve(e))) items.splice(items.findIndex(i => i.act === 'convertToCurve'), 1);
    if (!curve) items.splice(items.findIndex(i => i.act === 'curveOp'), 1);
    if (singleImage) {
        items.splice(items.findIndex(i => i.act === 'deleteSelected'), 0,
            { label: '', sep: true },
            { label: 'OCR 识别文字…', act: 'ocrFromSelected', icon: 'ocr' });
    }
    if (hasText) {
        items.push(
            { label: '', sep: true },
            { label: '字体', subId: 'font', icon: 'font', sub: fontItems() },
            { label: '字体粗细', subId: 'weight', icon: 'text-height', sub: weightItems() },
            { label: '字号', subId: 'size', icon: 'text-height', sub: sizeItems() },
            { label: '对齐', subId: 'align', icon: 'align-left', sub: alignItems() }
        );
    }
    return items;
}

function fontItems(): MenuItem[] {
    const select = document.getElementById('fontFamilyInput') as HTMLSelectElement | null;
    if (!select) return [];
    return Array.from(select.querySelectorAll<HTMLOptionElement>('option:not([data-missing-font])')).map(o => ({
        label: (o.textContent || o.value).trim(),
        act: 'setTextStyle',
        arg: 'font|' + o.value
    }));
}

function weightItems(): MenuItem[] {
    const labels: [number, string][] = [
        [100, '细体 100'], [300, '轻体 300'], [400, '常规 400'],
        [500, '中等 500'], [700, '加粗 700'], [900, '特粗 900']
    ];
    return labels.map(([w, label]) => ({ label, act: 'setTextStyle', arg: 'weight|' + w }));
}

function sizeItems(): MenuItem[] {
    return [12, 14, 16, 18, 20, 24, 28, 32, 40, 48, 64].map(n => ({
        label: String(n), act: 'setTextStyle', arg: 'size|' + n
    }));
}

function alignItems(): MenuItem[] {
    return [
        { label: '左对齐', act: 'textAlign', arg: 'left', icon: 'align-left' },
        { label: '居中对齐', act: 'textAlign', arg: 'center', icon: 'align-center' },
        { label: '右对齐', act: 'textAlign', arg: 'right', icon: 'align-right' },
        { label: '两端对齐', act: 'textAlign', arg: 'justify', icon: 'align-justify' }
    ];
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
        if (item.sub && item.subId) {
            btn.dataset.submenu = item.subId;
            submenuData.set(item.subId, item.sub);
        } else if (item.act) {
            btn.dataset.act = item.act;
            if (item.arg !== undefined) btn.dataset.arg = item.arg;
        }
        if (item.danger) btn.className = 'danger';
        if (item.icon) btn.appendChild(iconEl(item.icon));
        const label = document.createElement('span');
        label.textContent = item.label;
        btn.appendChild(label);
        if (item.sub) {
            const arrow = document.createElement('span');
            arrow.className = 'context-menu-arrow';
            arrow.textContent = '›';
            btn.appendChild(arrow);
        }
        host.appendChild(btn);
    });
}

function openSubmenu(anchor: HTMLElement, id: string): void {
    const items = submenuData.get(id);
    if (!items || !items.length) return;
    if (!submenu) {
        submenu = document.createElement('div');
        submenu.className = 'context-menu context-menu-sub';
        submenu.hidden = true;
        document.body.appendChild(submenu);
        submenu.addEventListener('click', e => {
            if ((e.target as HTMLElement).closest('button[data-act]')) window.setTimeout(closeContextMenu, 0);
        });
    }
    renderMenu(submenu, items);
    submenu.hidden = false;
    submenu.style.left = '0px'; submenu.style.top = '0px';
    const ar = anchor.getBoundingClientRect();
    const sr = submenu.getBoundingClientRect();
    let left = ar.right + 4;
    if (left + sr.width > window.innerWidth - 8) left = ar.left - sr.width - 4;
    let top = ar.top;
    if (top + sr.height > window.innerHeight - 8) top = window.innerHeight - sr.height - 8;
    submenu.style.left = Math.max(8, left) + 'px';
    submenu.style.top = Math.max(8, top) + 'px';
    submenuAnchor = anchor;
}

/** 在画布物件上右键时打开快捷菜单；hitEl 为世界坐标精确拾取结果（支持空心图形穿透） */
export function openCanvasContextMenu(e: MouseEvent, hitEl?: CanvasElement | null): boolean {
    if (state.preview) return false;
    const target = e.target as HTMLElement;
    if (!target || target.closest('input, textarea, select, [contenteditable="true"]') || isChrome(target)) return false;
    const el = hitEl !== undefined ? hitEl : null;
    if (el && state.tool === 'select' && !state.selection.includes(el.id)) setSelection([el.id]);
    // 空白处右键显示画布菜单，物件上右键显示物件菜单
    const items = el ? menuItems() : canvasMenuItems();
    if (!items.length) return false;
    // 打开右键菜单即轻量预热 OCR 引擎（Tiny 会话），点击 OCR 入口时零等待
    void warmOcrEngine();
    const host = ensureMenu();
    closeSubmenu();
    submenuData.clear();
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
