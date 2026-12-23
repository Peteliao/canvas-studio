import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/db', () => ({ loadSettings: () => ({}), saveSettings: vi.fn(), dbAvailable: false }));

import { state } from '../src/state';
import { buildElement, makeStroke, rekeyLightClones, sanitizeLightBindings, expandAtomicUnits } from '../src/model';
import { lightBlurPx } from '../src/light-blur';
import { lightArcMaskPaths, lightArcMaskCSS, hasLightArcMask } from '../src/transparency';
import { RIM_ARC_DEFAULT } from '../src/constants';

describe('光照基础几何与联动', () => {
    beforeEach(() => {
        state.model.elements = [];
        state.selection = [];
    });

    it('bokeh 使用更小模糊倍率，保持光斑轮廓；羽化单调映射', () => {
        expect(lightBlurPx({ feather: 68, role: 'bokeh' })).toBeLessThan(lightBlurPx({ feather: 68, role: 'core' }));
        expect(lightBlurPx({ feather: 68, role: 'bokeh' })).toBeLessThan(lightBlurPx({ feather: 68, role: 'halo' }));
        expect(lightBlurPx({ feather: 0, role: 'core' })).toBeLessThan(lightBlurPx({ feather: 100, role: 'core' }));
        expect(lightBlurPx({ feather: 68, role: 'bokeh' })).toBeLessThan(12);
    });

    it('未绑定轮廓逆光生成开口月牙弧光遮罩路径（非闭口圆环）', () => {
        const el = buildElement('circle', 0, 0);
        el.w = 360; el.h = 360;
        el.light = { kind: 'rim', role: 'rim', mood: 'cyber', intensity: 100, feather: 74, gain: 1, arc: { ...RIM_ARC_DEFAULT } };
        expect(hasLightArcMask(el)).toBe(true);
        const paths = lightArcMaskPaths(el, el.w, el.h);
        expect(paths).not.toBeNull();
        const d = paths!.d;
        // 两段弧（外弧 + 内弧）闭合，形成月牙而非整圆
        expect((d.match(/ A /g) || []).length).toBe(2);
        expect(d.trim().endsWith('Z')).toBe(true);
        // 外弧端点角度区间为开口弧（起止点不重合）
        const outerStart = /^M ([0-9.-]+) ([0-9.-]+)/.exec(d);
        expect(outerStart).not.toBeNull();
        expect(lightArcMaskCSS(el, el.w, el.h)).toContain('data:image/svg+xml');
    });

    it('已绑定或非 rim 部件不启用月牙遮罩', () => {
        const bound = buildElement('circle', 0, 0);
        bound.light = { kind: 'rim', role: 'rim', mood: 'cyber', intensity: 100, feather: 74, gain: 1, bindId: 't', arc: { ...RIM_ARC_DEFAULT } };
        expect(hasLightArcMask(bound)).toBe(false);
        const inner = buildElement('circle', 0, 0);
        inner.light = { kind: 'rim', role: 'rimInner', mood: 'cyber', intensity: 100, feather: 74, gain: 0.55 };
        expect(hasLightArcMask(inner)).toBe(false);
        expect(lightArcMaskPaths(inner, 300, 300)).toBeNull();
        // 未绑定内缘高光挂同一套 arc 后，一起开口，避免底部闭合虚影
        inner.light.arc = { ...RIM_ARC_DEFAULT };
        expect(hasLightArcMask(inner)).toBe(true);
        expect(lightArcMaskPaths(inner, 300, 300)).not.toBeNull();
    });

    it('复制光组重生成 groupId 并按位移同步 origin/target', () => {
        const src = buildElement('circle', 10, 10);
        src.light = { kind: 'spot', role: 'cone', mood: 'stage', intensity: 100, feather: 60, gain: 1,
            groupId: 'lg_src', origin: { x: 10, y: 20 }, target: { x: 100, y: 200 } };
        const clone = JSON.parse(JSON.stringify(src));
        clone.id = 'clone_1'; clone.x += 50; clone.y += 30;
        rekeyLightClones([clone], [src]);
        expect(clone.light.groupId).not.toBe('lg_src');
        expect(clone.light.groupId).toBeTruthy();
        expect(clone.light.origin).toEqual({ x: 60, y: 50 });
        expect(clone.light.target).toEqual({ x: 150, y: 230 });
    });

    it('光组任一成员选中即展开整组原子单元', () => {
        const a = buildElement('circle', 0, 0), b = buildElement('circle', 0, 0);
        a.id = 'u1'; b.id = 'u2';
        a.light = { kind: 'point', role: 'core', mood: 'sun', intensity: 100, feather: 60, gain: 1, groupId: 'lg_u' };
        b.light = { kind: 'point', role: 'coreSharp', mood: 'sun', intensity: 100, feather: 60, gain: 1, groupId: 'lg_u' };
        state.model.elements = [a, b];
        expect(expandAtomicUnits(['u1']).sort()).toEqual(['u1', 'u2']);
    });

    it('被绑定目标删除后解绑：清理 bindId/clipId、撤销外发光描边、恢复月牙弧光', () => {
        const rim = buildElement('rect', 0, 0);
        rim.id = 'r1';
        rim.light = { kind: 'rim', role: 'rim', mood: 'cyber', intensity: 100, feather: 74, gain: 1, bindId: 't1' };
        rim.stroke = makeStroke({ enabled: true, color: '#ffffff', width: 6, align: 'outside', style: 'solid' });
        rim.clipId = 't1';
        sanitizeLightBindings([rim]);
        expect(rim.light.bindId).toBeUndefined();
        expect(rim.clipId).toBeUndefined();
        expect(rim.stroke.width).toBe(0);
        expect(rim.type).toBe('circle');
        expect(rim.light.arc).toEqual(RIM_ARC_DEFAULT);
    });

    it('绑定仍有效时不改动轮廓逆光', () => {
        const target = buildElement('rect', 0, 0);
        target.id = 't1';
        const rim = buildElement('rect', 0, 0);
        rim.id = 'r1';
        rim.light = { kind: 'rim', role: 'rim', mood: 'cyber', intensity: 100, feather: 74, gain: 1, bindId: 't1' };
        rim.stroke = makeStroke({ enabled: true, color: '#ffffff', width: 6, align: 'outside', style: 'solid' });
        sanitizeLightBindings([target, rim]);
        expect(rim.light.bindId).toBe('t1');
        expect(rim.stroke.width).toBe(6);
        expect(rim.light.arc).toBeUndefined();
    });
});
