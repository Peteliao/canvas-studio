import { HEX_RE, PRESET_COLORS, SHAPE_PRESETS, SHADOW_PRESETS, TEXT_PRESETS, VECTOR_SHAPE_PRESETS } from './constants';
import type { ShapePreset, TextPreset } from './constants';
import { state } from './state';
import { $, clamp, cloneStops, elementIconEl, finite, round1, round2, toast } from './utils';
import { pickScreenHex } from './screen-picker';
import { buildElement, makeFill, makeLine, makeShadow, makeStroke, makeText, selectedEls } from './model';
import { applyEffectTint, fillStops, mixHex } from './style';
import { applyLightColor } from './lighting';
import { getStrokeGradientStops, setFillGradientStops, setStrokeGradientStops } from './gradeditor';
import { renderAll, syncElement } from './render';
import { commit, scheduleCommit } from './history';
import { canvasCenterFor } from './view';
import { setSelection } from './selection';
import { saveSettings } from './db';
import { bucketSlotLabel, setBucketColor, syncBucketSwatch } from './bucket';
import { updateCanvasBg } from './styles';
import { syncPaintStrokeWidth, syncStrokeAlignControls, endStrokeAlignPreview } from './railstroke';
import { flashAlignHighlight } from './alignguide';
import { startTextEdit } from './richtext';
import { setTool } from './tools';
import type { BlendMode, GradientStop, ShadowType, Stroke, StrokeAlign, StrokeGradient } from './types';

interface EyeDropperResult { sRGBHex: string; }
declare global {
    interface Window { EyeDropper?: new () => { open(): Promise<EyeDropperResult> }; }
}

export function useColor(color: string): void {
    if (!HEX_RE.test(color)) return;
    const list = state.settings.recentColors.filter(c => c.toLowerCase() !== color.toLowerCase());
    list.unshift(color.toUpperCase());
    state.settings.recentColors = list.slice(0, 16);
    saveSettings();
    renderSwatches();
    syncBucketSwatch();
}

/* -------------------- N5 描边 / 阴影 / 混合模式 -------------------- */
export const defaultStrokeStops = (color: string): GradientStop[] => [
    { color, pos: 0 }, { color: mixHex(color, '#ffffff', 0.55), pos: 100 }
];
function readStrokeGradient(color: string): StrokeGradient | null {
    const mode = $<HTMLSelectElement>('strokePaintMode').value;
    if (mode === 'solid') return null;
    const stops = getStrokeGradientStops();
    return {
        mode: mode as StrokeGradient['mode'],
        stops: stops.length >= 2 ? stops : defaultStrokeStops(color),
        angle: clamp(finite($<HTMLInputElement>('strokeGradAngle').value, 45), 0, 360),
        posX: clamp(finite($<HTMLInputElement>('strokeGradPosX').value, 50), 0, 100),
        posY: clamp(finite($<HTMLInputElement>('strokeGradPosY').value, 50), 0, 100)
    };
}
export function syncStyleControls(): void {
    const el = selectedEls()[0];
    if (!el) return;
    const st = el.stroke || makeStroke(null), sh = el.shadow || makeShadow(null);
    // 线条的描边色 / 粗细来自 line 规格（线条样式面板），渐变仍走这里的描边渐变
    const isLine = el.type === 'line';
    const strokeColor = isLine ? el.line!.color : st.color;
    const strokeWidth = round1(isLine ? el.line!.width : st.width);
    syncColorField('strokeColor', 'strokeColorHex', strokeColor);
    $<HTMLInputElement>('strokeWidth').value = String(strokeWidth);
    const widthInput = $<HTMLInputElement>('strokeWidthInput');
    if (document.activeElement !== widthInput) widthInput.value = String(strokeWidth);
    $<HTMLSelectElement>('strokeStyle').value = st.style;
    $<HTMLSelectElement>('strokePaintMode').value = st.gradient ? st.gradient.mode : 'solid';
    $('strokeGradientControls').style.display = st.gradient ? 'block' : 'none';
    const g = st.gradient;
    $<HTMLInputElement>('strokeGradAngle').value = String(g ? Math.round(g.angle) : 45);
    $<HTMLInputElement>('strokeGradAngleNum').value = String(g ? Math.round(g.angle) : 45);
    $<HTMLInputElement>('strokeGradPosX').value = String(g ? Math.round(g.posX) : 50);
    $<HTMLInputElement>('strokeGradPosY').value = String(g ? Math.round(g.posY) : 50);
    setStrokeGradientStops(g ? g.stops : defaultStrokeStops(strokeColor));
    $<HTMLSelectElement>('blendMode').value = el.blendMode || 'normal';
    syncStrokeAlignControls();
    $<HTMLInputElement>('shadowEnabled').checked = !!sh.enabled;
    syncColorField('shadowColor', 'shadowColorHex', sh.color);
    $<HTMLSelectElement>('shadowType').value = sh.type;
    $<HTMLInputElement>('shadowX').value = String(sh.x); $('shadowXVal').textContent = String(sh.x);
    $<HTMLInputElement>('shadowY').value = String(sh.y); $('shadowYVal').textContent = String(sh.y);
    $<HTMLInputElement>('shadowBlur').value = String(sh.blur); $('shadowBlurVal').textContent = String(sh.blur);
    $<HTMLInputElement>('shadowOpacity').value = String(Math.round(sh.opacity * 100)); $('shadowOpacityVal').textContent = Math.round(sh.opacity * 100) + '%';
    syncShadowPolar(sh.x, sh.y);
    syncShadowOffsetRows(sh.type);
    const alphaInput = $<HTMLInputElement>('elAlphaInput');
    if (document.activeElement !== alphaInput) alphaInput.value = String(Math.round((el.fill.alpha === undefined ? 1 : el.fill.alpha) * 100));
    $('elAlphaVal').textContent = alphaInput.value + '%';
    // 线条与未填充曲线的主色都在 line.color，不能被 fill.color 的旧值覆盖
    const unfilledCurve = el.type === 'curve' && !(el.curve?.closed && el.curve.filled);
    const mainColor = isLine || unfilledCurve ? el.line!.color : el.fill.color;
    const hexInput = $<HTMLInputElement>('elColorHex');
    if (document.activeElement !== hexInput) hexInput.value = mainColor.toUpperCase();
}

/** 只更新描边组：保留各元素原有投影与混合模式 */
export function applyStrokeChange(): void {
    const els = selectedEls().filter(e => !e.locked);
    if (!els.length) return;
    const align = $('btnStrokeOutside').classList.contains('active') ? 'outside'
        : $('btnStrokeInside').classList.contains('active') ? 'inside' : 'center';
    const st = makeStroke({ color: $<HTMLInputElement>('strokeColor').value, width: $<HTMLInputElement>('strokeWidthInput').value, style: $<HTMLSelectElement>('strokeStyle').value, align });
    const grad = readStrokeGradient(st.color);
    const range = $<HTMLInputElement>('strokeWidth'), widthInput = $<HTMLInputElement>('strokeWidthInput');
    range.value = String(st.width);
    if (document.activeElement !== widthInput) widthInput.value = String(st.width);
    els.forEach(e => {
        if (e.type === 'curve') return;
        const prev = e.stroke || makeStroke(null);
        const gradient = grad ? Object.assign({}, grad, { stops: cloneStops(grad.stops) }) : null;
        if (e.type === 'line') e.stroke = Object.assign({}, prev, { gradient });
        else e.stroke = Object.assign({}, prev, st, { gradient });
        syncElement(e.id);
    });
    syncPaintStrokeWidth();
    scheduleCommit();
}

/** 局部描边更新：只改颜色，不覆写宽度、样式、渐变、投影或混合模式 */
export function applyStrokeColor(): void {
    const color = $<HTMLInputElement>('strokeColor').value;
    selectedEls().filter(e => !e.locked && e.type !== 'line' && e.type !== 'curve').forEach(e => {
        e.stroke = Object.assign({}, e.stroke || makeStroke(null), { color });
        syncElement(e.id);
    });
    scheduleCommit();
}
/** 局部描边更新：只改实线 / 虚线 / 点线样式 */
export function applyStrokeStyle(): void {
    const style = $<HTMLSelectElement>('strokeStyle').value as Stroke['style'];
    selectedEls().filter(e => !e.locked && e.type !== 'line' && e.type !== 'curve').forEach(e => {
        e.stroke = Object.assign({}, e.stroke || makeStroke(null), { style });
        syncElement(e.id);
    });
    scheduleCommit();
}
/** 局部描边更新：只改粗细 */
export function applyStrokeWidth(source: 'slider' | 'number'): void {
    const range = $<HTMLInputElement>('strokeWidth'), num = $<HTMLInputElement>('strokeWidthInput');
    const raw = source === 'slider' ? range.value : num.value;
    if (String(raw).trim() === '') { if (document.activeElement !== num) num.value = range.value; return; }
    const v = round1(clamp(finite(raw, 0), 0, 30));
    range.value = String(v);
    if (source === 'slider') num.value = String(v);
    selectedEls().filter(e => !e.locked && e.type !== 'line' && e.type !== 'curve').forEach(e => {
        e.stroke = Object.assign({}, e.stroke || makeStroke(null), { width: v });
        syncElement(e.id);
    });
    syncPaintStrokeWidth();
    scheduleCommit();
}
/** 描边对齐：居外 / 居中 / 居内（曲线与线条使用专属样式面板，不参与） */
export function setStrokeAlign(align: string): void {
    if (align !== 'outside' && align !== 'center' && align !== 'inside') return;
    const a = align as StrokeAlign;
    const els = selectedEls().filter(e => !e.locked && e.type !== 'line' && e.type !== 'curve');
    if (!els.length) return;
    endStrokeAlignPreview();
    els.forEach(e => {
        const prev = e.stroke || makeStroke(null);
        e.stroke = Object.assign({}, prev, { align: a });
        syncElement(e.id);
    });
    scheduleCommit();
    syncStyleControls();
    flashAlignHighlight(a);
}
/** 描边渐变色标变更（来自 shared editor） */
export function applyStrokeGradientStops(stops: GradientStop[]): void {
    const els = selectedEls().filter(e => !e.locked);
    if (!els.length || stops.length < 2) return;
    els.forEach(e => {
        const prev = e.stroke || makeStroke(null);
        const baseColor = e.type === 'line' ? e.line!.color : prev.color;
        const base: StrokeGradient = prev.gradient || { mode: 'linear', stops: defaultStrokeStops(baseColor), angle: 45, posX: 50, posY: 50 };
        e.stroke = Object.assign({}, prev, { gradient: Object.assign({}, base, { stops: cloneStops(stops) }) });
        syncElement(e.id);
    });
    scheduleCommit(120);
}
function applyStrokeGradientChange(): void {
    const els = selectedEls().filter(e => !e.locked && e.type !== 'curve');
    if (!els.length) return;
    els.forEach(e => {
        const prev = e.stroke || makeStroke(null);
        const color = e.type === 'line' ? e.line!.color : prev.color;
        const grad = readStrokeGradient(color);
        const gradient = grad ? Object.assign({}, grad, { stops: cloneStops(grad.stops) }) : null;
        e.stroke = Object.assign({}, prev, { gradient });
        syncElement(e.id);
    });
    syncPaintStrokeWidth();
    scheduleCommit();
}
export function applyStrokePaintMode(): void {
    const on = $<HTMLSelectElement>('strokePaintMode').value !== 'solid';
    $('strokeGradientControls').style.display = on ? 'block' : 'none';
    applyStrokeGradientChange();
}
export function applyStrokeGradientGeometry(source: 'slider' | 'number' | 'pos'): void {
    if (source === 'slider') $<HTMLInputElement>('strokeGradAngleNum').value = $<HTMLInputElement>('strokeGradAngle').value;
    else if (source === 'number') $<HTMLInputElement>('strokeGradAngle').value = $<HTMLInputElement>('strokeGradAngleNum').value;
    applyStrokeGradientChange();
}

/** 只更新混合模式，并同步光照参数卡片中的混合按钮 */
export function applyBlendMode(): void {
    const blend = $<HTMLSelectElement>('blendMode').value as BlendMode;
    selectedEls().filter(e => !e.locked).forEach(e => {
        e.blendMode = blend;
        syncElement(e.id);
    });
    $('lightBlendRows').querySelectorAll<HTMLElement>('.light-blend-btn').forEach(b => {
        b.classList.toggle('active', b.dataset.blend === blend);
    });
    scheduleCommit();
}

/** 只更新投影：保留多选元素各自的描边和混合模式 */
export function applyShadowChange(): void {
    const els = selectedEls().filter(e => !e.locked);
    if (!els.length) return;
    const sh = makeShadow({ enabled: $<HTMLInputElement>('shadowEnabled').checked, type: $<HTMLSelectElement>('shadowType').value,
        color: $<HTMLInputElement>('shadowColor').value, x: $<HTMLInputElement>('shadowX').value, y: $<HTMLInputElement>('shadowY').value,
        blur: $<HTMLInputElement>('shadowBlur').value, opacity: Number($<HTMLInputElement>('shadowOpacity').value) / 100 });
    $('shadowXVal').textContent = String(sh.x); $('shadowYVal').textContent = String(sh.y); $('shadowBlurVal').textContent = String(sh.blur);
    $('shadowOpacityVal').textContent = Math.round(sh.opacity * 100) + '%';
    syncShadowOffsetRows(sh.type);
    syncShadowPolar(sh.x, sh.y);
    els.forEach(e => {
        e.shadow = Object.assign({}, sh);
        syncElement(e.id);
    });
    scheduleCommit();
}

function syncShadowPolar(x: number, y: number): void {
    const dist = Math.min(140, Math.round(Math.hypot(x, y)));
    let ang = Math.round(Math.atan2(y, x) * 180 / Math.PI);
    if (ang < 0) ang += 360;
    $<HTMLInputElement>('shadowAngle').value = String(ang); $('shadowAngleVal').textContent = ang + '°';
    $<HTMLInputElement>('shadowDistance').value = String(dist); $('shadowDistanceVal').textContent = String(dist);
}
function syncShadowOffsetRows(type: ShadowType): void {
    $('shadowOffsetRows').style.display = type === 'glow' ? 'none' : '';
}
/** 角度/距离（极坐标）→ X/Y，再走投影局部更新 */
export function applyShadowPolar(): void {
    const ang = Number($<HTMLInputElement>('shadowAngle').value) * Math.PI / 180;
    const dist = Number($<HTMLInputElement>('shadowDistance').value);
    const x = clamp(Math.round(dist * Math.cos(ang)), -100, 100), y = clamp(Math.round(dist * Math.sin(ang)), -100, 100);
    $<HTMLInputElement>('shadowX').value = String(x); $('shadowXVal').textContent = String(x);
    $<HTMLInputElement>('shadowY').value = String(y); $('shadowYVal').textContent = String(y);
    $('shadowAngleVal').textContent = $<HTMLInputElement>('shadowAngle').value + '°';
    $('shadowDistanceVal').textContent = $<HTMLInputElement>('shadowDistance').value;
    applyShadowChange();
}
/** 直接拖 X/Y 后同步角度/距离显示 */
export function applyShadowXY(): void {
    applyShadowChange();
}
/** 一键投影预设：应用到选中物件并刷新面板 */
export function applyShadowPreset(key: string): void {
    const preset = SHADOW_PRESETS[key];
    if (!preset) return;
    const els = selectedEls().filter(e => !e.locked);
    if (!els.length) { toast('请先选中要应用投影的物件', 'error'); return; }
    const sh = makeShadow({ ...preset, enabled: true });
    els.forEach(e => { e.shadow = Object.assign({}, sh); syncElement(e.id); });
    scheduleCommit();
    syncStyleControls();
    toast('已应用投影预设', 'success');
}

export function applyFillAlpha(): void {
    const v = clamp(finite($<HTMLInputElement>('elAlphaInput').value, 100), 0, 100) / 100;
    $('elAlphaVal').textContent = Math.round(v * 100) + '%';
    selectedEls().filter(e => !e.locked && e.type !== 'line' && e.type !== 'curve').forEach(e => {
        e.fill.alpha = v; syncElement(e.id);
    });
    scheduleCommit();
}

/* -------------------- N6 颜色与素材 -------------------- */
export function renderSwatches(): void {
    const recent = $('recentColors'), preset = $('presetColors');
    recent.textContent = ''; preset.textContent = '';
    const make = (color: string, host: HTMLElement) => {
        const b = document.createElement('button');
        b.className = 'swatch'; b.style.background = color;
        b.title = color; b.dataset.color = color; b.setAttribute('aria-label', '使用颜色 ' + color);
        b.addEventListener('click', () => applySwatch(color));
        host.appendChild(b);
    };
    const rec = state.settings.recentColors.length ? state.settings.recentColors : PRESET_COLORS.slice(0, 8);
    rec.forEach(c => make(c, recent));
    PRESET_COLORS.concat(state.settings.palette).forEach(c => make(c, preset));
    syncBucketSwatch();
}

export function applySwatch(color: string, copied = false): void {
    if (!HEX_RE.test(color)) return;
    useColor(color);
    const copyTip = copied ? '，色值已复制' : '';
    // 颜料桶模式下色板只设定当前激活色槽的颜色，不改动选中元素或画布背景
    if (state.tool === 'bucket') {
        const slot = state.bucketSlot || 'fill';
        setBucketColor(slot, color);
        toast('已设为' + bucketSlotLabel(slot) + '色 ' + color.toUpperCase() + copyTip, 'success');
        return;
    }
    const els = selectedEls().filter(e => !e.locked);
    if (!els.length) {
        $<HTMLInputElement>('bgColorPicker').value = color;
        $<HTMLInputElement>('bgColorHex').value = color.toUpperCase();
        updateCanvasBg();
        toast('已应用到画布背景' + copyTip, 'success');
        return;
    }
    els.forEach(e => {
        if (e.type === 'line' || (e.type === 'curve' && !(e.curve?.closed && e.curve?.filled && e.fill.enabled))) {
            e.line!.color = color;
            // 色板涂纯色 = 取消线条渐变
            if (e.type === 'line' && e.stroke) e.stroke.gradient = null;
        } else if (e.type === 'curve') {
            e.fill.enabled = true;
            e.fill.mode = 'solid';
            e.fill.color = color;
            if (e.curve?.closed) e.curve.filled = true;
        } else {
            e.fill.enabled = true;
            if (e.type === 'text') e.fill.mode = 'solid';
            if (!applyLightColor(e, color) && !applyEffectTint(e, color)) e.fill.color = color;
            if (e.type === 'text') e.text!.runs.forEach(r => { r.color = ''; });
        }
        syncElement(e.id);
    });
    $<HTMLInputElement>('elColorInput').value = color; $<HTMLInputElement>('elColorHex').value = color.toUpperCase();
    $<HTMLInputElement>('curveFillColor').value = color; $<HTMLInputElement>('curveFillHex').value = color.toUpperCase();
    $('curveFillSolidRow').style.display = 'flex'; $('curveFillGradControls').style.display = 'none';
    const solo = els.length === 1 ? els[0] : null;
    if (solo && solo.fill.mode !== 'solid') {
        setFillGradientStops(fillStops(solo.fill));
    }
    scheduleCommit();
    toast('已应用到 ' + els.length + ' 个元素' + copyTip, 'success');
}

export function addSwatch(): void {
    const c = $<HTMLInputElement>('customSwatch').value;
    if (!HEX_RE.test(c)) return;
    if (!state.settings.palette.includes(c.toUpperCase())) state.settings.palette.push(c.toUpperCase());
    saveSettings(); renderSwatches(); toast('已加入色板', 'success');
}

export async function eyedropper(): Promise<void> {
    const picked = await pickScreenHex(() => {
        setTool('eyedropper');
        toast('当前浏览器不支持原生屏幕吸管，已启用内置吸管：悬停查看放大镜，点击画布取色，滚轮缩放 / 空格平移，Esc 退出', 'success');
    });
    if (picked) applySwatch(picked.hex, picked.copied);
}

/** 统一颜色域绑定：色块 + 6 位 Hex 文本框 + 屏幕/放大镜吸管回退，所有颜色项共用同一绑定口径 */
export function bindColorField(pickerId: string, hexId: string, onApply: () => void, onCommit?: (v: string) => void): void {
    applyHexInput(hexId, pickerId, onApply, onCommit);
    $(pickerId).addEventListener('input', () => {
        const hex = $<HTMLInputElement>(hexId);
        if (document.activeElement !== hex) hex.value = $<HTMLInputElement>(pickerId).value.toUpperCase();
    });
}
/** 回填统一颜色域（聚焦中的 Hex 框不覆盖，避免打字回弹） */
export function syncColorField(pickerId: string, hexId: string, color: string): void {
    const picker = $<HTMLInputElement>(pickerId);
    picker.value = color;
    const hex = $<HTMLInputElement>(hexId);
    if (document.activeElement !== hex) hex.value = color.toUpperCase();
}

export function applyHexInput(id: string, targetId: string, onApply: (v: string) => void, onCommit?: (v: string) => void): void {
    const input = $<HTMLInputElement>(id);
    const target = $<HTMLInputElement>(targetId);
    const normalize = (raw: string): string => {
        let v = raw.trim();
        if (v && !v.startsWith('#')) v = '#' + v;
        if (/^#[0-9a-fA-F]{3}$/.test(v)) v = '#' + v.slice(1).split('').map(ch => ch + ch).join('');
        return v;
    };
    // 输入过程中：凑满 6 位立即预览，不再需要按回车
    input.addEventListener('input', () => {
        const v = normalize(input.value);
        if (!HEX_RE.test(v)) return;
        target.value = v;
        onApply(v);
    });
    input.addEventListener('change', () => {
        const v = normalize(input.value);
        if (!HEX_RE.test(v)) { toast('请输入有效的 6 位十六进制颜色', 'error'); input.value = target.value.toUpperCase(); return; }
        const upper = v.toUpperCase();
        input.value = upper; target.value = upper;
        onApply(upper);
        if (onCommit) onCommit(upper);
    });
}

export function insertPresetShape(p: ShapePreset): void {
    const el = buildElement(p.type, 0, 0);
    const pos = canvasCenterFor(p.w, p.h);
    el.x = round2(pos.x); el.y = round2(pos.y);
    el.w = p.w; el.h = p.h;
    el.fill = makeFill({ mode: 'solid', color: p.color });
    el.borderRadius = p.radius || 0;
    if (p.stroke) el.stroke = makeStroke({ width: 2, color: p.stroke });
    if (p.type === 'line' || p.type === 'curve') el.line = makeLine({ width: 3, color: p.color });
    state.model.elements.push(el);
    renderAll(); setSelection([el.id]); commit(); useColor(p.color);
    toast('已插入 ' + p.label, 'success');
}

export function insertPresetText(p: TextPreset): void {
    const el = buildElement('text', 0, 0);
    const pos = canvasCenterFor(300, Math.max(40, p.size * 1.6));
    el.x = round2(pos.x); el.y = round2(pos.y);
    el.w = 300; el.h = Math.max(40, p.size * 1.6);
    el.text = makeText({ fontSize: p.size, fontWeight: p.weight, runs: [{ text: p.label }] });
    el.fill = makeFill({ mode: 'solid', color: p.color });
    state.model.elements.push(el);
    renderAll(); setSelection([el.id]); commit(); useColor(p.color);
    startTextEdit(el);
}

export function renderAssetPresets(): void {
    const sg = $('shapePresets'), vg = $('vectorShapePresets'), tg = $('textPresets');
    sg.textContent = ''; vg.textContent = ''; tg.textContent = '';
    const makeShapeBtn = (p: ShapePreset, host: HTMLElement): void => {
        const b = document.createElement('button');
        b.className = 'asset-item'; b.title = '插入' + p.label;
        b.appendChild(elementIconEl(p.type));
        const span = document.createElement('span'); span.textContent = p.label;
        b.appendChild(span);
        b.addEventListener('click', () => insertPresetShape(p));
        host.appendChild(b);
    };
    SHAPE_PRESETS.forEach(p => makeShapeBtn(p, sg));
    VECTOR_SHAPE_PRESETS.forEach(p => makeShapeBtn(p, vg));
    TEXT_PRESETS.forEach(p => {
        const b = document.createElement('button');
        b.className = 'text-preset';
        const t = document.createElement('span');
        t.textContent = p.label; t.style.fontSize = Math.min(p.size, 22) + 'px';
        t.style.fontWeight = String(p.weight); t.style.color = p.color;
        const lab = document.createElement('span'); lab.className = 'text-preset-label'; lab.textContent = p.size + 'px';
        b.appendChild(t); b.appendChild(lab);
        b.addEventListener('click', () => insertPresetText(p));
        tg.appendChild(b);
    });
}