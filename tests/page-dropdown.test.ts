import { beforeEach, describe, expect, it } from 'vitest';
import { installFakeDom, resetFakeDom, fakeEl } from './fake-dom';
import { state } from '../src/state';
import { buildElement, makeFill, validateProject } from '../src/model';
import { VERSION } from '../src/constants';
import type { Model } from '../src/types';

installFakeDom();

describe('页面条改为下拉菜单', () => {
    beforeEach(() => {
        resetFakeDom(['pageStrip']);
        const canvas = { w: 800, h: 600, background: makeFill({}), lockedRatio: false };
        const pages = Array.from({ length: 7 }, (_, i) => ({
            id: `page_${i + 1}`, name: `页面 ${i + 1}`, canvas,
            elements: [buildElement('rect', 10, 10)], guides: []
        }));
        const model: Model = {
            version: VERSION, name: '多页', canvas, elements: pages[6].elements, guides: [],
            pages, activePageId: 'page_7'
        };
        state.model = validateProject(model);
    });

    it('只渲染一个当前页下拉触发器与可展开的页面菜单，默认收起', async () => {
        const { renderPageStrip, togglePageMenu } = await import('../src/pages');
        renderPageStrip();
        const strip = fakeEl('pageStrip');
        expect(strip.children.length).toBe(2);
        const wrap = strip.children[0];
        const trigger = wrap.children[0];
        const menu = wrap.children[1];
        expect(trigger.textContent).toContain('页面 7 · 共 7 页');
        expect(trigger.getAttribute('aria-expanded')).toBe('false');
        expect(menu.hidden).toBe(true);
        expect(menu.children.length).toBe(7);
        expect(menu.children[0].dataset.act).toBe('pageOp');
        expect(menu.children[0].dataset.arg).toBe('select:page_1');
        expect(menu.children[6].classList.contains('active')).toBe(true);
        const actions = strip.children[1];
        const buttons = actions.children.filter((c: { dataset?: Record<string, string> }) => c.dataset && c.dataset.act);
        const labels = buttons.map((c: { textContent: string; children: { textContent: string }[] }) => c.textContent || c.children[1]?.textContent || '');
        const delIdx = labels.indexOf('删除页面');
        expect(delIdx).toBeGreaterThanOrEqual(0);
        expect(labels[delIdx + 1]).toBe('导入');
        expect(labels[delIdx + 2]).toBe('导出');
        expect(labels[delIdx + 3]).toBe('打印');
        expect(buttons[delIdx + 1].dataset.act).toBe('addImage');
        expect(buttons[delIdx + 2].dataset.act).toBe('showExportModal');
        expect(buttons[delIdx + 3].dataset.act).toBe('showPrintModal');

        togglePageMenu();
        expect(menu.hidden).toBe(false);
        expect(trigger.getAttribute('aria-expanded')).toBe('true');
        togglePageMenu(false);
        expect(menu.hidden).toBe(true);
        expect(trigger.getAttribute('aria-expanded')).toBe('false');
    });
});
