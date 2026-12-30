import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { computeTableLayout, createTable, sanitizeTableSpec } from '../src/table-core';

const read = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8');

describe('表格偶数行 / 奇数行 / 偶数列 / 奇数列底色', () => {
    it('即使 zebra = false，偶数行与奇数行底色也分别生效（表头行保持 headerBg）', () => {
        const spec = createTable(5, 2, 'grid'); // grid 默认 zebra: false
        expect(spec.zebra).toBe(false);
        spec.headerBg = '#111111';
        spec.evenBg = '#eeeeee';
        spec.oddBg = '#dddddd';
        const layout = computeTableLayout(spec, 200, 250);
        const bgAt = (r: number, c: number) => layout.cells.find(cell => cell.r === r && cell.c === c)!.bgColor;
        expect(bgAt(0, 0)).toBe('#111111'); // 表头行
        expect(bgAt(1, 0)).toBe('#dddddd');
        expect(bgAt(2, 0)).toBe('#eeeeee');
        expect(bgAt(3, 0)).toBe('#dddddd');
        expect(bgAt(4, 0)).toBe('#eeeeee');
    });

    it('开启奇偶列交替后，非表头格按列奇偶取色；默认不覆盖表头，勾选「列底色包含表头」后覆盖', () => {
        const spec = createTable(4, 4, 'grid');
        spec.headerBg = '#header';
        spec.evenColBg = '#colem';
        spec.oddColBg = '#colod';
        spec.colStripe = true;
        const noHeader = computeTableLayout(spec, 400, 200);
        const bgAt = (layout: ReturnType<typeof computeTableLayout>, r: number, c: number) => layout.cells.find(x => x.r === r && x.c === c)!.bgColor;
        // 默认 colStripeHeader=false：表头行保持 headerBg
        expect(bgAt(noHeader, 0, 0)).toBe('#header');
        expect(bgAt(noHeader, 0, 1)).toBe('#header');
        // 数据行按列交替：列 0/2 偶数列，列 1/3 奇数列
        expect(bgAt(noHeader, 1, 0)).toBe('#colem');
        expect(bgAt(noHeader, 1, 1)).toBe('#colod');
        expect(bgAt(noHeader, 2, 2)).toBe('#colem');
        expect(bgAt(noHeader, 3, 3)).toBe('#colod');
        // 勾选包含表头：表头行也按列交替
        spec.colStripeHeader = true;
        const withHeader = computeTableLayout(spec, 400, 200);
        expect(bgAt(withHeader, 0, 0)).toBe('#colem');
        expect(bgAt(withHeader, 0, 1)).toBe('#colod');
    });

    it('关闭列交替时不按列取色；单元格显式覆盖优先于行列底色', () => {
        const spec = createTable(3, 3, 'grid');
        spec.evenColBg = '#colem';
        spec.oddColBg = '#colod';
        spec.colStripe = false;
        spec.cells[1][1].bgColor = '#cell';
        spec.cells[2][2].bgColor = 'transparent';
        const layout = computeTableLayout(spec, 300, 150);
        const bgAt = (r: number, c: number) => layout.cells.find(x => x.r === r && x.c === c)!.bgColor;
        expect(bgAt(1, 0)).toBe('#ffffff');
        expect(bgAt(1, 1)).toBe('#cell');
        expect(bgAt(2, 2)).toBe('transparent');
    });

    it('列底色字段通过存档清洗往返保留', () => {
        const spec = createTable(2, 2, 'grid');
        spec.colStripe = true;
        spec.colStripeHeader = true;
        spec.evenColBg = '#112233';
        spec.oddColBg = '#445566';
        const clean = sanitizeTableSpec(JSON.parse(JSON.stringify(spec)));
        expect(clean.colStripe).toBe(true);
        expect(clean.colStripeHeader).toBe(true);
        expect(clean.evenColBg).toBe('#112233');
        expect(clean.oddColBg).toBe('#445566');
    });
});

describe('表格字体 / 字号 / 加粗 / 倾斜 / 下划线', () => {
    it('单元格字体、字号、斜体、下划线进入布局模型并驱动所有端渲染', () => {
        const spec = createTable(2, 2, 'grid');
        spec.fontFamily = 'sans-serif';
        spec.cells[0][0].fontFamily = "'KaiTi', serif";
        spec.cells[0][0].fontSize = 22;
        spec.cells[0][0].italic = true;
        spec.cells[0][0].underline = true;
        spec.cells[0][0].runs = [{ text: '样式', bold: false, italic: false, underline: false, color: '' }];
        const layout = computeTableLayout(spec, 200, 100);
        const cell = layout.cells.find(c => c.r === 0 && c.c === 0)!;
        expect(cell.fontFamily).toBe("'KaiTi', serif");
        expect(cell.fontSize).toBe(22);
        expect(cell.italic).toBe(true);
        expect(cell.underline).toBe(true);
        expect(cell.runs[0].italic).toBe(true);
        expect(cell.runs[0].underline).toBe(true);
        const other = layout.cells.find(c => c.r === 1 && c.c === 1)!;
        expect(other.fontFamily).toBe('sans-serif');
        expect(other.italic).toBe(false);
        expect(other.underline).toBe(false);
    });

    it('字体 / 字号 / 斜体 / 下划线字段存档往返保留', () => {
        const spec = createTable(2, 2, 'grid');
        spec.cells[1][1].fontFamily = "'SimSun', serif";
        spec.cells[1][1].fontSize = 18;
        spec.cells[1][1].italic = true;
        spec.cells[1][1].underline = true;
        spec.cells[1][1].bold = true;
        const clean = sanitizeTableSpec(JSON.parse(JSON.stringify(spec)));
        expect(clean.cells[1][1].fontFamily).toBe("'SimSun', serif");
        expect(clean.cells[1][1].fontSize).toBe(18);
        expect(clean.cells[1][1].italic).toBe(true);
        expect(clean.cells[1][1].underline).toBe(true);
        expect(clean.cells[1][1].bold).toBe(true);
    });

    it('面板提供字体下拉、字号、加粗 / 倾斜 / 下划线按钮，且颜色支持实时 input 预览', () => {
        const html = read('../app.html');
        const panel = read('../src/tablepanel.ts');
        const fonts = read('../src/fonts.ts');
        const card = html.slice(html.indexOf('id="tablePanelCard"'), html.indexOf('id="shapeParamCard"'));
        expect(card).toContain('<select id="tblFontFamily"');
        expect(card).toContain('<select id="tblCellFontFamily"');
        expect(card).toContain('id="tblCellFontSize"');
        expect(card).toContain('id="tblCellBold"');
        expect(card).toContain('id="tblCellItalic"');
        expect(card).toContain('id="tblCellUnderline"');
        expect(card).toContain('id="tblColStripe"');
        expect(card).toContain('id="tblEvenColBg"');
        expect(card).toContain('id="tblOddColBg"');
        expect(card).toContain('id="tblColStripeHeader"');
        expect(card).not.toContain('id="tblZebra"');
        expect(fonts).toContain('export function syncTableFontSelect()');
        expect(fonts).toContain("$opt<HTMLSelectElement>('tblFontFamily')");
        expect(fonts).toContain("$opt<HTMLSelectElement>('tblCellFontFamily')");
        expect(panel).toContain("import { syncTableFontSelect } from './fonts';");
        expect(panel).toContain('node.addEventListener(\'input\', () => apply(node.value, false));');
        expect(panel).toContain("onLive('tblHeaderBg'");
        expect(panel).toContain("onLive('tblEvenBg'");
        expect(panel).toContain("onLive('tblOddBg'");
        expect(panel).toContain("onLive('tblEvenColBg'");
        expect(panel).toContain("onLive('tblOddColBg'");
        expect(panel).toContain("onLive('tblCellBg'");
        expect(panel).toContain("onLive('tblCellTextColor'");
        expect(panel).toContain("bindCellToggle('tblCellBold'");
        expect(panel).toContain("bindCellToggle('tblCellItalic'");
        expect(panel).toContain("bindCellToggle('tblCellUnderline'");
        expect(panel).toContain("on('tblFontFamily'");
        expect(panel).toContain("on('tblCellFontFamily'");
        expect(panel).toContain("on('tblCellFontSize'");
    });
});
