import '../src/state';
import { describe, expect, it } from 'vitest';
import { VERSION } from '../src/constants';
import { buildElement, makeFill } from '../src/model';
import type { Model } from '../src/types';
import { encodeDataURL } from '../src/asset-core';
import { buildProjectPackage, readProjectPackage } from '../src/project-package';
import { readZip } from '../src/zip';

function sampleModel(): Model {
    const el = buildElement('image', 10, 20);
    el.image = { assetId: 'img_hash_1', originalAssetId: 'img_hash_1', crop: null };
    return {
        version: VERSION,
        name: '测试项目',
        canvas: { w: 800, h: 600, background: makeFill({ mode: 'solid', color: '#ffffff' }), lockedRatio: false },
        elements: [el],
        guides: []
    };
}

describe('自包含项目包', () => {
    it('结构 JSON 只保留资源 ID，二进制单独存放', () => {
        const dataURL = encodeDataURL(new Uint8Array([137, 80, 78, 71, 1, 2, 3]), 'image/png');
        const zip = buildProjectPackage(sampleModel(), { img_hash_1: dataURL }, '测试项目');
        const files = readZip(zip);
        const manifest = JSON.parse(new TextDecoder().decode(files.get('project.json')!));
        expect(manifest.format).toBe('canvas-studio-project');
        expect(manifest.assetIds).toEqual(['img_hash_1']);
        expect(manifest.assets).toBeUndefined();
        expect(files.has('assets/img_hash_1.png')).toBe(true);
        expect(Array.from(files.get('assets/img_hash_1.png') || [])).toEqual([137, 80, 78, 71, 1, 2, 3]);
    });

    it('读回项目包恢复模型与资源引用', () => {
        const dataURL = encodeDataURL(new Uint8Array([1, 2, 3, 4]), 'image/webp');
        const pkg = readProjectPackage(buildProjectPackage(sampleModel(), { img_hash_1: dataURL }, '测试项目'));
        expect(pkg.model.name).toBe('测试项目');
        expect(pkg.model.elements[0].image!.assetId).toBe('img_hash_1');
        expect(pkg.assets.img_hash_1).toBe(dataURL);
    });

    it('缺少资源时记录缺失 ID 而不是写入空二进制', () => {
        const zip = buildProjectPackage(sampleModel(), {}, '测试项目');
        const manifest = JSON.parse(new TextDecoder().decode(readZip(zip).get('project.json')!));
        expect(manifest.missingAssetIds).toEqual(['img_hash_1']);
    });
});
