import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
// utils / model / state 存在循环依赖，必须以 state 为入口先加载
import '../src/state';
import { LINE_CAP_LABELS, LINE_CAP_STYLES } from '../src/constants';
import { makeCurve, makeFill, makeLine, validateElement } from '../src/model';
import { defaultLineColor, curveEndTangents } from '../src/style';
import { capInkExtent, capMetrics, capShape, capShaftInset } from '../src/linecap-geometry';
import { capPreviewMarkup, curveCapsMarkup, lineCapPaint, lineCapsMarkup } from '../src/linecaps';
import type { Curve, LineCapStyle, LineSpec, StrokeGradient } from '../src/types';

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

    it('箭头 / 空心三角不穿头：线身按端点几何让位，bar / none 不让位', () => {
        const ln = lineSpec({ width: 20 });
        const m = capMetrics(ln);
        expect(capShaftInset('none', ln)).toBe(0);
        expect(capShaftInset('bar', ln)).toBe(0);
        // 空心三角让出整个长度，线身止步于底边，绝不穿入空心内部
        expect(capShaftInset('triangleHollow', ln)).toBeCloseTo(m.len);
        // 开口箭头 / 双箭头 / 实心三角微调缩进，避免圆头线端捅出 (0, 0) 尖端
        (['arrow', 'chevronDouble', 'triangle'] as LineCapStyle[]).forEach(style => {
            expect(capShaftInset(style, ln), style).toBeCloseTo(m.line * 0.65);
            expect(capShaftInset(style, ln), style).toBeGreaterThan(0);
        });
        // 实心 / 宽箭头让到凹槽内侧，避免粗线露头
        expect(capShaftInset('arrowSolid', ln)).toBeCloseTo(m.len * 0.55);
        expect(capShaftInset('arrowWide', ln)).toBeCloseTo(m.len * 0.55);
        // 粗线身穿透防护：20px 线宽下箭头类让位必须大于半个线宽（圆头伸出量）
        expect(capShaftInset('triangleHollow', ln)).toBeGreaterThan(ln.width / 2);
        expect(capShaftInset('arrowSolid', ln)).toBeGreaterThan(ln.width / 2);
    });

    it('圆点 / 方块 / 菱形的空心款让位更多', () => {
        const ln = lineSpec({ width: 6 });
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

    it('端点尺寸随线宽放大，细线有下限且端点描边不比线身更粗', () => {
        const thin = capMetrics(lineSpec({ width: 1 }));
        const thick = capMetrics(lineSpec({ width: 12 }));
        expect(thin.len).toBe(9);
        expect(thick.len).toBe(36);
        expect(thick.half).toBe(18);
        expect(thick.line).toBeGreaterThan(thin.line);
        // 1px 细线端点描边等于线宽，绝不超过线身
        expect(thin.line).toBe(1);
        expect(capMetrics(lineSpec({ width: 1.5 })).line).toBe(1.5);
        LINE_CAP_STYLES.forEach(style => {
            expect(capMetrics(lineSpec({ width: 1 })).line, style).toBeLessThanOrEqual(1);
        });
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

    it('PNG 导出绘制端点并让线身（含 round 端帽补偿）', () => {
        const exporter = read('../src/exporter.ts');
        expect(exporter).toContain('drawLineCaps(ctx, ln, el.w, h, startPaint, endPaint)');
        expect(exporter).toContain('capShaftInset(ln.startCap, ln) + capExt');
        expect(exporter).toContain("const capExt = capMode === 'round' ? ln.width / 2 : 0");
        expect(exporter).toContain('drawCurveCaps(ctx, ln, c, w, h,');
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

describe('端点预览不穿线', () => {
    const lineCoords = (markup: string): { x1: number; x2: number } => {
        const m = /<line x1="([\d.]+)" y1="[\d.]+" x2="([\d.]+)" y2="[\d.]+"/.exec(markup);
        if (!m) throw new Error('预览缺少线身 <line>');
        return { x1: Number(m[1]), x2: Number(m[2]) };
    };

    it('14 种预览：非空样式均按端点几何缩进线身，空心款不穿透到图形内部', () => {
        const noneStart = lineCoords(capPreviewMarkup('none', 'start'));
        expect(noneStart.x1).toBe(12);
        expect(noneStart.x2).toBe(52);
        LINE_CAP_STYLES.filter(s => s !== 'none').forEach(style => {
            const s = lineCoords(capPreviewMarkup(style, 'start'));
            const e = lineCoords(capPreviewMarkup(style, 'end'));
            // 起点侧线身从 12 向右缩进避开装饰；终点侧从 52 向左缩进
            expect(s.x1, `${style} start`).toBeGreaterThan(12);
            expect(e.x2, `${style} end`).toBeLessThan(52);
            expect(s.x1, `${style} start`).toBeLessThan(s.x2);
            expect(e.x1, `${style} end`).toBeLessThan(e.x2);
        });
        // 空心三角底边在 x0 + len = 12 + 15，线身必须止步于底边之外
        const hollow = lineCoords(capPreviewMarkup('triangleHollow', 'start'));
        expect(hollow.x1).toBeGreaterThanOrEqual(12 + 15);
        // 空心图形缩进大于对应实心图形
        (['square', 'circle', 'diamond'] as const).forEach(base => {
            const filled = lineCoords(capPreviewMarkup(base, 'start')).x1;
            const hollowShape = lineCoords(capPreviewMarkup((base + 'Hollow') as LineCapStyle, 'start')).x1;
            expect(hollowShape, base).toBeGreaterThan(filled);
        });
    });
});

describe('开放曲线端点切线与旧存档兼容', () => {
    it('沿首尾锚点切线计算角度，控制柄退化时回退到相邻锚点方向', () => {
        const ln = lineSpec({ startCap: 'arrow', endCap: 'arrowSolid' });
        const c = makeCurve({
            nodes: [
                { x: 0, y: 0.5, ox: 0.2, oy: 0.5 },
                { x: 1, y: 0.5, ix: 0.8, iy: 0.5 }
            ],
            closed: false
        }) as Curve;
        const t = curveEndTangents(c, 200, 100);
        expect(t.start).not.toBeNull();
        expect(t.end).not.toBeNull();
        expect(t.start!.x).toBeCloseTo(0);
        expect(t.start!.y).toBeCloseTo(50);
        expect(t.start!.angle).toBeCloseTo(180);
        expect(t.end!.x).toBeCloseTo(200);
        expect(t.end!.y).toBeCloseTo(50);
        expect(t.end!.angle).toBeCloseTo(0);
        // 装饰旋转 θ+180°，尖端朝曲线外侧
        const markup = curveCapsMarkup(ln, c, 200, 100, '#111111', '#222222');
        expect(markup).toContain('translate(0 50) rotate(360)');
        expect(markup).toContain('translate(200 50) rotate(180)');
        expect(markup).toContain('#111111');
        expect(markup).toContain('#222222');
        // 闭合曲线不产生端点装饰
        const closed = makeCurve({ nodes: c.nodes, closed: true }) as Curve;
        expect(curveEndTangents(closed, 200, 100)).toEqual({ start: null, end: null });
        expect(curveCapsMarkup(ln, closed, 200, 100, '#000', '#000')).toBe('');
    });

    it('旧存档无 wavyFreq / lineCap 时往返校验安全兜底，非法值收敛', () => {
        const legacy = {
            id: 'oldline1', type: 'line', x: 0, y: 0, w: 300, h: 4, rotation: 0,
            line: { style: 'solid', width: 4, color: '#000000', wavyAmp: 5, dash: 'solid' }
        };
        const el = validateElement(legacy);
        expect(el.line!.wavyFreq).toBe(1);
        expect(el.line!.lineCap).toBe('round');
        const round = validateElement(JSON.parse(JSON.stringify(el)));
        expect(round.line!.wavyFreq).toBe(1);
        expect(round.line!.lineCap).toBe('round');
        expect(makeLine({ wavyFreq: 99, lineCap: 'bogus' }).wavyFreq).toBe(3);
        expect(makeLine({ wavyFreq: 99, lineCap: 'bogus' }).lineCap).toBe('round');
        expect(makeLine({ wavyFreq: 2.4, lineCap: 'butt' }).wavyFreq).toBeCloseTo(2.4);
        expect(makeLine({ wavyFreq: 2.4, lineCap: 'butt' }).lineCap).toBe('butt');
    });

    it('画布背景偏暗时默认线色取浅色，避免黑线不可见', () => {
        expect(defaultLineColor(makeFill({ mode: 'solid', color: '#000000' }))).toBe('#e2e8f0');
        expect(defaultLineColor(makeFill({ mode: 'solid', color: '#1e293b' }))).toBe('#e2e8f0');
        expect(defaultLineColor(makeFill({ mode: 'solid', color: '#ffffff' }))).toBe('#000000');
    });

    it('开放曲线端点三端一致，交换起终点与波浪控件已接线', () => {
        expect(read('../src/render.ts')).toContain('curveCapsMarkup(');
        expect(read('../src/vector-export.ts')).toContain('curveCapsMarkup(');
        expect(read('../src/exporter.ts')).toContain('drawCurveCaps(');
        expect(read('../src/export-bounds.ts')).toContain("el.type === 'curve' && el.curve && !el.curve.closed");
        const html = read('../index.html');
        expect(html).toContain('id="lineCapSwapBtn"');
        expect(html).toContain('id="lineCapModeSeg"');
        expect(html).toContain('id="wavyFreqRange"');
        const actions = read('../src/actions.ts');
        expect(actions).toContain('setLineCapMode: arg => setLineCapMode(arg!)');
        expect(actions).toContain("wavyFreqRange: () => updateLineStyle('wavyFreqSlider')");
        const panel = read('../src/panel.ts');
        expect(panel).toContain('syncLineCapModeSeg(isCurve ? (el.curve?.lineCap || \'butt\') : (ln.lineCap || \'round\'))');
        const ui = read('../src/linecap-ui.ts');
        expect(ui).toContain('export function swapLineCapForSelection()');
    });
});
