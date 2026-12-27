import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { closeModal, cropConfirm, handleCropFile, openCropModal } from '../src/cropper';
import { state } from '../src/state';
import { buildElement, validateElement } from '../src/model';
import { strokeOverlayMarkup } from '../src/style';
import { isSvgDataURL, upgradeEditableSvgs } from '../src/svg-edit';
import { toast } from '../src/utils';
import type { CanvasElement } from '../src/types';

vi.mock('../src/db', () => ({
    loadSettings: () => ({}),
    putAsset: vi.fn().mockResolvedValue(true)
}));
vi.mock('../src/render', () => ({ syncElement: vi.fn() }));
vi.mock('../src/history', () => ({ commit: vi.fn() }));
vi.mock('../src/utils', async importOriginal => ({
    ...await importOriginal<typeof import('../src/utils')>(),
    loadImage: vi.fn().mockResolvedValue({}),
    readFileAsDataURL: vi.fn().mockResolvedValue('data:image/png;base64,AA=='),
    toast: vi.fn()
}));

function element(id: string, type: CanvasElement['type']): CanvasElement {
    return {
        id, type, x: 0, y: 0, w: 100, h: 50, image: null,
        rotation: 0, skewX: 0, skewY: 0, pivotX: 0.5, pivotY: 0.5, zIndex: 1,
        locked: false, exportVisible: true, opacity: 1, borderRadius: 0, shapeParams: {},
        fill: { enabled: true, mode: 'solid', color: '#ffffff', start: '#ffffff', end: '#ffffff', stops: [], angle: 90, posX: 50, posY: 50, alpha: 1 },
        text: null, line: null, curve: null, maskAssetId: null,
        name: id, visible: true, groupId: null, linkId: null,
        stroke: { color: '#000000', width: 0, style: 'solid', align: 'center', gradient: null },
        shadow: { enabled: false, type: 'drop', color: '#000000', x: 0, y: 0, blur: 0, opacity: 1 },
        blendMode: 'normal', effectTint: null,
        componentId: null, componentInstanceId: null, componentSourceId: null
    };
}

function domNode(extra: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        style: { display: 'none' }, classList: { toggle: vi.fn(), remove: vi.fn() },
        setAttribute: vi.fn(), innerHTML: '',
        clientWidth: 400, clientHeight: 300, offsetWidth: 200, offsetHeight: 200,
        naturalWidth: 200, naturalHeight: 200, complete: true, onload: null, ...extra
    };
}

describe('image element defaults', () => {
    it('does not add a default background fill to image elements', () => {
        expect(buildElement('image', 0, 0).fill.enabled).toBe(false);
        expect(buildElement('rect', 0, 0).fill.enabled).toBe(true);
    });

    it('keeps editable SVG metadata and avoids rectangular stroke overlays', () => {
        const svg = buildElement('image', 0, 0);
        svg.svgEditable = true;
        svg.stroke.width = 8;
        expect(validateElement(svg).svgEditable).toBe(true);
        expect(strokeOverlayMarkup(svg, svg.w, svg.h)).toBe('');
        const bitmap = buildElement('image', 0, 0);
        bitmap.stroke.width = 8;
        expect(strokeOverlayMarkup(bitmap, 200, 150)).toContain('<rect');
    });

    it('recognizes only SVG image data URLs as editable vector sources', () => {
        expect(isSvgDataURL('data:image/svg+xml;base64,PHN2Zy8+')).toBe(true);
        expect(isSvgDataURL('data:image/png;base64,AA==')).toBe(false);
    });

    it('upgrades SVG images saved before vector editing was available', () => {
        const old = buildElement('image', 0, 0);
        old.image = { assetId: 'svg', originalAssetId: 'svg', crop: null };
        const bitmap = buildElement('image', 0, 0);
        bitmap.image = { assetId: 'png', originalAssetId: 'png', crop: null };
        upgradeEditableSvgs([old, bitmap], { svg: 'data:image/svg+xml;base64,PHN2Zy8+', png: 'data:image/png;base64,AA==' });
        expect(old.svgEditable).toBe(true);
        expect(bitmap.svgEditable).toBeUndefined();
    });
});

describe('shape image cropping', () => {
    let cropContext: { drawImage: ReturnType<typeof vi.fn>; imageSmoothingEnabled: boolean; imageSmoothingQuality: string };
    beforeEach(() => {
        vi.clearAllMocks();
        cropContext = { drawImage: vi.fn(), imageSmoothingEnabled: false, imageSmoothingQuality: 'low' };
        const nodes: Record<string, ReturnType<typeof domNode>> = {
            cropFileInput: domNode({ click: vi.fn() }),
            cropShade: domNode(), cropModal: domNode(), cropImg: domNode(),
            cropFrame: domNode(), cropShape: domNode(), cropStage: domNode()
        };
        vi.stubGlobal('document', {
            getElementById: (id: string) => nodes[id],
            createElement: () => ({
                width: 0, height: 0,
                getContext: () => cropContext,
                toDataURL: () => 'data:image/png;base64,AA=='
            })
        });
        const shape = element('shape', 'rect');
        const other = element('other', 'image');
        state.model.elements = [shape, other];
        state.assets = {};
        state.selection = [shape.id];
        state.projectId = 'project';
        state.interaction = null;
    });

    afterEach(() => {
        closeModal('cropModal');
        vi.unstubAllGlobals();
    });

    it('opens the crop modal for a double-clicked shape and keeps its target after selection changes', async () => {
        openCropModal('shape');
        expect(document.getElementById('cropFileInput')!.click).toHaveBeenCalledOnce();
        state.selection = ['other'];

        await handleCropFile({ files: [new File(['image'], 'photo.png', { type: 'image/png' })], value: 'photo.png' } as unknown as HTMLInputElement);

        expect(toast).not.toHaveBeenCalledWith('请先选中一张图片', 'error');
        expect(document.getElementById('cropModal')!.style.display).toBe('flex');
        await cropConfirm();
        expect(state.model.elements[0].image?.originalAssetId).toMatch(/^img_/);
        expect(state.model.elements[1].image).toBeNull();
        expect(cropContext.imageSmoothingEnabled).toBe(true);
        expect(cropContext.imageSmoothingQuality).toBe('high');
        expect(cropContext.drawImage).toHaveBeenCalledOnce();
    });
});
