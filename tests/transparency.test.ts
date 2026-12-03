import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/db', () => ({ loadSettings: () => ({}), saveSettings: vi.fn(), dbAvailable: false }));

import { state } from '../src/state';
import { buildElement, makeFill, validateElement } from '../src/model';
import { normalizeStops } from '../src/utils';
import { fillToCSS, gradientDefMarkup } from '../src/style';
import { angleForDrag, supportsTransparency, transparencyStops, visualFill } from '../src/transparency';
import type { CanvasElement } from '../src/types';

const read = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8');

function blackRect(): CanvasElement {
    const el = buildElement('rect', 0, 0);
    el.fill = makeFill({ mode: 'solid', color: '#000000', start: '#000000', end: '#000000' });
    el.transparency = { mode: 'linear', start: 0, end: 100, step: 25, angle: 90, posX: 50, posY: 50 };
    return el;
}

describe('透明渐变工具', () => {
    beforeEach(() => {
        state.model.elements = [];
        state.model.components = [];
    });

    it('仅对有可渐变填充的对象生效', () => {
        expect(supportsTransparency(buildElement('rect', 0, 0))).toBe(true);
        expect(supportsTransparency(buildElement('curve', 0, 0))).toBe(true);
        expect(supportsTransparency(buildElement('text', 0, 0))).toBe(false);
        expect(supportsTransparency(buildElement('line', 0, 0))).toBe(false);
        expect(supportsTransparency(buildElement('image', 0, 0))).toBe(false);
    });

    it('色标校验与复制都会保留逐色标 alpha', () => {
        const stops = normalizeStops([
            { color: '#000000', pos: 0, alpha: 1 },
            { color: '#ffffff', pos: 100, alpha: 0.25 }
        ])!;
        expect(stops[1].alpha).toBe(0.25);
        expect(JSON.parse(JSON.stringify(stops))[1].alpha).toBe(0.25);
    });

    it('按导线步长生成从实到透的色标', () => {
        const stops = transparencyStops({ mode: 'linear', start: 0, end: 100, step: 25, angle: 90, posX: 50, posY: 50 });
        expect(stops.map(s => s.pos)).toEqual([0, 25, 50, 75, 100]);
        expect(stops.map(s => s.alpha)).toEqual([1, 0.75, 0.5, 0.25, 0]);
    });

    it('黑色实心物件合成出 CSS / Canvas / SVG 可用的透明渐变', () => {
        const el = blackRect();
        const f = visualFill(el);
        expect(f.mode).toBe('linear');
        expect(f.stops.map(s => s.color)).toEqual(['#000000', '#000000', '#000000', '#000000', '#000000']);
        expect(fillToCSS(f)).toContain('rgba(0, 0, 0, 0)');
        expect(gradientDefMarkup('tg', f.mode, f.angle, f.posX, f.posY, f.stops))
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
        expect(types).toContain("'transparency'");
        expect(html).toContain('id="railTransparency"');
        expect(html).toContain('data-act="setTool" data-arg="transparency"');
        expect(html).toContain('id="transparencyLayer"');
        expect(html).toContain('id="transparencyStart"');
        expect(html).toContain('id="transparencyStep"');
        expect(shortcuts).toContain("setTool('transparency')");
        expect(actions).toContain("clearTransparency:");
    });
});
