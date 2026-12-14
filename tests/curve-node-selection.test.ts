import { describe, expect, it } from 'vitest';
import { curveNodeIndices, selectCurveNode, translateCurveNodes } from '../src/curve-node-selection';

describe('curve node selection', () => {
    it('normalizes valid indexes and removes duplicates', () => {
        expect(curveNodeIndices({ id: 'c1', i: 3, indices: [3, 1, 3, -1, 8] }, 'c1', 5)).toEqual([1, 3]);
    });

    it('falls back to the active index for older single-node state', () => {
        expect(curveNodeIndices({ id: 'c1', i: 2 }, 'c1', 5)).toEqual([2]);
        expect(curveNodeIndices({ id: 'c1', i: 2 }, 'other', 5)).toEqual([]);
    });

    it('selects a single node without the additive modifier', () => {
        expect(selectCurveNode({ id: 'c1', i: 1, indices: [1, 3] }, 'c1', 4, 5)).toEqual({ id: 'c1', i: 4, indices: [4] });
    });

    it('adds and toggles nodes with additive selection', () => {
        const first = selectCurveNode({ id: 'c1', i: 1, indices: [1] }, 'c1', 3, 5, true);
        expect(first).toEqual({ id: 'c1', i: 3, indices: [1, 3] });
        expect(selectCurveNode(first, 'c1', 1, 5, true)).toEqual({ id: 'c1', i: 3, indices: [3] });
    });

    it('keeps the only remaining node selected when toggled', () => {
        expect(selectCurveNode({ id: 'c1', i: 2, indices: [2] }, 'c1', 2, 5, true)).toEqual({ id: 'c1', i: 2, indices: [2] });
    });

    it('ignores out-of-range selection requests', () => {
        const current = { id: 'c1', i: 1, indices: [1] };
        expect(selectCurveNode(current, 'c1', 9, 5, true)).toBe(current);
    });

    it('moves all selected anchors and handles without changing other nodes', () => {
        const nodes = [
            { x: 0.1, y: 0.2, ix: 0, iy: 0.2, ox: 0.2, oy: 0.2, t: 'smooth' as const },
            { x: 0.5, y: 0.5, ix: 0.5, iy: 0.5, ox: 0.5, oy: 0.5, t: 'cusp' as const },
            { x: 0.8, y: 0.7, ix: 0.7, iy: 0.7, ox: 0.9, oy: 0.7, t: 'smooth' as const }
        ];
        const untouched = { ...nodes[1] };
        translateCurveNodes(nodes, [{ i: 0, ox: 0.1, oy: 0.2 }, { i: 2, ox: 0.8, oy: 0.7 }], 0.1, -0.1);
        expect(nodes[0]).toMatchObject({ x: 0.2, y: 0.1, ix: 0.1, iy: 0.1, ox: 0.3, oy: 0.1 });
        expect(nodes[1]).toEqual(untouched);
        expect(nodes[2]).toMatchObject({ x: 0.9, y: 0.6, ix: 0.8, iy: 0.6, ox: 1, oy: 0.6 });
    });
});
