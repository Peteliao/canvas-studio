import { describe, expect, it } from 'vitest';
import { layerTypeOf, matchesLayerFilter, rangeIds } from '../src/layer-filter';
import { makeEl } from './element-fixture';

describe('layer filter', () => {
    it('classifies element types', () => {
        expect(layerTypeOf(makeEl('a', 'image', 0, 0))).toBe('image');
        expect(layerTypeOf(makeEl('b', 'text', 0, 0))).toBe('text');
        expect(layerTypeOf(makeEl('c', 'line', 0, 0))).toBe('line');
        expect(layerTypeOf(makeEl('d', 'curve', 0, 0))).toBe('curve');
        expect(layerTypeOf(makeEl('e', 'rect', 0, 0))).toBe('shape');
        const grouped = makeEl('f', 'rect', 0, 0);
        grouped.groupId = 'g1';
        expect(layerTypeOf(grouped)).toBe('group');
        const comp = makeEl('g', 'rect', 0, 0);
        comp.componentId = 'c1';
        expect(layerTypeOf(comp)).toBe('component');
    });

    it('filters by type then keyword', () => {
        const star = makeEl('s', 'star', 0, 0);
        star.name = '徽章 Star';
        expect(matchesLayerFilter(star, '', 'shape')).toBe(true);
        expect(matchesLayerFilter(star, '', 'text')).toBe(false);
        expect(matchesLayerFilter(star, 'STAR')).toBe(true);
        expect(matchesLayerFilter(star, '五角星')).toBe(true);
        expect(matchesLayerFilter(star, '照片')).toBe(false);
    });

    it('computes inclusive ranges', () => {
        const order = ['a', 'b', 'c', 'd'];
        expect(rangeIds(order, 'b', 'd')).toEqual(['b', 'c', 'd']);
        expect(rangeIds(order, 'd', 'a')).toEqual(['a', 'b', 'c', 'd']);
        expect(rangeIds(order, 'a', 'x')).toBeNull();
    });
});
