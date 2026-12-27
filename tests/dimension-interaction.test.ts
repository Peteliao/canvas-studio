import { describe, expect, it, vi } from 'vitest';
import { installFakeDom, addFakeElement } from './fake-dom';

vi.mock('../src/render', () => ({ renderAll: () => {}, syncElement: () => {} }));
vi.mock('../src/panel', () => ({ updateUI: () => {} }));
vi.mock('../src/history', () => ({ commit: () => {}, scheduleCommit: () => {} }));

import '../src/state';
import { state } from '../src/state';
import type { CanvasElement } from '../src/types';

installFakeDom();
const viewport = addFakeElement('viewport');
viewport.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1000, height: 800, right: 1000, bottom: 800, x: 0, y: 0, toJSON: () => ({}) });
const guidesLayer = addFakeElement('guidesLayer');
// FakeElement 的 textContent 为普通属性；模拟真实 DOM 赋值清空子节点、读取拼接后代文本
let guidesText = '';
const collectText = (el: { children: { textContent: string; children: unknown[] }[] }): string =>
    el.children.map(c => c.textContent + collectText(c as never)).join('');
Object.defineProperty(guidesLayer, 'textContent', {
    get: () => guidesText + collectText(guidesLayer),
    set: (v: string) => { guidesText = v; guidesLayer.children = []; }
});
addFakeElement('dimensionLayer');

const {
    dimensionSnap, dimensionPointerDown, commitDimensionDraft, cancelDimensionDraw,
    dimensionRequiredPoints, dimensionPreviewSpec
} = await import('../src/dimension');

function rectEl(id: string, x: number, y: number, w: number, h: number): CanvasElement {
    return {
        id, type: 'rect', x, y, w, h, rotation: 0, skewX: 0, skewY: 0,
        flipX: false, flipY: false, pivotX: 0.5, pivotY: 0.5, zIndex: 1,
        locked: false, exportVisible: true, opacity: 1, borderRadius: 0, shapeParams: {},
        fill: { enabled: false, mode: 'solid', color: '#fff', start: '#fff', end: '#fff', stops: [], angle: 90, posX: 50, posY: 50, alpha: 1 },
        text: null, line: null, curve: null, image: null, maskAssetId: null, name: id, visible: true,
        groupId: null, linkId: null,
        stroke: { color: '#000', width: 1, style: 'solid', align: 'center', gradient: null },
        shadow: { enabled: false, type: 'drop', color: '#000', x: 0, y: 0, blur: 0, opacity: 0 },
        blendMode: 'normal', effectTint: null, componentId: null, componentInstanceId: null, componentSourceId: null
    };
}

function pe(x: number, y: number): PointerEvent {
    return { clientX: x, clientY: y, button: 0, altKey: false, shiftKey: false } as PointerEvent;
}

describe('CAD 标注交互：端点捕捉与右键确认', () => {
    it('优先捕捉端点/中心并实时显示捕捉标签', () => {
        state.zoom = 1; state.pan = { x: 0, y: 0 };
        state.settings.snap = true;
        state.model.elements = [rectEl('r1', 100, 100, 200, 100)];
        const s = dimensionSnap(103, 102);
        expect(s.point).toEqual({ x: 100, y: 100 });
        expect(s.snap?.kind).toBe('endpoint');
        expect(s.binding).toEqual({ elId: 'r1', localX: 0, localY: 0 });
        expect(guidesLayer.querySelectorAll('.snap-point.snap-endpoint').length).toBeGreaterThan(0);
        expect(guidesLayer.textContent).toContain('端点');
        const c = dimensionSnap(202, 151);
        expect(c.point).toEqual({ x: 200, y: 150 });
        expect(c.snap?.kind).toBe('center');
        const free = dimensionSnap(45, 45);
        expect(free.snap).toBeNull();
        expect(guidesLayer.querySelectorAll('.snap-point').length).toBe(0);
    });

    it('点选起止端点后进入待确认态，右键确认按当前指针位置定位尺寸线', () => {
        state.model.elements = [rectEl('r1', 100, 100, 200, 100)];
        state.tool = 'dimLinear';
        state.interaction = null;
        state.settings.dimContinuous = false;
        expect(dimensionRequiredPoints('linear')).toBe(2);
        dimensionPointerDown(pe(102, 102)); // 起点吸附 (100,100)
        expect(state.interaction?.kind).toBe('dimdraw');
        expect(state.interaction?.pts).toEqual([{ x: 100, y: 100 }]);
        dimensionPointerDown(pe(298, 102)); // 终点吸附 (300,100)
        const it = state.interaction;
        expect(it?.kind).toBe('dimdraw');
        if (!it || it.kind !== 'dimdraw') throw new Error('missing dimdraw');
        expect(it.pts).toEqual([{ x: 100, y: 100 }, { x: 300, y: 100 }]);
        expect(it.phase).toBe('place');
        expect(it.bindings).toEqual([
            { elId: 'r1', localX: 0, localY: 0 },
            { elId: 'r1', localX: 1, localY: 0 }
        ]);
        // 移动指针到尺寸线落位处（右键确认前的预览偏移）
        it.current = { x: 200, y: 60 };
        const preview = dimensionPreviewSpec(it, -40);
        const created = commitDimensionDraft(it);
        expect(created?.type).toBe('dimension');
        expect(created?.dimension?.pts).toEqual([{ x: 100, y: 100 }, { x: 300, y: 100 }]);
        expect(created?.dimension?.offset).toBeCloseTo(preview.offset, 2);
        expect(created?.dimension?.offset).toBeCloseTo(-40, 2);
        expect(created?.dimension?.bindings).toEqual(it.bindings);
        expect(state.interaction).toBeNull();
        expect(guidesLayer.querySelectorAll('.snap-point').length).toBe(0);
    });

    it('Esc 取消草稿时清除捕捉提示与预览', () => {
        state.model.elements = [rectEl('r1', 100, 100, 200, 100)];
        state.tool = 'dimLinear';
        state.interaction = null;
        dimensionPointerDown(pe(102, 102));
        expect(state.interaction?.kind).toBe('dimdraw');
        expect(guidesLayer.querySelectorAll('.snap-point').length).toBeGreaterThan(0);
        cancelDimensionDraw();
        expect(state.interaction).toBeNull();
        expect(guidesLayer.querySelectorAll('.snap-point').length).toBe(0);
    });
});
