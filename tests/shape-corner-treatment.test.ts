import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { state } from '../src/state';
import { buildElement } from '../src/model';
import {
    CORNER_SHAPES, cornerStateOf, sanitizeShapeParams, shapeClipPath, shapePoints, supportsCornerTreatment
} from '../src/shapes';
import type { CanvasElement, ElementType } from '../src/types';

void state;

function withCorner(type: ElementType, mode: number, size: number, w = 200, h = 150): CanvasElement {
    const el = buildElement(type, 0, 0);
    el.w = w; el.h = h;
    if (mode > 0) {
        el.shapeParams.cornerMode = mode;
        el.shapeParams.cornerSize = size;
        if (type === 'rect' || type === 'image') el.borderRadius = mode === 1 ? size : 0;
    }
    return el;
}

describe('通用角点处理：支持范围与存档清洗', () => {
    it('硬角形状全部支持角点，曲线密集形状不支持', () => {
        const hard: ElementType[] = ['rect', 'image', 'triangle', 'star', 'arrow', 'hexagon', 'pentagon',
            'diamond', 'trapezoid', 'parallelogram', 'cross'];
        hard.forEach(t => expect(supportsCornerTreatment(t)).toBe(true));
        ['circle', 'semicircle', 'heart', 'cloud', 'moon', 'speech', 'drop', 'blob', 'wave', 'splash', 'line', 'curve', 'text'].forEach(t => {
            expect(supportsCornerTreatment(t)).toBe(false);
        });
        expect(CORNER_SHAPES.size).toBe(hard.length);
    });

    it('sanitizeShapeParams 保留角点模式与大小并夹取到合法范围', () => {
        expect(sanitizeShapeParams('star', { cornerMode: 2, cornerSize: 999, inner: 40 }))
            .toEqual({ inner: 40, cornerMode: 2, cornerSize: 500 });
        expect(sanitizeShapeParams('star', { cornerMode: 9, cornerSize: -5 })).toEqual({ cornerMode: 2 });
        expect(sanitizeShapeParams('heart', { cornerMode: 2, cornerSize: 20 })).toEqual({});
        expect(sanitizeShapeParams('image', { cornerMode: 1, cornerSize: 18 }))
            .toEqual({ cornerMode: 1, cornerSize: 18 });
    });

    it('兼容旧存档：rect/image 仅有 borderRadius 时推断为圆角模式', () => {
        const rect = buildElement('rect', 0, 0);
        rect.borderRadius = 24;
        expect(cornerStateOf(rect)).toEqual({ mode: 1, size: 24 });
        rect.shapeParams = { cornerMode: 2, cornerSize: 15 };
        rect.borderRadius = 0;
        expect(cornerStateOf(rect)).toEqual({ mode: 2, size: 15 });
    });
});

describe('通用角点处理：几何点位与渲染/导出一致', () => {
    it('矩形倒直角产生 8 个切角顶点，直角/圆角仍走原生 borderRadius', () => {
        const plain = withCorner('rect', 0, 0);
        expect(shapePoints(plain)).toBeNull();
        const round = withCorner('rect', 1, 20);
        expect(shapePoints(round)).toBeNull();
        expect(round.borderRadius).toBe(20);

        const chamfer = withCorner('rect', 2, 20);
        const pts = shapePoints(chamfer);
        expect(pts).not.toBeNull();
        expect(pts!.length).toBe(8);
        expect(chamfer.borderRadius).toBe(0);
        expect(shapeClipPath(chamfer)).toMatch(/^polygon\(/);
    });

    it('三角形倒直角把 3 个尖角各切成 2 点，圆角以贝塞尔细分更多点', () => {
        const base = withCorner('triangle', 0, 0);
        const chamfer = withCorner('triangle', 2, 18);
        const fillet = withCorner('triangle', 1, 18);
        expect(shapePoints(base)!.length).toBe(3);
        expect(shapePoints(chamfer)!.length).toBe(6);
        expect(shapePoints(fillet)!.length).toBe(3 * 7);
        expect(shapeClipPath(chamfer)).not.toBe(shapeClipPath(base));
    });

    it('所有硬角多边形施加倒直角后顶点增多且轮廓改变', () => {
        const types: ElementType[] = ['triangle', 'star', 'arrow', 'hexagon', 'pentagon',
            'diamond', 'trapezoid', 'parallelogram', 'cross'];
        types.forEach(t => {
            const base = shapePoints(withCorner(t, 0, 0))!;
            const cham = shapePoints(withCorner(t, 2, 8))!;
            expect(cham.length).toBeGreaterThan(base.length);
            expect(JSON.stringify(cham)).not.toBe(JSON.stringify(base));
        });
    });

    it('角点大小越大切角越深，但不超过邻边一半避免自交', () => {
        const small = shapePoints(withCorner('rect', 2, 5))!;
        const big = shapePoints(withCorner('rect', 2, 40))!;
        // 左上角 (0,0) 的 exit 切点沿顶边向右，随 size 增大而远离角点
        expect(big[1][0]).toBeGreaterThan(small[1][0]);
        const huge = shapePoints(withCorner('rect', 2, 500))!;
        // 该角两条邻边为 150px（左）与 200px（顶），切角受较短边约束：0.49 * 150 = 73.5px → 顶边 36.75%
        expect(huge[1][0]).toBeCloseTo(36.75, 1);
        expect(huge[1][1]).toBeCloseTo(0, 1);
    });

    it('PNG/SVG 导出与蒙版链路均优先采用 shapePoints 多边形分支', () => {
        const vector = readFileSync(new URL('../src/vector-export.ts', import.meta.url), 'utf8');
        const boolean = readFileSync(new URL('../src/boolean.ts', import.meta.url), 'utf8');
        const clipMask = readFileSync(new URL('../src/clip-mask.ts', import.meta.url), 'utf8');
        expect(vector).toContain('const dyn = shapePoints(el);');
        expect(vector).toContain('if (dyn) {');
        expect(boolean).toContain('const pts = shapePoints(el);');
        expect(boolean).toContain('if (pts) {');
        expect(clipMask).toContain('const dyn = shapePoints(el);');
        expect(clipMask).toContain('if (dyn) return dyn.map');
    });

    it('命中测试源码优先采用 shapePoints 多边形分支，保证切角轮廓可拾取', () => {
        const hit = readFileSync(new URL('../src/hit-test.ts', import.meta.url), 'utf8');
        expect(hit).toContain('const pts = shapePoints(el);');
        expect(hit).toContain('sdPolygon(loc.x, loc.y, pts.map');
    });
});
