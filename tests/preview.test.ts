import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const src = readFileSync(new URL('../src/interaction.ts', import.meta.url), 'utf8');

describe('画布预览模式', () => {
    it('预览时左键拖动画布进入平移', () => {
        expect(src).toMatch(/if \(state\.preview && !isChromeUI\(target\)\) \{[\s\S]{0,240}kind: 'pan'/);
    });

    it('预览时不再无条件拦截指针按下', () => {
        expect(src).not.toContain('function onPointerDown(e: PointerEvent): void {\n    if (state.preview) return;');
    });
});
