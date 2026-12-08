import { describe, expect, it } from 'vitest';
import { CANVAS_TEMPLATES } from '../src/template-core';

describe('template library data', () => {
    it('has unique ids and valid canvas sizes', () => {
        const ids = CANVAS_TEMPLATES.map(t => t.id);
        expect(new Set(ids).size).toBe(ids.length);
        expect(CANVAS_TEMPLATES.length).toBeGreaterThanOrEqual(3);
        CANVAS_TEMPLATES.forEach(t => {
            expect(t.name).toBeTruthy();
            expect(t.desc).toBeTruthy();
            expect(t.w).toBeGreaterThan(0);
            expect(t.h).toBeGreaterThan(0);
            expect(t.elements.length).toBeGreaterThan(2);
        });
    });

    it('keeps element geometry and text specs usable', () => {
        CANVAS_TEMPLATES.forEach(t => {
            t.elements.forEach(e => {
                expect(['rect', 'circle', 'triangle', 'star', 'text']).toContain(e.type);
                expect(e.w).toBeGreaterThan(0);
                expect(e.h).toBeGreaterThan(0);
                if (e.type === 'text') {
                    expect(e.text).toBeTruthy();
                    expect(e.fontSize).toBeGreaterThan(0);
                    expect(e.fill).toMatch(/^#[0-9a-f]{6}$/i);
                }
            });
        });
    });
});
