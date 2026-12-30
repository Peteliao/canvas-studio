import { HEX_RE, PRESET_COLORS } from './constants';
import { state, nodeMap } from './state';
import { $opt, clamp, finite, toast } from './utils';
import { getEl, makeStroke, curveFillOn, curveStrokeOn, selectedEls, sortedElements } from './model';
import { applyEffectTint, hexToRgba } from './style';
import { applyLightColor } from './lighting';
import { shapePoints } from './shapes';
import { syncElement } from './render';
import { saveSettings } from './db';
import { commit, scheduleCommit } from './history';
import { clientToWorld, worldToLocalPoint } from './interaction';
import { hitTestWorld } from './hit-test';
import { lineCenterEnds, pointSegDistance } from './geometry';
import { syncPaintStrokeWidth, applyPaintStrokeWidth, endStrokeAlignPreview } from './railstroke';
import { updateUI } from './panel';
import type { BucketSlot, CanvasElement } from './types';

const BUCKET_FILL_DEFAULT = '#4f6bff', BUCKET_STROKE_DEFAULT = '#1c2230';

export const bucketSlotLabel = (s: BucketSlot): string => s === 'stroke' ? '描边' : '填充';

export function bucketColor(slot: BucketSlot): string {
    const s = state.settings;
    const v = slot === 'stroke' ? s.bucketStrokeColor : s.bucketFillColor;
    if (v === 'none') return 'none';
    return HEX_RE.test(v) ? v : (slot === 'stroke' ? BUCKET_STROKE_DEFAULT : BUCKET_FILL_DEFAULT);
}

/** 色槽显示文案：无填充/无描边，或大写 HEX */
export function bucketColorLabel(slot: BucketSlot): string {
    const c = bucketColor(slot);
    return c === 'none' ? '无' + bucketSlotLabel(slot) : c.toUpperCase();
}

export function setBucketColor(slot: BucketSlot, color: string): void {
    if (color !== 'none' && !HEX_RE.test(color)) return;
    if (slot === 'stroke') state.settings.bucketStrokeColor = color;
    else state.settings.bucketFillColor = color;
    state.bucketSlot = slot;
    saveSettings();
    syncBucketSwatch();
}

/** 非颜料桶工具且有选中物件时，色槽点击 / “无”直接编辑选中物件，而非设置涂色 */
export function bucketEditsSelection(): boolean {
    return state.tool !== 'bucket' && state.selection.length > 0;
}

let paintAnchor: HTMLElement | null = null;
let hexInputDirty = false;

export function isPaintPopoverOpen(): boolean {
    const p = $opt('paintPopover');
    return !!p && !p.hidden;
}

export function closePaintPopover(): void {
    endStrokeAlignPreview();
    const p = $opt('paintPopover');
    if (p) p.hidden = true;
    paintAnchor?.classList.remove('popover-open');
    paintAnchor = null;
}

function ensurePaintSwatches(): void {
    const box = $opt('paintPopSwatches');
    if (!box || box.childElementCount) return;
    PRESET_COLORS.slice(0, 14).forEach(c => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'paint-pop-swatch';
        b.dataset.paintColor = c;
        b.style.background = c;
        b.title = c.toUpperCase();
        b.setAttribute('aria-label', '颜色 ' + c.toUpperCase());
        box.appendChild(b);
    });
}

export function syncPaintPopover(): void {
    const p = $opt('paintPopover');
    if (!p || p.hidden) return;
    const slot = state.bucketSlot || 'fill';
    const label = bucketSlotLabel(slot);
    const color = bucketColor(slot);
    const title = $opt('paintPopTitle'), hex = $opt<HTMLInputElement>('paintPopHex');
    const chip = $opt('paintPopChip'), none = $opt<HTMLButtonElement>('paintPopNone');
    const width = $opt('paintPopWidth');
    const editSel = bucketEditsSelection();
    if (title) title.textContent = label + '设置 · ' + (editSel ? '编辑选中物件' : '颜料桶涂色');
    if (hex && !(document.activeElement === hex && hexInputDirty)) {
        hex.value = color === 'none' ? '' : color.toUpperCase();
        hex.placeholder = color === 'none' ? '无' + label + '，输入 Hex' : '#RRGGBB';
        hex.classList.remove('invalid');
    }
    if (chip) {
        chip.style.background = color === 'none' ? '' : color;
        chip.classList.toggle('none', color === 'none');
    }
    if (none) {
        none.textContent = '无' + label;
        none.classList.toggle('active', color === 'none');
        none.title = bucketEditsSelection()
            ? '去掉选中物件的' + label
            : '把' + label + '色槽设为“无”，颜料桶不再涂' + label;
    }
    const sw = $opt('paintPopSwatches');
    if (sw) {
        sw.querySelectorAll<HTMLElement>('[data-paint-color]').forEach(b => {
            b.classList.toggle('active', b.dataset.paintColor === color);
        });
    }
    if (width) width.hidden = slot !== 'stroke';
    if (slot === 'stroke') syncPaintStrokeWidth();
}

/** 点击左侧色槽：打开自定义设置弹窗（颜色 / 无填充无描边 / 描边粗细）。
 *  身份（编辑选中物件 or 颜料桶涂色）在弹窗内每次操作时实时判断 bucketEditsSelection()，避免布尔副本失效。 */
export function openBucketPicker(slot: BucketSlot = 'fill', _editsSelection = false, anchor?: HTMLElement | null): void {
    const p = $opt('paintPopover');
    if (!p) return;
    const nextAnchor = anchor || $opt(slot === 'stroke' ? 'bucketStrokeSlot' : 'bucketFillSlot');
    const same = !p.hidden && paintAnchor === nextAnchor && state.bucketSlot === slot;
    state.bucketSlot = slot;
    if (same) { closePaintPopover(); return; }
    paintAnchor?.classList.remove('popover-open');
    paintAnchor = nextAnchor;
    paintAnchor?.classList.add('popover-open');
    ensurePaintSwatches();
    p.hidden = false;
    syncBucketSwatch();
    const r = paintAnchor?.getBoundingClientRect();
    const pw = p.offsetWidth || 222, ph = p.offsetHeight || 260;
    const gap = 8, margin = 8;
    // 画布可用右边界：有检查器时优先不盖住检查器，弹窗留在画布一侧
    let maxRight = window.innerWidth - margin;
    const insp = $opt('inspector');
    if (insp && !insp.classList.contains('collapsed') && getComputedStyle(insp).position === 'absolute') {
        const ir = insp.getBoundingClientRect();
        if (ir.width > 0 && ir.left > margin + 120) maxRight = Math.min(maxRight, ir.left - margin);
    }
    let left = r ? r.right + gap : 76;
    if (left + pw > maxRight) {
        const leftSide = r ? r.left - pw - gap : 76;
        left = leftSide >= margin ? leftSide : clamp(r ? r.right + gap : 76, margin, Math.max(margin, maxRight - pw));
    }
    let top = r ? r.top - 6 : 120;
    if (r && top + ph > window.innerHeight - margin) {
        const above = r.top - ph - gap;
        if (above >= margin) top = above;
    }
    left = clamp(left, margin, Math.max(margin, maxRight - pw));
    top = clamp(top, margin, Math.max(margin, window.innerHeight - ph - margin));
    p.style.left = Math.round(left) + 'px';
    p.style.top = Math.round(top) + 'px';
}

/** 把隐藏的原生 color input 临时挪到触发按钮旁：浏览器原生取色器会贴着该 input 弹出，
 *  否则会按左下角工具架里的固定位置弹到远处 */
function positionNativeColorInput(input: HTMLInputElement): void {
    const anchor = $opt('paintPopPick') || $opt('paintPopover') ||
        $opt(state.bucketSlot === 'stroke' ? 'bucketStrokeSlot' : 'bucketFillSlot');
    const r = anchor?.getBoundingClientRect();
    if (!r || (r.width <= 0 && r.height <= 0)) return;
    const margin = 8;
    const x = clamp(Math.round(r.left + r.width / 2), margin, Math.max(margin, window.innerWidth - margin));
    const y = clamp(Math.round(r.bottom), margin, Math.max(margin, window.innerHeight - margin));
    input.style.position = 'fixed';
    input.style.left = x + 'px';
    input.style.top = y + 'px';
    input.style.right = 'auto';
    input.style.bottom = 'auto';
    input.style.margin = '0';
    // 强制同步布局，确保 showPicker / click 立即读取到新的锚点坐标
    void input.offsetWidth;
}

/** 弹窗中的“选择颜色…”：打开原生取色器，保留弹窗 */
export function openNativePaintPicker(): void {
    const input = $opt<HTMLInputElement>('bucketColorInput');
    if (!input) return;
    const slot = state.bucketSlot || 'fill';
    const cur = bucketColor(slot);
    input.value = cur === 'none' ? (slot === 'stroke' ? BUCKET_STROKE_DEFAULT : BUCKET_FILL_DEFAULT) : cur;
    positionNativeColorInput(input);
    if (typeof input.showPicker === 'function') {
        try { input.showPicker(); return; } catch { /* 回退到 click */ }
    }
    input.click();
}

/** 弹窗色板：立即应用到选中物件或当前色槽 */
export function applyPaintColorNow(color: string): void {
    if (!HEX_RE.test(color)) return;
    const slot = state.bucketSlot || 'fill';
    if (bucketEditsSelection()) applySlotToSelection(slot, color);
    else setBucketColor(slot, color);
}

/** 弹窗“无填充/无描边”：编辑选中物件或把色槽设为无 */
export function applyPaintNone(): void {
    const slot = state.bucketSlot || 'fill';
    if (bucketEditsSelection()) {
        const changed = applySlotToSelection(slot, 'none');
        toast(changed ? '已去除选中物件的' + bucketSlotLabel(slot) : '选中物件没有可去除的' + bucketSlotLabel(slot), changed ? 'success' : 'error');
    } else {
        setBucketColor(slot, 'none');
        toast('色槽已设为无' + bucketSlotLabel(slot), 'success');
    }
}

/** 解析 Hex 输入：支持带/不带 # 的 6 位 Hex（顺带支持 3 位简写展开） */
function parseHexInputValue(raw: string): string | null {
    const s = raw.trim().replace(/^#/, '');
    if (/^[0-9a-fA-F]{6}$/.test(s)) return '#' + s.toLowerCase();
    if (/^[0-9a-fA-F]{3}$/.test(s)) return '#' + s.split('').map(ch => ch + ch).join('').toLowerCase();
    return null;
}

export function bindPaintPopoverControls(): void {
    ensurePaintSwatches();
    $opt('paintPopPick')?.addEventListener('click', () => openNativePaintPicker());
    $opt('paintPopNone')?.addEventListener('click', () => applyPaintNone());
    $opt('paintPopClose')?.addEventListener('click', () => closePaintPopover());
    // 选中物件浮动工具条的快捷「填充 / 描边」：就近打开同一个设置弹窗
    ([['btnQuickFill', 'fill'], ['btnQuickStroke', 'stroke']] as [string, BucketSlot][]).forEach(([id, slot]) => {
        const b = $opt<HTMLButtonElement>(id);
        b?.addEventListener('click', e => {
            e.preventDefault();
            e.stopPropagation();
            openBucketPicker(slot, true, b);
        });
    });
    $opt('paintPopSwatches')?.addEventListener('click', e => {
        const b = (e.target as Element).closest<HTMLElement>('[data-paint-color]');
        if (b && b.dataset.paintColor) applyPaintColorNow(b.dataset.paintColor);
    });
    const range = $opt<HTMLInputElement>('paintPopWidthRange');
    const num = $opt<HTMLInputElement>('paintPopWidthNum');
    range?.addEventListener('input', () => applyPaintStrokeWidth('range'));
    // 滑块松手（change）立即落历史，不必等防抖计时器
    range?.addEventListener('change', () => { applyPaintStrokeWidth('range'); commit(); });
    num?.addEventListener('input', () => applyPaintStrokeWidth('number'));
    num?.addEventListener('change', () => applyPaintStrokeWidth('number'));
    const hexInput = $opt<HTMLInputElement>('paintPopHex');
    hexInput?.addEventListener('input', () => {
        const raw = hexInput.value;
        const v = parseHexInputValue(raw);
        hexInputDirty = true;
        hexInput.classList.toggle('invalid', raw.trim() !== '' && !v);
        if (v) previewBucketPicker(v);
    });
    hexInput?.addEventListener('change', () => {
        hexInputDirty = false;
        const v = parseHexInputValue(hexInput.value);
        hexInput.classList.remove('invalid');
        if (v) commitBucketPicker(v);
        syncPaintPopover();
    });
    hexInput?.addEventListener('blur', () => { hexInputDirty = false; });
    hexInput?.addEventListener('keydown', e => {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        hexInputDirty = false;
        const v = parseHexInputValue(hexInput.value);
        hexInput.classList.remove('invalid');
        if (v) commitBucketPicker(v);
        syncPaintPopover();
        hexInput.blur();
    });
    document.addEventListener('pointerdown', e => {
        const p = $opt('paintPopover');
        if (!p || p.hidden) return;
        const t = e.target as Element;
        if (p.contains(t) || t.closest('#bucketFillSlot, #bucketStrokeSlot, #btnQuickFill, #btnQuickStroke')) return;
        closePaintPopover();
    });
    document.addEventListener('keydown', e => {
        if (e.key !== 'Escape' || !isPaintPopoverOpen()) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        closePaintPopover();
    }, true);
    window.addEventListener('resize', () => closePaintPopover());
}

/** 拖动取色器时实时预览；确认由 commitBucketPicker 落历史并提示 */
export function previewBucketPicker(color: string): void {
    if (!HEX_RE.test(color)) return;
    const slot = state.bucketSlot || 'fill';
    if (bucketEditsSelection()) {
        selectedEls().forEach(e => { applyBucketColor(e, slot, color); });
        setBucketColor(slot, color);
        scheduleCommit();
        return;
    }
    setBucketColor(slot, color);
    if (state.tool === 'bucket') syncBucketSwatch();
}

/** 取色器 / Hex 输入确认：按当前实时身份编辑选中物件 或 设置颜料桶涂色（连续多次调色不失效） */
export function commitBucketPicker(color: string): void {
    if (!HEX_RE.test(color)) { syncPaintPopover(); return; }
    const slot = state.bucketSlot || 'fill';
    if (bucketEditsSelection()) {
        if (applySlotToSelection(slot, color)) toast('已修改选中物件' + bucketSlotLabel(slot) + '色', 'success');
        else setBucketColor(slot, color);
    } else {
        setBucketColor(slot, color);
    }
}

/** 把填充/描边颜色（或 'none'）应用到选中物件并同步色槽，返回是否有改动 */
export function applySlotToSelection(slot: BucketSlot, color: string): boolean {
    let changed = false;
    selectedEls().forEach(e => { if (applyBucketColor(e, slot, color)) changed = true; });
    if (changed) commit();
    setBucketColor(slot, color);
    syncBucketFromSelection();
    if (changed) updateUI();
    return changed;
}

export function syncBucketSwatch(): void {
    const fill = bucketColor('fill'), stroke = bucketColor('stroke');
    const fChip = $opt('bucketFillChip'), sChip = $opt('bucketStrokeChip');
    if (fChip) { fChip.style.background = fill === 'none' ? '' : fill; fChip.classList.toggle('none', fill === 'none'); }
    if (sChip) { sChip.style.background = stroke === 'none' ? '' : stroke; sChip.classList.toggle('none', stroke === 'none'); }
    const fSlot = $opt('bucketFillSlot'), sSlot = $opt('bucketStrokeSlot');
    const editHint = bucketEditsSelection() ? '：点击打开设置并修改选中物件' : '：点击打开颜色与样式设置';
    if (fSlot) {
        fSlot.title = '填充色 ' + bucketColorLabel('fill') + editHint;
        fSlot.classList.toggle('active', state.bucketSlot !== 'stroke');
    }
    if (sSlot) {
        sSlot.title = '描边色 ' + bucketColorLabel('stroke') + editHint;
        sSlot.classList.toggle('active', state.bucketSlot === 'stroke');
    }
    syncPaintPopover();
    const btn = $opt('railBucket');
    if (btn) btn.title = '颜料桶 (B)：填充 ' + bucketColorLabel('fill') + ' · 描边 ' + bucketColorLabel('stroke')
        + '；点内部改填充、点边缘改描边，Shift 强制描边，Alt+点击吸色，拖动连续上色';
}

/** 读取元素在指定色槽上的当前状态；无填充/无描边返回 'none'（渐变取起始色） */
export function elementSlotColor(el: CanvasElement, slot: BucketSlot): string {
    if (slot === 'stroke') {
        if (el.type === 'line') return el.line!.color;
        if (el.type === 'curve') return curveStrokeOn(el) ? el.line!.color : 'none';
        if (el.type === 'text') return 'none';
        return el.stroke && el.stroke.width > 0 ? el.stroke.color : 'none';
    }
    if (el.type === 'line' || el.image) return 'none';
    if (el.light) return el.light.customColor || el.fill.color;
    if (el.type === 'curve') return curveFillOn(el) ? (el.fill.mode === 'solid' ? el.fill.color : el.fill.start) : 'none';
    if (!el.fill.enabled) return 'none';
    return el.fill.mode === 'solid' ? el.fill.color : el.fill.start;
}

/** 非颜料桶工具选中单个物件时，双色槽自动获取其填充色与描边状态。
 *  颜料桶模式下不反写色槽，避免上色改选后把用户预设好的另一侧色槽冲掉。 */
export function syncBucketFromSelection(): void {
    if (state.tool === 'bucket') return;
    if (state.selection.length !== 1) return;
    const el = getEl(state.selection[0]);
    if (!el) return;
    state.settings.bucketFillColor = elementSlotColor(el, 'fill');
    state.settings.bucketStrokeColor = elementSlotColor(el, 'stroke');
    saveSettings();
    syncBucketSwatch();
}

/** 线条几何命中的屏幕容差（像素）：指针距线段中心线该范围内即视为命中 */
export const LINE_HIT_PAD = 10;
/** 几何回退：DOM 命中失败时按指针到线条中心线的屏幕距离挑选最近线条 */
function nearestLineAt(x: number, y: number): CanvasElement | null {
    const world = clientToWorld(x, y);
    const tol = (LINE_HIT_PAD + 4) / Math.max(0.05, state.zoom || 1);
    let best: CanvasElement | null = null, bestD = Infinity, bestZ = -Infinity;
    for (const el of sortedElements()) {
        if (el.type !== 'line' || !el.line || el.visible === false) continue;
        const ends = lineCenterEnds(el);
        if (!ends) continue;
        const d = pointSegDistance(world, ends[0], ends[1]);
        const half = Math.max(1, finite(el.line.width, 1)) / 2;
        if (d > tol + half) continue;
        if (d < bestD - 1e-6 || (Math.abs(d - bestD) <= 1e-6 && (el.zIndex || 0) > bestZ)) {
            best = el; bestD = d; bestZ = el.zIndex || 0;
        }
    }
    return best;
}

export function bucketHitElement(x: number, y: number, _target?: EventTarget | null): CanvasElement | null {
    // 统一世界坐标几何命中：无填充空心图形内部穿透到下层，描边带精确命中
    const hit = hitTestWorld(clientToWorld(x, y));
    if (hit) return hit;
    // 线条节点只有描边宽，鼠标很难压上：几何回退保证吸管取色后点击线条附近即可激活上色
    return nearestLineAt(x, y);
}

/** 交互识别：点在描边带上改描边，点在内部改填充；文字统一按填充处理 */
export function bucketDetectTarget(el: CanvasElement | null, x: number, y: number, e?: { shiftKey: boolean }): BucketSlot {
    if (!el) return 'fill';
    // 文本的“描边”实际也写入文字填充色，统一识别为 fill 使悬停提示与实际改色一致
    if (el.type === 'text') return 'fill';
    if (e && e.shiftKey) return 'stroke';
    if (el.type === 'line' || (el.type === 'curve' && !(el.curve && el.curve.closed))) return 'stroke';
    const loc = worldToLocalPoint(el, clientToWorld(x, y));
    const edgePx = 8 / Math.max(0.05, state.zoom || 1);   // 边缘命中带按屏幕像素换算到元素局部坐标
    if (el.type === 'curve') {
        const d = nodeMap.get(el.id);
        const path = d && d.querySelector<SVGPathElement>('.curve-svg > path.curve-path');
        if (path && typeof path.isPointInStroke === 'function' && typeof DOMPoint === 'function') {
            const old = path.getAttribute('stroke-width');
            try {
                // 临时放大描边命中带，缩放后也能轻松点到细描边
                path.setAttribute('stroke-width', String(2 * edgePx + finite(el.line!.width, 3)));
                const pt = new DOMPoint(loc.x, loc.y);
                if (path.isPointInStroke(pt)) return 'stroke';
                if (path.isPointInFill(pt)) return 'fill';
                return 'stroke';   // 路径之外视为描边带，便于重新启用已关闭的描边
            } catch { /* 回退到内部判定 */ }
            finally {
                if (old !== null) path.setAttribute('stroke-width', old);
                else path.removeAttribute('stroke-width');
            }
        }
        return 'fill';
    }
    // 内向边缘判定厚度上限：不超过短边 1/4，保证小图形中心区域始终能点中「填充」
    const swCap = Math.max(0.01, Math.min(el.w, el.h)) * 0.25;
    const align = (el.stroke && el.stroke.align) || 'center';
    const strokeW = Math.max(0, finite(el.stroke && el.stroke.width, 0));
    // outside 对齐时描边落在轮廓之外，向内只保留极窄边带
    const sw = align === 'outside'
        ? Math.min(swCap, edgePx * 0.5)
        : Math.min(swCap, strokeW + edgePx);

    // 矢量多边形（三角形、星形、六边形等，含扇形采样点）：按点到各轮廓边的最短距离判定描边带
    const pts = shapePoints(el);
    if (pts && pts.length >= 2) {
        const h = el.h;
        const poly = pts.map(([px, py]) => ({ x: px / 100 * el.w, y: py / 100 * h }));
        let minDist = Infinity;
        for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
            const d = pointSegDistance(loc, poly[j], poly[i]);
            if (d < minDist) minDist = d;
        }
        return minDist <= sw ? 'stroke' : 'fill';
    }
    // 圆 / 椭圆：按椭圆归一化半径换算到轮廓边缘的距离
    if (el.type === 'circle') {
        const rx = Math.max(1e-6, el.w / 2), ry = Math.max(1e-6, el.h / 2);
        const rNorm = Math.hypot((loc.x - rx) / rx, (loc.y - ry) / ry);
        const distFromRim = (1 - rNorm) * Math.min(rx, ry);
        return distFromRim <= sw ? 'stroke' : 'fill';
    }
    if (loc.x <= sw || loc.y <= sw || loc.x >= el.w - sw || loc.y >= el.h - sw) return 'stroke';
    return 'fill';
}

/** 按识别结果写入对应颜色：stroke 改描边，fill 改填充；'none' 表示无填充/无描边 */
export function applyBucketColor(el: CanvasElement | null, target: BucketSlot, color: string): boolean {
    if (!el || el.locked || el.visible === false) return false;
    const none = color === 'none';
    if (!none && !HEX_RE.test(color)) return false;
    const stroke = target === 'stroke';
    // 光照效果：保持渐变与光型模式，只换光源配色并联动同组光成员；不支持 'none'
    if (!stroke && el.light) {
        if (none) return false;
        const gid = el.light.groupId;
        const members = state.model.elements.filter(m =>
            m.light && (m.id === el.id || (gid && m.light.groupId === gid)));
        const targets = members.length ? members : [el];
        let changed = false;
        targets.forEach(m => {
            if (m.locked || m.visible === false) return;
            if (applyLightColor(m, color)) { syncElement(m.id); changed = true; }
        });
        return changed;
    }
    // 透明特效：按主色重算高光/暗部渐变，保留原模式与透明度；不支持 'none'
    if (!stroke && el.effectTint !== null) {
        if (none) return false;
        if (!applyEffectTint(el, color)) return false;
        syncElement(el.id);
        return true;
    }
    if (stroke && (el.type === 'line' || el.type === 'curve')) {
        if (none) {
            if (el.type === 'line') return false;   // 线条本身就是描边，不支持“无”
            el.curve!.strokeOn = false;
        } else {
            el.line!.color = color;
            if (el.type === 'curve') {
                el.curve!.strokeOn = true;
                el.stroke = makeStroke(Object.assign({}, el.stroke, { color, gradient: null }));
            } else if (el.stroke && el.stroke.gradient) {
                // 颜料桶涂纯色 = 取消线条渐变，让上色立即可见
                el.stroke = makeStroke(Object.assign({}, el.stroke, { gradient: null }));
            }
        }
    } else if (stroke && el.type === 'text') {
        if (none) return false;   // 文本没有描边概念
        el.fill.enabled = true;
        el.fill.mode = 'solid';
        el.fill.color = color;
        el.text!.runs.forEach(r => { r.color = ''; });
    } else if (stroke) {
        el.stroke = makeStroke(Object.assign({}, el.stroke, none ? { width: 0, gradient: null } : {
            color, gradient: null, width: Math.max(1, finite(el.stroke && el.stroke.width, 0))
        }));
    } else if (el.type === 'line' || (el.type === 'curve' && !(el.curve && el.curve.closed))) {
        if (none) return false;   // 开放路径只有描边
        el.line!.color = color;
    } else if (el.type === 'text') {
        if (none) el.fill.enabled = false;
        else {
            el.fill.enabled = true;
            el.fill.mode = 'solid';
            el.fill.color = color;
            el.text!.runs.forEach(r => { r.color = ''; });
        }
    } else if (none) {
        if (el.image) return false;   // 图片没有可去掉的底色
        if (el.type === 'curve') el.curve!.filled = false;
        else el.fill.enabled = false;
    } else {
        el.fill.enabled = true;
        el.fill.mode = 'solid';
        el.fill.color = color;
        if (el.type === 'curve') el.curve!.filled = true;
    }
    syncElement(el.id);
    return true;
}

/* -------------------- 颜料桶悬停预览 -------------------- */
let bucketHoverEl: string | null = null;

export function hideBucketHover(): void {
    const tip = $opt('bucketHover');
    if (tip) tip.classList.remove('on');
    const d = bucketHoverEl ? nodeMap.get(bucketHoverEl) : undefined;
    if (d) {
        delete d.dataset.bucketTarget;
        d.style.removeProperty('--bucket-hi');
        d.style.removeProperty('--bucket-hi-fade');
    }
    bucketHoverEl = null;
}

export function updateBucketHover(e: MouseEvent): void {
    const tip = $opt('bucketHover');
    if (!tip) return;
    const el = bucketHitElement(e.clientX, e.clientY, e.target);
    if (!el || el.locked || el.visible === false) { hideBucketHover(); return; }
    const target = bucketDetectTarget(el, e.clientX, e.clientY, e);
    const color = bucketColor(target);
    if (bucketHoverEl !== el.id) hideBucketHover();
    const d = nodeMap.get(el.id);
    if (!d) { hideBucketHover(); return; }
    bucketHoverEl = el.id;
    d.dataset.bucketTarget = target;
    const none = color === 'none';
    d.style.setProperty('--bucket-hi', none ? 'transparent' : color);
    if (target === 'stroke' || none) d.style.removeProperty('--bucket-hi-fade');
    else d.style.setProperty('--bucket-hi-fade', hexToRgba(color, .22));
    const chip = $opt('bucketHoverChip'), text = $opt('bucketHoverText');
    if (chip) { chip.style.background = none ? '' : color; chip.classList.toggle('none', none); }
    if (text) text.textContent = bucketSlotLabel(target) + ' · ' + (none ? '无' + bucketSlotLabel(target) : color.toUpperCase());
    tip.style.left = (e.clientX + 16) + 'px';
    tip.style.top = (e.clientY + 16) + 'px';
    tip.classList.add('on');
}