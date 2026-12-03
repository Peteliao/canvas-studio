import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/db', () => ({ loadSettings: () => ({}), saveSettings: vi.fn(), dbAvailable: false }));

import '../src/state';
import { VERSION } from '../src/constants';
import { validateProject } from '../src/model';

function legacyProject() {
    return {
        version: 2,
        name: '旧稿',
        canvas: { w: 800, h: 600, background: { mode: 'solid', color: '#ffffff' } },
        elements: [{
            id: 't1', type: 'text', x: 123, y: 234, w: 188, h: 44, rotation: 0, zIndex: 1,
            text: { content: '旧版文字', fontSize: 28, align: 'center' }
        }],
        guides: []
    };
}

describe('老版本文字升级', () => {
    it('升级到最新版本但保留原始文字与版式', () => {
        const model = validateProject(legacyProject());
        const el = model.elements[0];
        expect(model.version).toBe(VERSION);
        expect(el.text!.runs[0].text).toBe('旧版文字');
        expect(el.text!.sizeMode).toBe('fixed');
        expect(el.legacyTextLayoutPreserved).toBe(true);
        expect([el.x, el.y, el.w, el.h]).toEqual([123, 234, 188, 44]);
        expect(el.text!.align).toBe('center');

        const render = readFileSync(new URL('../src/render.ts', import.meta.url), 'utf8');
        expect(render).toContain('if (el.legacyTextLayoutPreserved) return;');
    });
});
