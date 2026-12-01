import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/db', () => ({ loadSettings: () => ({}), saveSettings: vi.fn() }));
vi.mock('../src/render', () => ({
    renderAll: vi.fn(),
    applySelectionClasses: vi.fn(),
    syncElementsTransform: vi.fn()
}));
vi.mock('../src/history', () => ({ commit: vi.fn() }));

import { state } from '../src/state';
import { buildElement } from '../src/model';
import { alignElements } from '../src/layers';
import type { CanvasElement } from '../src/types';

function rect(id: string, x: number, groupId: string | null = null): CanvasElement {
    const el = buildElement('rect', x, 0);
    el.id = id;
    el.w = 40; el.h = 40;
    el.groupId = groupId;
    return el;
}

describe('组合整体对齐', () => {
    beforeEach(() => {
        state.model.elements = [];
        state.selection = [];
        state.alignBase = 'selection';
    });

    it('A 对齐到 B/C 组合的整体左边界，组合内部位置不变', () => {
        const a = rect('A', 0);
        const b = rect('B', 100, 'grp1');
        const c = rect('C', 200, 'grp1');
        state.model.elements = [a, b, c];
        state.selection = ['A', 'B', 'C'];
        alignElements('left');
        expect(a.x).toBe(100);
        expect(b.x).toBe(100);
        expect(c.x).toBe(200);
    });

    it('A 对齐到 B/C 组合的整体中心', () => {
        const a = rect('A', 0);
        const b = rect('B', 100, 'grp1');
        const c = rect('C', 200, 'grp1');
        state.model.elements = [a, b, c];
        state.selection = ['A', 'B', 'C'];
        alignElements('center');
        expect(a.x).toBe(150);
    });

    it('以 A 为基准时 B/C 作为整体一起移动', () => {
        const a = rect('A', 0);
        const b = rect('B', 100, 'grp1');
        const c = rect('C', 200, 'grp1');
        state.model.elements = [a, b, c];
        state.selection = ['B', 'C', 'A'];
        alignElements('right');
        expect(b.x).toBe(-100);
        expect(c.x).toBe(0);
        expect(a.x).toBe(0);
    });
});
