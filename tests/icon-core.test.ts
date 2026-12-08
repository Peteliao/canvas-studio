import { describe, expect, it } from 'vitest';
import { LIBRARY_ICONS, buildIconSvgDataURL, filterLibraryIcons } from '../src/icon-core';

describe('icon library', () => {
    it('has unique ids and non-empty paths', () => {
        const ids = LIBRARY_ICONS.map(i => i.id);
        expect(new Set(ids).size).toBe(ids.length);
        expect(LIBRARY_ICONS.length).toBeGreaterThanOrEqual(20);
        expect(LIBRARY_ICONS.every(i => i.paths.includes('<path') && i.name && i.keywords)).toBe(true);
    });

    it('fills complete rows of 8 and includes the sparkle icon', () => {
        expect(LIBRARY_ICONS.length % 8).toBe(0);
        const sparkle = LIBRARY_ICONS.find(i => i.id === 'sparkle');
        expect(sparkle).toBeTruthy();
        expect(sparkle!.keywords).toContain('✦');
        expect(filterLibraryIcons('✦').some(i => i.id === 'sparkle')).toBe(true);
    });

    it('builds single-color svg data urls', () => {
        const icon = LIBRARY_ICONS[0];
        const url = buildIconSvgDataURL(icon, '#ff0000');
        expect(url.startsWith('data:image/svg+xml;charset=utf-8,')).toBe(true);
        const svg = decodeURIComponent(url.split(',')[1]);
        expect(svg).toContain('<svg');
        expect(svg).toContain('fill="#ff0000"');
        expect(svg).toContain(icon.paths);
    });

    it('filters by id, name and keywords', () => {
        expect(filterLibraryIcons('search').some(i => i.id === 'search')).toBe(true);
        expect(filterLibraryIcons('搜索').some(i => i.id === 'search')).toBe(true);
        expect(filterLibraryIcons('zzzz')).toEqual([]);
        expect(filterLibraryIcons('').length).toBe(LIBRARY_ICONS.length);
    });
});
