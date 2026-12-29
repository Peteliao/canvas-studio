/* 二维码工具：生成二维码（4-连通块原生可解组 Group）+ 图片识码转矢量（太阳码 / 常规码 / 纯曲线）+ 双出口导出
 * 本文件负责 DOM 弹窗、Canvas 像素提取、Logo 圆形裁切入库（putAsset）与原生元素 Group 构建；
 * 几何与识别算法位于 qr-core.ts / qr-vectorize.ts（纯函数、无 DOM）。 */
import { state } from './state';
import { $, $opt, clamp, downloadBlob, loadImage, toast, uid } from './utils';
import { buildElement, makeFill, makeLine, makeText, nextZIndex, sanitizeLightBindings, selectedEls } from './model';
import { lineHeightFor, visualStrokeScale } from './style';
import { canvasTextWidth, textInkFit, textMeasureCtx } from './render';
import { textLineBaseline } from './text-baseline';
import { renderAll } from './render';
import { commit } from './history';
import { setSelection } from './selection';
import { canvasCenterFor } from './view';
import { putAsset } from './db';
import { runBusy } from './busy';
import { openCanvasImagePicker } from './canvas-image-picker';
import { copyTextToClipboard } from './clipboard-utils';
import type { CanvasElement, CurveNode, CurveNodeType } from './types';
import { buildBarcodeScene, type BarcodeBuildOptions, type BarcodeBuildResult, type BarcodeFormat } from './barcode-core';
import {
    QrEcLevel, QrFill, QrGenerateResult, QrModuleStyle, QrPathNode, QrPrimitive, QrVectorScene,
    QR_DEMO_URL, buildQrScene, isQrGradient, isQrRadialGradient, qrMatrix, qrSceneToSvg, qrSvgMarkup, withXmlDeclaration
} from './qr-core';
import {
    DEFAULT_VECTORIZE_OPTIONS, DetectedCode, PixelImage, QrImageInfo, QrVectorizeOptions, QrVectorizeResult, VectorEngine,
    analyzePixels, buildAdaptiveFieldAndBin, classifyAutoEngine, computeLogoWorkArgs, createSamplePosterPixels,
    createSampleWxacodePixels, createTinyDotWxacodePixels, detectAllCodesPixels, detectQrCenterBadge, detectQrFindersAndOrder,
    findAllConcentricRingLocators, pickPreferredCodeIndex, resolveAutoLogoMode, runHybridRaw,
    rasterizeQrMatrix, sampleQrMatrixAnchored, selectRightAngleLocatorTriplet, timingPatternScore,
    vectorizeCenterLogoCircle, vectorizeImage
} from './qr-vectorize';
import { mulMat3, tryRectifyPerspectiveQr, warpRgbaHomography, type Mat3 } from './qr-perspective';
import { tryRectifyPerspectiveWxacode } from './wxa-perspective';

type QrTab = 'gen' | 'scan';
type QrView = 'vector' | 'compare' | 'code' | 'crop';

interface GenUiState {
    text: string; ec: QrEcLevel; style: QrModuleStyle;
    finderStyle: 'auto' | QrModuleStyle;
    dotScale: number; roundedRadius: number;
    color: string; transparent: boolean; bgColor: string;
    margin: number; size: number; redrawFinders: boolean;
}

const genState: GenUiState = {
    text: QR_DEMO_URL, ec: 'M', style: 'blocks', finderStyle: 'auto',
    dotScale: 0.82, roundedRadius: 0.3,
    color: '#1c2230', transparent: false, bgColor: '#ffffff',
    margin: 24, size: 240, redrawFinders: true
};

const scanOpts: QrVectorizeOptions = { ...DEFAULT_VECTORIZE_OPTIONS, logoMode: 'vector', padding: 24, color: '#1c2230' };

let activeTab: QrTab = 'gen';
let genKind: 'qr' | 'barcode' = 'qr';
let viewMode: QrView = 'vector';
let importMode: 'insert' | 'replace' = 'insert';
let splitPos = 50;
let bound = false;
let sourceImageElId: string | null = null;
let candidateImageElId: string | null = null;
let customLogoDataUrl: string | null = null;
let extractedLogoDataUrl: string | null = null;
let sourcePreviewUrl = '';
let activeRoi = { x: 0, y: 0, w: 0, h: 0 };
let sourceInfo: QrImageInfo | null = null;
/** 缓存当前工作分辨率 RGBA 与其反相状态，使 #qrInvert 切换可用新极性重跑 analyzePixels */
let workRgba: Uint8ClampedArray | null = null;
let cachedWorkW = 0, cachedWorkH = 0;
let sourceInfoInvert = false;
type ActiveRectifyState = {
    kind: 'qr' | 'wxacode';
    rectifiedRgba: Uint8ClampedArray;
    width: number;
    height: number;
    workToRect: Mat3;
    rectToWork: Mat3;
};
/** Pass 2 透视拉正结果（正面 Fast-Path 成功时恒为 null，保证零回归） */
let activeRectify: ActiveRectifyState | null = null;
let compareOrigUrl = '';
let scanResult: QrVectorizeResult | null = null;
let scanSvg = '';
let genResult: QrGenerateResult | null = null;
let genSvg = '';
let genOrigUrl = '';
let barcodeResult: BarcodeBuildResult | null = null;
let barcodeSvg = '';
let scanTimer: number | null = null;
/** 多码检测：完整原图（最大边 1280）与自动识别出的所有码区域 */
let fullPreviewUrl = '';
let detectedCodes: DetectedCode[] = [];
let activeCodeIdx = -1;
let activeCodeAngle = 0;
let draggingRoi = false;

const fullCanvas = document.createElement('canvas');
const fullCtx = fullCanvas.getContext('2d', { willReadFrequently: true })!;
/** 未压缩（或 2560 限边内）原始分辨率原图画布，供高清中心 Logo ROI 直采，避免小标徽在 1280 图上只剩几十像素 */
const origCanvas = document.createElement('canvas');
const origCtx = origCanvas.getContext('2d', { willReadFrequently: true })!;
let sourceVersion = 0;
/** 用户本次载入图片后是否手动点选过 Logo 模式；未手动指定时才允许自动按徽章检测结果切换 */
let logoModeManual = false;
/** 当前 ROI 裁剪图（原图坐标系下），workCanvas 由其缩放到最长边 512 */
const sourceCanvas = document.createElement('canvas');
const sourceCtx = sourceCanvas.getContext('2d', { willReadFrequently: true })!;
const workCanvas = document.createElement('canvas');
const workCtx = workCanvas.getContext('2d', { willReadFrequently: true })!;
/** 高清原图 Logo ROI 直采画布（不经过 512px 工作图瓶颈，仅对超大 ROI 限 512） */
const logoSourceCanvas = document.createElement('canvas');
const logoSourceCtx = logoSourceCanvas.getContext('2d', { willReadFrequently: true })!;
/** 高清原图一维条码直采画布（放宽至最长边 1600px，避免 512px 工作图压扁窄条） */
const barcodeCanvas = document.createElement('canvas');
const barcodeCtx = barcodeCanvas.getContext('2d', { willReadFrequently: true })!;
/** 中心 Logo v9 缓存：仅 ROI/半径/引擎/工作尺度变化时重跑双边滤波与 CIELAB 聚类；color/padding/qrStyle/badgeStrokeScale 仅平移或复用 */
let logoRoiCache: { key: string; roi: NonNullable<QrImageInfo['logoRoi']> } | null = null;
let logoV9Cache: { key: string; primitives: QrPrimitive[]; logoTypeHint?: 'vector' | 'photo'; pad: number } | null = null;

/* -------------------- 基础 DOM 辅助 -------------------- */

const inp = (id: string): HTMLInputElement => $<HTMLInputElement>(id);
const sel = (id: string): HTMLSelectElement => $<HTMLSelectElement>(id);
const val = (id: string): string => inp(id).value;
const num = (id: string, fallback: number): number => {
    const n = Number(val(id));
    return Number.isFinite(n) ? n : fallback;
};
const checked = (id: string): boolean => inp(id).checked;

function syncSeg(containerId: string, attr: string, current: string): void {
    const box = $opt(containerId);
    if (!box) return;
    box.querySelectorAll<HTMLElement>('[' + attr + ']').forEach(b => {
        const on = b.getAttribute(attr) === current;
        b.classList.toggle('active', on);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
}

function syncColorPair(pickerId: string, hexId: string): void {
    const hex = inp(hexId).value.trim();
    if (/^#[0-9a-f]{6}$/i.test(hex)) inp(pickerId).value = hex.toLowerCase();
}

function setColorPair(pickerId: string, hexId: string, hex: string): void {
    const c = hex.toUpperCase();
    inp(pickerId).value = c.toLowerCase();
    inp(hexId).value = c;
}

/* -------------------- 打开弹窗与惰性绑定 -------------------- */

export function openQrModal(opts: { initialTab?: QrTab } = {}): void {
    bindQrModalOnce();
    // 读取生成面板当前 DOM 值（保留上次编辑内容）
    genState.text = $<HTMLTextAreaElement>('qrText').value;
    genState.ec = (sel('qrEc').value || 'M') as QrEcLevel;
    genState.color = inp('qrGenColor').value || genState.color;
    genState.bgColor = inp('qrGenBgColor').value || genState.bgColor;
    genState.redrawFinders = checked('qrGenRedrawFinders');
    genState.dotScale = num('qrGenDotScale', 0.82);
    genState.roundedRadius = num('qrGenRoundedRadius', 0.3);
    genState.finderStyle = (sel('qrGenFinderStyle').value || 'auto') as GenUiState['finderStyle'];

    // 画布联动：打开前恰好选中一张 image 元素时，提供一键载入
    const picked = selectedEls();
    candidateImageElId = picked.length === 1 && picked[0].type === 'image' ? picked[0].id : null;
    const loadBtn = $('qrLoadSelectedBtn');
    loadBtn.classList.toggle('qr-highlight', !!candidateImageElId);
    $('qrSelectedHint').textContent = candidateImageElId
        ? '检测到画布已选中 1 张图片，可直接载入'
        : '提示：在画布选中一张图片后重新打开，或随时点此载入';

    if (opts.initialTab) activeTab = opts.initialTab;
    $('qrModal').style.display = 'flex';
    syncTransparentRows();
    applyTabUi();
    if (activeTab === 'gen') runGen();
    if (activeTab === 'scan' && sourceInfo) runScan();
    if (activeTab === 'scan' && viewMode === 'crop') window.setTimeout(renderCropStage, 0);
    window.setTimeout(() => {
        if (activeTab === 'gen') { const t = $<HTMLTextAreaElement>('qrText'); t.focus(); t.select(); }
    }, 30);
}

function bindQrModalOnce(): void {
    if (bound) return;
    bound = true;

    // 生成面板控件
    $<HTMLTextAreaElement>('qrText').addEventListener('input', () => {
        genState.text = $<HTMLTextAreaElement>('qrText').value;
        scheduleGen();
    });
    sel('qrEc').addEventListener('change', () => { genState.ec = sel('qrEc').value as QrEcLevel; runGen(); });
    inp('qrGenColor').addEventListener('input', () => {
        genState.color = inp('qrGenColor').value; setColorPair('qrGenColor', 'qrGenColorHex', genState.color); scheduleGen(40);
    });
    inp('qrGenColorHex').addEventListener('input', () => {
        syncColorPair('qrGenColor', 'qrGenColorHex'); genState.color = inp('qrGenColor').value; scheduleGen(60);
    });
    inp('qrGenTransparent').addEventListener('change', () => {
        genState.transparent = checked('qrGenTransparent'); syncTransparentRows(); runGen();
    });
    inp('qrGenBgColor').addEventListener('input', () => { genState.bgColor = inp('qrGenBgColor').value; scheduleGen(40); });
    inp('qrGenMargin').addEventListener('input', () => { genState.margin = clamp(num('qrGenMargin', 24), 0, 128); scheduleGen(); });
    inp('qrGenRedrawFinders').addEventListener('change', () => { genState.redrawFinders = checked('qrGenRedrawFinders'); runGen(); });
    inp('qrGenDotScale').addEventListener('input', () => {
        genState.dotScale = clamp(num('qrGenDotScale', 0.82), 0.5, 1);
        $('qrGenDotScaleVal').textContent = genState.dotScale.toFixed(2);
        scheduleGen(40);
    });
    inp('qrGenRoundedRadius').addEventListener('input', () => {
        genState.roundedRadius = clamp(num('qrGenRoundedRadius', 0.3), 0, 0.5);
        $('qrGenRoundedRadiusVal').textContent = genState.roundedRadius.toFixed(2);
        scheduleGen(40);
    });
    sel('qrGenFinderStyle').addEventListener('change', () => {
        genState.finderStyle = sel('qrGenFinderStyle').value as GenUiState['finderStyle'];
        runGen();
    });
    inp('qrSize').addEventListener('input', () => { genState.size = clamp(num('qrSize', 240), 64, 2000); });

    // 条码生成控件
    inp('qrBarcodeText').addEventListener('input', () => scheduleGen(40));
    sel('qrBarcodeFormat').addEventListener('change', () => runGen());
    inp('qrBarcodeBwr').addEventListener('input', () => {
        $('qrBarcodeBwrVal').textContent = num('qrBarcodeBwr', 0).toFixed(3) + 'X'; scheduleGen(40);
    });
    inp('qrBarcodeHeight').addEventListener('input', () => scheduleGen(40));
    inp('qrBarcodeQuiet').addEventListener('input', () => scheduleGen(40));
    inp('qrBarcodeRadius').addEventListener('input', () => {
        $('qrBarcodeRadiusVal').textContent = num('qrBarcodeRadius', 0).toFixed(2); scheduleGen(40);
    });
    inp('qrBarcodeShowText').addEventListener('change', () => runGen());
    inp('qrBarcodeFrame').addEventListener('change', () => runGen());
    inp('qrBarcodeColor').addEventListener('input', () => scheduleGen(40));

    // 识码参数控件
    inp('qrFileInput').addEventListener('change', e => {
        const f = (e.target as HTMLInputElement).files?.[0];
        if (f) void handleImageFile(f);
        (e.target as HTMLInputElement).value = '';
    });
    inp('qrCustomLogoInput').addEventListener('change', e => {
        const f = (e.target as HTMLInputElement).files?.[0];
        if (f) loadCustomLogoFile(f);
        (e.target as HTMLInputElement).value = '';
    });
    const dz = $('qrDropZone');
    ['dragenter', 'dragover'].forEach(ev => dz.addEventListener(ev, e => { e.preventDefault(); e.stopPropagation(); dz.classList.add('qr-drop-active'); }));
    ['dragleave', 'drop'].forEach(ev => dz.addEventListener(ev, e => { e.preventDefault(); e.stopPropagation(); dz.classList.remove('qr-drop-active'); }));
    dz.addEventListener('drop', e => {
        const f = e.dataTransfer?.files?.[0];
        if (f) void handleImageFile(f);
    });
    // 整个弹窗区域允许拖入文件；弹窗内 Ctrl+V 粘贴图片直接识别（不影响输入框文本粘贴）
    const modal = $('qrModal');
    modal.addEventListener('dragover', e => { e.preventDefault(); });
    modal.addEventListener('drop', e => {
        const f = e.dataTransfer?.files?.[0];
        if (f && f.type.startsWith('image/')) {
            e.preventDefault();
            if (activeTab !== 'scan') switchQrTab('scan');
            void handleImageFile(f);
        }
    });
    document.addEventListener('paste', e => {
        if ($('qrModal').style.display !== 'flex') return;
        const dt = e.clipboardData;
        if (!dt) return;
        for (const item of Array.from(dt.items)) {
            if (item.kind === 'file' && /^image\//i.test(item.type)) {
                const file = item.getAsFile();
                if (file) {
                    e.preventDefault();
                    e.stopPropagation();
                    if (activeTab !== 'scan') switchQrTab('scan');
                    void handleImageFile(file);
                    return;
                }
            }
        }
    });

    inp('qrThreshold').addEventListener('input', () => {
        scanOpts.threshold = num('qrThreshold', 50);
        $('qrThresholdVal').textContent = String(scanOpts.threshold);
        scheduleScan(50);
    });
    inp('qrInvert').addEventListener('change', () => {
        scanOpts.invert = checked('qrInvert');
        if (fullCanvas.width && fullCanvas.height) scanAllCodes();
        if (workRgba) evaluateWorkAndMaybeRectify(null);
        runScan();
    });
    inp('qrScanColor').addEventListener('input', () => {
        scanOpts.color = inp('qrScanColor').value; setColorPair('qrScanColor', 'qrScanColorHex', scanOpts.color); scheduleScan(40);
    });
    inp('qrScanColorHex').addEventListener('input', () => {
        syncColorPair('qrScanColor', 'qrScanColorHex'); scanOpts.color = inp('qrScanColor').value; scheduleScan(60);
    });
    inp('qrScanTransparent').addEventListener('change', () => {
        scanOpts.transparent = checked('qrScanTransparent'); syncTransparentRows(); runScan();
    });
    inp('qrScanBgColor').addEventListener('input', () => { scanOpts.bgColor = inp('qrScanBgColor').value; scheduleScan(40); });
    inp('qrScanPadding').addEventListener('input', () => { scanOpts.padding = clamp(num('qrScanPadding', 24), 0, 128); scheduleScan(); });
    inp('qrDetectLocators').addEventListener('change', () => { scanOpts.detectLocators = checked('qrDetectLocators'); runScan(); });
    inp('qrPreserveEmblem').addEventListener('change', () => { scanOpts.preserveEmblem = checked('qrPreserveEmblem'); runScan(); });
    inp('qrPreserveBadgeColor').addEventListener('change', () => { scanOpts.preserveBadgeColor = checked('qrPreserveBadgeColor'); runScan(); });
    sel('qrPrimitiveType').addEventListener('change', () => { scanOpts.primitiveType = sel('qrPrimitiveType').value === 'line' ? 'line' : 'rect'; runScan(); });
    inp('qrUnitScale').addEventListener('input', () => { scanOpts.unitScale = clamp(num('qrUnitScale', 1), 0.5, 2); scheduleScan(); });
    sel('qrScanQrStyle').addEventListener('change', () => {
        const v = sel('qrScanQrStyle').value;
        scanOpts.qrStyle = v === 'rounded' || v === 'dots' || v === 'square' ? v : 'auto';
        runScan();
    });
    inp('qrQrRedrawFinders').addEventListener('change', () => { scanOpts.qrRedrawFinders = checked('qrQrRedrawFinders'); runScan(); });
    inp('qrOrderOverride').addEventListener('input', () => {
        scanOpts.qrOrderOverride = clamp(Math.round(num('qrOrderOverride', 0)), 0, 177);
        scheduleScan();
    });
    inp('qrLogoRadius').addEventListener('input', () => {
        const val = clamp(num('qrLogoRadius', 21), 10, 35);
        scanOpts.logoRadiusPct = val;
        // 按当前引擎分别记忆保护区半径
        const isQr = scanOpts.engine === 'qr' || (scanOpts.engine === 'auto' && !!sourceInfo?.likelyQr);
        if (isQr) scanOpts.qrLogoRadiusPct = val; else scanOpts.wxaLogoRadiusPct = val;
        $('qrLogoRadiusVal').textContent = val + '%';
        scheduleScan(40);
    });
    inp('qrBadgeStroke').addEventListener('input', () => {
        scanOpts.badgeStrokeScale = clamp(num('qrBadgeStroke', 1), 0.5, 1.6);
        $('qrBadgeStrokeVal').textContent = scanOpts.badgeStrokeScale.toFixed(2) + '×';
        scheduleScan(40);
    });

    sel('qrImportMode').addEventListener('change', () => {
        const v = sel('qrImportMode').value === 'replace' ? 'replace' : 'insert';
        if (v === 'replace' && !sourceImageElId) {
            sel('qrImportMode').value = 'insert';
            importMode = 'insert';
            toast('请先通过「载入当前选中图片」导入画布图片，才能替换原图', 'error');
        } else {
            importMode = v;
            if (v === 'replace' && sourceImageElId) {
                const oldEl = state.model.elements.find(e => e.id === sourceImageElId);
                if (oldEl) { inp('qrScanSize').value = String(Math.round(oldEl.w)); }
            }
        }
        syncInsertButtonLabel();
    });
    inp('qrScanSize').addEventListener('input', () => { /* 读取时 clamp */ });

    // 对比分割线拖动
    const compareBox = $('qrViewCompare');
    let draggingSplit = false;
    const updateSplit = (clientX: number): void => {
        const r = compareBox.getBoundingClientRect();
        if (r.width <= 0) return;
        splitPos = clamp(((clientX - r.left) / r.width) * 100, 2, 98);
        applySplitPos();
    };
    compareBox.addEventListener('pointerdown', e => {
        draggingSplit = true;
        compareBox.setPointerCapture(e.pointerId);
        updateSplit(e.clientX);
    });
    compareBox.addEventListener('pointermove', e => { if (draggingSplit) updateSplit(e.clientX); });
    compareBox.addEventListener('pointerup', () => { draggingSplit = false; });
    compareBox.addEventListener('pointercancel', () => { draggingSplit = false; });

    // 原图/框选：在图上按住鼠标拖拽任意矩形 ROI 实时重新识别
    const cropStage = $('qrCropStage');
    const roiEl = $('qrCropRoi');
    let roiStart: { x: number; y: number } | null = null;
    const relPos = (e: PointerEvent): { x: number; y: number } => {
        const r = cropStage.getBoundingClientRect();
        return { x: clamp((e.clientX - r.left) / Math.max(1, r.width), 0, 1), y: clamp((e.clientY - r.top) / Math.max(1, r.height), 0, 1) };
    };
    cropStage.addEventListener('pointerdown', e => {
        if (!fullCanvas.width) return;
        if ((e.target as Element).closest('.qr-crop-box-btn')) return; // 识别框点击由 data-act 委托处理
        e.preventDefault();
        const p = relPos(e);
        roiStart = p;
        draggingRoi = true;
        cropStage.setPointerCapture(e.pointerId);
        roiEl.style.display = 'block';
        roiEl.style.left = (p.x * 100) + '%';
        roiEl.style.top = (p.y * 100) + '%';
        roiEl.style.width = '0%';
        roiEl.style.height = '0%';
    });
    cropStage.addEventListener('pointermove', e => {
        if (!draggingRoi || !roiStart) return;
        const p = relPos(e);
        const lx = Math.min(roiStart.x, p.x), ty = Math.min(roiStart.y, p.y);
        const rw = Math.abs(p.x - roiStart.x), rh = Math.abs(p.y - roiStart.y);
        roiEl.style.left = (lx * 100) + '%';
        roiEl.style.top = (ty * 100) + '%';
        roiEl.style.width = (rw * 100) + '%';
        roiEl.style.height = (rh * 100) + '%';
    });
    const finishRoi = (e: PointerEvent): void => {
        if (!draggingRoi || !roiStart) return;
        draggingRoi = false;
        const p = relPos(e);
        const start = roiStart;
        roiStart = null;
        const fw = fullCanvas.width, fh = fullCanvas.height;
        const lx = Math.min(start.x, p.x), ty = Math.min(start.y, p.y);
        const rw = Math.round(Math.abs(p.x - start.x) * fw), rh = Math.round(Math.abs(p.y - start.y) * fh);
        const rx = Math.round(lx * fw), ry = Math.round(ty * fh);
        if (rw >= 12 && rh >= 12) {
            activeCodeIdx = -1;
            applyRoi(rx, ry, rw, rh, 'auto');
            renderDetectedList();
            renderCropStage();
            toast(`已按手动框选区域重新识别（${rw}×${rh}）`, 'success');
        } else {
            roiEl.style.display = 'none';
        }
    };
    cropStage.addEventListener('pointerup', finishRoi);
    cropStage.addEventListener('pointercancel', () => { draggingRoi = false; roiStart = null; roiEl.style.display = 'none'; });
    window.addEventListener('resize', () => { if (activeTab === 'scan' && viewMode === 'crop') renderCropStage(); });
}

function syncTransparentRows(): void {
    $('qrGenBgColorRow').classList.toggle('qr-dimmed', genState.transparent);
    $('qrScanBgColorRow').classList.toggle('qr-dimmed', scanOpts.transparent);
}

/* -------------------- 标签 / 视图 / 分段切换（供 actions 调用） -------------------- */

export function switchQrTab(tab: string): void {
    activeTab = tab === 'scan' ? 'scan' : 'gen';
    applyTabUi();
    renderActivePreview();
}

function applyTabUi(): void {
    $('qrGenKindSeg').style.display = activeTab === 'gen' ? '' : 'none';
    syncSeg('qrGenKindSeg', 'data-kind', genKind);
    $('qrGenPanel').style.display = activeTab === 'gen' && genKind === 'qr' ? '' : 'none';
    $('qrBarcodePanel').style.display = activeTab === 'gen' && genKind === 'barcode' ? '' : 'none';
    $('qrScanPanel').style.display = activeTab === 'scan' ? '' : 'none';
    $('qrGenStats').style.display = activeTab === 'gen' ? '' : 'none';
    $('qrScanStats').style.display = activeTab === 'scan' ? '' : 'none';
    $('qrTabGen').classList.toggle('active', activeTab === 'gen');
    $('qrTabScan').classList.toggle('active', activeTab === 'scan');
    $('qrTabGen').setAttribute('aria-selected', activeTab === 'gen' ? 'true' : 'false');
    $('qrTabScan').setAttribute('aria-selected', activeTab === 'scan' ? 'true' : 'false');
    $('qrViewBtnCompare').style.display = activeTab === 'scan' ? '' : 'none';
    $('qrViewBtnCrop').style.display = activeTab === 'scan' ? '' : 'none';
    if (activeTab === 'gen' && (viewMode === 'compare' || viewMode === 'crop')) viewMode = 'vector';
    applyViewMode();
    syncInsertButtonLabel();
}

function applyViewMode(): void {
    syncSeg('qrViewSeg', 'data-view', viewMode);
    $('qrViewVector').style.display = viewMode === 'vector' ? '' : 'none';
    $('qrViewCompare').style.display = viewMode === 'compare' ? '' : 'none';
    $('qrViewCode').style.display = viewMode === 'code' ? '' : 'none';
    $('qrViewCrop').style.display = viewMode === 'crop' ? '' : 'none';
}

export function setQrView(view: string): void {
    if (view === 'crop' && activeTab === 'scan') viewMode = 'crop';
    else if (view === 'compare' && activeTab === 'scan') viewMode = 'compare';
    else if (view === 'code') viewMode = 'code';
    else viewMode = 'vector';
    applyViewMode();
    renderActivePreview();
    if (viewMode === 'crop') window.setTimeout(renderCropStage, 0);
}

export function setQrGenKind(kind: string): void {
    genKind = kind === 'barcode' ? 'barcode' : 'qr';
    syncSeg('qrGenKindSeg', 'data-kind', genKind);
    applyTabUi();
    runGen();
}

export function setQrGenStyle(style: string): void {
    genState.style = style === 'rounded' || style === 'dots' ? style : 'blocks';
    syncSeg('qrGenStyleSeg', 'data-style', genState.style);
    $('qrGenDotScaleRow').style.display = genState.style === 'blocks' ? 'none' : '';
    $('qrGenRoundedRadiusRow').style.display = genState.style === 'rounded' ? '' : 'none';
    runGen();
}

export function setQrEngine(engine: string): void {
    const ok = engine === 'parametric' || engine === 'qr' || engine === 'contour' || engine === 'barcode' ? engine : 'auto';
    scanOpts.engine = ok;
    // 引擎切换时分别记忆并切换保护区半径（太阳码 21% / 常规码 11%）
    const isQr = ok === 'qr' || (ok === 'auto' && !!sourceInfo?.likelyQr);
    scanOpts.logoRadiusPct = isQr ? scanOpts.qrLogoRadiusPct : scanOpts.wxaLogoRadiusPct;
    if (isQr && sourceInfo) {
        const autoLogo = resolveAutoLogoMode(true, detectCenterBadge(), logoModeManual);
        if (autoLogo) scanOpts.logoMode = autoLogo;
    }
    syncSeg('qrEngineSeg', 'data-engine', ok);
    syncScanUiFromState();
    // 自动框出的错类型小框（如 77×39 假条形码）在手动切到太阳码/二维码时切回整张原图重识别
    if ((ok === 'qr' || ok === 'parametric') && activeCodeIdx >= 0 && fullCanvas.width && fullCanvas.height) {
        const box = detectedCodes[activeCodeIdx];
        const want = ok === 'qr' ? 'qr' : 'wxacode';
        if (box && box.type !== want) {
            activeCodeIdx = -1;
            const roi = $opt('qrCropRoi'); if (roi) roi.style.display = 'none';
            applyRoi(0, 0, fullCanvas.width, fullCanvas.height, ok);
            renderDetectedList();
            renderCropStage();
            toast('当前框选类型与所选引擎不符，已切回整张原图重新识别', 'success');
            return;
        }
    }
    if (workRgba) evaluateWorkAndMaybeRectify(ok);
    if (sourceInfo) runScan();
}

export function setQrLogoMode(mode: string): void {
    const modes = ['original', 'none', 'vector', 'blank', 'custom'];
    logoModeManual = true;
    scanOpts.logoMode = (modes.includes(mode) ? mode : 'original') as QrVectorizeOptions['logoMode'];
    syncSeg('qrLogoModeSeg', 'data-logo', scanOpts.logoMode);
    $('qrCustomLogoRow').style.display = scanOpts.logoMode === 'custom' ? '' : 'none';
    $('qrLogoRadiusRow').style.display = scanOpts.logoMode === 'none' ? 'none' : '';
    if (scanOpts.logoMode === 'custom' && !customLogoDataUrl) {
        $('qrCustomLogoName').textContent = '未选择文件（暂用原图 Logo，点击按钮上传）';
    }
    if (sourceInfo) runScan();
}

function syncInsertButtonLabel(): void {
    const label = activeTab === 'scan' && importMode === 'replace' ? '矢量替换原图' : '矢量插入画布';
    $('qrInsertBtnLabel').textContent = label;
}

/* -------------------- 生成二维码：实时预览 -------------------- */

let genTimer: number | null = null;
function scheduleGen(delay = 60): void {
    if (genTimer !== null) window.clearTimeout(genTimer);
    genTimer = window.setTimeout(() => { genTimer = null; runGen(); }, delay);
}

function runBarcodeGen(): void {
    const opts: BarcodeBuildOptions = {
        format: sel('qrBarcodeFormat').value as BarcodeFormat,
        value: $<HTMLTextAreaElement>('qrBarcodeText').value,
        quietZoneModules: clamp(num('qrBarcodeQuiet', 10), 0, 30),
        barHeight: clamp(num('qrBarcodeHeight', 150), 30, 500),
        bwr: clamp(num('qrBarcodeBwr', 0), 0, 0.15),
        barRadius: clamp(num('qrBarcodeRadius', 0), 0, 4),
        showText: checked('qrBarcodeShowText'),
        frame: checked('qrBarcodeFrame'),
        color: inp('qrBarcodeColor').value || '#1c2230',
        bgColor: genState.bgColor,
        transparent: genState.transparent
    };
    try {
        barcodeResult = buildBarcodeScene(opts);
        barcodeSvg = qrSceneToSvg(barcodeResult.scene);
        genOrigUrl = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(barcodeSvg);
        $('qrGenStatMatrix').textContent = `${barcodeResult.moduleCount}X`;
        $('qrGenStatCount').textContent = String(barcodeResult.barsCount);
        $('qrGenStatBytes').textContent = (barcodeSvg.length / 1024).toFixed(1) + ' KB';
        $('qrGenStatDetail').textContent = barcodeResult.detail;
        const hint = barcodeResult.checkDigit
            ? `${opts.format} 校验位：${barcodeResult.checkDigit}（已自动补全/校验）`
            : `${opts.format} 无需校验位或已包含在内容中`;
        $('qrBarcodeCheckHint').textContent = hint + ((opts.barRadius || 0) > 0 ? ' · 圆角竖条会增加扫码风险' : '');
    } catch (err) {
        barcodeResult = null; barcodeSvg = ''; genOrigUrl = '';
        $('qrGenStatMatrix').textContent = '-';
        $('qrGenStatCount').textContent = '0';
        $('qrGenStatBytes').textContent = '-';
        $('qrGenStatDetail').textContent = (err as Error).message;
        $('qrBarcodeCheckHint').textContent = (err as Error).message;
    }
    if (activeTab === 'gen') renderActivePreview();
}

function runGen(): void {
    if (genKind === 'barcode') { runBarcodeGen(); return; }
    genState.text = $<HTMLTextAreaElement>('qrText').value;
    genState.dotScale = clamp(num('qrGenDotScale', 0.82), 0.5, 1);
    genState.roundedRadius = clamp(num('qrGenRoundedRadius', 0.3), 0, 0.5);
    genState.finderStyle = (sel('qrGenFinderStyle').value || 'auto') as GenUiState['finderStyle'];
    const res = buildQrScene({
        text: genState.text, ec: genState.ec, style: genState.style,
        finderStyle: genState.finderStyle, dotScale: genState.dotScale, roundedRadius: genState.roundedRadius,
        color: genState.color, transparent: genState.transparent, bgColor: genState.bgColor,
        margin: genState.margin, redrawFinders: genState.redrawFinders
    });
    genResult = res;
    if (res) {
        genSvg = qrSceneToSvg(res.scene);
        const m = res.matrix;
        genOrigUrl = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(qrSvgMarkup(m, genState.color, 0));
        $('qrGenStatMatrix').textContent = `${m.size}×${m.size}`;
        $('qrGenStatCount').textContent = String(res.componentCount);
        $('qrGenStatBytes').textContent = (genSvg.length / 1024).toFixed(1) + ' KB';
        $('qrGenStatDetail').textContent = res.detail;
    } else {
        genSvg = '';
        $('qrGenStatMatrix').textContent = '-';
        $('qrGenStatCount').textContent = '0';
        $('qrGenStatBytes').textContent = '-';
        $('qrGenStatDetail').textContent = '请输入要编码的文字（不超过 1500 字符）';
    }
    syncSeg('qrGenStyleSeg', 'data-style', genState.style);
    $('qrGenDotScaleRow').style.display = genState.style === 'blocks' ? 'none' : '';
    $('qrGenRoundedRadiusRow').style.display = genState.style === 'rounded' ? '' : 'none';
    $('qrGenDotScaleVal').textContent = genState.dotScale.toFixed(2);
    $('qrGenRoundedRadiusVal').textContent = genState.roundedRadius.toFixed(2);
    if (activeTab === 'gen') renderActivePreview();
}

/* -------------------- 识码输入：文件 / 拖拽 / 粘贴 / 选中图片 / 示例 -------------------- */

export function qrPickImage(): void {
    inp('qrFileInput').click();
}

export function qrPickCustomLogo(): void {
    inp('qrCustomLogoInput').click();
}

function handleImageFile(file: File): Promise<void> {
    if (!file.type.startsWith('image/')) { toast('请选择图片文件（PNG / JPEG / SVG / WebP 等）', 'error'); return Promise.resolve(); }
    return new Promise<void>(resolve => {
        const reader = new FileReader();
        reader.onload = () => {
            const url = String(reader.result || '');
            loadImage(url).then(img => {
                setSourceDrawable(img, file.name, null);
                resolve();
            }).catch(() => { toast('图片解码失败，请换一张图片试试', 'error'); resolve(); });
        };
        reader.onerror = () => { toast('读取图片文件失败', 'error'); resolve(); };
        reader.readAsDataURL(file);
    });
}

function loadCustomLogoFile(file: File): void {
    const reader = new FileReader();
    reader.onload = () => {
        customLogoDataUrl = String(reader.result || '');
        $('qrCustomLogoName').textContent = '已选择: ' + file.name;
        if (scanOpts.logoMode !== 'custom') setQrLogoMode('custom');
        else runScan();
        toast('自定义 Logo 已应用', 'success');
    };
    reader.readAsDataURL(file);
}

/** 读取画布上一个 image 元素（按元素 crop 区域读取对应资源）送入识码预览 */
async function loadQrCanvasImageEl(elTarget: CanvasElement): Promise<void> {
    const ref = elTarget.image;
    if (!ref) return;
    const url = state.assets[ref.assetId] || state.assets[ref.originalAssetId];
    if (!url) { toast('未找到该图片元素对应的图片资源', 'error'); return; }
    try {
        const img = await loadImage(url);
        let drawable: HTMLImageElement | HTMLCanvasElement = img;
        if (ref.crop && (ref.crop.w < 1 || ref.crop.h < 1)) {
            const c = ref.crop;
            const sw = Math.max(1, Math.round(img.naturalWidth * c.w)), sh = Math.max(1, Math.round(img.naturalHeight * c.h));
            const sx = Math.round(img.naturalWidth * c.x), sy = Math.round(img.naturalHeight * c.y);
            const cv = document.createElement('canvas');
            cv.width = sw; cv.height = sh;
            cv.getContext('2d')!.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
            drawable = cv;
        }
        setSourceDrawable(drawable, elTarget.name || '画布图片', elTarget.id);
        inp('qrScanSize').value = String(Math.max(64, Math.round(elTarget.w)));
        sel('qrImportMode').value = 'insert';
        importMode = 'insert';
        syncInsertButtonLabel();
        toast('已载入画布图片，可预览矢量化效果', 'success');
    } catch { toast('加载选中图片失败', 'error'); }
}

/** 已单选图片则直接识码，否则弹出画布图片列表供点选 */
export async function qrLoadSelectedImage(): Promise<void> {
    let targetId = candidateImageElId;
    if (!targetId) {
        const picked = selectedEls().filter(e => e.type === 'image');
        targetId = picked.length === 1 ? picked[0].id : null;
    }
    const elTarget = targetId ? state.model.elements.find(e => e.id === targetId && e.type === 'image' && e.image) : null;
    if (elTarget) { await loadQrCanvasImageEl(elTarget); return; }
    openCanvasImagePicker(el => { void loadQrCanvasImageEl(el); },
        '点击缩略图识别画布中的二维码 / 太阳码（若已裁剪则按 crop 区域读取）。');
}

export function qrUseSample(kind: string): void {
    if (activeTab !== 'scan') switchQrTab('scan');
    let px: PixelImage;
    let label = '示例太阳码';
    let logoMode: 'none' | 'vector' = 'vector';
    if (kind === 'qr') {
        const m = qrMatrix(QR_DEMO_URL, 'M');
        px = m ? rasterizeQrMatrix(m, 12, 32) : createSampleWxacodePixels('classic');
        label = '示例二维码';
        logoMode = 'none';
    } else if (kind === 'poster') {
        px = createSamplePosterPixels();
        label = '双码海报示例';
        logoMode = 'vector';
    } else if (kind === 'tiny') {
        px = createTinyDotWxacodePixels('classic');
        label = '太阳码（小圆点）';
        logoMode = 'vector';
    } else {
        px = createSampleWxacodePixels(kind === 'wechat' || kind === 'blue' ? kind : 'classic');
        label = '示例太阳码';
        logoMode = 'vector';
    }
    scanOpts.logoMode = logoMode;
    scanOpts.engine = 'auto';
    syncScanUiFromState();
    const cv = document.createElement('canvas');
    cv.width = px.width; cv.height = px.height;
    cv.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(px.data), px.width, px.height), 0, 0);
    setSourceDrawable(cv, label, null);
    if (kind !== 'poster') toast(`已载入「${label}」并自动识别`, 'success');
}

/** 引擎专属参数组按当前/实际引擎互斥显隐：QR 显示常规码参数、太阳码显示专属参数、条码/纯曲线均隐藏 */
function syncEngineOptionBoxes(effective: VectorEngine): void {
    const current = scanOpts.engine === 'auto' ? effective : scanOpts.engine;
    const qrOpts = $opt('qrScanQrOpts'), wxaOpts = $opt('qrScanWxaOpts');
    if (qrOpts) qrOpts.style.display = current === 'qr' ? '' : 'none';
    if (wxaOpts) wxaOpts.style.display = current === 'parametric' ? '' : 'none';
}

/** 同步识码相关 UI 控件到 scanOpts（不触发重算，供内部切换 ROI / 示例时调用） */
function syncScanUiFromState(): void {
    syncSeg('qrEngineSeg', 'data-engine', scanOpts.engine);
    syncSeg('qrLogoModeSeg', 'data-logo', scanOpts.logoMode);
    const badgeColor = $opt<HTMLInputElement>('qrPreserveBadgeColor');
    if (badgeColor) badgeColor.checked = scanOpts.preserveBadgeColor;
    $('qrCustomLogoRow').style.display = scanOpts.logoMode === 'custom' ? '' : 'none';
    $('qrLogoRadiusRow').style.display = scanOpts.logoMode === 'none' ? 'none' : '';
    inp('qrLogoRadius').value = String(scanOpts.logoRadiusPct);
    $('qrLogoRadiusVal').textContent = scanOpts.logoRadiusPct + '%';
    syncEngineOptionBoxes(scanOpts.engine);
    syncTransparentRows();
}

/** 对完整原图执行多码检测：当前极性未检出时自动补跑反相通道，并同步反相 UI */
function scanAllCodes(): void {
    const fw = fullCanvas.width, fh = fullCanvas.height;
    if (!fw || !fh) { detectedCodes = []; return; }
    const data = fullCtx.getImageData(0, 0, fw, fh).data;
    const primary = detectAllCodesPixels(data, fw, fh, { threshold: scanOpts.threshold, invert: scanOpts.invert });
    if (primary.length) { detectedCodes = primary; return; }
    const fallbackInvert = !scanOpts.invert;
    const fallback = detectAllCodesPixels(data, fw, fh, { threshold: scanOpts.threshold, invert: fallbackInvert });
    detectedCodes = fallback;
    if (fallback.length && fallbackInvert !== scanOpts.invert) {
        scanOpts.invert = fallbackInvert;
        inp('qrInvert').checked = fallbackInvert;
        sourceInfoInvert = fallbackInvert;
        if (workRgba) sourceInfo = analyzePixels(workRgba, cachedWorkW, cachedWorkH, fallbackInvert);
    }
}

/** 常规 QR 中心是否存在 Logo 徽章（彩色 / 白底 / 黑白实心均可识别），决定是否启用纯矢量中心 Logo */
function detectCenterBadge(): boolean {
    return sourceInfo ? detectQrCenterBadge(sourceInfo, scanOpts.threshold / 100) : false;
}

/** 仅在正面 Fast-Path 失败或置信度低时触发 Pass 2（QR / 太阳码各自严格门控，静默回退） */
function evaluateWorkAndMaybeRectify(forcedEngine: 'qr' | 'parametric' | 'barcode' | 'contour' | 'auto' | null): void {
    if (!workRgba) return;
    activeRectify = null;
    logoRoiCache = null;
    logoV9Cache = null;

    const thresh = Math.max(0.01, Math.min(0.99, scanOpts.threshold / 100));
    const rawInfo = analyzePixels(workRgba, cachedWorkW, cachedWorkH, scanOpts.invert);
    let finalInfo = rawInfo;

    const wantEngine = forcedEngine && forcedEngine !== 'auto' ? forcedEngine : scanOpts.engine;
    const autoClass = wantEngine === 'auto' ? classifyAutoEngine(rawInfo, thresh, scanOpts.invert) : undefined;
    const allowQrPass2 = (wantEngine === 'qr')
        || (wantEngine === 'auto' && autoClass?.engine !== 'barcode' && !(autoClass?.engine === 'parametric' && autoClass.wxScore >= 6.5));

    if (allowQrPass2) {
        const rawAnchor = detectQrFindersAndOrder(rawInfo.field, rawInfo.w, rawInfo.h, thresh);
        const rawTiming = rawAnchor ? timingPatternScore(sampleQrMatrixAnchored(rawInfo, thresh, 0).matrix) : 0;
        if (!rawAnchor || rawTiming < 0.85) {
            const adapt = buildAdaptiveFieldAndBin(workRgba, cachedWorkW, cachedWorkH);
            const rect = tryRectifyPerspectiveQr(workRgba, cachedWorkW, cachedWorkH, {
                invert: scanOpts.invert, thresh, outSize: 512, pad: 24,
                adaptiveBin: adapt.bin, field: rawInfo.field,
                scoreWarped: (warpedRgba, size) => {
                    const wi = analyzePixels(warpedRgba, size, size, scanOpts.invert);
                    const anc = detectQrFindersAndOrder(wi.field, size, size, thresh);
                    if (!anc) return { hasAnchor: false, timingScore: 0 };
                    return { hasAnchor: true, timingScore: timingPatternScore(sampleQrMatrixAnchored(wi, thresh, 0).matrix) };
                }
            });
            const accept = rect && (rawAnchor ? rect.timingScore > rawTiming + 0.06 : rect.timingScore >= 0.70);
            if (accept && rect) {
                activeRectify = {
                    kind: 'qr',
                    rectifiedRgba: rect.rectifiedRgba, width: rect.width, height: rect.height,
                    workToRect: rect.workToRect, rectToWork: rect.rectToWork
                };
                finalInfo = analyzePixels(rect.rectifiedRgba, rect.width, rect.height, scanOpts.invert);
            }
        }
    }

    const allowWxaPass2 = !activeRectify && (
        wantEngine === 'parametric'
        || (wantEngine === 'auto' && autoClass?.engine !== 'barcode' && !(autoClass?.engine === 'qr' && autoClass.qrScore >= 6.5))
    );
    if (allowWxaPass2) {
        const bin1 = new Uint8Array(rawInfo.w * rawInfo.h);
        for (let i = 0; i < bin1.length; i++) bin1[i] = rawInfo.field[i] >= thresh ? 1 : 0;
        const minRing = Math.max(14, rawInfo.outerR * 0.14);
        const maxRing = Math.max(minRing + 8, rawInfo.outerR * 0.52);
        const pass1Locs = findAllConcentricRingLocators(bin1, rawInfo.field, rawInfo.w, rawInfo.h, thresh, minRing, maxRing);
        if (!selectRightAngleLocatorTriplet(pass1Locs)) {
            const adapt = buildAdaptiveFieldAndBin(workRgba, cachedWorkW, cachedWorkH);
            const wxaRect = tryRectifyPerspectiveWxacode(workRgba, cachedWorkW, cachedWorkH, {
                invert: scanOpts.invert, thresh, outSize: 512, pad: 24,
                adaptiveBin: adapt.bin, field: rawInfo.field,
                scoreWarped: (warpedRgba, size) => {
                    const wi = analyzePixels(warpedRgba, size, size, scanOpts.invert);
                    const raw = runHybridRaw(wi, { ...scanOpts, engine: 'parametric' }, thresh, 1, 0, 0);
                    const scores = raw.locators.map(l => l.score ?? 0.5).sort((a, b) => a - b);
                    return {
                        locatorCount: raw.locators.length,
                        medianScore: scores.length ? scores[Math.floor(scores.length / 2)] : 0,
                        rayStrength: raw.rayGrid?.strength ?? 0
                    };
                }
            });
            if (wxaRect) {
                activeRectify = {
                    kind: 'wxacode',
                    rectifiedRgba: wxaRect.rectifiedRgba, width: wxaRect.width, height: wxaRect.height,
                    workToRect: wxaRect.workToRect, rectToWork: wxaRect.rectToWork
                };
                finalInfo = analyzePixels(wxaRect.rectifiedRgba, wxaRect.width, wxaRect.height, scanOpts.invert);
            }
        }
    }

    sourceInfo = finalInfo;
    sourceInfoInvert = scanOpts.invert;
    if (sourceInfo.detectedHex) {
        scanOpts.color = sourceInfo.detectedHex;
        setColorPair('qrScanColor', 'qrScanColorHex', sourceInfo.detectedHex);
    }
    const isQr = activeRectify
        ? activeRectify.kind === 'qr'
        : (forcedEngine
            ? (forcedEngine === 'qr' || (forcedEngine === 'auto' && sourceInfo.likelyQr))
            : sourceInfo.likelyQr);
    const hasCenterBadge = isQr ? detectCenterBadge() : false;
    scanOpts.logoRadiusPct = isQr ? scanOpts.qrLogoRadiusPct : scanOpts.wxaLogoRadiusPct;
    if (forcedEngine) scanOpts.engine = forcedEngine;
    const autoLogo = resolveAutoLogoMode(isQr, hasCenterBadge, logoModeManual);
    if (autoLogo) scanOpts.logoMode = autoLogo;
    if (forcedEngine) syncScanUiFromState();
}

/** 把完整原图中的矩形区域作为当前识别 ROI，重新分析并矢量化 */
function applyRoi(
    x: number, y: number, w: number, h: number,
    forcedEngine: 'qr' | 'parametric' | 'barcode' | 'auto' | null,
    barcodeAngle = 0
): void {
    activeCodeAngle = barcodeAngle;
    const fw = fullCanvas.width, fh = fullCanvas.height;
    if (!fw || !fh) return;
    const fx = clamp(Math.round(x), 0, Math.max(0, fw - 16));
    const fy = clamp(Math.round(y), 0, Math.max(0, fh - 16));
    const rw = Math.max(16, Math.min(fw - fx, Math.round(w)));
    const rh = Math.max(16, Math.min(fh - fy, Math.round(h)));
    activeRoi = { x: fx, y: fy, w: rw, h: rh };
    sourceCanvas.width = rw; sourceCanvas.height = rh;
    sourceCtx.clearRect(0, 0, rw, rh);
    sourceCtx.drawImage(fullCanvas, fx, fy, rw, rh, 0, 0, rw, rh);
    sourcePreviewUrl = sourceCanvas.toDataURL('image/png');

    // 工作分辨率：最长边 512，与混合引擎参数尺度一致
    const aspect = rw / rh;
    let workW = 512, workH = Math.round(512 / aspect);
    if (aspect < 1) { workH = 512; workW = Math.round(512 * aspect); }
    workW = Math.max(8, workW); workH = Math.max(8, workH);
    workCanvas.width = workW; workCanvas.height = workH;
    workCtx.imageSmoothingEnabled = true;
    workCtx.imageSmoothingQuality = 'high';
    workCtx.clearRect(0, 0, workW, workH);
    workCtx.drawImage(sourceCanvas, 0, 0, workW, workH);
    const d = workCtx.getImageData(0, 0, workW, workH).data;
    workRgba = new Uint8ClampedArray(d);
    cachedWorkW = workW; cachedWorkH = workH;
    evaluateWorkAndMaybeRectify(forcedEngine);
    runScan();
}

/** 点击识别框 / 列表切换当前矢量化目标码 */
export function selectDetectedCode(idx: number): void {
    const box = detectedCodes[idx];
    if (!box) return;
    activeCodeIdx = idx;
    const roi = $opt('qrCropRoi'); if (roi) roi.style.display = 'none';
    applyRoi(box.x, box.y, box.w, box.h, box.type === 'qr' ? 'qr' : box.type === 'barcode' ? 'barcode' : 'parametric', box.angle ?? 0);
    renderDetectedList();
    renderCropStage();
    toast(`已切换至 #${idx + 1} ${box.type === 'qr' ? '常规二维码' : box.type === 'barcode' ? '一维条形码' : '小程序太阳码'}`, 'success');
}

function renderDetectedList(): void {
    const card = $opt('qrDetectedCard'), list = $opt('qrDetectedList');
    if (!card || !list) return;
    if (detectedCodes.length <= 1) { card.style.display = 'none'; return; }
    card.style.display = '';
    const cnt = $opt('qrDetectedCount'); if (cnt) cnt.textContent = String(detectedCodes.length);
    list.textContent = '';
    detectedCodes.forEach((box, idx) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'qr-detected-item' + (idx === activeCodeIdx ? ' active' : '');
        btn.dataset.act = 'qrSelectDetected';
        btn.dataset.arg = String(idx);
        const name = document.createElement('span');
        name.textContent = `#${idx + 1} ${box.type === 'qr' ? '常规二维码' : box.type === 'barcode' ? '一维条形码' : '小程序太阳码'}`;
        const size = document.createElement('span');
        size.className = 'qr-detected-size';
        size.textContent = `${box.w}×${box.h}`;
        btn.appendChild(name); btn.appendChild(size);
        list.appendChild(btn);
    });
}

/** 原图/框选视图：展示完整原图 + 彩色识别框，支持点击切换与拖拽手动框选 */
function renderCropStage(): void {
    const stage = $opt('qrCropStage'), layer = $opt('qrCropBoxes'), img = $opt<HTMLImageElement>('qrCropImg'), host = $opt('qrViewCrop');
    if (!stage || !layer || !img || !host) return;
    if (!fullCanvas.width || !fullCanvas.height) return;
    if (img.src !== fullPreviewUrl) img.src = fullPreviewUrl;
    const availW = Math.max(60, host.clientWidth - 28), availH = Math.max(60, host.clientHeight - 28);
    const fw = fullCanvas.width, fh = fullCanvas.height;
    const s = Math.min(availW / fw, availH / fh);
    stage.style.width = Math.max(30, Math.round(fw * s)) + 'px';
    stage.style.height = Math.max(30, Math.round(fh * s)) + 'px';
    layer.textContent = '';
    detectedCodes.forEach((box, idx) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        const typeCls = box.type === 'qr' ? 'qr-box-qr' : box.type === 'barcode' ? 'qr-box-barcode' : 'qr-box-wxa';
        btn.className = 'qr-crop-box-btn ' + typeCls + (idx === activeCodeIdx ? ' active' : '');
        btn.dataset.act = 'qrSelectDetected';
        btn.dataset.arg = String(idx);
        btn.style.left = (box.x / fw * 100) + '%';
        btn.style.top = (box.y / fh * 100) + '%';
        btn.style.width = (box.w / fw * 100) + '%';
        btn.style.height = (box.h / fh * 100) + '%';
        const label = document.createElement('span');
        label.className = 'qr-crop-box-label';
        label.textContent = `#${idx + 1} ${box.type === 'qr' ? '常规码' : box.type === 'barcode' ? '条形码' : '太阳码'}`;
        btn.appendChild(label);
        layer.appendChild(btn);
    });
}

/** 重新扫描整张原图的所有码区域 */
export function qrRescan(): void {
    if (!fullCanvas.width) { toast('请先载入一张图片', 'error'); return; }
    scanAllCodes();
    if (detectedCodes.length >= 1) {
        activeCodeIdx = pickPreferredCodeIndex(detectedCodes);
        renderDetectedList();
        const b = detectedCodes[activeCodeIdx];
        applyRoi(b.x, b.y, b.w, b.h, b.type === 'qr' ? 'qr' : b.type === 'barcode' ? 'barcode' : 'parametric', b.angle ?? 0);
        if (detectedCodes.length >= 2) { viewMode = 'crop'; applyViewMode(); }
        renderCropStage();
        renderActivePreview();
        toast(`重新扫描完成：检测到 ${detectedCodes.length} 个码区域`, 'success');
    } else {
        activeCodeIdx = -1;
        renderDetectedList();
        applyRoi(0, 0, fullCanvas.width, fullCanvas.height, 'auto');
        renderCropStage();
        toast('未检出清晰多码框，已按整张原图识别', 'success');
    }
}

/** 忽略自动检测区域，使用整张原图识别 */
export function qrUseFullImage(): void {
    if (!fullCanvas.width) { toast('请先载入一张图片', 'error'); return; }
    activeCodeIdx = -1;
    const roi = $opt('qrCropRoi'); if (roi) roi.style.display = 'none';
    applyRoi(0, 0, fullCanvas.width, fullCanvas.height, 'auto');
    renderDetectedList();
    renderCropStage();
    toast('已使用整张原图进行识别', 'success');
}

function setSourceDrawable(drawable: HTMLImageElement | HTMLCanvasElement, _name: string, imageElId: string | null): void {
    const w0 = drawable instanceof HTMLImageElement ? (drawable.naturalWidth || drawable.width) : drawable.width;
    const h0 = drawable instanceof HTMLImageElement ? (drawable.naturalHeight || drawable.height) : drawable.height;
    if (!w0 || !h0) { toast('图片尺寸无效', 'error'); return; }
    const maxSide = 1280, s = Math.min(1, maxSide / Math.max(w0, h0));
    const fw = Math.max(1, Math.round(w0 * s)), fh = Math.max(1, Math.round(h0 * s));
    fullCanvas.width = fw; fullCanvas.height = fh;
    fullCtx.clearRect(0, 0, fw, fh);
    fullCtx.drawImage(drawable, 0, 0, fw, fh);
    const oScale = Math.min(1, 2560 / Math.max(w0, h0));
    origCanvas.width = Math.max(1, Math.round(w0 * oScale));
    origCanvas.height = Math.max(1, Math.round(h0 * oScale));
    origCtx.imageSmoothingEnabled = true;
    origCtx.imageSmoothingQuality = 'high';
    origCtx.clearRect(0, 0, origCanvas.width, origCanvas.height);
    origCtx.drawImage(drawable, 0, 0, origCanvas.width, origCanvas.height);
    sourceVersion++;
    logoModeManual = false;
    logoRoiCache = null;
    logoV9Cache = null;
    fullPreviewUrl = fullCanvas.toDataURL('image/png');
    $('qrOrigDimLabel').textContent = `${w0}×${h0}`;

    sourceImageElId = imageElId;
    // 不强行复位反相：深色底白码由 scanAllCodes 自动检出并同步 #qrInvert
    // 重新导入非画布来源时，复位「替换原图」开关
    if (!imageElId) {
        sourceImageElId = null;
        importMode = 'insert';
        sel('qrImportMode').value = 'insert';
    }
    syncInsertButtonLabel();

    // 新版：完整原图自动检测所有常规二维码与太阳码（多码海报自动切换原图/框选视图）
    scanAllCodes();
    if (detectedCodes.length >= 1) {
        activeCodeIdx = pickPreferredCodeIndex(detectedCodes);
        renderDetectedList();
        if (detectedCodes.length >= 2) {
            viewMode = 'crop';
            applyViewMode();
        }
        const b = detectedCodes[activeCodeIdx];
        applyRoi(b.x, b.y, b.w, b.h, b.type === 'qr' ? 'qr' : b.type === 'barcode' ? 'barcode' : 'parametric', b.angle ?? 0);
    } else {
        activeCodeIdx = -1;
        renderDetectedList();
        applyRoi(0, 0, fw, fh, null);
        toast('未检出清晰多码框，已按整张原图识别', 'success');
    }
    if (viewMode === 'crop') renderCropStage();
}

export function qrAutoColor(): void {
    if (!sourceInfo) { toast('请先载入一张二维码图片', 'error'); return; }
    scanOpts.color = sourceInfo.detectedHex;
    setColorPair('qrScanColor', 'qrScanColorHex', sourceInfo.detectedHex);
    runScan();
    toast(`已吸取原图主色 ${sourceInfo.detectedHex}`, 'success');
}

/* -------------------- 识码实时计算与预览 -------------------- */

function scheduleScan(delay = 60): void {
    if (scanTimer !== null) window.clearTimeout(scanTimer);
    scanTimer = window.setTimeout(() => { scanTimer = null; runScan(); }, delay);
}

function cropCircularLogoFromSource(cxNorm: number, cyNorm: number, radiusNorm: number, outSize = 320): string {
    const sw = sourceCanvas.width, sh = sourceCanvas.height;
    const c = document.createElement('canvas');
    c.width = outSize; c.height = outSize;
    const ctx = c.getContext('2d')!;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.beginPath(); ctx.arc(outSize / 2, outSize / 2, outSize / 2, 0, Math.PI * 2); ctx.closePath(); ctx.clip();
    const sx = cxNorm * sw, sy = cyNorm * sh, sr = Math.max(2, radiusNorm * Math.min(sw, sh));
    ctx.drawImage(sourceCanvas, sx - sr, sy - sr, sr * 2, sr * 2, 0, 0, outSize, outSize);
    return c.toDataURL('image/png');
}

/** 直接从原始未压缩分辨率原图裁取中心 Logo ROI（小标徽放大到 192–384px），避免 1280 工作原图与 512 工作图双重降采样丢失眼睛/细线 */
function attachHighResLogoRoi(info: QrImageInfo): QrImageInfo {
    const { x: rx, y: ry, w: rw, h: rh } = activeRoi;
    if (!fullCanvas.width || !origCanvas.width || !rw || !rh) return info;
    if (activeRectify) {
        const k = scanOpts.logoRadiusPct / 100;
        const fr = info.outerR * 2 * k * 1.32;
        if (fr < 6) return info;
        const srcX0 = Math.max(0, info.cx - fr), srcY0 = Math.max(0, info.cy - fr);
        const srcW = Math.max(12, Math.min(info.w - srcX0, fr * 2));
        const srcH = Math.max(12, Math.min(info.h - srcY0, fr * 2));
        const dw = 320, dh = Math.max(16, Math.round(dw * srcH / srcW));
        const roiKey = `v${sourceVersion}|rect:${activeRectify.kind}|${rx},${ry},${rw},${rh}|${srcX0.toFixed(1)},${srcY0.toFixed(1)},${srcW.toFixed(1)}|${scanOpts.invert}`;
        if (logoRoiCache?.key === roiKey) return { ...info, logoRoi: logoRoiCache.roi };

        const kOrig = origCanvas.width / fullCanvas.width;
        const workToOrig: Mat3 = [
            (rw / cachedWorkW) * kOrig, 0, rx * kOrig,
            0, (rh / cachedWorkH) * kOrig, ry * kOrig,
            0, 0, 1
        ];
        const logoToRect: Mat3 = [srcW / dw, 0, srcX0, 0, srcH / dh, srcY0, 0, 0, 1];
        const logoToOrig = mulMat3(mulMat3(workToOrig, activeRectify.rectToWork), logoToRect);
        const origData = origCtx.getImageData(0, 0, origCanvas.width, origCanvas.height).data;
        const warpedLogo = warpRgbaHomography(origData, origCanvas.width, origCanvas.height, logoToOrig, dw, dh);
        const roi: NonNullable<QrImageInfo['logoRoi']> = { data: warpedLogo, width: dw, height: dh, srcX0, srcY0, srcW, srcH };
        logoRoiCache = { key: roiKey, roi };
        return { ...info, logoRoi: roi };
    }
    const roiKey = `v${sourceVersion}|${fullCanvas.width}x${fullCanvas.height}|${rx},${ry},${rw},${rh}|${info.cx.toFixed(1)},${info.cy.toFixed(1)},${info.outerR.toFixed(1)}|${scanOpts.logoRadiusPct}`;
    if (logoRoiCache?.key === roiKey) return { ...info, logoRoi: logoRoiCache.roi };
    const k = scanOpts.logoRadiusPct / 100;
    const fcx = rx + (info.cx / Math.max(1, info.w)) * rw;
    const fcy = ry + (info.cy / Math.max(1, info.h)) * rh;
    // 1.32 倍半径留白：保证 v9 外环背景采样落在底板外白边而非周围深色码点上
    const fr = ((info.outerR * 2 * k) / Math.max(1, Math.min(info.w, info.h))) * Math.min(rw, rh) * 1.32;
    if (fr < 6) return info;
    const cx0 = Math.max(0, Math.floor(fcx - fr)), cy0 = Math.max(0, Math.floor(fcy - fr));
    const cx1 = Math.min(fullCanvas.width, Math.ceil(fcx + fr)), cy1 = Math.min(fullCanvas.height, Math.ceil(fcy + fr));
    const cw = cx1 - cx0, ch = cy1 - cy0;
    if (cw < 12 || ch < 12) return info;
    const kOrig = origCanvas.width / fullCanvas.width;
    const ox0 = Math.max(0, Math.floor(cx0 * kOrig)), oy0 = Math.max(0, Math.floor(cy0 * kOrig));
    const ox1 = Math.min(origCanvas.width, Math.ceil(cx1 * kOrig)), oy1 = Math.min(origCanvas.height, Math.ceil(cy1 * kOrig));
    const ow = Math.max(1, ox1 - ox0), oh = Math.max(1, oy1 - oy0);
    const dw = Math.round(Math.min(384, Math.max(192, Math.max(ow, oh) * 2)));
    const dh = Math.max(16, Math.round(dw * oh / ow));
    logoSourceCanvas.width = dw; logoSourceCanvas.height = dh;
    logoSourceCtx.imageSmoothingEnabled = true;
    logoSourceCtx.imageSmoothingQuality = 'high';
    logoSourceCtx.clearRect(0, 0, dw, dh);
    logoSourceCtx.drawImage(origCanvas, ox0, oy0, ow, oh, 0, 0, dw, dh);
    const data = logoSourceCtx.getImageData(0, 0, dw, dh).data;
    // srcX0/srcY0/srcW/srcH 保持为 info 工作图坐标（物理位置映射），logoRoi.data 内部像素坐标由采样端固定取整块 0..width/height
    const roi: NonNullable<QrImageInfo['logoRoi']> = {
        data, width: dw, height: dh,
        srcX0: (cx0 - rx) / rw * info.w, srcY0: (cy0 - ry) / rh * info.h,
        srcW: cw / rw * info.w, srcH: ch / rh * info.h
    };
    logoRoiCache = { key: roiKey, roi };
    return { ...info, logoRoi: roi };
}

function extractHighResBarcodeSource(): { data: Uint8ClampedArray; width: number; height: number } | undefined {
    const { x: rx, y: ry, w: rw, h: rh } = activeRoi;
    if (!fullCanvas.width || !origCanvas.width || !rw || !rh) return undefined;
    const kOrig = origCanvas.width / fullCanvas.width;
    const ox = Math.max(0, Math.floor(rx * kOrig));
    const oy = Math.max(0, Math.floor(ry * kOrig));
    const ow = Math.max(1, Math.min(origCanvas.width - ox, Math.round(rw * kOrig)));
    const oh = Math.max(1, Math.min(origCanvas.height - oy, Math.round(rh * kOrig)));
    const s = Math.min(1, 1600 / Math.max(ow, oh));
    const dw = Math.max(16, Math.round(ow * s));
    const dh = Math.max(8, Math.round(oh * s));
    barcodeCanvas.width = dw; barcodeCanvas.height = dh;
    barcodeCtx.imageSmoothingEnabled = true;
    barcodeCtx.imageSmoothingQuality = 'high';
    barcodeCtx.clearRect(0, 0, dw, dh);
    barcodeCtx.drawImage(origCanvas, ox, oy, ow, oh, 0, 0, dw, dh);
    return { data: barcodeCtx.getImageData(0, 0, dw, dh).data, width: dw, height: dh };
}

function runScan(): void {
    if (!sourceInfo) {
        scanResult = null; scanSvg = '';
        renderActivePreview();
        return;
    }
    const t0 = performance.now();
    if (workRgba && scanOpts.invert !== sourceInfoInvert) {
        evaluateWorkAndMaybeRectify(null);
    }
    const info = sourceInfo;
    if (!info) return;
    const thresh = Math.max(0.01, Math.min(0.99, scanOpts.threshold / 100));
    const autoClass = activeRectify
        ? {
            engine: activeRectify.kind === 'qr' ? 'qr' as const : 'parametric' as const,
            qrScore: 10, wxScore: 10, reason: 'rectified'
        }
        : (scanOpts.engine === 'auto' ? classifyAutoEngine(info, thresh, scanOpts.invert) : undefined);
    const engineForCache = autoClass ? autoClass.engine : scanOpts.engine;
    const isBarcodeEngine = engineForCache === 'barcode';

    const workInput: QrImageInfo = (!isBarcodeEngine && scanOpts.logoMode === 'vector')
        ? attachHighResLogoRoi(info) : info;
    const radiusNorm = (info.outerR * 2 * (scanOpts.logoRadiusPct / 100)) / Math.min(info.w, info.h);
    if (isBarcodeEngine) {
        extractedLogoDataUrl = '';
    } else if (activeRectify) {
        const sw = activeRectify.width, sh = activeRectify.height;
        const c = document.createElement('canvas');
        const outSize = 320;
        c.width = outSize; c.height = outSize;
        const ctx = c.getContext('2d')!;
        ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
        ctx.beginPath(); ctx.arc(outSize / 2, outSize / 2, outSize / 2, 0, Math.PI * 2); ctx.closePath(); ctx.clip();
        const rPx = Math.max(2, info.outerR * 2 * (scanOpts.logoRadiusPct / 100));
        const tmp = document.createElement('canvas');
        tmp.width = sw; tmp.height = sh;
        tmp.getContext('2d')!.putImageData(
            new ImageData(new Uint8ClampedArray(activeRectify.rectifiedRgba), sw, sh), 0, 0
        );
        ctx.drawImage(tmp, info.cx - rPx, info.cy - rPx, rPx * 2, rPx * 2, 0, 0, outSize, outSize);
        extractedLogoDataUrl = c.toDataURL('image/png');
    } else {
        extractedLogoDataUrl = cropCircularLogoFromSource(info.cx / info.w, info.cy / info.h, radiusNorm);
    }

    let logoHref: string | null = null;
    if (!isBarcodeEngine) {
        if (scanOpts.logoMode === 'original') logoHref = extractedLogoDataUrl;
        else if (scanOpts.logoMode === 'custom') logoHref = customLogoDataUrl || extractedLogoDataUrl;
    }

    const pad = Math.max(0, Math.min(256, scanOpts.padding));
    const scale = Math.min(512 / info.w, 512 / info.h);
    const v9Key = [
        sourceVersion, activeRectify ? `rect:${activeRectify.kind}` : 'raw',
        logoRoiCache?.key || `work:${info.w}x${info.h}`, engineForCache,
        info.cx.toFixed(1), info.cy.toFixed(1), info.outerR.toFixed(1),
        info.minX, info.minY, info.maxX, info.maxY,
        scanOpts.logoRadiusPct, scanResult?.center?.cx.toFixed(2) || '', scanResult?.center?.cy.toFixed(2) || '', scale.toFixed(5)
    ].join('|');
    let logoVectorCache = (!isBarcodeEngine && logoV9Cache?.key === v9Key)
        ? { primitives: logoV9Cache.primitives, logoTypeHint: logoV9Cache.logoTypeHint, pad: logoV9Cache.pad }
        : undefined;
    if (engineForCache !== 'barcode' && engineForCache !== 'auto' && !logoVectorCache && scanOpts.logoMode === 'vector' && (workInput.rgba || workInput.logoRoi)) {
        const roi = workInput.logoRoi;
        const args = computeLogoWorkArgs(workInput, { ...scanOpts }, engineForCache);
        const meta: { logoTypeHint?: 'vector' | 'photo' } = {};
        const prims = vectorizeCenterLogoCircle(
            workInput.rgba || roi!.data, workInput.rgba ? workInput.w : roi!.width, workInput.rgba ? workInput.h : roi!.height,
            args.cxWork, args.cyWork, args.logoRWork, scale,
            pad + (512 - info.w * scale) / 2, pad + (512 - info.h * scale) / 2,
            scanOpts.transparent, scanOpts.bgColor, roi, meta,
            { cx: scanResult?.center?.cx ?? args.cxWork, cy: scanResult?.center?.cy ?? args.cyWork, outerR: info.outerR }
        );
        if (prims && prims.length) {
            logoV9Cache = { key: v9Key, primitives: prims, logoTypeHint: meta.logoTypeHint, pad };
            logoVectorCache = { primitives: prims, logoTypeHint: meta.logoTypeHint, pad };
        } else {
            logoV9Cache = null;
        }
    }
    const barcodeSource = isBarcodeEngine ? extractHighResBarcodeSource() : undefined;
    const res = vectorizeImage(workInput, {
        ...scanOpts,
        logoHref,
        logoVectorCache,
        preclassifiedAuto: autoClass,
        ...(isBarcodeEngine ? {
            barcodeAngle: activeCodeAngle,
            barcodeSource,
            barcodeBox: barcodeSource ? { x: 0, y: 0, w: barcodeSource.width, h: barcodeSource.height } : undefined
        } : {})
    });
    res.pass2Used = Boolean(activeRectify);
    scanResult = res;
    scanSvg = qrSceneToSvg(res.scene);
    compareOrigUrl = buildCompareOrigUrl(info);
    const elapsed = Math.max(1, Math.round(performance.now() - t0));

    $('qrScanStatMatrix').textContent = res.order ? `${res.order}×${res.order}` : '-';
    $('qrOrderDetected').textContent = res.order ? `${res.order}×${res.order}` : '—';
    $('qrScanStatCount').textContent = String(res.primitiveCount);
    $('qrScanStatBytes').textContent = (scanSvg.length / 1024).toFixed(1) + ' KB';
    $('qrScanStatDetail').textContent = res.detail + (res.pass2Used ? ' · 已自动透视拉正' : '') + ` · 耗时 ${elapsed}ms`;
    $('qrPhotoHint').style.display = res.logoTypeHint === 'photo' && scanOpts.logoMode === 'vector' ? '' : 'none';
    if (res.engineUsed === 'qr' && res.effectiveLogoRadiusPct !== undefined && res.effectiveLogoRadiusPct < scanOpts.logoRadiusPct) {
        $('qrLogoRadiusVal').textContent = res.effectiveLogoRadiusPct.toFixed(1) + '%（上限）';
    } else {
        $('qrLogoRadiusVal').textContent = scanOpts.logoRadiusPct + '%';
    }
    const engineLabel = res.engineUsed === 'qr' ? '常规二维码' : res.engineUsed === 'parametric' ? '小程序太阳码' : res.engineUsed === 'barcode' ? '一维条形码' : '纯曲线追踪';
    $('qrEngineActualLabel').textContent = scanOpts.engine === 'auto'
        ? `自动识别为：${engineLabel}（结构特征优先 · 角落填充 ${(info.cornerFill * 100).toFixed(0)}%）`
        : `当前引擎：${engineLabel}`;

    // 引擎专属参数组按当前/实际引擎互斥展示
    syncEngineOptionBoxes(res.engineUsed);
    $('qrHeavyWarn').style.display = res.primitiveCount > 400 ? '' : 'none';
    if (res.primitiveCount > 400) {
        $('qrHeavyText').textContent = `当前识别出 ${res.primitiveCount} 个独立图元，插入画布将生成较多图层。可切换为连通块 / 合并轮廓，或直接插入：`;
        $('qrSwitchBlocksBtn').textContent = res.engineUsed === 'parametric' ? '切换为合并曲线轮廓' : '切换为 4-连通块';
    }

    if (activeTab === 'scan') renderActivePreview();
}

/** 滑块对比时：常规码裁剪原图码区四角铺满 pad..pad+512，与重建矢量严格 1:1 对齐 */
function buildCompareOrigUrl(info: QrImageInfo): string {
    let srcDrawable: HTMLCanvasElement = sourceCanvas;
    let sw = sourceCanvas.width, sh = sourceCanvas.height;
    if (activeRectify) {
        const tmp = document.createElement('canvas');
        tmp.width = activeRectify.width; tmp.height = activeRectify.height;
        tmp.getContext('2d')!.putImageData(
            new ImageData(new Uint8ClampedArray(activeRectify.rectifiedRgba), activeRectify.width, activeRectify.height),
            0, 0
        );
        srcDrawable = tmp;
        sw = tmp.width; sh = tmp.height;
    }
    if (!sw || !sh) return sourcePreviewUrl;
    let rx = 0, ry = 0, rw = sw, rh = sh;
    if (scanResult?.engineUsed === 'qr') {
        const kx = sw / Math.max(1, info.w), ky = sh / Math.max(1, info.h);
        const a = scanResult.anchor;
        if (a && scanResult.order && a.N > 7) {
            const N = scanResult.order;
            const m = (Math.hypot(a.TR.cx - a.TL.cx, a.TR.cy - a.TL.cy) +
                Math.hypot(a.BL.cx - a.TL.cx, a.BL.cy - a.TL.cy)) * 0.5 / (a.N - 7);
            rx = (a.TL.cx - 3.5 * m) * kx;
            ry = (a.TL.cy - 3.5 * m) * ky;
            rw = N * m * kx;
            rh = N * m * ky;
        } else if (info.maxX > info.minX && info.maxY > info.minY) {
            rx = info.minX * kx; ry = info.minY * ky;
            rw = (info.maxX - info.minX + 1) * kx;
            rh = (info.maxY - info.minY + 1) * ky;
        }
    }
    rx = clamp(rx, 0, sw - 1); ry = clamp(ry, 0, sh - 1);
    rw = clamp(rw, 1, sw - rx); rh = clamp(rh, 1, sh - ry);
    const cv = document.createElement('canvas');
    cv.width = 512; cv.height = 512;
    const ctx = cv.getContext('2d')!;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(srcDrawable, rx, ry, rw, rh, 0, 0, 512, 512);
    return cv.toDataURL('image/png');
}

function renderActivePreview(): void {
    const isGen = activeTab === 'gen';
    const svg = isGen ? (genKind === 'qr' ? genSvg : barcodeSvg) : scanSvg;
    const hasContent = isGen ? (genKind === 'qr' ? !!genResult : !!barcodeResult) : !!scanResult;
    const noFull = !isGen && viewMode === 'crop' && !fullCanvas.width;
    $('qrScanEmpty').style.display = ((!isGen && !hasContent && viewMode !== 'crop') || noFull) ? '' : 'none';
    $('qrStage').classList.toggle('qr-stage-empty', (!isGen && !hasContent && viewMode !== 'crop') || noFull);
    $<HTMLTextAreaElement>('qrSvgCodeArea').value = hasContent ? withXmlDeclaration(svg) : svg;

    // 同一 SVG 字符串同时挂到两个容器会产生重复渐变/裁剪 ID，url(#id) 会错指到隐藏容器导致渐变徽章空白
    if (viewMode === 'vector') {
        $('qrVectorHolder').innerHTML = svg;
        $('qrCompareVectorHolder').innerHTML = '';
    } else if (viewMode === 'compare') {
        $('qrCompareVectorHolder').innerHTML = svg;
        $('qrVectorHolder').innerHTML = '';
        // 原图与矢量图共用同一 SVG 坐标系（innerSize=512 + padding），确保滑块两侧 1:1 对齐
        const pad = Math.max(0, Math.min(256, scanOpts.padding));
        const inner = 512, total = inner + pad * 2;
        const alignQr = !isGen && scanResult?.engineUsed === 'qr';
        const origUrl = isGen ? genOrigUrl : (alignQr ? compareOrigUrl : sourcePreviewUrl);
        const iw = sourceInfo?.w || 512, ih = sourceInfo?.h || 512;
        const s = Math.min(inner / iw, inner / ih);
        const ox = alignQr ? pad : pad + (inner - iw * s) / 2;
        const oy = alignQr ? pad : pad + (inner - ih * s) / 2;
        const origSvg = $('qrCompareOrigSvg');
        origSvg.setAttribute('viewBox', `0 0 ${total} ${total}`);
        const origImg = document.getElementById('qrCompareOrigImg') as unknown as SVGImageElement;
        origImg.setAttribute('href', origUrl || '');
        origImg.setAttribute('x', String(ox));
        origImg.setAttribute('y', String(oy));
        origImg.setAttribute('width', String(alignQr ? inner : iw * s));
        origImg.setAttribute('height', String(alignQr ? inner : ih * s));
        applySplitPos();
    } else if (viewMode === 'crop') {
        renderCropStage();
    }
}

function applySplitPos(): void {
    $('qrCompareOrigTop').style.clipPath = `inset(0 ${100 - splitPos}% 0 0)`;
    $('qrSplitLine').style.left = splitPos + '%';
}

/** 图元过多时一键切换为连通块 / 合并曲线轮廓 */
export function qrSwitchToBlocks(): void {
    if (!scanResult || !sourceInfo) return;
    if (scanResult.engineUsed === 'qr' && scanOpts.qrStyle !== 'square') {
        scanOpts.qrStyle = 'square';
        sel('qrScanQrStyle').value = 'square';
        toast('已切换为 4-连通块矢量拆块', 'success');
    } else {
        // 已是连通块但仍很多（或太阳码圆点过多）：切换为纯曲线合并轮廓
        scanOpts.engine = 'contour';
        scanOpts.preserveEmblem = true;
        syncSeg('qrEngineSeg', 'data-engine', scanOpts.engine);
        toast('已切换为合并曲线轮廓模式（大幅减少独立图元）', 'success');
    }
    runScan();
}

/* -------------------- 原生元素构建：背景底板 + 前景矢量块打包 Group -------------------- */

function solidFill(color: string) {
    return makeFill({ mode: 'solid', color, enabled: true, alpha: 1 });
}

/** 把 QrFill（纯色或线性渐变）映射为 Canvas Studio 原生 Fill，解组后可单独调色/改色标 */
function qrFillToNative(fill: QrFill | undefined, fallback: string) {
    if (fill === 'none') return noFill();
    if (isQrRadialGradient(fill)) {
        const g = fill;
        const stops = g.stops.map(s => ({ color: s.color, pos: Math.max(0, Math.min(100, s.pos * 100)) }));
        return makeFill({
            mode: 'radial', enabled: true, alpha: 1, angle: 90, posX: g.cx * 100, posY: g.cy * 100,
            radialSizeX: g.r * 100, radialSizeY: g.r * 100,
            color: stops[0]?.color || fallback,
            start: stops[0]?.color || fallback,
            end: stops[stops.length - 1]?.color || fallback,
            stops
        });
    }
    if (isQrGradient(fill)) {
        const g = fill;
        // SVG (x1,y1)->(x2,y2) 与原生 angle 约定：dx=sin(rad), dy=-cos(rad)
        const rad = Math.atan2(g.x2 - g.x1, -(g.y2 - g.y1));
        const angle = ((rad * 180 / Math.PI) % 360 + 360) % 360;
        const stops = g.stops.map(s => ({ color: s.color, pos: Math.max(0, Math.min(100, s.pos * 100)) }));
        return makeFill({
            mode: 'linear', enabled: true, alpha: 1, angle, posX: 50, posY: 50,
            color: stops[0]?.color || fallback,
            start: stops[0]?.color || fallback,
            end: stops[stops.length - 1]?.color || fallback,
            stops
        });
    }
    return solidFill(fill || fallback);
}

/** 取 QrFill 的代表纯色（用于 line.color 等只接受字符串的字段） */
function qrFillColor(fill: QrFill | undefined, fallback: string): string {
    if (fill === 'none') return fallback;
    if (isQrGradient(fill)) return fill.stops[0]?.color || fallback;
    return fill || fallback;
}

function noFill() {
    return makeFill({ mode: 'solid', color: '#ffffff', enabled: false, alpha: 1 });
}

function strokeObj(color: string, width: number) {
    return { color, width: Math.max(0, width), style: 'solid' as const, align: 'center' as const, gradient: null };
}

function nodeToCurve(n: QrPathNode, ox: number, oy: number, sx: number, sy: number, minX: number, minY: number, w: number, h: number): CurveNode {
    const px = ox + n.x * sx, py = oy + n.y * sy;
    const ix = n.ix !== undefined ? ox + n.ix * sx : px, iy = n.iy !== undefined ? oy + n.iy * sy : py;
    const ox2 = n.ox !== undefined ? ox + n.ox * sx : px, oy2 = n.oy !== undefined ? oy + n.oy * sy : py;
    return {
        x: (px - minX) / w, y: (py - minY) / h,
        ix: (ix - minX) / w, iy: (iy - minY) / h,
        ox: (ox2 - minX) / w, oy: (oy2 - minY) / h,
        t: (n.nodeType === 'smooth' ? 'smooth' : 'cusp') as CurveNodeType
    };
}

function primitiveToElement(
    p: QrPrimitive, scene: QrVectorScene, originX: number, originY: number,
    sx: number, sy: number, groupId: string, zIndex: number, assetMap: Map<string, string>, seq: number
): CanvasElement | null {
    const strokeScale = visualStrokeScale(sx, sy);
    let out: CanvasElement | null = null;
    if (p.kind === 'rect') {
        const x = originX + p.x * sx, y = originY + p.y * sy;
        out = buildElement('rect', x, y);
        out.w = Math.max(0.5, p.w * sx); out.h = Math.max(0.5, p.h * sy);
        out.borderRadius = Math.max(0, Math.min(p.radius ? p.radius * strokeScale : 0, out.w / 2, out.h / 2));
        out.rotation = p.rotation || 0;
        out.fill = qrFillToNative(p.fill, scene.color);
        out.stroke = p.stroke && p.strokeWidth ? strokeObj(p.stroke, p.strokeWidth * strokeScale) : strokeObj(scene.color, 0);
        out.name = isQrGradient(p.fill) ? `渐变 Logo 底板 ${seq}` : `圆角块 ${seq}`;
    } else if (p.kind === 'circle') {
        // 圆点/圆环强制等半径正圆，杜绝任何目标尺寸比例差异把定位环中心小圆压扁成胶囊
        const w = Math.max(0.5, 2 * p.r * Math.min(sx, sy)), h = w;
        out = buildElement('circle', originX + p.cx * sx - w / 2, originY + p.cy * sy - h / 2);
        out.w = w; out.h = h;
        out.fill = qrFillToNative(p.fill, scene.color);
        out.stroke = p.stroke && p.strokeWidth ? strokeObj(p.stroke, p.strokeWidth * strokeScale) : strokeObj(scene.color, 0);
        out.name = isQrGradient(p.fill) ? `渐变 Logo 圆底 ${seq}` : (p.fill === 'none' ? `圆环 ${seq}` : `圆点 ${seq}`);
    } else if (p.kind === 'line') {
        const x1 = originX + p.x1 * sx, y1 = originY + p.y1 * sy, x2 = originX + p.x2 * sx, y2 = originY + p.y2 * sy;
        const cx = (x1 + x2) / 2, cy = (y1 + y2) / 2, len = Math.max(1, Math.hypot(x2 - x1, y2 - y1));
        const sw = Math.max(0.1, p.strokeWidth * strokeScale);
        out = buildElement('line', cx - len / 2, cy - sw / 2);
        out.w = len;
        out.line = makeLine({ style: 'solid', width: sw, color: p.color || scene.color, startCap: 'none', endCap: 'none' });
        out.h = lineHeightFor(out);
        out.y = cy - out.h / 2;
        out.rotation = Math.atan2(y2 - y1, x2 - x1) * 180 / Math.PI;
        out.fill = noFill();
        out.stroke = strokeObj(p.color || scene.color, 0);
        out.name = `圆头胶囊 ${seq}`;
    } else if (p.kind === 'path') {
        if (!p.rings.length || !p.rings[0].length) return null;
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        for (const ring of p.rings) {
            for (const n of ring) {
                const px = originX + n.x * sx, py = originY + n.y * sy;
                if (px < minX) minX = px; if (px > maxX) maxX = px;
                if (py < minY) minY = py; if (py > maxY) maxY = py;
            }
        }
        // 包围盒过小时围绕中心扩到最小 1px，保证节点比例坐标始终在 [0,1]
        if (maxX - minX < 1) { const c = (minX + maxX) / 2; minX = c - 0.5; maxX = c + 0.5; }
        if (maxY - minY < 1) { const c = (minY + maxY) / 2; minY = c - 0.5; maxY = c + 0.5; }
        const w = Math.max(1, maxX - minX), h = Math.max(1, maxY - minY);
        out = buildElement('curve', minX, minY);
        out.w = w; out.h = h;
        const nodes = p.rings[0].map(n => nodeToCurve(n, originX, originY, sx, sy, minX, minY, w, h));
        const subpaths = p.rings.slice(1).map(r => ({ nodes: r.map(n => nodeToCurve(n, originX, originY, sx, sy, minX, minY, w, h)) }));
        out.curve = {
            nodes, closed: true, filled: true, strokeOn: false,
            ...(subpaths.length ? { subpaths } : {}),
            ...(p.fillRule ? { fillRule: p.fillRule } : {})
        };
        out.fill = qrFillToNative(p.fill, scene.color);
        out.line = makeLine({ style: 'solid', width: 1, color: qrFillColor(p.fill, scene.color), startCap: 'none', endCap: 'none' });
        out.stroke = strokeObj(scene.color, 0);
        out.name = subpaths.length ? `连通矢量块（含孔洞）${seq}` : `矢量块 ${seq}`;
    } else if (p.kind === 'strokePath') {
        if (p.nodes.length < 2) return null;
        // 包围盒同时纳入锚点与贝塞尔控制柄，确保整条描边完全落在元素框内
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        const acc = (x: number, y: number): void => {
            const wx = originX + x * sx, wy = originY + y * sy;
            if (wx < minX) minX = wx; if (wx > maxX) maxX = wx;
            if (wy < minY) minY = wy; if (wy > maxY) maxY = wy;
        };
        for (const n of p.nodes) {
            acc(n.x, n.y);
            if (n.ix !== undefined && n.iy !== undefined) acc(n.ix, n.iy);
            if (n.ox !== undefined && n.oy !== undefined) acc(n.ox, n.oy);
        }
        if (maxX - minX < 1) { const c = (minX + maxX) / 2; minX = c - 0.5; maxX = c + 0.5; }
        if (maxY - minY < 1) { const c = (minY + maxY) / 2; minY = c - 0.5; maxY = c + 0.5; }
        const w = Math.max(1, maxX - minX), h = Math.max(1, maxY - minY);
        out = buildElement('curve', minX, minY);
        out.w = w; out.h = h;
        const nodes = p.nodes.map(n => nodeToCurve(n, originX, originY, sx, sy, minX, minY, w, h));
        out.curve = { nodes, closed: false, filled: false, strokeOn: true, lineCap: 'round' };
        out.fill = noFill();
        const sw = Math.max(0.1, p.strokeWidth * strokeScale);
        out.line = makeLine({ style: 'solid', width: sw, color: p.color || scene.color, startCap: 'none', endCap: 'none' });
        out.stroke = strokeObj(p.color || scene.color, 0);
        out.name = `弯曲胶囊 / 弧线 ${seq}`;
    } else if (p.kind === 'image') {
        const assetId = assetMap.get(p.href);
        if (!assetId) return null;
        const w = Math.max(1, p.w * sx), h = Math.max(1, p.h * sy);
        out = buildElement('image', originX + p.x * sx, originY + p.y * sy);
        out.w = w; out.h = h;
        out.image = { assetId, originalAssetId: assetId, crop: null, fit: 'cover' };
        out.fill = noFill();
        out.name = `二维码 Logo ${seq}`;
    } else if (p.kind === 'text') {
        const fs = Math.max(1, p.fontSize * Math.min(sx, sy));
        const anchorX = originX + p.x * sx, baselineY = originY + p.y * sy;
        const t = makeText({
            runs: [{ text: p.text, bold: false, italic: false, underline: false, color: '' }],
            fontSize: fs,
            fontFamily: p.fontFamily || 'OCR-B, monospace',
            align: p.textAlign || 'center',
            letterSpacing: (p.letterSpacing || 0) * Math.min(sx, sy),
            sizeMode: 'fixed'
        });
        // 用与画布 / SVG / PNG 导出相同的字体测量和基线公式，确保三端基线与居中完全一致
        const ctx = textMeasureCtx();
        const w = Math.max(4, canvasTextWidth(ctx, t, t.runs[0], p.text));
        const h = Math.max(4, fs * t.lineHeight);
        const x = p.textAlign === 'left' ? anchorX : p.textAlign === 'right' ? anchorX - w : anchorX - w / 2;
        out = buildElement('text', x, baselineY);
        out.w = w; out.h = h; out.text = t;
        ctx.font = `${t.fontWeight} ${fs}px ${t.fontFamily}`;
        const m = ctx.measureText('中文Hg');
        const ascent = m.fontBoundingBoxAscent || m.actualBoundingBoxAscent || fs * 0.85;
        const descent = m.fontBoundingBoxDescent || m.actualBoundingBoxDescent || fs * 0.15;
        const ink = textInkFit(out);
        out.y = baselineY - (ink.padTop + textLineBaseline(fs, t.lineHeight, ascent, descent));
        out.fill = qrFillToNative(p.fill, scene.color);
        out.stroke = strokeObj(scene.color, 0);
        out.name = `条码数字 ${seq}`;
    }
    if (out) {
        out.groupId = groupId;
        out.zIndex = zIndex;
        out.shadow = { enabled: false, type: 'drop', color: '#000000', x: 0, y: 4, blur: 10, opacity: 0.25 };
    }
    return out;
}

/** 把图片图元的 href 确保为圆形透明 PNG 并通过 putAsset 入库，返回 href → assetId 映射 */
async function prepareLogoAssets(scene: QrVectorScene): Promise<Map<string, string>> {
    const map = new Map<string, string>();
    const circleCache = new Map<string, string>();
    for (const p of scene.primitives) {
        if (p.kind !== 'image' || map.has(p.href)) continue;
        let circular = circleCache.get(p.href);
        if (!circular) {
            // 自定义 Logo 可能是矩形原图：统一圆形居中裁切为透明 PNG，保证画布各端无需额外蒙版即为正圆
            try {
                const img = await loadImage(p.href);
                const outSize = 360;
                const cv = document.createElement('canvas');
                cv.width = outSize; cv.height = outSize;
                const ctx = cv.getContext('2d')!;
                ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
                ctx.beginPath(); ctx.arc(outSize / 2, outSize / 2, outSize / 2, 0, Math.PI * 2); ctx.closePath(); ctx.clip();
                const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height, side = Math.max(1, Math.min(iw, ih));
                ctx.drawImage(img, (iw - side) / 2, (ih - side) / 2, side, side, 0, 0, outSize, outSize);
                circular = cv.toDataURL('image/png');
            } catch {
                circular = p.href;
            }
            circleCache.set(p.href, circular);
        }
        const assetId = uid('img');
        const ok = await putAsset(assetId, circular);
        if (!ok && !state.assets[assetId]) {
            throw new Error('Logo 图片写入本地资源库失败，请检查浏览器存储权限');
        }
        map.set(p.href, assetId);
    }
    return map;
}

async function insertSceneToCanvas(scene: QrVectorScene, targetPxRaw: number, mode: 'insert' | 'replace', replaceId: string | null): Promise<boolean> {
    const targetPx = clamp(Math.round(targetPxRaw) || 240, 64, 2000);
    const targetH = Math.round(targetPx * (scene.height / scene.width));
    let originX = 0, originY = 0, baseZ = nextZIndex();
    let replaceOld: CanvasElement | null = null;

    if (mode === 'replace' && replaceId) {
        const found = state.model.elements.find(e => e.id === replaceId && e.type === 'image');
        if (!found) { toast('要替换的原图片已不存在，已改为新建插入', 'error'); }
        else replaceOld = found;
    }
    if (replaceOld) {
        originX = replaceOld.x + replaceOld.w / 2 - targetPx / 2;
        originY = replaceOld.y + replaceOld.h / 2 - targetH / 2;
        baseZ = replaceOld.zIndex;
    } else {
        const pos = canvasCenterFor(targetPx, targetH);
        originX = pos.x; originY = pos.y;
    }

    let assetMap: Map<string, string>;
    try { assetMap = await prepareLogoAssets(scene); }
    catch (err) { toast((err as Error).message, 'error'); return false; }

    const groupId = uid('grp');
    const built: CanvasElement[] = [];
    let z = baseZ, seq = 1;
    if (scene.bgEnabled) {
        const bg = buildElement('rect', originX, originY);
        bg.w = targetPx; bg.h = targetH;
        bg.fill = solidFill(scene.bgColor);
        bg.stroke = strokeObj(scene.bgColor, 0);
        bg.name = '二维码背景底板';
        bg.groupId = groupId;
        bg.zIndex = z++;
        built.push(bg);
    }
    const sx = targetPx / scene.width, sy = targetH / scene.height;
    for (const p of scene.primitives) {
        const e = primitiveToElement(p, scene, originX, originY, sx, sy, groupId, z, assetMap, seq++);
        if (e) { built.push(e); z++; }
    }
    if (!built.length) { toast('没有可插入的矢量内容', 'error'); return false; }

    if (replaceOld) {
        const maxZ = state.model.elements.reduce((m, e) => Math.max(m, e.zIndex), baseZ);
        if (maxZ >= baseZ) {
            // 给新组腾出连续 zIndex 槽位，保持其余图层相对顺序不变
            const occupied = new Set(state.model.elements.filter(e => e !== replaceOld).map(e => e.zIndex));
            let shiftedZ = baseZ + built.length;
            const above = state.model.elements.filter(e => e !== replaceOld && e.zIndex >= baseZ).sort((a, b) => a.zIndex - b.zIndex);
            for (const e of above) { while (occupied.has(shiftedZ)) shiftedZ++; e.zIndex = shiftedZ; occupied.add(shiftedZ); shiftedZ++; }
        }
        const oldId = replaceOld.id;
        state.model.elements = state.model.elements.filter(e => e.id !== oldId);
        state.model.elements.forEach(e => { if (e.clipId === oldId) e.clipId = null; });
        sanitizeLightBindings(state.model.elements);
    }

    state.model.elements.push(...built);
    renderAll();
    setSelection(built.map(e => e.id));
    commit();
    $('qrModal').style.display = 'none';
    // 释放弹窗内残留的输入框焦点，避免紧接着按 Ctrl+Shift+G 解组被当作输入态忽略
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    const modeTip = replaceOld ? '已替换原图' : '已作为矢量组合插入';
    toast(`${modeTip}（共 ${built.length} 个原生元素已组合，Ctrl+Shift+G 解组后可逐个编辑）`, 'success');
    return true;
}

/** 兼容原 ACTIONS.insertQr：插入「生成二维码」标签页结果 */
export function insertQr(): Promise<void> {
    return runBusy(insertQrInner);
}

async function insertQrInner(): Promise<void> {
    runGen();
    if (genKind === 'barcode') {
        if (!barcodeResult) { toast('请输入有效的条码内容', 'error'); return; }
        await insertSceneToCanvas(barcodeResult.scene, clamp(num('qrBarcodeSize', 240), 64, 2000), 'insert', null);
        return;
    }
    if (!genResult) { toast('请输入要编码的文字（不超过 1500 字符）', 'error'); return; }
    await insertSceneToCanvas(genResult.scene, clamp(num('qrSize', genState.size), 64, 2000), 'insert', null);
}

export function insertQrScan(): Promise<void> {
    return runBusy(insertQrScanInner);
}

async function insertQrScanInner(): Promise<void> {
    if (!scanResult || scanResult.barcodeOk === false) {
        toast('未识别到有效矢量内容，无法插入画布', 'error');
        return;
    }
    const mode = importMode === 'replace' && sourceImageElId ? 'replace' : 'insert';
    await insertSceneToCanvas(scanResult.scene, num('qrScanSize', 300), mode, sourceImageElId);
}

export function insertQrActive(): Promise<void> {
    return activeTab === 'scan' ? insertQrScan() : insertQr();
}

/* -------------------- 出口 2：导出 SVG / 复制 SVG / 导出高清 PNG -------------------- */

function activeSvgInfo(): { svg: string; baseName: string; w: number; h: number } | null {
    if (activeTab === 'gen') {
        if (genKind === 'barcode') {
            if (!barcodeResult || !barcodeSvg) { toast('请先输入有效的条码内容', 'error'); return null; }
            return { svg: barcodeSvg, baseName: `条形码_${barcodeResult.format}`, w: barcodeResult.scene.width, h: barcodeResult.scene.height };
        }
        if (!genResult || !genSvg) { toast('请先输入有效的二维码内容', 'error'); return null; }
        return { svg: genSvg, baseName: `二维码_${genState.style}`, w: genResult.scene.width, h: genResult.scene.height };
    }
    if (!scanResult || !scanSvg) { toast('请先载入二维码图片并生成矢量结果', 'error'); return null; }
    return { svg: scanSvg, baseName: `识码矢量_${scanResult.engineUsed}`, w: scanResult.scene.width, h: scanResult.scene.height };
}

export function downloadQrSvg(): void {
    const info = activeSvgInfo();
    if (!info) return;
    // 跨软件兼容：文件下载补充 XML 声明（CorelDRAW / Illustrator / CAD 直接打开更规范）
    downloadBlob(new Blob([withXmlDeclaration(info.svg)], { type: 'image/svg+xml;charset=utf-8' }), info.baseName + '.svg');
    toast('SVG 文件已下载（纯净矢量，无调试线）', 'success');
}

export async function copyQrSvg(): Promise<void> {
    const info = activeSvgInfo();
    if (!info) return;
    const svg = withXmlDeclaration(info.svg);
    const ok = await copyTextToClipboard(svg);
    if (ok) toast(`SVG 代码已复制（${(info.svg.length / 1024).toFixed(1)} KB）`, 'success');
    else toast('复制失败，请切换到「SVG 源码」手动全选复制', 'error');
}

export function downloadQrPng(): void {
    const info = activeSvgInfo();
    if (!info) return;
    const size = clamp(Number(sel('qrPngSize').value) || 2048, 64, 4096);
    const w = size, h = Math.max(1, Math.round(size * (info.h / info.w)));
    const blobUrl = URL.createObjectURL(new Blob([withXmlDeclaration(info.svg)], { type: 'image/svg+xml;charset=utf-8' }));
    const img = new Image();
    img.onload = () => {
        const cv = document.createElement('canvas');
        cv.width = w; cv.height = h;
        const ctx = cv.getContext('2d')!;
        ctx.clearRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        URL.revokeObjectURL(blobUrl);
        cv.toBlob(b => {
            if (!b) { toast('PNG 编码失败，请尝试下载 SVG', 'error'); return; }
            downloadBlob(b, `${info.baseName}_${size}px.png`);
            toast(`已导出高清 PNG（${w}×${h}px）`, 'success');
        }, 'image/png');
    };
    img.onerror = () => { URL.revokeObjectURL(blobUrl); toast('PNG 导出失败，请下载 SVG', 'error'); };
    img.src = blobUrl;
}
