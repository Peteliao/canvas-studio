/* 全局快捷键：命令型快捷键走 Photoshop / Illustrator 习惯映射表 + 自定义覆盖 */
import { state } from './state';
import { $, round2, dialogCancel, visibleModalId } from './utils';
import { selectedEls, sortedElements } from './model';
import { undo, redo, scheduleCommit } from './history';
import { fitToScreen } from './view';
import { setSelection, deselectAll, setTransformMode } from './selection';
import { duplicateSelected, deleteSelected, addShape, moveSelected } from './elements';
import { exportConfig } from './project';
import { groupSelected, ungroupSelected, expandGroupIds } from './layerlist';
import { toggleSetting, toggleMeasureType } from './theme';
import { newProject } from './projects';
import { showShortcuts } from './actions';
import { openPrintModal } from './print';
import { setTool, togglePreview } from './tools';
import { finishPen, cancelPen, renderPenDraft } from './interaction';
import { cancelDimensionDraw, commitDimensionDraft, dimensionRequiredPoints } from './dimension';
import { cancelMirror } from './mirror';
import { finishTextEdit, startTextEdit, applyInlineStyle } from './richtext';
import { currentGuide, guideGeom, drawGuides, deleteGuide } from './guides';
import { drawMeasure } from './measure';
import { endRelLayer } from './layers';
import { closeModal } from './cropper';
import { copyToClipboardSystem, pasteFromClipboardSystem } from './clipboard';
import { cancelStylePick, exitIsolation } from './selectiontools';
import { resolveHotkey } from './hotkey-core';

export function isInputActive(): boolean {
    const a = document.activeElement;
    return !!a && (a.tagName === 'INPUT' || a.tagName === 'SELECT' || a.tagName === 'TEXTAREA' || (a as HTMLElement).isContentEditable);
}
// 仅文本录入类控件（文本输入框 / 多行文本 / 下拉 / 可编辑区）需要拦截快捷键；
// 滑块、颜色、开关等控件聚焦时快捷键应照常工作。
export function isTextEntryActive(): boolean {
    const a = document.activeElement as HTMLElement | null;
    if (!a) return false;
    if (a.isContentEditable) return true;
    if (a.tagName === 'TEXTAREA' || a.tagName === 'SELECT') return true;
    if (a.tagName === 'INPUT') {
        const type = (a as HTMLInputElement).type;
        return type !== 'range' && type !== 'color' && type !== 'checkbox' && type !== 'radio'
            && type !== 'button' && type !== 'submit' && type !== 'reset' && type !== 'file';
    }
    return false;
}
/** Tab 循环选择：按图层列表顺序（最上层优先）逐个切换可见且未锁定的元素。
 *  组合按一个单元计算（选组内任一成员都会整组选中），以顶层的已选单元为锚点继续循环 */
function cycleSelection(dir: number): void {
    const full = sortedElements().reverse().filter(el => el.visible && !el.locked);
    const units: typeof full = [];
    const seenGroups = new Set<string>();
    for (const el of full) {
        if (el.groupId) {
            if (seenGroups.has(el.groupId)) continue;
            seenGroups.add(el.groupId);
        }
        units.push(el);
    }
    if (!units.length) return;
    const selected = new Set(state.selection);
    const selectedGroups = new Set<string>();
    state.model.elements.forEach(el => { if (el.groupId && selected.has(el.id)) selectedGroups.add(el.groupId); });
    const isAnchor = (el: typeof full[number]): boolean => selected.has(el.id) || !!(el.groupId && selectedGroups.has(el.groupId));
    const cur = units.findIndex(isAnchor);
    const next = cur >= 0 ? (cur + dir + units.length) % units.length : (dir > 0 ? 0 : units.length - 1);
    setSelection([units[next].id]);
}
/** 焦点不在界面控件上时，Tab 才用于画布图层循环（保留键盘可达性） */
function canvasTabAllowed(): boolean {
    const a = document.activeElement as HTMLElement | null;
    if (!a || a === document.body || a.id === 'viewport' || a.closest('#viewport')) return true;
    return false;
}

const FULLWIDTH_DIGITS = '１２３４５６';
/** 兼容中文输入法的 Process/Unidentified 键值、全角数字与小键盘 */
function measureDigit(e: KeyboardEvent): number | null {
    const k = e.key;
    if (k.length === 1) {
        if (k >= '1' && k <= '6') return Number(k);
        const i = FULLWIDTH_DIGITS.indexOf(k);
        return i >= 0 ? i + 1 : null;
    }
    if (k !== 'Process' && k !== 'Unidentified' && k !== '') return null;
    const m = /^(?:Digit|Numpad)([1-6])$/.exec(e.code);
    if (m) return Number(m[1]);
    if (e.keyCode >= 49 && e.keyCode <= 54) return e.keyCode - 48;
    if (e.keyCode >= 97 && e.keyCode <= 102) return e.keyCode - 96;
    return null;
}

/** 执行映射表解析出的命令；返回 true 表示已消费该按键 */
function runCommand(id: string, e: KeyboardEvent): boolean {
    switch (id) {
        case 'undo': undo(); return true;
        case 'redo': redo(); return true;
        case 'copy': void copyToClipboardSystem(); return true;
        // 原位粘贴：PS 习惯 Ctrl+Shift+V（兼容旧实现 e.shiftKey && e.code === 'KeyV'），AI 习惯 Ctrl+F
        case 'pasteInPlace': void pasteFromClipboardSystem(true); return true;
        case 'duplicate': duplicateSelected(); return true;
        case 'selectAll': setSelection(expandGroupIds(state.model.elements.map(x => x.id))); return true;
        case 'deselect': deselectAll(); return true;
        case 'delete':
            if (state.guideSel) deleteGuide(state.guideSel);
            else deleteSelected();
            return true;
        case 'save': void exportConfig(); return true;
        case 'newProject': void newProject(); return true;
        case 'group': groupSelected(); return true;
        case 'ungroup': ungroupSelected(); return true;
        case 'fitToScreen': fitToScreen(); return true;
        case 'toggleGrid': toggleSetting('grid', '网格'); return true;
        case 'toolSelect': setTool('select'); return true;
        case 'toolPan': setTool('pan'); return true;
        case 'toolText': setTool(e.shiftKey ? 'paragraphText' : 'text'); return true;
        case 'toolParagraphText': setTool('paragraphText'); return true;
        case 'toolPen': setTool(state.tool === 'pen' ? 'select' : 'pen'); return true;
        case 'toolLine': setTool(state.tool === 'line' ? 'select' : 'line'); return true;
        case 'toolBucket': setTool('bucket'); return true;
        case 'toolEyedropper': setTool('eyedropper'); return true;
        case 'toolTransparency': setTool('transparency'); return true;
        case 'insertRect': addShape('rect'); return true;
        case 'showShortcuts': showShortcuts(); return true;
        case 'print': openPrintModal(); return true;
        default: return false;
    }
}

export function bindHotkeys(): void {
    document.addEventListener('keydown', e => {
        // 打印：阻止浏览器直接打印整个编辑器壳层，改为打开打印设置与预览弹窗
        const modKey = e.ctrlKey || e.metaKey;
        if (modKey && !e.altKey && (e.code === 'KeyP' || e.key.toLowerCase() === 'p')) {
            e.preventDefault();
            if (!e.repeat) openPrintModal();
            return;
        }
        const modalId = visibleModalId();
        if (modalId) {
            if (e.key === 'Escape') {
                e.preventDefault();
                if (modalId === 'appDialog') dialogCancel();
                else closeModal(modalId);
            }
            return;
        }
        if (e.isComposing) return;
        if (state.preview) {
            if (e.key === 'Escape') { e.preventDefault(); togglePreview(); }
            return;
        }
        const keyTarget = e.target instanceof HTMLElement ? e.target : null;
        if (keyTarget?.closest('button, a, [role="button"]') && (e.key === 'Enter' || e.code === 'Space')) return;
        const ctrl = e.ctrlKey || e.metaKey;
        // 数字键 1–5（或 Alt+1–5）：五类标注；6（或 Alt+6）：智能捕捉
        // 放在文本拦截之前：颜色/滑块等控件聚焦后也能直接使用；输入框内保留普通数字，
        // 但 Alt+数字 始终生效，避免焦点在数值框时快捷键失效
        const digit = measureDigit(e);
        const altToggle = digit !== null && e.altKey && !ctrl && !e.getModifierState('AltGraph');
        const plainToggle = digit !== null && !e.altKey && !ctrl && !isTextEntryActive();
        if (digit !== null && (altToggle || plainToggle) && !e.repeat) {
            e.preventDefault();
            if (digit === 6) { toggleSetting('snap', '智能捕捉'); return; }
            const kinds = ['size', 'canvas', 'gap', 'align', 'guide'] as const;
            const kind = kinds[digit - 1];
            if (kind) toggleMeasureType(kind);
            return;
        }
        const typing = isInputActive();

        // 编辑态一律让浏览器原生处理，避免文本内撤销误重建画布 / 丢字
        if (typing) {
            // 编辑态拦截 Ctrl/⌘ + B/I/U，走统一的行内样式切换（替代浏览器原生 execCommand）
            if (state.isTextEditing && ctrl && !e.altKey && (e.code === 'KeyB' || e.code === 'KeyI' || e.code === 'KeyU')) {
                e.preventDefault();
                applyInlineStyle(e.code === 'KeyB' ? 'b' : e.code === 'KeyI' ? 'i' : 'u', 1);
                return;
            }
            if (ctrl && e.key === 'Enter') {
                e.preventDefault();
                if (state.isTextEditing) finishTextEdit();
                else if (document.activeElement) (document.activeElement as HTMLElement).blur();
                return;
            }
            if (e.key === 'Escape') {
                e.preventDefault();
                if (state.isTextEditing) finishTextEdit();
                else if (document.activeElement) (document.activeElement as HTMLElement).blur();
            }
            return;
        }

        // 标注草稿：Enter 确认完成，Esc 取消
        if (state.interaction && state.interaction.kind === 'dimdraw') {
            if (e.key === 'Enter') {
                e.preventDefault();
                const it = state.interaction;
                if (it.pts.length >= dimensionRequiredPoints(it.tool)) commitDimensionDraft(it);
                else cancelDimensionDraw();
                return;
            }
            if (e.key === 'Escape') { e.preventDefault(); cancelDimensionDraw(); return; }
        }

        // 钢笔编辑态优先处理（与命令表无关的上下文键）
        if (state.pen) {
            if (e.key === 'Enter') { e.preventDefault(); finishPen(false); return; }
            if (e.key === 'Escape') { e.preventDefault(); cancelPen(); return; }
            if (e.key === 'Backspace') {
                e.preventDefault();
                if (state.pen.nodes.length > 1) state.pen.nodes.pop();
                else cancelPen();
                renderPenDraft();
                return;
            }
        }

        // Tab 循环选择：固定交互键
        if (e.code === 'Tab' && !ctrl && !e.altKey && canvasTabAllowed()) {
            e.preventDefault(); cycleSelection(e.shiftKey ? -1 : 1); return;
        }

        // 命令型快捷键：按当前习惯 + 自定义覆盖解析
        const cmd = resolveHotkey(e, state.settings.hotkeyProfile, state.settings.hotkeyOverrides);
        if (cmd && runCommand(cmd, e)) { e.preventDefault(); return; }
        // '?' 在部分输入法下 code 非 Slash，按字符兜底
        if (!ctrl && !e.altKey && e.key === '?') { e.preventDefault(); showShortcuts(); return; }

        // 编辑选中文字（上下文键）
        if (!ctrl && !e.altKey && (e.key === 'Enter' || e.key === 'F2')) {
            const els = selectedEls();
            if (els.length === 1 && els[0].type === 'text' && !els[0].locked) { e.preventDefault(); startTextEdit(els[0]); }
            return;
        }

        if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
            if (state.guideSel) {
                const g = currentGuide();
                if (!g) return;
                e.preventDefault();
                const step = state.moveStep * (e.shiftKey ? 10 : 1);
                const dx = e.code === 'ArrowLeft' ? -step : e.code === 'ArrowRight' ? step : 0;
                const dy = e.code === 'ArrowUp' ? -step : e.code === 'ArrowDown' ? step : 0;
                const { n } = guideGeom(g);
                const d = n.x * dx + n.y * dy;   // 只沿法向移动才会改变距离
                g.x = round2(g.x + n.x * d);
                g.y = round2(g.y + n.y * d);
                drawGuides(); drawMeasure(); scheduleCommit(160);
                return;
            }
            if (!state.selection.length) return;
            e.preventDefault();
            const step = state.moveStep * (e.shiftKey ? 10 : 1);
            moveSelected(e.code === 'ArrowUp' ? 0 : e.code === 'ArrowDown' ? 0 : e.code === 'ArrowLeft' ? -step : step,
                e.code === 'ArrowUp' ? -step : e.code === 'ArrowDown' ? step : 0);
            return;
        }
        if (e.code === 'Space' && !state.spaceDown) {
            e.preventDefault(); state.spaceDown = true;
            $('viewport').classList.add('panning'); return;
        }
        if (e.key === 'Escape') {
            if (state.tool === 'eyedropper') setTool('select');
            else if (state.tool === 'bucket' && state.bucketFromEyedropper) setTool('select');
            else if (state.tool === 'line' || state.tool === 'arrowLine') setTool('select');
            else if (state.mirrorPending || (state.interaction && state.interaction.kind === 'mirroraxis')) cancelMirror();
            else if (state.stylePickSource) cancelStylePick();
            else if (state.isolating) exitIsolation();
            else if (state.layerPick) endRelLayer();
            else if (state.interaction && state.interaction.kind === 'dimdraw') cancelDimensionDraw();
            else if (state.interaction && state.interaction.kind === 'crop') state.interaction = null;
            else if (state.transformMode) setTransformMode(false);
            else deselectAll();
        }
    });
    document.addEventListener('keyup', e => {
        if (e.code === 'Space') {
            state.spaceDown = false;
            $('viewport').classList.remove('panning');
        }
    });
}
