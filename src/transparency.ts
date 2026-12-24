/* 透明渐变工具：透明度蒙版、色标插值裁剪、本地坐标系导线几何与画布导线绘制 */
import { SVG_NS } from './constants';
import { state } from './state';
import { getEl } from './model';
import { elementLocalToWorld, elementWorldToLocal } from './geometry';
import { clamp, finite, round2 } from './utils';
import { clampGradientStops, fillToCSS } from './style';
import { drawLightRig } from './lightrig';
import type { CanvasElement, GradientStop, Point, TransparencyGradient } from './types';

/** 仅线条本身即纯描边不支持透明渐变；文字、形状、曲线、图片、布尔图形均通过透明度蒙版支持 */
export function supportsTransparency(el: CanvasElement): boolean {
    return el.type !== 'line';
}

/** 轮廓逆光：开口月牙弧光遮罩是否生效（未绑定、且已设置 arc 参数） */
export function hasLightArcMask(el: CanvasElement): boolean {
    const a = el.light?.arc;
    if (!a || el.light?.bindId) return false;
    return el.type !== 'line' && el.type !== 'image' && el.type !== 'curve' && el.type !== 'text';
}

/** 月牙弧光遮罩几何（比例均相对元素框 w / h） */
export interface ArcMaskGeom {
    /** 外椭圆中心（相对元素框的比例） */
    cx: number; cy: number;
    /** 外椭圆半径（相对宽 / 高的比例） */
    rx: number; ry: number;
    /** 内椭圆中心（朝开口方向偏移，让月牙在背面最厚、向开口两端收尖） */
    icx: number; icy: number;
    /** 内椭圆半径 */
    irx: number; iry: number;
    /** 起始角与扫过角（度，顺时针，0° 指向右侧） */
    start: number; sweep: number;
}

/**
 * 由弧光参数推导月牙遮罩几何：
 * 外椭圆半径取 0.66（盖过圆形元素半径 0.5 + 羽化外扩），内椭圆半径 0.28 + 0.12×偏心率，
 * 偏心率越大月牙越细、内椭圆朝开口方向偏移越大（月牙在背面最厚、向开口两端收尖）。
 */
export function lightArcGeom(el: CanvasElement): ArcMaskGeom | null {
    if (!hasLightArcMask(el)) return null;
    const arc = el.light!.arc!;
    const ecc = clamp(arc.eccentricity, 0, 1);
    const mid = (arc.start + arc.sweep / 2) * Math.PI / 180;
    const gapRad = mid + Math.PI; // 开口（面向光源）方向
    const outer = 0.66;
    const inner = 0.34 + 0.14 * ecc;
    const shift = 0.12 * ecc;
    return {
        cx: 0.5, cy: 0.5,
        rx: outer, ry: outer,
        icx: 0.5 + Math.cos(gapRad) * shift,
        icy: 0.5 + Math.sin(gapRad) * shift,
        irx: inner, iry: inner,
        start: arc.start, sweep: arc.sweep
    };
}

function arcPoint(cx: number, cy: number, rx: number, ry: number, deg: number): Point {
    const r = deg * Math.PI / 180;
    return { x: cx + rx * Math.cos(r), y: cy + ry * Math.sin(r) };
}

/** 月牙弧光遮罩柔化半径（px）：让遮罩边缘柔和过渡，避免硬切出「剪纸」弧边 */
export function lightArcMaskBlur(w: number, h: number): number {
    return round2(clamp(Math.min(w, h) * 0.05, 4, 18));
}

/** 月牙弧光遮罩路径（白色区域 = 可见）：外椭圆扇形减去内椭圆扇形（内椭圆可偏心） */
export function lightArcMaskPaths(el: CanvasElement, w: number, h: number): { d: string; cx: number; cy: number; blur: number } | null {
    const g = lightArcGeom(el);
    if (!g) return null;
    const cx = g.cx * w, cy = g.cy * h;
    const rx = g.rx * w, ry = g.ry * h;
    const icx = g.icx * w, icy = g.icy * h, irx = g.irx * w, iry = g.iry * h;
    const start = g.start, end = g.start + g.sweep;
    const large = g.sweep > 180 ? 1 : 0;
    const o0 = arcPoint(cx, cy, rx, ry, start), o1 = arcPoint(cx, cy, rx, ry, end);
    const i1 = arcPoint(icx, icy, irx, iry, end), i0 = arcPoint(icx, icy, irx, iry, start);
    const n = (v: number): string => `${round2(v)}`;
    const d = `M ${n(o0.x)} ${n(o0.y)} A ${n(rx)} ${n(ry)} 0 ${large} 1 ${n(o1.x)} ${n(o1.y)}`
        + ` L ${n(i1.x)} ${n(i1.y)} A ${n(irx)} ${n(iry)} 0 ${large} 0 ${n(i0.x)} ${n(i0.y)} Z`;
    return { d, cx, cy, blur: lightArcMaskBlur(w, h) };
}

/** 月牙弧光遮罩的 CSS mask-image（内联 SVG data URI）。
 *  注意：CSS mask-image 对图片源按 alpha 通道取遮罩（不是亮度），所以必须透明底 + 不透明弧光路径；
 *  黑色底 + 白色路径只在 SVG <mask>（亮度模式）与 Canvas destination-in 中成立。 */
export function lightArcMaskCSS(el: CanvasElement, w: number, h: number): string {
    const paths = lightArcMaskPaths(el, w, h);
    if (!paths) return '';
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${round2(w)} ${round2(h)}" preserveAspectRatio="none">`
        + `<defs><filter id="b" x="-50%" y="-50%" width="200%" height="200%">`
        + `<feGaussianBlur stdDeviation="${paths.blur}"/></filter></defs>`
        + `<path d="${paths.d}" fill="#ffffff" filter="url(#b)"/></svg>`;
    return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

export type TransparencyGuideHandle = 'start' | 'end' | 'angle' | 'step' | 'center' | 'radius';

const round4 = (v: number): number => Math.round(v * 10000) / 10000;

export function defaultTransparency(): TransparencyGradient {
    return { mode: 'linear', start: 0, end: 100, step: 10, angle: 90, posX: 50, posY: 50, startAlpha: 1, endAlpha: 0 };
}

/** 起点/终点不透明度（0–1），旧存档缺省按 1 / 0 处理 */
export function transparencyAlphas(t: TransparencyGradient): { startAlpha: number; endAlpha: number } {
    return {
        startAlpha: clamp(finite(t.startAlpha, 1), 0, 1),
        endAlpha: clamp(finite(t.endAlpha, 0), 0, 1)
    };
}

/** 一键反相：交换起点与终点不透明度（位置与方向保持不变，用于椭圆暗角或反向渐隐） */
export function invertTransparency(t: TransparencyGradient): void {
    const a = transparencyAlphas(t);
    t.startAlpha = a.endAlpha;
    t.endAlpha = a.startAlpha;
}

/** 起止导线之间生成平滑透明色标（位置可在 -200..300 之间）；step 只用于刻度/色标密度，不改变线性透明度曲线 */
export function transparencyStops(t: TransparencyGradient): GradientStop[] {
    let start = clamp(finite(t.start, 0), -200, 300);
    let end = clamp(finite(t.end, 100), -200, 300);
    if (end - start < 1) {
        if (start + 1 <= 300) end = start + 1;
        else start = end - 1;
    }
    const { startAlpha, endAlpha } = transparencyAlphas(t);
    const step = clamp(finite(t.step, 10), 1, 50);
    const positions: number[] = [start];
    for (let p = start + step; p < end - 0.001; p += step) positions.push(round2(p));
    positions.push(end);
    return positions.map(pos => {
        const frac = clamp((pos - start) / (end - start), 0, 1);
        return {
            color: '#000000',
            pos: round2(pos),
            alpha: round4(startAlpha + (endAlpha - startAlpha) * frac)
        };
    });
}

/** 将 transparencyStops(t) 裁剪插值到 [0, 100] 区间：精确计算并补齐 pos = 0 与 pos = 100 处的插值 alpha。
 *  供 CSS mask-image / Canvas addColorStop / SVG <stop offset> 统一使用，避免越界色标导致报错或插值跳变。 */
export function transparencyMaskStops(t: TransparencyGradient, color = '#000000'): GradientStop[] {
    const clipped = clampGradientStops(transparencyStops(t), 0, 100);
    return clipped.map(s => ({
        color,
        pos: clamp(round2(s.pos), 0, 100),
        alpha: round4(clamp(finite(s.alpha, 1), 0, 1))
    }));
}

/** 透明度蒙版 CSS（CSS mask-image 走 alpha 通道，颜色设黑只取 alpha）：只影响可见度，保留原填充/图片/描边 */
export function transparencyMaskCSS(el: CanvasElement): string {
    const t = el.transparency;
    if (!t || !supportsTransparency(el)) return '';
    return fillToCSS({
        ...el.fill,
        enabled: true,
        mode: t.mode,
        angle: t.angle,
        posX: t.posX,
        posY: t.posY,
        start: '#000000',
        end: '#000000',
        stops: transparencyMaskStops(t, '#000000'),
        alpha: 1
    });
}

interface TransparencyAxis { dir: Point; center: Point; from: Point; to: Point; len: number }

/** 元素本地空间内的渐变轴参数：角度采用 CSS 约定（0° 向上，90° 向右），半轴长与 canvasGradient / CSS 渐变线一致 */
function localAxisOf(el: CanvasElement, t: TransparencyGradient): { dx: number; dy: number; cx: number; cy: number; len: number } {
    const rad = t.angle * Math.PI / 180;
    const dx = Math.sin(rad), dy = -Math.cos(rad);
    const len = Math.max(1e-6, (Math.abs(el.w * dx) + Math.abs(el.h * dy)) / 2);
    return { dx, dy, cx: el.w / 2, cy: el.h / 2, len };
}

/** 基于元素本地尺寸 (w, h) 计算轴向中心与两端点，再经本地→世界变换映射（旋转/倾斜后导线与实际蒙版严格对齐） */
function axisOf(el: CanvasElement, t: TransparencyGradient): TransparencyAxis {
    const la = localAxisOf(el, t);
    const center = elementLocalToWorld(el, la.cx, la.cy);
    const from = elementLocalToWorld(el, la.cx - la.dx * la.len, la.cy - la.dy * la.len);
    const to = elementLocalToWorld(el, la.cx + la.dx * la.len, la.cy + la.dy * la.len);
    const wdx = to.x - from.x, wdy = to.y - from.y;
    const wl = Math.max(1e-6, Math.hypot(wdx, wdy));
    return { dir: { x: wdx / wl, y: wdy / wl }, center, from, to, len: wl / 2 };
}

export function transparencyPointAt(el: CanvasElement, percent: number): Point {
    const t = el.transparency || defaultTransparency();
    const la = localAxisOf(el, t);
    const d = (clamp(percent, -200, 300) / 50 - 1) * la.len;
    return elementLocalToWorld(el, la.cx + la.dx * d, la.cy + la.dy * d);
}

/** 世界坐标 → 渐变起止百分比：先转回元素本地坐标，再投影到本地梯度轴（与 transparencyPointAt 严格互逆） */
export function transparencyPercentAt(el: CanvasElement, t: TransparencyGradient, p: Point): number {
    const loc = elementWorldToLocal(el, p);
    const la = localAxisOf(el, t);
    const proj = (loc.x - la.cx) * la.dx + (loc.y - la.cy) * la.dy;
    return round2((proj / la.len + 1) * 50);
}

/** 拖拽方向 → CSS 渐变角度（0° 向上，90° 向右）；传入 el 时把世界坐标转回本地空间再算角度；Shift 按 15° 吸附 */
export function angleForDrag(from: Point, to: Point, snap = false, el?: CanvasElement): number {
    const a = el ? elementWorldToLocal(el, from) : from;
    const b = el ? elementWorldToLocal(el, to) : to;
    const dx = b.x - a.x, dy = b.y - a.y;
    if (Math.hypot(dx, dy) < 2) return 90;
    let deg = Math.atan2(dx, -dy) * 180 / Math.PI;
    if (deg < 0) deg += 360;
    if (snap) deg = Math.round(deg / 15) * 15;
    return round2(((deg % 360) + 360) % 360);
}

export function applyDragToTransparency(el: CanvasElement, from: Point, to: Point, snap = false): void {
    const t = el.transparency || defaultTransparency();
    t.angle = angleForDrag(from, to, snap, el);
    const a = transparencyPercentAt(el, t, from);
    const b = transparencyPercentAt(el, t, to);
    t.start = clamp(Math.min(a, b), -200, 300);
    t.end = clamp(Math.max(a, b), -200, 300);
    if (t.end - t.start < 1) t.end = Math.min(300, t.start + 1);
}

/** 椭圆透明本地半径基准：与 canvasGradient 的 Math.max(w, h) * 0.75 保持一致 */
function radialRadiusPx(el: CanvasElement): number {
    return Math.max(1, Math.max(el.w, el.h) * 0.75);
}

export function radialCenterWorld(el: CanvasElement): Point {
    const t = el.transparency || defaultTransparency();
    const cx = clamp(finite(t.posX, 50), 0, 100) / 100 * el.w;
    const cy = clamp(finite(t.posY, 50), 0, 100) / 100 * el.h;
    return elementLocalToWorld(el, cx, cy);
}

/** 椭圆透明扩散半径手柄位置：沿本地角度方向，距离中心 (pct / 100) * radialRadiusPx */
export function radialRadiusPointAt(el: CanvasElement, t: TransparencyGradient, pct: number): Point {
    const rad = t.angle * Math.PI / 180;
    const cx = clamp(finite(t.posX, 50), 0, 100) / 100 * el.w;
    const cy = clamp(finite(t.posY, 50), 0, 100) / 100 * el.h;
    const dist = (pct / 100) * radialRadiusPx(el);
    return elementLocalToWorld(el, cx + Math.sin(rad) * dist, cy - Math.cos(rad) * dist);
}

export function applyGuideToTransparency(el: CanvasElement, handle: TransparencyGuideHandle, world: Point, snap = false): void {
    const t = el.transparency;
    if (!t) return;
    if (handle === 'angle') {
        const loc = elementWorldToLocal(el, world);
        t.angle = angleForDrag({ x: el.w / 2, y: el.h / 2 }, loc, snap);
        return;
    }
    if (handle === 'center') {
        const loc = elementWorldToLocal(el, world);
        t.posX = round2(clamp(loc.x / Math.max(1, el.w) * 100, 0, 100));
        t.posY = round2(clamp(loc.y / Math.max(1, el.h) * 100, 0, 100));
        return;
    }
    if (handle === 'radius') {
        const loc = elementWorldToLocal(el, world);
        const cx = clamp(finite(t.posX, 50), 0, 100) / 100 * el.w;
        const cy = clamp(finite(t.posY, 50), 0, 100) / 100 * el.h;
        const dist = Math.hypot(loc.x - cx, loc.y - cy);
        const pct = clamp(round2(dist / radialRadiusPx(el) * 100), -200, 300);
        t.end = Math.max(t.start + 1, pct);
        return;
    }
    const pct = clamp(transparencyPercentAt(el, t, world), -200, 300);
    if (handle === 'start') t.start = Math.min(pct, t.end - 1);
    else if (handle === 'end') t.end = Math.max(pct, t.start + 1);
    else t.step = clamp(Math.round(pct - t.start), 1, 50);
}

/** 在视口层绘制透明导线：线性为端点+方形角度手柄；椭圆为中心圆点+半径手柄（隐藏无用角度手柄） */
export function drawTransparencyGuides(): void {
    drawLightRig();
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
    if (t.mode === 'radial') {
        const centerPt = radialCenterWorld(el);
        const spreadEnd = Math.max(t.end, t.start + 20);
        const radiusPt = radialRadiusPointAt(el, t, spreadEnd);
        layer.appendChild(svg('line', {
            x1: X(centerPt.x), y1: Y(centerPt.y), x2: X(radiusPt.x), y2: Y(radiusPt.y), class: 'transparency-radius-axis'
        }));
        layer.appendChild(svg('circle', {
            cx: X(centerPt.x), cy: Y(centerPt.y), r: 8, class: 'transparency-handle center',
            'data-id': el.id, 'data-handle': 'center', title: '拖动调整椭圆透明中心位置'
        }));
        layer.appendChild(svg('circle', {
            cx: X(radiusPt.x), cy: Y(radiusPt.y), r: 7, class: 'transparency-handle radius',
            'data-id': el.id, 'data-handle': 'radius', title: '拖动调整椭圆透明扩散范围'
        }));
    } else {
        const angleGap = 18 / state.zoom;
        const anglePoint = { x: a.to.x + nx * angleGap, y: a.to.y + ny * angleGap };
        layer.appendChild(svg('rect', {
            x: X(anglePoint.x) - 6, y: Y(anglePoint.y) - 6, width: 12, height: 12, rx: 2,
            class: 'transparency-handle angle', 'data-id': el.id, 'data-handle': 'angle'
        }));
    }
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
