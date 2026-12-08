import '../src/state';
import { describe, expect, it } from 'vitest';
import {
    clipMaskIdSet, clipMaskOf, clipPathD, clipPointsForTarget, elementToWorld,
    invertAffine, maskOutline, maskWorldPoints
} from '../src/clip-mask';
import { makeEl } from './element-fixture';

describe('clip mask geometry', () => {
    it('builds rectangle and circle outlines', () => {
        const rect = makeEl('m1', 'rect', 0, 0, 100, 50);
        const pts = maskOutline(rect);
        expect(pts).toEqual([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 50 }, { x: 0, y: 50 }]);
        const circle = makeEl('m2', 'circle', 0, 0, 100, 100);
        expect(maskOutline(circle)).toHaveLength(48);
    });

    it('maps mask outline to world coordinates', () => {
        const mask = makeEl('m1', 'rect', 10, 20, 100, 50);
        const world = maskWorldPoints(mask);
        expect(world[0]).toEqual({ x: 10, y: 20 });
        expect(world[2]).toEqual({ x: 110, y: 70 });
    });

    it('converts world points into target local space', () => {
        const mask = makeEl('m1', 'rect', 0, 0, 100, 100);
        const target = makeEl('t1', 'rect', 100, 0, 200, 100);
        const pts = clipPointsForTarget(target, mask);
        expect(pts[0]).toEqual({ x: -100, y: 0 });
        expect(pts[3]).toEqual({ x: -100, y: 100 });
    });

    it('applies inverse target flip so final world outline is unchanged', () => {
        const mask = makeEl('m1', 'rect', 0, 0, 100, 100);
        const target = makeEl('t1', 'rect', 100, 0, 200, 100);
        target.flipX = true;
        const pts = clipPointsForTarget(target, mask);
        expect(pts[0].x).toBe(300);
    });

    it('inverts affine transforms', () => {
        const el = makeEl('r1', 'rect', 30, 40, 120, 80);
        el.rotation = 37;
        el.skewX = 8;
        const m = elementToWorld(el);
        const inv = invertAffine(m);
        expect(inv).not.toBeNull();
        const p = { x: 17, y: 23 };
        const back = {
            x: inv!.a * (m.a * p.x + m.c * p.y + m.e) + inv!.c * (m.b * p.x + m.d * p.y + m.f) + inv!.e,
            y: inv!.b * (m.a * p.x + m.c * p.y + m.e) + inv!.d * (m.b * p.x + m.d * p.y + m.f) + inv!.f
        };
        expect(back.x).toBeCloseTo(p.x, 6);
        expect(back.y).toBeCloseTo(p.y, 6);
    });

    it('serializes polygon path and rejects degenerate input', () => {
        expect(clipPathD([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }])).toBe('M 0 0 L 10 0 L 10 10 Z');
        expect(clipPathD([{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 0 }])).toBe('');
        expect(clipPathD([{ x: 0, y: 0 }])).toBe('');
    });

    it('resolves mask references and masks in use', () => {
        const mask = makeEl('m1', 'rect', 0, 0, 50, 50);
        const target = makeEl('t1', 'rect', 0, 0, 100, 100);
        target.clipId = 'm1';
        const self = makeEl('m2', 'rect', 0, 0, 50, 50);
        self.clipId = 'm2';
        const all = [mask, target, self];
        expect(clipMaskOf(target, all)?.id).toBe('m1');
        expect(clipMaskOf(self, all)).toBeNull();
        expect(clipMaskOf(mask, all)).toBeNull();
        expect(Array.from(clipMaskIdSet(all))).toEqual(['m1']);
    });
});
