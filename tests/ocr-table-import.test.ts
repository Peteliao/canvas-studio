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
});
