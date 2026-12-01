import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const src = readFileSync(new URL('../src/selectiontools.ts', import.meta.url), 'utf8');

describe('样式刷文字排版', () => {
    it('提供字体、字号、字重、间距与对齐选项', () => {
        expect(src).toContain("mode: 'textFont'");
        expect(src).toContain("mode: 'textSize'");
        expect(src).toContain("mode: 'textWeight'");
        expect(src).toContain("mode: 'textSpacing'");
        expect(src).toContain("mode: 'textAlign'");
    });

    it('文字选项仅限文字源与目标', () => {
        expect(src).toMatch(/isTextMode\(mode\)\)\s*return source\.type === 'text' && target\.type === 'text'/);
    });

    it('应用文字样式后重新计算文本框尺寸', () => {
        expect(src).toContain('applyAutoSize(target)');
    });
});
