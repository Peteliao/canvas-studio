import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
// utils / model / state 存在循环依赖，必须以 state 为入口先加载，否则 validColor 初始化失败
import '../src/state';
import { lineCenterEnds, pointSegDistance } from '../src/geometry';
import type { CanvasElement, Point } from '../src/types';

const read = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8');

const lineEl = (extra: Record<string, unknown> = {}): CanvasElement => ({
    id: 'ln1', type: 'line', name: 'Line', x: 100, y: 200, w: 80, h: 2,
    line: { style: 'solid', width: 2, color: '#333333' },
    stroke: { width: 0, align: 'center' },
    shadow: { enabled: false, x: 0, y: 0, blur: 0 },
    pivotX: 0.5, pivotY: 0.5, rotation: 0, skewX: 0, skewY: 0, visible: true,
    ...extra
} as CanvasElement);

describe('吸管后给线条上色：线条几何命中', () => {
    it('点到线段距离：内部取垂距，超出端点取端点距', () => {
        const a: Point = { x: 0, y: 0 }, b: Point = { x: 100, y: 0 };
        expect(pointSegDistance({ x: 50, y: 7 }, a, b)).toBeCloseTo(7);
        expect(pointSegDistance({ x: -8, y: 0 }, a, b)).toBeCloseTo(8);
        expect(pointSegDistance({ x: 130, y: 0 }, a, b)).toBeCloseTo(30);
        expect(pointSegDistance({ x: 50, y: 0 }, a, b)).toBeCloseTo(0);
    });

    it('线条中心线端点取包围盒竖直中线', () => {
        const ends = lineCenterEnds(lineEl());
        expect(ends).not.toBeNull();
        expect(ends![0]).toEqual({ x: 100, y: 201 });
        expect(ends![1]).toEqual({ x: 180, y: 201 });
    });

    it('旋转后的线条端点跟随变换', () => {
        const ends = lineCenterEnds(lineEl({ rotation: 90 }));
        expect(ends).not.toBeNull();
        // 90° 旋转：端点绕中心 (140, 201) 转动，x 落在中线、y 分居两端
        expect(ends![0].x).toBeCloseTo(140);
        expect(ends![0].y).toBeCloseTo(161);
        expect(ends![1].x).toBeCloseTo(140);
        expect(ends![1].y).toBeCloseTo(241);
    });

    it('非线条元素没有中心线端点', () => {
        const el = lineEl({ type: 'rect' } as Record<string, unknown>);
        expect(lineCenterEnds(el)).toBeNull();
    });
});

describe('吸管后给线条上色：交互与样式接线', () => {
    it('颜料桶命中失败时按几何距离回退到最近线条', () => {
        const bucket = read('../src/bucket.ts');
        expect(bucket).toContain('export const LINE_HIT_PAD');
        expect(bucket).toContain('nearestLineAt(x, y)');
        expect(bucket).toContain('pointSegDistance(world, ends[0], ends[1])');
    });

    it('线条节点带 line-element 类并有随缩放补偿的扩展命中垫', () => {
        const render = read('../src/render.ts');
        const css = read('../style.css');
        expect(render).toContain("' line-element'");
        expect(css).toContain('.canvas-element.line-element::before');
        expect(css).toContain('inset: calc(-8px * var(--lock-scale, 1))');
    });

    it('吸管取色只写入当前激活色槽，不覆盖另一侧色槽', () => {
        const actions = read('../src/actions.ts');
        const eyedropper = read('../src/eyedropper.ts');
        expect(actions).not.toContain("setBucketColor(slot === 'stroke' ? 'fill' : 'stroke', hex)");
        expect(eyedropper).not.toContain("setBucketColor(slot === 'stroke' ? 'fill' : 'stroke', hex)");
        expect(actions).toContain('setBucketColor(slot, hex);');
        expect(eyedropper).toContain('setBucketColor(slot, hex);');
    });
});
