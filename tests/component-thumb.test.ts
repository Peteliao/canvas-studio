import '../src/state';
import { describe, expect, it } from 'vitest';
import { componentThumbDataURL, componentThumbSVG } from '../src/component-thumb';
import { makeEl } from './element-fixture';

describe('component thumbnails', () => {
    it('renders an svg preview for shapes and text', () => {
        const rect = makeEl('a', 'rect', 0, 0, 120, 80);
        const text = makeEl('b', 'text', 10, 10, 60, 20);
        const svg = componentThumbSVG([rect, text]);
        expect(svg.startsWith('<svg')).toBe(true);
        expect(svg).toContain('width="48"');
        expect(svg).toContain('<rect');
        expect(svg).toContain('>T<');
    });

    it('embeds rotation and supports data URLs', () => {
        const rect = makeEl('a', 'rect', 0, 0, 100, 100);
        rect.rotation = 45;
        const svg = componentThumbSVG([rect], 64);
        expect(svg).toContain('rotate(45');
        expect(svg).toContain('width="64"');
        const url = componentThumbDataURL([rect]);
        expect(url.startsWith('data:image/svg+xml')).toBe(true);
    });

    it('handles an empty element list', () => {
        const svg = componentThumbSVG([]);
        expect(svg.startsWith('<svg')).toBe(true);
    });
});
