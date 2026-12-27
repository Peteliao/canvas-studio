import { HEX_RE } from './constants';
import { state, nodeMap } from './state';
import { $, clamp, finite, toast } from './utils';
import { getEl, selectedEls, snapshotJSON } from './model';
import { applyAutoSize, renderAll, renderRuns, syncElement, syncNode, updateTextStats, forgetTextAutoMode, forgetAutoWHWish, refitTextAfterFonts } from './render';
import { commit, saveAuto, scheduleCommit, historyContainsElement, headSnapshotJSON } from './history';
import { updatePropPanel, updateUI } from './panel';
import { syncGeoInputs } from './interaction';
import { isWholeTextBold, isWholeTextItalic, isWholeTextUnderline } from './text-baseline';
import type { CanvasElement, FontWeight, TextAlign, TextRun, TextSizeMode } from './types';

const WEIGHTS: readonly number[] = [100, 300, 400, 500, 600, 700, 900];
// 进入编辑时的内容与尺寸快照：未改内容直接退出时不写回模型、不重算尺寸
let editStartRuns = '';
let editStartFit: { w: number; h: number; mode: TextSizeMode } | null = null;

/** 取鼠标落点处的光标 Range（优先 caretPositionFromPoint，其次 WebKit 的 caretRangeFromPoint） */
function caretRangeAtPoint(tc: HTMLElement, clientX: number, clientY: number): Range | null {
    const doc = document as Document & {
        caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
        caretRangeFromPoint?: (x: number, y: number) => Range | null;
    };
    try {
        if (typeof doc.caretPositionFromPoint === 'function') {
            const pos = doc.caretPositionFromPoint(clientX, clientY);
            if (pos && tc.contains(pos.offsetNode)) {
                const range = document.createRange();
                range.setStart(pos.offsetNode, pos.offset);
                range.collapse(true);
                return range;
            }
        }
        if (typeof doc.caretRangeFromPoint === 'function') {
            const range = doc.caretRangeFromPoint(clientX, clientY);
            if (range && tc.contains(range.startContainer)) {
                range.collapse(true);
                return range;
            }
        }
    } catch { /* 落点获取失败时回退为全选 */ }
    return null;
}

export function startTextEdit(el: CanvasElement, caretPoint?: { clientX: number; clientY: number }): void {
    const d = nodeMap.get(el.id);
    if (!d) return;
    finishTextEdit();
    const tc = d.querySelector<HTMLElement>('.text-content');
    if (!tc) return;
    // 记录进入编辑前的规范化内容与尺寸，退出时用于判断是否真的发生过修改
    editStartRuns = JSON.stringify(el.text!.runs);
    editStartFit = { w: el.w, h: el.h, mode: el.text!.sizeMode };
    state.isTextEditing = true;
    state.editingId = el.id;
    d.classList.add('editing');
    tc.setAttribute('contenteditable', 'true');
    tc.addEventListener('paste', onTextPaste);
    tc.addEventListener('input', onTextInput);
    tc.onblur = () => finishTextEdit();
    bindEditorSelectionSync();
    tc.focus();
    const sel = window.getSelection();
    if (!sel) return;
    // 双击已有文字：尽量把光标放到双击落点；新建文字 / Enter / F2 / 取不到落点时全选
    if (caretPoint) {
        const pointRange = caretRangeAtPoint(tc, caretPoint.clientX, caretPoint.clientY);
        if (pointRange) {
            sel.removeAllRanges(); sel.addRange(pointRange);
            syncInlineStyleButtons();
            return;
        }
    }
    const range = document.createRange();
    range.selectNodeContents(tc);
    sel.removeAllRanges(); sel.addRange(range);
    syncInlineStyleButtons();
}

function parseRunsCore(root: HTMLElement): TextRun[] {
    const runs: TextRun[] = [];
    const base = { bold: false, italic: false, underline: false, color: '' };
    function walk(node: Node, style: typeof base): void {
        if (node.nodeType === Node.TEXT_NODE) {
            const value = (node.nodeValue || '').replace(/\u200B/g, '');
            if (value) runs.push(Object.assign({ text: value }, style));
            return;
        }
        if (node.nodeType !== Node.ELEMENT_NODE) return;
        const eln = node as HTMLElement;
        if (eln.tagName === 'BR') {
            // 段尾 <br> 是 contenteditable 的占位符，不算换行；空段落里的 br 才代表空行
            const p = eln.parentNode;
            const trailing = !!p && p.lastChild === eln;
            const parentHasText = !!p && (p.textContent || '').trim() !== '';
            if (trailing && parentHasText) return;
            const placeholder = p && p !== root && p.childNodes.length === 1 && p === root.lastElementChild;
            if (!placeholder) runs.push(Object.assign({ text: '\n' }, style));
            return;
        }
        const s = Object.assign({}, style);
        const ds = eln.dataset;
        if (ds.b === '1' || eln.tagName === 'B' || eln.tagName === 'STRONG') s.bold = true;
        if (ds.i === '1' || eln.tagName === 'I' || eln.tagName === 'EM') s.italic = true;
        if (ds.u === '1' || eln.tagName === 'U') s.underline = true;
        // 浏览器原生加粗 / 斜体 / 下划线（如编辑态 Ctrl+B）可能写成 inline style，同样识别
        const st = eln.style;
        if (st) {
            if (st.fontWeight === 'bold' || st.fontWeight === 'bolder' || Number(st.fontWeight) >= 700) s.bold = true;
            if (st.fontStyle === 'italic' || st.fontStyle === 'oblique') s.italic = true;
            if (/underline/.test(st.textDecoration || st.textDecorationLine || '')) s.underline = true;
        }
        if (ds.color && HEX_RE.test(ds.color)) s.color = ds.color;
        // contenteditable 用 div/p 表示换行段落，需还原为 \n，否则导出与回读丢段落
        if (/^(DIV|P|LI|H1|H2|H3|H4|H5|H6|BLOCKQUOTE|PRE)$/.test(eln.tagName) && runs.length && !runs[runs.length - 1].text.endsWith('\n')) {
            runs.push(Object.assign({ text: '\n' }, s));
        }
        Array.from(eln.childNodes).forEach(c => walk(c, s));
    }
    Array.from(root.childNodes).forEach(c => walk(c, base));
    const merged: TextRun[] = [];
    runs.forEach(r => {
        const last = merged[merged.length - 1];
        if (last && last.bold === r.bold && last.italic === r.italic && last.underline === r.underline && last.color === r.color) last.text += r.text;
        else merged.push(Object.assign({}, r));
    });
    merged.forEach(r => { r.text = r.text.replace(/\r\n?/g, '\n').replace(/\u200B/g, ''); });
    return merged.filter(r => r.text);
}

/** 解析编辑区 DOM 为行内 run（保留首尾空行，供选区偏移等场景使用） */
export function parseRunsRaw(root: HTMLElement): TextRun[] {
    return parseRunsCore(root);
}

export function parseRuns(root: HTMLElement, allowEmpty = false): TextRun[] {
    const merged = parseRunsCore(root);
    // 统一行尾并去掉编辑过程产生的首尾空行，避免每次编辑都累加高度
    if (merged.length) {
        merged[0].text = merged[0].text.replace(/^\n+/, '');
        merged[merged.length - 1].text = merged[merged.length - 1].text.replace(/\n+$/, '');
    }
    const nonEmpty = merged.filter(r => r.text);
    if (nonEmpty.length) return nonEmpty;
    // 编辑期间允许空内容，不要把占位 fallback 写回模型；仅退出编辑时清理空文本框
    if (allowEmpty) return [];
    return [{ text: '文本', bold: false, italic: false, underline: false, color: '' }];
}

export function finishTextEdit(): void {
    if (!state.isTextEditing) return;
    const id = state.editingId;
    const d = id ? nodeMap.get(id) : undefined;
    const el = id ? getEl(id) : null;
    state.isTextEditing = false;
    state.editingId = null;
    if (d && el && id) {
        const tc = d.querySelector<HTMLElement>('.text-content');
        if (tc) {
            tc.onblur = null;
            tc.removeEventListener('paste', onTextPaste);
            tc.removeEventListener('input', onTextInput);
            tc.removeAttribute('contenteditable');
            // 空文本框离开编辑即删除，避免留下不可见的空元素（含零宽占位符的情况）
            if (!(tc.textContent || '').replace(/\u200B/g, '').trim()) {
                editStartRuns = '';
                editStartFit = null;
                state.model.elements = state.model.elements.filter(x => x.id !== id);
                state.selection = state.selection.filter(x => x !== id);
                renderAll(); updateUI();
                // 仅当历史指针已包含该元素（删除已有文字）或模型相对上一快照确有变化时才写入历史；
                // 新建未确认文字被清空时历史指针本就没有它，避免产生空撤销 / 幽灵记录
                const current = snapshotJSON();
                if (historyContainsElement(id) || current !== headSnapshotJSON()) commit();
                else saveAuto(current);
                return;
            }
            const nextRuns = parseRuns(tc);
            const changed = JSON.stringify(nextRuns) !== editStartRuns;
            if (changed) {
                el.text!.runs = nextRuns;
                delete el.legacyTextLayoutPreserved;
                // 只有内容真的改变时才重算尺寸，选中 / 取消选择 / 未改内容退出都不动 W/H
                applyAutoSize(el, true);
            } else if (editStartFit) {
                el.text!.sizeMode = editStartFit.mode;
                el.w = editStartFit.w;
                el.h = editStartFit.h;
            }
            editStartRuns = '';
            editStartFit = null;
            renderRuns(tc, el);
            d.classList.remove('editing');
            syncElement(el.id);
            updateTextStats(el);
            if (state.selection.length === 1) syncGeoInputs(el);
            if (changed) refitTextAfterFonts(el);
        } else {
            editStartRuns = '';
            editStartFit = null;
        }
    }
    scheduleCommit(60);
}

export function onTextInput(): void {
    const el = state.editingId ? getEl(state.editingId) : null;
    const d = state.editingId ? nodeMap.get(state.editingId) : undefined;
    if (!el || !d) return;
    const tc = d.querySelector<HTMLElement>('.text-content');
    if (!tc) return;
    // 编辑期间允许空内容，不写回 fallback 占位文本；退出编辑时再统一清理空文本框
    el.text!.runs = parseRuns(tc, true);
    delete el.legacyTextLayoutPreserved;
    applyAutoSize(el, true);
    syncNode(el, d);
    syncGeoInputs(el);
    updateTextStats(el);
    scheduleCommit(300);
}

export function onTextPaste(e: ClipboardEvent): void {
    e.preventDefault();
    const text = e.clipboardData ? e.clipboardData.getData('text/plain') : '';
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount) return;
    const range = sel.getRangeAt(0);
    range.deleteContents();
    const node = document.createTextNode(text);
    range.insertNode(node);
    range.setStartAfter(node); range.collapse(true);
    sel.removeAllRanges(); sel.addRange(range);
    onTextInput();
}

type InlineProp = 'b' | 'i' | 'u';
interface InlineMeta { attr: InlineProp; styleProp: 'fontWeight' | 'fontStyle' | 'textDecoration'; value: string; tags: string[]; }
const INLINE_META: Record<InlineProp, InlineMeta> = {
    b: { attr: 'b', styleProp: 'fontWeight', value: '700', tags: ['B', 'STRONG'] },
    i: { attr: 'i', styleProp: 'fontStyle', value: 'italic', tags: ['I', 'EM'] },
    u: { attr: 'u', styleProp: 'textDecoration', value: 'underline', tags: ['U'] }
};
const BLOCK_TAG_RE = /^(DIV|P|LI|H1|H2|H3|H4|H5|H6|BLOCKQUOTE|PRE)$/;

function inlineMeta(prop: string): InlineMeta | null {
    return prop === 'b' || prop === 'i' || prop === 'u' ? INLINE_META[prop] : null;
}

function hasOwnInline(el: HTMLElement, meta: InlineMeta): boolean {
    if (el.dataset && el.dataset[meta.attr] === '1') return true;
    if (meta.tags.includes(el.tagName)) return true;
    const st = el.style;
    if (!st) return false;
    if (meta.attr === 'b') return st.fontWeight === 'bold' || st.fontWeight === 'bolder' || Number(st.fontWeight) >= 700;
    if (meta.attr === 'i') return st.fontStyle === 'italic' || st.fontStyle === 'oblique';
    return /underline/.test(st.textDecoration || st.textDecorationLine || '');
}

/** 仅检查选区所在行内包裹元素（不把编辑容器的整段字重当成行内加粗） */
function hasInline(node: Node | null, meta: InlineMeta, stop: HTMLElement): boolean {
    let el: HTMLElement | null = node ? (node.nodeType === Node.ELEMENT_NODE ? node as HTMLElement : node.parentElement) : null;
    while (el && el !== stop) {
        if (hasOwnInline(el, meta)) return true;
        el = el.parentElement;
    }
    return false;
}

function selectedTextNodes(range: Range, tc: HTMLElement): Text[] {
    const root = range.commonAncestorContainer.nodeType === Node.TEXT_NODE
        ? range.commonAncestorContainer.parentNode : range.commonAncestorContainer;
    if (!root) return [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const nodes: Text[] = [];
    let n = walker.nextNode();
    while (n) {
        const t = n as Text;
        if (tc.contains(t) && range.intersectsNode(t)) {
            const value = t.nodeValue || '';
            const from = t === range.startContainer ? range.startOffset : 0;
            const to = t === range.endContainer ? range.endOffset : value.length;
            if (to > from && value.slice(from, to).replace(/\u200B/g, '').length > 0) nodes.push(t);
        }
        n = walker.nextNode();
    }
    return nodes;
}

function nodeHasContent(node: Node): boolean {
    return node.nodeType !== Node.TEXT_NODE || (node.nodeValue || '').length > 0;
}

/** 把 node 从 parent 中拆出来：parent 在 node 前后有内容的兄弟各保留一份同属性克隆 */
function splitParentAround(node: Node, parent: HTMLElement): void {
    const grand = parent.parentNode;
    if (!grand) return;
    const before = parent.cloneNode(false) as HTMLElement;
    const after = parent.cloneNode(false) as HTMLElement;
    const beforeNodes: Node[] = [];
    const afterNodes: Node[] = [];
    let cur = parent.firstChild;
    while (cur && cur !== node) {
        if (nodeHasContent(cur)) beforeNodes.push(cur);
        cur = cur.nextSibling;
    }
    let sib = node.nextSibling;
    while (sib) {
        const next = sib.nextSibling;
        if (nodeHasContent(sib)) afterNodes.push(sib);
        sib = next;
    }
    beforeNodes.forEach(n => before.appendChild(n));
    afterNodes.forEach(n => after.appendChild(n));
    if (beforeNodes.length) grand.insertBefore(before, parent);
    grand.insertBefore(node, parent);
    if (afterNodes.length) grand.insertBefore(after, parent);
    grand.removeChild(parent);
}

/** 生成去掉目标行内样式、保留其他行内样式（斜体 / 下划线 / 颜色等）的包裹克隆；无剩余样式时返回 null */
function cloneWrapperWithout(el: HTMLElement, meta: InlineMeta): HTMLElement | null {
    const out = document.createElement('span');
    // 其他 B/I/U 标签语义转成等价 span 样式保留
    if ((el.tagName === 'B' || el.tagName === 'STRONG') && meta.attr !== 'b') { out.dataset.b = '1'; out.style.fontWeight = '700'; }
    if ((el.tagName === 'I' || el.tagName === 'EM') && meta.attr !== 'i') { out.dataset.i = '1'; out.style.fontStyle = 'italic'; }
    if (el.tagName === 'U' && meta.attr !== 'u') { out.dataset.u = '1'; out.style.textDecoration = 'underline'; }
    Object.keys(el.dataset || {}).forEach(key => {
        if (key !== meta.attr && key !== 'inlineMarker') out.dataset[key] = el.dataset[key]!;
    });
    const st = el.style;
    if (st) {
        if (st.fontWeight && meta.attr !== 'b') out.style.fontWeight = st.fontWeight;
        if (st.fontStyle && meta.attr !== 'i') out.style.fontStyle = st.fontStyle;
        if (meta.attr !== 'u') {
            if (st.textDecoration) out.style.textDecoration = st.textDecoration;
            if (st.textDecorationLine) out.style.textDecorationLine = st.textDecorationLine;
        }
        if (st.color) out.style.color = st.color;
    }
    return out.attributes.length ? out : null;
}

/** 保留并重新选中指定文本节点（应用 / 取消行内样式后连续点击不丢选区） */
function selectTextNodes(sel: Selection, texts: Text[], fallback: Node): void {
    const range = document.createRange();
    if (texts.length) {
        range.setStart(texts[0], 0);
        range.setEnd(texts[texts.length - 1], texts[texts.length - 1].nodeValue?.length || 0);
    } else {
        range.selectNodeContents(fallback);
    }
    sel.removeAllRanges();
    sel.addRange(range);
}

/** 在单个 Text 节点外包裹目标行内样式 span（不跨块级 div，保持段落结构不变） */
function wrapTextNode(node: Text, meta: InlineMeta): void {
    const parent = node.parentNode;
    if (!parent) return;
    const span = document.createElement('span');
    span.dataset[meta.attr] = '1';
    if (meta.attr === 'b') span.style.fontWeight = '700';
    else if (meta.attr === 'i') span.style.fontStyle = 'italic';
    else span.style.textDecoration = 'underline';
    parent.insertBefore(span, node);
    span.appendChild(node);
}

/** 仅剥离单个 Text 节点上的目标行内样式：提升出带该样式的祖先，再按原顺序包回其他行内样式 */
function stripInlineFromTextNode(node: Text, meta: InlineMeta, tc: HTMLElement): void {
    const wrappers: HTMLElement[] = [];
    let anc = node.parentElement;
    while (anc && anc !== tc && !BLOCK_TAG_RE.test(anc.tagName)) {
        const keep = cloneWrapperWithout(anc, meta);
        if (keep) wrappers.push(keep);
        anc = anc.parentElement;
    }
    // 从所有行内包裹中逐层提升到块级容器直接子节点，不动块级结构
    while (true) {
        const parent = node.parentElement;
        if (!parent || parent === tc || BLOCK_TAG_RE.test(parent.tagName)) break;
        splitParentAround(node, parent);
    }
    if (!wrappers.length) return;
    const parent = node.parentNode;
    if (!parent) return;
    const ref = node.nextSibling;
    let root: Node = node;
    wrappers.forEach(w => {
        w.appendChild(root);
        root = w;
    });
    parent.insertBefore(root, ref);
}

/** 把选区首尾的 Text 节点在 range 边界处 splitText，使选区对齐到完整 Text 节点 */
function splitRangeBoundaries(range: Range): void {
    const sc = range.startContainer;
    if (sc.nodeType === Node.TEXT_NODE) {
        const t = sc as Text;
        const len = (t.nodeValue || '').length;
        if (range.startOffset > 0 && range.startOffset < len) {
            const right = t.splitText(range.startOffset);
            range.setStart(right, 0);
        }
    }
    const ec = range.endContainer;
    if (ec.nodeType === Node.TEXT_NODE) {
        const t = ec as Text;
        const len = (t.nodeValue || '').length;
        const eo = range.endOffset;
        if (eo > 0 && eo < len) {
            t.splitText(eo);
            range.setEnd(t, eo);
        }
    }
}

export function applyInlineStyle(prop: string, value: string | number): void {
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount || sel.isCollapsed) { toast('请先选中要设置的文字', 'error'); return; }
    const tc = state.editingId ? nodeMap.get(state.editingId)?.querySelector<HTMLElement>('.text-content') : null;
    const range = sel.getRangeAt(0);
    if (!tc || !tc.contains(range.commonAncestorContainer)) { toast('请先选中要设置的文字', 'error'); return; }
    const meta = inlineMeta(prop);
    // 先按 range 边界 splitText，再按完整 Text 节点逐个处理，避免跨块包裹把 div 塞进 span
    splitRangeBoundaries(range);
    const nodes = selectedTextNodes(range, tc);
    if (!nodes.length) { toast('请先选中要设置的文字', 'error'); return; }
    const texts = nodes.slice();
    const edited = state.editingId ? getEl(state.editingId) : null;

    if (meta) {
        const baseBold = meta.attr === 'b' && !!edited?.text && edited.text.fontWeight >= 700;
        if (baseBold) {
            // 容器整段加粗时，点「加粗」应取消选区加粗：容器降为 400，非选中部分转行内加粗保持原样
            edited!.text!.fontWeight = 400;
            const selected = new Set<Node>(nodes);
            const walker = document.createTreeWalker(tc, NodeFilter.SHOW_TEXT);
            const all: Text[] = [];
            let n = walker.nextNode();
            while (n) {
                const t = n as Text;
                if ((t.nodeValue || '').length > 0) all.push(t);
                n = walker.nextNode();
            }
            all.forEach(t => {
                if (selected.has(t)) return;
                if (!hasInline(t, meta, tc)) wrapTextNode(t, meta);
            });
            nodes.forEach(t => {
                if (hasInline(t, meta, tc)) stripInlineFromTextNode(t, meta, tc);
            });
        } else if (nodes.every(n => hasInline(n, meta, tc))) {
            // 选区已全部具备该样式 → 逐节点剥离
            nodes.forEach(t => stripInlineFromTextNode(t, meta, tc));
        } else {
            // 否则逐节点包裹添加（每个 Text 节点只在其所在块内包裹）
            nodes.forEach(t => wrapTextNode(t, meta));
        }
    } else {
        // 颜色等非 Toggle 行内样式：逐节点包裹，不跨块
        nodes.forEach(t => {
            const parent = t.parentNode;
            if (!parent) return;
            const span = document.createElement('span');
            span.dataset[prop] = String(value);
            if (prop === 'color') span.style.color = String(value);
            parent.insertBefore(span, t);
            span.appendChild(t);
        });
    }
    selectTextNodes(sel, texts, tc);
    onTextInput();
    if (edited) updatePropPanel(edited);
    syncInlineStyleButtons();
    scheduleCommit(60);
}

/** 编辑态根据当前光标 / 选区实时刷新加粗、斜体、下划线按钮高亮 */
export function syncInlineStyleButtons(): void {
    if (!state.isTextEditing) return;
    const el = state.editingId ? getEl(state.editingId) : null;
    const tc = state.editingId ? nodeMap.get(state.editingId)?.querySelector<HTMLElement>('.text-content') : null;
    if (!el || !el.text || !tc) return;
    const baseBold = el.text.fontWeight >= 700;
    let bold = baseBold;
    let italic = false;
    let underline = false;
    const sel = window.getSelection();
    if (sel && sel.rangeCount) {
        const range = sel.getRangeAt(0);
        if (tc.contains(range.commonAncestorContainer)) {
            if (range.collapsed) {
                const node = range.startContainer;
                const probe: Node = node.nodeType === Node.TEXT_NODE
                    ? node
                    : (node.childNodes[Math.min(range.startOffset, Math.max(0, node.childNodes.length - 1))] || node);
                bold = baseBold || hasInline(probe, INLINE_META.b, tc);
                italic = hasInline(probe, INLINE_META.i, tc);
                underline = hasInline(probe, INLINE_META.u, tc);
            } else {
                const nodes = selectedTextNodes(range, tc);
                if (nodes.length) {
                    bold = baseBold || nodes.every(n => hasInline(n, INLINE_META.b, tc));
                    italic = nodes.every(n => hasInline(n, INLINE_META.i, tc));
                    underline = nodes.every(n => hasInline(n, INLINE_META.u, tc));
                }
            }
        }
    }
    const setActive = (id: string, on: boolean): void => {
        const btn = document.getElementById(id);
        if (btn) btn.classList.toggle('active', on);
    };
    setActive('btnBold', bold);
    setActive('btnItalic', italic);
    setActive('btnUnderline', underline);
}

let inlineSelectionBound = false;
function bindEditorSelectionSync(): void {
    if (inlineSelectionBound || typeof document === 'undefined') return;
    inlineSelectionBound = true;
    document.addEventListener('selectionchange', () => {
        if (state.isTextEditing) syncInlineStyleButtons();
    });
}

export function updateTextStyle(prop: string, explicitValue?: string): void {
    if (state.isTextEditing) {
        if (prop === 'bold') { applyInlineStyle('b', 1); return; }
        if (prop === 'italic') { applyInlineStyle('i', 1); return; }
        if (prop === 'underline') { applyInlineStyle('u', 1); return; }
        // 其余整段属性在编辑态继续更新模型：syncNode 仅同步容器级样式，不重建 innerHTML
    }
    const els = selectedEls().filter(e => !e.locked && e.type === 'text');
    if (!els.length) return;
    els.forEach(e => {
        delete e.legacyTextLayoutPreserved;
        const t = e.text!;
        if (prop === 'font') {
            const raw = explicitValue !== undefined ? explicitValue : $<HTMLSelectElement>('fontFamilyInput').value;
            const parts = raw.split('|');
            t.fontFamily = parts[0] || 'sans-serif';
            const w = Number(parts[1]);
            // 切换字体时保留已选字重（内置字体选项默认 |400），避免先选粗体再换字体导致加粗丢失
            if (WEIGHTS.includes(w) && w !== 400) t.fontWeight = w as FontWeight;
        } else if (prop === 'size') t.fontSize = clamp(finite(explicitValue !== undefined ? explicitValue : $<HTMLInputElement>('fontSizeInput').value, t.fontSize), 1, 500);
        else if (prop === 'lineHeight') t.lineHeight = clamp(finite($<HTMLInputElement>('lineHeightInput').value, t.lineHeight), 0.3, 5);
        else if (prop === 'lineSpacing') t.lineSpacing = clamp(finite($<HTMLInputElement>('lineSpacingInput').value, t.lineSpacing), 0, 100);
        else if (prop === 'spacing') t.letterSpacing = clamp(finite($<HTMLInputElement>('letterSpacingInput').value, 0), -20, 100);
        else if (prop === 'paraSpacing') t.paraSpacing = clamp(finite($<HTMLInputElement>('paraSpacingInput').value, t.paraSpacing), 0, 300);
        else if (prop === 'indent') t.indent = clamp(finite($<HTMLInputElement>('textIndentInput').value, t.indent), 0, 600);
        else if (prop === 'weight') {
            const w = Number(explicitValue !== undefined ? explicitValue : $<HTMLSelectElement>('fontWeightInput').value);
            if (WEIGHTS.includes(w)) {
                t.fontWeight = w as FontWeight;
                // 整段字重覆盖：同步清理残留的行内 run.bold，避免改成非粗体后被旧加粗盖住
                t.runs.forEach(r => { r.bold = false; });
            }
        }
        else if (prop === 'bold') {
            // 与面板 btnBold 亮起判断共用同一套整段加粗语义
            t.fontWeight = isWholeTextBold(t) ? 400 : 700;
            t.runs.forEach(r => { r.bold = false; });
        }
        else if (prop === 'italic') { const on = !isWholeTextItalic(t); t.runs.forEach(r => { r.italic = on; }); }
        else if (prop === 'underline') { const on = !isWholeTextUnderline(t); t.runs.forEach(r => { r.underline = on; }); }
        applyAutoSize(e);
        if (state.isTextEditing && state.editingId === e.id) {
            // 编辑态只同步容器级样式，不重建内部 run 节点，避免打断光标 / IME
            const node = nodeMap.get(e.id);
            if (node) syncNode(e, node);
        } else {
            syncElement(e.id);
        }
        updateTextStats(e);
        // 字体子集异步加载完成后按真实字体度量重测（含墨迹留白）
        if (prop === 'font' || prop === 'weight' || prop === 'bold') refitTextAfterFonts(e);
    });
    if (els.length === 1) updatePropPanel(els[0]);
    else if (els.length > 1 && els.every(e => e.type === 'text')) updateUI();
    if (state.isTextEditing) syncInlineStyleButtons();
    scheduleCommit();
}

export function updateTextAlign(align: TextAlign): void {
    const els = selectedEls().filter(e => !e.locked && e.type === 'text');
    els.forEach(e => { delete e.legacyTextLayoutPreserved; e.text!.align = align; syncElement(e.id); });
    if (els.length === 1) updatePropPanel(els[0]);
    else if (els.length > 1 && els.every(e => e.type === 'text')) updateUI();
    if (state.isTextEditing) syncInlineStyleButtons();
    scheduleCommit();
}

export function updateTextSizeMode(): void {
    const mode = $<HTMLSelectElement>('textSizeMode').value as TextSizeMode;
    const els = selectedEls().filter(e => !e.locked && e.type === 'text');
    els.forEach(e => {
        delete e.legacyTextLayoutPreserved;
        forgetTextAutoMode(e);
        forgetAutoWHWish(e);
        e.text!.sizeMode = mode;
        applyAutoSize(e);
        syncElement(e.id);
        updateTextStats(e);
    });
    if (els.length === 1) syncGeoInputs(els[0]);
    scheduleCommit();
}