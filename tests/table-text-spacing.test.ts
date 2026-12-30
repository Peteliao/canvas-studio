import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { computeTableLayout, createTable, sanitizeTableSpec } from '../src/table-core';

const read = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8');

describe('表格文字行间距 / 字间距', () => {
    it('全局行间距与字间距进入单元格布局，单元格覆盖优先', () => {
        const spec = createTable(2, 2, 'grid');
        spec.lineSpacing = 8;
        spec.letterSpacing = 2.5;
        let layout = computeTableLayout(spec, 200, 100);
        expect(layout.cells[0].lineSpacing).toBe(8);
        expect(layout.cells[0].letterSpacing).toBe(2.5);
        expect(layout.cells[3].lineSpacing).toBe(8);
        expect(layout.cells[3].letterSpacing).toBe(2.5);

        spec.cells[0][0].lineSpacing = 14;
        spec.cells[0][0].letterSpacing = -1.5;
        layout = computeTableLayout(spec, 200, 100);
        const c00 = layout.cells.find(c => c.r === 0 && c.c === 0)!;
        const c01 = layout.cells.find(c => c.r === 0 && c.c === 1)!;
        expect(c00.lineSpacing).toBe(14);
        expect(c00.letterSpacing).toBe(-1.5);
        // 未覆盖的单元格继续跟随表格默认
        expect(c01.lineSpacing).toBe(8);
        expect(c01.letterSpacing).toBe(2.5);
    });

    it('行间距 / 字间距字段存档往返保留并夹取合法范围', () => {
        const spec = createTable(2, 2, 'grid');
        spec.lineSpacing = 12;
        spec.letterSpacing = 3;
        spec.cells[1][1].lineSpacing = 20;
        spec.cells[1][1].letterSpacing = 5;
        spec.cells[0][0].lineSpacing = 999;
        spec.cells[0][0].letterSpacing = -999;
        const clean = sanitizeTableSpec(JSON.parse(JSON.stringify(spec)));
        expect(clean.lineSpacing).toBe(12);
        expect(clean.letterSpacing).toBe(3);
        expect(clean.cells[1][1].lineSpacing).toBe(20);
        expect(clean.cells[1][1].letterSpacing).toBe(5);
        expect(clean.cells[0][0].lineSpacing).toBe(100);
        expect(clean.cells[0][0].letterSpacing).toBe(-10);
    });

    it('斜线表头（水平 / 辐射）统一字号会随行间距、字间距重新拟合，间距越大字号不增且仍保持统一', () => {
        const make = (layoutMode: 'horizontal' | 'radial', lineSpacing: number, letterSpacing: number) => {
            const spec = createTable(2, 2, 'grid');
            spec.cells[0][0].diagonal = 4;
            spec.cells[0][0].diagonalLayout = layoutMode;
            spec.cells[0][0].runs = [{ text: '第1名\n第2名\n第3名\n第4名\n第5名', bold: false, italic: false, underline: false, color: '' }];
            spec.lineSpacing = lineSpacing;
            spec.letterSpacing = letterSpacing;
            return computeTableLayout(spec, 384, 176).cells.find(c => c.r === 0 && c.c === 0)!;
        };
        for (const mode of ['horizontal', 'radial'] as const) {
            const base = make(mode, 0, 0);
            const spaced = make(mode, 10, 4);
            expect(spaced.lineSpacing).toBe(10);
            expect(spaced.letterSpacing).toBe(4);
            expect(new Set(base.diagRegions.map(r => r.fontSize)).size).toBe(1);
            expect(new Set(spaced.diagRegions.map(r => r.fontSize)).size).toBe(1);
            expect(spaced.diagRegions[0].fontSize).toBeLessThanOrEqual(base.diagRegions[0].fontSize);
        }
        // 单元格局部字间距覆盖表格默认
        const spec = createTable(2, 2, 'grid');
        spec.cells[0][0].diagonal = 2;
        spec.letterSpacing = 0;
        spec.cells[0][0].letterSpacing = 3;
        const cell = computeTableLayout(spec, 300, 150).cells.find(c => c.r === 0 && c.c === 0)!;
        expect(cell.letterSpacing).toBe(3);
    });

    it('面板提供全局与所选单元格的行间距 / 字间距输入，并接入编辑器 / PNG / SVG / PDF', () => {
        const html = read('../app.html');
        const card = html.slice(html.indexOf('id="tablePanelCard"'), html.indexOf('id="shapeParamCard"'));
        for (const id of ['tblLineSpacing', 'tblLetterSpacing', 'tblCellLineSpacing', 'tblCellLetterSpacing']) {
            expect(card).toContain(`id="${id}"`);
        }
        const panel = read('../src/tablepanel.ts');
        expect(panel).toContain("on('tblLineSpacing'");
        expect(panel).toContain("on('tblLetterSpacing'");
        expect(panel).toContain("on('tblCellLineSpacing'");
        expect(panel).toContain("on('tblCellLetterSpacing'");
        expect(panel).toContain('lineSpacing: cell.lineSpacing, letterSpacing: cell.letterSpacing');
        const render = read('../src/render.ts');
        expect(render).toContain('lineSpacing: cell.lineSpacing,');
        expect(render).toContain('letterSpacing: cell.letterSpacing,');
        expect(render).toContain('letter-spacing:${round2(cell.letterSpacing)}px;');
        const exporter = read('../src/exporter.ts');
        expect(exporter).toContain('function drawTableTokens');
        expect(exporter).toContain('l.style.lineHeight + l.style.lineSpacing / Math.max(1, cell.fontSize)');
        expect(exporter).toContain('l.style.lineHeight + l.style.lineSpacing / Math.max(1, region.fontSize)');
        const svg = read('../src/vector-export.ts');
        expect(svg).toContain('letter-spacing="${round2(spacing)}"');
        expect(svg).toContain('l.style.lineHeight + l.style.lineSpacing / Math.max(1, cell.fontSize)');
        const pdf = read('../src/pdf-vector.ts');
        expect(pdf).toContain('lineSpacing: cell.lineSpacing, letterSpacing: cell.letterSpacing');
        expect(pdf).toContain('{ letterSpacing: spacing }');
        const core = read('../src/table-core.ts');
        expect(core).toContain('letterSpacing = 0, lineSpacing = 0');
        expect(core).toContain('fitDiagFontSize(labels, boxes, baseFont, letterSpacing, lineSpacing)');
    });
});
