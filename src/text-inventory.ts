/* 项目文字汇总：收集、展示、查找替换并复制当前项目中的全部文字内容 */
import { state } from './state';
import type { CanvasElement, TextRun } from './types';
import { $, $opt, toast } from './utils';
import { copyTextToClipboard } from './clipboard-utils';

export interface TextEntry {
    id: string;
    label: string;
    source: string;
    text: string;
    /** 非当前页条目所属页 id；定位时先切页 */
    pageId?: string;
    /** 条目对应的元素 id（默认与 id 相同） */
    elementId?: string;
}

let entries: TextEntry[] = [];

function textOf(el: CanvasElement): string {
    if (el.type !== 'text' || !el.text) return '';
    return el.text.runs.map(run => run.text).join('');
}

function labelOf(el: CanvasElement, index: number): string {
    return (el.name || '').trim() || `文字 ${index + 1}`;
}

/** 当前页画布文字 + 其他页面文字 + 组件模板文字；空文本框不列出 */
export function collectProjectTexts(): TextEntry[] {
    const result: TextEntry[] = [];
    const canvasIds = new Set<string>();
    state.model.elements.forEach((el, index) => {
        canvasIds.add(el.id);
        const text = textOf(el);
        if (!text.trim()) return;
        result.push({ id: el.id, label: labelOf(el, index), source: '画布', text });
    });
    (state.model.pages || []).forEach(page => {
        if (page.id === state.model.activePageId) return;
        page.elements.forEach((el, index) => {
            if (canvasIds.has(el.id)) return;
            const text = textOf(el);
            if (!text.trim()) return;
            result.push({ id: `${page.id}:${el.id}`, label: `${page.name} / ${labelOf(el, index)}`, source: '页面', text, pageId: page.id, elementId: el.id });
        });
    });
    (state.model.components || []).forEach(component => {
        component.elements.forEach((el, index) => {
            if (canvasIds.has(el.id)) return;
            const text = textOf(el);
            if (!text.trim()) return;
            result.push({
                id: `${component.id}:${el.id}`,
                label: `${component.name} / ${labelOf(el, index)}`,
                source: '组件',
                text
            });
        });
    });
    return result;
}

export function joinTextEntries(list: readonly TextEntry[]): string {
    return list.map(entry => entry.text).join('\n');
}

function copyResult(ok: boolean, success: string): void {
    toast(ok ? success : '复制失败，请手动选择文本复制', ok ? 'success' : 'error');
}

export function findQuery(): string {
    // 不做 trim：仅空字符串视为未输入，保留空格以支持查找 / 替换空格
    return $opt<HTMLInputElement>('textFindInput')?.value || '';
}

export function renderTextInventory(): void {
    const all = collectProjectTexts();
    const query = findQuery();
    entries = query ? all.filter(entry => entry.text.includes(query)) : all;
    const list = $('textInventoryList');
    const summary = $('textInventoryCount');
    list.textContent = '';
    summary.textContent = query
        ? `匹配 ${entries.length} / 共 ${all.length} 条文字`
        : entries.length
            ? `共 ${entries.length} 条文字，可勾选后复制选中项`
            : '当前项目暂无文字内容';
    entries.forEach((entry, index) => {
        const row = document.createElement('div');
        row.className = 'text-inventory-row';
        const head = document.createElement('div');
        head.className = 'text-inventory-head';
        const label = document.createElement('label');
        label.className = 'text-inventory-label';
        const check = document.createElement('input');
        check.type = 'checkbox';
        check.className = 'text-inventory-check';
        check.checked = true;
        check.dataset.index = String(index);
        check.setAttribute('aria-label', `选择：${entry.label}`);
        const name = document.createElement('span');
        name.textContent = entry.label;
        const source = document.createElement('span');
        source.className = 'text-inventory-source';
        source.textContent = entry.source;
        label.append(check, name, source);
        const copy = document.createElement('button');
        copy.type = 'button';
        copy.className = 'mini-btn';
        copy.dataset.act = 'copyTextItem';
        copy.dataset.arg = String(index);
        copy.textContent = '复制';
        const locate = document.createElement('button');
        locate.type = 'button';
        locate.className = 'mini-btn';
        locate.dataset.act = 'locateTextItem';
        locate.dataset.arg = String(index);
        locate.textContent = '定位';
        locate.title = entry.source === '组件' ? '该文字位于组件模板中，尚未放置到画布' : (entry.pageId ? '切换到所在页面并选中居中定位' : '选中并居中定位到该文字');
        const actions = document.createElement('span');
        actions.className = 'btn-cluster';
        actions.append(locate, copy);
        head.append(label, actions);
        const area = document.createElement('textarea');
        area.className = 'text-inventory-text field-input';
        area.readOnly = true;
        area.value = entry.text;
        area.rows = Math.min(6, Math.max(2, entry.text.split('\n').length));
        area.setAttribute('aria-label', `${entry.label} 的文字内容`);
        row.append(head, area);
        list.appendChild(row);
    });
}

export function showTextInventory(): void {
    renderTextInventory();
    $('textInventoryModal').style.display = 'flex';
}

/** 返回定位按钮对应的画布元素；非当前页文字先切换到所属页，组件模板文字仍提示不可直接定位 */
export async function textEntryElement(index: number): Promise<CanvasElement | null> {
    const entry = entries[index];
    if (!entry) return null;
    if (entry.source === '组件') {
        toast('该文字位于组件模板中，尚未放置到画布', 'error');
        return null;
    }
    if (entry.pageId && entry.pageId !== state.model.activePageId) {
        const { switchPageById } = await import('./pages');
        if (!switchPageById(entry.pageId)) { toast('未找到该文字所在的页面', 'error'); return null; }
    }
    const targetId = entry.elementId || entry.id;
    const el = state.model.elements.find(e => e.id === targetId);
    if (!el) { toast('未找到对应的画布元素', 'error'); return null; }
    return el;
}

function sameRunStyle(a: TextRun, b: TextRun): boolean {
    return a.bold === b.bold && a.italic === b.italic && a.underline === b.underline && a.color === b.color;
}

function pushStyledRun(out: TextRun[], style: TextRun, text: string): void {
    if (!text) return;
    const last = out[out.length - 1];
    if (last && sameRunStyle(last, style)) last.text += text;
    else out.push({ text, bold: style.bold, italic: style.italic, underline: style.underline, color: style.color });
}

/** 按字符区间从 runs 中切片，保留每段所属 run 的样式 */
function sliceRuns(runs: readonly TextRun[], from: number, to: number): { style: TextRun; text: string }[] {
    const parts: { style: TextRun; text: string }[] = [];
    let offset = 0;
    runs.forEach(run => {
        const start = offset;
        const end = offset + run.text.length;
        offset = end;
        const a = Math.max(from, start), b = Math.min(to, end);
        if (b > a) parts.push({ style: run, text: run.text.slice(a - start, b - start) });
    });
    return parts;
}

function runStyleAt(runs: readonly TextRun[], index: number): TextRun {
    let offset = 0;
    for (const run of runs) {
        const end = offset + run.text.length;
        if (index >= offset && index < end) return run;
        offset = end;
    }
    return runs[runs.length - 1];
}

/**
 * 在 TextRun 数组内做跨 run 查找替换：按拼接后的完整文本匹配，
 * 替换文本沿用匹配起点所在 run 的样式，未命中部分保持各自 run 的样式。
 */
export function replaceRunsInPlace(runs: TextRun[], find: string, replacement: string): boolean {
    if (!find || !runs.length) return false;
    const full = runs.map(run => run.text).join('');
    const matches: { start: number; end: number }[] = [];
    let from = 0;
    while (from <= full.length) {
        const idx = full.indexOf(find, from);
        if (idx < 0) break;
        matches.push({ start: idx, end: idx + find.length });
        from = idx + find.length;
    }
    if (!matches.length) return false;
    const out: TextRun[] = [];
    let pos = 0;
    matches.forEach(m => {
        sliceRuns(runs, pos, m.start).forEach(part => pushStyledRun(out, part.style, part.text));
        pushStyledRun(out, runStyleAt(runs, m.start), replacement);
        pos = m.end;
    });
    sliceRuns(runs, pos, full.length).forEach(part => pushStyledRun(out, part.style, part.text));
    const firstStyle = runs[0];
    runs.length = 0;
    out.forEach(run => runs.push(run));
    // 全部内容被替换为空时保留一个空 run，避免重新载入时被 makeText 回填成占位文本
    if (!runs.length) {
        runs.push({ text: '', bold: firstStyle.bold, italic: firstStyle.italic, underline: firstStyle.underline, color: firstStyle.color });
    }
    return true;
}

/** 在当前页、其他页面与组件模板的文本 run 内批量替换，返回受影响的文本框（重排与提交由调用方负责） */
export function replaceProjectTextInModel(find: string, replacement: string): CanvasElement[] {
    const touched: CanvasElement[] = [];
    const apply = (el: CanvasElement): void => {
        if (el.type !== 'text' || !el.text) return;
        if (replaceRunsInPlace(el.text.runs, find, replacement)) touched.push(el);
    };
    state.model.elements.forEach(apply);
    (state.model.pages || []).forEach(page => {
        if (page.id === state.model.activePageId) return;
        page.elements.forEach(apply);
    });
    (state.model.components || []).forEach(component => component.elements.forEach(apply));
    return touched;
}

export async function copyTextItem(index: number): Promise<void> {
    const entry = entries[index];
    if (!entry) return;
    copyResult(await copyTextToClipboard(entry.text), `已复制「${entry.label}」`);
}

export async function copyAllProjectText(): Promise<void> {
    if (!entries.length) { toast('当前项目没有文字内容', 'error'); return; }
    copyResult(await copyTextToClipboard(joinTextEntries(entries)), `已复制全部 ${entries.length} 条文字`);
}

export async function copySelectedProjectText(): Promise<void> {
    const picked = Array.from(document.querySelectorAll<HTMLInputElement>('.text-inventory-check'))
        .filter(input => input.checked)
        .map(input => entries[Number(input.dataset.index)])
        .filter((entry): entry is TextEntry => !!entry);
    if (!picked.length) { toast('请先勾选要复制的文字', 'error'); return; }
    copyResult(await copyTextToClipboard(joinTextEntries(picked)), `已复制选中的 ${picked.length} 条文字`);
}
