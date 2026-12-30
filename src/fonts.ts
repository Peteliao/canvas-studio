/* 自定义字体：仅存本机 IndexedDB，不随项目包导入导出 */
import { state } from './state';
import { DB_FONTS } from './constants';
import { dbAvailable, storeAll, storePut, storeDelete } from './db';
import { $, $opt, appConfirm, toast } from './utils';
import { FONT_MAX_BYTES, fontFamilyCss, fontNameFromFile, fontOptionValue, fontStackUsesFamily, isFontFileName, sanitizeFontFamily } from './font-core';
import { allModelElements } from './page-model';

/** 字体增删后重绘画布并按真实字体度量重测文本（动态引入渲染/面板，避免循环依赖） */
async function refreshAfterFontChange(): Promise<void> {
    const [{ renderAll, refitAllTextAfterFonts }, { updateUI }] = await Promise.all([
        import('./render'), import('./panel')
    ]);
    renderAll();
    refitAllTextAfterFonts(allModelElements(state.model));
    updateUI();
}

interface StoredFont { family: string; data: ArrayBuffer; addedAt: number; }

const faces = new Map<string, FontFace>();
/** 自定义字体原始字节（TTF/OTF/WOFF…），供 PDF 子集嵌入直接读取 */
const fontData = new Map<string, ArrayBuffer>();
export const customFonts: { family: string; css: string }[] = [];

/** 读取自定义字体原始字节；未导入或已删除返回 null */
export function getCustomFontData(family: string): ArrayBuffer | null {
    return fontData.get(family) || null;
}

export function customFontFamilies(): string[] {
    return customFonts.map(f => f.family);
}

async function registerFont(family: string, data: ArrayBuffer): Promise<void> {
    const face = new FontFace(family, data);
    await face.load();
    document.fonts.add(face);
    const old = faces.get(family);
    if (old) document.fonts.delete(old);
    faces.set(family, face);
    fontData.set(family, data);
    if (!customFonts.some(f => f.family === family)) customFonts.push({ family, css: fontFamilyCss(family) });
}

export async function initCustomFonts(): Promise<void> {
    if (!dbAvailable) return;
    const list = await storeAll<StoredFont>(DB_FONTS);
    for (const rec of list) {
        if (!rec || typeof rec.family !== 'string' || !(rec.data instanceof ArrayBuffer)) continue;
        try { await registerFont(sanitizeFontFamily(rec.family), rec.data); } catch { /* 损坏字体跳过 */ }
    }
    refreshFontSelect();
}

/** 把主字体下拉的选项（含自定义字体）同步到表格默认字体 / 单元格字体下拉 */
export function syncTableFontSelect(): void {
    const src = $opt<HTMLSelectElement>('fontFamilyInput');
    if (!src) return;
    const targets: Array<[HTMLSelectElement | null, boolean]> = [
        [$opt<HTMLSelectElement>('tblFontFamily'), false],
        [$opt<HTMLSelectElement>('tblCellFontFamily'), true]
    ];
    targets.forEach(([dst, withFollow]) => {
        if (!dst) return;
        const prev = dst.value;
        dst.replaceChildren();
        if (withFollow) {
            const follow = document.createElement('option');
            follow.value = '';
            follow.textContent = '跟随表格默认字体';
            dst.appendChild(follow);
        }
        Array.from(src.children).forEach(node => {
            const clone = (node as Node).cloneNode ? node.cloneNode(true) : node;
            dst.appendChild(clone as Element);
        });
        const match = Array.from(dst.options).find(o => o.value === prev);
        if (match) dst.value = prev;
        else if (!withFollow) dst.value = src.options[0]?.value || '';
    });
}

export function refreshFontSelect(): void {
    const select = $<HTMLSelectElement>('fontFamilyInput');
    if (!select) return;
    const prev = select.value;
    select.querySelectorAll('optgroup[data-custom-fonts]').forEach(g => g.remove());
    if (customFonts.length) {
        const group = document.createElement('optgroup');
        group.label = '自定义字体（本机 · 不随项目同步）';
        group.dataset.customFonts = '1';
        customFonts.slice().sort((a, b) => a.family.localeCompare(b.family, 'zh-Hans-CN')).forEach(f => {
            const opt = document.createElement('option');
            opt.value = fontOptionValue(f.family);
            opt.textContent = f.family;
            group.appendChild(opt);
        });
        select.appendChild(group);
        const match = Array.from(select.options).find(o => o.value === prev);
        if (match) select.value = match.value;
    }
    syncTableFontSelect();
}

export function fontUsage(family: string): number {
    const all = allModelElements(state.model);
    // 解析字体栈后按家族精确匹配，避免 'Sans' 误匹配 'Noto Sans SC'
    return all.filter(e => e.type === 'text' && e.text && fontStackUsesFamily(e.text.fontFamily, family)).length;
}

export function renderFontList(): void {
    const host = $('fontList');
    if (!host) return;
    host.textContent = '';
    if (!customFonts.length) {
        const empty = document.createElement('p');
        empty.className = 'hint-text';
        empty.textContent = '尚未导入自定义字体。支持 TTF / OTF / WOFF / WOFF2，字体仅保存在本机浏览器，不随项目包同步。';
        host.appendChild(empty);
        return;
    }
    customFonts.slice().sort((a, b) => a.family.localeCompare(b.family, 'zh-Hans-CN')).forEach(f => {
        const row = document.createElement('div');
        row.className = 'font-row';
        const name = document.createElement('span');
        name.className = 'font-row-name';
        name.textContent = f.family;
        name.style.fontFamily = f.css;
        const used = document.createElement('span');
        used.className = 'font-row-usage';
        const n = fontUsage(f.family);
        used.textContent = n ? `使用中 ${n} 处` : '未使用';
        const del = document.createElement('button');
        del.type = 'button';
        del.className = 'mini-btn danger';
        del.dataset.act = 'removeCustomFont';
        del.dataset.arg = f.family;
        del.textContent = '删除';
        row.append(name, used, del);
        host.appendChild(row);
    });
}

export function openFontManager(): void {
    renderFontList();
    $('fontManagerModal').style.display = 'flex';
}

export async function importCustomFont(file: File): Promise<void> {
    if (!file) return;
    if (!isFontFileName(file.name)) { toast('请选择 TTF / OTF / WOFF / WOFF2 字体文件', 'error'); return; }
    if (file.size > FONT_MAX_BYTES) { toast('字体文件超过 20MB，请改用较小的字体', 'error'); return; }
    const family = fontNameFromFile(file.name);
    if (!family) { toast('无法从文件名识别字体名称，请重命名后重试', 'error'); return; }
    if (customFonts.some(f => f.family === family)) { toast(`字体「${family}」已存在，请先删除旧版本`, 'error'); return; }
    let data: ArrayBuffer;
    try { data = await file.arrayBuffer(); } catch { toast('字体读取失败', 'error'); return; }
    try { await registerFont(family, data); }
    catch { toast('字体解析失败，请确认文件未损坏', 'error'); return; }
    const saved = await storePut(DB_FONTS, { family, data, addedAt: Date.now() } as StoredFont);
    if (!saved) toast('字体已临时可用，但写入本机存储失败，刷新后可能丢失', 'error');
    refreshFontSelect();
    renderFontList();
    // 新字体就绪后立即重绘画布，并按真实字体度量重测文本框（含描边画布）
    await refreshAfterFontChange();
    toast(`字体「${family}」已导入，可在字体下拉框中选择`, 'success');
}

export async function removeCustomFont(family: string): Promise<void> {
    const name = sanitizeFontFamily(family);
    const usage = fontUsage(name);
    if (usage > 0) {
        const ok = await appConfirm(`字体「${name}」正被 ${usage} 个文本框使用，删除后会回退到内置字体并改变排版。确定删除吗？`, { title: '删除使用中的字体' });
        if (!ok) return;
    }
    const face = faces.get(name);
    if (face) { try { document.fonts.delete(face); } catch { /* ignore */ } faces.delete(name); }
    fontData.delete(name);
    const idx = customFonts.findIndex(f => f.family === name);
    if (idx >= 0) customFonts.splice(idx, 1);
    await storeDelete(DB_FONTS, name);
    refreshFontSelect();
    renderFontList();
    // 字体移除后重绘画布并重测文本，避免继续沿用旧字体度量
    await refreshAfterFontChange();
    toast(`字体「${name}」已删除`, 'success');
}
