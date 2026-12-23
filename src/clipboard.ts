/* 系统剪贴板与拖放导入 */
import { VERSION } from './constants';
import type { CanvasElement } from './types';
import { state } from './state';
import { $, toast, uid, deepCopy, round2, visibleModalId } from './utils';
import { decodeImageFile, isImageFile } from './imageimport';
import { insertDecodedImage } from './image';
import { validateElement, selectedEls, nextZIndex, buildElement, makeText, rekeyLightClones } from './model';
import { renderAll } from './render';
import { setSelection } from './selection';
import { commit } from './history';
import { clientToWorld } from './interaction';
import { canvasCenterFor } from './view';
import { importProjectFile } from './project';

function serialFromElements(els: CanvasElement[]): string {
    return JSON.stringify({ kind: 'canvas-studio-elements', version: VERSION, elements: els });
}
function elementsFromSerial(text: string): CanvasElement[] | null {
    try {
        const o = JSON.parse(text) as { kind?: string; elements?: unknown[] } | null;
        if (!o || o.kind !== 'canvas-studio-elements' || !Array.isArray(o.elements)) return null;
        const seen = new Set<string>();
        return o.elements.slice(0, 200).map(e => validateElement(e)).map(e => {
            if (seen.has(e.id)) e.id = uid('el'); seen.add(e.id); return e;
        });
    } catch { return null; }
}
export async function copyToClipboardSystem(): Promise<void> {
    if (!state.selection.length) return;
    state.clipboard = selectedEls().map(deepCopy);
    const text = serialFromElements(state.clipboard);
    try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
            await navigator.clipboard.writeText(text);
            toast(`已复制 ${state.clipboard.length} 个元素（可跨项目粘贴）`, 'success');
        } else toast(`已复制 ${state.clipboard.length} 个元素（应用内剪贴板）`, 'success');
    } catch { toast(`已复制 ${state.clipboard.length} 个元素（应用内剪贴板）`, 'success'); }
}
function pasteElements(src: readonly CanvasElement[], inPlace = false): void {
    if (!src.length) { toast('剪贴板中没有可粘贴的元素', 'error'); return; }
    const offset = inPlace ? 0 : 20;
    const idMap = new Map<string, string>();
    const clones = src.map(e => {
        const c = validateElement(deepCopy(e));
        c.id = uid('el'); c.x = round2(c.x + offset); c.y = round2(c.y + offset);
        c.zIndex = nextZIndex(); c.locked = false;
        c.groupId = null; c.linkId = null;
        c.componentId = null; c.componentInstanceId = null; c.componentSourceId = null;
        idMap.set(e.id, c.id);
        return c;
    });
    // 光组副本：重生成 groupId、按位移平移 origin/target，并映射 bindId / clipId
    rekeyLightClones(clones, src, idMap);
    clones.forEach(c => {
        if (c.clipId) {
            if (idMap.has(c.clipId)) c.clipId = idMap.get(c.clipId)!;
            else delete c.clipId;
        }
    });
    state.model.elements.push(...clones);
    renderAll(); setSelection(clones.map(c => c.id)); commit();
    toast(`已${inPlace ? '原位' : ''}粘贴 ${clones.length} 个元素`, 'success');
}
async function clipboardImageFromRead(): Promise<File | null> {
    try {
        if (!navigator.clipboard || !navigator.clipboard.read) return null;
        const items = await navigator.clipboard.read();
        for (const item of items) {
            const type = item.types.find(t => /^image\//i.test(t));
            if (!type) continue;
            const blob = await item.getType(type);
            const ext = type.split('/')[1]?.replace('jpeg', 'jpg') || 'png';
            return new File([blob], `粘贴图片.${ext}`, { type });
        }
    } catch { /* 权限受限时回退文本 / 应用内剪贴板 */ }
    return null;
}
export async function pasteFromClipboardSystem(inPlace = false): Promise<void> {
    const image = await clipboardImageFromRead();
    if (image && await insertImageFileAt(image)) return;
    let parsed: CanvasElement[] | null = null;
    try {
        if (navigator.clipboard && navigator.clipboard.readText) {
            const text = await navigator.clipboard.readText();
            parsed = elementsFromSerial(text);
        }
    } catch { /* 权限受限，回退应用内剪贴板 */ }
    if (parsed?.length) { pasteElements(parsed, inPlace); return; }
    if (state.clipboard.length) { pasteElements(state.clipboard, inPlace); return; }
    toast('剪贴板中没有可粘贴的元素或图片', 'error');
}
async function insertImageFileAt(file: File, clientX?: number, clientY?: number): Promise<boolean> {
    if (!file || !isImageFile(file)) return false;
    const projectId = state.projectId;
    try {
        const decoded = await decodeImageFile(file);
        if (projectId !== state.projectId) { toast('项目已切换，已取消图片导入', 'error'); return false; }
        return await insertDecodedImage(file.name || '粘贴图片', decoded, clientX, clientY);
    } catch (err) { toast('图片导入失败：' + (err as Error).message, 'error'); return false; }
}
function insertTextAt(text: string, clientX?: number, clientY?: number): void {
    const el = buildElement('text', 0, 0);
    el.text = makeText({ runs: [{ text: String(text).slice(0, 2000) }] });
    const pos = clientX === undefined ? canvasCenterFor(el.w, 60) : clientToWorld(clientX, clientY!);
    el.x = round2(pos.x); el.y = round2(pos.y);
    state.model.elements.push(el);
    renderAll(); setSelection([el.id]); commit();
}
function isEditablePasteTarget(target: EventTarget | null): boolean {
    return target instanceof Element && !!target.closest('input, textarea, select, [contenteditable]');
}
function imageFromClipboardData(dt: DataTransfer): File | null {
    const fromFiles = Array.from(dt.files || []).find(isImageFile);
    if (fromFiles) return fromFiles;
    for (const item of Array.from(dt.items || [])) {
        if (item.kind !== 'file' || !/^image\//i.test(item.type)) continue;
        const file = item.getAsFile();
        if (file && isImageFile(file)) return file;
    }
    return null;
}
/** 系统剪贴板：图片直接插入画布；画布序列文本继续走元素粘贴 */
export function bindPasteImport(): void {
    document.addEventListener('paste', e => {
        if (state.isTextEditing || isEditablePasteTarget(e.target) || visibleModalId()) return;
        const dt = e.clipboardData;
        if (!dt) return;
        const image = imageFromClipboardData(dt);
        if (image) {
            e.preventDefault();
            void insertImageFileAt(image);
            return;
        }
        const text = dt.getData('text/plain');
        if (!text) return;
        e.preventDefault();
        const els = elementsFromSerial(text);
        if (els?.length) { state.clipboard = els; pasteElements(els); return; }
        if (text.trim()) insertTextAt(text);
    });
}
export function bindDropImport(): void {
    const vp = $('viewport');
    (['dragenter', 'dragover'] as const).forEach(t => vp.addEventListener(t, e => {
        e.preventDefault(); e.stopPropagation();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
        vp.classList.add('drag-over');
    }));
    vp.addEventListener('dragleave', e => {
        if (!vp.contains(e.relatedTarget as Node | null)) vp.classList.remove('drag-over');
    });
    vp.addEventListener('drop', e => {
        void (async () => {
            e.preventDefault(); e.stopPropagation();
            vp.classList.remove('drag-over');
            const dt = e.dataTransfer; if (!dt) return;
            const files = Array.from(dt.files || []);
            if (files.length) {
                for (const f of files) {
                    if (isImageFile(f)) { await insertImageFileAt(f, e.clientX, e.clientY); continue; }
                    if (/\.(canvas|json|cstudio|zip)$/i.test(f.name) || f.type === 'application/json' || f.type === 'application/zip') { await importProjectFile(f); continue; }
                    if (/^text\//.test(f.type) || /\.txt$/i.test(f.name)) {
                        insertTextAt(await f.text(), e.clientX, e.clientY); continue;
                    }
                    toast('不支持的文件类型：' + f.name, 'error');
                }
                return;
            }
            const text = dt.getData('text/plain');
            if (text) {
                const els = elementsFromSerial(text);
                if (els) { state.clipboard = els; await pasteFromClipboardSystem(); }
                else insertTextAt(text, e.clientX, e.clientY);
            }
        })();
    });
}