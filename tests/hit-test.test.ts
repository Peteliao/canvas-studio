import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/db', () => ({ loadSettings: () => ({}), saveSettings: vi.fn(), dbAvailable: false }));

import '../src/state';
import { state } from '../src/state';
import { buildElement, makeFill, makeStroke, makeCurve, makeLine } from '../src/model';
import { elementHitAt, hitTestWorld, marqueeHitElement, elementHasBody, fillHasVisiblePaint, hitTolerance, elementContourWorld } from '../src/hit-test';
import type { CanvasElement, ElementType, StrokeAlign } from '../src/types';

const rect = (x: number, y: number, w: number, h: number, z: number, opts: {
    type?: ElementType; fill?: boolean; stroke?: number; align?: StrokeAlign; radius?: number;
} = {}): CanvasElement => {
    const el = buildElement(opts.type || 'rect', x, y);
    el.w = w; el.h = h; el.zIndex = z;
    el.fill = makeFill({ enabled: opts.fill !== false, mode: 'solid', color: '#3388ff' });
    el.stroke = makeStroke({ width: opts.stroke ?? 0, color: '#ff0000', align: opts.align || 'center' });
    if (opts.radius) el.borderRadius = opts.radius;
    return el;
};

const aabb = (left: number, top: number, right: number, bottom: number) =>
    ({ left, top, right, bottom, w: right - left, h: bottom - top, cx: (left + right) / 2, cy: (top + bottom) / 2 });

beforeEach(() => {
    state.model.elements = [];
    state.zoom = 1;
});

describe('无填充空心图形穿透拾取', () => {
    const hollowTypes: { name: string; type: ElementType; opts?: Parameters<typeof rect>[4] }[] = [
        { name: '矩形', type: 'rect' },
        { name: '圆角矩形', type: 'rect', opts: { radius: 20 } },
        { name: '圆形', type: 'circle' },
        { name: '三角形', type: 'triangle' },
        { name: '五角星', type: 'star' },
        { name: '六边形', type: 'hexagon' }
    ];

    hollowTypes.forEach(({ name, type, opts }) => {
        it(`${name}：点击空心中心穿透选中下方 B，点击描边带命中 A`, () => {
            const b = rect(60, 60, 200, 200, 1, { type: 'rect' });
            const a = rect(40, 40, 240, 240, 2, { ...opts, type, fill: false, stroke: 8, align: 'center' });
            state.model.elements = [b, a];

            // 空心中心：A 不命中，穿透到 B
            expect(elementHitAt(a, { x: 160, y: 160 })).toBe(false);
            expect(hitTestWorld({ x: 160, y: 160 })).toBe(b);
            // 描边带：取 A 轮廓上的实际顶点，中心对齐描边 8 必命中 A
            const contour = elementContourWorld(a);
            const vertex = contour[0];
            expect(hitTestWorld(vertex)).toBe(a);
        });
    });

    it('未填充闭合曲线盖在 B 上方时中心穿透、路径描边命中', () => {
        const b = rect(40, 40, 200, 200, 1);
        const a = buildElement('curve', 20, 20);
        a.zIndex = 2;
        a.w = 240; a.h = 240;
        a.fill = makeFill({ enabled: false });
        a.curve = makeCurve({ closed: true, filled: false, nodes: [
            { x: 0, y: 0, ix: 0, iy: 0, ox: 0, oy: 0, t: 'cusp' },
            { x: 1, y: 0, ix: 1, iy: 0, ox: 1, oy: 0, t: 'cusp' },
            { x: 1, y: 1, ix: 1, iy: 0, ox: 1, oy: 1, t: 'cusp' },
            { x: 0, y: 1, ix: 0, iy: 1, ox: 0, oy: 1, t: 'cusp' }
        ] });
        a.line = makeLine({ width: 6, color: '#ff0000' });
        a.stroke = makeStroke({ width: 6, color: '#ff0000' });
        state.model.elements = [b, a];

        expect(elementHitAt(a, { x: 140, y: 140 })).toBe(false);
        expect(hitTestWorld({ x: 140, y: 140 })).toBe(b);
        // 闭合曲线上边（y=20）描边命中
        expect(hitTestWorld({ x: 140, y: 20 })).toBe(a);
    });

    it('无填充且无描边时，下方有元素则穿透；下方无元素则不命中', () => {
        const b = rect(80, 80, 100, 100, 1);
        const a = rect(40, 40, 240, 240, 2, { fill: false, stroke: 0 });
        state.model.elements = [b, a];
        expect(hitTestWorld({ x: 130, y: 130 })).toBe(b);
        expect(hitTestWorld({ x: 60, y: 60 })).toBeNull();
    });

    it('投影不阻挡内部穿透（无填充 + 阴影）', () => {
        const b = rect(80, 80, 100, 100, 1);
        const a = rect(40, 40, 240, 240, 2, { fill: false, stroke: 6 });
        a.shadow = { enabled: true, type: 'drop', color: '#000000', x: 20, y: 20, blur: 30, opacity: 1 };
        state.model.elements = [b, a];
        expect(hitTestWorld({ x: 130, y: 130 })).toBe(b);
    });
});

describe('描边三对齐与容差', () => {
    it('center / outside / inside 各自的描边命中带', () => {
        const b = rect(0, 0, 100, 100, 1, { fill: false, stroke: 0 });
        state.model.elements = [b];
        // 左侧轮廓 x=0，sw=10，tol≈5（zoom=1）
        const center = rect(0, 0, 100, 100, 2, { fill: false, stroke: 10, align: 'center' });
        expect(elementHitAt(center, { x: 0, y: 50 })).toBe(true);
        expect(elementHitAt(center, { x: -4, y: 50 })).toBe(true);
        expect(elementHitAt(center, { x: 30, y: 50 })).toBe(false);

        // outside：描边绘制在轮廓外侧 [0, sw]，即 x ∈ [-10, 0]（含容差）
        const outside = rect(0, 0, 100, 100, 2, { fill: false, stroke: 10, align: 'outside' });
        expect(elementHitAt(outside, { x: -8, y: 50 })).toBe(true);
        expect(elementHitAt(outside, { x: -18, y: 50 })).toBe(false);
        expect(elementHitAt(outside, { x: 30, y: 50 })).toBe(false);

        // inside：描边绘制在轮廓内侧 [0, -sw]，即 x ∈ [0, 10]
        const inside = rect(0, 0, 100, 100, 2, { fill: false, stroke: 10, align: 'inside' });
        expect(elementHitAt(inside, { x: 6, y: 50 })).toBe(true);
        expect(elementHitAt(inside, { x: 30, y: 50 })).toBe(false);
        expect(elementHitAt(inside, { x: -12, y: 50 })).toBe(false);
    });

    it('容差随缩放保持屏幕恒定', () => {
        state.zoom = 2;
        expect(hitTolerance()).toBeCloseTo(Math.max(4, 5 / 2));
        state.zoom = 0.5;
        expect(hitTolerance()).toBeCloseTo(10);
    });

    it('旋转 + 倾斜变换后的空心矩形按变换后轮廓命中', () => {
        const b = rect(0, 0, 100, 100, 1);
        const a = rect(0, 0, 100, 100, 2, { fill: false, stroke: 8 });
        a.x = 0; a.y = 0; a.rotation = 45; a.pivotX = 0.5; a.pivotY = 0.5;
        state.model.elements = [b, a];
        // 旋转 45° 后中心仍在 (50,50)，空心中心穿透到 B
        expect(hitTestWorld({ x: 50, y: 50 })).toBe(b);
        // 旋转后左上角转到 (50, 50 - 70.7) ≈ (50,-20.7)，该处命中 A 的描边
        expect(hitTestWorld({ x: 50, y: -20.7 })).toBe(a);
    });
});

describe('填充可见性与例外保护', () => {
    it('alpha=0 与全透明渐变色标视为透空', () => {
        const b = rect(40, 40, 100, 100, 1);
        const a = rect(20, 20, 160, 160, 2, { fill: false });
        a.fill = makeFill({ enabled: true, mode: 'solid', color: '#ff0000', alpha: 0 });
        state.model.elements = [b, a];
        expect(fillHasVisiblePaint(a.fill)).toBe(false);
        expect(hitTestWorld({ x: 90, y: 90 })).toBe(b);

        a.fill = makeFill({ enabled: true, mode: 'linear', stops: [
            { color: '#ff0000', pos: 0, alpha: 0 }, { color: '#00ff00', pos: 100, alpha: 0 }
        ] });
        expect(fillHasVisiblePaint(a.fill)).toBe(false);
        expect(hitTestWorld({ x: 90, y: 90 })).toBe(b);

        a.fill = makeFill({ enabled: true, mode: 'linear', stops: [
            { color: '#ff0000', pos: 0, alpha: 0 }, { color: '#00ff00', pos: 100, alpha: 1 }
        ] });
        expect(fillHasVisiblePaint(a.fill)).toBe(true);
        expect(hitTestWorld({ x: 90, y: 90 })).toBe(a);
    });

    it('image / text / light 例外始终可点选', () => {
        const b = rect(0, 0, 100, 100, 1);
        const img = buildElement('image', 0, 0); img.zIndex = 2; img.w = 100; img.h = 100;
        expect(elementHasBody(img)).toBe(true);
        const txt = buildElement('text', 0, 0); txt.zIndex = 3;
        expect(elementHasBody(txt)).toBe(true);
        const light = rect(0, 0, 100, 100, 4, { fill: false });
        light.light = { kind: 'point', role: 'main', mood: 'sun', intensity: 100, feather: 50, gain: 1 };
        expect(elementHasBody(light)).toBe(true);
        state.model.elements = [b, img, txt, light];
        expect(hitTestWorld({ x: 50, y: 50 })).toBe(light);
    });

    it('Z 序从上到下：已选中的空心 A 盖在 B 上时仍命中 B', () => {
        const b = rect(40, 40, 120, 120, 2);
        const a = rect(20, 20, 160, 160, 10, { fill: false, stroke: 6 });
        state.model.elements = [b, a];
        state.selection = [a.id];
        expect(hitTestWorld({ x: 100, y: 100 })).toBe(b);
        expect(hitTestWorld({ x: 20, y: 100 })).toBe(a);
    });
});

describe('交叉框选（右→左）空心图形不误选', () => {
    it('框选矩形完全在空心 A 内部空白中：只选中 B，不选中 A', () => {
        const b = rect(70, 70, 60, 60, 1);
        const a = rect(20, 20, 160, 160, 2, { fill: false, stroke: 6 });
        state.model.elements = [b, a];
        const inner = aabb(90, 90, 110, 110);
        expect(marqueeHitElement(a, inner, false)).toBe(false);
        expect(marqueeHitElement(b, inner, false)).toBe(true);
    });

    it('框选矩形触及 A 的描边带时选中 A', () => {
        const a = rect(20, 20, 160, 160, 2, { fill: false, stroke: 6 });
        const nearEdge = aabb(16, 80, 30, 120); // 与左轮廓 x=20 相交
        expect(marqueeHitElement(a, nearEdge, false)).toBe(true);
    });

    it('左→右完全包裹仍选中 A', () => {
        const a = rect(20, 20, 160, 160, 2, { fill: false, stroke: 6 });
        expect(marqueeHitElement(a, aabb(0, 0, 200, 200), true)).toBe(true);
    });
});
