import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeElement, fakeEl, installFakeDom, resetFakeDom } from './fake-dom';
import type { CanvasElement, ElementType, GradientStop } from '../src/types';

installFakeDom();

const { syncElementMock, scheduleCommitMock, setToolMock, stopsRef } = vi.hoisted(() => ({
    syncElementMock: vi.fn(), scheduleCommitMock: vi.fn(), setToolMock: vi.fn(),
    stopsRef: { stops: [{ color: '#111111', pos: 0 }, { color: '#eeeeee', pos: 100 }] as GradientStop[] }
}));

vi.mock('../src/db', () => ({ loadSettings: () => ({}), saveSettings: vi.fn() }));
vi.mock('../src/history', () => ({ commit: vi.fn(), scheduleCommit: scheduleCommitMock, hasPendingCommit: () => false }));
vi.mock('../src/render', () => ({ syncElement: syncElementMock, renderAll: vi.fn() }));
vi.mock('../src/tools', () => ({ setTool: setToolMock }));
vi.mock('../src/view', () => ({ canvasCenterFor: () => ({ x: 0, y: 0 }) }));
vi.mock('../src/selection', () => ({ setSelection: vi.fn() }));
vi.mock('../src/measure', () => ({ drawMeasure: vi.fn() }));
vi.mock('../src/lighting', () => ({ applyLightColor: vi.fn(() => false) }));
vi.mock('../src/alignguide', () => ({ flashAlignHighlight: vi.fn(), hideAlignPreview: vi.fn(), showAlignPreview: vi.fn() }));
vi.mock('../src/bucket', () => ({ bucketSlotLabel: () => '填充', setBucketColor: vi.fn(), syncBucketSwatch: vi.fn() }));
vi.mock('../src/railstroke', () => ({ syncPaintStrokeWidth: vi.fn(), syncStrokeAlignControls: vi.fn(), endStrokeAlignPreview: vi.fn() }));
vi.mock('../src/panel', () => ({ showOnly: vi.fn(), updateUI: vi.fn(), updatePropPanel: vi.fn() }));
vi.mock('../src/interaction', () => ({ currentLineStyle: () => 'solid', currentWavyDash: () => 'solid' }));
vi.mock('../src/richtext', () => ({ applyInlineStyle: vi.fn(), startTextEdit: vi.fn() }));
vi.mock('../src/gradeditor', () => ({
    getStrokeGradientStops: () => stopsRef.stops,
    setStrokeGradientStops: vi.fn(),
    setFillGradientStops: vi.fn()
}));

import { state } from '../src/state';
import { buildElement } from '../src/model';
import {
    applyBlendMode, applyFillAlpha, applyShadowChange, applyStrokeColor, applyStrokeStyle, applyStrokeWidth,
    eyedropper, syncStyleControls
} from '../src/swatches';
import { updateElementBackground } from '../src/styles';

const IDS = [
    'strokeColor', 'strokeColorHex', 'strokeWidth', 'strokeWidthInput', 'strokeStyle', 'strokePaintMode', 'strokeGradientControls',
    'strokeGradAngle', 'strokeGradAngleNum', 'strokeGradPosX', 'strokeGradPosY', 'blendMode', 'lightBlendRows',
    'btnStrokeOutside', 'btnStrokeCenter', 'btnStrokeInside', 'shadowEnabled', 'shadowColor', 'shadowColorHex', 'shadowType',
    'shadowX', 'shadowY', 'shadowAngle', 'shadowDistance', 'shadowBlur', 'shadowOpacity', 'shadowXVal', 'shadowYVal',
    'shadowBlurVal', 'shadowOpacityVal', 'shadowAngleVal', 'shadowDistanceVal', 'shadowOffsetRows', 'elAlphaInput', 'elAlphaVal',
    'elColorHex', 'elColorInput', 'curveFillColor', 'curveFillHex', 'curveFillSolidRow', 'curveFillGradControls',
    'elBgType', 'elGradAngle', 'elGradAngleInput', 'elAngleRow', 'elPosRow', 'elGradPosX', 'elGradPosY', 'toast',
    'recentColors', 'presetColors', 'customSwatch', 'bgType', 'bgColorPicker', 'gradStart', 'gradEnd'
];

function make(type: ElementType, id: string): CanvasElement {
    const el = buildElement(type, 0, 0);
    el.id = id;
    if (type === 'line') el.line!.color = '#123456';
    if (type === 'curve') el.curve = { ...el.curve!, closed: true, filled: true, strokeOn: true };
    return el;
}

beforeEach(() => {
    vi.clearAllMocks();
    resetFakeDom(IDS);
    const blends = fakeEl('lightBlendRows');
    ['screen', 'soft-light', 'overlay', 'normal'].forEach(key => {
        const b = new FakeElement('', 'button');
        b.dataset.blend = key; b.classList.add('light-blend-btn'); blends.appendChild(b);
    });
    fakeEl('strokePaintMode').value = 'solid';
    fakeEl('strokeColor').value = '#111111';
    fakeEl('strokeWidth').value = '3'; fakeEl('strokeWidthInput').value = '3';
    fakeEl('strokeStyle').value = 'solid';
    fakeEl('blendMode').value = 'normal';
    fakeEl('elBgType').value = 'radial';
    fakeEl('elGradAngle').value = '45'; fakeEl('elGradAngleInput').value = '45';
    fakeEl('elGradPosX').value = '50'; fakeEl('elGradPosY').value = '50';
    state.model.elements = [];
    state.selection = [];
    state.tool = 'select';
    state.settings.recentColors = [];
    state.settings.palette = [];
    (window as unknown as { EyeDropper?: unknown }).EyeDropper = undefined;
});

describe('styleBlock 局部样式更新', () => {
    it('修改投影或混合模式不会把多选元素的不同描边洗成一样', () => {
        const a = make('rect', 'a'), b = make('rect', 'b');
        a.stroke = { color: '#FF0000', width: 2, style: 'solid', align: 'center', gradient: null };
        b.stroke = { color: '#0000FF', width: 9, style: 'dashed', align: 'outside', gradient: null };
        a.blendMode = 'screen'; b.blendMode = 'multiply';
        state.model.elements = [a, b]; state.selection = [a.id, b.id];

        fakeEl('shadowEnabled').checked = true; fakeEl('shadowColor').value = '#222222';
        fakeEl('shadowX').value = '12'; fakeEl('shadowY').value = '6'; fakeEl('shadowBlur').value = '18'; fakeEl('shadowOpacity').value = '50';
        applyShadowChange();
        expect(a.stroke).toEqual({ color: '#FF0000', width: 2, style: 'solid', align: 'center', gradient: null });
        expect(b.stroke).toEqual({ color: '#0000FF', width: 9, style: 'dashed', align: 'outside', gradient: null });
        expect(a.shadow).toMatchObject({ enabled: true, blur: 18, opacity: 0.5 });
        expect(b.shadow).toMatchObject({ enabled: true, blur: 18, opacity: 0.5 });
        expect(a.blendMode).toBe('screen'); expect(b.blendMode).toBe('multiply');

        fakeEl('blendMode').value = 'overlay';
        applyBlendMode();
        expect(a.blendMode).toBe('overlay'); expect(b.blendMode).toBe('overlay');
        expect(a.stroke.color).toBe('#FF0000'); expect(b.stroke.color).toBe('#0000FF');
        expect(b.stroke.width).toBe(9); expect(a.shadow.blur).toBe(18);
        expect(fakeEl('lightBlendRows').querySelectorAll('.light-blend-btn').find(b => b.dataset.blend === 'overlay')!.classList.contains('active')).toBe(true);
    });

    it('描边颜色/样式/粗细各自局部更新，不改动未触发字段与投影', () => {
        const a = make('rect', 'a');
        a.shadow = { enabled: true, type: 'drop', color: '#123456', x: 5, y: 6, blur: 11, opacity: 0.4 };
        a.stroke = { color: '#112233', width: 4, style: 'solid', align: 'inside', gradient: { mode: 'linear', stops: [{ color: '#000000', pos: 0 }, { color: '#ffffff', pos: 100 }], angle: 15, posX: 20, posY: 30 } };
        state.model.elements = [a]; state.selection = [a.id];

        fakeEl('strokeColor').value = '#ABCDEF';
        applyStrokeColor();
        expect(a.stroke).toMatchObject({ color: '#ABCDEF', width: 4, style: 'solid', align: 'inside' });
        expect(a.stroke.gradient?.angle).toBe(15);

        fakeEl('strokeStyle').value = 'dotted';
        applyStrokeStyle();
        expect(a.stroke).toMatchObject({ color: '#ABCDEF', width: 4, style: 'dotted' });

        fakeEl('strokeWidthInput').value = '8.5';
        applyStrokeWidth('number');
        expect(a.stroke).toMatchObject({ color: '#ABCDEF', width: 8.5, style: 'dotted' });
        expect(a.shadow).toEqual({ enabled: true, type: 'drop', color: '#123456', x: 5, y: 6, blur: 11, opacity: 0.4 });
    });
});

describe('颜色主色、文字透明度与吸管兼容', () => {
    it('选中线条与未填充曲线时 elColorHex 使用 line.color 而非 fill.color', () => {
        const line = make('line', 'line');
        line.line!.color = '#ab34ef'; line.fill.color = '#cccccc';
        const openCurve = make('curve', 'open');
        openCurve.curve!.filled = false; openCurve.line!.color = '#22aa77'; openCurve.fill.color = '#cccccc';
        const unfilledClosed = make('curve', 'unfilled');
        unfilledClosed.curve!.filled = false; unfilledClosed.line!.color = '#7744cc'; unfilledClosed.fill.color = '#cccccc';

        for (const [el, expected] of [[line, '#AB34EF'], [openCurve, '#22AA77'], [unfilledClosed, '#7744CC']] as const) {
            state.model.elements = [el]; state.selection = [el.id];
            syncStyleControls();
            expect(fakeEl('elColorHex').value).toBe(expected);
        }
    });

    it('文字调整填充透明度会实时 syncElement 重绘', () => {
        const text = make('text', 'text');
        state.model.elements = [text]; state.selection = [text.id];
        fakeEl('elAlphaInput').value = '37';
        applyFillAlpha();
        expect(text.fill.alpha).toBeCloseTo(0.37);
        expect(syncElementMock).toHaveBeenCalledWith(text.id);
    });

    it('原生屏幕吸管不可用时降级启动内置放大镜吸管工具', async () => {
        await eyedropper();
        expect(setToolMock).toHaveBeenCalledWith('eyedropper');
        expect(fakeEl('toast').textContent).toContain('内置吸管');
        expect(fakeEl('toast').textContent).toContain('滚轮缩放');
    });
});

describe('多选闭合填充曲线支持渐变', () => {
    it('闭合且已填充的曲线参与 updateElementBackground，开放或未填充曲线保持原样', () => {
        const a = make('curve', 'a'), b = make('curve', 'b'), open = make('curve', 'open'), off = make('curve', 'off');
        open.curve!.closed = false;
        off.curve!.filled = false;
        [a, b, open, off].forEach((el, i) => {
            el.fill.mode = 'solid'; el.fill.color = '#33' + String(10 + i).repeat(2); el.fill.stops = [{ color: '#123456', pos: 0 }, { color: '#fedcba', pos: 100 }];
        });
        state.model.elements = [a, b, open, off];
        state.selection = [a.id, b.id, open.id, off.id];
        fakeEl('elBgType').value = 'radial';

        updateElementBackground();
        expect(a.fill.mode).toBe('radial');
        expect(b.fill.mode).toBe('radial');
        expect(a.fill.enabled).toBe(true);
        expect(open.fill.mode).toBe('solid');
        expect(off.fill.mode).toBe('solid');
        expect(syncElementMock.mock.calls.map(c => c[0])).toEqual(expect.arrayContaining([a.id, b.id]));
        expect(syncElementMock.mock.calls.map(c => c[0])).not.toContain(open.id);
    });
});
