import { describe, expect, it } from 'vitest';
import '../src/state';
import { VERSION } from '../src/constants';
import { buildElement, makeFill, validateProject } from '../src/model';
import { buildProjectPackage, parseProjectBytes, readProjectPackage } from '../src/project-package';
import { collectUsedAssetIds } from '../src/project-assets';
import { projectContentSignature, remapProjectAssets } from '../src/project-binding';
import { allModelElements, sortedPageElements, syncActivePageToModel } from '../src/page-model';
import { assetExtension, decodeDataURL, encodeDataURL } from '../src/asset-core';
import { readZip } from '../src/zip';
import type { CanvasElement, DocumentPage, Model } from '../src/types';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const SVG_PLAIN = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg"><circle r="4"/></svg>');

function imageEl(id: string, assetId: string): CanvasElement {
    const el = buildElement('image', 10, 20);
    el.id = id;
    el.image = { assetId, originalAssetId: assetId, crop: null };
    return el;
}

function threePageModel(): Model {
    const canvas = (w: number, h: number) => ({ w, h, background: makeFill({ mode: 'solid', color: '#ffffff' }), lockedRatio: false });
    const pages: DocumentPage[] = [
        { id: 'page_1', name: '页面 1', canvas: canvas(600, 400), elements: [imageEl('el_p1', 'img_p1')], guides: [{ id: 'g_p1', angle: 0, x: 10, y: 0 }] },
        { id: 'page_2', name: '页面 2', canvas: canvas(1080, 1920), elements: [imageEl('el_p2', 'img_p2')], guides: [{ id: 'g_p2', angle: 90, x: 50, y: 0 }] },
        { id: 'page_3', name: '页面 3', canvas: canvas(800, 1000), elements: [imageEl('el_p3', 'img_p3')], guides: [] }
    ];
    return {
        version: VERSION, name: '三页项目', canvas: canvas(600, 400),
        elements: [imageEl('el_p1', 'img_p1')], guides: pages[0].guides,
        pages, activePageId: 'page_1'
    };
}

describe('多页面数据完整性（ISS-01）', () => {
    it('collectUsedAssetIds 覆盖全部页面与组件', () => {
        const model = threePageModel();
        expect(collectUsedAssetIds(model).sort()).toEqual(['img_p1', 'img_p2', 'img_p3']);
        expect(allModelElements(model).map(el => el.id)).toEqual(['el_p1', 'el_p2', 'el_p3']);
    });

    it('syncActivePageToModel 将当前页最新编辑回写 pages', () => {
        const model = threePageModel();
        model.activePageId = 'page_2';
        model.elements = [imageEl('el_p2_new', 'img_p2_new')];
        syncActivePageToModel(model);
        expect(model.pages?.[1].elements[0].id).toBe('el_p2_new');
        expect(model.pages?.[1].guides).toEqual(model.guides);
    });

    it('projectContentSignature 区分不同页面内容', () => {
        const a = threePageModel();
        const b = { ...threePageModel(), pages: threePageModel().pages!.map((p, i) => i === 2 ? { ...p, name: '改过的第三页' } : p) };
        expect(projectContentSignature(a)).not.toBe(projectContentSignature(b));
    });

    it('remapProjectAssets 重映射所有页面的资源 ID', () => {
        const model = threePageModel();
        model.assets = { img_p1: PNG, img_p2: PNG, img_p3: PNG };
        let n = 0;
        const remapped = remapProjectAssets(model, () => `new_${++n}`);
        expect(remapped.pages?.map(p => p.elements[0].image!.assetId).sort()).toEqual(['new_1', 'new_2', 'new_3']);
        expect(Object.keys(remapped.assets || {}).sort()).toEqual(['new_1', 'new_2', 'new_3']);
    });

    it('.cstudio / .zip 项目包往返完整恢复 3 页、画布尺寸、辅助线与图片', () => {
        const model = threePageModel();
        const assets: Record<string, string> = { img_p1: PNG, img_p2: PNG, img_p3: PNG };
        const zip = buildProjectPackage(model, assets, '三页项目');
        const files = readZip(zip);
        const manifest = JSON.parse(new TextDecoder().decode(files.get('project.json')!));
        expect(manifest.pages).toHaveLength(3);
        expect(manifest.assetIds.sort()).toEqual(['img_p1', 'img_p2', 'img_p3']);
        expect(files.has('assets/img_p2.png')).toBe(true);
        const pkg = readProjectPackage(zip);
        const loaded = validateProject(pkg.model);
        expect(loaded.pages?.map(p => p.canvas.w)).toEqual([600, 1080, 800]);
        expect(loaded.pages?.map(p => p.elements[0].id)).toEqual(['el_p1', 'el_p2', 'el_p3']);
        expect(loaded.pages?.[1].guides[0].id).toBe('g_p2');
        expect(Object.keys(pkg.assets).sort()).toEqual(['img_p1', 'img_p2', 'img_p3']);
    });

    it('.canvas JSON 往返完整恢复 3 页与内联资源', () => {
        const model = threePageModel();
        syncActivePageToModel(model);
        const payload = { ...model, assets: { img_p1: PNG, img_p2: PNG, img_p3: PNG } };
        const bytes = new TextEncoder().encode(JSON.stringify(payload));
        let n = 0;
        const imported = parseProjectBytes(bytes, () => `remap_${++n}`);
        const loaded = validateProject(imported);
        expect(loaded.pages?.map(p => p.canvas.h)).toEqual([400, 1920, 1000]);
        expect(loaded.pages?.map(p => p.elements[0].image!.assetId)).toEqual(['remap_1', 'remap_2', 'remap_3']);
        expect(loaded.assets?.remap_2).toBe(PNG);
    });

    it('sortedPageElements 按 zIndex 升序返回副本', () => {
        const model = threePageModel();
        const a = { ...imageEl('a', 'img_p1'), zIndex: 9 };
        const b = { ...imageEl('b', 'img_p2'), zIndex: 2 };
        const page = { ...model.pages![0], elements: [a, b] };
        expect(sortedPageElements(page).map(e => e.id)).toEqual(['b', 'a']);
        expect(page.elements.map(e => e.id)).toEqual(['a', 'b']);
    });
});

describe('模型与资产往返（ISS-03 / ISS-05）', () => {
    it('makeFill 保留椭圆径向渐变半径并经过快照往返', () => {
        const fill = makeFill({ mode: 'radial', radialSizeX: 120.5, radialSizeY: 72.25 });
        expect(fill.radialSizeX).toBe(120.5);
        expect(fill.radialSizeY).toBe(72.25);
        const model = threePageModel();
        model.elements[0].fill = fill;
        const reloaded = validateProject(JSON.parse(JSON.stringify(model)));
        expect(reloaded.elements[0].fill.radialSizeX).toBe(120.5);
        expect(reloaded.elements[0].fill.radialSizeY).toBe(72.25);
    });

    it('assetExtension 识别百分号编码 SVG data URL', () => {
        expect(assetExtension(SVG_PLAIN)).toBe('svg');
        expect(assetExtension(PNG)).toBe('png');
        expect(decodeDataURL(SVG_PLAIN).mime).toBe('image/svg+xml');
    });

    it('validateAssets 保留百分号编码 SVG 且项目包导出为 .svg', () => {
        const model = threePageModel();
        model.elements[0].image = { assetId: 'img_svg', originalAssetId: 'img_svg', crop: null };
        const assets = { img_svg: SVG_PLAIN };
        const loaded = validateProject({ ...model, assets });
        expect(loaded.assets?.img_svg).toBe(SVG_PLAIN);
        const zip = buildProjectPackage(model, assets, 'SVG 项目');
        const files = readZip(zip);
        expect(files.has('assets/img_svg.svg')).toBe(true);
        const pkg = readProjectPackage(zip);
        expect(decodeDataURL(pkg.assets.img_svg).mime).toBe('image/svg+xml');
        expect(new TextDecoder().decode(decodeDataURL(pkg.assets.img_svg).bytes)).toContain('<svg');
    });

    it('encodeDataURL 生成的 base64 SVG 同样正确识别扩展名', () => {
        const svg = encodeDataURL(new TextEncoder().encode('<svg/>'), 'image/svg+xml');
        expect(assetExtension(svg)).toBe('svg');
        expect(validateProject({ ...threePageModel(), assets: { img_svg: svg } }).assets?.img_svg).toBe(svg);
    });

    it('DATA_IMAGE_RE 兼容单引号、AVIF、x-icon 与大小写，且拒绝注入引号/尖括号', () => {
        const model = threePageModel();
        const apostropheSvg = "data:image/svg+xml;charset=utf-8," + encodeURIComponent("<svg a='1'/>").replace(/%27/g, "'");
        const loaded = validateProject({
            ...model,
            assets: {
                img_a1: apostropheSvg,
                img_avif: 'data:image/avif;base64,AAAA',
                img_ico: 'data:image/x-icon;base64,AA==',
                img_upper: 'data:image/SVG+XML;base64,PHN2Zy8+',
                bad1: 'data:image/svg+xml,<script>alert(1)</script>',
                bad2: 'data:image/svg+xml,foo"bar'
            }
        });
        expect(Object.keys(loaded.assets || {}).sort()).toEqual(['img_a1', 'img_avif', 'img_ico', 'img_upper']);
        expect(assetExtension('data:image/avif;base64,AAAA')).toBe('avif');
        expect(assetExtension('data:image/x-icon;base64,AA==')).toBe('ico');
    });
});
