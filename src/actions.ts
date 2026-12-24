/* 动作分发（data-act 事件委托）、全局绑定、导出摘要、触屏与可访问性 */
import { SHORTCUTS, MIN_ZOOM, MAX_ZOOM, HEX_RE } from './constants';
import type { ElementType, TextAlign, ToolName, TabName, BucketSlot, ImageFit } from './types';
import { state } from './state';
import { $, $opt, clamp, finite, toast, dialogOk, dialogCancel, downloadBlob, commitActiveInput } from './utils';
import { copyHexColor } from './copy-color';
import { getEl, sortedElements } from './model';
import { getAABB } from './geometry';
import { undo, redo, commit } from './history';
import { linkSelected, unlinkSelected } from './linked';
import { adjustZoom, resetView, fitToScreen, viewportRect } from './view';
import { setSelection, toggleSelectionLock, toggleCanvasLock } from './selection';
import { alignElements, distributeElements, layerAction, startRelLayer } from './layers';
import { performBoolean } from './boolean';
import { pageOperation } from './pages';
import { addShape, toggleLock, duplicateSelected, centerOnCanvas, deleteSelected, resetPivot, resizeCanvasSize, updateGeo, updatePivotInput, toggleExportVisibility, convertSelectedToCurve } from './elements';
import { updateTextStyle, updateTextAlign, updateTextSizeMode } from './richtext';
import { exportConfig, exportProjectPackage, importConfig, resetToDefault } from './project';
import { showExportModal, doExport, exportBoundsFor, renderModelToCanvas, canvasToBlob } from './exporter';
import { buildSVG, buildPDF } from './vector-export';
import { exportInkPadding, padExportBounds, rasterExportScale } from './export-bounds';
import { closeModal, cropConfirm, replaceImage, handleCropFile, setCropRatio } from './cropper';
import { toggleTheme, toggleSetting, toggleMeasureType, setGridSize } from './theme';
import type { MeasureKind } from './theme';
import { drawGuides } from './guides';
import { drawMeasure } from './measure';
import { setTool, toggleInspector, toggleCard, switchTab, setInspectorFolded, bindMenus, togglePreview } from './tools';
import { groupSelected, ungroupSelected, collapseAllGroups, renameSelected, renderLayerList, expandGroupIds } from './layerlist';
import { flipSelected, startMirrorPending } from './mirror';
import { copyToClipboardSystem, pasteFromClipboardSystem } from './clipboard';
import { newProject, createVersion } from './projects';
import { runSelfTest } from './selftest';
import { eyedropper, addSwatch, applyHexInput, useColor, applyStyleChange, applyStrokeWidth, applyFillAlpha, applyShadowPolar, applyShadowXY, applyShadowPreset, applyStrokePaintMode, applyStrokeGradientGeometry, setStrokeAlign } from './swatches';
import { setLineStyle, setWavyDash, curveOp, clientToWorld, endInteraction, setInteractionCursor } from './interaction';
import { pinchViewport } from './touch';
import { updateElementColor, updateCanvasBg, toggleElBgMode, updateElementBackground, updateElementOpacity, updateElementRadius, updateLineStyle, toggleBgMode } from './styles';
import { updateCurveFill, updateCurveStroke, updateUI, updateTransparency, clearSelectedTransparency, invertSelectedTransparency } from './panel';
import { openBucketPicker, hideBucketHover, bucketEditsSelection, commitBucketPicker, previewBucketPicker, bindPaintPopoverControls, setBucketColor } from './bucket';
import { hideEyedropperHover, invalidateEyedropperCache } from './eyedropper';
import { bindStrokeAlignPreview } from './railstroke';
import { toggleBoundaryGuide } from './alignguide';
import { addImage, handleImageUpload, updateImageFit } from './image';
import { saveSettings } from './db';
import { syncTransform, syncElement, repairTextFit, renderAll } from './render';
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
import { openQrModal, insertQr } from './qr';
import { openIconLibrary, insertLibraryIcon, renderIconLibrary } from './icon-library';
import { openTemplateLibrary, insertTemplate } from './templates';
import { openFontManager, importCustomFont, removeCustomFont } from './fonts';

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
    const ED = window.EyeDropper;
    if (typeof ED !== 'function') {
        // 浏览器不支持原生屏幕吸管：降级为应用内放大镜像素吸管
        setTool('eyedropper');
        toast('当前浏览器不支持屏幕吸管，已切换为应用内吸管：点击画布取色，滚轮缩放 / 空格平移', 'success');
        return;
    }
    try {
        const result = await new ED().open();
        if (!result || !HEX_RE.test(result.sRGBHex)) return;
        const hex = result.sRGBHex.toUpperCase();
        const slot = state.bucketSlot || 'fill';
        useColor(hex);
        // 只写入当前激活色槽，不破坏另一侧已设好的“无描边”或配色
        setBucketColor(slot, hex);
        setTool('bucket');
        const copied = await copyHexColor(hex);
        toast(`已吸取 ${hex}（写入${slot === 'stroke' ? '描边' : '填充'}色槽）${copied ? '，色值已复制' : ''}`, 'success');
    } catch { /* 用户取消 */ }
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
    boolean: arg => performBoolean(arg!),
    pageOp: arg => pageOperation(arg!),
    addShape: arg => addShape(arg as ElementType),
    addImage: () => addImage(),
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
    resetToDefault: () => { void resetToDefault(); },
    closeModal: arg => closeModal(arg!),
    cropConfirm: () => cropConfirm(),
    cropRatio: arg => setCropRatio(arg || 'free'),
    replaceImage: () => replaceImage(),
    dialogOk: () => dialogOk(),
    dialogCancel: () => dialogCancel(),
    // ---- V12 新增动作 ----
    toggleTheme: () => toggleTheme(),
    togglePreview: () => togglePreview(),
    toggleGrid: () => toggleSetting('grid', '网格'),
    setGridSize: arg => setGridSize(Number(arg) || 20),
    toggleRulers: () => toggleSetting('rulers', '标尺'),
    toggleGuideLines: () => { toggleSetting('guideLines', '辅助线'); drawGuides(); drawMeasure(); },
    toggleSnap: () => toggleSetting('snap', '智能捕捉'),
    toggleGuides: () => toggleSetting('guides', '尺寸标注'),
    toggleMeasure: arg => toggleMeasureType((arg || 'size') as MeasureKind),
    toggleInspector: () => toggleInspector(),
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
    collapseAllGroups: () => collapseAllGroups(),
    renameSelected: () => { void renameSelected(); },
    selectAll: () => setSelection(expandGroupIds(state.model.elements.map(e => e.id))),
    copyClipboard: () => { void copyToClipboardSystem(); },
    pasteClipboard: () => { void pasteFromClipboardSystem(); },
    pasteInPlace: () => { void pasteFromClipboardSystem(true); },
    exportScale: arg => applyExportScale(Number(arg)),
    newProject: () => { void newProject(); },
    createVersion: () => { void createVersion(); },
    showShortcuts: () => showShortcuts(),
    showTextInventory: () => showTextInventory(),
    copyTextItem: arg => { void copyTextItem(Number(arg)); },
    copyAllProjectText: () => { void copyAllProjectText(); },
    copySelectedProjectText: () => { void copySelectedProjectText(); },
    locateTextItem: arg => {
        const el = textEntryElement(Number(arg));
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
        // 文本框尺寸变化后刷新绑定在文字上的轮廓逆光
        syncBoundRimLights(touched.map(e => e.id));
        renderAll(); updateUI(); commit();
        renderTextInventory();
        toast(`已在 ${touched.length} 个文本框中替换「${find}」`, 'success');
    },
    showAbout: () => showAbout(),
    runSelfTest: () => runSelfTest(),
    eyedropper: () => { void eyedropper(); },
    pickScreenColor: () => { void pickScreenColor(); },
    addSwatch: () => addSwatch(),
    toggleCard: arg => toggleCard(arg!),
    setLineStyle: arg => setLineStyle(arg!),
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
    openIconLibrary: () => openIconLibrary(),
    insertLibraryIcon: arg => { void insertLibraryIcon(arg || ''); },
    openTemplateLibrary: () => openTemplateLibrary(),
    insertTemplate: arg => insertTemplate(arg || ''),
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
    if (scope === 'document' && fmt==='pdf') {
        s.textContent=`将导出 PDF · ${scopeLabel} · 每页按页面尺寸输出`;
    } else if (scope === 'batch') {
        s.textContent = `将按图层批量导出 ${fmtLabel}${zipEnabled() ? '（ZIP 打包）' : ''} · 每图层 ${exportScaleMult}x`;
    } else {
        s.textContent = b ? `将导出 ${fmtLabel} · ${scopeLabel} · 内容尺寸 ${Math.round(b.w)}×${Math.round(b.h)}` : '请先选中要导出的元素';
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
    else if (scope === 'batch') { wInput.disabled = true; }
    else wInput.disabled = false;
}

export function bindDelegates(): void {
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
            const m = /^(\d+)x(\d+)$/.exec(select.value);
            if (!m) return;
            $<HTMLInputElement>('canvasW').value = m[1];
            $<HTMLInputElement>('canvasH').value = m[2];
            resizeCanvasSize();
            select.value = '';
        },
        moveStep: () => { state.moveStep = clamp(finite($<HTMLInputElement>('moveStep').value, 1), 1, 1000); },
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
        borderRadiusInput: () => updateElementRadius(),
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
        fontFamilyInput: () => updateTextStyle('font'),
        fontWeightInput: () => updateTextStyle('weight'),
        textSizeMode: () => updateTextSizeMode(),
        fontSizeInput: () => updateTextStyle('size'),
        lineHeightInput: () => updateTextStyle('lineHeight'),
        lineSpacingInput: () => updateTextStyle('lineSpacing'),
        letterSpacingInput: () => updateTextStyle('spacing'),
        paraSpacingInput: () => updateTextStyle('paraSpacing'),
        textIndentInput: () => updateTextStyle('indent'),
        // V12 新增控件
        strokeColor: () => applyStyleChange(),
        strokeWidth: () => applyStrokeWidth('slider'),
        strokeWidthInput: () => applyStrokeWidth('number'),
        strokeStyle: () => applyStyleChange(),
        strokePaintMode: () => applyStrokePaintMode(),
        strokeGradAngle: () => applyStrokeGradientGeometry('slider'),
        strokeGradAngleNum: () => applyStrokeGradientGeometry('number'),
        strokeGradPosX: () => applyStrokeGradientGeometry('pos'),
        strokeGradPosY: () => applyStrokeGradientGeometry('pos'),
        blendMode: () => applyStyleChange(),
        shadowEnabled: () => applyStyleChange(),
        shadowType: () => applyStyleChange(),
        shadowColor: () => applyStyleChange(),
        shadowX: () => applyShadowXY(),
        shadowY: () => applyShadowXY(),
        shadowAngle: () => applyShadowPolar(),
        shadowDistance: () => applyShadowPolar(),
        shadowBlur: () => applyStyleChange(),
        shadowOpacity: () => applyStyleChange(),
        elAlphaInput: () => applyFillAlpha(),
        curveFillEnabled: () => updateCurveFill(),
        curveFillMode: () => updateCurveFill(),
        curveFillColor: () => updateCurveFill(),
        curveFillAngle: () => updateCurveFill(),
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
    $('fontFileInput').addEventListener('change', e => {
        const input = e.target as HTMLInputElement;
        const file = input.files && input.files[0];
        input.value = '';
        if (file) void importCustomFont(file);
    });
    $('appDialogInput').addEventListener('keydown', e => {
        if (e.key === 'Enter') { e.preventDefault(); dialogOk(); }
    });
    ['cropModal', 'exportModal', 'appDialog', 'shortcutsModal', 'selftestModal', 'aboutModal', 'textInventoryModal',
        'arrayModal', 'divideModal', 'qrModal', 'iconLibraryModal', 'templateLibraryModal', 'fontManagerModal'].forEach(id => {
        $(id).addEventListener('pointerdown', e => {
            if ((e.target as Element).id === id) {
                if (id === 'appDialog') dialogCancel();
                else closeModal(id);
            }
        });
    });

    // 标签页切换（折叠卡片由 ACTIONS.toggleCard 统一处理，避免双重触发）
    document.querySelectorAll<HTMLElement>('.inspector-tabs .tab').forEach(t => {
        t.addEventListener('click', () => {
            const name = t.dataset.tab;
            // 点击当前标签：收起/展开面板；点击其他标签：展开并切换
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
    // 颜色十六进制输入
    applyHexInput('elColorHex', 'elColorInput', () => updateElementColor(), v => useColor(v));
    applyHexInput('bgColorHex', 'bgColorPicker', () => updateCanvasBg());
    $('bgColorPicker').addEventListener('input', () => { $<HTMLInputElement>('bgColorHex').value = $<HTMLInputElement>('bgColorPicker').value.toUpperCase(); });
    $('elColorInput').addEventListener('input', () => { $<HTMLInputElement>('elColorHex').value = $<HTMLInputElement>('elColorInput').value.toUpperCase(); });
    // 自定义色板与工具
    $('projectChip').addEventListener('click', () => { setInspectorFolded(false); switchTab('projects'); });
    $('statusCoord').addEventListener('click', () => { /* 占位以便键盘可达 */ });
    // 视口坐标跟踪
    $('viewport').addEventListener('pointermove', e => {
        if (isInputActive()) return;
        const w = clientToWorld(e.clientX, e.clientY);
        $('statusCoord').textContent = `X ${Math.round(w.x)} · Y ${Math.round(w.y)}`;
    });
    // 导出摘要随选择变化
    document.addEventListener('click', e => {
        if ((e.target as Element).closest('[data-act="showExportModal"]')) updateExportSummary();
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
export function renderShortcuts(): void {
    const host = $('shortcutGrid');
    host.textContent = '';
    SHORTCUTS.forEach(([label, key]) => {
        const row = document.createElement('div'); row.className = 'shortcut-row';
        const l = document.createElement('span'); l.textContent = label;
        const k = document.createElement('kbd'); k.textContent = key;
        row.appendChild(l); row.appendChild(k); host.appendChild(row);
    });
}
export function showShortcuts(): void { renderShortcuts(); $('shortcutsModal').style.display = 'flex'; }
export function showAbout(): void { $('aboutModal').style.display = 'flex'; }
