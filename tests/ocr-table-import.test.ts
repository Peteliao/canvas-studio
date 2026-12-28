import { describe, expect, it } from 'vitest';
import { installFakeDom } from './fake-dom';
import '../src/state';
import type { OcrTableResult } from '../src/ocr-core';

installFakeDom();
const { ocrTableToSpec } = await import('../src/ocr');
const { computeTableLayout, cellText } = await import('../src/table-core');
const { validateElement } = await import('../src/model');

const tr: OcrTableResult = {
    method: 'bordered',
    nRows: 3, nCols: 4,
    rowYs: [0, 30, 70, 130],
    colXs: [0, 100, 240, 320, 400],
    matrix: [
        [
            { text: '项目', origIdx: 0, row: 0, col: 0, colSpan: 1, hidden: false },
            { text: '单价', origIdx: 1, row: 0, col: 1, colSpan: 1, hidden: false },
            { text: '数量', origIdx: 2, row: 0, col: 2, colSpan: 1, hidden: false },
            { text: '备注', origIdx: 3, row: 0, col: 3, colSpan: 1, hidden: false }
        ],
        [
            { text: '咖啡', origIdx: 4, row: 1, col: 0, colSpan: 1, hidden: false },
            { text: '２８', origIdx: 5, row: 1, col: 1, colSpan: 1, hidden: false },
            { text: '12', origIdx: 6, row: 1, col: 2, colSpan: 1, hidden: false },
            { text: '热饮', origIdx: 7, row: 1, col: 3, colSpan: 1, hidden: false }
        ],
        [
            { text: '合计 336', origIdx: 8, row: 2, col: 0, colSpan: 4, hidden: false },
            { text: '', origIdx: -1, row: 2, col: 1, colSpan: 1, hidden: true },
            { text: '', origIdx: -1, row: 2, col: 2, colSpan: 1, hidden: true },
            { text: '', origIdx: -1, row: 2, col: 3, colSpan: 1, hidden: true }
        ]
    ],
    csvText: '', mdTable: '', filledCount: 9
};

describe('OCR 表格 → 原生可编辑 TableSpec', () => {
    it('保留识别网格的行列占比、单元格文字与跨列合并，并生成正确布局', () => {
        const spec = ocrTableToSpec(tr, { textColor: '#111827', bgColor: '#ffffff', fontSize: 14, fontWeight: 400, inkDensity: 0.2 });
        expect(spec.rows).toBe(3);
        expect(spec.cols).toBe(4);
        expect(spec.presetStyle).toBe('grid');
        expect(spec.colWidths.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 5);
        expect(spec.rowHeights.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 5);
        expect(spec.colWidths[0] * 400).toBeCloseTo(100, 1);
        expect(cellText(spec.cells[1][1])).toBe('28'); // 全角数字转半角
        expect(spec.cells[2][0].colSpan).toBe(4);
        expect(spec.cells[2][1].mergedBy).toEqual([2, 0]);
        expect(spec.cells[2][3].mergedBy).toEqual([2, 0]);
        expect(cellText(spec.cells[2][0])).toBe('合计 336');
        const layout = computeTableLayout(spec, 400, 130);
        expect(layout.cells).toHaveLength(9); // 12 格 - 3 个被合并覆盖格
        const anchor = layout.cells.find(c => c.r === 2 && c.c === 0)!;
        expect(anchor.w).toBeCloseTo(400, 1);
        expect(anchor.h).toBeCloseTo(60, 1);
    });

    it('无线表使用极简横线风格，且存档往返保持合并结构', () => {
        const spec = ocrTableToSpec({ ...tr, method: 'borderless' }, {
            textColor: '#222222', bgColor: '#ffffff', fontSize: 16, fontWeight: 400, inkDensity: 0.2
        });
        expect(spec.presetStyle).toBe('minimal');
        expect(spec.fontSize).toBe(16);
        const el = validateElement(JSON.parse(JSON.stringify({
            id: 'ocr_tbl_1', type: 'table', x: 10, y: 20, w: 400, h: 130, table: spec
        })));
        expect(el.table!.cells[2][0].colSpan).toBe(4);
        expect(el.table!.cells[2][2].mergedBy).toEqual([2, 0]);
        expect(cellText(el.table!.cells[2][0])).toBe('合计 336');
    });

    it('保留 rowSpan / 单元格底色，并按首行特征决定表头', () => {
        const cell = (
            row: number, col: number, text: string, over: Partial<OcrTableResult['matrix'][number][number]> = {}
        ): OcrTableResult['matrix'][number][number] => ({
            text, origIdx: text ? row * 10 + col : -1, row, col, colSpan: 1, rowSpan: 1, hidden: false, ...over
        });
        const resume: OcrTableResult = {
            method: 'bordered',
            nRows: 5, nCols: 4,
            rowYs: [0, 40, 70, 100, 130, 160],
            colXs: [0, 100, 200, 300, 400],
            headerRows: 1,
            matrix: [
                [
                    cell(0, 0, '个人简历', { colSpan: 4, bgColor: '#f2f2f2' }),
                    cell(0, 1, '', { hidden: true, anchorRow: 0, anchorCol: 0 }),
                    cell(0, 2, '', { hidden: true, anchorRow: 0, anchorCol: 0 }),
                    cell(0, 3, '', { hidden: true, anchorRow: 0, anchorCol: 0 })
                ],
                [
                    cell(1, 0, '姓名'), cell(1, 1, ''), cell(1, 2, ''),
                    cell(1, 3, '', { rowSpan: 4, bgColor: '#eef2f6' })
                ],
                [
                    cell(2, 0, '籍贯'), cell(2, 1, '', { colSpan: 2 }),
                    cell(2, 2, '', { hidden: true, anchorRow: 2, anchorCol: 1 }),
                    cell(2, 3, '', { hidden: true, anchorRow: 1, anchorCol: 3 })
                ],
                [
                    cell(3, 0, '政治面貌'), cell(3, 1, '专业', { colSpan: 2 }),
                    cell(3, 2, '', { hidden: true, anchorRow: 3, anchorCol: 1 }),
                    cell(3, 3, '', { hidden: true, anchorRow: 1, anchorCol: 3 })
                ],
                [
                    cell(4, 0, '身高'), cell(4, 1, '', { colSpan: 2 }),
                    cell(4, 2, '', { hidden: true, anchorRow: 4, anchorCol: 1 }),
                    cell(4, 3, '', { hidden: true, anchorRow: 1, anchorCol: 3 })
                ]
            ],
            csvText: '', mdTable: '', filledCount: 6
        };
        const visual = { textColor: '#111827', bgColor: '#ffffff', fontSize: 14, fontWeight: 400 as const, inkDensity: 0.2 };
        const spec = ocrTableToSpec(resume, visual);
        expect(spec.headerRows).toBe(1);
        expect(spec.cells[0][0].colSpan).toBe(4);
        expect(spec.cells[0][0].bgColor).toBe('#f2f2f2');
        expect(spec.cells[1][3].rowSpan).toBe(4);
        expect(spec.cells[1][3].bgColor).toBe('#eef2f6');
        expect(spec.cells[2][3].mergedBy).toEqual([1, 3]);
        expect(spec.cells[3][3].mergedBy).toEqual([1, 3]);
        expect(spec.cells[4][3].mergedBy).toEqual([1, 3]);
        expect(spec.cells[3][1].colSpan).toBe(2);
        expect(spec.cells[3][2].mergedBy).toEqual([3, 1]);
        expect(cellText(spec.cells[3][1])).toBe('专业');
        const layout = computeTableLayout(spec, 400, 160);
        // 20 个基本格 - 标题覆盖 3 - 照片框覆盖 3 - 籍贯/专业/身高输入格各覆盖 1 = 11 个可见格
        expect(layout.cells).toHaveLength(11);
        const photo = layout.cells.find(c => c.r === 1 && c.c === 3)!;
        expect(photo.rowSpan).toBe(4);
        expect(photo.colSpan).toBe(1);
        expect(photo.h).toBeCloseTo(120, 1);
        expect(photo.w).toBeCloseTo(100, 1);
        expect(photo.bgColor).toBe('#eef2f6');
        const label = layout.cells.find(c => c.r === 3 && c.c === 1)!;
        expect(label.w).toBeCloseTo(200, 1);
        expect(cellText(spec.cells[3][1])).toBe('专业');
    });

    it('普通资料表不硬编码表头，旧数据仅有 hidden 标记时仍补齐 mergedBy', () => {
        const visual = { textColor: '#111827', bgColor: '#ffffff', fontSize: 14, fontWeight: 400 as const, inkDensity: 0.2 };
        // 首行 项目/单价/数量/备注：非通栏、无深底色、无字号差异 → 不视为表头
        expect(ocrTableToSpec(tr, visual).headerRows).toBe(0);
        expect(ocrTableToSpec({ ...tr, headerRows: 1 }, visual).headerRows).toBe(1);
        // 旧格式未携带 rowSpan 字段，仅用 hidden 标记覆盖格
        const legacy: OcrTableResult = {
            ...tr,
            matrix: tr.matrix.map(row => row.map(c => ({ ...c, rowSpan: undefined })))
        };
        const legacySpec = ocrTableToSpec(legacy, visual);
        expect(legacySpec.cells[2][0].colSpan).toBe(4);
        expect(legacySpec.cells[2][2].mergedBy).toEqual([2, 0]);
        expect(cellText(legacySpec.cells[2][0])).toBe('合计 336');
    });
});
