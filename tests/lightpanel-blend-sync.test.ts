import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeElement, fakeEl, installFakeDom, resetFakeDom } from './fake-dom';

installFakeDom();

const { updateSelectedLightsMock } = vi.hoisted(() => ({ updateSelectedLightsMock: vi.fn() }));

vi.mock('../src/db', () => ({ loadSettings: () => ({}), saveSettings: vi.fn() }));
vi.mock('../src/lighting', () => ({
    LIGHT_MOODS: [{ key: 'sun', label: '暖阳金', kelvin: '3200K', core: '#fff9e6', halo: '#ffb547' }],
    updateSelectedLights: updateSelectedLightsMock
}));
vi.mock('../src/render', () => ({ syncElement: vi.fn(), renderAll: vi.fn() }));

import { state } from '../src/state';
import { buildElement } from '../src/model';
import { bindLightPanelControls, syncLightPanel } from '../src/lightpanel';

beforeEach(() => {
    vi.clearAllMocks();
    resetFakeDom(['lightPanelCard', 'lightBlendRows', 'lightMoodRows', 'lightIntensityInput', 'lightFeatherInput',
        'lightIntensityVal', 'lightFeatherVal', 'blendMode']);
    const light = buildElement('rect', 0, 0);
    light.id = 'light';
    light.blendMode = 'normal';
    light.light = { kind: 'point', role: 'core', mood: 'sun', intensity: 100, feather: 60, gain: 1 };
    state.model.elements = [light];
    state.selection = [light.id];
    updateSelectedLightsMock.mockImplementation((patch: { blendMode?: string; mood?: string; intensity?: number; feather?: number }) => {
        if (patch.blendMode) light.blendMode = patch.blendMode as typeof light.blendMode;
        if (patch.mood) light.light!.mood = patch.mood;
    });
});

describe('光照卡片与 #styleBlock 混合模式双向同步', () => {
    it('点击光照混合按钮时同步 blendMode 下拉框', () => {
        bindLightPanelControls();
        syncLightPanel();
        expect(fakeEl('blendMode').value).toBe('normal');

        const screenBtn = fakeEl('lightBlendRows').querySelectorAll('.light-blend-btn').find(b => b.dataset.blend === 'screen') as FakeElement;
        expect(screenBtn).toBeTruthy();
        fakeEl('lightBlendRows').emit('click', { target: screenBtn });
        expect(state.model.elements[0].blendMode).toBe('screen');
        expect(fakeEl('blendMode').value).toBe('screen');
        expect(screenBtn.classList.contains('active')).toBe(true);
    });
});
