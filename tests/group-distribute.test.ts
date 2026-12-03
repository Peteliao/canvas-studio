import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/db', () => ({ loadSettings: () => ({}), saveSettings: vi.fn(), dbAvailable: false }));
vi.mock('../src/render', () => ({
    renderAll: vi.fn(),
    applySelectionClasses: vi.fn(),
    syncElementsTransform: vi.fn()
}));
vi.mock('../src/history', () => ({ commit: vi.fn() }));

import { state } from '../src/state';
import { buildElement } from '../src/model';
import { distributeElements } from '../src/layers';
import type { CanvasElement } from '../src/types';

function rect(id: string, x: number, y: number, groupId: string | null = null): CanvasElement {
    const el = buildElement('rect', x, y);
    el.id = id;
    el.w = 40; el.h = 40;
    el.groupId = groupId;
    return el;
}

describe('组合整体分布', () => {
    beforeEach(() => {
        state.model.elements = [];
        state.model.components = [];
        state.selection = [];
    });

    it('水平分布把 B/C 组合视作一个整体，组内相对位置不变', () => {
        const a = rect('A', 0, 0);
        const b = rect('B', 100, 0, 'grp1');
        const c = rect('C', 200, 0, 'grp1');
        const d = rect('D', 400, 0);
        state.model.elements = [a, b, c, d];
        state.selection = ['A', 'B', 'C', 'D'];
        distributeElements('h');
        expect(a.x).toBe(0);
        expect(b.x).toBe(150);
        expect(c.x).toBe(250);
        expect(d.x).toBe(400);
        expect(c.x - b.x).toBe(100);
    });

    it('垂直分布同样按组合边界计算间距', () => {
        const a = rect('A', 0, 0);
        const b = rect('B', 0, 100, 'grp1');
        const c = rect('C', 0, 200, 'grp1');
        const d = rect('D', 0, 400);
        state.model.elements = [a, b, c, d];
        state.selection = ['A', 'B', 'C', 'D'];
        distributeElements('v');
        expect(a.y).toBe(0);
        expect(b.y).toBe(150);
        expect(c.y).toBe(250);
        expect(d.y).toBe(400);
        expect(c.y - b.y).toBe(100);
    });

    it('组合位于队首时保持整体左边界不变', () => {
        const a = rect('A', 0, 0, 'grp1');
        const b = rect('B', 100, 0, 'grp1');
        const c = rect('C', 300, 0);
        const d = rect('D', 400, 0);
        state.model.elements = [a, b, c, d];
        state.selection = ['A', 'B', 'C', 'D'];
        distributeElements('h');
        expect(a.x).toBe(0);
        expect(b.x).toBe(100);
        expect(c.x).toBe(250);
        expect(d.x).toBe(400);
    });
});
