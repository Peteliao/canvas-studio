/* 动作分发（data-act 事件委托）、全局绑定、导出摘要、触屏与可访问性 */
import {
    MIN_ZOOM, MAX_ZOOM, CANVAS_PRESET_GROUPS, LENGTH_UNIT_OPTIONS,
    isLengthUnit, moveStepPxFromInput, moveStepInputLimits, formatMoveStepInput,
    lengthToPx, canvasPresetOptionLabel, canvasPresetValue
} from './constants';
import type { LengthUnit, ElementType, TextAlign, ToolName, TabName, BucketSlot, ImageFit } from './types';
import { state } from './state';
import { $, $opt, clamp, finite, toast, dialogOk, dialogCancel, downloadBlob, commitActiveInput, syncContextbarAdaptiveWidths } from './utils';
import { pickScreenHex } from './screen-picker';
import { applyUpdate, dismissUpdate } from './update';
import { getEl, sortedElements } from './model';
import { getAABB } from './geometry';
import { undo, redo, commit } from './history';
import { linkSelected, unlinkSelected } from './linked';
import { adjustZoom, resetView, fitToScreen, viewportRect } from './view';
import { setSelection, toggleSelectionLock, toggleCanvasLock } from './selection';
import { alignElements, distributeElements, layerAction, startRelLayer } from './layers';
import { performBoolean } from './boolean';
import { closeOcrModal, loadOcrFromSelectedImage, openOcrModal, startOcrRegionCapture, warmOcrEngine } from './ocr';
import { pageOperation, togglePageMenu } from './pages';
import { initNumberWheel } from './number-wheel';
import { addShape, toggleLock, duplicateSelected, centerOnCanvas, deleteSelected, resetPivot, resizeCanvasSize, setCanvasSizePx, updateGeo, updatePivotInput, toggleExportVisibility, convertSelectedToCurve } from './elements';
import { updateTextStyle, updateTextAlign, updateTextSizeMode } from './richtext';
import { exportConfig, exportProjectPackage, importConfig, resetToDefault } from './project';
import { showExportModal, doExport, exportBoundsFor, renderModelToCanvas, canvasToBlob, renderVectorPdf } from './exporter';
import { buildSVG, buildPDF } from './vector-export';
import { exportInkPadding, padExportBounds, rasterExportScale } from './export-bounds';
import { closeModal, cropConfirm, replaceImage, handleCropFile, setCropRatio } from './cropper';
import { placeImageFromFile, setPlaceImageMode } from './image-picker';
import type { PlaceImageMode } from './image-picker';
import { toggleTheme, toggleContrast, toggleHudMode, toggleSetting, toggleMeasureType, setGridSize } from './theme';
import type { MeasureKind } from './theme';
import { drawGuides } from './guides';
import { drawRulers } from './grid';
import { drawMeasure } from './measure';
import { setTool, toggleInspector, closeInspectorDrawer, toggleCard, switchTab, setInspectorFolded, bindMenus, togglePreview, isNarrowViewport } from './tools';
import { groupSelected, ungroupSelected, expandAllGroups, renameSelected, renderLayerList, expandGroupIds } from './layerlist';
import { flipSelected, startMirrorPending } from './mirror';
import { copyToClipboardSystem, pasteFromClipboardSystem } from './clipboard';
import { newProject, createVersion } from './projects';
import { eyedropper, addSwatch, bindColorField, useColor, applyStrokeColor, applyStrokeStyle, applyStrokeWidth, applyFillAlpha, applyShadowChange, applyShadowPolar, applyShadowXY, applyShadowPreset, applyStrokePaintMode, applyStrokeGradientGeometry, applyBlendMode, setStrokeAlign } from './swatches';
import { setLineStyle, setWavyDash, curveOp, clientToWorld, endInteraction, setInteractionCursor } from './interaction';
import { pinchViewport } from './touch';
import { updateElementColor, updateCanvasBg, toggleElBgMode, updateElementBackground, updateElementOpacity, updateLineStyle, setLineCapMode, toggleBgMode } from './styles';
import { updateCurveFill, updateCurveStroke, updateUI, updateTransparency, clearSelectedTransparency, invertSelectedTransparency } from './panel';
import { openBucketPicker, hideBucketHover, bucketEditsSelection, commitBucketPicker, previewBucketPicker, bindPaintPopoverControls, setBucketColor } from './bucket';
import { hideEyedropperHover, invalidateEyedropperCache } from './eyedropper';
import { bindStrokeAlignPreview } from './railstroke';
import { swapLineCapForSelection } from './linecap-ui';
import { toggleBoundaryGuide } from './alignguide';
import { addImage, handleImageUpload, updateImageFit, openSelectedImageCrop, restoreSelectedImageRatio, openSelectedImageQrScan } from './image';
import { saveSettings } from './db';
import { syncTransform, syncCanvasSize, syncElement, repairTextFit, renderAll } from './render';
import { bindShapeParamControls } from './shapepanel';
import { bindLightPanelControls } from './lightpanel';
import { isInputActive } from './shortcuts';
import { createComponentFromSelection, detachSelectedComponents } from './components';
import { showTextInventory, copyTextItem, copyAllProjectText, copySelectedProjectText, renderTextInventory, replaceProjectTextInModel, findQuery, textEntryElement } from './text-inventory';
import { syncBoundRimLights } from './lighting';
import { createZip } from './zip';
import type { ZipEntry } from './zip';
import { createClipMask, releaseClipMask } from './clip-actions';
import { openArrayModal, applyArrayDuplicate } from './array';
import { openDivideModal, applyDivideGuides } from './divide';
import {
    openQrModal, insertQr, insertQrScan, insertQrActive, switchQrTab, setQrGenKind, setQrGenStyle,
    setQrEngine, setQrLogoMode, setQrView, qrPickImage, qrPickCustomLogo, qrLoadSelectedImage,
    qrUseSample, qrAutoColor, qrSwitchToBlocks, downloadQrSvg, copyQrSvg, downloadQrPng,
    selectDetectedCode, qrRescan, qrUseFullImage
} from './qr';
import { openIconLibrary, insertLibraryIcon, renderIconLibrary } from './icon-library';
import {
    openTemplateLibrary, insertTemplate, setGalleryTab, setGalleryQuery, toggleGalleryFavorite, clearGalleryFavorites,
    selectGalleryTemplate, selectGalleryProduct, selectGallerySwatch,
    setGalleryMode, setGalleryScaleValue, setGalleryPlacement, setGalleryKind,
    setGalleryMatchCanvas, setGalleryGroupAfter, setGalleryQrText, importGalleryTemplate
} from './templates';
import { openFontManager, importCustomFont, removeCustomFont } from './fonts';
import { openPrintModal, doPrint, schedulePreview } from './print';

type ActionFn = (arg?: string, node?: HTMLElement, e?: Event) => void;

/** 批量导出倍率：1x/2x/3x 快捷按钮设置，按图层渲染时作为首选缩放 */
let exportScaleMult = 2;
const zipEnabled = (): boolean => !!$opt<HTMLInputElement>('exportZip')?.checked;

function applyExportScale(multiplier: number): void {
    if (!Number.isFinite(multiplier) || multiplier <= 0) return;
    exportScaleMult = clamp(Math.round(multiplier), 1, 8);
    const scope = $<HTMLSelectElement>('exportScope').value;
    if (scope !== 'batch') {
        const b = exportBoundsFor(scope);
        if (b) $<HTMLInputElement>('exportW').value = String(clamp(Math.round(b.w * exportScaleMult), 16, 16000));
    }
    updateExportSummary();
}

async function pickScreenColor(): Promise<void> {
    const picked = await pickScreenHex(() => {
        // 浏览器不支持原生屏幕吸管：降级为应用内放大镜像素吸管
        setTool('eyedropper');
        toast('当前浏览器不支持屏幕吸管，已切换为应用内吸管：点击画布取色，滚轮缩放 / 空格平移', 'success');
    });
    if (!picked) return;
    const { hex, copied } = picked;
    const slot = state.bucketSlot || 'fill';
    useColor(hex);
    // 只写入当前激活色槽，不破坏另一侧已设好的“无描边”或配色
    setBucketColor(slot, hex);
    setTool('bucket');
    toast(`已吸取 ${hex}（写入${slot === 'stroke' ? '描边' : '填充'}色槽）${copied ? '，色值已复制' : ''}`, 'success');
}

export const ACTIONS: Record<string, ActionFn> = {
    // 撤销/重做后画面已变，吸管取样缓存需要重建（取色时也会强制重渲染）
    undo: () => { undo(); invalidateEyedropperCache(); },
    redo: () => { redo(); invalidateEyedropperCache(); },
    zoom: arg => adjustZoom(Number(arg)),
    resetView: () => resetView(),
    fitToScreen: () => fitToScreen(),
    toggleCanvasLock: () => toggleCanvasLock(),
    align: arg => alignElements(arg!),
    distribute: arg => distributeElements(arg as 'h' | 'v'),
    boolean: (arg, _node, e) => performBoolean(arg === 'subtract' && (e as MouseEvent | undefined)?.altKey ? 'subtractBack' : arg!),
    openOcr: () => { void warmOcrEngine(); openOcrModal(); },
    closeOcr: () => closeOcrModal(),
    ocrFromSelected: () => { void warmOcrEngine(); void loadOcrFromSelectedImage(); },
    ocrRegion: () => { void warmOcrEngine(); startOcrRegionCapture(); },
    pageOp: arg => { void pageOperation(arg!); },
    pageMenuToggle: () => togglePageMenu(),
    addShape: arg => addShape(arg as ElementType),
    swapLineCap: () => swapLineCapForSelection(),
    addImage: () => addImage(),
    cropSelectedImage: () => openSelectedImageCrop(),
    restoreImageRatio: () => { void restoreSelectedImageRatio(); },
    scanSelectedImageQr: () => openSelectedImageQrScan(),
    toggleLock: () => toggleLock(),
    unlockOne: arg => {
        const el = getEl(arg || '');
        if (!el || !el.locked) return;
        el.locked = false;
        syncElement(el.id);
        updateUI(); commit();
        toast('已解除锁定', 'success');
    },
    toggleSelectionLock: () => toggleSelectionLock(),
    duplicateSelected: () => duplicateSelected(),
    centerOnCanvas: () => centerOnCanvas(),
    deleteSelected: () => deleteSelected(),
    textStyle: arg => updateTextStyle(arg!),
    setTextStyle: arg => {
        const raw = arg || '';
        const i = raw.indexOf('|');
        if (i > 0) updateTextStyle(raw.slice(0, i), raw.slice(i + 1));
    },
    textAlign: arg => updateTextAlign(arg as TextAlign),
    shadowPreset: arg => applyShadowPreset(arg || ''),
    strokeAlign: arg => setStrokeAlign(arg || 'center'),
    toggleBoundaryGuide: () => toggleBoundaryGuide(),
    clearTransparency: () => clearSelectedTransparency(),
    invertTransparency: () => invertSelectedTransparency(),
    layer: arg => layerAction(arg!),
    relLayer: arg => startRelLayer(arg as 'under' | 'above'),
    exportConfig: () => { void exportConfig(); },
    exportPackage: () => { void exportProjectPackage('cstudio'); },
    exportPackageZip: () => { void exportProjectPackage('zip'); },
    importConfig: () => importConfig(),
    showExportModal: () => showExportModal(),
    doExport: () => { void doExport(); },
    showPrintModal: () => openPrintModal(),
    doPrint: () => { void doPrint(); },
    resetToDefault: () => { void resetToDefault(); },
    closeModal: arg => closeModal(arg!),
    cropConfirm: () => cropConfirm(),
    cropRatio: arg => setCropRatio(arg || 'free'),
    replaceImage: () => replaceImage(),
    placeImageLocalFile: () => { $<HTMLInputElement>('placeImageFileInput').click(); },
    dialogOk: () => dialogOk(),
    dialogCancel: () => dialogCancel(),
    // ---- V12 新增动作 ----
    toggleTheme: () => toggleTheme(),
    toggleContrast: () => toggleContrast(),
    toggleHudMode: () => { toggleHudMode(); drawMeasure(); },
    togglePreview: () => togglePreview(),
    toggleGrid: () => toggleSetting('grid', '网格'),
    setGridSize: arg => setGridSize(Number(arg) || 20),
    toggleRulers: () => toggleSetting('rulers', '标尺'),
    toggleGuideLines: () => { toggleSetting('guideLines', '辅助线'); drawGuides(); drawMeasure(); },
    toggleSnap: () => toggleSetting('snap', '智能捕捉'),
    toggleGuides: () => toggleSetting('guides', '尺寸标注'),
    toggleMeasure: arg => toggleMeasureType((arg || 'size') as MeasureKind),
    toggleInspector: () => toggleInspector(),
    closeInspector: () => closeInspectorDrawer(),
    setTool: arg => setTool(arg as ToolName),
    groupSelected: () => groupSelected(),
    ungroupSelected: () => ungroupSelected(),
    flipHorizontal: () => flipSelected('x'),
    flipVertical: () => flipSelected('y'),
    mirrorAxis: () => startMirrorPending(false),
    mirrorAxisCopy: () => startMirrorPending(true),
    linkSelected: () => { linkSelected(); updateUI(); commit(); },
    unlinkSelected: () => { unlinkSelected(); updateUI(); commit(); },
    createComponent: () => { void createComponentFromSelection(); },
    detachComponent: () => { void detachSelectedComponents(); },
    expandAllGroups: () => expandAllGroups(),
    renameSelected: () => { void renameSelected(); },
    selectAll: () => setSelection(expandGroupIds(state.model.elements.map(e => e.id))),
    copyClipboard: () => { void copyToClipboardSystem(); },
    pasteClipboard: () => { void pasteFromClipboardSystem(); },
    pasteInPlace: () => { void pasteFromClipboardSystem(true); },
    exportScale: arg => applyExportScale(Number(arg)),
    newProject: () => { void newProject(); },
    createVersion: () => { void createVersion(); },
    storageGc: () => { void import('./storage-ui').then(m => m.handleStorageGc()); },
    storageCleanDup: () => { void import('./storage-ui').then(m => m.handleCleanDuplicateProjects()); },
    storageClearPoster: () => { void import('./storage-ui').then(m => m.handleClearPoster()); },
    storageClearOcr: arg => { void import('./storage-ui').then(m => m.handleClearOcr(arg || '')); },
    storagePersist: () => { void import('./storage-ui').then(m => m.handleStoragePersist()); },
    storageRefresh: () => { void import('./storage-ui').then(m => m.renderStorageUsage()); },
    showShortcuts: () => showShortcuts(),
    hkSetProfile: arg => setHotkeyProfile(arg as 'photoshop' | 'illustrator'),
    hkRecord: arg => startHotkeyRecord(arg || ''),
    hkResetOne: arg => resetHotkeyOne(arg || ''),
    hkResetAll: () => resetHotkeyAll(),
    showTextInventory: () => showTextInventory(),
    copyTextItem: arg => { void copyTextItem(Number(arg)); },
    copyAllProjectText: () => { void copyAllProjectText(); },
    copySelectedProjectText: () => { void copySelectedProjectText(); },
    locateTextItem: async arg => {
        const el = await textEntryElement(Number(arg));
        if (!el) return;
        closeModal('textInventoryModal');
        setSelection([el.id]);
        const box = getAABB(el);
        const vr = viewportRect();
        // 保持当前缩放，平移视口使目标文字居中
        state.pan.x = vr.width / 2 - box.cx * state.zoom;
        state.pan.y = vr.height / 2 - box.cy * state.zoom;
        syncTransform();
        drawGuides();
        drawMeasure();
    },
    findProjectText: () => renderTextInventory(),
    replaceProjectText: () => {
        const find = findQuery();
        if (!find) { toast('请输入要查找的文字', 'error'); return; }
        const replacement = $opt<HTMLInputElement>('textReplaceInput')?.value || '';
        const touched = replaceProjectTextInModel(find, replacement);
        if (!touched.length) { toast('没有找到匹配的文字', 'error'); return; }
        repairTextFit(touched);
        // 文本框尺寸变化后刷新绑定在文字上的轮廓逆光（含非当前页数据，切过去即已是新位置）
        const touchedIds = new Set(touched.map(e => e.id));
        syncBoundRimLights(touched.map(e => e.id));
        (state.model.pages || []).forEach(page => {
            if (page.id === state.model.activePageId) return;
            const changedInPage = page.elements.filter(e => touchedIds.has(e.id)).map(e => e.id);
            if (changedInPage.length) syncBoundRimLights(changedInPage, page.elements);
        });
        renderAll(); updateUI(); commit();
        renderTextInventory();
        toast(`已在 ${touched.length} 个文本框中替换「${find}」`, 'success');
    },
    applyUpdate: () => { void applyUpdate(); },
    dismissUpdate: () => dismissUpdate(),
    showAbout: () => showAbout(),
    runSelfTest: () => { void import('./selftest').then(m => m.runSelfTest()); },
    eyedropper: () => { void eyedropper(); },
    pickScreenColor: () => { void pickScreenColor(); },
    addSwatch: () => addSwatch(),
    toggleCard: arg => toggleCard(arg!),
    setLineStyle: arg => setLineStyle(arg!),
    setLineCapMode: arg => setLineCapMode(arg!),
    setWavyDash: arg => setWavyDash(arg!),
    curveOp: arg => curveOp(arg!),
    resetPivot: () => resetPivot(),
    convertToCurve: () => convertSelectedToCurve(),
    createClipMask: () => { void createClipMask(); },
    releaseClipMask: () => { void releaseClipMask(); },
    openArray: () => openArrayModal(),
    applyArray: () => applyArrayDuplicate(),
    openDivide: () => openDivideModal(),
    applyDivideGuides: () => applyDivideGuides(),
    openQr: () => openQrModal(),
    insertQr: () => { void insertQr(); },
    insertQrScan: () => { void insertQrScan(); },
    qrInsertActive: () => { void insertQrActive(); },
    switchQrTab: arg => switchQrTab(arg || 'gen'),
    setQrGenKind: arg => setQrGenKind(arg || 'qr'),
    setQrGenStyle: arg => setQrGenStyle(arg || 'blocks'),
    setQrEngine: arg => setQrEngine(arg || 'auto'),
    setQrLogoMode: arg => setQrLogoMode(arg || 'original'),
    setQrView: arg => setQrView(arg || 'vector'),
    qrPickImage: () => qrPickImage(),
    qrPickCustomLogo: () => qrPickCustomLogo(),
    qrLoadSelected: () => { void qrLoadSelectedImage(); },
    qrUseSample: arg => qrUseSample(arg || 'classic'),
    qrAutoColor: () => qrAutoColor(),
    qrSwitchToBlocks: () => qrSwitchToBlocks(),
    qrDownloadSvg: () => downloadQrSvg(),
    qrCopySvg: () => { void copyQrSvg(); },
    qrDownloadPng: () => downloadQrPng(),
    qrSelectDetected: arg => selectDetectedCode(Number(arg)),
    qrRescan: () => qrRescan(),
    qrUseFullImage: () => qrUseFullImage(),
    openIconLibrary: () => openIconLibrary(),
    insertLibraryIcon: arg => { void insertLibraryIcon(arg || ''); },
    openTemplateLibrary: () => openTemplateLibrary(),
    toggleDimContinuous: () => {
        state.settings.dimContinuous = !state.settings.dimContinuous;
        saveSettings();
        const btn = document.getElementById('btnDimContinuous');
        if (btn) btn.setAttribute('aria-pressed', String(state.settings.dimContinuous));
        const chk = document.getElementById('dimContinuousChk') as HTMLInputElement | null;
        if (chk) chk.checked = state.settings.dimContinuous;
        toast(state.settings.dimContinuous ? '连续标注模式已开启' : '连续标注模式已关闭', 'success');
    },
    insertTemplate: () => insertTemplate(),
    tplGalleryTab: arg => setGalleryTab((arg || 'all') as Parameters<typeof setGalleryTab>[0]),
    tplGalleryFav: arg => toggleGalleryFavorite(arg || ''),
    tplGalleryClearFav: () => clearGalleryFavorites(),
    tplGallerySelect: arg => selectGalleryTemplate(arg || ''),
    tplGalleryProduct: arg => selectGalleryProduct(Number(arg) || 0),
    tplGallerySwatch: arg => selectGallerySwatch(Number(arg) || 0),
    tplGalleryMode: arg => {
        const [mode, preset, idx] = (arg || '').split('|');
        setGalleryMode(mode as Parameters<typeof setGalleryMode>[0], preset ? Number(preset) : undefined, idx === undefined ? undefined : Number(idx));
    },
    tplGalleryPlacement: arg => setGalleryPlacement(arg as Parameters<typeof setGalleryPlacement>[0]),
    tplGalleryKind: arg => setGalleryKind(arg as 'editable' | 'image'),
    tplGalleryImport: () => { void importGalleryTemplate(); },
    openFontManager: () => openFontManager(),
    pickFontFile: () => $<HTMLInputElement>('fontFileInput').click(),
    removeCustomFont: arg => { void removeCustomFont(arg || ''); }
};

export async function batchExport(name: string, format: string, transparent: boolean, quality: number): Promise<void> {
    if (typeof document.fonts !== 'undefined' && document.fonts.ready) await document.fonts.ready;
    const list = sortedElements().filter(e => e.exportVisible && e.visible);
    if (!list.length) { toast('画布上没有可导出的元素', 'error'); return; }
    repairTextFit(list);
    const zipMode = zipEnabled();
    const entries: ZipEntry[] = [];
    const emit = async (filename: string, blob: Blob): Promise<void> => {
        if (zipMode) entries.push({ name: filename, data: new Uint8Array(await blob.arrayBuffer()) });
        else downloadBlob(blob, filename);
    };
    toast(zipMode ? `开始批量导出 ${list.length} 个图层（ZIP 打包）…` : `开始批量导出 ${list.length} 个图层…`, 'success');
    let failed = 0;
    for (let i = 0; i < list.length; i++) {
        const el = list[i];
        const base = `${name}_${i + 1}_${(el.name || el.type).replace(/[\\/:*?"<>|]/g, '_')}`;
        try {
            const bounds = padExportBounds(getAABB(el), exportInkPadding(el));
            if (format === 'svg') {
                const svg = buildSVG({ bounds, elements: [el], transparent });
                await emit(`${base}.svg`, new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
            } else if (format === 'pdf' && ($opt<HTMLSelectElement>('exportPdfTextMode')?.value || 'text') !== 'image') {
                const mode = $opt<HTMLSelectElement>('exportPdfTextMode')?.value === 'outline' ? 'outline' : 'text';
                const { blob } = await renderVectorPdf([{ bounds, elements: [el], background: null }], { textMode: mode, title: base });
                await emit(`${base}.pdf`, blob);
            } else {
                const c = await renderModelToCanvas(rasterExportScale(bounds, exportScaleMult), {
                    transparent: transparent && format !== 'jpeg' && format !== 'pdf',
                    opaqueBackground: (format === 'jpeg' || format === 'pdf') ? '#ffffff' : null, bounds, elements: [el]
                });
                if (format === 'pdf') {
                    await emit(`${base}.pdf`, buildPDF(c.toDataURL('image/jpeg', quality), c.width, c.height));
                } else {
                    const mime = format === 'jpeg' ? 'image/jpeg' : format === 'webp' ? 'image/webp' : 'image/png';
                    let blob = await canvasToBlob(c, mime, quality);
                    let extension = format === 'jpeg' ? 'jpg' : format;
                    if (mime === 'image/webp' && blob.type !== 'image/webp') {
                        blob = await canvasToBlob(c, 'image/png');
                        extension = 'png';
                    }
                    await emit(`${base}.${extension}`, blob);
                }
            }
        } catch (err) {
            failed++;
            console.warn('批量导出单项失败', (err as Error).message);
        }
        // 逐个下载需留间隔避免浏览器拦截多文件；ZIP 模式只让出主线程
        await new Promise(r => setTimeout(r, zipMode ? 0 : 260));
    }
    if (zipMode && entries.length) {
        try {
            const zipBytes = new Uint8Array(createZip(entries));
            downloadBlob(new Blob([zipBytes], { type: 'application/zip' }), `${name}.zip`);
        } catch (err) {
            toast('打包 ZIP 失败：' + (err as Error).message, 'error');
            return;
        }
    }
    if (failed) toast(`批量导出结束：成功 ${list.length - failed} 个，失败 ${failed} 个`, 'error');
    else {
        toast(zipMode ? `批量导出完成，已打包 ${entries.length} 个文件` : `批量导出完成，共 ${list.length} 个文件`, 'success');
        $('exportModal').style.display = 'none';
    }
}
export function updateExportSummary(): void {
    const s = $('exportSummary'), hint = $opt('exportHint');
    const fmt = $<HTMLSelectElement>('exportFormat').value;
    let scope = $<HTMLSelectElement>('exportScope').value;
    const b = exportBoundsFor(scope);
    const fmtLabel = ({ png: 'PNG', jpeg: 'JPEG', webp: 'WebP', svg: 'SVG', pdf: 'PDF' } as Record<string, string>)[fmt] || fmt;
    const documentOption = $<HTMLOptionElement>('exportScope').querySelector<HTMLOptionElement>('option[value="document"]');
    if(documentOption) documentOption.disabled = fmt !== 'pdf';
    if(fmt!=='pdf'&&scope==='document') { $<HTMLSelectElement>('exportScope').value='canvas'; scope='canvas'; }
    const scopeLabel = ({ canvas: '整个画布', selection: '仅选中元素', batch: '按图层批量', document: `全部 ${state.model.pages?.length || 1} 个页面` } as Record<string, string>)[scope];
    const pdfMode = $opt<HTMLSelectElement>('exportPdfTextMode')?.value || 'text';
    const pdfModeRow = $opt('exportPdfModeRow');
    if (pdfModeRow) pdfModeRow.style.display = (fmt === 'pdf' && scope !== 'batch') ? 'flex' : 'none';
    const pdfModeLabel = pdfMode === 'outline' ? '纯矢量轮廓（文字转曲）' : pdfMode === 'image' ? '高清图像' : '矢量文字（可复制）';
    if (scope === 'document' && fmt==='pdf') {
        s.textContent=`将导出 PDF · ${scopeLabel} · 每页按页面尺寸输出${pdfMode === 'image' ? '' : ` · ${pdfModeLabel}`}`;
    } else if (scope === 'batch') {
        s.textContent = `将按图层批量导出 ${fmtLabel}${zipEnabled() ? '（ZIP 打包）' : ''} · 每图层 ${exportScaleMult}x`;
    } else {
        s.textContent = b ? `将导出 ${fmtLabel} · ${scopeLabel} · 内容尺寸 ${Math.round(b.w)}×${Math.round(b.h)}${fmt === 'pdf' && pdfMode !== 'image' ? ` · ${pdfModeLabel}` : ''}` : '请先选中要导出的元素';
    }
    if (hint) hint.textContent = scope === 'batch'
        ? (zipEnabled() ? '所有图层将打包为一个 ZIP 下载' : '未打包时将依次下载多个文件，请允许浏览器多文件下载')
        : '';
    const zipRow = $opt('exportZipRow');
    if (zipRow) zipRow.style.display = scope === 'batch' ? 'flex' : 'none';
    const qRow = $opt('exportQualityRow');
    if (qRow) qRow.style.display = (fmt === 'jpeg' || fmt === 'webp' || fmt === 'pdf') ? 'flex' : 'none';
    $<HTMLInputElement>('exportTransparent').disabled = (fmt === 'jpeg' || fmt === 'pdf');
    const wInput = $<HTMLInputElement>('exportW');
    if (fmt === 'svg') { wInput.disabled = true; s.textContent += '（矢量，宽度固定为内容尺寸）'; }
    else if (fmt === 'pdf' && pdfMode !== 'image' && scope !== 'batch') { wInput.disabled = true; s.textContent += '（矢量页面按内容尺寸 1:1 输出，宽度不生效）'; }
    else if (scope === 'batch') { wInput.disabled = true; }
    else wInput.disabled = false;
}

/** 动态填充分组尺寸预设，避免 HTML 与预设数据双份维护 */
export function initCanvasPresetOptions(): void {
    const select = $<HTMLSelectElement>('canvasPreset');
    select.textContent = '';
    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = '预设尺寸';
    select.appendChild(placeholder);
    CANVAS_PRESET_GROUPS.forEach(group => {
        const og = document.createElement('optgroup');
        og.label = group.label;
        group.items.forEach(item => {
            const option = document.createElement('option');
            option.value = canvasPresetValue(item);
            option.textContent = canvasPresetOptionLabel(item);
            option.title = `${Number(item.w.toFixed(2))} × ${Number(item.h.toFixed(2))} px`;
            og.appendChild(option);
        });
        select.appendChild(og);
    });
    // 初始化后按当前画布尺寸选中匹配规格，并完成一次宽度自适应
    syncCanvasSize();
}

function syncMoveStepUnitControl(unit: LengthUnit): void {
    const input = $<HTMLInputElement>('moveStep');
    const limits = moveStepInputLimits(unit);
    input.min = limits.min; input.max = limits.max; input.step = limits.step;
    const label = LENGTH_UNIT_OPTIONS.find(u => u.value === unit)?.label || unit;
    input.title = `方向键移动步长（单位：${label}；1 ${unit} = ${Number(lengthToPx(1, unit).toFixed(3))} px，按 96dpi 换算）`;
}

export function bindDelegates(): void {
    initNumberWheel();
    initCanvasPresetOptions();
    document.addEventListener('click', e => {
        const node = (e.target as Element).closest<HTMLElement>('[data-act]');
        if (!node) return;
        const fn = ACTIONS[node.dataset.act || ''];
        if (!fn) return;
        if ((node as HTMLButtonElement).disabled) return;
        e.preventDefault();
        fn(node.dataset.arg, node, e);
    });
    // 防失焦：颜色输入与 B/I/U/对齐按钮在按下时不抢焦点
    document.addEventListener('mousedown', e => {
        if ((e.target as Element).closest('[data-keepfocus]')) e.preventDefault();
    });
    document.addEventListener('keydown', e => {
        if (e.key !== 'Enter') return;
        const t = e.target as HTMLInputElement | null;
        if (t && t.tagName === 'INPUT' && t.type === 'number' && !t.closest('.modal')) {
            e.preventDefault();
            commitActiveInput();
        }
    });

    const handlers: Record<string, () => void> = {
        canvasW: () => resizeCanvasSize('w'),
        canvasH: () => resizeCanvasSize('h'),
        canvasPreset: () => {
            const select = $<HTMLSelectElement>('canvasPreset');
            const chosenValue = select.value;
            const m = /^(\d+(?:\.\d+)?)x(\d+(?:\.\d+)?)$/.exec(chosenValue);
            if (!m) return;
            // 预设表使用毫米精确换算值，直接写入模型后按当前显示单位刷新；下拉框保留所选规格
            setCanvasSizePx(Number(m[1]), Number(m[2]));
            select.value = chosenValue;
            state.canvasRatio = state.model.canvas.w / Math.max(1, state.model.canvas.h);
            fitToScreen();
            syncContextbarAdaptiveWidths();
        },
        moveStep: () => {
            const input = $<HTMLInputElement>('moveStep');
            state.moveStep = moveStepPxFromInput(input.value, state.moveStepUnit);
            syncContextbarAdaptiveWidths();
        },
        moveStepUnit: () => {
            const select = $<HTMLSelectElement>('moveStepUnit');
            if (!isLengthUnit(select.value)) return;
            // 切换单位时保留实际物理位移（例如 1cm → 10mm），内部始终以 px 执行
            state.moveStepUnit = select.value;
            syncMoveStepUnitControl(select.value);
            $<HTMLInputElement>('moveStep').value = formatMoveStepInput(state.moveStep, select.value);
            // 同步刷新画布宽高输入框、标尺、尺寸/边距/间距标注与辅助线浮控
            syncCanvasSize();
            drawRulers();
            drawGuides();
            drawMeasure();
        },
        geoX: () => updateGeo('x'),
        geoY: () => updateGeo('y'),
        geoW: () => updateGeo('w'),
        geoH: () => updateGeo('h'),
        geoR: () => updateGeo('r'),
        pivotXInput: () => updatePivotInput('x'),
        pivotYInput: () => updatePivotInput('y'),
        chkExportVisible: () => toggleExportVisibility(),
        elBgType: () => toggleElBgMode(),
        elColorInput: () => updateElementColor(),
        elGradAngle: () => updateElementBackground('slider'),
        elGradAngleInput: () => updateElementBackground('number'),
        elGradPosX: () => updateElementBackground(),
        elGradPosY: () => updateElementBackground(),
        opacityInput: () => updateElementOpacity(),
        transparencyMode: () => updateTransparency('mode'),
        transparencyStart: () => updateTransparency('start'),
        transparencyEnd: () => updateTransparency('end'),
        transparencyStep: () => updateTransparency('step'),
        transparencyStepRange: () => {
            $<HTMLInputElement>('transparencyStep').value = $<HTMLInputElement>('transparencyStepRange').value;
            updateTransparency('step');
        },
        transparencyAngle: () => {
            $<HTMLInputElement>('transparencyAngleNum').value = $<HTMLInputElement>('transparencyAngle').value;
            updateTransparency('angle');
        },
        transparencyAngleNum: () => {
            $<HTMLInputElement>('transparencyAngle').value = $<HTMLInputElement>('transparencyAngleNum').value;
            updateTransparency('angle');
        },
        transparencyPosX: () => updateTransparency('posX'),
        transparencyPosY: () => updateTransparency('posY'),
        transparencyStartAlphaRange: () => {
            $<HTMLInputElement>('transparencyStartAlpha').value = $<HTMLInputElement>('transparencyStartAlphaRange').value;
            updateTransparency('startAlpha');
        },
        transparencyStartAlpha: () => {
            $<HTMLInputElement>('transparencyStartAlphaRange').value = $<HTMLInputElement>('transparencyStartAlpha').value;
            updateTransparency('startAlpha');
        },
        transparencyEndAlphaRange: () => {
            $<HTMLInputElement>('transparencyEndAlpha').value = $<HTMLInputElement>('transparencyEndAlphaRange').value;
            updateTransparency('endAlpha');
        },
        transparencyEndAlpha: () => {
            $<HTMLInputElement>('transparencyEndAlphaRange').value = $<HTMLInputElement>('transparencyEndAlpha').value;
            updateTransparency('endAlpha');
        },
        curveCornerRadiusRange: () => {
            $<HTMLInputElement>('curveCornerRadius').value = $<HTMLInputElement>('curveCornerRadiusRange').value;
            curveOp('corner-radius');
        },
        curveCornerRadius: () => {
            $<HTMLInputElement>('curveCornerRadiusRange').value = $<HTMLInputElement>('curveCornerRadius').value;
            curveOp('corner-radius');
        },
        imageFitSelect: () => updateImageFit($<HTMLSelectElement>('imageFitSelect').value as ImageFit),
        lineWidthRange: () => updateLineStyle('slider'),
        lineWidthInput: () => updateLineStyle('number'),
        wavyAmpRange: () => updateLineStyle('wavySlider'),
        wavyAmpInput: () => updateLineStyle('wavyNumber'),
        wavyFreqRange: () => updateLineStyle('wavyFreqSlider'),
        wavyFreqInput: () => updateLineStyle('wavyFreqNumber'),
        fontFamilyInput: () => updateTextStyle('font'),
        fontWeightInput: () => updateTextStyle('weight'),
        textSizeMode: () => updateTextSizeMode(),
        fontSizeInput: () => updateTextStyle('size'),
        lineHeightInput: () => updateTextStyle('lineHeight'),
        lineSpacingInput: () => updateTextStyle('lineSpacing'),
        letterSpacingInput: () => updateTextStyle('spacing'),
        paraSpacingInput: () => updateTextStyle('paraSpacing'),
        textIndentInput: () => updateTextStyle('indent'),
        // V12 新增控件（各组局部更新，避免改投影/混合模式覆写描边）
        strokeColor: () => applyStrokeColor(),
        strokeWidth: () => applyStrokeWidth('slider'),
        strokeWidthInput: () => applyStrokeWidth('number'),
        strokeStyle: () => applyStrokeStyle(),
        strokePaintMode: () => applyStrokePaintMode(),
        strokeGradAngle: () => applyStrokeGradientGeometry('slider'),
        strokeGradAngleNum: () => applyStrokeGradientGeometry('number'),
        strokeGradPosX: () => applyStrokeGradientGeometry('pos'),
        strokeGradPosY: () => applyStrokeGradientGeometry('pos'),
        blendMode: () => applyBlendMode(),
        shadowEnabled: () => applyShadowChange(),
        shadowType: () => applyShadowChange(),
        shadowColor: () => applyShadowChange(),
        shadowX: () => applyShadowXY(),
        shadowY: () => applyShadowXY(),
        shadowAngle: () => applyShadowPolar(),
        shadowDistance: () => applyShadowPolar(),
        shadowBlur: () => applyShadowChange(),
        shadowOpacity: () => applyShadowChange(),
        elAlphaInput: () => applyFillAlpha(),
        curveFillEnabled: () => updateCurveFill(),
        curveFillMode: () => updateCurveFill(),
        curveFillColor: () => updateCurveFill(),
        curveFillAngle: () => updateCurveFill(),
        curveFillPosX: () => updateCurveFill(),
        curveFillPosY: () => updateCurveFill(),
        curveFillAlpha: () => updateCurveFill(),
        curveStrokeEnabled: () => updateCurveStroke(),
        curveStrokeColor: () => updateCurveStroke(),
        curveStrokePaintMode: () => updateCurveStroke(),
        curveStrokeGradAngle: () => {
            $<HTMLInputElement>('curveStrokeGradAngleNum').value = $<HTMLInputElement>('curveStrokeGradAngle').value;
            updateCurveStroke();
        },
        curveStrokeGradAngleNum: () => {
            $<HTMLInputElement>('curveStrokeGradAngle').value = $<HTMLInputElement>('curveStrokeGradAngleNum').value;
            updateCurveStroke();
        },
        curveStrokeGradPosX: () => updateCurveStroke(),
        curveStrokeGradPosY: () => updateCurveStroke(),
        exportFormat: () => updateExportSummary(),
        exportPdfTextMode: () => updateExportSummary(),
        printRange: () => schedulePreview(),
        printPaper: () => schedulePreview(),
        printOrientation: () => schedulePreview(),
        printFit: () => schedulePreview(),
        printNup: () => schedulePreview(),
        printMargin: () => schedulePreview(),
        printCropMarks: () => schedulePreview(),
        printBackground: () => schedulePreview(),
        printGrayscale: () => schedulePreview(),
        exportScope: () => updateExportSummary(),
        exportQuality: () => { $('exportQualityVal').textContent = $<HTMLInputElement>('exportQuality').value; updateExportSummary(); },
        exportTransparent: () => updateExportSummary(),
        exportW: () => updateExportSummary(),
        exportZip: () => updateExportSummary(),
        textFindInput: () => renderTextInventory(),
        alignBase: () => { state.alignBase = $<HTMLSelectElement>('alignBase').value as 'selection' | 'canvas'; state.settings.alignBase = state.alignBase; saveSettings(); },
        bgType: () => toggleBgMode(),
        bgColorPicker: () => updateCanvasBg(),
        gradStart: () => updateCanvasBg(),
        gradEnd: () => updateCanvasBg(),
        gradAngle: () => updateCanvasBg('slider'),
        gradAngleInput: () => updateCanvasBg('number'),
        gradPosX: () => updateCanvasBg(),
        gradPosY: () => updateCanvasBg()
    };
    // 按控件类型分配：select/checkbox 只走 change，其余只走 input，避免双触发
    const dispatch = (e: Event, allow: boolean): void => {
        const t = e.target as HTMLInputElement | null;
        if (!t || !t.id) return;
        const isChoice = t.tagName === 'SELECT' || t.type === 'checkbox';
        if (isChoice !== allow) return;
        const fn = handlers[t.id];
        if (fn) fn();
    };
    document.addEventListener('input', e => dispatch(e, false));
    document.addEventListener('change', e => dispatch(e, true));

    ([['bucketFillSlot', 'fill'], ['bucketStrokeSlot', 'stroke']] as [string, BucketSlot][]).forEach(([id, slot]) => {
        const n = $opt(id);
        if (n) n.addEventListener('click', e => { e.stopPropagation(); openBucketPicker(slot, bucketEditsSelection(), n); });
    });
    const bucketColorInput = $opt<HTMLInputElement>('bucketColorInput');
    if (bucketColorInput) {
        // 拖动取色器时实时预览；确认（change）后才写入撤销历史并提示
        bucketColorInput.addEventListener('input', () => previewBucketPicker(bucketColorInput.value));
        bucketColorInput.addEventListener('change', () => commitBucketPicker(bucketColorInput.value));
    }
    bindPaintPopoverControls();
    bindStrokeAlignPreview();
    document.addEventListener('mouseleave', () => {
        if (state.tool === 'bucket') hideBucketHover();
        if (state.tool === 'eyedropper') hideEyedropperHover();
    });

    $('imageInput').addEventListener('change', e => { void handleImageUpload(e.target as HTMLInputElement); });
    $('cropFileInput').addEventListener('change', e => { void handleCropFile(e.target as HTMLInputElement); });
    $('placeImageFileInput').addEventListener('change', e => { void placeImageFromFile(e.target as HTMLInputElement); });
    $('placeImageModeSeg').addEventListener('click', e => {
        const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-place-mode]');
        if (btn && btn.dataset.placeMode) setPlaceImageMode(btn.dataset.placeMode as PlaceImageMode);
    });
    $('fontFileInput').addEventListener('change', e => {
        const input = e.target as HTMLInputElement;
        const file = input.files && input.files[0];
        input.value = '';
        if (file) void importCustomFont(file);
    });
    $('appDialogInput').addEventListener('keydown', e => {
        if (e.key === 'Enter') { e.preventDefault(); dialogOk(); }
    });
    ['cropModal', 'placeImageModal', 'exportModal', 'printModal', 'appDialog', 'shortcutsModal', 'selftestModal', 'aboutModal', 'textInventoryModal',
        'arrayModal', 'divideModal', 'qrModal', 'iconLibraryModal', 'templateLibraryModal', 'fontManagerModal', 'ocrModal'].forEach(id => {
        $(id).addEventListener('pointerdown', e => {
            if ((e.target as Element).id === id) {
                if (id === 'appDialog') dialogCancel();
                else if (id === 'ocrModal') closeOcrModal();
                else closeModal(id);
            }
        });
    });

    // 标签页切换（折叠卡片由 ACTIONS.toggleCard 统一处理，避免双重触发）
    document.querySelectorAll<HTMLElement>('.inspector-tabs .tab').forEach(t => {
        t.addEventListener('click', () => {
            const name = t.dataset.tab;
            // 窄屏抽屉：点击标签只切换，不折叠；宽屏保持「点击当前标签收起/展开」习惯
            if (isNarrowViewport()) {
                state.settings.inspectorFolded = false;
                switchTab(name as TabName);
                return;
            }
            if (state.activeTab === name) { setInspectorFolded(!state.settings.inspectorFolded); return; }
            setInspectorFolded(false);
            switchTab(name as TabName);
        });
    });
    $('btnInspectorFold').addEventListener('click', () => setInspectorFolded(!state.settings.inspectorFolded));
    // 图层搜索
    $('layerSearch').addEventListener('input', () => renderLayerList());
    $('layerTypeFilter').addEventListener('change', () => renderLayerList());
    $('iconSearchInput').addEventListener('input', () => renderIconLibrary());
    // 模板工作台输入控件
    $('tplSearchInput').addEventListener('input', () => setGalleryQuery($<HTMLInputElement>('tplSearchInput').value));
    $('tplScaleValue').addEventListener('input', () => setGalleryScaleValue(finite($<HTMLInputElement>('tplScaleValue').value, 50)));
    $('tplScaleRange').addEventListener('input', () => setGalleryScaleValue(finite($<HTMLInputElement>('tplScaleRange').value, 50), true));
    $('tplMatchCanvas').addEventListener('change', () => setGalleryMatchCanvas($<HTMLInputElement>('tplMatchCanvas').checked));
    $('tplGroupAfter').addEventListener('change', () => setGalleryGroupAfter($<HTMLInputElement>('tplGroupAfter').checked));
    $('tplQrInput').addEventListener('input', () => setGalleryQrText($<HTMLInputElement>('tplQrInput').value));
    // 统一颜色域：色块 + 6 位 Hex 输入 + 屏幕/放大镜吸管回退
    bindColorField('elColorInput', 'elColorHex', () => updateElementColor(), v => useColor(v));
    bindColorField('curveFillColor', 'curveFillHex', () => updateCurveFill(), v => useColor(v));
    bindColorField('curveStrokeColor', 'curveStrokeHex', () => updateCurveStroke(), v => useColor(v));
    bindColorField('strokeColor', 'strokeColorHex', () => applyStrokeColor(), v => useColor(v));
    bindColorField('shadowColor', 'shadowColorHex', () => applyShadowChange(), v => useColor(v));
    bindColorField('bgColorPicker', 'bgColorHex', () => updateCanvasBg());
    // 自定义色板与工具
    $('projectChip').addEventListener('click', () => { setInspectorFolded(false); switchTab('projects'); });
    // 视口坐标跟踪
    $('viewport').addEventListener('pointermove', e => {
        if (isInputActive()) return;
        const w = clientToWorld(e.clientX, e.clientY);
        $('statusCoord').textContent = `X ${Math.round(w.x)} · Y ${Math.round(w.y)}`;
    });
    // 菜单触发器（阻止冒泡，避免被全局 click 关闭）
    bindMenus();
    bindShapeParamControls();
    bindLightPanelControls();
}

/* -------------------- 触屏与可访问性 -------------------- */
export function bindTouch(): void {
    const vp = $('viewport');
    vp.addEventListener('pointerdown', e => {
        if (e.pointerType !== 'touch') return;
        state.touchPoints.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (state.touchPoints.size >= 2) {
            if (!state.pinch && state.touchPoints.size === 2) {
                const [a, b] = Array.from(state.touchPoints.values());
                state.pinch = { dist: Math.hypot(a.x - b.x, a.y - b.y), zoom: state.zoom,
                    cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, panX: state.pan.x, panY: state.pan.y };
            }
            const it = state.interaction;
            if (it && (it.kind === 'textcreate' || it.kind === 'box')) {
                $('selectionBox').style.display = 'none';
                state.boxCache = null;
                state.interaction = null;
                setInteractionCursor(null);
            } else if (it && it.kind !== 'crop') endInteraction();
            vp.classList.remove('panning');
            e.preventDefault();
            e.stopImmediatePropagation();
        }
    });
    vp.addEventListener('pointermove', e => {
        if (e.pointerType !== 'touch' || !state.touchPoints.has(e.pointerId)) return;
        state.touchPoints.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (state.touchPoints.size >= 2 && state.pinch) {
            const [a, b] = Array.from(state.touchPoints.values());
            const dist = Math.hypot(a.x - b.x, a.y - b.y);
            const cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
            const next = pinchViewport(state.pinch, dist, cx, cy, MIN_ZOOM, MAX_ZOOM);
            state.pan.x = next.panX; state.pan.y = next.panY;
            state.zoom = next.zoom; syncTransform();
            e.preventDefault();
            e.stopImmediatePropagation();
        }
    });
    const end = (e: PointerEvent): void => {
        const wasPinching = !!state.pinch;
        state.touchPoints.delete(e.pointerId);
        if (state.touchPoints.size < 2) state.pinch = null;
        if (wasPinching) e.stopImmediatePropagation();
    };
    vp.addEventListener('pointerup', end);
    vp.addEventListener('pointercancel', end);
}
export function bindAccessibility(): void {
    document.querySelectorAll<HTMLElement>('.icon-btn, .action-btn, .rail-btn, .toggle-btn, .tab').forEach(b => {
        if (!b.getAttribute('aria-label') && !b.getAttribute('title') && (b.textContent || '').trim() === '') {
            b.setAttribute('aria-label', b.dataset.act || '按钮');
        }
    });
    $('viewport').setAttribute('aria-label', '设计画布');
    $('layerList').setAttribute('aria-multiselectable', 'true');
    const saved = $opt('statusSaved');
    if (saved) { saved.setAttribute('role', 'status'); saved.setAttribute('aria-live', 'polite'); }
}

/* -------------------- 快捷键帮助 / 关于 -------------------- */
export { renderShortcuts, showShortcuts } from './hotkey-ui';
import { showShortcuts, setProfile as setHotkeyProfile, startRecording as startHotkeyRecord,
    resetOne as resetHotkeyOne, resetAll as resetHotkeyAll } from './hotkey-ui';
export function showAbout(): void { $('aboutModal').style.display = 'flex'; }
