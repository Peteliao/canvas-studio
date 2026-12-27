import { describe, expect, it } from 'vitest';
import {
    GALLERY_TEMPLATES, GALLERY_TOTAL_IMAGES, thumbFor, templateUrl,
    filterGalleryTemplates, computeImportSize, computeImportPosition, galleryGroupCounts,
    isNativeTemplate
} from '../src/template-gallery-core';

describe('template gallery data', () => {
    it('has 21 poster layouts plus 50 native vector templates', () => {
        expect(GALLERY_TEMPLATES.length).toBe(71);
        expect(GALLERY_TEMPLATES.filter(t => t.group === 'poster').length).toBe(21);
        expect(GALLERY_TEMPLATES.filter(t => t.group === 'poster-plus').length).toBe(14);
        expect(GALLERY_TEMPLATES.filter(t => t.group !== 'poster').length).toBe(50);
        const nativeSwatches = GALLERY_TEMPLATES
            .filter(t => isNativeTemplate(t))
            .reduce((sum, t) => sum + t.native!.palettes.length, 0);
        expect(nativeSwatches).toBe(176);
        expect(GALLERY_TOTAL_IMAGES).toBe(222 + nativeSwatches);
        const ids = GALLERY_TEMPLATES.map(t => t.id);
        expect(new Set(ids).size).toBe(ids.length);
        GALLERY_TEMPLATES.forEach(t => {
            expect(t.name).toBeTruthy();
            expect(t.desc).toBeTruthy();
            expect(t.w).toBeGreaterThan(0);
            expect(t.h).toBeGreaterThan(0);
            expect(t.products.length).toBeGreaterThan(0);
            t.products.forEach(p => {
                expect(p.name).toBeTruthy();
                expect(p.swatches.length).toBeGreaterThan(0);
                p.swatches.forEach(s => {
                    expect(s.w).toBeGreaterThan(0);
                    expect(s.h).toBeGreaterThan(0);
                    expect(s.colors.length).toBeGreaterThanOrEqual(2);
                });
            });
        });
    });

    it('keeps poster swatches backed by binary assets', () => {
        GALLERY_TEMPLATES.filter(t => t.group === 'poster').forEach(t => {
            t.products.forEach(p => {
                p.swatches.forEach(s => {
                    expect(s.src).toBeTruthy();
                    expect(s.file).toMatch(/\.webp$/);
                    expect(s.thumb).toBe(thumbFor(s.file));
                });
            });
        });
    });

    it('exposes native vector templates without binary assets', () => {
        const native = GALLERY_TEMPLATES.filter(t => isNativeTemplate(t));
        expect(native.length).toBe(50);
        native.forEach(t => {
            expect(t.native).toBeTruthy();
            expect(t.native!.palettes.length).toBeGreaterThanOrEqual(3);
            t.products.forEach(p => {
                p.swatches.forEach(s => {
                    expect(s.src).toBeNull();
                    expect(s.file).toBe('');
                    expect(s.thumb).toBe('');
                    expect(s.w).toBe(t.w);
                    expect(s.h).toBe(t.h);
                });
            });
        });
    });

    it('builds template and thumbnail urls', () => {
        expect(templateUrl('poster/06-atelier.webp')).toBe('./templates/poster/06-atelier.webp');
        expect(thumbFor('poster/palettes/06-atelier-amber.webp'))
            .toBe('_thumbs/poster__palettes__06-atelier-amber.webp');
    });

    it('filters by keyword, group and favorites', () => {
        expect(filterGalleryTemplates(GALLERY_TEMPLATES, '', 'poster', new Set()).length).toBe(21);
        expect(filterGalleryTemplates(GALLERY_TEMPLATES, '', 'social', new Set()).length).toBe(11);
        expect(filterGalleryTemplates(GALLERY_TEMPLATES, '', 'landscape', new Set()).length).toBe(9);
        expect(filterGalleryTemplates(GALLERY_TEMPLATES, '', 'infographic', new Set()).length).toBe(8);
        expect(filterGalleryTemplates(GALLERY_TEMPLATES, '', 'print', new Set()).length).toBe(8);
        expect(filterGalleryTemplates(GALLERY_TEMPLATES, '', 'poster-plus', new Set()).length).toBe(14);
        expect(filterGalleryTemplates(GALLERY_TEMPLATES, '', 'all', new Set()).length).toBe(71);
        const fav = new Set(['15-noir', '06-atelier']);
        expect(filterGalleryTemplates(GALLERY_TEMPLATES, '', 'favorites', fav).length).toBe(2);
        expect(filterGalleryTemplates(GALLERY_TEMPLATES, '黑场剧场', 'all', new Set()).length).toBe(1);
        expect(filterGalleryTemplates(GALLERY_TEMPLATES, '香槟米金', 'all', new Set()).length).toBeGreaterThan(0);
        // 原生模板同样可被关键词检索
        expect(filterGalleryTemplates(GALLERY_TEMPLATES, '二维码', 'all', new Set()).length).toBeGreaterThan(0);
    });

    it('counts templates per group', () => {
        const counts = galleryGroupCounts(GALLERY_TEMPLATES);
        expect(counts.poster).toBe(21);
        expect(counts['poster-plus']).toBe(14);
        expect(counts.social).toBe(11);
        expect(counts.landscape).toBe(9);
        expect(counts.infographic).toBe(8);
        expect(counts.print).toBe(8);
    });
});

describe('computeImportSize', () => {
    const W = 1080, H = 1920;

    it('preserves aspect ratio across all modes', () => {
        const cases: Parameters<typeof computeImportSize>[] = [
            [W, H, 'percent', 50, 800, 800],
            [W, H, 'width', 300, 800, 800],
            [W, H, 'height', 600, 800, 800],
            [W, H, 'fitCanvas', 0, 800, 800],
            [W, H, 'fillCanvas', 0, 800, 800],
            [1024, 1792, 'percent', 33, 1920, 1080]
        ];
        cases.forEach(args => {
            const r = computeImportSize(...args);
            expect(r.w).toBeGreaterThan(0);
            expect(r.h).toBeGreaterThan(0);
            expect(r.h / r.w).toBeCloseTo(args[1] / args[0], 3);
        });
    });

    it('computes expected values for each mode', () => {
        expect(computeImportSize(W, H, 'percent', 50, 800, 800).w).toBe(540);
        expect(computeImportSize(W, H, 'width', 270, 800, 800).h).toBe(480);
        expect(computeImportSize(W, H, 'height', 960, 800, 800).w).toBe(540);
        const fit = computeImportSize(W, H, 'fitCanvas', 0, 800, 800);
        expect(fit.w).toBe(450);
        expect(fit.h).toBe(800);
        const fill = computeImportSize(W, H, 'fillCanvas', 0, 800, 800);
        expect(fill.w).toBe(800);
        expect(fill.h).toBeCloseTo(1422.22, 1);
    });

    it('scales non poster ratios without distortion', () => {
        const r = computeImportSize(1242, 1660, 'width', 621, 800, 800);
        expect(r.w).toBe(621);
        expect(r.h).toBeCloseTo(830, 1);
        expect(r.h / r.w).toBeCloseTo(1660 / 1242, 3);
    });
});

describe('computeImportPosition', () => {
    it('centers on canvas, aligns top-left, or uses viewport center', () => {
        expect(computeImportPosition(200, 100, 800, 600, 'center')).toEqual({ x: 300, y: 250 });
        expect(computeImportPosition(200, 100, 800, 600, 'topLeft')).toEqual({ x: 0, y: 0 });
        expect(computeImportPosition(200, 100, 800, 600, 'viewport', { x: 500, y: 400 }))
            .toEqual({ x: 400, y: 350 });
    });
});
