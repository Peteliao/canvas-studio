/* 项目文字汇总：收集、展示、查找替换并复制当前项目中的全部文字内容 */
import { state } from './state';
import type { CanvasElement } from './types';
import { $, $opt, toast } from './utils';

export interface TextEntry {
    id: string;
    label: string;
    source: string;
    text: string;
}

let entries: TextEntry[] = [];

function textOf(el: CanvasElement): string {
    if (el.type !== 'text' || !el.text) return '';
    return el.text.runs.map(run => run.text).join('');
}

function labelOf(el: CanvasElement, index: number): string {
    return (el.name || '').trim() || `文字 ${index + 1}`;
}

/** 画布文字 + 未出现在画布上的组件模板文字；空文本框不列出 */
export function collectProjectTexts(): TextEntry[] {
    const result: TextEntry[] = [];
    const canvasIds = new Set<string>();
    state.model.elements.forEach((el, index) => {
        canvasIds.add(el.id);
        const text = textOf(el);
        if (!text.trim()) return;
        result.push({ id: el.id, label: labelOf(el, index), source: '画布', text });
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

async function copyPlainText(text: string): Promise<boolean> {
    try {
        if (navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(text);
            return true;
        }
    } catch { /* 权限受限时回退 */ }
    try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand('copy');
        ta.remove();
        return ok;
    } catch { return false; }
}

function copyResult(ok: boolean, success: string): void {
    toast(ok ? success : '复制失败，请手动选择文本复制', ok ? 'success' : 'error');
}

export function findQuery(): string {
    return ($opt<HTMLInputElement>('textFindInput')?.value || '').trim();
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
        head.append(label, copy);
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

/** 在画布与组件模板的文本 run 内批量替换，返回受影响的文本框（重排与提交由调用方负责） */
export function replaceProjectTextInModel(find: string, replacement: string): CanvasElement[] {
    const touched: CanvasElement[] = [];
    const apply = (el: CanvasElement): void => {
        if (el.type !== 'text' || !el.text) return;
        let hit = false;
        el.text.runs.forEach(run => {
            if (!run.text.includes(find)) return;
            run.text = run.text.split(find).join(replacement);
            hit = true;
        });
        if (hit) touched.push(el);
    };
    state.model.elements.forEach(apply);
    (state.model.components || []).forEach(component => component.elements.forEach(apply));
    return touched;
}

export async function copyTextItem(index: number): Promise<void> {
    const entry = entries[index];
    if (!entry) return;
    copyResult(await copyPlainText(entry.text), `已复制「${entry.label}」`);
}

export async function copyAllProjectText(): Promise<void> {
    if (!entries.length) { toast('当前项目没有文字内容', 'error'); return; }
    copyResult(await copyPlainText(joinTextEntries(entries)), `已复制全部 ${entries.length} 条文字`);
}

export async function copySelectedProjectText(): Promise<void> {
    const picked = Array.from(document.querySelectorAll<HTMLInputElement>('.text-inventory-check'))
        .filter(input => input.checked)
        .map(input => entries[Number(input.dataset.index)])
        .filter((entry): entry is TextEntry => !!entry);
    if (!picked.length) { toast('请先勾选要复制的文字', 'error'); return; }
    copyResult(await copyPlainText(joinTextEntries(picked)), `已复制选中的 ${picked.length} 条文字`);
}
