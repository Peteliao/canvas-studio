/* 模板工作台：浏览成品海报（产品 × 配色）与轻量原生矢量模板，按原比例缩放导入工作区 */
import { FAV_KEY } from './constants';
import { state } from './state';
import type { CanvasElement } from './types';
import { $, round2, toast, uid } from './utils';
import { buildElement } from './model';
import { renderAll, syncCanvasSize } from './render';
import { commit } from './history';
import { setSelection } from './selection';
import { fitToScreen, viewportRect } from './view';
import { putAsset } from './db';
import { runBusy } from './busy';
import { QR_DEMO_URL } from './qr-core';
import { convertTemplateToElements } from './template-convert';
import { buildVectorElements, vectorRatioLabel, vectorTemplateSvg } from './template-core';
import {
    GALLERY_TEMPLATES, GALLERY_TOTAL_IMAGES, templateUrl,
    filterGalleryTemplates, computeImportSize, computeImportPosition, galleryGroupCounts
} from './template-gallery-core';
import type { GalleryTemplate, ScaleMode, ImportPlacement, TemplateSwatchOption, TemplateGroup } from './template-gallery-core';

export type ImportKind = 'editable' | 'image';

/** 工作台分类：全部 / 9:16 成品海报 / 成品海报（其他比例）/ 社媒电商 / 横版封面 / 信息图 / 印刷物料 / 收藏 */
export type GalleryTab = 'all' | TemplateGroup | 'favorites';

interface GalleryState {
    tab: GalleryTab;
    query: string;
    selectedId: string;
    productIdx: number;
    swatchIdx: number;
    mode: ScaleMode;
    value: number;
    placement: ImportPlacement;
    matchCanvas: boolean;
    /** 导入后整体打组（共用同一个 groupId，Ctrl+Shift+G 立即解组） */
    groupAfter: boolean;
    /** 二维码内容：留空则保留模板内的 "QR" 占位 */
    qrText: string;
    importKind: ImportKind;
    favorites: Set<string>;
    /** 每个模板当前选中的配色索引：网格缩略图跟随右侧配色切换 */
    swatchMap: Map<string, number>;
}

const gs: GalleryState = {
    tab: 'all',
    query: '',
    selectedId: GALLERY_TEMPLATES[0]?.id || '',
    productIdx: 0,
    swatchIdx: 0,
    mode: 'fitCanvas',
    value: 50,
    placement: 'center',
    matchCanvas: false,
    groupAfter: true,
    qrText: QR_DEMO_URL,
    importKind: 'editable',
    favorites: loadFavorites(),
    swatchMap: new Map<string, number>()
};/** 某模板当前生效的配色索引 */
function swatchIdxOf(t: GalleryTemplate): number {
    const n = t.native ? t.native.palettes.length : (t.products[0]?.swatches.length || 1);
    const v = gs.swatchMap.get(t.id) ?? 0;
    return Math.max(0, Math.min(v, n - 1));
}

function loadFavorites(): Set<string> {
    try {
        const raw = localStorage.getItem(FAV_KEY);
        if (!raw) return new Set();
        const arr = JSON.parse(raw);
        return new Set(Array.isArray(arr) ? arr.filter(x => typeof x === 'string') : []);
    } catch { return new Set(); }
}

function saveFavorites(): void {
    try { localStorage.setItem(FAV_KEY, JSON.stringify([...gs.favorites])); } catch { /* 忽略隐私模式 */ }
}

function selectedTemplate(): GalleryTemplate | undefined {
    return GALLERY_TEMPLATES.find(t => t.id === gs.selectedId) || GALLERY_TEMPLATES[0];
}

function selectedProduct() {
    const t = selectedTemplate();
    return t?.products[Math.min(gs.productIdx, t.products.length - 1)];
}

function selectedSwatch(): TemplateSwatchOption | undefined {
    const p = selectedProduct();
    return p?.swatches[Math.min(gs.swatchIdx, p.swatches.length - 1)];
}

function clampGsIndices(): void {
    const t = selectedTemplate();
    if (!t) return;
    gs.productIdx = Math.max(0, Math.min(gs.productIdx, t.products.length - 1));
    const p = t.products[gs.productIdx];
    gs.swatchIdx = Math.max(0, Math.min(gs.swatchIdx, p.swatches.length - 1));
}

export function openTemplateLibrary(): void {
    clampGsIndices();
    renderTemplateLibrary();
    $('templateLibraryModal').style.display = 'flex';
    window.setTimeout(() => $<HTMLInputElement>('tplSearchInput').focus(), 30);
}

export function renderTemplateLibrary(): void {
    renderTabs();
    renderGrid();
    renderDetail();
}

const TAB_LABELS: { id: GalleryTab; label: string }[] = [
    { id: 'all', label: '全部模板' },
    { id: 'poster', label: '9:16 成品海报' },
    { id: 'poster-plus', label: '成品海报' },
    { id: 'social', label: '社媒 / 电商' },
    { id: 'landscape', label: '横版封面' },
    { id: 'infographic', label: '信息图' },
    { id: 'print', label: '印刷物料' },
    { id: 'favorites', label: '我的收藏' }
];

function renderTabs(): void {
    const bar = $('tplTabs');
    bar.textContent = '';
    const counts = galleryGroupCounts(GALLERY_TEMPLATES);
    TAB_LABELS.forEach(t => {
        const count = t.id === 'all' ? GALLERY_TEMPLATES.length
            : t.id === 'favorites' ? gs.favorites.size
                : (counts[t.id] || 0);
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'tpl-tab' + (gs.tab === t.id ? ' active' : '');
        b.dataset.act = 'tplGalleryTab';
        b.dataset.arg = t.id;
        b.textContent = `${t.label} · ${count}`;
        bar.appendChild(b);
    });
    $('tplGalleryCount').textContent = `共 ${GALLERY_TEMPLATES.length} 套模板 · 含 ${GALLERY_TOTAL_IMAGES} 张配色成品`;
}

/** 原生矢量模板的 SVG 预览（缩略图与大图共用，无需任何二进制资源） */
function nativeSvg(t: GalleryTemplate, paletteIdx: number, className: string): string {
    if (!t.native) return '';
    return vectorTemplateSvg(t.native, paletteIdx, { className, qrText: gs.qrText });
}

function renderGrid(): void {
    const grid = $('templateLibraryGrid');
    const list = filterGalleryTemplates(GALLERY_TEMPLATES, gs.query, gs.tab, gs.favorites);
    grid.textContent = '';
    list.forEach(t => {
        const card = document.createElement('div');
        card.className = 'tpl-card' + (t.id === gs.selectedId ? ' active' : '');
        card.dataset.act = 'tplGallerySelect';
        card.dataset.arg = t.id;
        card.title = `${t.name}（${t.products.length} 款产品 × ${t.products[0].swatches.length} 套配色）`;

        const cover = document.createElement('div');
        cover.className = 'tpl-card-cover';
        cover.style.aspectRatio = `${t.w} / ${t.h}`;
        if (t.native) {
            const holder = document.createElement('div');
            holder.className = 'tpl-card-svg';
            holder.innerHTML = nativeSvg(t, swatchIdxOf(t), 'tpl-thumb-svg');
            cover.appendChild(holder);
        } else {
            const img = document.createElement('img');
            img.src = templateUrl(t.products[0].swatches[0].thumb);
            img.alt = t.name;
            img.loading = 'lazy';
            cover.appendChild(img);
        }

        const no = document.createElement('span');
        no.className = 'tpl-card-no';
        no.textContent = t.no;
        cover.appendChild(no);

        const fav = document.createElement('button');
        fav.type = 'button';
        fav.className = 'tpl-fav' + (gs.favorites.has(t.id) ? ' on' : '');
        fav.dataset.act = 'tplGalleryFav';
        fav.dataset.arg = t.id;
        fav.title = gs.favorites.has(t.id) ? '取消收藏' : '收藏模板';
        fav.textContent = gs.favorites.has(t.id) ? '★' : '☆';
        cover.appendChild(fav);

        const meta = document.createElement('div');
        meta.className = 'tpl-card-meta';
        const name = document.createElement('div');
        name.className = 'tpl-card-name';
        name.textContent = t.name;
        const sub = document.createElement('div');
        sub.className = 'tpl-card-sub';
        sub.textContent = `${vectorRatioLabel(t.w, t.h)} · ${t.products[0].swatches.length} 配色`;
        meta.append(name, sub);
        card.append(cover, meta);
        grid.appendChild(card);
    });
    // 空列表时隐藏网格（宽屏下网格撑满高度会把空状态提示挤到底部）
    grid.style.display = list.length ? '' : 'none';
    const empty = $('tplGridEmpty');
    empty.style.display = list.length ? 'none' : 'block';
    empty.textContent = gs.tab === 'favorites' && gs.favorites.size === 0
        ? '还没有收藏模板：点卡片右上角的 ☆ 即可收藏，再点一次 ★ 取消收藏。'
        : '没有匹配的模板，换个关键词试试。';
    const clearFav = $('tplClearFavBtn');
    if (clearFav) clearFav.style.display = gs.tab === 'favorites' && gs.favorites.size > 0 ? '' : 'none';
    $('tplGridSummary').textContent = `显示 ${list.length} / ${GALLERY_TEMPLATES.length} 款`;
}

function renderDetail(): void {
    clampGsIndices();
    const t = selectedTemplate();
    if (!t) return;
    const p = selectedProduct()!;
    const s = selectedSwatch()!;
    const native = !!t.native;

    // 预览与文案
    const preview = $<HTMLImageElement>('tplPreviewImg');
    const wrap = $('tplPreviewWrap');
    wrap.querySelector('.tpl-preview-svg')?.remove();
    if (native) {
        preview.style.display = 'none';
        const holder = document.createElement('div');
        holder.className = 'tpl-preview-svg';
        holder.innerHTML = nativeSvg(t, gs.swatchIdx, 'tpl-large-svg');
        wrap.insertBefore(holder, preview);
    } else {
        preview.style.display = '';
        preview.src = templateUrl(s.thumb);
        preview.alt = `${t.name} · ${p.name} · ${s.name}`;
    }
    $('tplDetailNo').textContent = t.no;
    $('tplDetailName').textContent = t.name;
    $('tplDetailEn').textContent = t.en;
    $('tplDetailDesc').textContent = t.desc;
    $('tplDetailSpec').textContent = `${s.w} × ${s.h} px · ${vectorRatioLabel(s.w, s.h)}`;
    const tags = $('tplDetailTags');
    tags.textContent = '';
    t.tags.forEach(tag => {
        const el = document.createElement('span');
        el.className = 'tpl-tag';
        el.textContent = tag;
        tags.appendChild(el);
    });
    const openFull = $<HTMLAnchorElement>('tplOpenFull');
    if (native) {
        openFull.href = 'data:image/svg+xml;charset=utf-8,' +
            encodeURIComponent(vectorTemplateSvg(t.native!, gs.swatchIdx, { qrText: gs.qrText, maxW: 960, maxH: 960 }));
        openFull.title = '在新标签查看矢量大图';
    } else {
        openFull.href = templateUrl(s.file);
        openFull.title = '在新标签查看原图';
    }
    openFull.target = '_blank';
    openFull.rel = 'noopener';

    // 导入方式切换（原生矢量模板没有位图资源，只保留可编辑元素）
    const kindBar = $('tplKindBar');
    kindBar.textContent = '';
    if (native) {
        kindBar.style.display = 'none';
        gs.importKind = 'editable';
        $('tplKindRow').style.display = 'none';
    } else {
        kindBar.style.display = 'flex';
        $('tplKindRow').style.display = 'flex';
        const kinds: { id: ImportKind; label: string }[] = [
            { id: 'editable', label: '可编辑元素' },
            { id: 'image', label: '整张图片' }
        ];
        kinds.forEach(k => {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'tpl-chip' + (gs.importKind === k.id ? ' active' : '');
            b.dataset.act = 'tplGalleryKind';
            b.dataset.arg = k.id;
            b.textContent = k.label;
            kindBar.appendChild(b);
        });
    }
    $('tplImportHint').textContent = native
        ? '「轻量矢量模板」直接由原生图元生成：文字、色块、箭头、光效与二维码全部可单独编辑；全程保持原始宽高比。'
        : gs.importKind === 'editable'
            ? '「可编辑元素」会把文字、色块、图片拆成独立元素，双击文字即可改文案；全程保持原始宽高比。'
            : '「整张图片」导入为一张高清图，可缩放、裁剪、加蒙版；全程保持原始宽高比。';

    // 产品切换
    const prodBar = $('tplProductBar');
    prodBar.textContent = '';
    if (t.products.length > 1) {
        prodBar.style.display = 'flex';
        t.products.forEach((pr, i) => {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'tpl-chip' + (i === gs.productIdx ? ' active' : '');
            b.dataset.act = 'tplGalleryProduct';
            b.dataset.arg = String(i);
            b.textContent = pr.name;
            prodBar.appendChild(b);
        });
    } else {
        prodBar.style.display = 'none';
    }

    // 配色切换
    const palBar = $('tplPaletteBar');
    palBar.textContent = '';
    p.swatches.forEach((sw, i) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'tpl-pal' + (i === gs.swatchIdx ? ' active' : '');
        b.dataset.act = 'tplGallerySwatch';
        b.dataset.arg = String(i);
        b.title = sw.name;
        const dot = document.createElement('span');
        dot.className = 'tpl-pal-dot';
        const c = sw.colors;
        dot.style.background = `linear-gradient(135deg, ${c[0]} 0 38%, ${c[1] || c[0]} 38% 70%, ${c[2] || c[1] || c[0]} 70%)`;
        const label = document.createElement('span');
        label.className = 'tpl-pal-name';
        label.textContent = sw.name.replace(/（默认）$/, '');
        b.append(dot, label);
        palBar.appendChild(b);
    });

    // 比例模式按钮
    const modeBar = $('tplModeBar');
    modeBar.textContent = '';
    const modes: { id: ScaleMode; label: string; preset?: number }[] = [
        { id: 'fitCanvas', label: '适应画布' },
        { id: 'fillCanvas', label: '铺满画布' },
        { id: 'percent', label: '100% 原尺寸', preset: 100 },
        { id: 'percent', label: '50%', preset: 50 },
        { id: 'percent', label: '25%', preset: 25 },
        { id: 'width', label: '指定宽度' },
        { id: 'height', label: '指定高度' }
    ];
    modes.forEach((m, i) => {
        const b = document.createElement('button');
        b.type = 'button';
        const active = gs.mode === m.id && (m.id !== 'percent' || (m.preset === undefined) || gs.value === m.preset);
        b.className = 'tpl-mode' + (active ? ' active' : '');
        b.dataset.act = 'tplGalleryMode';
        b.dataset.arg = `${m.id}|${m.preset ?? ''}|${i}`;
        b.textContent = m.label;
        modeBar.appendChild(b);
    });

    const isPercent = gs.mode === 'percent';
    const isWidth = gs.mode === 'width';
    const isHeight = gs.mode === 'height';
    const numRow = $('tplScaleRow');
    numRow.style.display = (isPercent || isWidth || isHeight) ? 'flex' : 'none';
    const numLabel = $('tplScaleLabel');
    const numInput = $<HTMLInputElement>('tplScaleValue');
    const range = $<HTMLInputElement>('tplScaleRange');
    if (isPercent) {
        numLabel.textContent = '缩放比例';
        numInput.max = '300'; numInput.min = '5'; numInput.step = '1';
        numInput.value = String(Math.round(gs.value));
        range.style.display = 'block';
        range.min = '5'; range.max = '300'; range.value = String(Math.round(gs.value));
    } else if (isWidth) {
        numLabel.textContent = '目标宽度';
        numInput.max = '6000'; numInput.min = '20'; numInput.step = '1';
        numInput.value = String(Math.round(gs.value));
        range.style.display = 'none';
    } else {
        numLabel.textContent = '目标高度';
        numInput.max = '6000'; numInput.min = '20'; numInput.step = '1';
        numInput.value = String(Math.round(gs.value));
        range.style.display = 'none';
    }

    // 位置切换
    const placeBar = $('tplPlaceBar');
    placeBar.textContent = '';
    const places: { id: ImportPlacement; label: string }[] = [
        { id: 'center', label: '画布居中' },
        { id: 'topLeft', label: '画布左上' },
        { id: 'viewport', label: '视口中心' }
    ];
    places.forEach(pl => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'tpl-chip' + (gs.placement === pl.id ? ' active' : '');
        b.dataset.act = 'tplGalleryPlacement';
        b.dataset.arg = pl.id;
        b.textContent = pl.label;
        placeBar.appendChild(b);
    });

    // 同步画布尺寸 / 导入后打组 / 二维码内容
    $<HTMLInputElement>('tplMatchCanvas').checked = gs.matchCanvas;
    $('tplMatchCanvasLabel').textContent = `同步将画布改为模板尺寸（${s.w}×${s.h}）`;
    $<HTMLInputElement>('tplGroupAfter').checked = gs.groupAfter;
    const qrInput = $<HTMLInputElement>('tplQrInput');
    if (qrInput.value !== gs.qrText) qrInput.value = gs.qrText;
    qrInput.placeholder = native ? '留空则保留模板默认二维码' : '留空则保留模板内 "QR" 占位';

    renderImportSummary();
}

function renderImportSummary(): void {
    const s = selectedSwatch();
    if (!s) return;
    // 勾选同步画布时，预览应按同步后的模板尺寸计算，与导入实际结果一致
    const cw = gs.matchCanvas ? s.w : state.model.canvas.w;
    const ch = gs.matchCanvas ? s.h : state.model.canvas.h;
    const size = computeImportSize(s.w, s.h, gs.mode, gs.value, cw, ch);
    $('tplImportSummary').textContent =
        `导入尺寸 ${Math.round(size.w)} × ${Math.round(size.h)} px（原尺寸 ${Math.round(size.scale * 100)}%）` +
        (gs.matchCanvas ? ` · 画布同步为 ${s.w} × ${s.h}` : '') +
        (gs.groupAfter ? ' · 导入后整体打组' : '');
}

/** 选中某模板时的默认参数：多比例成品海报默认把画布同步成海报尺寸（选中 → 导入即可整张套用） */
function applyTemplateDefaults(t: GalleryTemplate): void {
    gs.productIdx = 0;
    gs.swatchIdx = swatchIdxOf(t);
    const syncCanvas = t.group === 'poster-plus';
    gs.matchCanvas = syncCanvas;
    gs.groupAfter = !syncCanvas;
}

export function setGalleryTab(tab: GalleryTab): void {
    gs.tab = tab;
    renderTabs();
    // 切换分类后若当前选中项不在本栏（例如从 9:16 海报切到成品海报），自动选中本栏第一张
    const list = filterGalleryTemplates(GALLERY_TEMPLATES, gs.query, gs.tab, gs.favorites);
    if (list.length && !list.some(t => t.id === gs.selectedId)) {
        gs.selectedId = list[0].id;
        applyTemplateDefaults(list[0]);
    }
    renderGrid();
    renderDetail();
}

export function setGalleryQuery(query: string): void {
    gs.query = query;
    renderGrid();
}

export function toggleGalleryFavorite(id: string): void {
    const t = GALLERY_TEMPLATES.find(x => x.id === id);
    const label = t ? `「${t.name}」` : '';
    if (gs.favorites.has(id)) {
        gs.favorites.delete(id);
        toast(`已取消收藏${label}`, 'success');
    } else {
        gs.favorites.add(id);
        toast(`已收藏${label}，可在「我的收藏」查看`, 'success');
    }
    saveFavorites();
    renderTabs();
    renderGrid();
}

/** 清空「我的收藏」（收藏保存在浏览器本地，仅影响当前浏览器） */
export function clearGalleryFavorites(): void {
    if (!gs.favorites.size) {
        toast('收藏夹已经是空的');
        return;
    }
    const n = gs.favorites.size;
    gs.favorites.clear();
    saveFavorites();
    renderTabs();
    renderGrid();
    toast(`已清空收藏（共移除 ${n} 个模板）`, 'success');
}

export function selectGalleryTemplate(id: string): void {
    if (gs.selectedId === id) return;
    gs.selectedId = id;
    const t = selectedTemplate();
    if (t) applyTemplateDefaults(t);
    renderGrid();
    renderDetail();
}

export function selectGalleryProduct(index: number): void {
    gs.productIdx = Math.max(0, index);
    gs.swatchIdx = 0;
    renderDetail();
}

export function selectGallerySwatch(index: number): void {
    gs.swatchIdx = Math.max(0, index);
    const t = selectedTemplate();
    if (t) gs.swatchMap.set(t.id, gs.swatchIdx);
    renderDetail();
    renderGrid();
}

/**
 * 切换比例模式：以「当前实际生效的导入尺寸」为基准换算目标值，
 * 避免把像素宽度（540）当成百分比（540%）乘到高度上。
 */
export function setGalleryMode(mode: ScaleMode, preset?: number, _index?: number): void {
    const s = selectedSwatch();
    const cw = gs.matchCanvas && s ? s.w : state.model.canvas.w;
    const ch = gs.matchCanvas && s ? s.h : state.model.canvas.h;
    const prev = s ? computeImportSize(s.w, s.h, gs.mode, gs.value, cw, ch) : null;
    gs.mode = mode;
    if (mode === 'percent') {
        if (preset !== undefined) gs.value = preset;
        else if (prev) gs.value = Math.max(5, Math.min(300, Math.round(prev.scale * 100)));
        else gs.value = 100;
    } else if (mode === 'width' && prev) {
        gs.value = Math.max(20, Math.min(6000, Math.round(prev.w)));
    } else if (mode === 'height' && prev) {
        gs.value = Math.max(20, Math.min(6000, Math.round(prev.h)));
    }
    renderDetail();
}

export function setGalleryScaleValue(value: number, fromRange = false): void {
    if (!Number.isFinite(value)) return;
    const cap = gs.mode === 'percent' ? 300 : 6000;
    gs.value = Math.max(gs.mode === 'percent' ? 5 : 20, Math.min(cap, value));
    const numInput = $<HTMLInputElement>('tplScaleValue');
    const range = $<HTMLInputElement>('tplScaleRange');
    if (fromRange) numInput.value = String(Math.round(gs.value));
    else if (gs.mode === 'percent') range.value = String(Math.round(gs.value));
    const modeBar = $('tplModeBar');
    Array.from(modeBar.querySelectorAll<HTMLElement>('.tpl-mode')).forEach(b => {
        const [m, preset] = (b.dataset.arg || '').split('|');
        b.classList.toggle('active', m === gs.mode && (m !== 'percent' || !preset || Math.round(gs.value) === Number(preset)));
    });
    renderImportSummary();
}

export function setGalleryPlacement(placement: ImportPlacement): void {
    gs.placement = placement;
    renderDetail();
}

export function setGalleryKind(kind: ImportKind): void {
    if (kind === 'editable' && !selectedSwatch()?.src) return;
    gs.importKind = kind;
    renderDetail();
}

export function setGalleryMatchCanvas(on: boolean): void {
    gs.matchCanvas = !!on;
    // 同步画布时画布已被模板占满，无需再整体打组；不同步时默认打组便于整体拖拽
    gs.groupAfter = !gs.matchCanvas;
    renderDetail();
}

export function setGalleryGroupAfter(on: boolean): void {
    gs.groupAfter = !!on;
    renderImportSummary();
}

export function setGalleryQrText(text: string): void {
    gs.qrText = (text || '').slice(0, 1500);
    // 预览需要立即反映二维码内容变化
    const t = selectedTemplate();
    if (t?.native) {
        const wrap = $('tplPreviewWrap');
        wrap.querySelector('.tpl-preview-svg')?.remove();
        const holder = document.createElement('div');
        holder.className = 'tpl-preview-svg';
        holder.innerHTML = nativeSvg(t, gs.swatchIdx, 'tpl-large-svg');
        const preview = $<HTMLImageElement>('tplPreviewImg');
        wrap.insertBefore(holder, preview);
    }
}

async function fetchAsDataURL(url: string): Promise<string> {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const blob = await res.blob();
    return await new Promise<string>((resolve, reject) => {
        const fr = new FileReader();
        fr.onload = () => resolve(String(fr.result));
        fr.onerror = () => reject(new Error('读取图片失败'));
        fr.readAsDataURL(blob);
    });
}

/** 只改按钮内的文本节点，保留 <svg> 图标（直接写 textContent 会销毁图标） */
function setImportButtonLabel(btn: HTMLElement | null, label: string): void {
    if (!btn) return;
    const span = btn.querySelector('.tpl-import-label');
    if (span) { span.textContent = label; return; }
    for (let i = btn.childNodes.length - 1; i >= 0; i--) {
        const n = btn.childNodes[i];
        if (n.nodeType === Node.TEXT_NODE) { n.nodeValue = label; return; }
    }
    btn.appendChild(document.createTextNode(label));
}

/** 导入后整体打组：共用同一个 groupId，便于整体拖拽；Ctrl+Shift+G 立即解组编辑 */
function applyImportGroup(elements: CanvasElement[]): void {
    if (!gs.groupAfter || elements.length < 2) return;
    const gid = uid('grp');
    elements.forEach(e => { e.groupId = gid; });
}

/** 按当前比例与位置把选中模板导入工作区（严格保持原始宽高比） */
export async function importGalleryTemplate(): Promise<void> {
    return runBusy(importGalleryTemplateInner);
}

async function importGalleryTemplateInner(): Promise<void> {
    const t = selectedTemplate();
    const s = selectedSwatch();
    if (!t || !s) return;
    const sourceProjectId = state.projectId;
    const matchCanvas = gs.matchCanvas;
    // 异步转换 / 拉取期间绝不改动画布尺寸；仅在实际导入成功时一次性原子提交
    const targetCanvas = matchCanvas ? { w: s.w, h: s.h } : state.model.canvas;
    const size = computeImportSize(s.w, s.h, gs.mode, gs.value, targetCanvas.w, targetCanvas.h);
    const vr = viewportRect();
    const viewportCenter = {
        x: (vr.width / 2 - state.pan.x) / state.zoom,
        y: (vr.height / 2 - state.pan.y) / state.zoom
    };
    const pos = computeImportPosition(size.w, size.h, targetCanvas.w, targetCanvas.h, gs.placement, viewportCenter);

    const btn = document.querySelector<HTMLButtonElement>('[data-act="tplGalleryImport"]');
    const zBase = state.model.elements.reduce((m, e) => Math.max(m, e.zIndex), 0) + 1;
    const projectUnchanged = (): boolean => state.projectId === sourceProjectId;
    const commitImport = (elements: CanvasElement[], message: string): void => {
        if (!projectUnchanged()) { toast('项目已切换，模板导入已取消', 'error'); return; }
        if (matchCanvas) {
            state.model.canvas.w = s.w;
            state.model.canvas.h = s.h;
            syncCanvasSize();
        }
        applyImportGroup(elements);
        state.model.elements.push(...elements);
        renderAll();
        setSelection(elements.map(e => e.id));
        commit();
        $('templateLibraryModal').style.display = 'none';
        if (matchCanvas) fitToScreen();
        toast(message, 'success');
    };

    // 1) 轻量原生矢量模板：直接展开为画布原生图元（文字 / 色块 / 箭头 / 光效 / 真二维码）
    if (t.native) {
        setImportButtonLabel(btn, '正在生成原生矢量元素…');
        if (btn) btn.disabled = true;
        try {
            const elements = buildVectorElements(t.native, gs.swatchIdx, {
                scale: size.scale, originX: pos.x, originY: pos.y, zBase, qrText: gs.qrText
            });
            if (!elements.length) {
                toast('模板生成失败，请换一个配色或比例重试', 'error');
                return;
            }
            const texts = elements.filter(e => e.type === 'text').length;
            commitImport(elements, `已导入「${t.name}」${elements.length} 个原生矢量元素（含 ${texts} 处文字）`);
            return;
        } finally {
            setImportButtonLabel(btn, '按比例导入到工作区');
            if (btn) btn.disabled = false;
        }
    }

    // 2) 可编辑模式：真实渲染模板 HTML 并拆分为独立可编辑元素
    if (gs.importKind === 'editable' && s.src) {
        setImportButtonLabel(btn, '正在拆分模板为可编辑元素…');
        if (btn) btn.disabled = true;
        try {
            const converted = await convertTemplateToElements(s.src, size.scale, pos.x, pos.y, zBase, s.w, s.h,
                { qrText: gs.qrText });
            if (!projectUnchanged()) { toast('项目已切换，模板导入已取消', 'error'); return; }
            if (!converted || !converted.elements.length) {
                toast('模板拆分失败，已回退为整张图片导入', 'error');
            } else {
                const texts = converted.elements.filter(e => e.type === 'text').length;
                commitImport(converted.elements, `已导入「${t.name}」${converted.elements.length} 个可编辑元素（含 ${texts} 处文字）`);
                return;
            }
        } finally {
            setImportButtonLabel(btn, '按比例导入到工作区');
            if (btn) btn.disabled = false;
        }
    }

    // 3) 整张图片模式（或拆分失败回退）
    let dataURL: string;
    try {
        dataURL = await fetchAsDataURL(templateUrl(s.file));
    } catch (e) {
        toast('模板图片加载失败：' + (e as Error).message, 'error');
        return;
    }
    if (!projectUnchanged()) { toast('项目已切换，模板导入已取消', 'error'); return; }
    const assetId = uid('img');
    if (!await putAsset(assetId, dataURL)) {
        toast('模板资源保存失败，请检查浏览器存储权限', 'error');
        return;
    }
    if (!projectUnchanged()) { toast('项目已切换，模板导入已取消', 'error'); return; }
    const el: CanvasElement = buildElement('image', round2(pos.x), round2(pos.y));
    el.w = size.w; el.h = size.h;
    el.image = { assetId, originalAssetId: assetId, crop: null };
    el.name = `模板 · ${t.name} · ${s.name.replace(/（默认）$/, '')}`.slice(0, 80);
    commitImport([el], `已导入「${t.name}」${Math.round(size.w)}×${Math.round(size.h)}（原比例）`);
}

/** 兼容旧入口 */
export function insertTemplate(): void {
    void importGalleryTemplate();
}
