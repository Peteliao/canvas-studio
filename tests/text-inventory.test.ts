import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/db', () => ({ loadSettings: () => ({}), saveSettings: vi.fn(), dbAvailable: false }));

import { state } from '../src/state';
import { buildElement } from '../src/model';
import { collectProjectTexts, joinTextEntries } from '../src/text-inventory';
import type { CanvasElement } from '../src/types';

function textEl(id: string, name: string, text: string): CanvasElement {
    const el = buildElement('text', 0, 0);
    el.id = id;
    el.name = name;
    el.text!.runs = [{ text, bold: false, italic: false, underline: false, color: '' }];
    return el;
}

describe('项目文字汇总', () => {
    beforeEach(() => {
        state.model.elements = [];
        state.model.components = [];
    });

    it('按对象收集画布文字，跳过空文本，并补充未出现在画布上的组件模板文字', () => {
        const title = textEl('t1', '标题', '标题内容');
        const paragraph = textEl('t2', '说明', '第一行\n第二行');
        const empty = textEl('t3', '空文本', '   ');
        const shape = buildElement('rect', 0, 0);
        state.model.elements = [title, paragraph, empty, shape];
        state.model.components = [{
            id: 'cmp1', name: '卡片', elements: [
                title,
                textEl('cmp1_text', '组件说明', '组件文字')
            ]
        }];
        const entries = collectProjectTexts();
        expect(entries.map(e => e.text)).toEqual(['标题内容', '第一行\n第二行', '组件文字']);
        expect(entries.map(e => e.source)).toEqual(['画布', '画布', '组件']);
        expect(entries[2].label).toBe('卡片 / 组件说明');
        expect(joinTextEntries(entries)).toBe('标题内容\n第一行\n第二行\n组件文字');
    });

    it('按钮、模态窗口与复制入口都已接入', () => {
        const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
        const actions = readFileSync(new URL('../src/actions.ts', import.meta.url), 'utf8');
        const inventory = readFileSync(new URL('../src/text-inventory.ts', import.meta.url), 'utf8');
        expect(html).toContain('data-act="showTextInventory"');
        expect(html).toContain('id="textInventoryModal"');
        expect(html).toContain('data-act="copyAllProjectText"');
        expect(html).toContain('data-act="copySelectedProjectText"');
        expect(inventory).toContain("copy.dataset.act = 'copyTextItem'");
        expect(actions).toContain("showTextInventory: () => showTextInventory()");
        expect(actions).toContain("'textInventoryModal'");
    });
});
