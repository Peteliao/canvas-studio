import { describe, expect, it } from 'vitest';
import '../src/state';
import {
    applyTablePreset, cellText, computeTableLayout, createTable, deleteTableCol, deleteTableRow,
    insertTableCol, insertTableRow, mergeTableCells, normalizeRatios, parseDelimitedTable,
    resizeTableDivider, sanitizeTableSpec, setCellText, splitTableCell, tableToCsv
} from '../src/table-core';

const near = (a: number, b: number, eps = 1e-4): boolean => Math.abs(a - b) < eps;

describe('computeTableLayout：归一化占比与四风格边框', () => {
    it('按归一化 colWidths / rowHeights 计算可见单元格矩形且末边严格等于 w/h', () => {
        const spec = createTable(2, 3, 'grid');
        spec.colWidths = [0.2, 0.5, 0.3];
        spec.rowHeights = [0.25, 0.75];
        const layout = computeTableLayout(spec, 600, 200);
        expect(layout.cells).toHaveLength(6);
        expect(layout.colX).toEqual([0, 120, 420, 600]);
        expect(layout.rowY).toEqual([0, 50, 200]);
        const c01 = layout.cells.find(c => c.r === 0 && c.c === 1)!;
        expect(near(c01.x, 120) && near(c01.y, 0) && near(c01.w, 300) && near(c01.h, 50)).toBe(true);
        expect(c01.bold).toBe(true);   // 首行默认表头加粗
        expect(layout.cells.find(c => c.r === 1 && c.c === 2)!.bold).toBe(false);
    });

    it('grid 输出完整网格线，threeLine 仅顶部/表头下/底线且加粗、无竖线', () => {
        const grid = computeTableLayout(createTable(3, 3, 'grid'), 300, 150).borders;
        const three = computeTableLayout(createTable(3, 3, 'threeLine'), 300, 150).borders;
        expect([...new Set(grid.filter(b => b.x1 === b.x2).map(b => Math.round(b.x1)))].sort((a, b) => a - b)).toEqual([0, 100, 200, 300]);
        expect([...new Set(grid.filter(b => b.y1 === b.y2).map(b => Math.round(b.y1)))].sort((a, b) => a - b)).toEqual([0, 50, 100, 150]);
        expect(three.every(b => b.y1 === b.y2)).toBe(true);       // 无竖线
        expect(three).toHaveLength(3);                            // 顶、表头下、底
        expect(three[0].width).toBeGreaterThan(grid[0].width);
        expect(three.map(b => Math.round(b.y1)).sort((a, b) => a - b)).toEqual([0, 50, 150]);
    });

    it('card 斑马底色与 minimal 仅横线风格差异正确', () => {
        const card = computeTableLayout(createTable(4, 2, 'card'), 200, 160);
        expect(card.cells.find(c => c.r === 0)!.bgColor).toBe('#2563eb');
        expect(card.cells.find(c => c.r === 1)!.bgColor).toBe('#f1f5f9');
        expect(card.cells.find(c => c.r === 2)!.bgColor).toBe('#ffffff');
        const minimal = computeTableLayout(createTable(3, 3, 'minimal'), 300, 120).borders;
        expect(minimal.every(b => b.y1 === b.y2)).toBe(true);
        expect([...new Set(minimal.map(b => Math.round(b.y1)))]).toEqual([40, 80]);
    });

    it('合并单元格在布局中只生成一个可见矩形，局部样式覆盖全局', () => {
        let spec = setCellText(createTable(3, 3), 0, 0, '标题');
        spec = mergeTableCells(spec, { r1: 0, c1: 0, r2: 0, c2: 1 });
        spec.cells[0][0].bgColor = '#ffeeaa';
        spec.cells[0][0].align = 'center';
        const layout = computeTableLayout(spec, 300, 120);
        expect(layout.cells).toHaveLength(8);
        const anchor = layout.cells.find(c => c.r === 0 && c.c === 0)!;
        expect(anchor.colSpan).toBe(2);
        expect(near(anchor.w, 200)).toBe(true);
        expect(anchor.bgColor).toBe('#ffeeaa');
        expect(anchor.align).toBe('center');
        expect(cellText(spec.cells[0][0])).toBe('标题');
        // 合并跨越的内部竖线被省略
        expect(layout.borders.filter(b => b.x1 === b.x2 && near(b.x1, 100) && b.y1 < 30 && b.y2 > 30)).toHaveLength(0);
    });

    it('拖拽分隔线保持归一化比例总和为 1', () => {
        const spec = createTable(2, 4);
        const next = resizeTableDivider(spec, 'col', 2, 0.6);
        expect(near(next.colWidths.reduce((a, b) => a + b, 0), 1)).toBe(true);
        expect(near(next.colWidths[0] + next.colWidths[1], 0.6)).toBe(true);
    });
});

describe('合并 / 拆分与行列增删后的 mergedBy 坐标重映射', () => {
    it('合并与拆分互逆，被覆盖格 mergedBy 指向锚点', () => {
        const base = setCellText(createTable(3, 4), 1, 1, 'A');
        const merged = mergeTableCells(base, { r1: 1, c1: 1, r2: 2, c2: 2 });
        expect(merged.cells[1][1].rowSpan).toBe(2);
        expect(merged.cells[1][1].colSpan).toBe(2);
        expect(merged.cells[1][1].mergedBy).toBeNull();
        expect(merged.cells[2][2].mergedBy).toEqual([1, 1]);
        const split = splitTableCell(merged, 1, 1);
        expect(split.cells.every(row => row.every(c => !c.mergedBy && c.rowSpan === 1 && c.colSpan === 1))).toBe(true);
        expect(cellText(split.cells[1][1])).toBe('A');
    });

    it('在合并区之前插行/插列时 mergedBy 与跨度同步平移', () => {
        const merged = mergeTableCells(createTable(3, 3), { r1: 1, c1: 1, r2: 2, c2: 2 });
        const r = insertTableRow(merged, 0);
        expect(r.rows).toBe(4);
        expect(r.cells[2][1].rowSpan).toBe(2);
        expect(r.cells[3][2].mergedBy).toEqual([2, 1]);
        const c = insertTableCol(r, 0);
        expect(c.cols).toBe(4);
        expect(c.cells[2][2].colSpan).toBe(2);
        expect(c.cells[3][3].mergedBy).toEqual([2, 2]);
        expect(near(r.rowHeights.reduce((a, b) => a + b, 0), 1)).toBe(true);
        expect(near(c.colWidths.reduce((a, b) => a + b, 0), 1)).toBe(true);
    });

    it('在合并区内部插入行列时合并区自动扩展', () => {
        const merged = mergeTableCells(createTable(3, 3), { r1: 1, c1: 1, r2: 2, c2: 2 });
        const r = insertTableRow(merged, 2);
        expect(r.cells[1][1].rowSpan).toBe(3);
        expect(r.cells[3][2].mergedBy).toEqual([1, 1]);
        const c = insertTableCol(r, 2);
        expect(c.cells[1][1].colSpan).toBe(3);
        expect(c.cells[3][3].mergedBy).toEqual([1, 1]);
    });

    it('删除行列时锚点迁移，mergedBy 不出现悬空坐标', () => {
        const merged = mergeTableCells(createTable(4, 4), { r1: 1, c1: 1, r2: 3, c2: 3 });
        const d = deleteTableRow(deleteTableCol(merged, 1), 1);
        expect(d.rows).toBe(3);
        expect(d.cols).toBe(3);
        expect(near(d.rowHeights.reduce((a, b) => a + b, 0), 1)).toBe(true);
        expect(near(d.colWidths.reduce((a, b) => a + b, 0), 1)).toBe(true);
        for (let r = 0; r < d.rows; r++) {
            for (let c = 0; c < d.cols; c++) {
                const cell = d.cells[r][c];
                if (!cell.mergedBy) continue;
                const [ar, ac] = cell.mergedBy;
                expect(ar).toBeGreaterThanOrEqual(0);
                expect(ar).toBeLessThan(d.rows);
                expect(ac).toBeGreaterThanOrEqual(0);
                expect(ac).toBeLessThan(d.cols);
                expect(d.cells[ar][ac].mergedBy).toBeNull();
                expect(ar + d.cells[ar][ac].rowSpan > r).toBe(true);
                expect(ac + d.cells[ar][ac].colSpan > c).toBe(true);
            }
        }
    });

    it('sanitizeTableSpec 修复被破坏的占比与合并坐标', () => {
        const raw = {
            rows: 2, cols: 2,
            colWidths: [-1, 0], rowHeights: [5, 5],
            cells: [
                [{ runs: [{ text: 'X', bold: false, italic: false, underline: false, color: '' }], rowSpan: 2, colSpan: 2 },
                    { runs: [], rowSpan: 1, colSpan: 1, mergedBy: [0, 0] }],
                [{ runs: [], rowSpan: 1, colSpan: 1, mergedBy: [0, 0] },
                    { runs: [], rowSpan: 1, colSpan: 1, mergedBy: [9, 9] }]
            ]
        };
        const clean = sanitizeTableSpec(raw);
        expect(near(clean.colWidths.reduce((a, b) => a + b, 0), 1)).toBe(true);
        expect(near(clean.rowHeights.reduce((a, b) => a + b, 0), 1)).toBe(true);
        expect(clean.cells[0][0].rowSpan).toBe(2);
        expect(clean.cells[0][0].colSpan).toBe(2);
        expect(clean.cells[1][1].mergedBy).toEqual([0, 0]);
        expect(cellText(clean.cells[0][0])).toBe('X');
    });
});

describe('parseDelimitedTable / tableToCsv', () => {
    it('解析 Excel TSV', () => {
        const spec = parseDelimitedTable('姓名\t部门\t分数\n张三\t设计\t95\n李四\t研发\t92');
        expect(spec.rows).toBe(3);
        expect(spec.cols).toBe(3);
        expect(cellText(spec.cells[0][0])).toBe('姓名');
        expect(cellText(spec.cells[2][2])).toBe('92');
    });

    it('解析带引号与逗号的 CSV，并正确导出转义', () => {
        const spec = parseDelimitedTable('Name,Note\n"Alice, ""A""","line1\nline2"');
        expect(spec.rows).toBe(2);
        expect(spec.cols).toBe(2);
        expect(cellText(spec.cells[1][0])).toBe('Alice, "A"');
        expect(cellText(spec.cells[1][1])).toBe('line1\nline2');
        expect(tableToCsv(spec)).toContain('"Alice, ""A"""');
    });

    it('解析 Markdown 表格', () => {
        const md = '| 列A | 列B | 列C |\n| :--- | ---: | :---: |\n| 1 | 2 | 3 |\n| 4 | 5 | 6 |';
        const spec = parseDelimitedTable(md);
        expect(spec.rows).toBe(3);
        expect(spec.cols).toBe(3);
        expect(cellText(spec.cells[0][1])).toBe('列B');
        expect(cellText(spec.cells[2][0])).toBe('4');
    });
});

describe('存档校验往返与 buildSVG 矢量导出', () => {
    it('validateElement / sanitizeTableSpec 往返保持完整表格数据', async () => {
        const { installFakeDom } = await import('./fake-dom');
        installFakeDom();
        const { validateElement } = await import('../src/model');
        const spec = parseDelimitedTable('A,B\n1,2');
        const preset = applyTablePreset(spec, 'threeLine');
        const raw = {
            id: 'tbl_1', type: 'table', x: 20, y: 30, w: 480, h: 180,
            table: preset
        };
        const el = validateElement(JSON.parse(JSON.stringify(raw)));
        expect(el.type).toBe('table');
        expect(el.table).not.toBeNull();
        expect(el.table!.presetStyle).toBe('threeLine');
        expect(near(el.table!.colWidths.reduce((a, b) => a + b, 0), 1)).toBe(true);
        expect(cellText(el.table!.cells[0][0])).toBe('A');
        expect(cellText(el.table!.cells[1][1])).toBe('2');
        expect(validateElement(JSON.parse(JSON.stringify(el))).table).toEqual(el.table);
    });

    it('buildSVG 输出 clipPath / rect / line / 文本行，几何来自 computeTableLayout', async () => {
        const { installFakeDom } = await import('./fake-dom');
        installFakeDom();
        const fakeDoc = (globalThis as unknown as { document: { createElement: (tag: string) => Record<string, unknown> } }).document;
        const origCreate = fakeDoc.createElement;
        fakeDoc.createElement = (tag: string) => {
            const node = origCreate(tag);
            if (tag === 'canvas') {
                node.getContext = () => ({
                    save: () => {}, restore: () => {}, measureText: (s: string) => ({ width: s.length * 8 })
                });
            }
            return node;
        };
        const { buildSVG } = await import('../src/vector-export');
        const { createTable: mk } = await import('../src/table-core');
        const spec = setCellText(mk(2, 2, 'threeLine'), 0, 0, '表头');
        const layout = computeTableLayout(spec, 400, 120);
        const el = {
            id: 'tbl_svg', type: 'table', x: 10, y: 20, w: 400, h: 120,
            rotation: 0, skewX: 0, skewY: 0, flipX: false, flipY: false,
            pivotX: 0.5, pivotY: 0.5, zIndex: 1, locked: false, exportVisible: true,
            opacity: 1, borderRadius: 8, shapeParams: {}, blendMode: 'normal',
            fill: { enabled: true, mode: 'solid', color: '#ffffff', start: '#ffffff', end: '#ffffff', stops: [], angle: 90, posX: 50, posY: 50, alpha: 1 },
            text: null, line: null, curve: null, image: null, table: spec,
            maskAssetId: null, name: '表格', visible: true, groupId: null, linkId: null,
            stroke: { color: '#000000', width: 0, style: 'solid', align: 'center', gradient: null },
            shadow: { enabled: false, type: 'drop', color: '#000000', x: 0, y: 0, blur: 0, opacity: 0 },
            effectTint: null, componentId: null, componentInstanceId: null, componentSourceId: null
        };
        const svg = buildSVG({ bounds: { x: 0, y: 0, w: 500, h: 200 }, elements: [el as never], transparent: true });
        expect(svg).toContain('<clipPath id="tblclip0"');
        expect(svg).toContain('rx="8"');
        expect(svg).toContain('<rect');
        expect(svg).toContain('<line');
        expect(svg).toContain('>表</tspan>');
        expect(svg).toContain('>头</tspan>');
        expect(svg).toContain(`x1="${layout.borders[0].x1}" y1="${layout.borders[0].y1}"`);
    });

    it('normalizeRatios 总和恒为 1', () => {
        for (const n of [1, 2, 5, 8, 30]) {
            const ratios = normalizeRatios(Array.from({ length: n }, (_, i) => i + 1), n);
            expect(ratios).toHaveLength(n);
            expect(near(ratios.reduce((a, b) => a + b, 0), 1, 1e-5)).toBe(true);
            expect(ratios.every(v => v > 0)).toBe(true);
        }
    });
});
