import { describe, expect, it } from 'vitest';
import '../src/state';
import {
    computeDimensionLayout, defaultDimensionSpec, estimateTextSize, fitDimensionBox,
    formatDimensionValue, makeDimensionSpec, sanitizeDimensionBindings, syncBoundDimensions,
    uprightAngle, worldToBindingLocal
} from '../src/dimension-core';
import { dimensionSvgMarkup } from '../src/dimension-render';
import type { CanvasElement } from '../src/types';

const near = (a: number, b: number, eps = 1e-2): boolean => Math.abs(a - b) < eps;
const baseEl = (overrides: Partial<CanvasElement> = {}): CanvasElement => ({
    id: 'el_1', type: 'rect', x: 100, y: 100, w: 200, h: 100,
    rotation: 0, skewX: 0, skewY: 0, flipX: false, flipY: false, pivotX: 0.5, pivotY: 0.5,
    zIndex: 1, locked: false, exportVisible: true, opacity: 1, borderRadius: 0, shapeParams: {},
    fill: { enabled: true, mode: 'solid', color: '#fff', start: '#fff', end: '#fff', stops: [], angle: 90, posX: 50, posY: 50, alpha: 1 },
    text: null, line: null, curve: null, image: null, maskAssetId: null, name: 'r', visible: true,
    groupId: null, linkId: null, stroke: { color: '#000', width: 0, style: 'solid', align: 'center', gradient: null },
    shadow: { enabled: false, type: 'drop', color: '#000', x: 0, y: 0, blur: 0, opacity: 0 },
    blendMode: 'normal', effectTint: null, componentId: null, componentInstanceId: null, componentSourceId: null,
    ...overrides
});

describe('dimension-core 纯几何布局', () => {
    it('线性 H/V：延伸线扣空隙、超出尺寸线，居中文字精确打断尺寸线', () => {
        const s = defaultDimensionSpec('linear');
        s.pts = [{ x: 100, y: 200 }, { x: 400, y: 260 }];
        s.offset = -40; s.axis = 'h'; s.extGap = 5; s.extOvershoot = 8;
        const l = computeDimensionLayout(s);
        expect(l.rawValue).toBe(300);
        expect(l.texts).toHaveLength(1);
        expect(l.texts[0].text).toBe('300 px');
        expect(l.caps).toHaveLength(2);
        // 水平投影后尺寸线 y = 160，延伸线从 y=195 到 y=152（扣 gap、加 overshoot）
        expect(l.lines.some(x => near(x.x1, 100) && near(x.y1, 195) && near(x.y2, 152))).toBe(true);
        expect(l.lines.some(x => near(x.x1, 400) && near(x.y1, 195) && near(x.y2, 152))).toBe(true);
        // 尺寸线被打断为两段，中间留出文字宽度 + 12px 空白（无遮盖底块）
        const dimSegs = l.lines.filter(x => near(x.y1, 160) && near(x.y2, 160));
        expect(dimSegs).toHaveLength(2);
        const gap = dimSegs[1].x1 - dimSegs[0].x2;
        expect(gap).toBeCloseTo(l.texts[0].w + 12, 1);
        expect(l.arcs).toHaveLength(0);
        const box = fitDimensionBox(s);
        expect(box.w).toBeGreaterThan(300);
        expect(box.h).toBeGreaterThan(40);
    });

    it('轴向 v 按垂直投影测量，对齐标注用斜距并防倒立旋转文字', () => {
        const v = defaultDimensionSpec('linear');
        v.pts = [{ x: 100, y: 100 }, { x: 180, y: 250 }];
        v.axis = 'v'; v.offset = 30;
        expect(computeDimensionLayout(v).rawValue).toBe(150);

        const a = defaultDimensionSpec('aligned');
        a.pts = [{ x: 0, y: 0 }, { x: -100, y: -100 }];
        a.offset = -30;
        const l = computeDimensionLayout(a);
        expect(l.rawValue).toBeCloseTo(Math.hypot(100, 100), 2);
        expect(l.texts[0].angle).toBe(45); // -135° 自动翻转为 45° 保持可读
        a.pts = [{ x: 0, y: 0 }, { x: 100, y: -100 }];
        expect(computeDimensionLayout(a).texts[0].angle).toBe(-45);
        expect(uprightAngle(180)).toBe(0);
        expect(uprightAngle(270)).toBe(90);
        expect(uprightAngle(120)).toBe(-60);
    });

    it('角度标注输出圆弧与角度值，半径/直径输出 R / Ø 前缀与圆心十字', () => {
        const ang = defaultDimensionSpec('angle');
        ang.pts = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 0, y: 100 }];
        ang.offset = 60;
        const al = computeDimensionLayout(ang);
        expect(al.arcs).toHaveLength(1);
        expect(al.rawValue).toBeCloseTo(90, 2);
        expect(al.texts[0].text).toBe('90°');

        const rad = defaultDimensionSpec('radius');
        rad.pts = [{ x: 0, y: 0 }, { x: 50, y: 0 }];
        rad.offset = 20;
        const rl = computeDimensionLayout(rad);
        expect(rl.rawValue).toBe(50);
        expect(rl.texts[0].text).toBe('R50 px');
        expect(rl.lines.length).toBeGreaterThanOrEqual(3); // 半径线 + 圆心十字

        const dia = defaultDimensionSpec('diameter');
        dia.pts = [{ x: 0, y: 0 }, { x: 50, y: 0 }];
        dia.unit = 'mm'; dia.pxPerUnit = 10; dia.scaleRatio = 1;
        const dl = computeDimensionLayout(dia);
        expect(dl.rawValue).toBe(100);
        expect(dl.texts[0].text).toBe('Ø10 mm');
        expect(dl.caps).toHaveLength(2);
    });

    it('引线批注输出折线与多行自定义文字', () => {
        const s = defaultDimensionSpec('leader');
        s.pts = [{ x: 10, y: 10 }, { x: 60, y: -30 }, { x: 120, y: -30 }];
        s.customText = '保留原结构\n新增采光顶';
        const l = computeDimensionLayout(s);
        expect(l.lines).toHaveLength(2);
        expect(l.texts.map(t => t.text)).toEqual(['保留原结构', '新增采光顶']);
        expect(l.caps).toHaveLength(1);
    });

    it('窄距自动箭头外翻并外移文字；above/outside 文字位置不打断尺寸线', () => {
        const s = defaultDimensionSpec('linear');
        s.pts = [{ x: 0, y: 0 }, { x: 20, y: 0 }];
        s.offset = -30;
        const l = computeDimensionLayout(s);
        expect(l.caps[0].angle).toBe(0);   // 外翻：左端箭头朝内（+x）
        expect(l.caps[1].angle).toBe(180); // 右端朝内（-x）
        expect(l.texts[0].x).toBeGreaterThan(20);

        s.pts = [{ x: 0, y: 0 }, { x: 300, y: 0 }];
        s.textPos = 'above';
        const la = computeDimensionLayout(s);
        expect(la.lines.filter(x => near(x.y1, -30) && near(x.y2, -30))).toHaveLength(1);
        s.textPos = 'outside';
        const lo = computeDimensionLayout(s);
        expect(lo.texts[0].x).toBeGreaterThan(300);
        expect(estimateTextSize('测试', 20).w).toBeCloseTo(40, 1);
    });

    it('多单位与图纸比例尺换算：10px = 1mm + 1:50', () => {
        const s = defaultDimensionSpec('linear');
        s.unit = 'mm'; s.pxPerUnit = 10; s.scaleRatio = 50; s.precision = 2;
        expect(formatDimensionValue(s, 10)).toBe('50.00 mm');
        expect(formatDimensionValue(s, 200)).toBe('1000.00 mm');
        s.prefix = 'L='; s.suffix = ' (实测)'; s.customText = '总长 {val}';
        expect(formatDimensionValue(s, 200)).toBe('总长 L=1000.00 (实测)');
        s.customText = '现场复核';
        expect(formatDimensionValue(s, 200)).toBe('现场复核');
    });

    it('存档清洗与 validateElement 往返', async () => {
        const { installFakeDom } = await import('./fake-dom');
        installFakeDom();
        const { validateElement } = await import('../src/model');
        const s = defaultDimensionSpec('aligned');
        s.pts = [{ x: 10, y: 20 }, { x: 110, y: 80 }];
        s.bindings = [{ elId: 'el_1', localX: 0, localY: 0 }, null];
        s.capStyle = 'tick'; s.unit = 'mm'; s.pxPerUnit = 10; s.scaleRatio = 50;
        const el = validateElement(JSON.parse(JSON.stringify(baseEl({
            id: 'dim_1', type: 'dimension', dimension: s
        }))));
        expect(el.type).toBe('dimension');
        expect(el.dimension!.capStyle).toBe('tick');
        expect(el.dimension!.precision).toBe(0);
        expect(el.dimension!.bindings?.[0]).toEqual({ elId: 'el_1', localX: 0, localY: 0 });
        expect(validateElement(JSON.parse(JSON.stringify(el))).dimension).toEqual(el.dimension);
        const clean = makeDimensionSpec({ kind: 'bad', pts: [{ x: 'x', y: 2 }], precision: 99, unit: 'km' });
        expect(clean.kind).toBe('linear');
        expect(clean.pts).toHaveLength(2);
        expect(clean.precision).toBe(3);
        expect(clean.unit).toBe('px');
    });

    it('关联绑定跟随目标移动/旋转重算，删除目标自动解绑', () => {
        const rect = baseEl({ id: 'el_rect', x: 100, y: 100, w: 200, h: 100 });
        const p = { x: 300, y: 100 };
        const local = worldToBindingLocal(p, rect);
        expect(local.localX).toBeCloseTo(1, 3);
        expect(local.localY).toBeCloseTo(0, 3);
        const spec = defaultDimensionSpec('aligned');
        spec.pts = [{ ...p }, { x: 300, y: 300 }];
        spec.bindings = [{ elId: 'el_rect', localX: local.localX, localY: local.localY }, null];
        const dim = baseEl({ id: 'dim_1', type: 'dimension', dimension: spec, w: 100, h: 100 });
        const elements = [rect, dim];
        rect.x = 180; rect.y = 140; // 目标移动 (+80, +40)
        expect(syncBoundDimensions(elements)).toBe(1);
        expect(dim.dimension!.pts[0].x).toBeCloseTo(380, 3);
        expect(dim.dimension!.pts[0].y).toBeCloseTo(140, 3);
        expect(dim.w).toBeGreaterThan(0);
        // 目标缩放（宽度 200→240）后归一化绑定点跟随右边缘
        rect.w = 240;
        syncBoundDimensions(elements);
        expect(dim.dimension!.pts[0].x).toBeCloseTo(420, 3);
        expect(computeDimensionLayout(dim.dimension!).rawValue).toBeCloseTo(200, 3);
        rect.w = 200;
        syncBoundDimensions(elements);
        // 目标旋转 90° 后绑定点绕矩形中心旋转
        rect.rotation = 90;
        syncBoundDimensions(elements);
        expect(near(dim.dimension!.pts[0].x, 330, 0.1) && near(dim.dimension!.pts[0].y, 290, 0.1)).toBe(true);
        elements.splice(0, 1); // 删除目标
        expect(sanitizeDimensionBindings(elements)).toBe(1);
        expect(dim.dimension!.bindings![0]).toBeNull();
    });

    it('buildSVG 矢量导出包含尺寸线、端符与防倒立文字', async () => {
        const { installFakeDom } = await import('./fake-dom');
        installFakeDom();
        const fakeDoc = (globalThis as unknown as { document: { createElement: (tag: string) => Record<string, unknown> } }).document;
        const orig = fakeDoc.createElement;
        fakeDoc.createElement = (tag: string) => {
            const el = orig(tag);
            if (tag === 'canvas') el.getContext = () => ({ measureText: (s: string) => ({ width: s.length * 8 }) });
            return el;
        };
        const { buildSVG } = await import('../src/vector-export');
        const spec = defaultDimensionSpec('linear');
        spec.pts = [{ x: 100, y: 200 }, { x: 300, y: 200 }];
        spec.offset = -40;
        spec.capStyle = 'tick';
        const box = fitDimensionBox(spec);
        const dim = baseEl({ id: 'dim_svg', type: 'dimension', x: box.x, y: box.y, w: box.w, h: box.h, dimension: spec });
        const svg = buildSVG({ bounds: { x: 0, y: 0, w: 500, h: 400 }, elements: [dim], transparent: true });
        expect(svg).toContain('<line');
        expect(svg).toContain('>200 px</text>');
        expect(svg).toContain('stroke="#2563eb"');
    });

    it('SVG 箭头端符与尺寸线共享局部坐标系：元素平移后箭头不错位', () => {
        const spec = defaultDimensionSpec('linear');
        spec.pts = [{ x: 120, y: 240 }, { x: 420, y: 240 }];
        spec.offset = -40; spec.axis = 'h';
        const layout = computeDimensionLayout(spec);
        const dx = 80, dy = 150;
        const svg = dimensionSvgMarkup(spec, dx, dy);
        const r2 = (v: number): number => Math.round(v * 1000) / 1000;
        expect(layout.caps.length).toBeGreaterThanOrEqual(2);
        for (const cap of layout.caps) {
            expect(svg).toContain(`points="${r2(cap.x - dx)},${r2(cap.y - dy)} `);
        }
        expect(svg).not.toContain(`points="${r2(layout.caps[0].x)},${r2(layout.caps[0].y)} `);
        // 草稿预览（dx=dy=0）端符仍与尺寸线同坐标
        const draft = dimensionSvgMarkup(spec, 0, 0, '#4f6bff');
        expect(draft).toContain(`points="${r2(layout.caps[0].x)},${r2(layout.caps[0].y)} `);
    });
});
