import { describe, expect, it } from 'vitest';
import { addFakeElement, installFakeDom, resetFakeDom } from './fake-dom';
import { state } from '../src/state';

installFakeDom();
addFakeElement('canvasImagePickerModal');
addFakeElement('canvasImagePickerGrid');
const { openOcrCanvasImagePicker } = await import('../src/ocr');
const { qrLoadSelectedImage } = await import('../src/qr');

describe('画布图片选择弹窗（OCR / 二维码共用）', () => {
    it('列出当前画布全部图片元素与裁剪标记', () => {
        state.model.elements = [
            { id: 'img1', type: 'image', name: '海报', image: { assetId: 'a1', originalAssetId: 'a1', crop: null } },
            { id: 'img2', type: 'image', name: '发票', image: { assetId: 'a2', originalAssetId: 'a2', crop: { x: 0.1, y: 0.1, w: 0.8, h: 0.8 } } },
            { id: 'rect1', type: 'rect', name: '矩形' }
        ] as unknown as typeof state.model.elements;
        state.assets = { a1: 'data:image/png;base64,AAAA', a2: 'data:image/png;base64,BBBB' };
        openOcrCanvasImagePicker();
        const grid = document.getElementById('canvasImagePickerGrid')!;
        expect(grid.children.length).toBe(2);
        expect(grid.children[0].children[1].textContent).toContain('海报');
        expect(grid.children[1].children[1].textContent).toContain('发票');
        expect(grid.children[1].children[1].textContent).toContain('已裁剪');
        expect(document.getElementById('canvasImagePickerModal')!.style.display).toBe('flex');
    });

    it('二维码工具未选中图片时弹出画布图片列表而非报错', async () => {
        resetFakeDom(['canvasImagePickerModal', 'canvasImagePickerGrid']);
        state.model.elements = [
            { id: 'img1', type: 'image', name: '二维码图', image: { assetId: 'a1', originalAssetId: 'a1', crop: null } }
        ] as unknown as typeof state.model.elements;
        state.assets = { a1: 'data:image/png;base64,AAAA' };
        document.getElementById('canvasImagePickerModal')!.style.display = 'none';
        await qrLoadSelectedImage();
        const grid = document.getElementById('canvasImagePickerGrid')!;
        expect(grid.children.length).toBe(1);
        expect(grid.children[0].children[1].textContent).toContain('二维码图');
        expect(document.getElementById('canvasImagePickerModal')!.style.display).toBe('flex');
        state.model.elements = [];
        state.assets = {};
    });
});
