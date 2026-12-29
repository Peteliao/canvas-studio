/* 打印（Ctrl/⌘+P）：打印设置与实时预览弹窗 + 动态 @page 纯净矢量印刷管线（无整页低清截图） */
import { state } from './state';
import { $opt, toast } from './utils';
import { exportBoundsFor, exportElementsFor } from './exporter';
import { buildSVG } from './vector-export';
import {
    DEFAULT_PRINT_SETTINGS, MM_PER_PX, PRINT_MARGIN_MM, PRINT_PAPER_LABELS,
    planPrint, printPageCss
} from './print-core';
import type {
    PrintFit, PrintMargin, PrintNup, PrintOrientation, PrintPaper, PrintPlan, PrintRange, PrintSettings, PrintSheet
} from './print-core';
import type { CanvasElement } from './types';

function val(id: string, fallback: string): string {
    return $opt<HTMLSelectElement>(id)?.value || fallback;
}

function checked(id: string, fallback: boolean): boolean {
    const el = $opt<HTMLInputElement>(id);
    return el ? el.checked : fallback;
}

export function readPrintSettings(): PrintSettings {
    return {
        range: val('printRange', DEFAULT_PRINT_SETTINGS.range) as PrintRange,
        paper: val('printPaper', DEFAULT_PRINT_SETTINGS.paper) as PrintPaper,
        orientation: val('printOrientation', DEFAULT_PRINT_SETTINGS.orientation) as PrintOrientation,
        fit: val('printFit', DEFAULT_PRINT_SETTINGS.fit) as PrintFit,
        margin: val('printMargin', DEFAULT_PRINT_SETTINGS.margin) as PrintMargin,
        nup: Number(val('printNup', '1')) as PrintNup,
        cropMarks: checked('printCropMarks', DEFAULT_PRINT_SETTINGS.cropMarks),
        background: checked('printBackground', DEFAULT_PRINT_SETTINGS.background),
        grayscale: checked('printGrayscale', DEFAULT_PRINT_SETTINGS.grayscale)
    };
}

interface PrintJob {
    plan: PrintPlan;
    elements: CanvasElement[];
    settings: PrintSettings;
    warnings: string[];
}

function currentJob(): PrintJob {
    const settings = readPrintSettings();
    const warnings: string[] = [];
    const canvasBounds = { x: 0, y: 0, w: state.model.canvas.w, h: state.model.canvas.h };
    let bounds = canvasBounds;
    let elements = exportElementsFor('canvas');
    if (settings.range === 'selection') {
        const sel = exportBoundsFor('selection');
        if (sel) {
            bounds = sel;
            elements = exportElementsFor('selection');
        } else {
            warnings.push('当前没有选中物件，已回退为整张画布');
        }
    }
    const plan = planPrint(settings, bounds);
    return { plan, elements, settings, warnings: [...warnings, ...plan.warnings] };
}

function svgDataForCell(job: PrintJob, source: { x: number; y: number; w: number; h: number }): string {
    if (!(source.w > 0) || !(source.h > 0)) return '';
    return buildSVG({
        bounds: { x: source.x, y: source.y, w: source.w, h: source.h },
        elements: job.elements,
        transparent: !job.settings.background
    });
}

function overlaySvg(sheet: PrintSheet, showGuides: boolean): string {
    const parts: string[] = [];
    if (showGuides) {
        for (const c of sheet.cells) {
            parts.push(`<rect x="${c.xMm.toFixed(2)}" y="${c.yMm.toFixed(2)}" width="${c.wMm.toFixed(2)}" height="${c.hMm.toFixed(2)}" fill="none" stroke="var(--primary)" stroke-width="0.35" stroke-dasharray="1.8 1.2" vector-effect="non-scaling-stroke"/>`);
        }
    }
    for (const m of sheet.cropMarks) {
        parts.push(`<line x1="${m.x1.toFixed(2)}" y1="${m.y1.toFixed(2)}" x2="${m.x2.toFixed(2)}" y2="${m.y2.toFixed(2)}" stroke="#111" stroke-width="0.25"/>`);
    }
    if (!parts.length) return '';
    return `<svg class="print-overlay" viewBox="0 0 ${sheet.wMm} ${sheet.hMm}" preserveAspectRatio="none" aria-hidden="true">${parts.join('')}</svg>`;
}

function previewSheetHtml(sheet: PrintSheet, job: PrintJob, k: number): string {
    const cells = sheet.cells.map(cell => {
        const svg = svgDataForCell(job, cell.source);
        const style = `left:${(cell.xMm * k).toFixed(2)}px;top:${(cell.yMm * k).toFixed(2)}px;width:${(cell.wMm * k).toFixed(2)}px;height:${(cell.hMm * k).toFixed(2)}px;${cell.clip ? 'overflow:hidden;' : ''}`;
        return `<div class="print-preview-cell" style="${style}">${svg}</div>`;
    }).join('');
    return `<div class="print-preview-sheet" style="width:${(sheet.wMm * k).toFixed(2)}px;height:${(sheet.hMm * k).toFixed(2)}px">${cells}${overlaySvg(sheet, true)}</div>`;
}

function orientationLabel(plan: PrintPlan): string {
    return plan.orientation === 'landscape' ? '横向' : '纵向';
}

/** 刷新打印预览与参数摘要 */
export function refreshPrintPreview(): void {
    const host = $opt('printPreview');
    if (!host) return;
    const job = currentJob();
    const { plan, settings } = job;
    const availW = Math.max(220, (host.clientWidth || 480) - 24);
    const k = Math.min(availW / plan.paperWmm, 1.35);
    const sheets = plan.sheets.map(sheet => previewSheetHtml(sheet, job, k)).join('');
    host.innerHTML = sheets;
    host.classList.toggle('print-grayscale', settings.grayscale);
    const info = $opt('printPreviewInfo');
    if (info) {
        const pct = Math.round((plan.scale / MM_PER_PX) * 1000) / 10;
        const paperLabel = settings.paper === 'canvas'
            ? `画布尺寸 ${plan.paperWmm.toFixed(1)} × ${plan.paperHmm.toFixed(1)} mm`
            : `${PRINT_PAPER_LABELS[settings.paper].split(' (')[0]} ${orientationLabel(plan)} · ${plan.paperWmm.toFixed(0)} × ${plan.paperHmm.toFixed(0)} mm`;
        const lines = [
            `${paperLabel} · 共 ${plan.pageCount} 页 / ${plan.sheetCount} 张 · 缩放 ${pct}%`,
            `边距 ${PRINT_MARGIN_MM[settings.margin]} mm · ${settings.fit === 'fit' ? '适应纸张' : settings.fit === 'actual' ? '100% 实寸' : '铺满纸张'}${settings.nup > 1 ? ` · ${settings.nup}-up 拼版` : ''}`
        ];
        if (job.warnings.length) lines.push(`⚠ ${job.warnings.join('；')}`);
        info.textContent = lines.join('\n');
        info.classList.toggle('has-warning', job.warnings.length > 0);
    }
    const printBtn = $opt<HTMLButtonElement>('printNowBtn');
    if (printBtn) printBtn.disabled = !plan.sheets.some(s => s.cells.length > 0);
}

let previewTimer: number | undefined;
function schedulePreview(): void {
    if (previewTimer !== undefined) window.clearTimeout(previewTimer);
    previewTimer = window.setTimeout(() => { previewTimer = undefined; refreshPrintPreview(); }, 30);
}

export function openPrintModal(): void {
    const modal = $opt('printModal');
    if (!modal) return;
    const exportModal = $opt('exportModal');
    if (exportModal && exportModal.style.display === 'flex') exportModal.style.display = 'none';
    modal.style.display = 'flex';
    refreshPrintPreview();
}

/** 清理临时打印载体与动态 @page 规则 */
export function cleanupPrint(): void {
    const root = document.getElementById('printRoot');
    if (root) root.remove();
    const style = document.getElementById('printPageStyle');
    if (style) style.remove();
    document.documentElement.classList.remove('printing-now');
}

function buildPrintSheet(sheet: PrintSheet, job: PrintJob): HTMLElement {
    const sheetEl = document.createElement('div');
    sheetEl.className = 'print-sheet';
    sheetEl.style.width = `${sheet.wMm}mm`;
    sheetEl.style.height = `${sheet.hMm}mm`;
    for (const cell of sheet.cells) {
        const cellEl = document.createElement('div');
        cellEl.className = 'print-cell';
        cellEl.style.left = `${cell.xMm}mm`;
        cellEl.style.top = `${cell.yMm}mm`;
        cellEl.style.width = `${cell.wMm}mm`;
        cellEl.style.height = `${cell.hMm}mm`;
        if (cell.clip) cellEl.style.overflow = 'hidden';
        cellEl.innerHTML = svgDataForCell(job, cell.source);
        const svg = cellEl.querySelector('svg');
        if (svg) {
            svg.setAttribute('width', '100%');
            svg.setAttribute('height', '100%');
            svg.setAttribute('preserveAspectRatio', 'none');
            svg.style.display = 'block';
            svg.style.width = '100%';
            svg.style.height = '100%';
        }
        sheetEl.appendChild(cellEl);
    }
    if (sheet.cropMarks.length) {
        const wrap = document.createElement('div');
        wrap.innerHTML = overlaySvg({ ...sheet, cells: [] }, false);
        const overlay = wrap.firstElementChild;
        if (overlay) {
            overlay.classList.add('print-overlay');
            sheetEl.appendChild(overlay);
        }
    }
    return sheetEl;
}

/** 构建临时 #printRoot 矢量载体与动态 @page 规则；返回打印方案 */
export function preparePrintRoot(): PrintPlan {
    const job = currentJob();
    if (!job.plan.sheets.some(s => s.cells.length > 0)) throw new Error('没有可打印的内容');
    cleanupPrint();
    const root = document.createElement('div');
    root.id = 'printRoot';
    if (job.settings.grayscale) root.classList.add('print-grayscale');
    for (const sheet of job.plan.sheets) root.appendChild(buildPrintSheet(sheet, job));
    document.body.appendChild(root);
    const style = document.createElement('style');
    style.id = 'printPageStyle';
    style.textContent = printPageCss(job.plan);
    document.head.appendChild(style);
    document.documentElement.classList.add('printing-now');
    return job.plan;
}

/** 立即打印：构建 #printRoot 矢量载体 + 动态 @page，调用系统打印，结束后自动清理 */
export async function doPrint(): Promise<void> {
    if (typeof document.fonts !== 'undefined' && document.fonts.ready) await document.fonts.ready;
    try { preparePrintRoot(); }
    catch (err) { toast((err as Error).message, 'error'); return; }
    const mq = typeof window.matchMedia === 'function' ? window.matchMedia('print') : null;
    let cleaned = false;
    const done = (): void => {
        if (cleaned) return;
        cleaned = true;
        window.removeEventListener('afterprint', done);
        if (mq && mq.removeEventListener) mq.removeEventListener('change', onMedia);
        cleanupPrint();
    };
    const onMedia = (e: MediaQueryListEvent): void => { if (!e.matches) done(); };
    window.addEventListener('afterprint', done);
    if (mq && mq.addEventListener) mq.addEventListener('change', onMedia);
    try {
        window.print();
    } catch (err) {
        console.warn('打印失败：', (err as Error).message);
        toast('打印失败：' + (err as Error).message, 'error');
    }
    // 兜底：部分环境不派发 afterprint / matchMedia 事件
    window.setTimeout(done, 1000);
}

export { schedulePreview };
