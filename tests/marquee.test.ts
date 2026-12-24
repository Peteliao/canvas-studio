import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { marqueeContainsOnly } from '../src/marquee';

describe('框选方向视觉区分', () => {
    it('往右拖为实线框（完全包含）', () => {
        expect(marqueeContainsOnly(100, 200)).toBe(true);
    });

    it('往左拖为虚线框（接触即选中）', () => {
        expect(marqueeContainsOnly(200, 100)).toBe(false);
    });

    it('选框样式与选中规则使用同一方向判断', () => {
        const css = readFileSync(new URL('../style.css', import.meta.url), 'utf8');
        const src = readFileSync(new URL('../src/interaction.ts', import.meta.url), 'utf8');
        expect(css).toContain('#selectionBox.dashed');
        expect(src).toContain("box.classList.toggle('dashed', !containOnly)");
    });

    it('锁定物件区域可以发起框选', () => {
        const css = readFileSync(new URL('../style.css', import.meta.url), 'utf8');
        const src = readFileSync(new URL('../src/interaction.ts', import.meta.url), 'utf8');
        expect(src).toMatch(/hitEl\.locked\s*&&\s*!resizer[\s\S]{0,120}startBoxSelection\(e\)/);
        expect(css).toMatch(/\.canvas-element\[data-locked="true"\]\s*\{\s*cursor:\s*crosshair/);
    });
});
