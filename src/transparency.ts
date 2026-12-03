/* 透明渐变工具：渐变合成、导线几何与画布导线绘制 */
import { SVG_NS } from './constants';
import { state } from './state';
import { getEl } from './model';
import { getAABB } from './geometry';
import { clamp, finite, round2 } from './utils';
import { fillStops, fillToCSS, mixHex } from './style';
import type { CanvasElement, Fill, GradientStop, Point, TransparencyGradient } from './types';

/** 线条与图片没有可渐变填充区域，透明工具不接管；文字通过遮罩支持 */
export function supportsTransparency(el: CanvasElement): boolean {
    return el.type !== 'line' && el.type !== 'image';
}

export function defaultTransparency(): TransparencyGradient {
    return { mode: 'linear', start: 0, end: 100, step: 10, angle: 90, posX: 50, posY: 50 };
}

/** 起止导线之间生成平滑透明色标；step 只用于导线刻度密度，不改变透明度曲线 */
export function transparencyStops(t: TransparencyGradient): GradientStop[] {
    let start = clamp(finite(t.start, 0), -200, 300);
    let end = clamp(finite(t.end, 100), -200, 300);
    if (end - start < 1) {
        if (end >= 300) start = end - 1;
        else end = start + 1;
    }
    const step = clamp(finite(t.step, 10), 1, 50);
    const positions: number[] = [start];
    for (let p = start + step; p < end - 0.001; p += step) positions.push(round2(p));
    positions.push(end);
    return positions.map(pos => ({
        color: '#000000',
        pos: round2(pos),
        alpha: round2(clamp(1 - (pos - start) / (end - start), 0, 1))
    }));
}

function colorAt(stops: GradientStop[], pos: number): string {
    if (!stops.length) return '#000000';
    if (pos <= stops[0].pos) return stops[0].color;
    for (let i = 1; i < stops.length; i++) {
        const a = stops[i - 1], b = stops[i];
        if (pos <= b.pos) {
            const span = b.pos - a.pos;
            return span <= 0 ? b.color : mixHex(a.color, b.color, (pos - a.pos) / span);
        }
    }
    return stops[stops.length - 1].color;
}

/** 文字透明遮罩：用黑色 alpha 渐变只影响可见度，不改变文字颜色 */
export function transparencyMaskCSS(el: CanvasElement): string {
    const t = el.transparency;
    if (!t) return '';
    return fillToCSS({
        ...el.fill,
        enabled: true,
        mode: t.mode,
        angle: t.angle,
        posX: t.posX,
        posY: t.posY,
        start: '#000000',
        end: '#000000',
        stops: transparencyStops(t).map(s => ({ ...s, color: '#000000' })),
        alpha: 1
    });
}

/** 把物件原始填充与透明渐变合成为可直接交给 CSS / Canvas / SVG 的填充 */
export function visualFill(el: CanvasElement): Fill {
    const t = el.transparency;
    if (!t || !supportsTransparency(el)) return el.fill;
    const base = el.fill.mode === 'solid'
        ? [{ color: el.fill.color, pos: 0 }, { color: el.fill.color, pos: 100 }]
        : fillStops(el.fill);
    const stops = transparencyStops(t).map(s => ({ ...s, color: colorAt(base, s.pos) }));
    return {
        ...el.fill,
        mode: t.mode,
        angle: t.angle,
        posX: t.posX,
        posY: t.posY,
        start: stops[0].color,
        end: stops[stops.length - 1].color,
        stops
    };
}

interface TransparencyAxis { dir: Point; center: Point; from: Point; to: Point; len: number }

function axisOf(el: CanvasElement, t: TransparencyGradient): TransparencyAxis {
    const rad = t.angle * Math.PI / 180;
    const sin = Math.sin(rad), cos = Math.cos(rad);
    const dir = { x: sin, y: -cos };
    const box = getAABB(el);
    const len = Math.max(1, (Math.abs(box.w * sin) + Math.abs(box.h * cos)) / 2);
    const center = { x: box.cx, y: box.cy };
    return {
        dir, center, len,
        from: { x: center.x - dir.x * len, y: center.y - dir.y * len },
        to: { x: center.x + dir.x * len, y: center.y + dir.y * len }
    };
}

export function transparencyPointAt(el: CanvasElement, percent: number): Point {
    const t = el.transparency || defaultTransparency();
    const a = axisOf(el, t);
    const d = (clamp(percent, -200, 300) / 50 - 1) * a.len;
    return { x: a.center.x + a.dir.x * d, y: a.center.y + a.dir.y * d };
}

export function transparencyPercentAt(el: CanvasElement, t: TransparencyGradient, p: Point): number {
    const a = axisOf(el, t);
    const d = (p.x - a.center.x) * a.dir.x + (p.y - a.center.y) * a.dir.y;
    return round2((d / a.len + 1) * 50);
}

/** 拖拽方向 → CSS 渐变角度（0° 向上，90° 向右），Shift 时按 15° 吸附 */
export function angleForDrag(from: Point, to: Point, snap = false): number {
    const dx = to.x - from.x, dy = to.y - from.y;
    if (Math.hypot(dx, dy) < 2) return 90;
    let deg = Math.atan2(dx, -dy) * 180 / Math.PI;
    if (deg < 0) deg += 360;
    if (snap) deg = Math.round(deg / 15) * 15;
    return round2(((deg % 360) + 360) % 360);
}

export function applyDragToTransparency(el: CanvasElement, from: Point, to: Point, snap = false): void {
    const t = el.transparency || defaultTransparency();
    t.angle = angleForDrag(from, to, snap);
    const a = transparencyPercentAt(el, t, from);
    const b = transparencyPercentAt(el, t, to);
    t.start = clamp(Math.min(a, b), -200, 300);
    t.end = clamp(Math.max(a, b), -200, 300);
    if (t.end - t.start < 1) t.end = Math.min(300, t.start + 1);
}

export function applyGuideToTransparency(el: CanvasElement, handle: 'start' | 'end' | 'angle' | 'step', world: Point): void {
    const t = el.transparency;
    if (!t) return;
    if (handle === 'angle') {
        const a = axisOf(el, t);
        t.angle = angleForDrag(a.center, world);
        return;
    }
    const pct = clamp(transparencyPercentAt(el, t, world), -200, 300);
    if (handle === 'start') t.start = Math.min(pct, t.end - 1);
    else if (handle === 'end') t.end = Math.max(pct, t.start + 1);
    else t.step = clamp(Math.round(pct - t.start), 1, 50);
}

/** 在视口层绘制透明导线：端点拖动位置、方形手柄旋转，刻度间隔由 step 决定 */
export function drawTransparencyGuides(): void {
    const layer = document.getElementById('transparencyLayer') as SVGSVGElement | null;
    if (!layer) return;
    layer.textContent = '';
    if (state.preview || state.selection.length !== 1) return;
    const el = getEl(state.selection[0]);
    if (!el || !el.transparency || !supportsTransparency(el)) return;
    const t = el.transparency;
    const a = axisOf(el, t);
    const X = (v: number): number => round2(v * state.zoom + state.pan.x);
    const Y = (v: number): number => round2(v * state.zoom + state.pan.y);
    const svg = (name: string, attrs: Record<string, string | number>): SVGElement => {
        const n = document.createElementNS(SVG_NS, name);
        Object.entries(attrs).forEach(([k, v]) => n.setAttribute(k, String(v)));
        return n;
    };

    const startPoint = transparencyPointAt(el, t.start);
    const endPoint = transparencyPointAt(el, t.end);
    layer.appendChild(svg('line', {
        x1: X(startPoint.x), y1: Y(startPoint.y), x2: X(endPoint.x), y2: Y(endPoint.y), class: 'transparency-axis'
    }));
    const nx = -a.dir.y, ny = a.dir.x;
    for (let p = t.start; p <= t.end + 0.001; p += t.step) {
        const c = transparencyPointAt(el, p);
        layer.appendChild(svg('line', {
            x1: X(c.x - nx * 6), y1: Y(c.y - ny * 6),
            x2: X(c.x + nx * 6), y2: Y(c.y + ny * 6), class: 'transparency-tick'
        }));
    }
    ([['start', t.start], ['end', t.end]] as const).forEach(([handle, pct]) => {
        const c = transparencyPointAt(el, pct);
        const n = svg('circle', {
            cx: X(c.x), cy: Y(c.y), r: 7, class: `transparency-handle ${handle}`,
            'data-id': el.id, 'data-handle': handle
        });
        layer.appendChild(n);
    });
    const angleGap = 18 / state.zoom;
    const anglePoint = { x: a.to.x + nx * angleGap, y: a.to.y + ny * angleGap };
    layer.appendChild(svg('rect', {
        x: X(anglePoint.x) - 6, y: Y(anglePoint.y) - 6, width: 12, height: 12, rx: 2,
        class: 'transparency-handle angle', 'data-id': el.id, 'data-handle': 'angle'
    }));
    const stepAt = transparencyPointAt(el, Math.min(t.end, t.start + t.step));
    const stepGap = 13 / state.zoom;
    const stepPoint = { x: stepAt.x + nx * stepGap, y: stepAt.y + ny * stepGap };
    layer.appendChild(svg('rect', {
        x: X(stepPoint.x) - 4, y: Y(stepPoint.y) - 4, width: 8, height: 8, rx: 1,
        class: 'transparency-handle step', 'data-id': el.id, 'data-handle': 'step',
        title: '拖动调整导线刻度步长'
    }));
    const clear = svg('g', {
        class: 'transparency-handle transparency-clear', 'data-id': el.id, 'data-act': 'clearTransparency',
        title: '清除透明渐变'
    });
    clear.appendChild(svg('circle', { cx: X(a.from.x), cy: Y(a.from.y) - 20, r: 9 }));
    clear.appendChild(svg('path', {
        d: `M${X(a.from.x) - 3.5} ${Y(a.from.y) - 23.5}l7 7M${X(a.from.x) + 3.5} ${Y(a.from.y) - 23.5}l-7 7`,
        fill: 'none', stroke: 'currentColor', 'stroke-width': 1.6
    }));
    layer.appendChild(clear);
}
