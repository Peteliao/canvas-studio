import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/db', () => ({ loadSettings: () => ({}), saveSettings: vi.fn(), dbAvailable: false }));

import { state } from '../src/state';
import { buildElement, makeTransparency, validateElement } from '../src/model';
import { elementLocalToWorld } from '../src/geometry';
import {
    angleForDrag, applyGuideToTransparency, defaultTransparency, invertTransparency,
    radialRadiusPointAt, supportsTransparency, transparencyAlphas, transparencyMaskCSS,
    transparencyMaskStops, transparencyPercentAt, transparencyPointAt, transparencyStops
} from '../src/transparency';
import type { CanvasElement, TransparencyGradient } from '../src/types';

const read = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8');

function makeEl(w = 200, h = 100): CanvasElement {
    const el = buildElement('rect', 40, 70);
    el.w = w; el.h = h;
    return el;
}

describe('透明工具升级：范围、蒙版色标、旋转坐标系、反相与椭圆手柄', () => {
    beforeEach(() => {
        state.model.elements = [];
        state.model.components = [];
    });

    it('makeTransparency 保留 -200..300 范围并保证 end - start >= 1', () => {
        const wide = makeTransparency({ mode: 'linear', start: -180, end: 260 })!;
        expect(wide.start).toBe(-180);
        expect(wide.end).toBe(260);
        expect(makeTransparency({ mode: 'linear', start: -999, end: 999 })!).toMatchObject({ start: -200, end: 300 });
        const reversed = makeTransparency({ mode: 'linear', start: 150, end: 100 })!;
        expect(reversed.end - reversed.start).toBeGreaterThanOrEqual(1);
        const topEdge = makeTransparency({ mode: 'linear', start: 300, end: 300 })!;
        expect(topEdge.start).toBe(299);
        expect(topEdge.end).toBe(300);
        const nearTop = makeTransparency({ mode: 'linear', start: 300, end: 250 })!;
        expect(nearTop.end - nearTop.start).toBe(1);
        expect(nearTop.end).toBeLessThanOrEqual(300);
    });

    it('旧存档缺少 startAlpha/endAlpha 时按 1/0 兼容且往返不丢设置', () => {
        const legacy = makeTransparency({ mode: 'radial', start: -50, end: 180, step: 20, angle: 45, posX: 30, posY: 60 })!;
        expect(transparencyAlphas(legacy)).toEqual({ startAlpha: 1, endAlpha: 0 });
        const el = makeEl();
        el.transparency = legacy;
        const saved = JSON.stringify(el);
        const round = validateElement(JSON.parse(saved));
        expect(round.transparency).toEqual(legacy);
        expect(round.transparency!.start).toBe(-50);
        expect(round.transparency!.end).toBe(180);
    });

    it('transparencyMaskStops 精确补齐 pos=0 与 pos=100 的插值 alpha 且不越界', () => {
        const t: TransparencyGradient = { mode: 'linear', start: -100, end: 300, step: 50, angle: 90, posX: 50, posY: 50, startAlpha: 1, endAlpha: 0 };
        const raw = transparencyStops(t);
        expect(raw[0].pos).toBe(-100);
        expect(raw[raw.length - 1].pos).toBe(300);
        const stops = transparencyMaskStops(t, '#ffffff');
        expect(stops[0].pos).toBe(0);
        expect(stops[stops.length - 1].pos).toBe(100);
        // pos=0 处于 (-100..300) 的 1/4 处，alpha = 0.75；pos=100 处于 200/400 = 1/2 处，alpha = 0.5
        expect(stops[0].alpha).toBeCloseTo(0.75, 4);
        expect(stops[stops.length - 1].alpha).toBeCloseTo(0.5, 4);
        expect(stops.every(s => s.pos >= 0 && s.pos <= 100 && s.alpha >= 0 && s.alpha <= 1)).toBe(true);
        for (let i = 1; i < stops.length; i++) expect(stops[i].pos).toBeGreaterThan(stops[i - 1].pos);
        expect(transparencyMaskCSS(Object.assign(makeEl(), { transparency: t }))).not.toContain('-100%');
    });

    it('transparencyStops 按 startAlpha 到 endAlpha 平滑插值', () => {
        const t: TransparencyGradient = { mode: 'linear', start: 0, end: 100, step: 50, angle: 0, posX: 50, posY: 50, startAlpha: 0.2, endAlpha: 0.8 };
        expect(transparencyStops(t).map(s => s.alpha)).toEqual([0.2, 0.5, 0.8]);
    });

    it('invertTransparency 一键交换起止不透明度并兼容旧对象', () => {
        const t: TransparencyGradient = { mode: 'radial', start: 0, end: 100, step: 10, angle: 90, posX: 50, posY: 50, startAlpha: 0.25, endAlpha: 0.9 };
        invertTransparency(t);
        expect(transparencyAlphas(t)).toEqual({ startAlpha: 0.9, endAlpha: 0.25 });
        const legacy: TransparencyGradient = { mode: 'linear', start: 0, end: 100, step: 10, angle: 90, posX: 50, posY: 50 };
        invertTransparency(legacy);
        expect(transparencyAlphas(legacy)).toEqual({ startAlpha: 0, endAlpha: 1 });
        expect(legacy.startAlpha).toBe(0);
        expect(legacy.endAlpha).toBe(1);
    });

    it('旋转元素下导线百分比与世界坐标严格互逆，angleForDrag 基于本地空间', () => {
        for (const rot of [0, 35, 90, 145, 270]) {
            const el = makeEl(200, 120);
            el.rotation = rot;
            el.skewX = 8;
            const t = defaultTransparency();
            t.angle = 35;
            el.transparency = t;
            for (const pct of [-150, -20, 0, 25, 50, 100, 230]) {
                const p = transparencyPointAt(el, pct);
                expect(transparencyPercentAt(el, t, p)).toBeCloseTo(pct, 1);
            }
            // 本地 30° 方向上的两点转到世界坐标后，angleForDrag(..., el) 还原出 30° 而非旋转后的世界角
            const rad = 30 * Math.PI / 180;
            const a = elementLocalToWorld(el, 60, 40);
            const b = elementLocalToWorld(el, 60 + Math.sin(rad) * 80, 40 - Math.cos(rad) * 80);
            expect(angleForDrag(a, b, false, el)).toBeCloseTo(30, 1);
            const c = elementLocalToWorld(el, 60 + Math.sin(rad) * 80, 40 - Math.cos(rad) * 80 + 2);
            expect(angleForDrag(a, c, true, el) % 15).toBe(0);
        }
    });

    it('angle 手柄 Shift 吸附 15°，center/radius 手柄更新椭圆中心与扩散范围', () => {
        const el = makeEl(200, 100);
        el.rotation = 30;
        el.transparency = { ...defaultTransparency(), mode: 'radial' };
        // 从本地中心沿本地 7° 方向取世界点：不吸附角度接近 7°，吸附后为 15° 的倍数
        const rad7 = 7 * Math.PI / 180;
        const p7 = elementLocalToWorld(el, el.w / 2 + Math.sin(rad7) * 50, el.h / 2 - Math.cos(rad7) * 50);
        applyGuideToTransparency(el, 'angle', p7, false);
        expect(el.transparency.angle).toBeCloseTo(7, 0);
        applyGuideToTransparency(el, 'angle', p7, true);
        expect(el.transparency.angle % 15).toBe(0);

        applyGuideToTransparency(el, 'center', elementLocalToWorld(el, el.w * 0.25, el.h * 0.75));
        expect(el.transparency.posX).toBeCloseTo(25, 1);
        expect(el.transparency.posY).toBeCloseTo(75, 1);

        el.transparency.start = 10;
        el.transparency.end = 50;
        // 把终点设为本地 (100% 中心 + 径向距离 radialRadiusPx*0.5) 位置 → end ≈ 50
        const pt = radialRadiusPointAt(el, el.transparency, 50);
        applyGuideToTransparency(el, 'radius', pt);
        expect(el.transparency.end).toBeCloseTo(50, 1);
        // 中心拖出界会限制在 0..100
        applyGuideToTransparency(el, 'center', elementLocalToWorld(el, -500, 9999));
        expect(el.transparency.posX).toBe(0);
        expect(el.transparency.posY).toBe(100);
    });

    it('图片支持透明蒙版且各导出链路不再覆盖原渐变', () => {
        const img = buildElement('image', 0, 0);
        expect(supportsTransparency(img)).toBe(true);
        img.transparency = { ...defaultTransparency(), mode: 'radial' };
        expect(transparencyMaskCSS(img)).toContain('radial-gradient');

        const render = read('../src/render.ts');
        expect(render).toContain('transparencyMaskCSS(el)');
        expect(render).not.toContain('visualFill(el)');
        const exporter = read('../src/exporter.ts');
        expect(exporter).toContain('transparencyMaskStops(t, \'#ffffff\')');
        expect(exporter).not.toContain('visualFill(');
        const vector = read('../src/vector-export.ts');
        expect(vector).not.toContain('visualFill(');
        expect(vector).toContain('mask-type:alpha');
        expect(vector).toContain('userSpaceOnUse');
    });

    it('interaction 接入 3px 死区、轻点默认透明、Shift 角度吸附与正确提示文案', () => {
        const it = read('../src/interaction.ts');
        expect(it).toContain('线条暂不支持透明渐变');
        expect(it).not.toContain('文字、线条与图片暂不支持透明渐变');
        expect(it).toContain('distPx < 3');
        expect(it).toContain('hadTransparency');
        expect(it).toContain("it.handle === 'angle' && e.shiftKey");
    });

    it('面板提供反相、椭圆中心与起止不透明度控件，并支持多选同步', () => {
        const html = read('../index.html');
        for (const id of ['btnTransparencyInvert', 'transparencyPosX', 'transparencyPosY',
            'transparencyStartAlpha', 'transparencyEndAlpha', 'transparencyStartAlphaRange', 'transparencyEndAlphaRange']) {
            expect(html).toContain(`id="${id}"`);
        }
        expect(html).toContain('data-act="invertTransparency"');
        const panel = read('../src/panel.ts');
        expect(panel).toContain('selectedEls().filter(supportsTransparency)');
        expect(panel).toContain('invertSelectedTransparency');
        const actions = read('../src/actions.ts');
        expect(actions).toContain('invertTransparency: () => invertSelectedTransparency()');
        expect(actions).toContain("updateTransparency('startAlpha')");
        expect(actions).toContain("updateTransparency('endAlpha')");
        expect(actions).toContain("updateTransparency('posX')");
    });
});
