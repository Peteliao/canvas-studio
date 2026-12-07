import '../src/state';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildElement, makeFill, makeStroke } from '../src/model';
import { clearElementFill, clearElementStroke, elementHasFill, elementHasStroke } from '../src/style-clear';

const src = readFileSync(new URL('../src/selectiontools.ts', import.meta.url), 'utf8');

describe('样式刷无到有覆盖', () => {
    it('菜单提供清除填充与清除描边', () => {
        expect(src).toContain("mode: 'clearFill'");
        expect(src).toContain("mode: 'clearStroke'");
        expect(src).toContain('clearElementStroke(target)');
        expect(src).toContain('clearElementFill(target)');
    });

    it('普通图形清除描边后宽度归零且不再有描边', () => {
        const el = buildElement('rect', 0, 0);
        el.stroke = makeStroke({ width: 6, color: '#ff0000' });
        expect(elementHasStroke(el)).toBe(true);
        clearElementStroke(el);
        expect(el.stroke.width).toBe(0);
        expect(el.stroke.gradient).toBeNull();
        expect(elementHasStroke(el)).toBe(false);
    });

    it('普通图形清除填充后不再参与填充', () => {
        const el = buildElement('rect', 0, 0);
        el.fill = makeFill({ enabled: true, color: '#ff0000' });
        expect(elementHasFill(el)).toBe(true);
        clearElementFill(el);
        expect(el.fill.enabled).toBe(false);
        expect(elementHasFill(el)).toBe(false);
    });

    it('线条与曲线按各自字段清除描边', () => {
        const line = buildElement('line', 0, 0);
        clearElementStroke(line);
        expect(line.line!.width).toBe(0);
        expect(elementHasStroke(line)).toBe(false);

        const curve = buildElement('curve', 0, 0);
        curve.curve!.strokeOn = true;
        clearElementStroke(curve);
        expect(curve.curve!.strokeOn).toBe(false);
        expect(elementHasStroke(curve)).toBe(false);
    });
});
