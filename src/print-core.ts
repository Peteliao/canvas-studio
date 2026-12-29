/* 打印核心：纸张/方向/缩放/分页/N-up/裁剪角线 的纯几何计算（无 DOM 依赖，可单测） */

export type PrintPaper = 'a4' | 'a3' | 'a5' | 'b5' | 'letter' | 'canvas';
export type PrintOrientation = 'auto' | 'portrait' | 'landscape';
export type PrintRange = 'canvas' | 'selection' | 'long';
export type PrintFit = 'fit' | 'actual' | 'fill';
export type PrintMargin = 'none' | 'narrow' | 'standard';
export type PrintNup = 1 | 2 | 4;

export interface PrintSettings {
    range: PrintRange;
    paper: PrintPaper;
    orientation: PrintOrientation;
    fit: PrintFit;
    margin: PrintMargin;
    nup: PrintNup;
    cropMarks: boolean;
    background: boolean;
    grayscale: boolean;
}

export const PAPER_SIZES_MM: Record<Exclude<PrintPaper, 'canvas'>, { w: number; h: number }> = {
    a4: { w: 210, h: 297 },
    a3: { w: 297, h: 420 },
    a5: { w: 148, h: 210 },
    b5: { w: 176, h: 250 },
    letter: { w: 215.9, h: 279.4 }
};

export const PRINT_PAPER_LABELS: Record<PrintPaper, string> = {
    a4: 'A4 (210 × 297 mm)',
    a3: 'A3 (297 × 420 mm)',
    a5: 'A5 (148 × 210 mm)',
    b5: 'B5 (176 × 250 mm)',
    letter: 'Letter (215.9 × 279.4 mm)',
    canvas: '匹配画布尺寸'
};

export const PRINT_MARGIN_MM: Record<PrintMargin, number> = { none: 0, narrow: 5, standard: 10 };

/** 96 CSS px = 1 inch = 25.4 mm */
export const PX_PER_MM = 96 / 25.4;
export const MM_PER_PX = 25.4 / 96;
export const MM_PER_PT = 25.4 / 72;

export const DEFAULT_PRINT_SETTINGS: PrintSettings = {
    range: 'canvas',
    paper: 'a4',
    orientation: 'auto',
    fit: 'fit',
    margin: 'standard',
    nup: 1,
    cropMarks: false,
    background: true,
    grayscale: false
};

export interface PrintSource { x: number; y: number; w: number; h: number; }

export interface PrintCell {
    pageIndex: number;
    /** 源画布世界坐标切片（px） */
    source: PrintSource;
    /** 在纸张上的位置与尺寸（mm，左上角原点） */
    xMm: number;
    yMm: number;
    wMm: number;
    hMm: number;
    /** mm / world px */
    scale: number;
    /** 是否裁切超出单元格的内容（铺满 / 100% 实寸溢出时） */
    clip: boolean;
}

export interface PrintCropMark { x1: number; y1: number; x2: number; y2: number; }

export interface PrintSheet {
    wMm: number;
    hMm: number;
    cells: PrintCell[];
    cropMarks: PrintCropMark[];
}

export interface PrintPlan {
    settings: PrintSettings;
    paperWmm: number;
    paperHmm: number;
    orientation: 'portrait' | 'landscape';
    marginMm: number;
    printableWmm: number;
    printableHmm: number;
    pageCount: number;
    sheetCount: number;
    /** 主缩放比例（mm / 世界 px） */
    scale: number;
    sheets: PrintSheet[];
    warnings: string[];
}

export function mmToPx(mm: number): number { return mm * PX_PER_MM; }
export function pxToMm(px: number): number { return px * MM_PER_PX; }
export function mmToPt(mm: number): number { return mm / MM_PER_PT; }
export function ptToMm(pt: number): number { return pt * MM_PER_PT; }

interface PaperResolved { w: number; h: number; orientation: 'portrait' | 'landscape'; }

/** 解析最终纸张尺寸（mm）与方向；auto 按内容宽高比选择更贴合的方向 */
export function resolvePaperSize(paper: PrintPaper, orientation: PrintOrientation, contentW: number, contentH: number): PaperResolved {
    if (paper === 'canvas') {
        const w = Math.max(1, pxToMm(contentW));
        const h = Math.max(1, pxToMm(contentH));
        return { w, h, orientation: w >= h ? 'landscape' : 'portrait' };
    }
    const base = PAPER_SIZES_MM[paper];
    let landscape: boolean;
    if (orientation === 'landscape') landscape = true;
    else if (orientation === 'portrait') landscape = false;
    else landscape = contentW / Math.max(1e-6, contentH) > base.w / base.h;
    return landscape
        ? { w: base.h, h: base.w, orientation: 'landscape' }
        : { w: base.w, h: base.h, orientation: 'portrait' };
}

/** N-up 网格（列 × 行）：纵向 2-up 上下排布，横向 2-up 左右排布，4-up 固定 2×2 */
export function nupGrid(nup: PrintNup, paperW: number, paperH: number): { cols: number; rows: number } {
    if (nup === 4) return { cols: 2, rows: 2 };
    if (nup === 2) return paperW > paperH ? { cols: 2, rows: 1 } : { cols: 1, rows: 2 };
    return { cols: 1, rows: 1 };
}

/** 围绕裁切矩形四角生成印刷裁剪角线（mm），自动裁掉落在纸张外的线段 */
export function cropMarksAround(x: number, y: number, w: number, h: number, paperW: number, paperH: number, length = 4, gap = 1.5): PrintCropMark[] {
    const corners: [number, number, number, number][] = [
        [x, y, -1, -1],
        [x + w, y, 1, -1],
        [x, y + h, -1, 1],
        [x + w, y + h, 1, 1]
    ];
    const out: PrintCropMark[] = [];
    const push = (x1: number, y1: number, x2: number, y2: number): void => {
        const clampX = (v: number): number => Math.max(0, Math.min(paperW, v));
        const clampY = (v: number): number => Math.max(0, Math.min(paperH, v));
        const cx1 = clampX(x1), cy1 = clampY(y1), cx2 = clampX(x2), cy2 = clampY(y2);
        // 线段必须保持原方向且长度 > 0.2mm，避免被裁成反向线段
        if ((x2 >= x1 ? cx2 > cx1 + 0.2 : cx2 < cx1 - 0.2) || (y2 >= y1 ? cy2 > cy1 + 0.2 : cy2 < cy1 - 0.2)) {
            out.push({ x1: cx1, y1: cy1, x2: cx2, y2: cy2 });
        }
    };
    for (const [cx, cy, sx, sy] of corners) {
        push(cx + sx * gap, cy, cx + sx * (gap + length), cy);
        push(cx, cy + sy * gap, cx, cy + sy * (gap + length));
    }
    return out;
}

interface PagePiece { source: PrintSource; scale: number; }

/** 计算打印分页与拼版方案 */
export function planPrint(settings: PrintSettings, content: PrintSource): PrintPlan {
    const warnings: string[] = [];
    const marginMm = PRINT_MARGIN_MM[settings.margin];
    const srcW = Math.max(1, content.w);
    const srcH = Math.max(1, content.h);
    const isLong = settings.range === 'long';

    let resolved: PaperResolved;
    if (settings.paper === 'canvas') {
        const w = Math.max(1, pxToMm(srcW));
        // 长画布 + 匹配画布宽度：按 A 系纵向比例（1:√2）确定每页高度
        const h = isLong ? w * Math.SQRT2 : Math.max(1, pxToMm(srcH));
        resolved = { w, h, orientation: w >= h ? 'landscape' : 'portrait' };
    } else {
        resolved = resolvePaperSize(settings.paper, settings.orientation, srcW, srcH);
    }
    const paperW = resolved.w, paperH = resolved.h;
    const printableW = Math.max(1, paperW - marginMm * 2);
    const printableH = Math.max(1, paperH - marginMm * 2);
    if (marginMm * 2 >= paperW - 2 || marginMm * 2 >= paperH - 2) warnings.push('边距超过纸张尺寸，已使用最小可打印区域');
    const grid = nupGrid(settings.nup, paperW, paperH);
    const cellW = printableW / grid.cols;
    const cellH = printableH / grid.rows;

    const pieces: PagePiece[] = [];
    if (isLong) {
        const scale = settings.fit === 'actual' ? MM_PER_PX : cellW / srcW;
        const sliceH = cellH / scale;
        const count = Math.max(1, Math.ceil(srcH / sliceH - 1e-6));
        for (let i = 0; i < count; i++) {
            const sy = content.y + i * sliceH;
            const sh = Math.min(sliceH, content.y + srcH - sy);
            pieces.push({ source: { x: content.x, y: sy, w: srcW, h: sh }, scale });
        }
    } else {
        let scale: number;
        if (settings.fit === 'actual') scale = MM_PER_PX;
        else if (settings.fit === 'fill') scale = Math.max(cellW / srcW, cellH / srcH);
        else scale = Math.min(cellW / srcW, cellH / srcH);
        pieces.push({ source: { ...content, w: srcW, h: srcH }, scale });
    }

    const perSheet = grid.cols * grid.rows;
    const sheetCount = Math.max(1, Math.ceil(pieces.length / perSheet));
    const sheets: PrintSheet[] = [];
    for (let s = 0; s < sheetCount; s++) {
        const cells: PrintCell[] = [];
        for (let k = 0; k < perSheet; k++) {
            const idx = s * perSheet + k;
            const piece = pieces[idx];
            if (!piece) continue;
            const col = k % grid.cols, row = Math.floor(k / grid.cols);
            const cellX = marginMm + col * cellW;
            const cellY = marginMm + row * cellH;
            const wMm = piece.source.w * piece.scale;
            const hMm = piece.source.h * piece.scale;
            let xMm: number, yMm: number;
            if (isLong) {
                xMm = cellX + Math.max(0, (cellW - wMm) / 2);
                yMm = cellY;
            } else {
                xMm = cellX + (cellW - wMm) / 2;
                yMm = cellY + (cellH - hMm) / 2;
            }
            const clip = settings.fit === 'fill' || wMm > cellW + 0.05 || hMm > cellH + 0.05;
            cells.push({ pageIndex: idx, source: piece.source, xMm, yMm, wMm, hMm, scale: piece.scale, clip });
        }
        const cropMarks: PrintCropMark[] = [];
        if (settings.cropMarks) {
            for (const cell of cells) {
                cropMarks.push(...cropMarksAround(cell.xMm, cell.yMm, cell.wMm, cell.hMm, paperW, paperH));
            }
        }
        sheets.push({ wMm: paperW, hMm: paperH, cells, cropMarks });
    }
    if (settings.cropMarks && marginMm < 1) warnings.push('无边距时裁剪角线缺少出血位，建议改用窄边距 (5mm)');
    if (settings.fit === 'actual' && pieces[0] && !isLong && (pieces[0].source.w * MM_PER_PX > printableW + 0.05 || pieces[0].source.h * MM_PER_PX > printableH + 0.05)) {
        warnings.push('100% 实寸内容超出纸张，超出部分将被裁切');
    }
    return {
        settings, paperWmm: paperW, paperHmm: paperH, orientation: resolved.orientation, marginMm,
        printableWmm: printableW, printableHmm: printableH,
        pageCount: pieces.length, sheetCount, scale: pieces[0]?.scale || 1,
        sheets, warnings
    };
}

/** 动态 @page 规则：纸张尺寸 + 0 边距（隐藏浏览器默认页眉页脚） */
export function printPageCss(plan: PrintPlan): string {
    return `@page { size: ${Math.round(plan.paperWmm * 100) / 100}mm ${Math.round(plan.paperHmm * 100) / 100}mm; margin: 0; }`;
}
