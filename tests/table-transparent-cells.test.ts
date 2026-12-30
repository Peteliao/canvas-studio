import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { computeTableLayout, createTable, sanitizeTableSpec } from '../src/table-core';

const read = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8');

describe('表格单元格透明底色', () => {
    it('单元格 bgColor = transparent 作为显式覆盖保留，不再回落到表头 / 行 / 列默认底色', () => {
        const spec = createTable(3, 2, 'grid');
        spec.cells[1][1].bgColor = 'transparent';
        const layout = computeTableLayout(spec, 200, 150);
        expect(layout.cells.find(c => c.r === 1 && c.c === 1)!.bgColor).toBe('transparent');
        expect(layout.cells.find(c => c.r === 0 && c.c === 0)!.bgColor).toBe('#f1f5f9');
        expect(layout.cells.find(c => c.r === 2 && c.c === 0)!.bgColor).toBe('#ffffff');
    });

    it('存档清洗往返保留 transparent 单元格底色与默认值的区别', () => {
        const spec = createTable(2, 2, 'grid');
        spec.cells[0][1].bgColor = 'transparent';
        const clean = sanitizeTableSpec(JSON.parse(JSON.stringify(spec)));
        expect(clean.cells[0][1].bgColor).toBe('transparent');
        expect(clean.cells[1][0].bgColor).toBeUndefined();
    });

    it('表格参数面板为所选单元格提供独立「透明」按钮，且可区分透明与恢复默认', () => {
        const html = read('../app.html');
        const panel = read('../src/tablepanel.ts');
        const card = html.slice(html.indexOf('id="tablePanelCard"'), html.indexOf('id="shapeParamCard"'));
        expect(card).toContain('data-tbl-act="transparentCellBg"');
        expect(card).toMatch(/data-tbl-act="transparentCellBg"[^>]*aria-pressed="false"/);
        expect(card).toContain('<span>透明</span>');
        expect(card).toContain('data-tbl-act="clearCellBg"');
        expect(card).toContain('恢复默认底色（表头 / 行 / 列规则）');
        expect(panel).toContain("case 'transparentCellBg': updateCells(c => { c.bgColor = 'transparent'; }); break;");
        expect(panel).toContain("transparentBtn.classList.toggle('active', cellTransparent);");
        expect(panel).toContain("transparentBtn.setAttribute('aria-pressed', String(cellTransparent));");
        expect(panel).toContain('当前为透明色（透出画布与下层物件）');
        expect(panel).toContain("case 'clearCellBg': updateCells(c => { delete c.bgColor; }); break;");
    });

    it('透明单元格真正透出画布：编辑器 / PNG / SVG / PDF 都不再为表格元素铺自身底色', () => {
        const render = read('../src/render.ts');
        const exporter = read('../src/exporter.ts');
        const svg = read('../src/vector-export.ts');
        const pdf = read('../src/pdf-vector.ts');
        const model = read('../src/model.ts');
        expect(model).toContain('base.fill = makeFill({ mode: \'solid\', color: \'#ffffff\', enabled: false });');
        expect(render).toContain("cell.bgColor && cell.bgColor !== 'transparent' ? `background:${cell.bgColor}` : 'background:transparent'");
        expect(render).toMatch(/el\.type === 'table'[\s\S]{0,260}ss\.background = 'transparent';/);
        expect(render).not.toMatch(/el\.type === 'table'[\s\S]{0,260}fillToCSS\(el\.fill\)/);
        expect(exporter).toContain('// 表格元素自身不铺底色');
        expect(svg).toContain('// 表格元素自身不铺底色');
        expect(pdf).toContain('// 表格元素自身不铺底色，透明单元格直接透出下层');
        expect(exporter).toContain("if (cell.bgColor && cell.bgColor !== 'transparent') {");
        expect(svg).toContain("if (cell.bgColor && cell.bgColor !== 'transparent') {");
        expect(pdf).toContain("if (cell.bgColor && cell.bgColor !== 'transparent') {");
    });

    it('表格不再提供通用元素填充/描边入口，颜料桶「无填充」给单元格上色时写入 transparent', () => {
        const caps = read('../src/capabilities.ts');
        const table = read('../src/table.ts');
        expect(caps).toContain("el.type === 'line' || el.type === 'text' || el.type === 'table'");
        expect(caps).toContain("el.type !== 'boolean' && el.type !== 'table'");
        expect(table).toContain("const bg = fillColor === 'none' ? 'transparent' : fillColor;");
        expect(table).toContain('next.cells[ar][ac].bgColor = bg;');
    });
});
