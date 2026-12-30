import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
    cellText, computeTableLayout, createTable, mergeTableCells, sanitizeTableSpec, setCellText, splitTableCell
} from '../src/table-core';

const read = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8');

describe('表格尺寸手动输入（突破 8×8 网格限制）', () => {
    it('表格支持 1–100 行、1–30 列；插入菜单提供行数 / 列数输入与插入按钮', () => {
        expect(createTable(10, 12).rows).toBe(10);
        expect(createTable(10, 12).cols).toBe(12);
        expect(createTable(100, 30).rows).toBe(100);
        expect(createTable(100, 30).cols).toBe(30);
        const rail = read('../src/rail.ts');
        expect(rail).toContain('MAX_TABLE_ROWS');
        expect(rail).toContain('MAX_TABLE_COLS');
        expect(rail).toContain('id="tblRowsInput"');
        expect(rail).toContain('id="tblColsInput"');
        expect(rail).toContain('id="tblSizeInsert"');
        expect(rail).toContain('insertTableElement(rows, cols, tablePreset)');
        const css = read('../style.css');
        expect(css).toMatch(/\.table-size-row\s*\{/);
    });
});

describe('斜线表头（1–4 条斜线 + 文字自适应）', () => {
    it('1–4 条斜线生成 N 条斜线边框与 N+1 个文字区域，区域文字按行映射', () => {
        for (let n = 1; n <= 4; n++) {
            const spec = createTable(3, 3, 'grid');
            spec.cells[0][0].diagonal = n;
            spec.cells[0][0].runs = [{ text: 'A\nB\nC\nD\nE', bold: false, italic: false, underline: false, color: '' }];
            const layout = computeTableLayout(spec, 480, 240);
            const cell = layout.cells.find(c => c.r === 0 && c.c === 0)!;
            expect(cell.diagonal).toBe(n);
            expect(cell.diagRegions).toHaveLength(n + 1);
            const rawLabels = ['A', 'B', 'C', 'D', 'E'];
            const expected = rawLabels.slice(0, n).concat(rawLabels.slice(n).join('\n'));
            expect(cell.diagRegions.map(r => r.text)).toEqual(expected);
            // 斜线从单元格左上角发出，数量为 N，端点落在右/下边
            const diag = layout.borders.filter(b => Math.abs(b.x1 - cell.x) < 1e-6 && Math.abs(b.y1 - cell.y) < 1e-6
                && b.x2 > cell.x + 1e-6 && b.y2 > cell.y + 1e-6);
            expect(diag).toHaveLength(n);
            for (const line of diag) {
                expect(line.x2).toBeLessThanOrEqual(cell.x + cell.w + 1e-6);
                expect(line.y2).toBeLessThanOrEqual(cell.y + cell.h + 1e-6);
                expect(Math.abs(line.x2 - (cell.x + cell.w)) < 1e-6 || Math.abs(line.y2 - (cell.y + cell.h)) < 1e-6).toBe(true);
            }
            // 每个区域文字框位于单元格内部且字号在合理范围内
            for (const region of cell.diagRegions) {
                // 文字框与单元格四边保留安全边距，不贴边
                expect(region.x).toBeGreaterThanOrEqual(cell.x + 2);
                expect(region.y).toBeGreaterThanOrEqual(cell.y + 2);
                expect(region.x + region.w).toBeLessThanOrEqual(cell.x + cell.w - 2);
                expect(region.y + region.h).toBeLessThanOrEqual(cell.y + cell.h - 2);
                expect(region.fontSize).toBeGreaterThanOrEqual(4);
                expect(region.fontSize).toBeLessThanOrEqual(cell.fontSize);
            }
        }
    });

    it('单斜线端点指向右下角；双斜线对称落在右边与下边', () => {
        const one = createTable(2, 2, 'grid');
        one.cells[0][0].diagonal = 1;
        let layout = computeTableLayout(one, 200, 100);
        let cell = layout.cells.find(c => c.r === 0 && c.c === 0)!;
        let lines = layout.borders.filter(b => Math.abs(b.x1 - cell.x) < 1e-6 && Math.abs(b.y1 - cell.y) < 1e-6
            && b.x2 > cell.x + 1e-6 && b.y2 > cell.y + 1e-6);
        expect(lines).toHaveLength(1);
        expect(lines[0].x2).toBeCloseTo(cell.x + cell.w, 5);
        expect(lines[0].y2).toBeCloseTo(cell.y + cell.h, 5);

        const two = createTable(2, 2, 'grid');
        two.cells[0][0].diagonal = 2;
        layout = computeTableLayout(two, 200, 100);
        cell = layout.cells.find(c => c.r === 0 && c.c === 0)!;
        lines = layout.borders.filter(b => Math.abs(b.x1 - cell.x) < 1e-6 && Math.abs(b.y1 - cell.y) < 1e-6
            && b.x2 > cell.x + 1e-6 && b.y2 > cell.y + 1e-6);
        expect(lines).toHaveLength(2);
        expect(lines[0].x2).toBeCloseTo(cell.x + cell.w, 5);
        expect(lines[0].y2).toBeCloseTo(cell.y + cell.h * 2 / 3, 5);
        expect(lines[1].x2).toBeCloseTo(cell.x + cell.w * 2 / 3, 5);
        expect(lines[1].y2).toBeCloseTo(cell.y + cell.h, 5);
        expect(cell.diagRegions).toHaveLength(3);
    });

    it('文字自适应：区域越大字号越大，长文字自动缩小或换行，不溢出声明的区域框', () => {
        const small = createTable(2, 2, 'grid');
        small.cells[0][0].diagonal = 2;
        small.cells[0][0].runs = [{ text: '标题\n月份\n数值', bold: false, italic: false, underline: false, color: '' }];
        const big = createTable(2, 2, 'grid');
        big.cells[0][0].diagonal = 2;
        big.cells[0][0].runs = [{ text: '标题\n月份\n数值', bold: false, italic: false, underline: false, color: '' }];
        const smallLayout = computeTableLayout(small, 200, 100);
        const bigLayout = computeTableLayout(big, 800, 400);
        const smallFs = smallLayout.cells.find(c => c.r === 0 && c.c === 0)!.diagRegions[0].fontSize;
        const bigFs = bigLayout.cells.find(c => c.r === 0 && c.c === 0)!.diagRegions[0].fontSize;
        expect(bigFs).toBeGreaterThan(smallFs);

        // 长文字必须比短文字字号小（或保持最小字号），并产生多行
        const short = createTable(2, 2, 'grid');
        short.cells[0][0].diagonal = 1;
        short.cells[0][0].runs = [{ text: '甲', bold: false, italic: false, underline: false, color: '' }];
        const long = createTable(2, 2, 'grid');
        long.cells[0][0].diagonal = 1;
        long.cells[0][0].runs = [{ text: '这是一个很长的斜线表头文字需要自动缩放换行', bold: false, italic: false, underline: false, color: '' }];
        const lShort = computeTableLayout(short, 240, 80).cells.find(c => c.r === 0 && c.c === 0)!;
        const lLong = computeTableLayout(long, 240, 80).cells.find(c => c.r === 0 && c.c === 0)!;
        expect(lShort.diagRegions[0].fontSize).toBeGreaterThan(lLong.diagRegions[0].fontSize);
        expect(lShort.diagRegions[1].text).toBe('');
    });

    it('同一单元格内 2 / 3 / 4 条斜线的所有区域文字字号保持一致', () => {
        for (let n = 2; n <= 4; n++) {
            const spec = createTable(3, 3, 'grid');
            spec.cells[0][0].diagonal = n;
            const labels = Array.from({ length: n + 1 }, (_, i) => `第${i + 1}名`);
            spec.cells[0][0].runs = [{ text: labels.join('\n'), bold: false, italic: false, underline: false, color: '' }];
            const layout = computeTableLayout(spec, 480, 240);
            const cell = layout.cells.find(c => c.r === 0 && c.c === 0)!;
            const sizes = cell.diagRegions.map(r => r.fontSize);
            expect(new Set(sizes).size, `${n} 条斜线字号不统一: ${sizes.join(',')}`).toBe(1);
            // 较长文字（可能换行）同样保持统一字号
            const longSpec = createTable(3, 3, 'grid');
            longSpec.cells[0][0].diagonal = n;
            longSpec.cells[0][0].runs = [{ text: labels.map(t => t + '说明').join('\n'), bold: false, italic: false, underline: false, color: '' }];
            const longCell = computeTableLayout(longSpec, 480, 240).cells.find(c => c.r === 0 && c.c === 0)!;
            expect(new Set(longCell.diagRegions.map(r => r.fontSize)).size).toBe(1);
        }
    });

    it('存档往返保留斜线数量并夹取到 0–4，合并 / 拆分 / 插入行列不丢失斜线设置', () => {
        const spec = createTable(2, 2, 'grid');
        spec.cells[0][0].diagonal = 3;
        spec.cells[0][0].diagonalLayout = 'radial';
        spec.cells[1][1].diagonal = 99;
        const clean = sanitizeTableSpec(JSON.parse(JSON.stringify(spec)));
        expect(clean.cells[0][0].diagonal).toBe(3);
        expect(clean.cells[0][0].diagonalLayout).toBe('radial');
        expect(clean.cells[1][1].diagonal).toBe(4);
        spec.cells[0][0].diagonal = 0;
        const zero = sanitizeTableSpec(JSON.parse(JSON.stringify(spec)));
        expect(zero.cells[0][0].diagonal).toBeUndefined();

        const merged = mergeTableCells(clean, { r1: 0, c1: 0, r2: 0, c2: 1 });
        expect(merged.cells[0][0].diagonal).toBe(3);
        const split = splitTableCell(merged, 0, 0);
        expect(split.cells[0][0].diagonal).toBe(3);
    });

    it('辐射排列：文字沿斜线方向旋转且保持统一字号，比水平排列可用更大字号', () => {
        for (let n = 2; n <= 4; n++) {
            const make = (layout: 'horizontal' | 'radial') => {
                const spec = createTable(3, 3, 'grid');
                spec.cells[0][0].diagonal = n;
                spec.cells[0][0].diagonalLayout = layout;
                spec.cells[0][0].runs = [{ text: Array.from({ length: n + 1 }, (_, i) => `第${i + 1}名`).join('\n'), bold: false, italic: false, underline: false, color: '' }];
                return computeTableLayout(spec, 288, 132).cells.find(c => c.r === 0 && c.c === 0)!;
            };
            const h = make('horizontal');
            const r = make('radial');
            // 水平模式：旋转角为 0
            expect(h.diagRegions.every(reg => reg.rotation === 0)).toBe(true);
            // 辐射模式：各区域沿角平分线旋转，角度保持在正立可读范围 (-90, 90]，且字号统一
            const rots = r.diagRegions.map(reg => reg.rotation);
            expect(rots.every(deg => Math.abs(deg) <= 90.001)).toBe(true);
            expect(rots.some(deg => Math.abs(deg) > 1)).toBe(true);
            expect(new Set(r.diagRegions.map(reg => reg.fontSize)).size).toBe(1);
            // 同样 3 字标签下，辐射排列可用字号不小于水平排列（4 条斜线时显著更大）
            expect(r.diagRegions[0].fontSize).toBeGreaterThanOrEqual(h.diagRegions[0].fontSize);
        }
        // 4 条斜线在 2×2 合并大格里：辐射排列能保持基础字号，而水平排列需要缩小
        const makeCell = (layout: 'horizontal' | 'radial') => {
            const spec = createTable(2, 2, 'grid');
            spec.cells[0][0].diagonal = 4;
            spec.cells[0][0].diagonalLayout = layout;
            spec.cells[0][0].runs = [{ text: '第1名\n第2名\n第3名\n第4名\n第5名', bold: false, italic: false, underline: false, color: '' }];
            return computeTableLayout(spec, 384, 176).cells.find(c => c.r === 0 && c.c === 0)!;
        };
        const h4 = makeCell('horizontal');
        const r4 = makeCell('radial');
        expect(r4.diagRegions[0].fontSize).toBeGreaterThan(h4.diagRegions[0].fontSize);
    });

    it('面板 / DOM / PNG / SVG / PDF 全链路接入斜线表头与自适应文字', () => {
        const html = read('../app.html');
        const card = html.slice(html.indexOf('id="tablePanelCard"'), html.indexOf('id="shapeParamCard"'));
        expect(card).toContain('id="tblCellDiagonal"');
        for (let n = 1; n <= 4; n++) expect(card).toContain(`value="${n}"`);
        expect(card).toContain('id="tblCellDiagText"');
        expect(card).toContain('id="tblCellDiagLayout"');
        expect(card).toContain('value="horizontal"');
        expect(card).toContain('value="radial"');
        const panel = read('../src/tablepanel.ts');
        expect(panel).toContain("on('tblCellDiagonal'");
        expect(panel).toContain("on('tblCellDiagLayout'");
        expect(panel).toContain("c.diagonalLayout = layout;");
        expect(panel).toContain("$opt<HTMLTextAreaElement>('tblCellDiagText')");
        expect(panel).toContain('c.diagonal = n;');
        // 整表选区拆分全部合并区；无合并时给出提示；按钮不再因单选普通格而置灰
        expect(panel).toContain('function mergedAnchorsInRange');
        expect(panel).toContain('splitBtn.disabled = locked;');
        expect(panel).toContain('表格中没有合并单元格可拆分');
        const render = read('../src/render.ts');
        expect(render).toContain('export function tableDiagLabelLayout');
        expect(render).toContain('function tableDiagHTML');
        expect(render).toContain('cell.diagonal > 0');
        expect(render).toContain('transform:rotate(');
        const exporter = read('../src/exporter.ts');
        expect(exporter).toContain('const drawDiagLabels');
        expect(exporter).toContain('ctx.rotate(region.rotation * Math.PI / 180)');
        const svg = read('../src/vector-export.ts');
        expect(svg).toContain('tableDiagLabelLayout(cell, region, ctx)');
        expect(svg).toContain('transform="rotate(');
        const pdf = read('../src/pdf-vector.ts');
        expect(pdf).toContain('private drawTableCellDiag');
        expect(pdf).toContain('this.emit(`${fmt(cos)} ${fmt(sin)} ${fmt(-sin)} ${fmt(cos)} ${fmt(cx)} ${fmt(cy)} cm`)');
        const table = read('../src/table.ts');
        expect(table).toContain('table-diag-editor');
        expect(table).toContain('startTableDiagEdit');
        const css = read('../style.css');
        expect(css).toMatch(/\.table-diag-label\s*\{/);
        expect(css).toMatch(/\.table-diag-editor\s*\{/);
    });
});

describe('拆分单元格修复', () => {
    it('只拆分目标合并区，其余合并区保持完整，被覆盖格恢复为空白独立格', () => {
        let spec = createTable(4, 4, 'grid');
        spec = setCellText(spec, 0, 0, '锚点');
        spec = setCellText(spec, 0, 1, '旧格');
        const a = mergeTableCells(spec, { r1: 0, c1: 0, r2: 1, c2: 1 });
        // 合并后锚点汇总文字，被覆盖格不再保留旧文字
        expect(cellText(a.cells[0][0])).toBe('锚点\n旧格');
        expect(cellText(a.cells[0][1])).toBe('');
        expect(a.cells[1][1].mergedBy).toEqual([0, 0]);
        const b = mergeTableCells(a, { r1: 2, c1: 2, r2: 3, c2: 3 });
        expect(b.cells[2][2].rowSpan).toBe(2);
        expect(b.cells[3][3].mergedBy).toEqual([2, 2]);

        // 从被覆盖格坐标发起拆分也要定位到锚点合并区
        const split = splitTableCell(b, 1, 1);
        expect(split.cells[0][0].rowSpan).toBe(1);
        expect(split.cells[0][0].colSpan).toBe(1);
        expect(split.cells[0][1].mergedBy).toBeNull();
        expect(split.cells[1][0].mergedBy).toBeNull();
        expect(split.cells[1][1].mergedBy).toBeNull();
        // 拆出的覆盖格为空白，不会复活旧文字
        expect(cellText(split.cells[0][1])).toBe('');
        expect(cellText(split.cells[0][0])).toBe('锚点\n旧格');
        // 另一处合并区 B 保持合并
        expect(split.cells[2][2].rowSpan).toBe(2);
        expect(split.cells[2][2].colSpan).toBe(2);
        expect(split.cells[3][3].mergedBy).toEqual([2, 2]);
        const visible = computeTableLayout(split, 400, 400).cells;
        expect(visible.some(c => c.r === 2 && c.c === 2 && c.rowSpan === 2 && c.colSpan === 2)).toBe(true);
        expect(visible.some(c => c.r === 2 && c.c === 3)).toBe(false);
    });

    it('普通单元格拆分不改动表格（无合并可拆时保持原样）', () => {
        const spec = createTable(2, 2, 'grid');
        const split = splitTableCell(spec, 0, 0);
        expect(split).toEqual(spec);
    });
});
