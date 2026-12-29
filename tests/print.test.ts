import { describe, expect, it } from 'vitest';
import {
    DEFAULT_PRINT_SETTINGS, MM_PER_PX, PAPER_SIZES_MM, PX_PER_MM,
    cropMarksAround, mmToPt, mmToPx, nupGrid, planPrint, printPageCss, ptToMm, pxToMm, resolvePaperSize
} from '../src/print-core';
import type { PrintSettings } from '../src/print-core';

const base: PrintSettings = { ...DEFAULT_PRINT_SETTINGS };
const withSettings = (patch: Partial<PrintSettings>): PrintSettings => ({ ...base, ...patch });
const close = (a: number, b: number, eps = 1e-3): void => { expect(Math.abs(a - b)).toBeLessThan(eps); };

describe('打印单位换算与纸张方向', () => {
    it('mm / px / pt 精确换算（96dpi）', () => {
        close(mmToPx(25.4), 96);
        close(pxToMm(96), 25.4);
        close(PX_PER_MM, 96 / 25.4);
        close(mmToPt(25.4), 72);
        close(ptToMm(72), 25.4);
        close(MM_PER_PX, 25.4 / 96);
    });

    it('自动方向按内容宽高比适配，显式方向优先', () => {
        expect(resolvePaperSize('a4', 'auto', 1600, 900)).toEqual({ w: 297, h: 210, orientation: 'landscape' });
        expect(resolvePaperSize('a4', 'auto', 800, 1200)).toEqual({ w: 210, h: 297, orientation: 'portrait' });
        expect(resolvePaperSize('a4', 'portrait', 1600, 900)).toEqual({ w: 210, h: 297, orientation: 'portrait' });
        expect(resolvePaperSize('a3', 'landscape', 800, 1200)).toEqual({ w: 420, h: 297, orientation: 'landscape' });
        const canvas = resolvePaperSize('canvas', 'auto', 800, 600);
        close(canvas.w, pxToMm(800));
        close(canvas.h, pxToMm(600));
        expect(canvas.orientation).toBe('landscape');
        expect(PAPER_SIZES_MM.letter.w).toBe(215.9);
    });

    it('N-up 网格：纵向 2-up 上下、横向 2-up 左右、4-up 2×2', () => {
        expect(nupGrid(1, 210, 297)).toEqual({ cols: 1, rows: 1 });
        expect(nupGrid(2, 210, 297)).toEqual({ cols: 1, rows: 2 });
        expect(nupGrid(2, 297, 210)).toEqual({ cols: 2, rows: 1 });
        expect(nupGrid(4, 210, 297)).toEqual({ cols: 2, rows: 2 });
    });
});

describe('缩放与物理落纸位置', () => {
    it('适应纸张：按可打印区等比缩放并居中', () => {
        const plan = planPrint(base, { x: 0, y: 0, w: 800, h: 600 });
        expect(plan.orientation).toBe('landscape');
        expect(plan.paperWmm).toBe(297);
        expect(plan.paperHmm).toBe(210);
        expect(plan.marginMm).toBe(10);
        close(plan.printableWmm, 277);
        close(plan.printableHmm, 190);
        const scale = 190 / 600;
        close(plan.scale, scale);
        const cell = plan.sheets[0].cells[0];
        close(cell.wMm, 800 * scale);
        close(cell.hMm, 190);
        close(cell.xMm, 10 + (277 - 800 * scale) / 2);
        close(cell.yMm, 10);
        expect(cell.clip).toBe(false);
        expect(plan.pageCount).toBe(1);
        expect(plan.sheetCount).toBe(1);
    });

    it('100% 实寸：1px = 1/96in，超出可打印区时标记裁切并给出提示', () => {
        const plan = planPrint(withSettings({ fit: 'actual' }), { x: 0, y: 0, w: 800, h: 600 });
        close(plan.scale, 25.4 / 96);
        const cell = plan.sheets[0].cells[0];
        close(cell.wMm, pxToMm(800));
        close(cell.hMm, pxToMm(600));
        close(cell.xMm, 10 + (277 - pxToMm(800)) / 2);
        close(cell.yMm, 10 + (190 - pxToMm(600)) / 2);
        expect(cell.clip).toBe(false);

        const big = planPrint(withSettings({ fit: 'actual' }), { x: 0, y: 0, w: 1600, h: 900 });
        expect(big.sheets[0].cells[0].clip).toBe(true);
        expect(big.warnings.join(' ')).toContain('100% 实寸');
    });

    it('铺满画布：取较大缩放比覆盖纸张并裁切溢出', () => {
        const plan = planPrint(withSettings({ fit: 'fill' }), { x: 0, y: 0, w: 800, h: 600 });
        const scale = 277 / 800;
        close(plan.scale, scale);
        const cell = plan.sheets[0].cells[0];
        close(cell.wMm, 277);
        close(cell.hMm, 600 * scale);
        expect(cell.hMm).toBeGreaterThan(190);
        close(cell.yMm, 10 + (190 - 600 * scale) / 2);
        expect(cell.clip).toBe(true);
    });

    it('无边距 / 窄边距 / 标准边距改变可打印区', () => {
        const none = planPrint(withSettings({ margin: 'none', orientation: 'portrait' }), { x: 0, y: 0, w: 800, h: 600 });
        close(none.printableWmm, 210);
        close(none.printableHmm, 297);
        close(none.sheets[0].cells[0].xMm, 0);
        expect(none.sheets[0].cells[0].yMm).toBeGreaterThan(0);
        const narrow = planPrint(withSettings({ margin: 'narrow', orientation: 'portrait' }), { x: 0, y: 0, w: 800, h: 600 });
        close(narrow.printableWmm, 200);
        close(narrow.printableHmm, 287);
        const std = planPrint(withSettings({ orientation: 'portrait' }), { x: 0, y: 0, w: 800, h: 600 });
        close(std.printableWmm, 190);
        close(std.printableHmm, 277);
    });
});

describe('长画布纵向分页与 N-up 拼版', () => {
    it('长画布按纸张比例自动纵向分页，切片连续且不重叠', () => {
        const plan = planPrint(withSettings({ range: 'long', orientation: 'portrait' }), { x: 0, y: 0, w: 800, h: 2400 });
        const scale = 190 / 800;
        const sliceH = 277 / scale;
        close(plan.scale, scale);
        expect(plan.pageCount).toBe(3);
        expect(plan.sheetCount).toBe(3);
        const sources = plan.sheets.map(s => s.cells[0].source);
        expect(sources[0]).toEqual({ x: 0, y: 0, w: 800, h: sliceH });
        close(sources[1].y, sliceH);
        close(sources[1].h, sliceH);
        close(sources[2].y, sliceH * 2);
        close(sources[2].h, 2400 - sliceH * 2);
        expect(plan.sheets[0].cells[0].yMm).toBe(10);
        close(plan.sheets[0].cells[0].wMm, 190);
        close(plan.sheets[0].cells[0].hMm, 277);
        // 切片无缝衔接
        for (let i = 1; i < sources.length; i++) close(sources[i].y, sources[i - 1].y + sources[i - 1].h);
        close(sources[2].y + sources[2].h, 2400);
    });

    it('N-up 拼版：2-up 纵向每张 2 页，最后一页不足时留空', () => {
        const plan = planPrint(withSettings({ range: 'long', orientation: 'portrait', nup: 2 }), { x: 0, y: 0, w: 800, h: 2400 });
        const cellH = 277 / 2;
        const scale = 190 / 800;
        const sliceH = cellH / scale;
        expect(plan.pageCount).toBe(Math.ceil(2400 / sliceH - 1e-6));
        expect(plan.pageCount).toBe(5);
        expect(plan.sheetCount).toBe(3);
        expect(plan.sheets[0].cells).toHaveLength(2);
        expect(plan.sheets[1].cells).toHaveLength(2);
        expect(plan.sheets[2].cells).toHaveLength(1);
        close(plan.sheets[0].cells[0].yMm, 10);
        close(plan.sheets[0].cells[1].yMm, 10 + cellH);
        close(plan.sheets[0].cells[0].hMm, cellH);
        expect(plan.sheets[0].cells[0].pageIndex).toBe(0);
        expect(plan.sheets[0].cells[1].pageIndex).toBe(1);
        expect(plan.sheets[2].cells[0].pageIndex).toBe(4);
    });

    it('4-up 横向纸张 2×2 排布，单元格宽高为可打印区一半', () => {
        const plan = planPrint(withSettings({ paper: 'a4', orientation: 'landscape', range: 'long', nup: 4 }), { x: 0, y: 0, w: 1600, h: 6000 });
        const cellW = 277 / 2, cellH = 190 / 2;
        expect(plan.pageCount).toBeGreaterThanOrEqual(4);
        expect(plan.sheetCount).toBe(Math.ceil(plan.pageCount / 4));
        const cells = plan.sheets[0].cells;
        expect(cells.length).toBe(4);
        close(cells[0].xMm, 10); close(cells[0].yMm, 10);
        close(cells[1].xMm, 10 + cellW); close(cells[1].yMm, 10);
        close(cells[2].xMm, 10); close(cells[2].yMm, 10 + cellH);
        close(cells[3].xMm, 10 + cellW); close(cells[3].yMm, 10 + cellH);
        close(cells[0].wMm, cellW);
        expect(cells[0].clip).toBe(false);
    });

    it('匹配画布尺寸：单页纸张等于画布物理尺寸；长画布按 A 系比例分页', () => {
        const single = planPrint(withSettings({ paper: 'canvas', margin: 'none' }), { x: 0, y: 0, w: 800, h: 600 });
        close(single.paperWmm, pxToMm(800));
        close(single.paperHmm, pxToMm(600));
        const cell = single.sheets[0].cells[0];
        close(cell.wMm, pxToMm(800));
        close(cell.hMm, pxToMm(600));
        close(cell.xMm, 0); close(cell.yMm, 0);

        const long = planPrint(withSettings({ paper: 'canvas', range: 'long', margin: 'none' }), { x: 0, y: 0, w: 800, h: 2400 });
        close(long.paperWmm, pxToMm(800));
        close(long.paperHmm, pxToMm(800) * Math.SQRT2);
        expect(long.pageCount).toBeGreaterThan(1);
    });
});

describe('裁剪角线与 @page 规则', () => {
    it('四角各生成一横一竖两条裁剪角线，并裁掉纸张外线段', () => {
        const marks = cropMarksAround(10, 10, 100, 50, 210, 297);
        expect(marks).toHaveLength(8);
        expect(marks[0]).toEqual({ x1: 8.5, y1: 10, x2: 4.5, y2: 10 });
        expect(marks[1]).toEqual({ x1: 10, y1: 8.5, x2: 10, y2: 4.5 });
        for (const m of marks) {
            expect(m.x1).toBeGreaterThanOrEqual(0);
            expect(m.y1).toBeGreaterThanOrEqual(0);
            expect(m.x2).toBeLessThanOrEqual(210);
            expect(m.y2).toBeLessThanOrEqual(297);
        }
        const edge = cropMarksAround(0, 0, 100, 50, 210, 297);
        expect(edge.length).toBeLessThan(8);
    });

    it('打印方案按单元格数量生成裁剪角线，无边距时给出提示', () => {
        const plan = planPrint(withSettings({ cropMarks: true, orientation: 'portrait' }), { x: 0, y: 0, w: 800, h: 600 });
        expect(plan.sheets[0].cropMarks).toHaveLength(8);
        const noMargin = planPrint(withSettings({ cropMarks: true, margin: 'none' }), { x: 0, y: 0, w: 800, h: 600 });
        expect(noMargin.warnings.join(' ')).toContain('裁剪角线');
        expect(noMargin.sheets[0].cropMarks.length).toBeLessThan(8);
    });

    it('动态 @page 规则使用纸张毫米尺寸且边距归零', () => {
        const plan = planPrint(withSettings({ orientation: 'portrait' }), { x: 0, y: 0, w: 800, h: 600 });
        expect(printPageCss(plan)).toBe('@page { size: 210mm 297mm; margin: 0; }');
        const letter = planPrint(withSettings({ paper: 'letter', orientation: 'landscape' }), { x: 0, y: 0, w: 800, h: 600 });
        expect(printPageCss(letter)).toBe('@page { size: 279.4mm 215.9mm; margin: 0; }');
    });
});
