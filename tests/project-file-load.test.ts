import '../src/state';
import { describe, expect, it } from 'vitest';
import { VERSION } from '../src/constants';
import { buildElement, makeFill } from '../src/model';
import { buildProjectPackage, parseProjectBytes } from '../src/project-package';
import type { Model } from '../src/types';

const DATA_URL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

function sampleModel(): Model {
    const el = buildElement('image', 10, 20);
    el.image = { assetId: 'img_a', originalAssetId: 'img_a', crop: null };
    const text = buildElement('text', 40, 60);
    return {
        version: VERSION,
        name: '测试项目',
        canvas: { w: 1080, h: 1920, background: makeFill({ mode: 'solid', color: '#ffffff' }), lockedRatio: false },
        elements: [el, text],
        guides: []
    };
}

let n = 0;
const createId = (): string => `img_remap_${++n}`;

describe('载入 .canvas 项目文件', () => {
    it('还原「保存项目」导出的 JSON 文件（元素 + 内联资源）', () => {
        const model = sampleModel();
        const payload = {
            version: VERSION,
            name: model.name,
            canvas: model.canvas,
            elements: model.elements,
            guides: model.guides,
            components: undefined,
            assets: { img_a: DATA_URL }
        };
        const bytes = new TextEncoder().encode(JSON.stringify(payload));
        const imported = parseProjectBytes(bytes, createId);
        expect(imported.name).toBe('测试项目');
        expect(imported.elements).toHaveLength(2);
        expect(imported.elements[1].type).toBe('text');
        const assetId = imported.elements[0].image!.assetId;
        expect(assetId).not.toBe('img_a');
        expect(imported.assets?.[assetId]).toBe(DATA_URL);
    });

    it('同一文件中的 zip 项目包仍按项目包读取', () => {
        const zip = buildProjectPackage(sampleModel(), { img_a: DATA_URL }, '测试项目');
        const imported = parseProjectBytes(zip, createId);
        expect(imported.name).toBe('测试项目');
        expect(imported.elements[0].image!.assetId).toBe('img_a');
        expect(imported.assets?.img_a).toBe(DATA_URL);
    });
});
