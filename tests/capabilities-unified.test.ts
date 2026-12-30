import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { state } from '../src/state';
import { buildElement } from '../src/model';
import { elementCapabilities, quickPaintCapabilities } from '../src/capabilities';
import type { CanvasElement, ElementType } from '../src/types';

void state;

function make(type: ElementType, opts: { light?: boolean; closed?: boolean; filled?: boolean; svgEditable?: boolean; hasImage?: boolean } = {}): CanvasElement {
    const el = buildElement(type, 0, 0);
    if (opts.light) el.light = { kind: 'point', role: 'core', mood: 'sun', intensity: 100, feather: 60, gain: 1 };
    if (type === 'curve') el.curve = { ...el.curve!, closed: !!opts.closed, filled: !!opts.filled, strokeOn: true };
    if (type === 'image') {
        if (opts.hasImage !== false) el.image = { assetId: 'a', originalAssetId: 'a', crop: null };
        if (opts.svgEditable) el.svgEditable = true;
    }
    return el;
}

describe('elementCapabilities：单选能力', () => {
    it('空选时全部能力为 false', () => {
        const cap = elementCapabilities([]);
        expect(cap.count).toBe(0);
        expect(cap.canFill).toBe(false);
        expect(cap.canStroke).toBe(false);
        expect(cap.canBlendOpacity).toBe(false);
    });

    it('矩形：可填充/渐变/描边/对齐/角点/投影/透明，不可波浪与线端', () => {
        const cap = elementCapabilities([make('rect')]);
        expect(cap.single && cap.allSameType).toBe(true);
        expect(cap.canFill).toBe(true);
        expect(cap.canFillAlpha).toBe(true);
        expect(cap.canStroke).toBe(true);
        expect(cap.canStrokeAlign).toBe(true);
        expect(cap.canStrokeGradient).toBe(true);
        expect(cap.canCornerRadius).toBe(true);
        expect(cap.canShadow).toBe(true);
        expect(cap.canBlendOpacity).toBe(true);
        expect(cap.canTransparency).toBe(true);
        expect(cap.canWavy).toBe(false);
        expect(cap.canStrokeLineCaps).toBe(false);
    });

    it('线条：可描边渐变/线端/波浪，不可填充/对齐/角点/投影', () => {
        const cap = elementCapabilities([make('line')]);
        expect(cap.canStroke).toBe(true);
        expect(cap.canStrokeGradient).toBe(true);
        expect(cap.canStrokeLineCaps).toBe(true);
        expect(cap.canWavy).toBe(true);
        expect(cap.canFill).toBe(false);
        expect(cap.canStrokeAlign).toBe(false);
        expect(cap.canCornerRadius).toBe(false);
        expect(cap.canShadow).toBe(true);
        expect(cap.canTransparency).toBe(false);
    });

    it('闭合已填充曲线可填充渐变，开放/未填充曲线不可填充但可线端', () => {
        const closed = elementCapabilities([make('curve', { closed: true, filled: true })]);
        expect(closed.canFill).toBe(true);
        expect(closed.canFillAlpha).toBe(true);
        expect(closed.canStrokeLineCaps).toBe(true);
        expect(closed.canStrokeAlign).toBe(false);
        expect(closed.canStrokeGradient).toBe(false); // 曲线走独立曲线描边渐变

        const open = elementCapabilities([make('curve', { closed: false, filled: false })]);
        expect(open.canFill).toBe(false);
        expect(open.canStrokeLineCaps).toBe(true);
    });

    it('光照：仅保留混合模式与不透明度，禁用填充/描边/投影/角点', () => {
        const cap = elementCapabilities([make('rect', { light: true })]);
        expect(cap.allLight).toBe(true);
        expect(cap.canBlendOpacity).toBe(true);
        expect(cap.canFill).toBe(false);
        expect(cap.canStroke).toBe(false);
        expect(cap.canShadow).toBe(false);
        expect(cap.canCornerRadius).toBe(false);
    });

    it('普通位图不填充色但保留填充透明度；可编辑 SVG 支持填充', () => {
        const bitmap = elementCapabilities([make('image', { hasImage: true })]);
        expect(bitmap.allBitmapImage).toBe(true);
        expect(bitmap.canFill).toBe(false);
        expect(bitmap.canFillAlpha).toBe(true);
        expect(bitmap.canStroke).toBe(true);
        expect(bitmap.canCornerRadius).toBe(true);

        const svg = elementCapabilities([make('image', { hasImage: true, svgEditable: true })]);
        expect(svg.allBitmapImage).toBe(false);
        expect(svg.canFill).toBe(true);
    });

    it('表格的填充 / 描边由表格参数控制，不暴露通用元素填充入口', () => {
        const cap = elementCapabilities([make('table')]);
        expect(cap.canFill).toBe(false);
        expect(cap.canFillAlpha).toBe(false);
        expect(cap.canStroke).toBe(false);
        expect(quickPaintCapabilities([make('table')])).toEqual({ fill: false, stroke: false });
    });

    it('心形等曲线密集形状不支持角点，硬角形状支持', () => {
        expect(elementCapabilities([make('star')]).canCornerRadius).toBe(true);
        expect(elementCapabilities([make('heart')]).canCornerRadius).toBe(false);
    });
});

describe('elementCapabilities：多选求交集', () => {
    it('矩形 + 线条：填充/对齐/角点被交集消除，仅保留公共描边与投影/透明', () => {
        const cap = elementCapabilities([make('rect'), make('line')]);
        expect(cap.allSameType).toBe(false);
        expect(cap.canFill).toBe(false);
        expect(cap.canStrokeAlign).toBe(false);
        expect(cap.canCornerRadius).toBe(false);
        expect(cap.canWavy).toBe(false);
        expect(cap.canStroke).toBe(true);
        expect(cap.canStrokeGradient).toBe(true);
        expect(cap.canShadow).toBe(true);
        expect(cap.canBlendOpacity).toBe(true);
    });

    it('全文字 / 全线条 / 全曲线同型标志正确', () => {
        expect(elementCapabilities([make('text'), make('text')]).allText).toBe(true);
        expect(elementCapabilities([make('line'), make('line')]).allLine).toBe(true);
        expect(elementCapabilities([make('line'), make('line')]).canWavy).toBe(true);
        const curves = elementCapabilities([make('curve', { closed: true, filled: true }), make('curve', { closed: true, filled: true })]);
        expect(curves.allCurve).toBe(true);
        expect(curves.canFill).toBe(true);
        expect(curves.canStrokeLineCaps).toBe(true);
    });

    it('多选混入光照会关掉投影与描边，但保留混合模式', () => {
        const cap = elementCapabilities([make('rect'), make('rect', { light: true })]);
        expect(cap.canShadow).toBe(false);
        expect(cap.canStroke).toBe(false);
        expect(cap.canBlendOpacity).toBe(true);
    });
});

describe('quickPaintCapabilities：选中浮条快捷填充/描边按钮', () => {
    it('形状、可编辑 SVG、闭合曲线可同时提供填充与描边；线条/位图只提供描边', () => {
        expect(quickPaintCapabilities([make('rect')])).toEqual({ fill: true, stroke: true });
        const svg = make('image', { hasImage: true, svgEditable: true });
        expect(quickPaintCapabilities([svg])).toEqual({ fill: true, stroke: true });
        const closed = make('curve', { closed: true, filled: false });
        expect(quickPaintCapabilities([closed])).toEqual({ fill: true, stroke: true });
        expect(quickPaintCapabilities([make('line')])).toEqual({ fill: false, stroke: true });
        expect(quickPaintCapabilities([make('image', { hasImage: true })])).toEqual({ fill: false, stroke: true });
        const open = make('curve', { closed: false, filled: false });
        expect(quickPaintCapabilities([open])).toEqual({ fill: false, stroke: true });
    });

    it('文字提供填充入口（文字颜色），不重复显示描边；光照/布尔/锁定/空选均不显示', () => {
        expect(quickPaintCapabilities([make('text')])).toEqual({ fill: true, stroke: false });
        expect(quickPaintCapabilities([make('rect', { light: true })])).toEqual({ fill: false, stroke: false });
        expect(quickPaintCapabilities([make('boolean')])).toEqual({ fill: false, stroke: false });
        const locked = make('rect'); locked.locked = true;
        expect(quickPaintCapabilities([locked])).toEqual({ fill: false, stroke: false });
        expect(quickPaintCapabilities([])).toEqual({ fill: false, stroke: false });
    });

    it('多选取交集：矩形+线条仅保留描边；矩形+文字仅保留填充', () => {
        expect(quickPaintCapabilities([make('rect'), make('line')])).toEqual({ fill: false, stroke: true });
        expect(quickPaintCapabilities([make('rect'), make('text')])).toEqual({ fill: true, stroke: false });
    });
});

describe('统一原语接线校验', () => {
    it('检查器与左侧描边弹层共用 elementCapabilities', () => {
        const panel = readFileSync(new URL('../src/panel.ts', import.meta.url), 'utf8');
        const rail = readFileSync(new URL('../src/railstroke.ts', import.meta.url), 'utf8');
        expect(panel).toContain("import { elementCapabilities } from './capabilities'");
        expect(panel).toContain('const cap = elementCapabilities(els);');
        expect(rail).toContain('elementCapabilities(selectedEls()).canStrokeAlign');
    });

    it('渐变编辑器合并为两份共享状态（Fill / Stroke），保留四个 DOM 宿主', () => {
        const src = readFileSync(new URL('../src/gradeditor.ts', import.meta.url), 'utf8');
        const html = readFileSync(new URL('../app.html', import.meta.url), 'utf8');
        expect(src).toContain('两份共享状态（Fill 填充 / Stroke 描边）');
        expect(src).toMatch(/let fillEd: Editor \| null = null;\s*let strokeEd: Editor \| null = null;/);
        expect(src).toContain('setCurveGradientStops = (stops: GradientStop[]): void => setStops(fillEd, stops)');
        expect(src).toContain('setCurveStrokeGradientStops = (stops: GradientStop[]): void => setStops(strokeEd, stops)');
        expect(src).toContain("mount($('elGradEditor'), fillEd, h.fill)");
        expect(src).toContain("mount($('curveGradEditor'), fillEd, h.curve)");
        expect(src).toContain("mount($('strokeGradEditor'), strokeEd, h.stroke)");
        expect(src).toContain("mount($('curveStrokeGradEditor'), strokeEd, h.curveStroke)");
        ['elGradEditor', 'curveGradEditor', 'strokeGradEditor', 'curveStrokeGradEditor'].forEach(id => {
            expect(html).toContain('id="' + id + '"');
        });
    });

    it('所有颜色项统一为色块 + Hex + 吸管，并共用 bindColorField', () => {
        const actions = readFileSync(new URL('../src/actions.ts', import.meta.url), 'utf8');
        ['elColorInput', 'curveFillColor', 'curveStrokeColor', 'strokeColor', 'shadowColor'].forEach(picker => {
            expect(actions).toContain('bindColorField(\'' + picker + '\'');
        });
        const html = readFileSync(new URL('../app.html', import.meta.url), 'utf8');
        ['elColorHex', 'curveFillHex', 'curveStrokeHex', 'strokeColorHex', 'shadowColorHex'].forEach(hex => {
            expect(html).toContain('id="' + hex + '"');
        });
    });
});
