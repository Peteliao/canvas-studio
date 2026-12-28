/* 二维码工具：生成二维码（4-连通块原生可解组 Group）+ 图片识码转矢量（太阳码 / 常规码 / 纯曲线）+ 双出口导出
 * 本文件负责 DOM 弹窗、Canvas 像素提取、Logo 圆形裁切入库（putAsset）与原生元素 Group 构建；
 * 几何与识别算法位于 qr-core.ts / qr-vectorize.ts（纯函数、无 DOM）。 */
import { state } from './state';
import { $, $opt, clamp, downloadBlob, loadImage, toast, uid } from './utils';
import { buildElement, makeFill, makeLine, nextZIndex, sanitizeLightBindings, selectedEls } from './model';
import { lineHeightFor, visualStrokeScale } from './style';
import { renderAll } from './render';
import { commit } from './history';
import { setSelection } from './selection';
import { canvasCenterFor } from './view';
import { putAsset } from './db';
import { runBusy } from './busy';
import { openCanvasImagePicker } from './canvas-image-picker';
import { copyTextToClipboard } from './clipboard-utils';
import type { CanvasElement, CurveNode, CurveNodeType } from './types';
import {
    QrEcLevel, QrFill, QrGenerateResult, QrModuleStyle, QrPathNode, QrPrimitive, QrVectorScene,
    QR_DEMO_URL, buildQrScene, isQrGradient, qrMatrix, qrSceneToSvg, qrSvgMarkup, withXmlDeclaration
} from './qr-core';
import {
    DEFAULT_VECTORIZE_OPTIONS, DetectedCode, PixelImage, QrImageInfo, QrVectorizeOptions, QrVectorizeResult,
    analyzePixels, createSamplePosterPixels, createSampleWxacodePixels, createTinyDotWxacodePixels,
    detectAllCodesPixels, rasterizeQrMatrix, vectorizeImage
} from './qr-vectorize';

type QrTab = 'gen' | 'scan';
type QrView = 'vector' | 'compare' | 'code' | 'crop';

interface GenUiState {
    text: string; ec: QrEcLevel; style: QrModuleStyle;
    color: string; transparent: boolean; bgColor: string;
    margin: number; size: number; redrawFinders: boolean;
}

const genState: GenUiState = {
    text: QR_DEMO_URL, ec: 'M', style: 'blocks',
    color: '#1c2230', transparent: false, bgColor: '#ffffff',
    margin: 24, size: 240, redrawFinders: true
};

const scanOpts: QrVectorizeOptions = { ...DEFAULT_VECTORIZE_OPTIONS, logoMode: 'vector', padding: 24, color: '#1c2230' };

let activeTab: QrTab = 'gen';
let viewMode: QrView = 'vector';
let importMode: 'insert' | 'replace' = 'insert';
let splitPos = 50;
let bound = false;
let sourceImageElId: string | null = null;
let candidateImageElId: string | null = null;
let customLogoDataUrl: string | null = null;
let extractedLogoDataUrl: string | null = null;
let sourcePreviewUrl = '';
let sourceInfo: QrImageInfo | null = null;
let scanResult: QrVectorizeResult | null = null;
let scanSvg = '';
let genResult: QrGenerateResult | null = null;
let genSvg = '';
let genOrigUrl = '';
let scanTimer: number | null = null;
/** 多码检测：完整原图（最大边 1280）与自动识别出的所有码区域 */
let fullPreviewUrl = '';
let detectedCodes: DetectedCode[] = [];
let activeCodeIdx = -1;
let draggingRoi = false;

const fullCanvas = document.createElement('canvas');
const fullCtx = fullCanvas.getContext('2d', { willReadFrequently: true })!;
/** 当前 ROI 裁剪图（原图坐标系下），workCanvas 由其缩放到最长边 512 */
const sourceCanvas = document.createElement('canvas');
const sourceCtx = sourceCanvas.getContext('2d', { willReadFrequently: true })!;
const workCanvas = document.createElement('canvas');
const workCtx = workCanvas.getContext('2d', { willReadFrequently: true })!;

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
    inp('qrSize').addEventListener('input', () => { genState.size = clamp(num('qrSize', 240), 64, 2000); });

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
    inp('qrInvert').addEventListener('change', () => { scanOpts.invert = checked('qrInvert'); runScan(); });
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
    sel('qrPrimitiveType').addEventListener('change', () => { scanOpts.primitiveType = sel('qrPrimitiveType').value === 'line' ? 'line' : 'rect'; runScan(); });
    inp('qrUnitScale').addEventListener('input', () => { scanOpts.unitScale = clamp(num('qrUnitScale', 1), 0.5, 2); scheduleScan(); });
    sel('qrScanQrStyle').addEventListener('change', () => {
        const v = sel('qrScanQrStyle').value;
        scanOpts.qrStyle = v === 'rounded' || v === 'dots' ? v : 'square';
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
    $('qrGenPanel').style.display = activeTab === 'gen' ? '' : 'none';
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

export function setQrGenStyle(style: string): void {
    genState.style = style === 'rounded' || style === 'dots' ? style : 'blocks';
    syncSeg('qrGenStyleSeg', 'data-style', genState.style);
    runGen();
}

export function setQrEngine(engine: string): void {
    const ok = engine === 'parametric' || engine === 'qr' || engine === 'contour' ? engine : 'auto';
    scanOpts.engine = ok;
    // 引擎切换时分别记忆并切换保护区半径（太阳码 21% / 常规码 11%）
    const isQr = ok === 'qr' || (ok === 'auto' && !!sourceInfo?.likelyQr);
    scanOpts.logoRadiusPct = isQr ? scanOpts.qrLogoRadiusPct : scanOpts.wxaLogoRadiusPct;
    syncSeg('qrEngineSeg', 'data-engine', ok);
    syncScanUiFromState();
    if (sourceInfo) runScan();
}

export function setQrLogoMode(mode: string): void {
    const modes = ['original', 'none', 'vector', 'blank', 'custom'];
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

function runGen(): void {
    genState.text = $<HTMLTextAreaElement>('qrText').value;
    const res = buildQrScene({
        text: genState.text, ec: genState.ec, style: genState.style,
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

/** 同步识码相关 UI 控件到 scanOpts（不触发重算，供内部切换 ROI / 示例时调用） */
function syncScanUiFromState(): void {
    syncSeg('qrEngineSeg', 'data-engine', scanOpts.engine);
    syncSeg('qrLogoModeSeg', 'data-logo', scanOpts.logoMode);
    $('qrCustomLogoRow').style.display = scanOpts.logoMode === 'custom' ? '' : 'none';
    $('qrLogoRadiusRow').style.display = scanOpts.logoMode === 'none' ? 'none' : '';
    inp('qrLogoRadius').value = String(scanOpts.logoRadiusPct);
    $('qrLogoRadiusVal').textContent = scanOpts.logoRadiusPct + '%';
    syncTransparentRows();
}

/** 对完整原图执行多码检测（自适应阈值通道 + 全局颜色距离通道） */
function scanAllCodes(): void {
    const fw = fullCanvas.width, fh = fullCanvas.height;
    if (!fw || !fh) { detectedCodes = []; return; }
    const data = fullCtx.getImageData(0, 0, fw, fh).data;
    detectedCodes = detectAllCodesPixels(data, fw, fh, { threshold: scanOpts.threshold, invert: scanOpts.invert });
}

/** 自动检测常规码中心是否存在彩色饱和徽章或白底留空，决定是否启用纯矢量中心 Logo */
function detectCenterBadge(): boolean {
    const cw = sourceCanvas.width, ch = sourceCanvas.height;
    if (!cw || !ch) return false;
    const rCheck = Math.max(8, Math.round(Math.min(cw, ch) * 0.08));
    const x0 = Math.max(0, Math.round(cw / 2 - rCheck)), y0 = Math.max(0, Math.round(ch / 2 - rCheck));
    const rw = Math.min(cw - x0, rCheck * 2), rh = Math.min(ch - y0, rCheck * 2);
    if (rw <= 0 || rh <= 0) return false;
    const d = sourceCtx.getImageData(x0, y0, rw, rh).data;
    let satCnt = 0, whiteCnt = 0, tot = 0;
    for (let i = 0; i < d.length; i += 16) {
        const r = d[i], g = d[i + 1], b = d[i + 2];
        const maxC = Math.max(r, g, b), minC = Math.min(r, g, b);
        if (maxC - minC > 30) satCnt++;
        if (r > 230 && g > 230 && b > 230) whiteCnt++;
        tot++;
    }
    return tot > 0 && (satCnt / tot > 0.35 || whiteCnt / tot > 0.65);
}

/** 把完整原图中的矩形区域作为当前识别 ROI，重新分析并矢量化 */
function applyRoi(x: number, y: number, w: number, h: number, forcedEngine: 'qr' | 'parametric' | 'auto' | null): void {
    const fw = fullCanvas.width, fh = fullCanvas.height;
    if (!fw || !fh) return;
    const fx = clamp(Math.round(x), 0, Math.max(0, fw - 16));
    const fy = clamp(Math.round(y), 0, Math.max(0, fh - 16));
    const rw = Math.max(16, Math.min(fw - fx, Math.round(w)));
    const rh = Math.max(16, Math.min(fh - fy, Math.round(h)));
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
    sourceInfo = analyzePixels(d, workW, workH, scanOpts.invert);
    if (sourceInfo.detectedHex) {
        scanOpts.color = sourceInfo.detectedHex;
        setColorPair('qrScanColor', 'qrScanColorHex', sourceInfo.detectedHex);
    }
    // 新版：分离保护区半径 + hasCenterBadge 自动决定是否启用中心矢量 Logo
    const hasCenterBadge = detectCenterBadge();
    const isQr = forcedEngine
        ? (forcedEngine === 'qr' || (forcedEngine === 'auto' && sourceInfo.likelyQr))
        : sourceInfo.likelyQr;
    scanOpts.logoRadiusPct = isQr ? scanOpts.qrLogoRadiusPct : scanOpts.wxaLogoRadiusPct;
    if (forcedEngine) {
        scanOpts.engine = forcedEngine;
        if (forcedEngine !== 'auto') {
            scanOpts.logoMode = isQr ? (hasCenterBadge ? 'vector' : 'none') : 'vector';
        }
        syncScanUiFromState();
    }
    runScan();
}

/** 点击识别框 / 列表切换当前矢量化目标码 */
export function selectDetectedCode(idx: number): void {
    const box = detectedCodes[idx];
    if (!box) return;
    activeCodeIdx = idx;
    const roi = $opt('qrCropRoi'); if (roi) roi.style.display = 'none';
    applyRoi(box.x, box.y, box.w, box.h, box.type === 'qr' ? 'qr' : 'parametric');
    renderDetectedList();
    renderCropStage();
    toast(`已切换至 #${idx + 1} ${box.type === 'qr' ? '常规二维码' : '小程序太阳码'}`, 'success');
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
        name.textContent = `#${idx + 1} ${box.type === 'qr' ? '常规二维码' : '小程序太阳码'}`;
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
        btn.className = 'qr-crop-box-btn ' + (box.type === 'qr' ? 'qr-box-qr' : 'qr-box-wxa') + (idx === activeCodeIdx ? ' active' : '');
        btn.dataset.act = 'qrSelectDetected';
        btn.dataset.arg = String(idx);
        btn.style.left = (box.x / fw * 100) + '%';
        btn.style.top = (box.y / fh * 100) + '%';
        btn.style.width = (box.w / fw * 100) + '%';
        btn.style.height = (box.h / fh * 100) + '%';
        const label = document.createElement('span');
        label.className = 'qr-crop-box-label';
        label.textContent = `#${idx + 1} ${box.type === 'qr' ? '常规码' : '太阳码'}`;
        btn.appendChild(label);
        layer.appendChild(btn);
    });
}

/** 重新扫描整张原图的所有码区域 */
export function qrRescan(): void {
    if (!fullCanvas.width) { toast('请先载入一张图片', 'error'); return; }
    scanAllCodes();
    if (detectedCodes.length >= 1) {
        activeCodeIdx = 0;
        renderDetectedList();
        const b = detectedCodes[0];
        applyRoi(b.x, b.y, b.w, b.h, b.type === 'qr' ? 'qr' : 'parametric');
        if (detectedCodes.length >= 2) { viewMode = 'crop'; applyViewMode(); }
        renderCropStage();
        renderActivePreview();
        toast(`重新扫描完成：检测到 ${detectedCodes.length} 个码区域`, 'success');
    } else {
        activeCodeIdx = -1;
        renderDetectedList();
        applyRoi(0, 0, fullCanvas.width, fullCanvas.height, 'auto');
        renderCropStage();
        toast('未检测到独立码区域，已使用整张原图识别', 'error');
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
    fullPreviewUrl = fullCanvas.toDataURL('image/png');
    $('qrOrigDimLabel').textContent = `${w0}×${h0}`;

    sourceImageElId = imageElId;
    scanOpts.invert = false;
    if (checked('qrInvert')) inp('qrInvert').checked = false;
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
        activeCodeIdx = 0;
        renderDetectedList();
        if (detectedCodes.length >= 2) {
            viewMode = 'crop';
            applyViewMode();
        }
        const b = detectedCodes[0];
        applyRoi(b.x, b.y, b.w, b.h, b.type === 'qr' ? 'qr' : 'parametric');
    } else {
        activeCodeIdx = -1;
        renderDetectedList();
        applyRoi(0, 0, fw, fh, null);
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

function runScan(): void {
    if (!sourceInfo) {
        scanResult = null; scanSvg = '';
        renderActivePreview();
        return;
    }
    const t0 = performance.now();
    const info = sourceInfo;
    // 分析始终以非反转场做定位特征判定？invert 开关直接作用于墨量场（用户明确勾选时反转）
    const workInput: QrImageInfo = info;
    const radiusNorm = (info.outerR * 2 * (scanOpts.logoRadiusPct / 100)) / Math.min(info.w, info.h);
    extractedLogoDataUrl = cropCircularLogoFromSource(info.cx / info.w, info.cy / info.h, radiusNorm);

    let logoHref: string | null = null;
    if (scanOpts.logoMode === 'original') logoHref = extractedLogoDataUrl;
    else if (scanOpts.logoMode === 'custom') logoHref = customLogoDataUrl || extractedLogoDataUrl;

    const res = vectorizeImage(workInput, { ...scanOpts, logoHref });
    scanResult = res;
    scanSvg = qrSceneToSvg(res.scene);
    const elapsed = Math.max(1, Math.round(performance.now() - t0));

    $('qrScanStatMatrix').textContent = res.order ? `${res.order}×${res.order}` : '-';
    $('qrOrderDetected').textContent = res.order ? `${res.order}×${res.order}` : '—';
    $('qrScanStatCount').textContent = String(res.primitiveCount);
    $('qrScanStatBytes').textContent = (scanSvg.length / 1024).toFixed(1) + ' KB';
    $('qrScanStatDetail').textContent = res.detail + ` · 耗时 ${elapsed}ms`;
    const engineLabel = res.engineUsed === 'qr' ? '常规二维码' : res.engineUsed === 'parametric' ? '小程序太阳码' : '纯曲线追踪';
    $('qrEngineActualLabel').textContent = scanOpts.engine === 'auto'
        ? `自动识别为：${engineLabel}（角落填充 ${(info.cornerFill * 100).toFixed(0)}%）`
        : `当前引擎：${engineLabel}`;

    // 常规码参数组仅在 QR 引擎生效时展示
    $('qrScanQrOpts').style.display = res.engineUsed === 'qr' ? '' : 'none';
    $('qrHeavyWarn').style.display = res.primitiveCount > 400 ? '' : 'none';
    if (res.primitiveCount > 400) {
        $('qrHeavyText').textContent = `当前识别出 ${res.primitiveCount} 个独立图元，插入画布将生成较多图层。可切换为连通块 / 合并轮廓，或直接插入：`;
        $('qrSwitchBlocksBtn').textContent = res.engineUsed === 'parametric' ? '切换为合并曲线轮廓' : '切换为 4-连通块';
    }

    if (activeTab === 'scan') renderActivePreview();
}

function renderActivePreview(): void {
    const isGen = activeTab === 'gen';
    const svg = isGen ? genSvg : scanSvg;
    const hasContent = isGen ? !!genResult : !!scanResult;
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
        const origUrl = isGen ? genOrigUrl : sourcePreviewUrl;
        // 原图与矢量图共用同一 SVG 坐标系（innerSize=512 + padding），确保滑块两侧 1:1 对齐
        const pad = Math.max(0, Math.min(256, scanOpts.padding));
        const inner = 512, total = inner + pad * 2;
        const iw = sourceInfo?.w || 512, ih = sourceInfo?.h || 512;
        const s = Math.min(inner / iw, inner / ih);
        const ox = pad + (inner - iw * s) / 2, oy = pad + (inner - ih * s) / 2;
        const origSvg = $('qrCompareOrigSvg');
        origSvg.setAttribute('viewBox', `0 0 ${total} ${total}`);
        const origImg = document.getElementById('qrCompareOrigImg') as unknown as SVGImageElement;
        origImg.setAttribute('href', origUrl || '');
        origImg.setAttribute('x', String(ox));
        origImg.setAttribute('y', String(oy));
        origImg.setAttribute('width', String(iw * s));
        origImg.setAttribute('height', String(ih * s));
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
        t: 'cusp' as CurveNodeType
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
        out.curve = { nodes, closed: true, filled: true, strokeOn: false, ...(subpaths.length ? { subpaths } : {}) };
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
    if (!genResult) { toast('请输入要编码的文字（不超过 1500 字符）', 'error'); return; }
    await insertSceneToCanvas(genResult.scene, clamp(num('qrSize', genState.size), 64, 2000), 'insert', null);
}

export function insertQrScan(): Promise<void> {
    return runBusy(insertQrScanInner);
}

async function insertQrScanInner(): Promise<void> {
    if (!scanResult) { toast('请先上传、粘贴或选择一张二维码图片进行识别', 'error'); return; }
    const mode = importMode === 'replace' && sourceImageElId ? 'replace' : 'insert';
    await insertSceneToCanvas(scanResult.scene, num('qrScanSize', 300), mode, sourceImageElId);
}

export function insertQrActive(): Promise<void> {
    return activeTab === 'scan' ? insertQrScan() : insertQr();
}

/* -------------------- 出口 2：导出 SVG / 复制 SVG / 导出高清 PNG -------------------- */

function activeSvgInfo(): { svg: string; baseName: string; w: number; h: number } | null {
    if (activeTab === 'gen') {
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
