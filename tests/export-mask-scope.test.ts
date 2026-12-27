import { describe, expect, it } from 'vitest';
import '../src/state';
import { installFakeDom } from './fake-dom';
import type { CanvasElement } from '../src/types';

installFakeDom();
const fakeDoc = (globalThis as unknown as { document: { createElement: (tag: string) => Record<string, unknown> } }).document;
const createElement = fakeDoc.createElement;
fakeDoc.createElement = (tag: string) => {
    const el = createElement(tag);
    if (tag === 'canvas') {
        el.getContext = () => ({
            fillRect: () => {}, clearRect: () => {}, save: () => {}, restore: () => {},
            scale: () => {}, translate: () => {}, rotate: () => {}, beginPath: () => {},
            measureText: (s: string) => ({ width: s.length * 10 })
        });
    }
    return el;
};
const { buildSVG } = await import('../src/vector-export');
const { buildElement, makeFill } = await import('../src/model');

const bounds = { x: 0, y: 0, w: 400, h: 400 };

function rect(id: string, color: string, clipId: string | null = null): CanvasElement {
    const el = buildElement('rect', 10, 20);
    el.id = id; el.clipId = clipId; el.zIndex = 1;
    el.fill = makeFill({ mode: 'solid', color });
    return el;
}

/** 验证导出只按传入元素集合计算隐藏遮罩与剪切轮廓（ISS-02） */
describe('导出蒙版集合按传入元素计算', () => {
    it('传入列表中的剪切蒙版不直接渲染，但为内容生成 clipPath', () => {
        const mask = rect('mask_a', '#abcdef');
        const content = rect('content_a', '#112233', 'mask_a');
        const svg = buildSVG({ bounds, elements: [mask, content], transparent: true });
        expect(svg).not.toContain('fill="#abcdef"');
        expect(svg).toContain('fill="#112233"');
        expect(svg).toContain('<clipPath id="cp1"');
    });

    it('另一页的同名遮罩不会误隐藏当前导出列表中的元素', () => {
        const svg = buildSVG({ bounds, elements: [rect('same_id', '#445566')], transparent: true });
        expect(svg).toContain('fill="#445566"');
    });
});
