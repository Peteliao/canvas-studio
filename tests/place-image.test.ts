import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { state } from '../src/state';
import { buildElement } from '../src/model';
import { maskOutline } from '../src/clip-mask';
import { canvasImageSources } from '../src/image-picker';
import { curveImageOn } from '../src/hit-test';

vi.mock('../src/db', () => ({ loadSettings: () => ({}), putAsset: vi.fn().mockResolvedValue(true) }));
vi.mock('../src/render', () => ({ syncElement: vi.fn(), renderAll: vi.fn() }));
vi.mock('../src/history', () => ({ commit: vi.fn() }));
vi.mock('../src/cropper', () => ({ closeModal: vi.fn() }));
vi.mock('../src/utils', async importOriginal => ({
    ...await importOriginal<typeof import('../src/utils')>(),
    loadImage: vi.fn().mockResolvedValue({}),
    readFileAsDataURL: vi.fn().mockResolvedValue('data:image/png;base64,AA=='),
    toast: vi.fn()
}));

function closedCurve(): ReturnType<typeof buildElement> {
    const el = buildElement('curve', 10, 20);
    el.w = 200; el.h = 150;
    el.curve = {
        nodes: [
            { x: 0, y: 0, ix: 0, iy: 0, ox: 0.3, oy: 0, t: 'smooth' },
            { x: 1, y: 0, ix: 0.7, iy: 0, ox: 1, oy: 0.3, t: 'smooth' },
            { x: 1, y: 1, ix: 1, iy: 0.7, ox: 0.7, oy: 1, t: 'smooth' },
            { x: 0, y: 1, ix: 0.3, iy: 1, ox: 0, oy: 0.7, t: 'smooth' }
        ],
        closed: true, filled: true, strokeOn: true
    };
    return el;
}

beforeEach(() => {
    vi.clearAllMocks();
    state.model.elements = [];
    state.assets = {};
    state.selection = [];
});

describe('闭合路径置入图片：几何与命中', () => {
    it('闭合曲线可作剪切蒙版轮廓，输出采样点集而非矩形四点', () => {
        const curve = closedCurve();
        const pts = maskOutline(curve);
        expect(pts.length).toBe(4 * 16);
        // 贝塞尔圆角应产生曲线点，而非仅矩形四角
        expect(pts.some(p => p.x > 0 && p.x < 200 && p.y === 0)).toBe(true);
    });

    it('开放曲线不产生蒙版轮廓点集', () => {
        const curve = closedCurve();
        curve.curve!.closed = false;
        expect(maskOutline(curve).length).toBe(4); // 回退矩形
    });

    it('curveImageOn 仅在闭合且已设置图片资源时返回资源', () => {
        const curve = closedCurve();
        expect(curveImageOn(curve)).toBeNull();
        curve.image = { assetId: 'a1', originalAssetId: 'a1', crop: null };
        expect(curveImageOn(curve)).toBeNull();
        state.assets = { a1: 'data:image/png;base64,AA==' };
        expect(curveImageOn(curve)).toBe('data:image/png;base64,AA==');
        curve.curve!.closed = false;
        expect(curveImageOn(curve)).toBeNull();
    });
});

describe('画布已有图片来源', () => {
    it('按 assetId 去重收集画布上已放置的图片，忽略无资源的项', () => {
        const img1 = buildElement('image', 0, 0);
        img1.name = '背景图'; img1.image = { assetId: 'a1', originalAssetId: 'a1', crop: null };
        const img2 = buildElement('image', 0, 0);
        img2.name = '重复引用'; img2.image = { assetId: 'a1', originalAssetId: 'a1', crop: null };
        const shape = buildElement('rect', 0, 0);
        shape.name = '填充图'; shape.image = { assetId: 'a2', originalAssetId: 'a2', crop: null };
        const missing = buildElement('image', 0, 0);
        missing.image = { assetId: 'gone', originalAssetId: 'gone', crop: null };
        state.model.elements = [img1, img2, shape, missing];
        state.assets = { a1: 'data:image/png;base64,AA==', a2: 'data:image/png;base64,BB==' };
        const sources = canvasImageSources();
        expect(sources.map(s => s.assetId)).toEqual(['a1', 'a2']);
        expect(sources[0].name).toBe('背景图');
        expect(sources[1].name).toBe('填充图');
    });
});

describe('双击置入图片与全链路渲染接线', () => {
    it('双击闭合路径走图片选择，已置入图片的图片元素仍走裁剪', () => {
        const src = readFileSync(new URL('../src/interaction.ts', import.meta.url), 'utf8');
        expect(src).toContain("import { openPlaceImageModal } from './image-picker';");
        expect(src).toContain('if (el.curve?.closed) {');
        expect(src).toContain("else openPlaceImageModal(el.id, 'fill');");
        expect(src).toContain('else if (el.image) openCropModal(el.id);');
    });

    it('DOM / PNG / SVG 三条渲染链路均按闭合路径裁切置入图片', () => {
        const render = readFileSync(new URL('../src/render.ts', import.meta.url), 'utf8');
        const exporter = readFileSync(new URL('../src/exporter.ts', import.meta.url), 'utf8');
        const vector = readFileSync(new URL('../src/vector-export.ts', import.meta.url), 'utf8');
        expect(render).toContain('image.curve-image');
        expect(render).toContain('<clipPath id="${clipId}"');
        expect(exporter).toContain('ctx.clip(c.subpaths');
        expect(exporter).toContain('曲线图片渲染失败');
        expect(vector).toContain('<clipPath id="${cid}"');
        expect(vector).toContain('clip-path="url(#${cid})"');
    });

    it('置入弹窗同时提供画布已有图片、两种置入方式与本地文件入口', () => {
        const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
        expect(html).toContain('id="placeImageModal"');
        expect(html).toContain('id="placeImageGrid"');
        expect(html).toContain('data-place-mode="fill"');
        expect(html).toContain('data-place-mode="clip"');
        expect(html).toContain('id="placeImageFileInput"');
        const picker = readFileSync(new URL('../src/image-picker.ts', import.meta.url), 'utf8');
        expect(picker).toContain('export function canvasImageSources()');
        expect(picker).toContain('function applyImageClipMask(');
        expect(picker).toContain('img.clipId = curve.id;');
    });
});
