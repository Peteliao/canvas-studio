import { describe, expect, it } from 'vitest';
import '../src/state';
import { VECTOR_TEMPLATES } from '../src/template-vector-data';
import { buildVectorElements, vectorTemplateSvg, buildVectorTableSpec } from '../src/template-core';
import { computeTableLayout, cellText } from '../src/table-core';

const priceTpl = VECTOR_TEMPLATES.find(t => t.id === 'v-print-price')!;
const pal = priceTpl.palettes[0];

describe('模板库 A4 精致价目表 → 原生可编辑表格', () => {
    it('三段价目明细改为 3 个原生 table 元素，且几何与原线条版逐格一致', () => {
        expect(priceTpl).toBeTruthy();
        const els = buildVectorElements(priceTpl, pal, 1);
        const tables = els.filter(e => e.type === 'table');
        expect(tables).toHaveLength(3);
        expect(els.filter(e => e.type === 'line')).toHaveLength(4); // 3 条分栏线 + 1 条底线，原版保留
        expect([
            tables.map(t => [t.x, t.y, t.w, t.h, t.table!.rows, t.table!.cols])
        ][0]).toEqual([
            [90, 494, 1060, 352, 4, 2],
            [90, 984, 1060, 352, 4, 2],
            [90, 1474, 1060, 176, 2, 2]
        ]);
        const t0 = tables[0].table!;
        expect(t0.borderWidth).toBe(0);
        expect(t0.headerRows).toBe(0);
        expect(t0.lineHeight).toBe(1.25);
        expect(t0.colWidths[0] * t0.colWidths.length).toBeGreaterThan(0);
        expect(t0.colWidths[0] * 1060).toBeCloseTo(610, 2);
        expect(t0.colWidths[1] * 1060).toBeCloseTo(450, 2);
        expect(t0.cells[0][0].padTop).toBe(30);
        expect(t0.cells[0][1].align).toBe('right');
        expect(t0.cells[0][1].fontWeight).toBe(600);
        expect(cellText(t0.cells[0][0])).toBe('单张海报设计');
        expect(cellText(t0.cells[0][1])).toBe('¥ 680 起');
        expect(cellText(tables[2].table!.cells[1][1])).toBe('¥ 380 起');
        const layout = computeTableLayout(t0, 1060, 352);
        expect(layout.borders).toHaveLength(0);
        expect(layout.cells[0].y).toBe(0);
        expect(layout.cells[0].h).toBe(88);
        expect(layout.cells[0].padTop).toBe(30);
        expect(layout.cells[1].x).toBeCloseTo(610, 2);
        expect(layout.cells[1].w).toBeCloseTo(450, 2);
        expect(layout.cells[0].fontWeight).toBe(400);
        expect(layout.cells[1].fontWeight).toBe(600);
    });

    it('SVG 预览中每个单元格文字坐标与原线条版 <text> 完全一致', () => {
        const svg = vectorTemplateSvg(priceTpl, pal);
        // 原线条版：左列 x=90 align=start，右列 x=700+450=1150 text-anchor=end，baseline=524+30*0.86=549.8
        expect(svg).toContain('<tspan x="90" y="549.8">单张海报设计</tspan>');
        expect(svg).toContain('<tspan x="1150" y="549.8">¥ 680 起</tspan>');
        expect(svg).toContain('<tspan x="90" y="1617.8">模板与源文件交付</tspan>'); // 1474+88+30+25.8
        expect(svg).toContain('font-weight="600"');
        expect(svg).toContain('font-weight="400"');
        // 表头分栏线与底线仍在原位（预览线中心 y+1）
        expect(svg).toContain('x1="90" y1="495" x2="1150" y2="495"');
        expect(svg).toContain('x1="90" y1="1691" x2="1150" y2="1691"');
    });

    it('建筑蓝图 · 规划展板内嵌原生可编辑技术经济指标表', () => {
        const tpl = VECTOR_TEMPLATES.find(t => t.id === 'v-landscape-blueprint');
        expect(tpl).toBeTruthy();
        const tables = tpl!.elements.filter(e => e.type === 'table');
        expect(tables).toHaveLength(1);
        expect(tables[0].name).toBe('技术经济指标表');
        expect(tables[0].table!.headerRows).toBe(1);
        expect(tables[0].table!.merge).toEqual([{ r1: 0, c1: 0, r2: 0, c2: 1 }]);
        const els = buildVectorElements(tpl!, tpl!.palettes[0], 1);
        const built = els.find(e => e.type === 'table')!;
        expect(built.table!.cells[0][0].colSpan).toBe(2);
        expect(built.table!.cells[1][1].textColor).toBeTruthy();
        expect(tpl!.elements.some(e => e.type === 'text' && e.text?.includes('功能分区'))).toBe(true);
        expect(tpl!.elements.some(e => e.type === 'text' && e.text?.includes('图号  UA-2026-04'))).toBe(true);
    });

    it('VectorTableSpec 支持列样式 / 单格样式 / 合并与色键解析', () => {
        const spec = buildVectorTableSpec({
            rows: [['合计', '', ''], ['A', 'B', 'C']],
            colWidths: [0.5, 0.25, 0.25],
            headerRows: 1,
            headerBg: 'accent',
            headerTextColor: '#ffffff',
            cellPadding: 12,
            colStyles: { 1: { align: 'center' } },
            cellStyles: { '1,2': { fontWeight: 700, color: 'accent' } },
            merge: [{ r1: 0, c1: 0, r2: 0, c2: 2 }]
        }, pal, 1);
        expect(spec.headerBg).toBe(pal.accent);
        expect(spec.cells[0][0].colSpan).toBe(3);
        expect(spec.cells[0][1].mergedBy).toEqual([0, 0]);
        expect(spec.cells[1][1].align).toBe('center');
        expect(spec.cells[1][2].fontWeight).toBe(700);
        expect(spec.cells[1][2].textColor).toBe(pal.accent);
    });
});
