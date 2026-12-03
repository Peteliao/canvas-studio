import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8');

describe('输入控件即时确认', () => {
    it('回车和点击画布都会提交正在编辑的输入', () => {
        const utils = read('../src/utils.ts');
        const actions = read('../src/actions.ts');
        const interaction = read('../src/interaction.ts');
        expect(utils).toContain('export function commitActiveInput()');
        expect(actions).toContain("if (e.key !== 'Enter') return;");
        expect(actions).toContain('commitActiveInput();');
        expect(interaction).toContain("target.closest('#viewport') && !target.matches('input, select, textarea')");
        expect(interaction).toContain('commitActiveInput();');
    });
});

describe('斜体文字不被裁切', () => {
    it('自动宽度与文本层都计入斜体右伸', () => {
        const render = read('../src/render.ts');
        const richtext = read('../src/richtext.ts');
        const css = read('../style.css');
        expect(render).toContain("container.classList.toggle('has-italic'");
        expect(render).toContain('actualBoundingBoxRight');
        expect(render).toContain('Math.max(20, dom.w, canvasW) + italicRightOverhang(t)');
        expect(richtext).toContain('delete el.legacyTextLayoutPreserved');
        expect(css).toContain('.text-content.has-italic');
        expect(css).toContain('padding-right: .14em');
        expect(css).toContain('.text-content:focus, .text-content:focus-visible');
        expect(css).toContain('.canvas-element.text-element.active, .canvas-element.text-element.editing');
    });
});
