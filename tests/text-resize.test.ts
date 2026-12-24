import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { isCornerResize, scaleTextMetrics, textResizeScale } from '../src/text-resize';

const read = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8');

describe('文字角点缩放：比例换算', () => {
    it('只有双字母方向（四角）算角点', () => {
        ['nw', 'ne', 'sw', 'se'].forEach(dir => expect(isCornerResize(dir)).toBe(true));
        ['n', 's', 'e', 'w'].forEach(dir => expect(isCornerResize(dir)).toBe(false));
    });

    it('单个文字取主方向等比缩放，边手柄不缩放', () => {
        expect(textResizeScale(true, true, 2, 1.5)).toBe(2);
        expect(textResizeScale(true, true, 0.5, 0.8)).toBe(0.8);
        expect(textResizeScale(false, true, 2, 1)).toBe(1);
    });

    it('多选文字按面积几何平均缩放', () => {
        expect(textResizeScale(true, false, 4, 1)).toBeCloseTo(2);
        expect(textResizeScale(true, false, 2, 2)).toBeCloseTo(2);
        // 非法 / 非正比例按不变处理
        expect(textResizeScale(true, false, 0, 0)).toBeCloseTo(1);
    });

    it('字号相关度量按比例换算并套用上下限，行高比例不变', () => {
        const base = { fontSize: 30, letterSpacing: 2, lineSpacing: 6, paraSpacing: 8, indent: 12, strokeWidth: 2 };
        const big = scaleTextMetrics(base, 2);
        expect(big).toEqual({ fontSize: 60, letterSpacing: 4, lineSpacing: 12, paraSpacing: 16, indent: 24, strokeWidth: 4 });
        const small = scaleTextMetrics(base, 0.5);
        expect(small.fontSize).toBe(15);
        expect(small.lineSpacing).toBe(3);
        expect(scaleTextMetrics({ ...base, fontSize: 400 }, 4).fontSize).toBe(500);
        expect(scaleTextMetrics({ ...base, fontSize: 1 }, 0.2).fontSize).toBe(1);
        expect(scaleTextMetrics(base, 0).fontSize).toBe(30);
    });

    it('像素行间距 lineSpacing 随字号等比缩放并限制在 0–100', () => {
        const base = { fontSize: 20, letterSpacing: 0, lineSpacing: 8, paraSpacing: 0, indent: 0, strokeWidth: 0 };
        expect(scaleTextMetrics(base, 1.5).lineSpacing).toBe(12);
        expect(scaleTextMetrics(base, 0.5).lineSpacing).toBe(4);
        expect(scaleTextMetrics({ ...base, lineSpacing: 80 }, 3).lineSpacing).toBe(100);
        expect(scaleTextMetrics({ ...base, lineSpacing: -5 }, 2).lineSpacing).toBe(0);
    });
});

describe('文字角点缩放：交互接线', () => {
    it('拖角点时按基准值重新换算，避免逐帧累乘漂移', () => {
        const src = read('../src/interaction.ts');
        expect(src).toContain("import { isCornerResize, scaleTextMetrics, textResizeScale } from './text-resize';");
        const baseCapture = src.match(/text: \{\s*fontSize: x\.text\.fontSize,[\s\S]*?strokeWidth: x\.stroke \? x\.stroke\.width : 0/);
        expect(baseCapture).not.toBeNull();
        expect(src).toContain('const m = scaleTextMetrics(o.text, textScale);');
        expect(src).toContain('t.fontSize = m.fontSize;');
        expect(src).toContain('t.lineSpacing = m.lineSpacing;');
        expect(src).toContain("if (t.sizeMode && t.sizeMode !== 'fixed') applyAutoSize(el);");
    });

    it('角点缩放保留自动尺寸模式，边手柄仍转为固定框', () => {
        const src = read('../src/interaction.ts');
        expect(src).toContain('if (!isCornerResize(it.dir)) {');
        expect(src).toContain("x.text!.sizeMode = 'fixed'; syncElement(x.id);");
    });
});
