import { describe, expect, it } from 'vitest';
import { ARRAY_MAX_COPIES, arrayOffsets, normalizeArrayOptions } from '../src/array-core';

describe('array duplicate core', () => {
    it('normalizes rows, cols and gaps', () => {
        expect(normalizeArrayOptions({ rows: 0, cols: 999, gapX: NaN, gapY: 12 })).toEqual({ rows: 1, cols: 50, gapX: 0, gapY: 12 });
        expect(normalizeArrayOptions(null)).toEqual({ rows: 1, cols: 1, gapX: 0, gapY: 0 });
    });

    it('generates grid offsets from the selection box', () => {
        const offsets = arrayOffsets(100, 50, { rows: 2, cols: 2, gapX: 10, gapY: 20 });
        expect(offsets).toEqual([
            { x: 110, y: 0, row: 0, col: 1 },
            { x: 0, y: 70, row: 1, col: 0 },
            { x: 110, y: 70, row: 1, col: 1 }
        ]);
    });

    it('supports negative gaps for overlap', () => {
        const offsets = arrayOffsets(40, 40, { rows: 1, cols: 2, gapX: -10, gapY: 0 });
        expect(offsets).toEqual([{ x: 30, y: 0, row: 0, col: 1 }]);
    });

    it('caps the number of generated copies', () => {
        const offsets = arrayOffsets(10, 10, { rows: 50, cols: 50, gapX: 0, gapY: 0 });
        expect(offsets.length).toBeLessThanOrEqual(ARRAY_MAX_COPIES);
    });
});
