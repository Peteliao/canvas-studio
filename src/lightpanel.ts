/* 右侧检查器的「光照参数」卡片：混合模式 + 氛围色温预设 + 强度 / 羽化滑块 */
import { $, clamp, round2 } from './utils';
import { state } from './state';
import { getEl } from './model';
import { LIGHT_MOODS, updateSelectedLights } from './lighting';
import type { BlendMode, CanvasElement } from './types';

let built = false;

const BLENDS: { key: BlendMode; label: string }[] = [
    { key: 'screen', label: '滤色' },
    { key: 'soft-light', label: '柔光' },
    { key: 'overlay', label: '叠加' },
    { key: 'normal', label: '正常' }
];

function selectedLight(): CanvasElement | null {
    if (!state.selection.length) return null;
    const els = state.selection.map(id => getEl(id));
    if (els.some(e => !e || !e.light)) return null;
    return els[0];
}

function buildControls(): void {
    const blends = $('lightBlendRows');
    blends.innerHTML = '';
    BLENDS.forEach(b => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'light-blend-btn';
        btn.dataset.blend = b.key;
        btn.textContent = b.label;
        btn.title = b.key === 'screen' ? '滤色：深色背景发光最佳' : b.key === 'soft-light' ? '柔光：柔和明暗对比'
            : b.key === 'overlay' ? '叠加：增强高光对比' : '正常：浅色背景保留光晕色彩';
        blends.appendChild(btn);
    });
    const moods = $('lightMoodRows');
    moods.innerHTML = '';
    LIGHT_MOODS.forEach(m => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'light-mood-chip';
        b.dataset.mood = m.key;
        b.title = `${m.label} · ${m.kelvin}`;
        const dot = document.createElement('span');
        dot.className = 'light-mood-dot';
        dot.style.background = `radial-gradient(circle at 35% 35%, ${m.core}, ${m.halo})`;
        const label = document.createElement('span');
        label.textContent = m.label;
        b.append(dot, label);
        moods.appendChild(b);
    });
}

export function syncLightPanel(): void {
    const card = $('lightPanelCard');
    const el = selectedLight();
    if (!el || !el.light) {
        card.style.display = 'none';
        return;
    }
    card.style.display = 'block';
    card.classList.remove('collapsed');
    if (!built) { buildControls(); built = true; }
    const sp = el.light;
    $('lightBlendRows').querySelectorAll<HTMLElement>('.light-blend-btn').forEach(b => {
        b.classList.toggle('active', b.dataset.blend === el.blendMode);
    });
    $<HTMLSelectElement>('blendMode').value = el.blendMode || 'normal';
    $('lightMoodRows').querySelectorAll<HTMLElement>('.light-mood-chip').forEach(b => {
        b.classList.toggle('active', b.dataset.mood === sp.mood);
    });
    const intensity = $<HTMLInputElement>('lightIntensityInput');
    const feather = $<HTMLInputElement>('lightFeatherInput');
    if (document.activeElement !== intensity) intensity.value = String(sp.intensity);
    if (document.activeElement !== feather) feather.value = String(sp.feather);
    $('lightIntensityVal').textContent = `${Math.round(sp.intensity)}%`;
    $('lightFeatherVal').textContent = `${Math.round(sp.feather)}%`;
    const disabled = el.locked;
    intensity.disabled = disabled;
    feather.disabled = disabled;
    $('lightBlendRows').querySelectorAll<HTMLButtonElement>('.light-blend-btn').forEach(b => { b.disabled = disabled; });
    $('lightMoodRows').querySelectorAll<HTMLButtonElement>('.light-mood-chip').forEach(b => { b.disabled = disabled; });
}

export function bindLightPanelControls(): void {
    $('lightBlendRows').addEventListener('click', e => {
        const btn = (e.target as HTMLElement).closest<HTMLElement>('.light-blend-btn');
        if (!btn || !btn.dataset.blend) return;
        updateSelectedLights({ blendMode: btn.dataset.blend as BlendMode }, true);
        $<HTMLSelectElement>('blendMode').value = btn.dataset.blend;
        syncLightPanel();
    });
    $('lightMoodRows').addEventListener('click', e => {
        const btn = (e.target as HTMLElement).closest<HTMLElement>('.light-mood-chip');
        if (!btn || !btn.dataset.mood) return;
        updateSelectedLights({ mood: btn.dataset.mood }, true);
        syncLightPanel();
    });
    $('lightIntensityInput').addEventListener('input', e => {
        const v = clamp(round2(Number((e.target as HTMLInputElement).value)), 0, 200);
        updateSelectedLights({ intensity: v }, false);
        $('lightIntensityVal').textContent = `${Math.round(v)}%`;
    });
    $('lightIntensityInput').addEventListener('change', () => updateSelectedLights({}, true));
    $('lightFeatherInput').addEventListener('input', e => {
        const v = clamp(round2(Number((e.target as HTMLInputElement).value)), 0, 100);
        updateSelectedLights({ feather: v }, false);
        $('lightFeatherVal').textContent = `${Math.round(v)}%`;
    });
    $('lightFeatherInput').addEventListener('change', () => updateSelectedLights({}, true));
}
