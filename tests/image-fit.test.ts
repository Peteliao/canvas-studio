import { describe, expect, it } from 'vitest';
import { IMAGE_FIT_LABELS, fitBackgroundSize, fitDrawRect, imageFitOf, normalizeImageFit, withImageFit } from '../src/image-fit';
import type { ImageRef } from '../src/types';

const ref = (): ImageRef => ({ assetId: 'a', originalAssetId: 'a', crop: null });

describe('image fit', () => {
    it('normalizes unknown values to fill', () => {
        expect(normalizeImageFit('contain')).toBe('contain');
        expect(normalizeImageFit('cover')).toBe('cover');
        expect(normalizeImageFit('zoom')).toBe('fill');
        expect(normalizeImageFit(undefined)).toBe('fill');
    });

    it('reads fit with default fill', () => {
        expect(imageFitOf(null)).toBe('fill');
        expect(imageFitOf({ ...ref(), fit: 'cover' })).toBe('cover');
        expect(IMAGE_FIT_LABELS.contain).toContain('完整');
    });

    it('fits draw rects for all modes', () => {
        expect(fitDrawRect(200, 100, 100, 100, 'fill')).toEqual({ x: 0, y: 0, w: 100, h: 100 });
        expect(fitDrawRect(200, 100, 100, 100, 'contain')).toEqual({ x: 0, y: 25, w: 100, h: 50 });
        const cover = fitDrawRect(100, 100, 200, 100, 'cover');
        expect(cover.w).toBe(200);
        expect(cover.h).toBe(200);
        expect(cover.x).toBe(0);
        expect(cover.y).toBe(-50);
    });

    it('maps CSS background sizes', () => {
        expect(fitBackgroundSize('fill')).toBe('100% 100%');
        expect(fitBackgroundSize('contain')).toBe('contain');
        expect(fitBackgroundSize('cover')).toBe('cover');
    });

    it('withImageFit drops the optional fit field for fill', () => {
        const cover = withImageFit(ref(), 'cover');
        expect(cover.fit).toBe('cover');
        const fill = withImageFit(cover, 'fill');
        expect('fit' in fill).toBe(false);
        expect(cover.fit).toBe('cover');
    });
});
