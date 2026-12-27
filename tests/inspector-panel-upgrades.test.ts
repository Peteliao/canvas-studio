import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeEl, installFakeDom, resetFakeDom } from './fake-dom';
import type { CanvasElement, ElementType } from '../src/types';

installFakeDom();

const { syncElementMock, scheduleCommitMock, commitMock, syncLineCapMock, syncStyleControlsMock } = vi.hoisted(() => ({
    syncElementMock: vi.fn(),
    scheduleCommitMock: vi.fn(),
    commitMock: vi.fn(),
    syncLineCapMock: vi.fn(),
    syncStyleControlsMock: vi.fn()
}));

vi.mock('../src/db', () => ({ loadSettings: () => ({}), saveSettings: vi.fn() }));
vi.mock('../src/history', () => ({ commit: commitMock, scheduleCommit: scheduleCommitMock, hasPendingCommit: () => false }));
vi.mock('../src/render', () => ({ syncElement: syncElementMock, renderAll: vi.fn(), updateTextStats: vi.fn() }));
vi.mock('../src/styles', () => ({ syncLineCapModeSeg: vi.fn() }));
vi.mock('../src/interaction', () => ({
    syncPivotInputs: (el: CanvasElement | null) => {
        if (!el) return;
        const px = document.getElementById('pivotXInput') as HTMLInputElement;
        const py = document.getElementById('pivotYInput') as HTMLInputElement;
        if (document.activeElement !== px) px.value = String(Math.round(el.pivotX * 100));
        if (document.activeElement !== py) py.value = String(Math.round(el.pivotY * 100));
    },
    syncLineStyleSeg: vi.fn(), syncWavyDashSeg: vi.fn(),
    updateCurveNodePanel: (el: CanvasElement | null) => {
        const node = document.getElementById('curveNodeBlock');
        if (node) node.style.display = el ? 'block' : 'none';
    }
}));
vi.mock('../src/tools', () => ({ refreshStudioUI: vi.fn() }));
vi.mock('../src/swatches', () => ({
    syncStyleControls: syncStyleControlsMock,
    syncColorField: (pickerId: string, hexId: string, color: string) => {
        const picker = document.getElementById(pickerId) as HTMLInputElement;
        const hex = document.getElementById(hexId) as HTMLInputElement;
        if (picker) picker.value = color;
        if (hex && document.activeElement !== hex) hex.value = color.toUpperCase();
    },
    defaultStrokeStops: (color: string) => [{ color, pos: 0 }, { color: '#ffffff', pos: 100 }]
}));
vi.mock('../src/gradeditor', () => ({
    setCurveGradientStops: vi.fn(), setFillGradientStops: vi.fn(), getCurveGradientStops: () => [{ color: '#111111', pos: 0 }, { color: '#ffffff', pos: 100 }],
    setCurveStrokeGradientStops: vi.fn(), getCurveStrokeGradientStops: () => [{ color: '#111111', pos: 0 }, { color: '#ffffff', pos: 100 }]
}));
vi.mock('../src/railstroke', () => ({ syncPaintStrokeWidth: vi.fn() }));
vi.mock('../src/shapepanel', () => ({
    syncShapeParamPanel: (el: CanvasElement | null) => { document.getElementById('shapeParamCard')!.style.display = el ? 'block' : 'none'; }
}));
vi.mock('../src/lightpanel', () => ({ syncLightPanel: vi.fn() }));
vi.mock('../src/linked', () => ({ syncLinkTools: vi.fn() }));
vi.mock('../src/components', () => ({ renderComponentLibrary: vi.fn() }));
vi.mock('../src/linecap-ui', () => ({ syncLineCapControls: syncLineCapMock }));
vi.mock('../src/lightrig', () => ({ drawLightRig: vi.fn() }));
vi.mock('../src/transparency', async importOriginal => ({
    ...(await importOriginal<typeof import('../src/transparency')>()),
    drawTransparencyGuides: vi.fn()
}));

import { state } from '../src/state';
import { buildElement } from '../src/model';
import {
    syncCurveFillControls, syncTransparencyControls, updateCurveFill, updatePropPanel, updateTransparency, updateUI
} from '../src/panel';

const PANEL_IDS = [
    'selectionPanel', 'emptyHint', 'selCountBadge', 'alignTools', 'distributeTools', 'booleanTools', 'groupTools', 'linkTools',
    'componentTools', 'btnCreateComponent', 'btnDetachComponent', 'btnGroupSelected', 'btnUngroup', 'btnLockToggle', 'singlePropControls',
    'geoX', 'geoY', 'geoW', 'geoH', 'geoR', 'pivotXInput', 'pivotYInput', 'chkExportVisible', 'opacityInput', 'opacityVal',
    'elementOpacityRow', 'appearanceBlock',
    'imageSpecific', 'imageFitSelect', 'shapeParamCard', 'shapeFillControls', 'elBgType', 'elBgModeRow', 'elBgSolidControls',
    'elFillColorRow', 'elFillAlphaRow', 'elColorInput', 'elColorHex', 'elAlphaInput', 'elAlphaVal', 'elBgGradientControls', 'elAngleRow',
    'elGradAngle', 'elGradAngleInput', 'elPosRow', 'elGradPosX', 'elGradPosY', 'curveFillControls', 'curveFillEnabled', 'curveFillMode',
    'curveFillColor', 'curveFillHex', 'curveFillSolidRow', 'curveFillGradControls', 'curveFillAngle', 'curveFillAngleVal',
    'curveFillPosRow', 'curveFillPosX', 'curveFillPosY', 'curveFillAlpha', 'curveFillAlphaVal', 'curveStrokeEnabled', 'curveStrokeColor',
    'curveStrokeHex', 'curveStrokeColor', 'strokeColorHex', 'shadowColorHex', 'curveStrokePaintMode', 'curveStrokeGradientControls', 'curveStrokeGradAngle', 'curveStrokeGradAngleNum',
    'curveStrokeGradPosX', 'curveStrokeGradPosY', 'transparencyBlock', 'transparencyMode', 'transparencyControls', 'transparencyStart',
    'transparencyEnd', 'transparencyStep', 'transparencyStepRange', 'transparencyAngle', 'transparencyAngleNum', 'transparencyAngleRow',
    'transparencyPosRow', 'transparencyPosX', 'transparencyPosY', 'transparencyStartAlpha', 'transparencyStartAlphaRange',
    'transparencyEndAlpha', 'transparencyEndAlphaRange', 'btnTransparencyInvert', 'styleBlock', 'styleStrokeControls',
    'styleShadowControls', 'blendMode', 'lineSpecific', 'linePanelTitle', 'lineStyleSeg', 'lineWidthRange', 'lineWidthInput',
    'wavyAmpRange', 'wavyAmpInput', 'wavyFreqRange', 'wavyFreqInput', 'wavyControlRow', 'wavyFreqRow', 'wavyDashRow',
    'curveNodeBlock', 'textSpecific', 'fontFamilyInput', 'fontSizeInput', 'lineHeightInput', 'lineSpacingInput', 'letterSpacingInput',
    'paraSpacingInput', 'textIndentInput', 'btnBold', 'btnItalic', 'btnUnderline', 'btnAlignLeft', 'btnAlignCenter', 'btnAlignRight',
    'btnAlignJustify', 'textSizeMode', 'fontWeightInput', 'strokeColor', 'strokeWidth', 'strokeWidthInput', 'strokeStyle', 'strokePaintMode'
];

function make(type: ElementType, id: string): CanvasElement {
    const el = buildElement(type, 10, 20);
    el.id = id;
    if (type === 'curve') {
        el.curve = { ...el.curve!, closed: true, filled: true, strokeOn: true };
        el.line!.color = '#223344';
    }
    return el;
}

function addLight(el: CanvasElement): CanvasElement {
    el.light = { kind: 'point', role: 'core', mood: 'sun', intensity: 100, feather: 60, gain: 1 };
    el.blendMode = 'screen';
    return el;
}

beforeEach(() => {
    vi.clearAllMocks();
    resetFakeDom(PANEL_IDS);
    syncStyleControlsMock.mockImplementation(() => {
        const id = state.selection[0];
        const el = id ? state.model.elements.find(item => item.id === id) : null;
        if (el) (document.getElementById('blendMode') as HTMLSelectElement).value = el.blendMode || 'normal';
    });
    state.model.elements = [];
    state.selection = [];
    state.isTextEditing = false;
    state.guideSel = null;
});

describe('右侧检查器：多选同步与数字输入防回弹', () => {
    it('单选曲线后切换多选会恢复 shapeFillControls，并同步首个选中元素的公共参数', () => {
        const curve = make('curve', 'curve');
        curve.fill.color = '#AA00AA'; curve.opacity = 0.12; curve.borderRadius = 77;
        curve.transparency = { mode: 'linear', start: 5, end: 95, step: 10, angle: 20, posX: 50, posY: 50 };
        const a = make('rect', 'a'), b = make('rect', 'b');
        a.opacity = 0.42; a.borderRadius = 18; a.fill.color = '#112233'; a.fill.mode = 'radial';
        a.transparency = { mode: 'linear', start: 24, end: 80, step: 8, angle: 60, posX: 40, posY: 60 };
        b.opacity = 0.9; b.borderRadius = 3; b.fill.color = '#EEEEEE'; b.fill.mode = 'solid';
        state.model.elements = [curve, a, b];

        state.selection = [curve.id];
        updateUI();
        expect(fakeEl('curveFillControls').style.display).toBe('block');
        expect(fakeEl('shapeFillControls').style.display).toBe('none');

        state.selection = [a.id, b.id];
        updateUI();
        expect(fakeEl('shapeFillControls').style.display).toBe('block');
        expect(fakeEl('curveFillControls').style.display).toBe('none');
        expect(fakeEl('opacityInput').value).toBe('42');
        expect(fakeEl('elBgType').value).toBe('radial');
        expect(fakeEl('elColorHex').value).toBe('#112233');
        expect(fakeEl('transparencyStart').value).toBe('24');
        expect(fakeEl('transparencyEnd').value).toBe('80');
    });

    it('聚焦中的 geo / pivot / 文字排版 / 透明数字框不被回填覆盖', () => {
        const text = make('text', 't');
        text.text!.fontSize = 28; text.text!.lineHeight = 1.5; text.text!.lineSpacing = 3;
        text.text!.letterSpacing = 2; text.text!.paraSpacing = 6; text.text!.indent = 8;
        text.pivotX = 0.3; text.pivotY = 0.7;
        text.transparency = { mode: 'linear', start: 10, end: 90, step: 10, angle: 45, posX: 50, posY: 50 };
        state.model.elements = [text]; state.selection = [text.id];

        const drafts: Array<[string, string]> = [
            ['geoX', '-'], ['geoY', '-12.'], ['geoW', '4.'], ['geoH', ''], ['geoR', '-.'],
            ['pivotXInput', '-'], ['pivotYInput', '2.'],
            ['fontSizeInput', ''], ['lineHeightInput', '1.'], ['lineSpacingInput', '2.'],
            ['letterSpacingInput', '-'], ['paraSpacingInput', '1.'], ['textIndentInput', '4.'],
            ['transparencyStart', '-'], ['transparencyEnd', '8.'], ['transparencyStep', ''],
            ['transparencyAngleNum', '3.'], ['transparencyPosX', ''], ['transparencyStartAlpha', '5.']
        ];
        // 逐一聚焦字段并触发完整回填：当前输入框保留草稿，失焦后再恢复正常回填
        for (const [id, value] of drafts) {
            fakeEl(id).blur();
            const input = fakeEl<HTMLInputElement & { focus(): void }>(id);
            input.value = value;
            input.focus();
            updatePropPanel(text);
            expect(input.value).toBe(value);
        }
        blurFakeActive();
        updatePropPanel(text);
        expect(fakeEl('geoX').value).toBe('10');
        expect(fakeEl('fontSizeInput').value).toBe('28');
        expect(fakeEl('transparencyStart').value).toBe('10');
    });

    it('真实 syncPivotInputs / syncGeoInputs 源码带 activeElement 守卫', () => {
        const src = readFileSync(new URL('../src/interaction.ts', import.meta.url), 'utf8');
        expect(src).toContain('if (document.activeElement !== px) px.value = String(Math.round(el.pivotX * 100));');
        expect(src).toContain('if (document.activeElement !== input) input.value = value;');
    });
});

function blurFakeActive(): void { (document.activeElement as { blur?: () => void } | null)?.blur(); }

describe('右侧检查器：同类型多选与按类型显隐', () => {
    it('全文字多选显示排版，全线条多选显示线条样式与起终点，混合多选收起', () => {
        const t1 = make('text', 't1'), t2 = make('text', 't2');
        t1.text!.fontSize = 36;
        const l1 = make('line', 'l1'), l2 = make('line', 'l2');
        l1.line!.width = 7.5; l1.line!.color = '#445566';
        state.model.elements = [t1, t2, l1, l2];

        state.selection = [t1.id, t2.id];
        updateUI();
        expect(fakeEl('textSpecific').style.display).toBe('block');
        expect(fakeEl('lineSpecific').style.display).toBe('none');
        expect(fakeEl('fontSizeInput').value).toBe('36');

        state.selection = [l1.id, l2.id];
        updateUI();
        expect(fakeEl('lineSpecific').style.display).toBe('block');
        expect(fakeEl('textSpecific').style.display).toBe('none');
        expect(fakeEl('lineWidthInput').value).toBe('7.5');
        expect(syncLineCapMock).toHaveBeenLastCalledWith(l1);

        state.selection = [t1.id, l1.id];
        updateUI();
        expect(fakeEl('textSpecific').style.display).toBe('none');
        expect(fakeEl('lineSpecific').style.display).toBe('none');
    });

    it('填充卡片已去除重复圆角，角点处理统一归入「形状参数」卡片', () => {
        const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
        expect(html).not.toMatch(/id="borderRadiusRow"|id="borderRadiusInput"/);
        expect(html).toMatch(/id="shapeCornerControls"/);
        expect(html).toMatch(/data-corner-mode="2"/);
        expect(html).toMatch(/id="cornerSizeRange" min="1" max="500"/);
    });

    it('light 隐藏填充与描边/投影但保留混合和元素不透明度；普通位图隐藏无效填充色/模式', () => {
        const light = addLight(make('rect', 'light'));
        state.model.elements = [light]; state.selection = [light.id];
        updateUI();
        expect(fakeEl('shapeFillControls').style.display).toBe('none');
        expect(fakeEl('styleStrokeControls').style.display).toBe('none');
        expect(fakeEl('styleShadowControls').style.display).toBe('none');
        expect(fakeEl('elementOpacityRow').style.display).toBe('flex');
        expect(fakeEl('styleBlock').style.display).toBe('block');
        expect(fakeEl('blendMode').value).toBe('screen');

        const img = make('image', 'img');
        img.image = { assetId: 'a', originalAssetId: 'a', crop: null };
        img.svgEditable = false;
        state.model.elements = [img]; state.selection = [img.id];
        updateUI();
        expect(fakeEl('elBgModeRow').style.display).toBe('none');
        expect(fakeEl('elFillColorRow').style.display).toBe('none');
        expect(fakeEl('elBgGradientControls').style.display).toBe('none');
        expect(fakeEl('elBgSolidControls').style.display).toBe('block');
        expect(fakeEl('elFillAlphaRow').style.display).toBe('flex');
        expect(fakeEl('elementOpacityRow').style.display).toBe('flex');

        img.svgEditable = true;
        updateUI();
        expect(fakeEl('elBgModeRow').style.display).toBe('flex');
        expect(fakeEl('elFillColorRow').style.display).toBe('flex');
    });
});

describe('曲线渐变中心、透明自动展开与 light.arc 共存', () => {
    it('曲线渐变中心 posX/posY 正确读写并在椭圆/圆锥模式显示', () => {
        const curve = make('curve', 'c');
        curve.fill.mode = 'radial'; curve.fill.posX = 21; curve.fill.posY = 77;
        state.model.elements = [curve]; state.selection = [curve.id];
        updatePropPanel(curve);
        expect(fakeEl('curveFillPosRow').style.display).toBe('flex');
        expect(fakeEl('curveFillPosX').value).toBe('21');
        expect(fakeEl('curveFillPosY').value).toBe('77');

        fakeEl('curveFillPosX').value = '31';
        fakeEl('curveFillPosY').value = '64';
        updateCurveFill();
        expect(curve.fill.posX).toBe(31);
        expect(curve.fill.posY).toBe(64);
        expect(curve.fill.mode).toBe('radial');

        fakeEl('curveFillMode').value = 'linear';
        updateCurveFill();
        expect(fakeEl('curveFillPosRow').style.display).toBe('none');
        expect(curve.fill.posX).toBe(31);
        expect(curve.fill.posY).toBe(64);

        fakeEl('curveFillMode').value = 'conic';
        updateCurveFill();
        expect(fakeEl('curveFillPosRow').style.display).toBe('flex');
    });

    it('切换透明类型开启时自动展开透明卡片，light.arc 遮罩与透明蒙版分层共存', () => {
        const arcLight = addLight(make('rect', 'arcLight'));
        arcLight.light!.kind = 'rim';
        arcLight.light!.arc = { start: 0, sweep: 180, eccentricity: 0.5 };
        state.model.elements = [arcLight]; state.selection = [arcLight.id];
        fakeEl('transparencyBlock').classList.add('collapsed');
        fakeEl('transparencyMode').value = 'linear';

        updateTransparency('mode');
        expect(fakeEl('transparencyBlock').classList.contains('collapsed')).toBe(false);
        expect(arcLight.transparency).not.toBeNull();

        const interaction = readFileSync(new URL('../src/interaction.ts', import.meta.url), 'utf8');
        expect(interaction).toMatch(/if \(!el\.transparency\) el\.transparency = defaultTransparency\(\);\s*expandTransparencyPanel\(\);/);

        const render = readFileSync(new URL('../src/render.ts', import.meta.url), 'utf8');
        const exporter = readFileSync(new URL('../src/exporter.ts', import.meta.url), 'utf8');
        expect(render).toContain('与 light.arc 月牙遮罩分层互不覆盖');
        expect(render).toContain('applyAlphaMaskStyle(clipInner,');
        expect(exporter).toContain("oc.globalCompositeOperation = 'destination-in'");
        expect(exporter).toContain('if (t && hasTransMask)');
    });

    it('syncCurveFillControls(null) 也可独立清除曲线残留', () => {
        syncCurveFillControls(null);
        expect(fakeEl('shapeFillControls').style.display).toBe('block');
        expect(fakeEl('curveFillControls').style.display).toBe('none');
        const line = make('line', 'unsupported');
        syncTransparencyControls(line);
        expect(fakeEl('transparencyMode').value).toBe('');
    });
});
