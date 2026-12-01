import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

describe('风琴折叠面板默认状态', () => {
    it('所有 collapsible 卡片默认折叠', () => {
        const classes = [...html.matchAll(/<section[^>]*\bclass="([^"]*)"[^>]*>/g)]
            .map(m => m[1])
            .filter(cls => /\bcollapsible\b/.test(cls));
        expect(classes.length).toBeGreaterThan(0);
        expect(classes.every(cls => /\bcollapsed\b/.test(cls))).toBe(true);
    });
});
