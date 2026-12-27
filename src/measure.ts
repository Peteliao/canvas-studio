import { SVG_NS, formatLengthDisplay, formatLengthEdit, lengthInputToPx } from './constants';
import { state } from './state';
import { $, $opt, clamp, finite, iconEl, round2 } from './utils';
import { getEl, selectedEls } from './model';
import { toggleSelectionLock } from './selection';
import { captureVisualStyle, lineHeightFor, scaleVisualStyle, visualStrokeScale } from './style';
import { syncElement, rememberTextAutoMode } from './render';
import { syncBoundRimLights } from './lighting';
import { getAABB, pivotWorld, rotatorWorld, selectionAABB } from './geometry';
import {
    canvasMarginsFor, hudLimitFor, measurementBounds, measurementOutline, measurementPoints,
    neighborGapsFor, type GapMeasure, type MeasureLine, type MeasureSide as Side
} from './measure-geometry';
import { commit, scheduleCommit } from './history';
import { moveSelected, updateGeo } from './elements';
import { applyGuideDistance, applyObjectGuideDistance, currentGuide, guideSegPath, nearestGuidesToBox, nearestObjectsToGuide } from './guides';
import { setSelectionToolsMeasureRefresh, syncSelectionTools } from './selectiontools';
import { refreshRotateMarks, rotateHandleSeedRects } from './rotatemarks';
import type { AABB, CanvasElement, Guide, LengthUnit, Point } from './types';

export { neighborGapsFor };
export type { GapMeasure };
export interface AlignMeasure { otherId: string; edge: Side; delta: number; line: MeasureLine; }
interface MeasureTag { d: HTMLDivElement; cx: number; cy: number; mode: 'center' | 'above'; w?: number; h?: number; }
interface SeedRect { l: number; r: number; t: number; b: number; }

// 标注显示阈值（屏幕像素）：过远的测量线只会让画面变乱
const MEASURE_LIMIT = { gap: 300, align: 220, guide: 300, margin: 260 };
let hudBoost = false;      // 按住 Alt 临时查看全部标注
let hudBoostBound = false;
function bindHudBoost(): void {
    if (hudBoostBound) return;
    hudBoostBound = true;
    const refresh = () => {
        if (state.settings.hudMode === 'precise') return;
        if (state.selection.length || currentGuide()) drawMeasure();
    };
    window.addEventListener('keydown', e => {
        if (e.key !== 'Alt' || hudBoost) return;
        hudBoost = true;
        refresh();
    }, true);
    window.addEventListener('keyup', e => {
        if (e.key !== 'Alt' || !hudBoost) return;
        hudBoost = false;
        refresh();
    }, true);
    window.addEventListener('blur', () => {
        if (!hudBoost) return;
        hudBoost = false;
        refresh();
    });
}
const GAP_ARROW: Record<Side, string> = { left: '←', right: '→', top: '↑', bottom: '↓' };

export function measureApplySize(axis: 'w' | 'h', v: number): void {
    v = Math.max(1, round2(v));
    if (state.selection.length === 1) {
        $<HTMLInputElement>(axis === 'w' ? 'geoW' : 'geoH').value = String(v);
        updateGeo(axis);
        syncBoundRimLights(state.selection.slice());
        return;
    }
    // 多选：以选区左上角为锚点缩放；开启宽高比锁定时按同一比例 s 同步另一轴与成员坐标/宽高
    const box = selectionAABB();
    const els = selectedEls().filter(e => !e.locked);
    if (!box || !els.length) return;
    const s = v / Math.max(1, axis === 'w' ? box.w : box.h);
    const lockRatio = !!state.geoRatioLocked;
    const sx = axis === 'w' || lockRatio ? s : 1;
    const sy = axis === 'h' || lockRatio ? s : 1;
    const visualScale = visualStrokeScale(sx, sy);
    const scaleVisual = lockRatio || els.some(e => !!e.groupId);
    const bases = new Map(els.map(el => [el.id, { x: el.x, y: el.y, w: el.w, h: el.h, visual: captureVisualStyle(el) }]));
    els.forEach(el => {
        const base = bases.get(el.id)!;
        el.x = round2(box.left + (base.x - box.left) * sx);
        el.w = round2(Math.max(1, base.w * sx));
        el.y = round2(box.top + (base.y - box.top) * sy);
        el.h = round2(Math.max(1, base.h * sy));
        if (scaleVisual) scaleVisualStyle(el, base.visual, visualScale);
        if (el.type === 'text' && el.text!.sizeMode !== 'fixed') {
            rememberTextAutoMode(el);
            el.text!.sizeMode = 'fixed';
        }
        syncElement(el.id);
    });
    syncBoundRimLights(els.map(e => e.id));
    scheduleCommit();
}

/**
 * 标注行内编辑器：valuePx 与 apply(vPx) 始终以内部像素为单位；
 * unit 非空时输入框按该单位显示和接收输入，并额外标出单位后缀；unit=null 用于角度。
 */
function openMeasureEditor(span: HTMLElement, valuePx: number, apply: (vPx: number) => void, label: string, unit: LengthUnit | null = null): void {
    if (span.querySelector('.measure-input')) return;
    const selKey = state.selection.join(',');
    const input = document.createElement('input');
    input.type = 'text';
    input.inputMode = 'decimal';
    input.className = 'measure-input';
    const initialText = unit ? formatLengthEdit(valuePx, unit) : String(valuePx);
    input.value = initialText;
    input.setAttribute('aria-label', unit ? `${label}（${unit}）` : label);
    const fit = () => { input.style.width = Math.max(3, input.value.length + 1) + 'ch'; };
    fit();
    span.textContent = '';
    span.classList.add('editing');
    span.appendChild(input);
    input.focus();
    input.select();
    let done = false;
    let changed = false;
    let lastTypedPx: number | null = null;
    let lastAppliedPx: number | null = null;
    const finish = (applyIt: boolean) => {
        if (done) return;
        done = true;
        const typedPx = lengthInputToPx(input.value, NaN, unit || 'px');
        input.remove();
        span.classList.remove('editing');
        // 未改动的打开/关闭（含直接按 Enter 或 blur）不应用四舍五入后的文本，避免轻微漂移
        const nextPx = lastTypedPx !== null ? lastTypedPx : lastAppliedPx !== null ? lastAppliedPx : typedPx;
        if (state.selection.join(',') === selKey) {
            if (applyIt && changed && Number.isFinite(nextPx)) { apply(nextPx); commit(); }
            // Esc 取消：方向键已实时生效的改动回退到打开编辑前的精确像素值
            else if (!applyIt && lastAppliedPx !== null) { apply(valuePx); commit(); }
        }
        drawMeasure();
    };
    input.addEventListener('input', () => {
        changed = true;
        lastTypedPx = lengthInputToPx(input.value, NaN, unit || 'px');
        fit();
    });
    input.addEventListener('pointerdown', e => e.stopPropagation());
    input.addEventListener('click', e => e.stopPropagation());
    input.addEventListener('keydown', e => {
        if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); finish(true); }
        else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false); }
        else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault(); e.stopPropagation();
            const stepPx = (state.moveStep || 1) * (e.shiftKey ? 10 : 1) * (e.key === 'ArrowUp' ? 1 : -1);
            if (unit) {
                const basePx = lastTypedPx !== null ? lastTypedPx : lastAppliedPx !== null ? lastAppliedPx : valuePx;
                const nvPx = Math.round((basePx + stepPx) * 100) / 100;
                input.value = formatLengthEdit(nvPx, unit);
                lastAppliedPx = nvPx; lastTypedPx = null; changed = true;
                if (state.selection.join(',') === selKey) apply(nvPx);
            } else {
                const nv = round2(finite(input.value, valuePx) + stepPx);
                input.value = String(nv);
                lastAppliedPx = nv; lastTypedPx = nv; changed = true;
                if (state.selection.join(',') === selKey) apply(nv);
            }
            fit();
        }
    });
    input.addEventListener('blur', () => finish(true));
}

function appendMeasureUnit(parent: HTMLElement, unit: LengthUnit): void {
    const u = measureText(parent, unit);
    u.classList.add('measure-unit');
}

function measureNum(parent: HTMLElement, valuePx: number, apply: (vPx: number) => void, label: string, tip?: string, rawValuePx?: number, unit: LengthUnit | null = state.moveStepUnit): HTMLSpanElement {
    // valuePx / rawValuePx 均为精确内部像素值；显示和编辑按 unit 格式化，Esc 无损回退到精确像素
    const exact = rawValuePx ?? valuePx;
    const display = unit ? formatLengthDisplay(exact, unit) : String(valuePx);
    const s = document.createElement('span');
    s.className = 'measure-num';
    s.textContent = display;
    s.tabIndex = 0;
    s.setAttribute('role', 'spinbutton');
    s.setAttribute('aria-valuenow', display);
    s.setAttribute('aria-label', unit ? `${label}（单位 ${unit}）` : label);
    s.title = tip || ('点击编辑' + label + (unit ? `（单位 ${unit}，` : '（') + '↑↓ 按步长微调，Shift 加速，Enter 确认，Esc 取消）');
    const open = () => openMeasureEditor(s, exact, apply, label, unit);
    s.addEventListener('click', e => { e.stopPropagation(); open(); });
    s.addEventListener('keydown', e => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); open(); }
    });
    parent.appendChild(s);
    if (unit) appendMeasureUnit(parent, unit);
    return s;
}

function measureText(parent: HTMLElement, text: string): HTMLSpanElement {
    const s = document.createElement('span');
    s.className = 'measure-sep';
    s.textContent = text;
    parent.appendChild(s);
    return s;
}

/* -------------------- 标注排版：屏幕坐标尺寸线 + 药丸标签批量避让 -------------------- */
/** 水平尺寸线（含两端刻度） */
function measureDimH(x1: number, x2: number, y: number, tick?: number): string {
    const t = tick || 4;
    return `M ${round2(x1)} ${round2(y - t)} V ${round2(y + t)} M ${round2(x1)} ${round2(y)} H ${round2(x2)} M ${round2(x2)} ${round2(y - t)} V ${round2(y + t)}`;
}
/** 垂直尺寸线（含两端刻度） */
function measureDimV(x: number, y1: number, y2: number, tick?: number): string {
    const t = tick || 4;
    return `M ${round2(x - t)} ${round2(y1)} H ${round2(x + t)} M ${round2(x)} ${round2(y1)} V ${round2(y2)} M ${round2(x - t)} ${round2(y2)} H ${round2(x + t)}`;
}
/** 任意方向尺寸线（旋转物件用），刻度垂直于线方向 */
function measureDimSeg(ax: number, ay: number, bx: number, by: number, tick?: number): string {
    const t = tick || 4;
    const dx = bx - ax, dy = by - ay;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len, ny = dx / len;
    return `M ${round2(ax + nx * t)} ${round2(ay + ny * t)} L ${round2(ax - nx * t)} ${round2(ay - ny * t)}` +
        ` M ${round2(ax)} ${round2(ay)} L ${round2(bx)} ${round2(by)}` +
        ` M ${round2(bx + nx * t)} ${round2(by + ny * t)} L ${round2(bx - nx * t)} ${round2(by - ny * t)}`;
}
/** 视口内可用右边界：窄屏时检查器是覆盖画布的抽屉，标注需让位 */
function measureDrawerLimit(): number | null {
    const insp = $opt('inspector');
    if (!insp || insp.classList.contains('collapsed') || getComputedStyle(insp).position !== 'absolute') return null;
    const ir = insp.getBoundingClientRect(), vr = $('viewport').getBoundingClientRect();
    if (ir.left >= vr.right || ir.right <= vr.left) return null;
    return ir.left - vr.left - 16;
}
/**
 * 标签批量排版：先统一读尺寸（一次布局），再统一写位置
 * pending: [{ d, cx, cy, mode:'center'|'above' }]；seeds: 需避让的屏幕矩形；
 * hardSeeds: 硬障碍（旋转控件），候选用尽时也必须优先绕开，避免数值压住旋转手柄
 */
function layoutMeasureTags(pending: MeasureTag[], seeds?: SeedRect[], hardSeeds?: SeedRect[]): void {
    if (!pending || !pending.length) return;
    const vp = $('viewport');
    const vw = vp.clientWidth, vh = vp.clientHeight;
    const lim = measureDrawerLimit();
    const right = lim === null ? vw - 4 : clamp(lim, 140, vw - 4);
    // 角度标签优先占位，保证旋转后始终紧挨旋转手柄、不被其它数值挤走
    const items = pending.slice().sort((a, b) =>
        Number(b.d.classList.contains('angle')) - Number(a.d.classList.contains('angle')));
    items.forEach(it => { it.w = it.d.offsetWidth || 46; it.h = it.d.offsetHeight || 19; });
    const copy = (s: SeedRect): SeedRect => ({ l: s.l, r: s.r, t: s.t, b: s.b });
    const placed: SeedRect[] = (seeds || []).map(copy);
    const hard: SeedRect[] = (hardSeeds || seeds || []).map(copy);
    const overlap = (r: SeedRect, p: SeedRect): number => {
        const w = Math.min(r.r, p.r) - Math.max(r.l, p.l), h = Math.min(r.b, p.b) - Math.max(r.t, p.t);
        return w > 0 && h > 0 ? w * h : 0;
    };
    const clash = (r: SeedRect) => placed.some(p => !(r.r + 3 < p.l || r.l - 3 > p.r || r.b + 3 < p.t || r.t - 3 > p.b));
    const CENTER: [number, number][] = [[0, 0], [0, -1], [0, 1], [-1, 0], [1, 0], [0, -2], [0, 2], [-1, -1], [1, -1], [-1, 1], [1, 1],
        [-2, -2], [2, -2], [-2, 2], [2, 2], [0, -3], [0, 3], [-3, 0], [3, 0], [-2, 0], [2, 0]];
    const ABOVE: [number, number][] = [[0, -1], [0, 0], [0, -2], [-1, -1], [1, -1], [-1, 0], [1, 0], [0, 1], [0, 2], [-1, 1], [1, 1],
        [-2, -2], [2, -2], [-2, 2], [2, 2], [0, -3], [0, 3], [-3, 0], [3, 0], [-2, -1], [2, -1]];
    const rectAt = (it: MeasureTag, dx: number, dy: number, w: number, h: number) => {
        const x = clamp(it.cx + dx * (w / 2 + 7), w / 2 + 4, Math.max(w / 2 + 4, right - w / 2));
        const y = clamp(it.cy + dy * (h + 5), h / 2 + 4, Math.max(h / 2 + 4, vh - h / 2 - 4));
        return { x, y, l: x - w / 2, r: x + w / 2, t: y - h / 2, b: y + h / 2 };
    };
    items.forEach(it => {
        const w = it.w!, h = it.h!;
        const order = it.mode === 'center' ? CENTER : ABOVE;
        let pick: (SeedRect & { x: number; y: number }) | null = null;
        for (const [dx, dy] of order) {
            const r = rectAt(it, dx, dy, w, h);
            if (clash(r)) continue;
            pick = r;
            break;
        }
        if (!pick) {
            // 候选全被占满时做网格搜索：硬障碍（旋转小圆点 / 四角标识）权重远高于普通数值重叠
            let bestScore = Infinity;
            for (let dy = -4; dy <= 4; dy++) {
                for (let dx = -4; dx <= 4; dx++) {
                    const r = rectAt(it, dx, dy, w, h);
                    const hardCover = hard.reduce((s, p) => s + overlap(r, p), 0);
                    const cover = placed.reduce((s, p) => s + overlap(r, p), 0);
                    const score = hardCover * 10000 + cover;
                    if (score < bestScore) { bestScore = score; pick = r; }
                }
            }
        }
        if (!pick) pick = rectAt(it, 0, 0, w, h);
        it.d.style.left = pick.x + 'px';
        it.d.style.top = pick.y + 'px';
        placed.push(pick);
    });
}

/* -------------------- 相邻物件间距（四向最近邻，玫红色标注） -------------------- */
const GAP_SIDE_NAME: Record<Side, string> = { left: '左', right: '右', top: '上', bottom: '下' };

/* -------------------- 边缘对齐差（橙色标注，0=对齐，可编辑） -------------------- */
const ALIGN_EDGE_NAME: Record<Side, string> = { top: '顶边', bottom: '底边', left: '左边', right: '右边' };

/** 边缘对齐差：同一水平行邻近元素算 top/bottom 顶底差，同一垂直列邻近元素算 left/right 左右差 */
export function alignmentMeasures(box: AABB, elements: CanvasElement[], excludeIds: string[]): AlignMeasure[] {
    let h: { o: CanvasElement; a: AABB; d: number } | null = null; // 同一水平行：|a.cy - box.cy| 小或纵向投影重叠
    let v: { o: CanvasElement; a: AABB; d: number } | null = null; // 同一垂直列：|a.cx - box.cx| 小或横向投影重叠
    for (const o of elements) {
        if (excludeIds.includes(o.id) || o.visible === false) continue;
        const a = getAABB(o);
        const oy = Math.min(box.bottom, a.bottom) - Math.max(box.top, a.top); // 纵向投影重叠长度
        const ox = Math.min(box.right, a.right) - Math.max(box.left, a.left); // 横向投影重叠长度
        const rowScore = Math.abs(a.cy - box.cy) + (oy > 2 ? 0 : 40);
        const colScore = Math.abs(a.cx - box.cx) + (ox > 2 ? 0 : 40);
        if (!h || rowScore < h.d) h = { o, a, d: rowScore };
        if (!v || colScore < v.d) v = { o, a, d: colScore };
    }
    // 每个方向只保留差值更小的一条边，避免四个数字同时出现造成干扰；对齐（0）也保留以显示“对齐”徽标
    const out: AlignMeasure[] = [];
    if (h) {
        const right = h.a.cx > box.cx;
        const mx = ((right ? box.right : h.a.right) + (right ? h.a.left : box.left)) / 2;
        const cand: AlignMeasure[] = [
            { otherId: h.o.id, edge: 'top', delta: round2(box.top - h.a.top), line: { axis: 'v', x: mx, y1: box.top, y2: h.a.top } },
            { otherId: h.o.id, edge: 'bottom', delta: round2(box.bottom - h.a.bottom), line: { axis: 'v', x: mx, y1: box.bottom, y2: h.a.bottom } }
        ];
        out.push(cand[Math.abs(cand[1].delta) < Math.abs(cand[0].delta) ? 1 : 0]);
    }
    if (v) {
        const below = v.a.cy > box.cy;
        const my = ((below ? box.bottom : v.a.bottom) + (below ? v.a.top : box.top)) / 2;
        const cand: AlignMeasure[] = [
            { otherId: v.o.id, edge: 'left', delta: round2(box.left - v.a.left), line: { axis: 'h', x1: box.left, x2: v.a.left, y: my } },
            { otherId: v.o.id, edge: 'right', delta: round2(box.right - v.a.right), line: { axis: 'h', x1: box.right, x2: v.a.right, y: my } }
        ];
        out.push(cand[Math.abs(cand[1].delta) < Math.abs(cand[0].delta) ? 1 : 0]);
    }
    return out;
}

/** 编辑对齐差：选区沿对应轴平移，使指定边缘与目标边缘相差 v（0=完全对齐） */
function applyAlignDelta(a: AlignMeasure, v: number): void {
    const o = getEl(a.otherId);
    const b = selectionAABB();
    if (!o || !b) return;
    const aa = getAABB(o);
    const d = round2(round2(v) - (b[a.edge] - aa[a.edge]));
    if (a.edge === 'top' || a.edge === 'bottom') moveSelected(0, d);
    else moveSelected(d, 0);
}

function applyNeighborGap(g: GapMeasure, v: number): void {
    const o = getEl(g.otherId);
    const b = measurementBounds(selectedEls());
    if (!o || !b) return;
    const a = measurementBounds([o]);
    if (!a) return;
    if (g.side === 'left') moveSelected(round2(a.right + v - b.left), 0);
    else if (g.side === 'right') moveSelected(round2(a.left - v - b.right), 0);
    else if (g.side === 'top') moveSelected(0, round2(a.bottom + v - b.top));
    else moveSelected(0, round2(a.top - v - b.bottom));
}

export function drawMeasure(): void {
    bindHudBoost();
    refreshRotateMarks();   // 四角旋转标识跟随几何 / 缩放变化，并供下方数值标签避让
    syncSelectionTools();
    const layer = $opt('measureLayer');
    if (!layer) return;
    if (layer.querySelector('.measure-input')) return;   // 编辑中不重绘，避免输入框被销毁
    layer.textContent = '';
    if (!state.settings.guides) return;
    const guideSel = currentGuide();
    if (guideSel) {
        if (state.settings.measureGuide !== false) drawGuideSelectionMeasure(layer, guideSel);
        return;
    }
    if (!state.selection.length) return;
    const box = selectionAABB();
    if (!box) return;
    // 简洁档（默认）：只保留尺寸 / 角度 / 边距；间距、对齐差与辅助线距离仅在近处出现，按住 Alt 临时展开全部
    const simple = state.settings.hudMode !== 'precise';
    const limit = {
        gap: hudLimitFor('gap', simple, hudBoost),
        align: hudLimitFor('align', simple, hudBoost),
        guide: hudLimitFor('guide', simple, hudBoost)
    };
    const measureBox = measurementBounds(selectedEls()) || box;
    const measurePoints = measurementPoints(selectedEls());
    const single = state.selection.length === 1 ? getEl(state.selection[0]) : null;
    const singleOutline = single ? measurementOutline(single) : null;
    // 多选包含锁定元素时也按只读处理：锁定成员不应被尺寸编辑顺带缩放
    const locked = single ? single.locked : selectedEls().some(e => e.locked);
    // 隔离模式只测量可见的选中物件，避免标注到已隐藏的邻居
    const measuredElements = state.isolating
        ? state.model.elements.filter(e => state.selection.includes(e.id))
        : state.model.elements;
    const z = state.zoom || 1;
    const X = (v: number) => round2(v * z + state.pan.x), Y = (v: number) => round2(v * z + state.pan.y);
    const cw = state.model.canvas.w, ch = state.model.canvas.h;

    /* ---- 基础构件：尺寸线层（先建保证在标签之下）、药丸标签 ---- */
    const lineLayer = (cls: string) => {
        const svg = document.createElementNS(SVG_NS, 'svg');
        svg.setAttribute('class', 'measure-lines' + (cls ? ' ' + cls : ''));
        svg.setAttribute('aria-hidden', 'true');
        layer.appendChild(svg);
        return (d: string) => {
            if (!d) return;
            const p = document.createElementNS(SVG_NS, 'path');
            p.setAttribute('d', d);
            svg.appendChild(p);
        };
    };
    const sizeLine = lineLayer('size-lines');
    const sizeExt = lineLayer('size-lines ext');
    const gapLine = lineLayer('');
    const alignLine = lineLayer('align-lines');
    const guideLine = lineLayer('guide-lines');
    const marginLine = lineLayer('margin-lines');

    const pending: MeasureTag[] = [];
    const addTag = (cls: string, fill: (d: HTMLDivElement) => void, cx: number, cy: number, opt?: { title?: string; mode?: 'center' | 'above' }): HTMLDivElement => {
        const d = document.createElement('div');
        d.className = 'measure-tag' + (cls ? ' ' + cls : '');
        d.style.left = cx + 'px';
        d.style.top = cy + 'px';
        fill(d);
        if (opt && opt.title) d.title = opt.title;
        layer.appendChild(d);
        pending.push({ d, cx, cy, mode: (opt && opt.mode) || 'above' });
        return d;
    };
    const tagKey = (d: HTMLElement, k: string) => {
        const s = document.createElement('span');
        s.className = 'measure-key';
        s.textContent = k;
        d.appendChild(s);
    };
    // 所有长度数值跟随步长单位；只读（锁定）时输出纯文本，否则输出可点击编辑的数值
    const unit = state.moveStepUnit || 'px';
    const tagVal = (d: HTMLElement, valuePx: number, apply: (vPx: number) => void, label: string, title?: string) => {
        if (locked) {
            const out = measureText(d, formatLengthDisplay(valuePx, unit));
            appendMeasureUnit(d, unit);
            return out;
        }
        return measureNum(d, valuePx, apply, label, title, valuePx, unit);
    };

    /* ---- 1. 自身尺寸：贴着物件自身边缘的 W / H 尺寸线（旋转后随物件倾斜） ---- */
    const angle = single ? ((Math.round(single.rotation) % 360) + 360) % 360 : 0;
    const rotated = !!(single && angle !== 0);
    const rot = rotated ? rotatorWorld(single!) : null;
    if (state.settings.measureSize !== false) {
        const sizeW = single ? single.w : box.w;
        const sizeH = single ? lineHeightFor(single) : box.h;
        // 物件四角（屏幕坐标）：多选或未旋转时等价于 AABB
        const corner: Point[] = (() => {
            if (!single) {
                return [{ x: X(box.left), y: Y(box.top) }, { x: X(box.right), y: Y(box.top) },
                    { x: X(box.right), y: Y(box.bottom) }, { x: X(box.left), y: Y(box.bottom) }];
            }
            const a = single.rotation * Math.PI / 180, cos = Math.cos(a), sin = Math.sin(a);
            const P = pivotWorld(single);
            const px = single.pivotX * single.w, py = single.pivotY * sizeH;
            return [[0, 0], [single.w, 0], [single.w, sizeH], [0, sizeH]].map(([lx, ly]) => {
                const dx = lx - px, dy = ly - py;
                return {
                    x: X(P.x + dx * cos - dy * sin),
                    y: Y(P.y + dx * sin + dy * cos)
                };
            });
        })();
        const rad = single ? single.rotation * Math.PI / 180 : 0;
        const upN = { x: Math.sin(rad), y: -Math.cos(rad) };      // 顶边外法线（屏幕方向）
        const leftN = { x: -Math.cos(rad), y: -Math.sin(rad) };   // 左边外法线
        const off = 18;
        const [cTL, cTR, cBR, cBL] = corner;
        // 尺寸线过分贴近视口边缘时翻到对侧，延伸线同步跟随
        const normal = (p: Point, n: Point, s: number): Point => ({ x: p.x + n.x * off * s, y: p.y + n.y * off * s });
        const vw = $('viewport').clientWidth, vh = $('viewport').clientHeight;
        let wA0 = cTL, wB0 = cTR;
        let wA = normal(wA0, upN, 1), wB = normal(wB0, upN, 1);
        if (Math.min(wA.y, wB.y) < 12 || Math.max(wA.y, wB.y) > vh - 12) {
            wA0 = cBL; wB0 = cBR;
            wA = normal(wA0, upN, -1); wB = normal(wB0, upN, -1);
        }
        let hA0 = cTL, hB0 = cBL;
        let hA = normal(hA0, leftN, 1), hB = normal(hB0, leftN, 1);
        if (Math.min(hA.x, hB.x) < 12 || Math.max(hA.x, hB.x) > vw - 12) {
            hA0 = cTR; hB0 = cBR;
            hA = normal(hA0, leftN, -1); hB = normal(hB0, leftN, -1);
        }
        sizeLine(measureDimSeg(wA.x, wA.y, wB.x, wB.y));
        // 延伸线：把尺寸线端点接回物件角点，旋转后也能看清对应哪条边；
        // 文字元素易产生长斜线遮挡相邻物件，默认不画延伸线
        if (single && single.type !== 'text') {
            sizeExt(`M ${round2(wA0.x)} ${round2(wA0.y)} L ${round2(wA.x)} ${round2(wA.y)} M ${round2(wB0.x)} ${round2(wB0.y)} L ${round2(wB.x)} ${round2(wB.y)}`);
        }
        const tW = rotated ? 0.28 : 0.5;
        const wTag = addTag('', d => {
            tagKey(d, 'W');
            tagVal(d, sizeW, v => measureApplySize('w', v), '宽度');
        }, round2(wA.x + (wB.x - wA.x) * tW), round2(wA.y + (wB.y - wA.y) * tW),
            { mode: 'center', title: '宽度：点击数值可直接修改（↑↓ 微调，Shift 加速）' });
        if (!locked && !(single && single.type === 'line')) {
            const lockBtn = document.createElement('button');
            lockBtn.type = 'button';
            lockBtn.className = 'measure-lock' + (state.geoRatioLocked ? ' active' : '');
            lockBtn.title = state.geoRatioLocked ? '已锁定宽高比，点击解锁' : '锁定宽高比';
            lockBtn.setAttribute('aria-label', state.geoRatioLocked ? '解除宽高比锁定' : '锁定宽高比');
            lockBtn.appendChild(iconEl(state.geoRatioLocked ? 'link' : 'unlink'));
            lockBtn.addEventListener('pointerdown', ev => { ev.preventDefault(); ev.stopPropagation(); });
            lockBtn.addEventListener('click', ev => {
                ev.preventDefault(); ev.stopPropagation();
                toggleSelectionLock();
                drawMeasure();
            });
            wTag.appendChild(lockBtn);
        }

        sizeLine(measureDimSeg(hA.x, hA.y, hB.x, hB.y));
        if (single && single.type !== 'text') {
            sizeExt(`M ${round2(hA0.x)} ${round2(hA0.y)} L ${round2(hA.x)} ${round2(hA.y)} M ${round2(hB0.x)} ${round2(hB0.y)} L ${round2(hB.x)} ${round2(hB.y)}`);
        }
        addTag('', d => {
            tagKey(d, 'H');
            if (single && single.type === 'line') {
                const s = measureText(d, formatLengthDisplay(sizeH, unit));
                appendMeasureUnit(d, unit);
                s.title = '线条显示高度由粗细决定，请在「线条样式」中调整粗细';
            } else tagVal(d, sizeH, v => measureApplySize('h', v), '高度');
        }, round2((hA.x + hB.x) / 2), round2((hA.y + hB.y) / 2),
            { mode: 'center', title: '高度：点击数值可直接修改（↑↓ 微调，Shift 加速）' });

        if (rotated && rot) {
            const rx = X(rot.x), ry = Y(rot.y);
            // 固定在当前物件旋转手柄正上方并优先占位：
            // 只认与模型计算结果同心（±8px）的 seed，避免多选/残留选中态时锚到别的物件的旋转手柄
            const knob = rotateHandleSeedRects().find(s =>
                Math.abs((s.l + s.r) / 2 - rx) < 8 && Math.abs((s.t + s.b) / 2 - ry) < 8);
            const ax = rx;
            const ay = knob ? knob.t - 14 : ry - 34;
            addTag('angle', d => {
                tagKey(d, '∠');
                if (locked) measureText(d, angle + '°');
                else {
                    measureNum(d, angle, v => { $<HTMLInputElement>('geoR').value = String(v); updateGeo('r'); }, '旋转角度', undefined, undefined, null);
                    measureText(d, '°');
                }
            }, round2(ax), round2(ay),
                { mode: 'center', title: '旋转角度：点击数值可直接修改（↑↓ 微调，Shift 加速，Enter 确认，Esc 取消）' });
        }
    }
    /* ---- 2. 相邻物件间距（近处才标注，避免远处长线干扰） ---- */
    if (state.settings.measureGap !== false) {
        const gaps = neighborGapsFor(measureBox, measuredElements, state.selection, measurePoints)
            .filter(g => Math.abs(g.gap) * z <= limit.gap)
            .sort((a, b) => Math.abs(a.gap) - Math.abs(b.gap));
        gaps.forEach(g => {
            const source = { x: X(g.sourcePoint.x), y: Y(g.sourcePoint.y) };
            const otherPoint = { x: X(g.otherPoint.x), y: Y(g.otherPoint.y) };
            const lineY = g.axis === 'h' ? Y(g.y) : 0;
            const lineX = g.axis === 'v' ? X(g.x) : 0;
            gapLine(g.axis === 'h'
                ? measureDimH(X(g.x1), X(g.x2), lineY)
                : measureDimV(lineX, Y(g.y1), Y(g.y2)));
            if (g.axis === 'h') {
                if (Math.abs(source.y - lineY) > 0.5) gapLine(`M ${round2(source.x)} ${round2(source.y)} V ${round2(lineY)}`);
                if (Math.abs(otherPoint.y - lineY) > 0.5) gapLine(`M ${round2(otherPoint.x)} ${round2(otherPoint.y)} V ${round2(lineY)}`);
            } else {
                if (Math.abs(source.x - lineX) > 0.5) gapLine(`M ${round2(source.x)} ${round2(source.y)} H ${round2(lineX)}`);
                if (Math.abs(otherPoint.x - lineX) > 0.5) gapLine(`M ${round2(otherPoint.x)} ${round2(otherPoint.y)} H ${round2(lineX)}`);
            }
            const ax = g.axis === 'h' ? (X(g.x1) + X(g.x2)) / 2 : X(g.x);
            const ay = g.axis === 'h' ? Y(g.y) : (Y(g.y1) + Y(g.y2)) / 2;
            const otherEl = getEl(g.otherId);
            const nm = otherEl ? otherEl.name : '相邻物件';
            const title = `与「${nm}」的${GAP_SIDE_NAME[g.side]}侧间距` + (g.gap < 0 ? '（负值表示重叠）' : '') + '：点击数值可直接修改';
            addTag('gap', d => {
                tagKey(d, GAP_ARROW[g.side]);
                tagVal(d, g.gap, v => applyNeighborGap(g, v), title);
            }, round2(ax), round2(ay), { mode: 'above', title });
        });
    }

    /* ---- 3. 边缘对齐差（0 时显示绿色“对齐”徽标） ---- */
    if (state.settings.measureAlign !== false) {
        const aligns = alignmentMeasures(box, measuredElements, state.selection)
            .filter(a => Math.abs(a.delta) < 0.5 || Math.abs(a.delta) * z <= limit.align);
        aligns.forEach(a => {
            const lenPx = (a.line.axis === 'h' ? Math.abs(X(a.line.x2) - X(a.line.x1)) : Math.abs(Y(a.line.y2) - Y(a.line.y1)));
            const aligned = Math.abs(a.delta) < 0.5;
            if (!aligned && lenPx > 6) {
                alignLine(a.line.axis === 'h'
                    ? measureDimH(X(a.line.x1), X(a.line.x2), Y(a.line.y), 3)
                    : measureDimV(X(a.line.x), Y(a.line.y1), Y(a.line.y2), 3));
            }
            const ax = a.line.axis === 'h' ? (X(a.line.x1) + X(a.line.x2)) / 2 : X(a.line.x);
            const ay = a.line.axis === 'h' ? Y(a.line.y) : (Y(a.line.y1) + Y(a.line.y2)) / 2;
            const other = getEl(a.otherId);
            const title = `与「${other ? other.name : ''}」${ALIGN_EDGE_NAME[a.edge]}对齐差` +
                (aligned ? '（已对齐）' : '（0=对齐，负=偏上/偏左）：点击数值可直接修改');
            addTag('adist' + (aligned ? ' aligned' : ''), d => {
                if (aligned) { tagKey(d, '✓'); measureText(d, '对齐'); }
                else { tagKey(d, 'Δ'); tagVal(d, a.delta, v => applyAlignDelta(a, v), title); }
            }, round2(ax), round2(ay), { mode: 'above', title });
        });
    }

    /* ---- 4. 与辅助线的垂直距离 ---- */
    if (state.settings.measureGuide !== false) {
        nearestGuidesToBox(box, 2).filter(({ m }) => m.dist * z <= limit.guide).forEach(({ g, m }) => {
            guideLine(guideSegPath(m, g, z, state.pan));
            const ax = (X(m.from.x) + X(m.to.x)) / 2, ay = (Y(m.from.y) + Y(m.to.y)) / 2;
            addTag('gdist', d => {
                tagKey(d, '↔');
                tagVal(d, m.dist, v => applyObjectGuideDistance(g, v), '与辅助线的垂直距离');
            }, round2(ax), round2(ay), { mode: 'above', title: '与辅助线的垂直距离：点击数值可直接修改' });
        });
    }

    /* ---- 5. 画布边距（远距离用短引线，避免横穿整幅画布） ---- */
    if (state.settings.measureCanvas !== false && single && singleOutline) {
        const moveBy = (dx: number, dy: number) => moveSelected(round2(dx), round2(dy));
        const spec = canvasMarginsFor(singleOutline, cw, ch).map(m => ({
            ...m,
            label: { left: '左边距', right: '右边距', top: '上边距', bottom: '下边距' }[m.side],
            apply: (v: number) => {
                const b = measurementBounds([single]);
                if (!b) return;
                if (m.side === 'left') moveBy(v - b.left, 0);
                else if (m.side === 'right') moveBy((cw - v) - b.right, 0);
                else if (m.side === 'top') moveBy(0, v - b.top);
                else moveBy(0, (ch - v) - b.bottom);
            }
        })).filter(m => m.value > 0.4);
        const nearest = spec.slice().sort((a, b) => a.value - b.value).slice(0, 2);
        spec.forEach(m => {
            const near = m.value * z <= MEASURE_LIMIT.margin;
            if (!near && nearest.indexOf(m) < 0) return;
            // 简洁档只保留最近的两条边距，避免四边标签同时围住物件；按住 Alt 或切到精准档显示全部
            if (simple && !hudBoost && nearest.indexOf(m) < 0) return;
            const len = near ? m.value : Math.min(56 / z, m.value * 0.85);
            let p1: Point, p2: Point;
            if (m.side === 'left') { p1 = { x: m.point.x - len, y: m.point.y }; p2 = m.point; }
            else if (m.side === 'right') { p1 = m.point; p2 = { x: m.point.x + len, y: m.point.y }; }
            else if (m.side === 'top') { p1 = { x: m.point.x, y: m.point.y - len }; p2 = m.point; }
            else { p1 = m.point; p2 = { x: m.point.x, y: m.point.y + len }; }
            const x1 = X(p1.x), x2 = X(p2.x), y1 = Y(p1.y), y2 = Y(p2.y);
            if (m.side === 'left' || m.side === 'right') marginLine(measureDimH(x1, x2, y1, 3));
            else marginLine(measureDimV(x1, y1, y2, 3));
            addTag('margin', d => {
                tagKey(d, { left: '左', right: '右', top: '上', bottom: '下' }[m.side]);
                tagVal(d, m.value, m.apply, m.label);
            }, round2((x1 + x2) / 2), round2((y1 + y2) / 2),
                { mode: 'above', title: m.label + '（到画布边缘）：点击数值可直接修改' });
        });
    }

    // 统一排版：尺寸标签优先占位，其余标签依次避让；旋转控件（四角 ↻ 与顶部旋转小圆点）是硬障碍
    const handles = rotateHandleSeedRects();
    const seeds: SeedRect[] = handles.slice();
    if (state.settings.measureSize !== false && rotated && rot) {
        const rx = X(rot.x), ry = Y(rot.y);
        seeds.push({ l: rx - 9, r: rx + 9, t: ry - 9, b: ry + 9 });
    }
    layoutMeasureTags(pending, seeds, handles);
    // 标签完成避让后再校正浮动工具条，确保不压住刚生成的可编辑数值
    requestAnimationFrame(syncSelectionTools);
}

setSelectionToolsMeasureRefresh(drawMeasure);

/** 选中辅助线：显示法向两侧最近物件的距离，编辑时移动辅助线本身 */
function drawGuideSelectionMeasure(layer: HTMLElement, g: Guide): void {
    const near = nearestObjectsToGuide(g);
    if (!near.length) return;
    const z = state.zoom || 1;
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('class', 'measure-lines guide-lines');
    svg.setAttribute('aria-hidden', 'true');
    near.forEach(({ m }) => {
        const p = document.createElementNS(SVG_NS, 'path');
        p.setAttribute('d', guideSegPath(m, g, z, state.pan));
        svg.appendChild(p);
    });
    layer.appendChild(svg);
    const seeds: SeedRect[] = [];
    const ctrl = $opt('guideCtrl');
    if (ctrl) {
        const vr = $('viewport').getBoundingClientRect();
        const cr = ctrl.getBoundingClientRect();
        seeds.push({ l: cr.left - vr.left, r: cr.right - vr.left, t: cr.top - vr.top, b: cr.bottom - vr.top });
    }
    const pending: MeasureTag[] = [];
    near.forEach(({ o, m }) => {
        if (state.isolating && !state.selection.includes(o.id)) return;
        const label = '辅助线与「' + o.name + '」的距离';
        const d = document.createElement('div');
        d.className = 'measure-tag gdist';
        const k = document.createElement('span');
        k.className = 'measure-key';
        k.textContent = '↔';
        d.appendChild(k);
        measureNum(d, m.dist, v => applyGuideDistance(g, v, o.id), label);
        d.title = label + '：点击数值可直接修改';
        layer.appendChild(d);
        pending.push({
            d,
            cx: ((m.from.x + m.to.x) / 2) * z + state.pan.x,
            cy: ((m.from.y + m.to.y) / 2) * z + state.pan.y,
            mode: 'above'
        });
    });
    layoutMeasureTags(pending, seeds);
    requestAnimationFrame(syncSelectionTools);
}