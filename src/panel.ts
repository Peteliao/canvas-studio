/* 面板回填：属性检查器与画布设置 */
import type { CanvasElement, Fill, FillMode, GradientStop } from './types';
import { state } from './state';
import { $, $opt, clamp, cloneStops, finite, round1, setIcon } from './utils';
import { selectedEls, makeFill, makeStroke, makeTransparency } from './model';
import { fillStops, lineHeightFor } from './style';
import { syncLineCapModeSeg } from './styles';
import { setCurveGradientStops, setFillGradientStops, getCurveGradientStops, setCurveStrokeGradientStops, getCurveStrokeGradientStops } from './gradeditor';
import { syncElement, updateTextStats } from './render';
import { isWholeTextBold, isWholeTextItalic, isWholeTextUnderline } from './text-baseline';
import { matchFontOption } from './font-core';
import { scheduleCommit, commit } from './history';
import { syncPivotInputs, syncLineStyleSeg, syncWavyDashSeg, updateCurveNodePanel } from './interaction';
import { refreshStudioUI } from './tools';
import { syncStyleControls, syncColorField, defaultStrokeStops } from './swatches';
import { syncPaintStrokeWidth } from './railstroke';
import { syncShapeParamPanel } from './shapepanel';
import { syncLightPanel } from './lightpanel';
import { syncLinkTools } from './linked';
import { renderComponentLibrary } from './components';
import { defaultTransparency, drawTransparencyGuides, invertTransparency as invertTransparencyModel, supportsTransparency, transparencyAlphas } from './transparency';
import { syncLineCapControls } from './linecap-ui';
import { imageFitOf } from './image-fit';
import { elementCapabilities } from './capabilities';
import { syncTablePanel } from './tablepanel';
import { syncDimensionPanel } from './dimensionpanel';

/** 输入框聚焦编辑时不回填 value，避免清空、负号或小数点被旧值覆盖 */
function setInputValue(id: string, value: string): HTMLInputElement {
    const input = $<HTMLInputElement>(id);
    if (document.activeElement !== input) input.value = value;
    return input;
}

export function showOnly(mode: FillMode): void {
    $('bgSolidControls').style.display = mode === 'solid' ? 'flex' : 'none';
    $('bgGradientControls').style.display = mode === 'solid' ? 'none' : 'block';
    $('bgAngleRow').style.display = mode === 'radial' ? 'none' : 'flex';
    $('bgPosRow').style.display = (mode === 'radial' || mode === 'conic') ? 'flex' : 'none';
}
export function syncBackgroundControls(): void {
    const f = state.model.canvas.background;
    $<HTMLSelectElement>('bgType').value = f.mode;
    $<HTMLInputElement>('bgColorPicker').value = f.color;
    setInputValue('bgColorHex', f.color.toUpperCase());
    setInputValue('gradStart', f.start);
    setInputValue('gradEnd', f.end);
    setInputValue('gradAngle', String(f.angle));
    setInputValue('gradAngleInput', String(f.angle));
    setInputValue('gradPosX', String(f.posX));
    setInputValue('gradPosY', String(f.posY));
    showOnly(f.mode);
    const btn = $('btnCanvasLock');
    state.canvasRatioLocked = !!state.model.canvas.lockedRatio;
    state.canvasRatio = state.model.canvas.w / state.model.canvas.h;
    btn.classList.toggle('active', state.canvasRatioLocked);
    setIcon(btn, state.canvasRatioLocked ? 'link' : 'unlink');
}
export function syncElBackgroundControls(f: Fill): void {
    const viewFill = f.groupStops && f.groupStops.length >= 2 ? { ...f, stops: f.groupStops } : f;
    $<HTMLSelectElement>('elBgType').value = f.mode;
    $<HTMLInputElement>('elColorInput').value = f.color;
    setInputValue('elColorHex', f.color.toUpperCase());
    const alphaInput = setInputValue('elAlphaInput', String(Math.round(clamp(finite(f.alpha, 1), 0, 1) * 100)));
    $('elAlphaVal').textContent = alphaInput.value + '%';
    setFillGradientStops(fillStops(viewFill));
    setInputValue('elGradAngle', String(f.angle));
    setInputValue('elGradAngleInput', String(f.angle));
    setInputValue('elGradPosX', String(f.posX));
    setInputValue('elGradPosY', String(f.posY));
    state.elBgMode = f.mode;
    $('elBgSolidControls').style.display = f.mode === 'solid' ? 'block' : 'none';
    $('elBgGradientControls').style.display = f.mode === 'solid' ? 'none' : 'block';
    $('elAngleRow').style.display = f.mode === 'radial' ? 'none' : 'flex';
    $('elPosRow').style.display = (f.mode === 'radial' || f.mode === 'conic') ? 'flex' : 'none';
}

export type TransparencyPanelField = 'mode' | 'start' | 'end' | 'step' | 'angle' | 'posX' | 'posY' | 'startAlpha' | 'endAlpha';

export function expandTransparencyPanel(): void {
    $('transparencyBlock').classList.remove('collapsed');
}

export function syncTransparencyControls(el: CanvasElement | null): void {
    const fallback = selectedEls().filter(supportsTransparency)[0];
    const displayEl = el && supportsTransparency(el) ? el : fallback;
    const t = displayEl && displayEl.transparency ? displayEl.transparency : null;
    $<HTMLSelectElement>('transparencyMode').value = t ? t.mode : '';
    $('transparencyControls').style.opacity = t ? '1' : '.55';
    (['transparencyStart', 'transparencyEnd', 'transparencyStep', 'transparencyStepRange',
        'transparencyAngle', 'transparencyAngleNum', 'transparencyPosX', 'transparencyPosY',
        'transparencyStartAlpha', 'transparencyStartAlphaRange', 'transparencyEndAlpha', 'transparencyEndAlphaRange'] as const)
        .forEach(id => { $<HTMLInputElement>(id).disabled = !t; });
    $<HTMLButtonElement>('btnTransparencyInvert').disabled = !t;
    $('transparencyAngleRow').style.display = (t && t.mode !== 'radial') ? 'flex' : 'none';
    $('transparencyPosRow').style.display = (t && t.mode === 'radial') ? 'flex' : 'none';
    if (!t) return;
    const alphas = transparencyAlphas(t);
    setInputValue('transparencyStart', String(t.start));
    setInputValue('transparencyEnd', String(t.end));
    setInputValue('transparencyStep', String(t.step));
    setInputValue('transparencyStepRange', String(t.step));
    setInputValue('transparencyAngle', String(t.angle));
    setInputValue('transparencyAngleNum', String(t.angle));
    setInputValue('transparencyPosX', String(round1(t.posX)));
    setInputValue('transparencyPosY', String(round1(t.posY)));
    const sPct = String(Math.round(alphas.startAlpha * 100));
    const ePct = String(Math.round(alphas.endAlpha * 100));
    setInputValue('transparencyStartAlpha', sPct);
    setInputValue('transparencyStartAlphaRange', sPct);
    setInputValue('transparencyEndAlpha', ePct);
    setInputValue('transparencyEndAlphaRange', ePct);
}

export function updateTransparency(field: TransparencyPanelField): void {
    const targets = selectedEls().filter(supportsTransparency);
    if (!targets.length) return;
    const numVal = (id: string, fallback: number): number => finite($<HTMLInputElement>(id).value, fallback);
    if (field === 'mode') {
        const mode = $<HTMLSelectElement>('transparencyMode').value;
        targets.forEach(el => {
            if (!mode) el.transparency = null;
            else el.transparency = makeTransparency({ ...(el.transparency || defaultTransparency()), mode });
        });
        if (mode) expandTransparencyPanel();
    } else {
        targets.forEach(el => {
            if (!el.transparency) el.transparency = defaultTransparency();
            const t = el.transparency;
            if (field === 'start') t.start = Math.min(clamp(numVal('transparencyStart', 0), -200, 300), t.end - 1);
            else if (field === 'end') t.end = Math.max(clamp(numVal('transparencyEnd', 100), -200, 300), t.start + 1);
            else if (field === 'step') t.step = clamp(numVal('transparencyStep', 10), 1, 50);
            else if (field === 'angle') t.angle = clamp(numVal('transparencyAngleNum', 0), 0, 360);
            else if (field === 'posX') t.posX = clamp(numVal('transparencyPosX', 50), 0, 100);
            else if (field === 'posY') t.posY = clamp(numVal('transparencyPosY', 50), 0, 100);
            else if (field === 'startAlpha') t.startAlpha = clamp(numVal('transparencyStartAlpha', 100), 0, 100) / 100;
            else if (field === 'endAlpha') t.endAlpha = clamp(numVal('transparencyEndAlpha', 0), 0, 100) / 100;
        });
    }
    targets.forEach(el => syncElement(el.id));
    syncTransparencyControls(targets[0]);
    drawTransparencyGuides();
    scheduleCommit(120);
}

export function clearSelectedTransparency(): void {
    const targets = selectedEls().filter(supportsTransparency);
    if (!targets.length) return;
    targets.forEach(el => { el.transparency = null; syncElement(el.id); });
    syncTransparencyControls(targets[0]);
    drawTransparencyGuides();
    commit();
}

/** 一键反相：交换选中元素（支持多选）透明渐变的起点与终点不透明度 */
export function invertSelectedTransparency(): void {
    const targets = selectedEls().filter(supportsTransparency);
    if (!targets.length) return;
    targets.forEach(el => {
        if (!el.transparency) el.transparency = defaultTransparency();
        invertTransparencyModel(el.transparency);
        syncElement(el.id);
    });
    syncTransparencyControls(targets[0]);
    drawTransparencyGuides();
    commit();
}
/* -------------------- 曲线填充 / 描边面板（仅曲线） -------------------- */
export function syncCurveFillControls(el: CanvasElement | null): void {
    const isCurve = !!(el && el.type === 'curve');
    $('shapeFillControls').style.display = isCurve ? 'none' : 'block';
    $('curveFillControls').style.display = isCurve ? 'block' : 'none';
    if (!isCurve || !el) return;
    const f = el.fill, c = el.curve!;
    $<HTMLInputElement>('curveFillEnabled').checked = !!c.filled;
    $<HTMLInputElement>('curveFillEnabled').disabled = !c.closed || !!el.locked;
    $<HTMLSelectElement>('curveFillMode').value = f.mode;
    $<HTMLInputElement>('curveFillColor').value = f.color;
    setInputValue('curveFillHex', f.color.toUpperCase());
    setCurveGradientStops(fillStops(f));
    setInputValue('curveFillAngle', String(f.angle));
    $('curveFillAngleVal').textContent = Math.round(f.angle) + '°';
    setInputValue('curveFillPosX', String(round1(f.posX)));
    setInputValue('curveFillPosY', String(round1(f.posY)));
    setInputValue('curveFillAlpha', String(Math.round(f.alpha * 100)));
    $('curveFillAlphaVal').textContent = Math.round(f.alpha * 100) + '%';
    $<HTMLInputElement>('curveStrokeEnabled').checked = c.strokeOn !== false;
    syncColorField('curveStrokeColor', 'curveStrokeHex', el.line!.color);
    const sg = el.stroke?.gradient || null;
    $<HTMLSelectElement>('curveStrokePaintMode').value = sg ? sg.mode : 'solid';
    $('curveStrokeGradientControls').style.display = sg ? 'block' : 'none';
    setInputValue('curveStrokeGradAngle', String(sg ? Math.round(sg.angle) : 45));
    setInputValue('curveStrokeGradAngleNum', String(sg ? Math.round(sg.angle) : 45));
    setInputValue('curveStrokeGradPosX', String(sg ? Math.round(sg.posX) : 50));
    setInputValue('curveStrokeGradPosY', String(sg ? Math.round(sg.posY) : 50));
    setCurveStrokeGradientStops(sg ? sg.stops : defaultStrokeStops(el.line!.color));
    const grad = f.mode !== 'solid';
    $('curveFillSolidRow').style.display = grad ? 'none' : 'flex';
    $('curveFillGradControls').style.display = grad ? 'block' : 'none';
    $('curveFillPosRow').style.display = (f.mode === 'radial' || f.mode === 'conic') ? 'flex' : 'none';
}
export function updateCurveFill(): void {
    const el = selectedEls().find(e => e.type === 'curve' && !e.locked);
    if (!el) return;
    const stops = getCurveGradientStops();
    const f = makeFill({
        mode: $<HTMLSelectElement>('curveFillMode').value,
        color: $<HTMLInputElement>('curveFillColor').value,
        stops,
        angle: $<HTMLInputElement>('curveFillAngle').value,
        posX: clamp(finite($<HTMLInputElement>('curveFillPosX').value, 50), 0, 100),
        posY: clamp(finite($<HTMLInputElement>('curveFillPosY').value, 50), 0, 100),
        alpha: Number($<HTMLInputElement>('curveFillAlpha').value) / 100
    });
    el.fill = f;
    el.curve!.filled = $<HTMLInputElement>('curveFillEnabled').checked && el.curve!.closed;
    setInputValue('curveFillHex', f.color.toUpperCase());
    $('curveFillAngleVal').textContent = Math.round(f.angle) + '°';
    $('curveFillAlphaVal').textContent = Math.round(Number($<HTMLInputElement>('curveFillAlpha').value)) + '%';
    const grad = f.mode !== 'solid';
    $('curveFillSolidRow').style.display = grad ? 'none' : 'flex';
    $('curveFillGradControls').style.display = grad ? 'block' : 'none';
    $('curveFillPosRow').style.display = (f.mode === 'radial' || f.mode === 'conic') ? 'flex' : 'none';
    syncElement(el.id);
    scheduleCommit();
}
export function updateCurveGradientStops(stops: GradientStop[]): void {
    const el = selectedEls().find(e => e.type === 'curve' && !e.locked);
    if (!el || stops.length < 2) return;
    el.fill.stops = cloneStops(stops);
    el.fill.start = stops[0].color;
    el.fill.end = stops[stops.length - 1].color;
    syncElement(el.id);
    scheduleCommit(120);
}
export function updateCurveStroke(): void {
    const el = selectedEls().find(e => e.type === 'curve' && !e.locked);
    if (!el) return;
    const color = $<HTMLInputElement>('curveStrokeColor').value;
    const mode = $<HTMLSelectElement>('curveStrokePaintMode').value as FillMode;
    el.curve!.strokeOn = $<HTMLInputElement>('curveStrokeEnabled').checked;
    el.line!.color = color;
    const prev = el.stroke || makeStroke(null);
    let gradient = null;
    if (mode !== 'solid') {
        const stops = getCurveStrokeGradientStops();
        gradient = {
            mode,
            stops: stops.length >= 2 ? stops : defaultStrokeStops(color),
            angle: clamp(finite($<HTMLInputElement>('curveStrokeGradAngle').value, 45), 0, 360),
            posX: clamp(finite($<HTMLInputElement>('curveStrokeGradPosX').value, 50), 0, 100),
            posY: clamp(finite($<HTMLInputElement>('curveStrokeGradPosY').value, 50), 0, 100)
        };
    }
    el.stroke = Object.assign({}, prev, { color, gradient });
    setInputValue('curveStrokeHex', color.toUpperCase());
    $('curveStrokeGradientControls').style.display = gradient ? 'block' : 'none';
    syncElement(el.id);
    scheduleCommit();
}
export function updateCurveStrokeGradientStops(stops: GradientStop[]): void {
    const el = selectedEls().find(e => e.type === 'curve' && !e.locked);
    if (!el || stops.length < 2) return;
    const prev = el.stroke || makeStroke(null);
    const base = prev.gradient || { mode: 'linear' as const, stops: defaultStrokeStops(el.line!.color), angle: 45, posX: 50, posY: 50 };
    el.stroke = Object.assign({}, prev, { gradient: Object.assign({}, base, { stops: cloneStops(stops) }) });
    syncElement(el.id);
    scheduleCommit(120);
}

/** 由统一能力表驱动外观卡片显隐与禁用（角点处理统一归入「形状参数」卡片） */
function syncAppearanceVisibility(els: readonly CanvasElement[]): void {
    if (!els.length) return;
    const cap = elementCapabilities(els);
    $('appearanceBlock').style.display = 'block';
    $('elementOpacityRow').style.display = cap.canBlendOpacity ? 'flex' : 'none';
    $('styleBlock').style.display = 'block';
    $('styleStrokeControls').style.display = cap.canStroke ? 'block' : 'none';
    $('styleShadowControls').style.display = cap.canShadow ? 'block' : 'none';
    $('elBgModeRow').style.display = cap.canFill ? 'flex' : 'none';
    $('elFillColorRow').style.display = cap.canFill ? 'flex' : 'none';
    $('elFillAlphaRow').style.display = cap.canFillAlpha ? 'flex' : 'none';

    if (cap.allLight) {
        $('shapeFillControls').style.display = 'none';
        $('curveFillControls').style.display = 'none';
        return;
    }
    if (cap.allBitmapImage) {
        // 普通位图不支持自定义底色填充；保留填充透明度、元素不透明度（角点在「形状参数」卡片）
        $('shapeFillControls').style.display = 'block';
        $('curveFillControls').style.display = 'none';
        $('elBgSolidControls').style.display = 'block';
        $('elBgGradientControls').style.display = 'none';
    }
    // 通用描边控件禁用口径由能力表统一给出
    ['strokeColor', 'strokeWidth', 'strokeWidthInput', 'strokeStyle'].forEach(id => {
        $<HTMLInputElement>(id).disabled = !cap.canStrokeAlign;
    });
    $<HTMLSelectElement>('strokePaintMode').disabled = !cap.canStrokeGradient;
    $<HTMLSelectElement>('elBgType').disabled = !cap.canFill;
}

function syncLineSpecificControls(el: CanvasElement | null): void {
    if (!el || (el.type !== 'line' && el.type !== 'curve')) {
        syncLineCapControls(null);
        return;
    }
    const isLine = el.type === 'line', isCurve = el.type === 'curve';
    const ln = el.line!;
    $('linePanelTitle').textContent = isCurve ? '曲线样式' : '线条样式';
    $('lineStyleSeg').classList.toggle('no-wavy', isCurve);
    syncLineStyleSeg(ln.style);
    setInputValue('lineWidthRange', String(round1(ln.width)));
    setInputValue('lineWidthInput', String(round1(ln.width)));
    setInputValue('wavyAmpRange', String(ln.wavyAmp));
    setInputValue('wavyAmpInput', String(ln.wavyAmp));
    setInputValue('wavyFreqRange', String(ln.wavyFreq ?? 1));
    setInputValue('wavyFreqInput', String(ln.wavyFreq ?? 1));
    $('wavyControlRow').style.display = ln.style === 'wavy' ? 'flex' : 'none';
    $('wavyFreqRow').style.display = ln.style === 'wavy' ? 'flex' : 'none';
    $('wavyDashRow').style.display = ln.style === 'wavy' ? 'flex' : 'none';
    syncLineCapModeSeg(isCurve ? (el.curve?.lineCap || 'butt') : (ln.lineCap || 'round'));
    syncWavyDashSeg(ln.dash);
    $<HTMLInputElement>('elColorInput').value = ln.color;
    setInputValue('elColorHex', ln.color.toUpperCase());
    syncLineCapControls(isLine || !el.curve?.closed ? el : null);
}

function syncTextSpecificControls(el: CanvasElement): void {
    const t = el.text!;
    setInputValue('fontSizeInput', String(t.fontSize));
    setInputValue('lineHeightInput', String(t.lineHeight));
    setInputValue('lineSpacingInput', String(t.lineSpacing));
    setInputValue('letterSpacingInput', String(t.letterSpacing));
    setInputValue('paraSpacingInput', String(t.paraSpacing));
    setInputValue('textIndentInput', String(t.indent));
    const sel = $<HTMLSelectElement>('fontFamilyInput');
    // 清理上次回显临时插入的缺失字体项，再按「家族|字重」匹配
    sel.querySelectorAll('option[data-missing-font]').forEach(o => o.remove());
    const picked = matchFontOption(Array.from(sel.options).map(o => o.value), t.fontFamily, t.fontWeight);
    if (picked.missing) {
        // 项目使用本机未安装 / 缺失的自定义字体时，不静默跳回「默认」，临时插入并选中缺失提示项
        const opt = document.createElement('option');
        opt.value = picked.value;
        opt.textContent = `${t.fontFamily}（缺失/外部字体）`;
        opt.dataset.missingFont = '1';
        sel.appendChild(opt);
    }
    sel.value = picked.value;
    $('btnBold').classList.toggle('active', isWholeTextBold(t));
    $('btnItalic').classList.toggle('active', isWholeTextItalic(t));
    $('btnUnderline').classList.toggle('active', isWholeTextUnderline(t));
    (['left', 'center', 'right', 'justify'] as const).forEach(a => $('btnAlign' + a[0].toUpperCase() + a.slice(1)).classList.toggle('active', t.align === a));
    $<HTMLSelectElement>('textSizeMode').value = t.sizeMode || 'fixed';
    $<HTMLSelectElement>('fontWeightInput').value = String(t.fontWeight);
    updateTextStats(el);
}

export function updatePropPanel(el: CanvasElement | null): void {
    if (!el) return;
    setInputValue('geoX', String(Math.round(el.x)));
    setInputValue('geoY', String(Math.round(el.y)));
    setInputValue('geoW', String(Math.round(el.w)));
    setInputValue('geoH', String(Math.round(el.type === 'line' ? lineHeightFor(el) : el.h)));
    setInputValue('geoR', String(Math.round(el.rotation)));
    syncPivotInputs(el);
    $<HTMLInputElement>('chkExportVisible').checked = el.exportVisible;
    const opacity = Math.round(el.opacity * 100);
    setInputValue('opacityInput', String(opacity));
    $('opacityVal').textContent = opacity + '%';
    syncTransparencyControls(el);
    syncElBackgroundControls(el.fill);

    const isCurve = el.type === 'curve', isText = el.type === 'text';
    const isLight = !!el.light, isImage = el.type === 'image' && !!el.image;
    $('imageSpecific').style.display = isImage ? 'block' : 'none';
    if (isImage) {
        const sel = $<HTMLSelectElement>('imageFitSelect');
        sel.value = imageFitOf(el.image);
        sel.disabled = !!el.locked;
    }
    const cap = elementCapabilities([el]);
    syncCurveFillControls(el);
    syncAppearanceVisibility([el]);
    const showLine = cap.canStrokeLineCaps;
    $('lineSpecific').style.display = showLine ? 'block' : 'none';
    $('textSpecific').style.display = isText ? 'block' : 'none';
    // 线条/曲线的颜色与粗细由专属面板控制；通用控件的禁用口径由能力表统一给出
    if (showLine) syncLineSpecificControls(el);
    else syncLineCapControls(null);
    updateCurveNodePanel(isCurve && !isLight ? el : null);
    if (isText) syncTextSpecificControls(el);
    syncShapeParamPanel(isLight ? null : el);
    syncLightPanel();
    syncTablePanel();
    syncDimensionPanel();
}
function syncContextbarOverflowUI(): void {
    const main = document.getElementById('contextbarMain');
    const bar = document.querySelector<HTMLElement>('.contextbar');
    if (main && bar) bar.classList.toggle('contextbar-overflowing', main.scrollWidth > main.clientWidth + 2);
}

export function updateUI(): void {
    const n = state.selection.length;
    $('selectionPanel').style.display = n > 0 ? 'block' : 'none';
    $('emptyHint').style.display = n > 0 ? 'none' : 'block';
    const ehTitle = $('emptyHint').querySelector<HTMLElement>('.empty-title');
    const ehDesc = $('emptyHint').querySelector<HTMLElement>('.empty-desc');
    if (ehTitle && ehDesc) {
        const actions = $('emptyHint').querySelector<HTMLElement>('.empty-actions');
        if (n === 0 && state.guideSel) {
            ehTitle.textContent = '辅助线已选中';
            ehDesc.textContent = '拖动移动 · 拖回标尺或 Delete 删除 · 双击或浮控输入角度旋转';
            if (actions) actions.hidden = true;
        } else {
            ehTitle.textContent = '未选中元素';
            ehDesc.textContent = '从左侧工具架插入元素，或点击画布上的元素开始编辑';
            if (actions) actions.hidden = false;
        }
    }
    const selEls = selectedEls();
    const hasGroupRel = selEls.some(e => !!e.groupId);
    const hasLinkRel = selEls.some(e => !!e.linkId);
    $opt('selectionStrip')?.classList.toggle('has-selection', n > 0);
    $('alignTools').style.display = n > 0 ? 'flex' : 'none';
    $('distributeTools').style.display = n >= 3 ? 'flex' : 'none';
    $('booleanTools').style.display = n > 1 ? 'flex' : 'none';
    // 单选不再铺开「组合/关联副本」整组不可用按钮；有相关选中或组合/关联关系时才显示，减少上下文条拥挤
    $('groupTools').style.display = (n >= 2 || hasGroupRel) ? 'flex' : 'none';
    $('linkTools').style.display = (n >= 2 || hasLinkRel) ? 'flex' : 'none';
    const componentElements = selectedEls().filter(el => !!el.componentId);
    $('componentTools').style.display = n > 0 ? 'flex' : 'none';
    $('btnCreateComponent').classList.toggle('unavailable', !n || selectedEls().some(el => !!el.componentId));
    $('btnDetachComponent').classList.toggle('unavailable', !componentElements.length);
    const groupBtn = $('btnGroupSelected');
    groupBtn.classList.toggle('unavailable', n < 2);
    groupBtn.title = n < 2 ? '至少选中两个物件后可组合（Ctrl+G）' : '组合后点击任一成员会同时选中整组（Ctrl+G）';
    const hasGroup = hasGroupRel;
    const ungroupBtn = $('btnUngroup');
    ungroupBtn.classList.toggle('unavailable', !hasGroup);
    ungroupBtn.title = hasGroup ? '解组所选组合（Ctrl+Shift+G）' : '所选物件不在任何组合中';
    syncLinkTools();
    $('selCountBadge').textContent = String(n);
    refreshStudioUI();
    syncPaintStrokeWidth();
    if (state.activeTab === 'assets') renderComponentLibrary();
    if (!n) { syncTablePanel(); syncContextbarOverflowUI(); return; }
    syncContextbarOverflowUI();
    const els = selectedEls();
    if (!els.length) return;
    const first = els[0];
    const allLocked = els.every(e => e.locked);
    setIcon($('btnLockToggle'), allLocked ? 'lock' : 'unlock');
    $('singlePropControls').style.display = n === 1 ? 'block' : 'none';
    if (n === 1) {
        updatePropPanel(first);
    } else {
        // 多选统一先复位类型面板，再用首个选中元素回填公共参数，避免上一次单选状态残留
        const cap = elementCapabilities(els);
        syncCurveFillControls(null);
        $('lineSpecific').style.display = cap.allLine ? 'block' : 'none';
        $('textSpecific').style.display = cap.allText ? 'block' : 'none';
        $('imageSpecific').style.display = 'none';
        updateCurveNodePanel(null);
        if (cap.allLine) syncLineSpecificControls(first);
        else syncLineCapControls(null);
        if (cap.allText) syncTextSpecificControls(first);

        const opacity = Math.round(first.opacity * 100);
        setInputValue('opacityInput', String(opacity));
        $('opacityVal').textContent = opacity + '%';
        syncElBackgroundControls(first.fill);
        syncTransparencyControls(first);
        syncAppearanceVisibility(els);
        syncShapeParamPanel(null);
        syncLightPanel();
        syncTablePanel();
    syncDimensionPanel();
    }
    syncStyleControls();
}
