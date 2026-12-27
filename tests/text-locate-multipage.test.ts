import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeEl, installFakeDom, resetFakeDom } from './fake-dom';

installFakeDom();

vi.mock('../src/pages', () => ({
    switchPageById: (pageId: string) => {
        const target = state.model.pages?.find(p => p.id === pageId);
        if (!target) return false;
        // 将目标页切为当前页以模拟 pages.ts 的同步切换行为
        state.model.activePageId = target.id;
        state.model.canvas = JSON.parse(JSON.stringify(target.canvas));
        state.model.elements = JSON.parse(JSON.stringify(target.elements));
        state.model.guides = JSON.parse(JSON.stringify(target.guides));
        return true;
    }
}));

import { state } from '../src/state';
import { buildElement, makeFill, validateProject } from '../src/model';
import { VERSION } from '../src/constants';
import { renderTextInventory, textEntryElement } from '../src/text-inventory';
import type { Model } from '../src/types';

function buildTwoPageModel(): void {
    const canvas = { w: 800, h: 600, background: makeFill({}), lockedRatio: false };
    const t1 = buildElement('text', 10, 10);
    t1.id = 'text_p1';
    t1.text!.runs = [{ text: '首页文字', bold: false, italic: false, underline: false, color: '#000000' }];
    const t2 = buildElement('text', 200, 120);
    t2.id = 'text_p2';
    t2.text!.runs = [{ text: '次页文字', bold: false, italic: false, underline: false, color: '#000000' }];
    const model: Model = {
        version: VERSION, name: '跨页定位', canvas, elements: [t1], guides: [],
        pages: [
            { id: 'page_a', name: '正面', canvas, elements: [t1], guides: [] },
            { id: 'page_b', name: '背面', canvas, elements: [t2], guides: [] }
        ],
        activePageId: 'page_a'
    };
    state.model = validateProject(model);
}

describe('文字清单跨页定位（NEW-02）', () => {
    beforeEach(() => {
        resetFakeDom(['textInventoryList', 'textInventoryCount', 'textInventorySearch']);
        fakeEl('textInventorySearch').value = '';
        buildTwoPageModel();
    });

    it('非当前页条目定位时先切换至目标页，再返回目标页上的文字元素', async () => {
        renderTextInventory();
        expect(state.model.activePageId).toBe('page_a');
        // textInventoryList 子行顺序与 entries 一致：第 0 条为首页，第 1 条为次页
        const list = fakeEl('textInventoryList');
        expect(list.children.length).toBe(2);
        const locateBtn = list.children[1].querySelectorAll('button')[0];
        const el = await textEntryElement(Number(locateBtn.dataset.arg));
        expect(el?.id).toBe('text_p2');
        expect(state.model.activePageId).toBe('page_b');
        expect(state.model.elements[0].id).toBe('text_p2');
    });
});
