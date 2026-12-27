import { state } from './state';
import { $, clamp, cloneStops, finite, round2 } from './utils';
import { makeFill, makeLine, selectedEls } from './model';
import { applyEffectTint, fillToCSS, lineHeightFor, sampleGradientStop } from './style';
import { applyLightColor } from './lighting';
import { getAABB } from './geometry';
import { syncElement } from './render';
import { scheduleCommit } from './history';
import { showOnly } from './panel';
import { currentLineStyle, currentWavyDash } from './interaction';
import { applyInlineStyle } from './richtext';
import { drawMeasure } from './measure';
import { syncPaintStrokeWidth } from './railstroke';
import { elCanFill } from './capabilities';
import type { AABB, CanvasElement, FillMode, GradientStop } from './types';

interface FillUnit { members: CanvasElement[]; fillable: CanvasElement[]; box: AABB }
function isFillableShape(el: CanvasElement): boolean {
    // 文字的 fill 即字形填充，同样支持纯色 / 渐变；其余类型统一复用能力表判定
    return !el.locked && (el.type === 'text' || elCanFill(el));
}
function fillUnits(els: readonly CanvasElement[]): FillUnit[] {
    const groups = new Map<string, CanvasElement[]>();
    els.forEach(el => {
        const key = el.groupId ? 'g:' + el.groupId : 'el:' + el.id;
        const members = groups.get(key);
        if (members) members.push(el);
        else groups.set(key, [el]);
    });
    return Array.from(groups.values()).map(members => {
        let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
        members.forEach(el => {
            const b = getAABB(el);
            left = Math.min(left, b.left); top = Math.min(top, b.top);
            right = Math.max(right, b.right); bottom = Math.max(bottom, b.bottom);
        });
        const box: AABB = { left, top, right, bottom, w: right - left, h: bottom - top,
            cx: (left + right) / 2, cy: (top + bottom) / 2 };
        return { members, fillable: members.filter(isFillableShape), box };
    }).filter(unit => unit.fillable.length > 0);
}
function unitGlobalStops(unit: FillUnit, provided?: readonly GradientStop[]): GradientStop[] {
    if (provided && provided.length >= 2) return cloneStops([...provided]);
    for (const el of unit.fillable) {
        if (el.fill.groupStops && el.fill.groupStops.length >= 2) return cloneStops(el.fill.groupStops);
        if (el.fill.stops && el.fill.stops.length >= 2) return cloneStops(el.fill.stops);
    }
    return [];
}
/** 把组级渐变映射到单个成员的本地 0–100%，使组合看起来是一整块渐变 */
function localGradientStops(unit: FillUnit, el: CanvasElement, global: GradientStop[], mode: FillMode, angle: number): GradientStop[] {
    if (unit.members.length <= 1 || mode !== 'linear') return cloneStops(global);
    const b = getAABB(el);
    const rad = angle * Math.PI / 180;
    const sin = Math.sin(rad), cos = Math.cos(rad);
    const dirX = sin, dirY = -cos;
    const groupLen = Math.abs(unit.box.w * sin) + Math.abs(unit.box.h * cos);
    const elLen = Math.abs(b.w * sin) + Math.abs(b.h * cos);
    if (groupLen < 0.001 || elLen < 0.001) return cloneStops(global);
    const proj = (b.cx - unit.box.cx) * dirX + (b.cy - unit.box.cy) * dirY;
    const p0 = 50 + (proj - elLen / 2) / groupLen * 100;
    const p1 = 50 + (proj + elLen / 2) / groupLen * 100;
    if (p1 - p0 < 0.001) return cloneStops(global);
    const out: GradientStop[] = [{ ...sampleGradientStop(global, p0), pos: 0 }];
    global.forEach(s => {
        if (s.pos > p0 + 0.001 && s.pos < p1 - 0.001) {
            out.push({ ...s, pos: round2((s.pos - p0) / (p1 - p0) * 100) });
        }
    });
    out.push({ ...sampleGradientStop(global, p1), pos: 100 });
    return out;
}
function applyUnitGradient(unit: FillUnit, mode: FillMode, angle: number, posX: number, posY: number, global: GradientStop[]): void {
    if (global.length < 2) return;
    unit.fillable.forEach(el => {
        const b = getAABB(el);
        el.fill.enabled = true;
        el.fill.mode = mode;
        el.fill.angle = angle;
        if (unit.members.length > 1 && (mode === 'radial' || mode === 'conic')) {
            el.fill.posX = clamp((unit.box.cx - b.left) / Math.max(1, b.w) * 100, 0, 100);
            el.fill.posY = clamp((unit.box.cy - b.top) / Math.max(1, b.h) * 100, 0, 100);
        } else {
            el.fill.posX = posX;
            el.fill.posY = posY;
        }
        el.fill.stops = localGradientStops(unit, el, global, mode, angle);
        el.fill.start = el.fill.stops[0].color;
        el.fill.end = el.fill.stops[el.fill.stops.length - 1].color;
        if (unit.members.length > 1) el.fill.groupStops = cloneStops(global);
        else delete el.fill.groupStops;
        syncElement(el.id);
    });
}
export function updateCanvasBg(source?: string): void {
    const c = state.model.canvas;
    const mode = $<HTMLSelectElement>('bgType').value as FillMode;
    if (mode === 'radial') $('bgAngleRow').style.display = 'none';
    else $('bgAngleRow').style.display = 'flex';
    $('bgPosRow').style.display = (mode === 'radial' || mode === 'conic') ? 'flex' : 'none';
    if (source === 'slider') $<HTMLInputElement>('gradAngleInput').value = $<HTMLInputElement>('gradAngle').value;
    if (source === 'number') $<HTMLInputElement>('gradAngle').value = $<HTMLInputElement>('gradAngleInput').value;
    const start = $<HTMLInputElement>('gradStart').value;
    const end = $<HTMLInputElement>('gradEnd').value;
    const prevStops = c.background.stops;
    // 保留画布背景已有的多色标，仅同步首尾色，避免改色/切模式时丢掉中间色标
    const stops = prevStops && prevStops.length >= 2
        ? prevStops.map((s, i) => i === 0 ? { ...s, color: start } : i === prevStops.length - 1 ? { ...s, color: end } : { ...s })
        : undefined;
    c.background = makeFill({
        mode,
        color: $<HTMLInputElement>('bgColorPicker').value,
        start,
        end,
        stops,
        angle: $<HTMLInputElement>('gradAngle').value,
        posX: $<HTMLInputElement>('gradPosX').value,
        posY: $<HTMLInputElement>('gradPosY').value
    });
    $('canvas').style.background = fillToCSS(c.background);
    scheduleCommit();
}

export function toggleBgMode(): void {
    const mode = $<HTMLSelectElement>('bgType').value as FillMode;
    showOnly(mode);
    updateCanvasBg();
}

export function updateElementBackground(source?: string): void {
    if (source === 'slider') $<HTMLInputElement>('elGradAngleInput').value = $<HTMLInputElement>('elGradAngle').value;
    if (source === 'number') $<HTMLInputElement>('elGradAngle').value = $<HTMLInputElement>('elGradAngleInput').value;
    const mode = $<HTMLSelectElement>('elBgType').value as FillMode;
    const angle = clamp(finite($<HTMLInputElement>('elGradAngleInput').value, 90), 0, 360);
    const posX = clamp(finite($<HTMLInputElement>('elGradPosX').value, 50), 0, 100);
    const posY = clamp(finite($<HTMLInputElement>('elGradPosY').value, 50), 0, 100);
    fillUnits(selectedEls()).forEach(unit => {
        if (mode === 'solid') {
            unit.fillable.forEach(e => {
                e.fill.enabled = true;
                e.fill.mode = mode;
                e.fill.angle = angle;
                e.fill.posX = posX;
                e.fill.posY = posY;
                delete e.fill.groupStops;
                syncElement(e.id);
            });
            return;
        }
        applyUnitGradient(unit, mode, angle, posX, posY, unitGlobalStops(unit));
    });
    scheduleCommit();
}
/** 渐变色标编辑：按组合整体映射，未组合物件各自写入 */
export function updateElementGradientStops(stops: GradientStop[]): void {
    if (stops.length < 2) return;
    fillUnits(selectedEls()).forEach(unit => {
        const source = unit.fillable[0];
        applyUnitGradient(unit, source.fill.mode, source.fill.angle, source.fill.posX, source.fill.posY, cloneStops(stops));
    });
    scheduleCommit(120);
}

export function toggleElBgMode(): void {
    const mode = $<HTMLSelectElement>('elBgType').value as FillMode;
    state.elBgMode = mode;
    $('elBgSolidControls').style.display = mode === 'solid' ? 'block' : 'none';
    $('elBgGradientControls').style.display = mode === 'solid' ? 'none' : 'block';
    $('elAngleRow').style.display = mode === 'radial' ? 'none' : 'flex';
    $('elPosRow').style.display = (mode === 'radial' || mode === 'conic') ? 'flex' : 'none';
    updateElementBackground();
}

export function updateElementColor(): void {
    const v = $<HTMLInputElement>('elColorInput').value;
    if (state.isTextEditing) { applyInlineStyle('color', v); return; }
    const els = selectedEls().filter(e => !e.locked);
    els.forEach(e => {
        if (e.type === 'text') {
            e.fill.enabled = true;
            e.fill.mode = 'solid';
            e.fill.color = v;
            e.text!.runs.forEach(r => { r.color = ''; });
        } else if (e.type === 'line') {
            e.line!.color = v;
            // 给渐变线条涂纯色时回到实色，避免颜色输入框看似无效
            if (e.stroke) e.stroke.gradient = null;
        } else if (e.type === 'curve') {
            const c = e.curve;
            if (c && c.closed && c.filled && e.fill.enabled) {
                // 闭合填充曲线（如二维码连通块）：主色输入框改填充色
                e.fill.mode = 'solid';
                e.fill.color = v;
            } else {
                e.line!.color = v;
            }
        } else {
            e.fill.enabled = true;
            if (!applyLightColor(e, v) && !applyEffectTint(e, v)) e.fill.color = v;
        }
        syncElement(e.id);
    });
    scheduleCommit();
}

export function updateLineStyle(source?: string): void {
    if (source === 'slider') $<HTMLInputElement>('lineWidthInput').value = $<HTMLInputElement>('lineWidthRange').value;
    if (source === 'number') $<HTMLInputElement>('lineWidthRange').value = $<HTMLInputElement>('lineWidthInput').value;
    if (source === 'wavySlider') $<HTMLInputElement>('wavyAmpInput').value = $<HTMLInputElement>('wavyAmpRange').value;
    if (source === 'wavyNumber') $<HTMLInputElement>('wavyAmpRange').value = $<HTMLInputElement>('wavyAmpInput').value;
    if (source === 'wavyFreqSlider') $<HTMLInputElement>('wavyFreqInput').value = $<HTMLInputElement>('wavyFreqRange').value;
    if (source === 'wavyFreqNumber') $<HTMLInputElement>('wavyFreqRange').value = $<HTMLInputElement>('wavyFreqInput').value;
    const style = currentLineStyle();
    $('wavyControlRow').style.display = style === 'wavy' ? 'flex' : 'none';
    $('wavyFreqRow').style.display = style === 'wavy' ? 'flex' : 'none';
    $('wavyDashRow').style.display = style === 'wavy' ? 'flex' : 'none';
    const sample = selectedEls().find(e => !e.locked && (e.type === 'line' || e.type === 'curve'));
    const ln = makeLine({
        style, width: $<HTMLInputElement>('lineWidthInput').value,
        color: sample ? sample.line!.color : $<HTMLInputElement>('elColorInput').value,
        wavyAmp: $<HTMLInputElement>('wavyAmpInput').value,
        wavyFreq: $<HTMLInputElement>('wavyFreqInput').value,
        lineCap: currentLineCapMode(),
        dash: currentWavyDash()
    });
    selectedEls().filter(e => !e.locked && (e.type === 'line' || e.type === 'curve')).forEach(e => {
        const next = Object.assign({}, ln, { startCap: e.line!.startCap, endCap: e.line!.endCap });
        if (e.type === 'curve' && next.style === 'wavy') next.style = 'solid';
        if (e.type === 'curve' && e.curve) e.curve.lineCap = currentLineCapMode();
        e.line = next;
        syncElement(e.id);
        if (e.type === 'line') $<HTMLInputElement>('geoH').value = String(Math.round(lineHeightFor(e)));
    });
    drawMeasure();
    syncPaintStrokeWidth();
    scheduleCommit();
}

export function currentLineCapMode(): 'round' | 'butt' {
    const b = document.querySelector('#lineCapModeSeg .line-style-btn.active');
    return (b ? b.getAttribute('data-arg') : 'round') === 'butt' ? 'butt' : 'round';
}
export function syncLineCapModeSeg(mode: 'round' | 'butt'): void {
    document.querySelectorAll('#lineCapModeSeg .line-style-btn').forEach(b => {
        const on = b.getAttribute('data-arg') === mode;
        b.classList.toggle('active', on);
        b.setAttribute('aria-checked', String(on));
    });
}
export function setLineCapMode(mode: string): void {
    if (mode !== 'round' && mode !== 'butt') return;
    syncLineCapModeSeg(mode);
    updateLineStyle();
}

export function updateElementOpacity(): void {
    const v = clamp(finite($<HTMLInputElement>('opacityInput').value, 100), 0, 100);
    $('opacityVal').textContent = v + '%';
    selectedEls().filter(e => !e.locked).forEach(e => { e.opacity = v / 100; syncElement(e.id); });
    scheduleCommit();
}
