import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
// utils / model / state 存在循环依赖，必须以 state 为入口先加载
import '../src/state';
import { gradientToFill, lineDashMask, lineDotMask, wavyGradientDataURI } from '../src/style';
import type { LineSpec, StrokeGradient } from '../src/types';

const read = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8');

const lineSpec = (extra: Partial<LineSpec> = {}): LineSpec => ({
    style: 'solid', width: 4, color: '#ff0000', wavyAmp: 5, dash: 'solid', ...extra
} as LineSpec);

const gradient = (extra: Partial<StrokeGradient> = {}): StrokeGradient => ({
    mode: 'linear',
    stops: [{ color: '#ff0000', pos: 0 }, { color: '#0000ff', pos: 100 }],
    angle: 0, posX: 50, posY: 50,
    ...extra
} as StrokeGradient);

describe('描边粗细：滑块右侧数值框', () => {
    it('数值框存在且替换了只读数值标签', () => {
        const html = read('../index.html');
        expect(html).toContain('id="strokeWidthInput"');
        expect(html).not.toContain('id="strokeWidthVal"');
        expect(html).toMatch(/id="strokeWidth" min="0" max="30"/);
    });

    it('描边粗细控件支持一位小数（step=0.1）', () => {
        const html = read('../index.html');
        expect(html).toMatch(/id="strokeWidth" min="0" max="30" step="0\.1"/);
        expect(html).toMatch(/id="strokeWidthInput"[^>]*step="0\.1"/);
        expect(html).toMatch(/id="paintPopWidthRange"[^>]*step="0\.1"/);
        expect(html).toMatch(/id="paintPopWidthNum"[^>]*step="0\.1"/);
        const utils = read('../src/utils.ts');
        expect(utils).toContain('export const round1 = (v: number): number => Math.round(v * 10) / 10;');
        const swatches = read('../src/swatches.ts');
        expect(swatches).toContain('const v = round1(clamp(finite(raw, 0), 0, 30));');
        expect(swatches).toContain('if (document.activeElement !== widthInput) widthInput.value = String(strokeWidth);');
        const railstroke = read('../src/railstroke.ts');
        expect(railstroke).toContain('const v = round1(clamp(finite(raw, 0), 0, 30));');
        expect(railstroke).toContain('const v = el ? round1(elementWidth(el)) : 0;');
    });

    it('输入数值与拖动滑块都会应用并互相同步', () => {
        const swatches = read('../src/swatches.ts');
        expect(swatches).toContain("export function applyStrokeWidth(source: 'slider' | 'number')");
        expect(swatches).toContain("range.value = String(v);");
        expect(swatches).toContain("if (source === 'slider') num.value = String(v);");
        const actions = read('../src/actions.ts');
        expect(actions).toContain("strokeWidth: () => applyStrokeWidth('slider'),");
        expect(actions).toContain("strokeWidthInput: () => applyStrokeWidth('number'),");
        const panel = read('../src/panel.ts');
        expect(panel).toContain("'strokeWidthInput'");
    });
});

describe('线条渐变填充', () => {
    it('描边渐变转填充：模式、色标与首尾颜色一致', () => {
        const f = gradientToFill(gradient({ mode: 'radial', angle: 30, posX: 20, posY: 70 }), '#123456');
        expect(f.enabled).toBe(true);
        expect(f.mode).toBe('radial');
        expect(f.color).toBe('#ff0000');
        expect(f.start).toBe('#ff0000');
        expect(f.end).toBe('#0000ff');
        expect(f.alpha).toBe(1);
        expect([f.angle, f.posX, f.posY]).toEqual([30, 20, 70]);
    });

    it('色标缺失时回退为线条纯色', () => {
        const f = gradientToFill(gradient({ stops: [] as StrokeGradient['stops'] }), '#abcdef');
        expect(f.stops).toHaveLength(2);
        expect(f.stops[0].color).toBe('#abcdef');
        expect(f.stops[1].color).toBe('#abcdef');
    });

    it('虚线 / 点线遮罩按线宽换算节距', () => {
        expect(lineDashMask(lineSpec({ style: 'dashed', width: 4 })))
            .toBe('repeating-linear-gradient(to right, #000 0 12px, transparent 12px 20px)');
        const dot = lineDotMask(lineSpec({ style: 'dotted', width: 4 }));
        expect(dot.image).toContain('radial-gradient(circle at 50% 50%, #000 2px, transparent 2px)');
        expect(dot.size).toBe('8.8px 100%');
    });

    it('波浪线渐变生成整条 SVG：渐变定义 + 渐变描边 + 波形路径', () => {
        const uri = wavyGradientDataURI(lineSpec({ style: 'wavy' }), gradient(), 300, 20);
        expect(uri.startsWith('data:image/svg+xml,')).toBe(true);
        const svg = decodeURIComponent(uri.slice('data:image/svg+xml,'.length));
        expect(svg).toContain('<linearGradient id="lwg"');
        expect(svg).toContain('stroke="url(#lwg)"');
        expect(svg).toContain('stroke-width="4"');
        expect(svg).toContain('<path d="M 0 10 Q');
        expect(svg).toContain('width="300" height="20"');
    });

    it('编辑器 / PNG / SVG / 面板都接入线条渐变', () => {
        const render = read('../src/render.ts');
        expect(render).toContain('function renderLineGradient(');
        expect(render).toContain('const g = el.stroke && el.stroke.gradient');
        const exporter = read('../src/exporter.ts');
        expect(exporter).toMatch(/function drawLineElement[\s\S]*?canvasGradient\(ctx, sg\.mode/);
        const vector = read('../src/vector-export.ts');
        expect(vector).toContain("strokeDefMarkup('lg' + i, sg)");
        const panel = read('../src/panel.ts');
        expect(panel).toContain("$<HTMLSelectElement>('strokePaintMode').disabled = !cap.canStrokeGradient;");
        const swatches = read('../src/swatches.ts');
        expect(swatches).toMatch(/if \(e\.type === 'line'\)\s*\{?\s*e\.stroke = Object\.assign/);
    });
});
