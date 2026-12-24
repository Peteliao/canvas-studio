import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/db', () => ({ loadSettings: () => ({}), saveSettings: vi.fn(), dbAvailable: false }));

import { state } from '../src/state';
import { buildElement, makeFill, validateElement } from '../src/model';
import { normalizeStops } from '../src/utils';
import { gradientDefMarkup } from '../src/style';
import { angleForDrag, applyDragToTransparency, applyGuideToTransparency, supportsTransparency, transparencyMaskCSS, transparencyMaskStops, transparencyPointAt, transparencyStops } from '../src/transparency';
import type { CanvasElement } from '../src/types';

const read = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8');

function blackRect(): CanvasElement {
    const el = buildElement('rect', 0, 0);
    el.fill = makeFill({ mode: 'solid', color: '#000000', start: '#000000', end: '#000000' });
    el.transparency = { mode: 'linear', start: 0, end: 100, step: 25, angle: 90, posX: 50, posY: 50, startAlpha: 1, endAlpha: 0 };
    return el;
}

describe('透明渐变工具', () => {
    beforeEach(() => {
        state.model.elements = [];
        state.model.components = [];
    });

    it('对除线条外的形状、曲线、文字与图片生效', () => {
        expect(supportsTransparency(buildElement('rect', 0, 0))).toBe(true);
        expect(supportsTransparency(buildElement('curve', 0, 0))).toBe(true);
        expect(supportsTransparency(buildElement('text', 0, 0))).toBe(true);
        expect(supportsTransparency(buildElement('line', 0, 0))).toBe(false);
        expect(supportsTransparency(buildElement('image', 0, 0))).toBe(true);
    });

    it('色标校验与复制都会保留逐色标 alpha', () => {
        const stops = normalizeStops([
            { color: '#000000', pos: 0, alpha: 1 },
            { color: '#ffffff', pos: 100, alpha: 0.25 }
        ])!;
        expect(stops[1].alpha).toBe(0.25);
        expect(JSON.parse(JSON.stringify(stops))[1].alpha).toBe(0.25);
    });

    it('透明色标保持平滑，步长只影响刻度/色标密度', () => {
        const fine = transparencyStops({ mode: 'linear', start: 0, end: 100, step: 25, angle: 90, posX: 50, posY: 50 });
        const coarse = transparencyStops({ mode: 'linear', start: 0, end: 100, step: 50, angle: 90, posX: 50, posY: 50 });
        expect(fine.map(s => s.pos)).toEqual([0, 25, 50, 75, 100]);
        expect(fine.map(s => s.alpha)).toEqual([1, 0.75, 0.5, 0.25, 0]);
        expect(coarse.map(s => s.pos)).toEqual([0, 50, 100]);
        expect(coarse.map(s => s.alpha)).toEqual([1, 0.5, 0]);
    });

    it('拖拽从按下点开始实色、在释放点结束透明', () => {
        const el = blackRect();
        const from = transparencyPointAt(el, 30);
        const to = transparencyPointAt(el, 80);
        applyDragToTransparency(el, from, to);
        expect(el.transparency!.start).toBeCloseTo(30, 1);
        expect(el.transparency!.end).toBeCloseTo(80, 1);
        expect(el.transparency!.start).toBeGreaterThan(0);
        expect(el.transparency!.end).toBeLessThan(100);
    });

    it('反向拖拽时起止点交换但方向保持一致', () => {
        const el = blackRect();
        const from = transparencyPointAt(el, 80);
        const to = transparencyPointAt(el, 30);
        applyDragToTransparency(el, from, to);
        expect(el.transparency!.start).toBeCloseTo(20, 1);
        expect(el.transparency!.end).toBeCloseTo(70, 1);
        expect(el.transparency!.angle).toBe(270);
    });

    it('端点可以移动到物件范围之外且蒙版色标裁剪插值到 [0,100]', () => {
        const el = blackRect();
        applyGuideToTransparency(el, 'start', transparencyPointAt(el, -40));
        applyGuideToTransparency(el, 'end', transparencyPointAt(el, 140));
        expect(el.transparency!.start).toBeLessThan(0);
        expect(el.transparency!.end).toBeGreaterThan(100);
        const stops = transparencyMaskStops(el.transparency!);
        expect(stops[0].pos).toBe(0);
        expect(stops[stops.length - 1].pos).toBe(100);
        expect(stops.every(s => s.pos >= 0 && s.pos <= 100)).toBe(true);
        expect(transparencyMaskCSS(el)).not.toContain('-40%');
    });

    it('文字通过遮罩支持透明渐变', () => {
        const transparency = read('../src/transparency.ts');
        const render = read('../src/render.ts');
        const exporter = read('../src/exporter.ts');
        const vector = read('../src/vector-export.ts');
        expect(transparency).toContain('export function transparencyMaskCSS');
        expect(render).toContain('transparencyMaskCSS(el)');
        expect(exporter).toContain('textPaintStyle(');
        expect(vector).toContain('mask-type:alpha');
    });

    it('拖动导线端点只改变自身，步长手柄只改变步长', () => {
        const el = blackRect();
        applyGuideToTransparency(el, 'start', transparencyPointAt(el, 25));
        expect(el.transparency!.start).toBeCloseTo(25, 1);
        expect(el.transparency!.end).toBe(100);
        expect(el.transparency!.step).toBe(25);
        applyGuideToTransparency(el, 'end', transparencyPointAt(el, 75));
        expect(el.transparency!.start).toBeCloseTo(25, 1);
        expect(el.transparency!.end).toBeCloseTo(75, 1);
        applyGuideToTransparency(el, 'step', transparencyPointAt(el, 45));
        expect(el.transparency!.step).toBe(20);
        expect(el.transparency!.start).toBeCloseTo(25, 1);
        expect(el.transparency!.end).toBeCloseTo(75, 1);
    });

    it('蒙版色标生成 CSS / Canvas / SVG 可用的透明度渐变', () => {
        const el = blackRect();
        const t = el.transparency!;
        const stops = transparencyMaskStops(t);
        expect(stops.every(s => s.color === '#000000')).toBe(true);
        expect(stops[0].alpha).toBe(1);
        expect(stops[stops.length - 1].alpha).toBe(0);
        expect(transparencyMaskCSS(el)).toContain('rgba(0, 0, 0, 0)');
        expect(gradientDefMarkup('tg', t.mode, t.angle, t.posX, t.posY, stops))
            .toContain('stop-opacity="0"');
    });

    it('项目存档往返保留透明导线设置', () => {
        const el = blackRect();
        const round = validateElement(JSON.parse(JSON.stringify(el)));
        expect(round.transparency).toEqual(el.transparency);
        expect(validateElement(buildElement('rect', 0, 0)).transparency).toBeNull();
    });

    it('拖拽方向映射为 CSS 渐变角度，Shift 按 15 度吸附', () => {
        expect(angleForDrag({ x: 0, y: 0 }, { x: 100, y: 0 })).toBe(90);
        expect(angleForDrag({ x: 0, y: 0 }, { x: 0, y: -100 })).toBe(0);
        expect(angleForDrag({ x: 0, y: 0 }, { x: -100, y: 0 })).toBe(270);
        expect(angleForDrag({ x: 0, y: 0 }, { x: 20, y: -20 }, true) % 15).toBe(0);
    });

    it('工具按钮、导线图层、快捷键与检查器均已接入', () => {
        const html = read('../index.html');
        const types = read('../src/types.ts');
        const shortcuts = read('../src/shortcuts.ts');
        const actions = read('../src/actions.ts');
        const transparency = read('../src/transparency.ts');
        expect(types).toContain("'transparency'");
        expect(html).toContain('id="railTransparency"');
        expect(html).toContain('data-act="setTool" data-arg="transparency"');
        expect(html).toContain('id="transparencyLayer"');
        expect(html).toContain('id="transparencyStart"');
        expect(html).toContain('id="transparencyStep"');
        expect(html).toContain('id="transparencyStepRange"');
        expect(html).toContain('id="transparencyStart" min="-200" max="300"');
        expect(shortcuts).toContain("setTool('transparency')");
        expect(actions).toContain("clearTransparency:");
        expect(transparency).toContain("'data-handle': 'step'");
        expect(transparency).toContain("'data-act': 'clearTransparency'");
        expect(transparency).toContain('const angleGap = 18 / state.zoom');
        expect(transparency).toContain('const stepGap = 13 / state.zoom');
    });
});
