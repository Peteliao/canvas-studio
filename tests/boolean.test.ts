import { describe, expect, it } from 'vitest';
import '../src/state';
import type { CanvasElement } from '../src/types';
import { combineVectorShapes, elementPolygons, validateBooleanElements } from '../src/vector-boolean';
import { makeEl } from './element-fixture';

function ringArea(ring: [number, number][]): number {
    let a = 0;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        a += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
    }
    return Math.abs(a / 2);
}

/** 从结果曲线反解世界坐标面积（外环 - 孔洞），DOM-free 几何校验 */
function totalArea(el: CanvasElement): number {
    return elementPolygons(el).reduce((sum, poly) =>
        sum + ringArea(poly[0]) - poly.slice(1).reduce((h, r) => h + ringArea(r), 0), 0);
}

function rect(id: string, x: number, y: number, w: number, h: number, zIndex = 1): CanvasElement {
    const el = makeEl(id, 'rect', x, y, w, h);
    el.zIndex = zIndex;
    return el;
}

describe('vector boolean geometry (DOM-free)', () => {
    it('preserves circle sector sweep/rotate parameters', () => {
        const sector = makeEl('sector', 'circle', 0, 0, 100, 100);
        sector.shapeParams = { sweep: 90, rotate: 0 };
        const full = makeEl('full', 'circle', 0, 0, 100, 100);
        const [res] = combineVectorShapes('intersect', [sector, full]);
        const quarter = Math.PI * 50 * 50 / 4;
        expect(totalArea(res)).toBeGreaterThan(quarter * 0.96);
        expect(totalArea(res)).toBeLessThan(quarter * 1.04);
        expect(res.x).toBeCloseTo(50, 1);
        expect(res.y).toBeCloseTo(0, 1);
        expect(res.w).toBeCloseTo(50, 1);
        expect(res.h).toBeCloseTo(50, 1);

        const rotated = makeEl('rotated', 'circle', 0, 0, 100, 100);
        rotated.shapeParams = { sweep: 90, rotate: 90 };
        const [res2] = combineVectorShapes('intersect', [rotated, full]);
        expect(totalArea(res2)).toBeGreaterThan(quarter * 0.96);
        expect(res2.y).toBeCloseTo(50, 1);
        expect(res2.h).toBeCloseTo(50, 1);
    });

    it('preserves rect chamfer (cornerMode = 2)', () => {
        const chamfer = rect('chamfer', 0, 0, 100, 100);
        chamfer.shapeParams = { cornerMode: 2, cornerSize: 20 };
        const box = rect('box', 0, 0, 100, 100, 2);
        const [res] = combineVectorShapes('intersect', [chamfer, box]);
        expect(totalArea(res)).toBeCloseTo(10000 - 4 * (20 * 20 / 2), 0);
        expect(res.curve!.nodes.length).toBe(8);
        const corners = elementPolygons(res)[0][0].slice(0, -1);
        expect(corners).not.toContainEqual([0, 0]);
        expect(corners).toContainEqual([20, 0]);
    });

    it('splits disconnected islands into independent curves and supports secondary boolean', () => {
        const a = rect('a', 0, 0, 100, 100, 1);
        const cut = rect('cut', 0, 45, 100, 10, 2);
        const pieces = combineVectorShapes('subtract', [a, cut]);
        expect(pieces.length).toBe(2);
        expect(pieces[0].id).not.toBe(pieces[1].id);
        expect(pieces.map(p => [p.x, p.y, p.w, p.h])).toEqual(expect.arrayContaining([
            [0, 0, 100, 45], [0, 55, 100, 45]
        ]));
        pieces.forEach(p => {
            expect(p.curve!.nodes.length).toBe(4);
            expect(p.curve!.subpaths).toBeUndefined();
        });
        // 二次布尔：两块并集仍为两个独立岛屿（各自紧凑包围盒），不把第二块误当孔洞
        const restored = combineVectorShapes('union', pieces);
        expect(restored.length).toBe(2);
        expect(restored.reduce((s, p) => s + totalArea(p), 0)).toBeCloseTo(9000, 0);
        restored.forEach(p => expect(p.curve!.nodes.length).toBe(4));
        // 二次布尔：与覆盖矩形求并集，应补回切口形成完整 100×100，证明两块都是有效外环而非孔洞
        const [refilled] = combineVectorShapes('union', [rect('cover', 0, 0, 100, 100, 3), ...pieces]);
        expect(totalArea(refilled)).toBeCloseTo(10000, 0);
        expect(refilled.curve!.subpaths).toBeUndefined();
    });

    it('pairs outer rings with direct holes only (island inside a hole)', () => {
        const outer = rect('outer', 0, 0, 100, 100, 1);
        const hole = rect('hole', 20, 20, 60, 60, 2);
        const [withHole] = combineVectorShapes('xor', [outer, hole]);
        expect(withHole.curve!.subpaths?.length).toBe(1);
        expect(totalArea(withHole)).toBeCloseTo(10000 - 3600, 0);

        const island = rect('island', 40, 40, 20, 20, 3);
        const withIsland = combineVectorShapes('union', [withHole, island]);
        expect(withIsland.length).toBe(2);
        const areas = withIsland.map(totalArea).sort((x, y) => x - y);
        expect(areas[0]).toBeCloseTo(400, 0);
        expect(areas[1]).toBeCloseTo(6400, 0);
        // 对洞中岛再做一次布尔，不应把岛当成孔洞
        const [grown] = combineVectorShapes('union', [withIsland[0], rect('grow', 35, 35, 30, 30, 4)]);
        expect(grown.curve!.subpaths?.length).toBe(1);
        expect(totalArea(grown)).toBeCloseTo(6400, 0);
    });

    it('simplifies collinear points to minimal corners', () => {
        const a = rect('a', 0, 0, 100, 100, 1);
        const b = rect('b', 50, 0, 100, 100, 2);
        const [res] = combineVectorShapes('union', [a, b]);
        expect(res.curve!.nodes.length).toBe(4);
        expect(res.curve!.subpaths).toBeUndefined();
        expect([res.x, res.y, res.w, res.h]).toEqual([0, 0, 150, 100]);
        const world = elementPolygons(res)[0][0].slice(0, -1);
        expect(world).toEqual(expect.arrayContaining([[0, 0], [150, 0], [150, 100], [0, 100]]));
    });

    it('returns empty array for non-overlapping or degenerate results', () => {
        expect(combineVectorShapes('intersect', [rect('a', 0, 0, 100, 100), rect('b', 200, 200, 50, 50)])).toEqual([]);
        expect(combineVectorShapes('subtract', [rect('a', 0, 0, 100, 100), rect('b', -10, -10, 120, 120)])).toEqual([]);
        // 面积 0.04 px² 的碎屑环应被过滤
        expect(combineVectorShapes('intersect', [rect('a', 0, 0, 100, 100), rect('b', 0, 0, 0.0004, 100)])).toEqual([]);
    });

    it('honors subtract (bottom minus top) and subtractBack (top minus bottom) direction', () => {
        const a = rect('a', 0, 0, 100, 100, 1);
        const b = rect('b', 50, 0, 100, 100, 2);
        const [sub] = combineVectorShapes('subtract', [a, b]);
        expect([sub.x, sub.w]).toEqual([0, 50]);
        expect(totalArea(sub)).toBeCloseTo(5000, 0);

        const [back] = combineVectorShapes('subtractBack', [a, b]);
        expect([back.x, back.w]).toEqual([100, 50]);
        expect(totalArea(back)).toBeCloseTo(5000, 0);

        const c = rect('c', 25, 0, 100, 100, 3);
        expect(combineVectorShapes('subtractBack', [a, b, c])).toEqual([]);
        const [leftStrip] = combineVectorShapes('subtract', [a, b, c]);
        expect([leftStrip.x, leftStrip.w]).toEqual([0, 25]);
    });

    it('preserves hollow stroke style and clears inherited metadata', () => {
        const base = rect('base', 0, 0, 100, 100, 7);
        base.fill.enabled = false;
        base.stroke = { color: '#ff0000', width: 3, style: 'dashed', align: 'outside', gradient: null };
        base.borderRadius = 12;
        base.shapeParams = { cornerMode: 2, cornerSize: 10 };
        base.skewX = 10; base.skewY = -5; base.flipX = true; base.flipY = true;
        base.linkId = 'lk_1'; base.componentId = 'c_1'; base.componentInstanceId = 'ci_1'; base.componentSourceId = 'cs_1';
        base.effectTint = 0.4; base.light = { type: 'point' } as never;
        base.groupId = 'g_1'; base.clipId = 'clip_1'; base.maskAssetId = 'mask_1';
        const top = rect('top', 50, 0, 100, 100, 9);
        const [res] = combineVectorShapes('union', [base, top]);
        expect(res.fill.enabled).toBe(false);
        expect(res.curve!.filled).toBe(false);
        expect(res.curve!.strokeOn).toBe(true);
        expect(res.stroke.color).toBe('#ff0000');
        expect(res.stroke.width).toBe(3);
        expect(res.stroke.align).toBe('outside');
        expect(res.line!.width).toBe(3);
        expect(res.line!.color).toBe('#ff0000');
        expect(res.zIndex).toBe(9);
        expect(res).toMatchObject({
            borderRadius: 0, skewX: 0, skewY: 0, flipX: false, flipY: false,
            linkId: null, componentId: null, componentInstanceId: null, componentSourceId: null,
            effectTint: null, light: null, groupId: null, clipId: null, maskAssetId: null
        });
        expect(res.shapeParams).toEqual({});

        const solid = rect('solid', 0, 0, 100, 100);
        solid.stroke.width = 0;
        const [res2] = combineVectorShapes('union', [solid, rect('top2', 50, 0, 100, 100, 2)]);
        expect(res2.fill.enabled).toBe(true);
        expect(res2.stroke.width).toBe(0);
        expect(res2.line!.width).toBe(0);
        expect(res2.curve!.strokeOn).toBe(false);
    });

    it('validates elements before boolean operation', () => {
        const a = rect('a', 0, 0, 100, 100), b = rect('b', 50, 0, 100, 100);
        expect(validateBooleanElements([a])).toContain('至少选择两个');
        expect(validateBooleanElements([a, b])).toBeNull();
        const locked = rect('locked', 0, 0, 100, 100); locked.locked = true;
        expect(validateBooleanElements([a, locked])).toContain('锁定');
        const open = makeEl('open', 'curve', 0, 0, 100, 100);
        open.curve = { nodes: [{ x: 0, y: 0, ix: 0, iy: 0, ox: 0, oy: 0, t: 'cusp' }, { x: 1, y: 1, ix: 1, iy: 1, ox: 1, oy: 1, t: 'cusp' }], closed: false, filled: false, strokeOn: true };
        expect(validateBooleanElements([a, open])).toContain('开放曲线');
        expect(validateBooleanElements([a, makeEl('txt', 'text', 0, 0, 100, 50)])).toContain('只支持闭合形状');
    });
});
