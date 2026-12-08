import '../src/state';
import { describe, expect, it } from 'vitest';
import { canConvertToCurve, convertShapeToCurve, scissorCurveAtNode } from '../src/convert-curve';
import type { Curve } from '../src/types';
import { makeEl } from './element-fixture';

describe('shape to curve conversion', () => {
    it('converts a plain rect into four corner nodes', () => {
        const rect = makeEl('r1', 'rect', 10, 20, 100, 60);
        expect(canConvertToCurve(rect)).toBe(true);
        expect(convertShapeToCurve(rect)).toBe(true);
        expect(rect.type).toBe('curve');
        expect(rect.curve?.nodes).toHaveLength(4);
        expect(rect.curve?.closed).toBe(true);
        expect(rect.curve?.filled).toBe(true);
        expect(rect.curve?.nodes[2]).toMatchObject({ x: 1, y: 1, t: 'cusp' });
        expect(rect.line).toMatchObject({ style: 'solid', width: 2, color: '#334455' });
    });

    it('converts a full circle into four smooth nodes', () => {
        const circle = makeEl('c1', 'circle', 0, 0, 120, 120);
        convertShapeToCurve(circle);
        expect(circle.curve?.nodes).toHaveLength(4);
        expect(circle.curve?.nodes.every(n => n.t === 'smooth')).toBe(true);
        expect(circle.curve?.nodes[0]).toMatchObject({ x: 0.5, y: 0 });
    });

    it('uses eight nodes for rounded rects', () => {
        const rect = makeEl('r2', 'rect', 0, 0, 100, 100);
        rect.borderRadius = 20;
        convertShapeToCurve(rect);
        expect(rect.curve?.nodes).toHaveLength(8);
        expect(rect.borderRadius).toBe(0);
    });

    it('maps polygon shapes to cusp vertices', () => {
        const star = makeEl('s1', 'star', 0, 0, 150, 150);
        convertShapeToCurve(star);
        expect(star.curve?.nodes).toHaveLength(10);
        expect(star.curve?.nodes.every(n => n.t === 'cusp')).toBe(true);
        expect(star.fill.enabled).toBe(true);
        expect(star.curve?.filled).toBe(true);
    });

    it('rejects unsupported element types', () => {
        const text = makeEl('t1', 'text', 0, 0);
        expect(canConvertToCurve(text)).toBe(false);
        expect(convertShapeToCurve(text)).toBe(false);
        const curve = makeEl('c2', 'curve', 0, 0);
        expect(canConvertToCurve(curve)).toBe(false);
    });

    it('cuts a closed curve open at the chosen node', () => {
        const el = makeEl('c3', 'curve', 0, 0);
        const curve: Curve = {
            nodes: [0, 1, 2, 3].map(i => ({ x: i / 3, y: 0, ix: i / 3, iy: 0, ox: i / 3, oy: 0, t: 'cusp' as const })),
            closed: true, filled: true, strokeOn: true
        };
        el.curve = curve;
        expect(scissorCurveAtNode(el, 2)).toBe(true);
        expect(curve.closed).toBe(false);
        expect(curve.filled).toBe(false);
        expect(curve.nodes.map(n => n.x)).toEqual([2 / 3, 1, 0, 1 / 3]);
        expect(scissorCurveAtNode(el, 1)).toBe(false);
    });
});
