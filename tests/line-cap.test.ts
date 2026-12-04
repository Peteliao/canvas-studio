import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
// utils / model / state 存在循环依赖，必须以 state 为入口先加载
import '../src/state';
import { LINE_CAP_LABELS, LINE_CAP_STYLES } from '../src/constants';
import { makeLine } from '../src/model';
import { capInkExtent, capMetrics, capShape, capShaftInset } from '../src/linecap-geometry';
import { capPreviewMarkup, lineCapPaint, lineCapsMarkup } from '../src/linecaps';
import type { LineCapStyle, LineSpec, StrokeGradient } from '../src/types';

const read = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8');

const lineSpec = (extra: Partial<LineSpec> = {}): LineSpec => ({
    style: 'solid', width: 4, color: '#ff0000', wavyAmp: 5, dash: 'solid',
    startCap: 'none', endCap: 'none', ...extra
});

const gradient = (): StrokeGradient => ({
    mode: 'linear',
    stops: [{ color: '#ff0000', pos: 0 }, { color: '#0000ff', pos: 100 }],
    angle: 0, posX: 50, posY: 50
} as StrokeGradient);

describe('端点样式数据：清单与校验', () => {
    it('提供 14 种样式且都有中文标签', () => {
        expect(LINE_CAP_STYLES).toHaveLength(14);
        LINE_CAP_STYLES.forEach(style => {
            expect(LINE_CAP_LABELS[style]).toBeTruthy();
        });
    });

    it('makeLine 保留合法端点样式，缺省与非法值回退 none', () => {
        const ln = makeLine({ startCap: 'arrow', endCap: 'circleHollow' });
        expect(ln.startCap).toBe('arrow');
        expect(ln.endCap).toBe('circleHollow');
        const def = makeLine({});
        expect([def.startCap, def.endCap]).toEqual(['none', 'none']);
        const bad = makeLine({ startCap: 'bogus', endCap: 42 });
        expect([bad.startCap, bad.endCap]).toEqual(['none', 'none']);
    });
});

describe('端点几何：路径与让位', () => {
    it('none 不产生路径，其余样式都返回路径', () => {
        expect(capShape('none', capMetrics(lineSpec()))).toBeNull();
        LINE_CAP_STYLES.filter(s => s !== 'none').forEach(style => {
            const shape = capShape(style, capMetrics(lineSpec()));
            expect(shape, style).not.toBeNull();
            expect(shape!.d.length).toBeGreaterThan(4);
        });
    });

    it('实心款只填充、开口款只描边、空心款描边不填充', () => {
        const m = capMetrics(lineSpec());
        const flags = (style: LineCapStyle) => {
            const s = capShape(style, m)!;
            return [s.fill, s.stroke];
        };
        expect(flags('arrow')).toEqual([false, true]);
        expect(flags('arrowSolid')).toEqual([true, false]);
        expect(flags('arrowWide')).toEqual([true, false]);
        expect(flags('chevronDouble')).toEqual([false, true]);
        expect(flags('triangle')).toEqual([true, false]);
        expect(flags('triangleHollow')).toEqual([false, true]);
        expect(flags('bar')).toEqual([false, true]);
        expect(flags('square')).toEqual([true, false]);
        expect(flags('squareHollow')).toEqual([false, true]);
        expect(flags('circle')).toEqual([true, false]);
        expect(flags('circleHollow')).toEqual([false, true]);
        expect(flags('diamond')).toEqual([true, false]);
        expect(flags('diamondHollow')).toEqual([false, true]);
    });

    it('箭头类不让位，圆点 / 方块 / 菱形的空心款让位更多', () => {
        const ln = lineSpec({ width: 6 });
        expect(capShaftInset('arrow', ln)).toBe(0);
        expect(capShaftInset('triangle', ln)).toBe(0);
        expect(capShaftInset('bar', ln)).toBe(0);
        ['square', 'circle', 'diamond'].forEach(base => {
            const filled = capShaftInset(base as LineCapStyle, ln);
            const hollow = capShaftInset((base + 'Hollow') as LineCapStyle, ln);
            expect(hollow, base).toBeGreaterThan(filled);
            const m = capMetrics(ln);
            expect(filled).toBeCloseTo(m.half * 0.8);
            expect(hollow).toBeCloseTo(m.half + m.width / 2);
        });
    });

    it('导出留白：none 为 0，其余为装饰外沿', () => {
        const ln = lineSpec({ width: 4 });
        expect(capInkExtent('none', ln)).toBe(0);
        const m = capMetrics(ln);
        expect(capInkExtent('arrow', ln)).toBeCloseTo(m.half + m.line / 2);
        expect(capInkExtent('chevronDouble', ln)).toBeCloseTo(m.len * 0.7 + m.line);
        LINE_CAP_STYLES.filter(s => s !== 'none').forEach(style => {
            expect(capInkExtent(style, ln), style).toBeGreaterThan(0);
        });
    });

    it('端点尺寸随线宽放大，细线有下限', () => {
        const thin = capMetrics(lineSpec({ width: 1 }));
        const thick = capMetrics(lineSpec({ width: 12 }));
        expect(thin.len).toBe(9);
        expect(thick.len).toBe(36);
        expect(thick.half).toBe(18);
        expect(thick.line).toBeGreaterThan(thin.line);
    });
});

describe('端点颜色与标记', () => {
    it('纯色线条直接用线色，渐变线条取首尾色标', () => {
        const ln = lineSpec({ color: '#123456' });
        expect(lineCapPaint(ln, null, 'start')).toBe('#123456');
        expect(lineCapPaint(ln, null, 'end')).toBe('#123456');
        const g = gradient();
        expect(lineCapPaint(ln, g, 'start')).toBe('#ff0000');
        expect(lineCapPaint(ln, g, 'end')).toBe('#0000ff');
    });

    it('编辑器 / SVG 共用标记：起点在 0，终点镜像在宽度处', () => {
        const ln = lineSpec({ startCap: 'arrow', endCap: 'circleHollow' });
        const markup = lineCapsMarkup(ln, 300, 20, '#111111', '#222222');
        expect(markup).toContain('translate(0 10)');
        expect(markup).toContain('translate(300 10) scale(-1 1)');
        expect(markup).toContain('#111111');
        expect(markup).toContain('#222222');
        expect(markup.match(/<path/g)).toHaveLength(2);
    });

    it('两端都 none 时不产生标记', () => {
        expect(lineCapsMarkup(lineSpec(), 300, 20, '#000', '#000')).toBe('');
    });

    it('面板预览：none 只画线，其他样式带路径', () => {
        const none = capPreviewMarkup('none', 'start');
        expect(none).toContain('<line');
        expect(none).not.toContain('<path');
        const arrow = capPreviewMarkup('arrow', 'start');
        expect(arrow).toContain('<line');
        expect(arrow).toContain('<path');
        expect(capPreviewMarkup('arrow', 'end')).toContain('scale(-1 1)');
    });
});

describe('端点样式接入：编辑器 / 导出 / 面板', () => {
    it('编辑器线条叠加端点 SVG 层', () => {
        const render = read('../src/render.ts');
        expect(render).toContain("caps.setAttribute('class', 'line-caps')");
        expect(render).toContain('lineCapsMarkup(ln, el.w, renderH, startPaint, endPaint)');
        expect(render).toContain('capShaftInset(ln.startCap, ln)');
        const css = read('../style.css');
        expect(css).toContain('.line-caps {');
    });

    it('PNG 导出绘制端点并让线身', () => {
        const exporter = read('../src/exporter.ts');
        expect(exporter).toContain('drawLineCaps(ctx, ln, el.w, h, startPaint, endPaint)');
        expect(exporter).toContain('capShaftInset(ln.startCap, ln) + ln.width / 2');
    });

    it('SVG 导出输出端点标记，导出边界预留装饰空间', () => {
        const vector = read('../src/vector-export.ts');
        expect(vector).toContain('lineCapsMarkup(ln, el.w, h, lineCapPaint(ln, sg, \'start\'), lineCapPaint(ln, sg, \'end\'))');
        const bounds = read('../src/export-bounds.ts');
        expect(bounds).toContain("from './linecap-geometry'");
        expect(bounds).toContain('capInkExtent(el.line.startCap, el.line)');
    });

    it('面板有起点 / 终点按钮与样式浮层', () => {
        const html = read('../index.html');
        expect(html).toContain('id="lineCapStartBtn"');
        expect(html).toContain('id="lineCapEndBtn"');
        expect(html).toContain('id="lineCapPopover"');
        expect(html).toContain('id="lineCapPopGrid"');
        const panel = read('../src/panel.ts');
        expect(panel).toContain('syncLineCapControls(');
        const ui = read('../src/linecap-ui.ts');
        expect(ui).toContain("document.addEventListener('pointerdown'");
        expect(ui).toContain("e.key !== 'Escape'");
        const main = read('../src/main.ts');
        expect(main).toContain('bindLineCapControls()');
    });

    it('修改线宽 / 线型时保留已选端点样式', () => {
        const styles = read('../src/styles.ts');
        expect(styles).toContain("{ startCap: e.line!.startCap, endCap: e.line!.endCap }");
        const ui = read('../src/linecap-ui.ts');
        expect(ui).toContain('makeLine(Object.assign({}, e.line, side === \'start\' ? { startCap: style } : { endCap: style }))');
    });
});
