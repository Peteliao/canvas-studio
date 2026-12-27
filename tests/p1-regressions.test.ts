import { describe, expect, it } from 'vitest';
import '../src/state';
import { VECTOR_TEMPLATES, vectorTemplateSvg } from '../src/template-core';
import { makeEl } from './element-fixture';
import { rekeyLightClones, makeFill, validateProject, buildElement } from '../src/model';
import { collectProjectTexts, replaceProjectTextInModel } from '../src/text-inventory';
import { state } from '../src/state';
import { VERSION } from '../src/constants';
import { createZip, readZip, crc32 } from '../src/zip';
import type { CanvasElement, DocumentPage, Model } from '../src/types';

describe('ISS-06：多模板内联 SVG ID 唯一性', () => {
    it('连续渲染多个含光效模板时渐变与滤镜 ID 无重复', () => {
        const withLight = VECTOR_TEMPLATES.find(t => t.elements.some(s => s.type === 'light'));
        expect(withLight).toBeDefined();
        const svgs = [0, 1, 2, 3].map(i => vectorTemplateSvg(withLight!, i % 3));
        const combined = svgs.join('\n');
        const ids = [...combined.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]);
        expect(ids.length).toBeGreaterThan(3);
        expect(new Set(ids).size).toBe(ids.length);
    });
});

describe('ISS-08：多页面复制光组隔离与文字清单覆盖', () => {
    it('rekeyLightClones 为复制页面生成独立光组 ID 并重映射 bindId', () => {
        const bound = makeEl('el_rim', 'rect', 0, 0, 100, 100);
        const light = makeEl('el_light', 'rect', 0, 0, 100, 100);
        light.light = { kind: 'rim', role: 'rim', mood: 'sun', intensity: 100, feather: 60, gain: 1, groupId: 'lg_old', bindId: 'el_rim' };
        const sources = [bound, light];
        const clones = JSON.parse(JSON.stringify(sources)) as CanvasElement[];
        const idMap = new Map([['el_rim', 'el_rim_copy'], ['el_light', 'el_light_copy']]);
        clones.forEach(el => { el.id = idMap.get(el.id)!; });
        rekeyLightClones(clones, sources, idMap);
        expect(clones[1].light?.groupId).not.toBe('lg_old');
        expect(clones[1].light?.bindId).toBe('el_rim_copy');
        expect(clones[1].light?.origin).toBeUndefined();
    });

    it('文字清单、查找替换覆盖其他页面并标注页名', () => {
        const canvas = { w: 800, h: 600, background: makeFill({}), lockedRatio: false };
        const page1 = buildElement('text', 0, 0);
        page1.id = 'p1_t';
        page1.text!.runs = [{ text: '第一页 Hello', bold: false, italic: false, underline: false, color: '#000000' }];
        const page2 = buildElement('text', 0, 0);
        page2.id = 'p2_t';
        page2.text!.runs = [{ text: '第二页 Hello', bold: false, italic: false, underline: false, color: '#000000' }];
        const pages: DocumentPage[] = [
            { id: 'page_1', name: '正面', canvas, elements: [page1], guides: [] },
            { id: 'page_2', name: '背面', canvas, elements: [page2], guides: [] }
        ];
        const model: Model = { version: VERSION, name: '两页', canvas, elements: [page1], guides: [], pages, activePageId: 'page_1' };
        state.model = validateProject(model);
        const entries = collectProjectTexts();
        expect(entries.map(e => e.text)).toEqual(['第一页 Hello', '第二页 Hello']);
        expect(entries[1].source).toBe('页面');
        expect(entries[1].label).toContain('背面');
        const touched = replaceProjectTextInModel('Hello', 'World');
        expect(touched).toHaveLength(2);
        expect(state.model.elements[0].text!.runs[0].text).toBe('第一页 World');
        expect(state.model.pages![1].elements[0].text!.runs[0].text).toBe('第二页 World');
    });
});

describe('ISS-18：ZIP 完整性与防护', () => {
    it('CRC 被篡改时抛出明确错误', () => {
        const zip = createZip([{ name: 'project.json', data: new TextEncoder().encode('{}') }]);
        const dataStart = 30 + 'project.json'.length;
        zip[dataStart] ^= 0xff;
        expect(() => readZip(zip)).toThrow(/CRC/);
    });

    it('crc32 对相同内容稳定且对修改敏感', () => {
        const a = new Uint8Array([1, 2, 3, 4]);
        const b = new Uint8Array([1, 2, 3, 5]);
        expect(crc32(a)).toBe(crc32(a.slice()));
        expect(crc32(a)).not.toBe(crc32(b));
    });
});
