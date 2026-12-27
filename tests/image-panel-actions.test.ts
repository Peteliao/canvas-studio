import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeEl, installFakeDom, resetFakeDom } from './fake-dom';

installFakeDom();

const { loadImageMock, toastMock, openCropModalMock, openQrModalMock, switchQrTabMock, qrLoadSelectedImageMock, syncElementMock } = vi.hoisted(() => ({
    loadImageMock: vi.fn(async () => ({ naturalWidth: 400, naturalHeight: 200, width: 400, height: 200 })),
    toastMock: vi.fn(),
    openCropModalMock: vi.fn(),
    openQrModalMock: vi.fn(),
    switchQrTabMock: vi.fn(),
    qrLoadSelectedImageMock: vi.fn(async () => {}),
    syncElementMock: vi.fn()
}));

vi.mock('../src/utils', async importOriginal => ({
    ...(await importOriginal<typeof import('../src/utils')>()),
    loadImage: loadImageMock,
    toast: toastMock
}));
vi.mock('../src/db', () => ({ loadSettings: () => ({}), saveSettings: vi.fn(), putAsset: vi.fn(async () => true) }));
vi.mock('../src/render', () => ({ renderAll: vi.fn(), syncElement: syncElementMock }));
vi.mock('../src/history', () => ({ commit: vi.fn(), scheduleCommit: vi.fn() }));
vi.mock('../src/view', () => ({ canvasCenterFor: () => ({ x: 0, y: 0 }) }));
vi.mock('../src/selection', () => ({ setSelection: vi.fn() }));
vi.mock('../src/interaction', () => ({ clientToWorld: (x: number, y: number) => ({ x, y }) }));
vi.mock('../src/imageimport', () => ({ decodeImageFile: vi.fn() }));
vi.mock('../src/svg-edit', () => ({ isSvgDataURL: () => false, svgUniformFill: () => null }));
vi.mock('../src/cropper', () => ({ openCropModal: openCropModalMock }));
vi.mock('../src/qr', () => ({ openQrModal: openQrModalMock, switchQrTab: switchQrTabMock, qrLoadSelectedImage: qrLoadSelectedImageMock }));

import { state } from '../src/state';
import { buildElement } from '../src/model';
import {
    imageOriginalRatio, openSelectedImageCrop, openSelectedImageQrScan, restoreSelectedImageRatio
} from '../src/image';

beforeEach(() => {
    vi.clearAllMocks();
    resetFakeDom(['geoH']);
    state.model.elements = [];
    state.selection = [];
    state.assets = { orig: 'data:image/png;base64,ORIG', current: 'data:image/png;base64,CUR' };
    loadImageMock.mockResolvedValue({ naturalWidth: 400, naturalHeight: 200, width: 400, height: 200 } as HTMLImageElement);
});

describe('图片卡片快捷操作', () => {
    it('imageOriginalRatio 区分原图比例与裁剪区域比例', () => {
        const img = buildElement('image', 0, 0);
        img.image = { assetId: 'current', originalAssetId: 'orig', crop: null };
        expect(imageOriginalRatio(img.image, 400, 200)).toBe(2);
        img.image.crop = { x: 0, y: 0, w: 120, h: 120 };
        expect(imageOriginalRatio(img.image, 400, 200)).toBe(1);
    });

    it('恢复原图比例保持当前宽度并按比例调整高度与 geoH 回填', async () => {
        const img = buildElement('image', 0, 0);
        img.image = { assetId: 'current', originalAssetId: 'orig', crop: null };
        img.w = 160; img.h = 160;
        state.model.elements = [img]; state.selection = [img.id];
        await restoreSelectedImageRatio();
        expect(img.h).toBe(80);
        expect(fakeEl('geoH').value).toBe('80');
        expect(syncElementMock).toHaveBeenCalledWith(img.id);

        img.image.crop = { x: 0, y: 0, w: 100, h: 100 };
        await restoreSelectedImageRatio();
        expect(img.h).toBe(160);
    });

    it('裁剪按钮打开当前图片裁剪弹窗；识码按钮切到 scan 标签并载入当前图片', () => {
        const img = buildElement('image', 0, 0);
        img.image = { assetId: 'current', originalAssetId: 'orig', crop: null };
        state.model.elements = [img]; state.selection = [img.id];

        openSelectedImageCrop();
        expect(openCropModalMock).toHaveBeenCalledWith(img.id);

        openSelectedImageQrScan();
        expect(openQrModalMock).toHaveBeenCalledTimes(1);
        expect(openQrModalMock).toHaveBeenCalledWith({ initialTab: 'scan' });
        expect(qrLoadSelectedImageMock).toHaveBeenCalledTimes(1);
        expect(openQrModalMock.mock.invocationCallOrder[0]).toBeLessThan(qrLoadSelectedImageMock.mock.invocationCallOrder[0]);
    });
});
