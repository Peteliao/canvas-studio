/* 面板回填：属性检查器与画布设置 */
import type { CanvasElement, Fill, FillMode, GradientStop } from './types';
import { state } from './state';
import { $, clamp, cloneStops, finite, round1, setIcon } from './utils';
import { getEl, selectedEls, makeFill, makeStroke, makeTransparency } from './model';
import { fillStops, lineHeightFor } from './style';
import { setCurveGradientStops, setFillGradientStops, getCurveGradientStops, setCurveStrokeGradientStops, getCurveStrokeGradientStops } from './gradeditor';
import { syncElement, updateTextStats } from './render';
import { isWholeTextBold, isWholeTextItalic, isWholeTextUnderline } from './text-baseline';
import { matchFontOption } from './font-core';
import { scheduleCommit, commit } from './history';
import { syncPivotInputs, syncLineStyleSeg, syncWavyDashSeg, updateCurveNodePanel } from './interaction';
import { refreshStudioUI } from './tools';
import { syncStyleControls, defaultStrokeStops } from './swatches';
import { syncPaintStrokeWidth } from './railstroke';
import { syncShapeParamPanel } from './shapepanel';
import { syncLightPanel } from './lightpanel';
import { syncLinkTools } from './linked';
import { renderComponentLibrary } from './components';
import { defaultTransparency, drawTransparencyGuides, invertTransparency as invertTransparencyModel, supportsTransparency, transparencyAlphas } from './transparency';
import { syncLineCapControls } from './linecap-ui';
import { imageFitOf } from './image-fit';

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
    $<HTMLInputElement>('bgColorHex').value = f.color.toUpperCase();
    $<HTMLInputElement>('gradStart').value = f.start;
    $<HTMLInputElement>('gradEnd').value = f.end;
    $<HTMLInputElement>('gradAngle').value = String(f.angle);
    $<HTMLInputElement>('gradAngleInput').value = String(f.angle);
    $<HTMLInputElement>('gradPosX').value = String(f.posX);
    $<HTMLInputElement>('gradPosY').value = String(f.posY);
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
    $<HTMLInputElement>('elColorHex').value = f.color.toUpperCase();
    $<HTMLInputElement>('elAlphaInput').value = String(Math.round(clamp(finite(f.alpha, 1), 0, 1) * 100));
    $('elAlphaVal').textContent = $<HTMLInputElement>('elAlphaInput').value + '%';
    setFillGradientStops(fillStops(viewFill));
    $<HTMLInputElement>('elGradAngle').value = String(f.angle);
    $<HTMLInputElement>('elGradAngleInput').value = String(f.angle);
    $<HTMLInputElement>('elGradPosX').value = String(f.posX);
    $<HTMLInputElement>('elGradPosY').value = String(f.posY);
    state.elBgMode = f.mode;
    $('elBgSolidControls').style.display = f.mode === 'solid' ? 'block' : 'none';
    $('elBgGradientControls').style.display = f.mode === 'solid' ? 'none' : 'block';
    $('elAngleRow').style.display = f.mode === 'radial' ? 'none' : 'flex';
    $('elPosRow').style.display = (f.mode === 'radial' || f.mode === 'conic') ? 'flex' : 'none';
}

export type TransparencyPanelField = 'mode' | 'start' | 'end' | 'step' | 'angle' | 'posX' | 'posY' | 'startAlpha' | 'endAlpha';

export function syncTransparencyControls(el: CanvasElement): void {
    const displayEl = supportsTransparency(el) ? el : selectedEls().filter(supportsTransparency)[0];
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
    $<HTMLInputElement>('transparencyStart').value = String(t.start);
    $<HTMLInputElement>('transparencyEnd').value = String(t.end);
    $<HTMLInputElement>('transparencyStep').value = String(t.step);
    $<HTMLInputElement>('transparencyStepRange').value = String(t.step);
    $<HTMLInputElement>('transparencyAngle').value = String(t.angle);
    $<HTMLInputElement>('transparencyAngleNum').value = String(t.angle);
    $<HTMLInputElement>('transparencyPosX').value = String(round1(t.posX));
    $<HTMLInputElement>('transparencyPosY').value = String(round1(t.posY));
    const sPct = String(Math.round(alphas.startAlpha * 100));
    const ePct = String(Math.round(alphas.endAlpha * 100));
    $<HTMLInputElement>('transparencyStartAlpha').value = sPct;
    $<HTMLInputElement>('transparencyStartAlphaRange').value = sPct;
    $<HTMLInputElement>('transparencyEndAlpha').value = ePct;
    $<HTMLInputElement>('transparencyEndAlphaRange').value = ePct;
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
    $('curveFillHex').textContent = f.color.toUpperCase();
    setCurveGradientStops(fillStops(f));
    $<HTMLInputElement>('curveFillAngle').value = String(f.angle);
    $('curveFillAngleVal').textContent = Math.round(f.angle) + '°';
    $<HTMLInputElement>('curveFillAlpha').value = String(Math.round(f.alpha * 100));
    $('curveFillAlphaVal').textContent = Math.round(f.alpha * 100) + '%';
    $<HTMLInputElement>('curveStrokeEnabled').checked = c.strokeOn !== false;
    $<HTMLInputElement>('curveStrokeColor').value = el.line!.color;
    $('curveStrokeHex').textContent = el.line!.color.toUpperCase();
    const sg = el.stroke?.gradient || null;
    $<HTMLSelectElement>('curveStrokePaintMode').value = sg ? sg.mode : 'solid';
    $('curveStrokeGradientControls').style.display = sg ? 'block' : 'none';
    $<HTMLInputElement>('curveStrokeGradAngle').value = String(sg ? Math.round(sg.angle) : 45);
    $<HTMLInputElement>('curveStrokeGradAngleNum').value = String(sg ? Math.round(sg.angle) : 45);
    $<HTMLInputElement>('curveStrokeGradPosX').value = String(sg ? Math.round(sg.posX) : 50);
    $<HTMLInputElement>('curveStrokeGradPosY').value = String(sg ? Math.round(sg.posY) : 50);
    setCurveStrokeGradientStops(sg ? sg.stops : defaultStrokeStops(el.line!.color));
    const grad = f.mode !== 'solid';
    $('curveFillSolidRow').style.display = grad ? 'none' : 'flex';
    $('curveFillGradControls').style.display = grad ? 'block' : 'none';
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
        alpha: Number($<HTMLInputElement>('curveFillAlpha').value) / 100
    });
    el.fill = f;
    el.curve!.filled = $<HTMLInputElement>('curveFillEnabled').checked && el.curve!.closed;
    $('curveFillHex').textContent = f.color.toUpperCase();
    $('curveFillAngleVal').textContent = Math.round(f.angle) + '°';
    $('curveFillAlphaVal').textContent = Math.round(Number($<HTMLInputElement>('curveFillAlpha').value)) + '%';
    const grad = f.mode !== 'solid';
    $('curveFillSolidRow').style.display = grad ? 'none' : 'flex';
    $('curveFillGradControls').style.display = grad ? 'block' : 'none';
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
    $('curveStrokeHex').textContent = color.toUpperCase();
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
export function updatePropPanel(el: CanvasElement | null): void {
    if (!el) return;
    $<HTMLInputElement>('geoX').value = String(Math.round(el.x));
    $<HTMLInputElement>('geoY').value = String(Math.round(el.y));
    $<HTMLInputElement>('geoW').value = String(Math.round(el.w));
    $<HTMLInputElement>('geoH').value = String(Math.round(el.type === 'line' ? lineHeightFor(el) : el.h));
    $<HTMLInputElement>('geoR').value = String(Math.round(el.rotation));
    syncPivotInputs(el);
    $<HTMLInputElement>('chkExportVisible').checked = el.exportVisible;
    $<HTMLInputElement>('opacityInput').value = String(Math.round(el.opacity * 100));
    $('opacityVal').textContent = String(Math.round(el.opacity * 100));
    syncTransparencyControls(el);
    $<HTMLInputElement>('borderRadiusInput').value = String(Math.round(el.borderRadius));
    $('radiusVal').textContent = String(Math.round(el.borderRadius));
    syncElBackgroundControls(el.fill);

    const isLine = el.type === 'line', isCurve = el.type === 'curve', isText = el.type === 'text';
    const isImage = el.type === 'image' && !!el.image;
    $('imageSpecific').style.display = isImage ? 'block' : 'none';
    if (isImage) {
        const sel = $<HTMLSelectElement>('imageFitSelect');
        sel.value = imageFitOf(el.image);
        sel.disabled = !!el.locked;
    }
    $('appearanceBlock').style.display = 'block';
    syncCurveFillControls(el);
    // 文字填充支持渐变，只有线条 / 曲线没有填充概念
    $<HTMLSelectElement>('elBgType').disabled = isLine || isCurve;
    $('lineSpecific').style.display = (isLine || isCurve) ? 'block' : 'none';
    $('textSpecific').style.display = isText ? 'block' : 'none';
    // 线条/曲线的颜色与粗细由专属面板控制，禁用这些通用控件避免“无效控件”；
    // 线条的渐变写在通用描边渐变里（线条本身就是描边），因此 strokePaintMode 仅对曲线禁用
    ['strokeColor', 'strokeWidth', 'strokeWidthInput', 'strokeStyle'].forEach(id => { $<HTMLInputElement>(id).disabled = isLine || isCurve; });
    $<HTMLSelectElement>('strokePaintMode').disabled = isCurve;

    if (isLine || isCurve) {
        const ln = el.line!;
        $('linePanelTitle').textContent = isCurve ? '曲线样式' : '线条样式';
        $('lineStyleSeg').classList.toggle('no-wavy', isCurve);
        syncLineStyleSeg(ln.style);
        $<HTMLInputElement>('lineWidthRange').value = String(round1(ln.width));
        $<HTMLInputElement>('lineWidthInput').value = String(round1(ln.width));
        $<HTMLInputElement>('wavyAmpRange').value = String(ln.wavyAmp);
        $<HTMLInputElement>('wavyAmpInput').value = String(ln.wavyAmp);
        $('wavyControlRow').style.display = ln.style === 'wavy' ? 'flex' : 'none';
        $('wavyDashRow').style.display = ln.style === 'wavy' ? 'flex' : 'none';
        syncWavyDashSeg(ln.dash);
        $<HTMLInputElement>('elColorInput').value = ln.color;
        $<HTMLInputElement>('elColorHex').value = ln.color.toUpperCase();
        syncLineCapControls(isLine ? el : null);
    } else {
        syncLineCapControls(null);
    }
    updateCurveNodePanel(isCurve ? el : null);
    if (isText) {
        const t = el.text!;
        $<HTMLInputElement>('fontSizeInput').value = String(t.fontSize);
        $<HTMLInputElement>('lineHeightInput').value = String(t.lineHeight);
        $<HTMLInputElement>('lineSpacingInput').value = String(t.lineSpacing);
        $<HTMLInputElement>('letterSpacingInput').value = String(t.letterSpacing);
        $<HTMLInputElement>('paraSpacingInput').value = String(t.paraSpacing);
        $<HTMLInputElement>('textIndentInput').value = String(t.indent);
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
    syncShapeParamPanel(el);
    syncLightPanel();
}
export function updateUI(): void {
    const n = state.selection.length;
    $('selectionPanel').style.display = n > 0 ? 'block' : 'none';
    $('emptyHint').style.display = n > 0 ? 'none' : 'block';
    const ehTitle = $('emptyHint').querySelector<HTMLElement>('.empty-title');
    const ehDesc = $('emptyHint').querySelector<HTMLElement>('.empty-desc');
    if (ehTitle && ehDesc) {
        if (n === 0 && state.guideSel) {
            ehTitle.textContent = '辅助线已选中';
            ehDesc.textContent = '拖动移动 · 拖回标尺或 Delete 删除 · 双击或浮控输入角度旋转';
        } else {
            ehTitle.textContent = '未选中元素';
            ehDesc.textContent = '从左侧工具架插入元素，或点击画布上的元素开始编辑';
        }
    }
    $('alignTools').style.display = n > 0 ? 'flex' : 'none';
    $('distributeTools').style.display = n >= 3 ? 'flex' : 'none';
    $('booleanTools').style.display = n > 1 ? 'flex' : 'none';
    $('groupTools').style.display = n > 0 ? 'flex' : 'none';
    $('linkTools').style.display = n > 0 ? 'flex' : 'none';
    const componentElements = selectedEls().filter(el => !!el.componentId);
    $('componentTools').style.display = n > 0 ? 'flex' : 'none';
    $('btnCreateComponent').classList.toggle('unavailable', !n || selectedEls().some(el => !!el.componentId));
    $('btnDetachComponent').classList.toggle('unavailable', !componentElements.length);
    const groupBtn = $('btnGroupSelected');
    groupBtn.classList.toggle('unavailable', n < 2);
    groupBtn.title = n < 2 ? '至少选中两个物件后可组合（Ctrl+G）' : '组合后点击任一成员会同时选中整组（Ctrl+G）';
    const hasGroup = selectedEls().some(e => !!e.groupId);
    const ungroupBtn = $('btnUngroup');
    ungroupBtn.classList.toggle('unavailable', !hasGroup);
    ungroupBtn.title = hasGroup ? '解组所选组合（Ctrl+Shift+G）' : '所选物件不在任何组合中';
    syncLinkTools();
    $('selCountBadge').textContent = String(n);
    refreshStudioUI();
    syncPaintStrokeWidth();
    if (state.activeTab === 'assets') renderComponentLibrary();
    if (!n) return;
    const allLocked = selectedEls().every(e => e.locked);
    setIcon($('btnLockToggle'), allLocked ? 'lock' : 'unlock');
    $('singlePropControls').style.display = n === 1 ? 'block' : 'none';
    if (n === 1) {
        updatePropPanel(getEl(state.selection[0]));
    } else {
        // 多选时彻底隐藏单选专属面板，避免残留上一次的状态
        $('lineSpecific').style.display = 'none';
        $('textSpecific').style.display = 'none';
        $('imageSpecific').style.display = 'none';
        syncLineCapControls(null);
        $('appearanceBlock').style.display = 'block';
        $<HTMLSelectElement>('elBgType').disabled = false;
        syncShapeParamPanel(null);
        syncLightPanel();
    }
    syncStyleControls();
}