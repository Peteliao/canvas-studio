import { describe, expect, it } from 'vitest';
import { state } from '../src/state';
import { buildElement, makeFill, snapshotJSON, validateProject } from '../src/model';
import { mergeSharedIntoActive, syncActivePageToModel, syncSharedFromActive } from '../src/page-model';
import { VERSION } from '../src/constants';
import type { Model } from '../src/types';

function twoPageModel(): Model {
    const canvas = { w: 800, h: 600, background: makeFill({}), lockedRatio: false };
    const inside = buildElement('rect', 100, 100); inside.id = 'inside_1';
    const outside = buildElement('triangle', 900, 100); outside.id = 'outside_shared'; outside.w = 80; outside.h = 80;
    const page2El = buildElement('circle', 50, 50); page2El.id = 'page2_only';
    return {
        version: VERSION, name: '共享层', canvas, elements: [inside, outside], guides: [],
        pages: [
            { id: 'p1', name: '页面 1', canvas, elements: [inside, outside], guides: [] },
            { id: 'p2', name: '页面 2', canvas, elements: [page2El], guides: [] }
        ],
        activePageId: 'p1'
    };
}

describe('画布外物件跨页共享', () => {
    it('校验载入时把画布外物件提取为共享层，并合并到当前页可操作列表', () => {
        const model = validateProject(twoPageModel());
        expect(model.sharedElements?.map(e => e.id)).toEqual(['outside_shared']);
        expect(model.elements.map(e => e.id)).toEqual(['inside_1', 'outside_shared']);
        expect(model.pages![0].elements.map(e => e.id)).toEqual(['inside_1']);
    });

    it('切页后共享物件依然可见，拖回画布内则转为当前页私有', () => {
        const model = validateProject(twoPageModel());
        syncSharedFromActive(model);
        // 模拟切到页面 2
        model.activePageId = 'p2';
        model.canvas = { ...model.pages![1].canvas };
        model.elements = structuredClone(model.pages![1].elements);
        mergeSharedIntoActive(model);
        expect(model.elements.map(e => e.id)).toEqual(['page2_only', 'outside_shared']);

        // 把共享物件拖回画布内后提交，不再属于共享层
        model.elements.find(e => e.id === 'outside_shared')!.x = 200;
        syncSharedFromActive(model);
        expect(model.sharedElements).toEqual([]);
        expect(model.pages![1].elements.map(e => e.id)).toEqual(['page2_only', 'outside_shared']);
    });

    it('快照与导出同步保留共享物件', () => {
        state.model = validateProject(twoPageModel());
        const restored = validateProject(JSON.parse(snapshotJSON()));
        expect(restored.sharedElements?.map(e => e.id)).toEqual(['outside_shared']);
        expect(restored.elements.map(e => e.id)).toContain('outside_shared');

        syncActivePageToModel(restored);
        expect(restored.pages!.every(p => p.elements.some(e => e.id === 'outside_shared'))).toBe(true);
    });
});
