import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { textLineBaseline } from '../src/text-baseline';

const exporter = readFileSync(new URL('../src/exporter.ts', import.meta.url), 'utf8');
const main = readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8');

describe('导出位置一致性', () => {
    it('字体加载完成后导出前重新测量文本', () => {
        expect(exporter).toMatch(/document\.fonts\.ready[\s\S]{0,200}repairTextFit\(list\)/);
    });

    it('应用启动时字体加载完成后同步文本尺寸到画布', () => {
        expect(main).toMatch(/document\.fonts\.ready[\s\S]{0,200}repairTextFit\(state\.model\.elements\)/);
    });

    it('SVG 导出前同样修复文本尺寸', () => {
        expect(exporter).toMatch(/exportElementsFor\(scope\)[\s\S]{0,80}repairTextFit\(elements\)/);
    });

    it('文字基线按 CSS 行高加入半行距', () => {
        expect(textLineBaseline(20, 2, 17, 3)).toBeCloseTo(27);
        expect(textLineBaseline(20, 1, 17, 3)).toBeCloseTo(17);
        expect(exporter).toContain("ctx.textBaseline = 'alphabetic'");
        expect(exporter).toContain('textLineBaseline(t.fontSize, t.lineHeight, ascent, descent)');
    });
});
