import { describe, expect, it } from 'vitest';
import { dividePositions, normalizeDivide } from '../src/divide-core';

describe('divide guides core', () => {
    it('splits a range into equal interior positions', () => {
        expect(dividePositions(0, 300, 3)).toEqual([100, 200]);
        expect(dividePositions(100, 400, 4)).toEqual([200, 300, 400]);
    });

    it('honours two-sided inset', () => {
        expect(dividePositions(0, 300, 3, 30)).toEqual([110, 190]);
    });

    it('normalizes options', () => {
        expect(normalizeDivide({ axis: 'h', parts: 1, inset: -5 })).toEqual({ axis: 'h', parts: 2, inset: 0 });
        expect(normalizeDivide({ parts: 99 })).toEqual({ axis: 'v', parts: 50, inset: 0 });
        expect(normalizeDivide(null)).toEqual({ axis: 'v', parts: 3, inset: 0 });
    });

    it('returns nothing for degenerate ranges', () => {
        expect(dividePositions(0, 0, 3)).toEqual([]);
        expect(dividePositions(0, 10, 3, 10)).toEqual([]);
    });
});
