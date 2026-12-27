/* 统一几何（旋转 + 倾斜感知，支持自定义枢轴） */
import type { CanvasElement, AABB, Point } from './types';
import { clamp, finite, round2 } from './utils';
import { selectedEls } from './model';
import { lineHeightFor } from './style';

function skewTans(el: CanvasElement): { kx: number; ky: number } {
    const kx = Math.tan(clamp(finite(el.skewX, 0), -85, 85) * Math.PI / 180);
    const ky = Math.tan(clamp(finite(el.skewY, 0), -85, 85) * Math.PI / 180);
    return { kx, ky };
}
function elementRenderH(el: CanvasElement): number {
    return el.type === 'line' ? lineHeightFor(el) : el.h;
}
/** 元素局部坐标 → 世界坐标（先倾斜、再旋转，围绕枢轴；不含内容镜像，用于选框与手柄） */
export function elementFrameToWorld(el: CanvasElement, lx: number, ly: number, x = el.x, y = el.y): Point {
    const h = elementRenderH(el);
    const rad = finite(el.rotation, 0) * Math.PI / 180, cos = Math.cos(rad), sin = Math.sin(rad);
    const { kx, ky } = skewTans(el);
    const px = finite(el.pivotX, 0.5) * el.w, py = finite(el.pivotY, 0.5) * h;
    const dx = lx - px, dy = ly - py;
    const sx = dx + kx * dy, sy = dy + ky * dx;
    return { x: x + px + sx * cos - sy * sin, y: y + py + sx * sin + sy * cos };
}
/** 内容局部坐标 → 世界坐标（含内容镜像，围绕元素框中心） */
export function elementLocalToWorld(el: CanvasElement, lx: number, ly: number, x = el.x, y = el.y): Point {
    const h = elementRenderH(el);
    return elementFrameToWorld(el, el.flipX ? el.w - lx : lx, el.flipY ? h - ly : ly, x, y);
}
/** 世界坐标 → 内容局部坐标（反向旋转 + 反向倾斜 + 反向镜像） */
export function elementWorldToLocal(el: CanvasElement, p: Point): Point {
    const h = elementRenderH(el);
    const rad = finite(el.rotation, 0) * Math.PI / 180, cos = Math.cos(rad), sin = Math.sin(rad);
    const { kx, ky } = skewTans(el);
    const px = finite(el.pivotX, 0.5) * el.w, py = finite(el.pivotY, 0.5) * h;
    const dx = p.x - el.x - px, dy = p.y - el.y - py;
    const rx = dx * cos + dy * sin, ry = -dx * sin + dy * cos;
    const det = 1 - kx * ky;
    let lx = px + rx, ly = py + ry;
    if (Math.abs(det) >= 1e-6) {
        lx = px + (rx - kx * ry) / det;
        ly = py + (ry - ky * rx) / det;
    }
    return { x: el.flipX ? el.w - lx : lx, y: el.flipY ? h - ly : ly };
}
/** 元素四角（世界坐标，含旋转 / 倾斜 / 自定义枢轴），顺序为左上 / 右上 / 右下 / 左下 */
export function elementCorners(el: CanvasElement): Point[] {
    const h = el.type === 'line' ? lineHeightFor(el) : el.h;
    return [
        elementLocalToWorld(el, 0, 0), elementLocalToWorld(el, el.w, 0),
        elementLocalToWorld(el, el.w, h), elementLocalToWorld(el, 0, h)
    ];
}
export function getAABB(el: CanvasElement): AABB {
    const corners = elementCorners(el);
    let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
    corners.forEach(p => {
        left = Math.min(left, p.x); top = Math.min(top, p.y);
        right = Math.max(right, p.x); bottom = Math.max(bottom, p.y);
    });
    return { left, top, right, bottom, w: right - left, h: bottom - top, cx: (left + right) / 2, cy: (top + bottom) / 2 };
}
/** 元素枢轴的世界坐标 */
export function pivotWorld(el: CanvasElement): Point {
    const h = el.type === 'line' ? lineHeightFor(el) : el.h;
    return { x: el.x + el.pivotX * el.w, y: el.y + el.pivotY * h };
}
/** 旋转手柄的世界坐标（用于让尺寸标注避开它）；手柄不参与内容镜像 */
export function rotatorWorld(el: CanvasElement): Point {
    return elementFrameToWorld(el, el.w / 2, -27);
}
/** 设置枢轴（比例坐标）。keepShape=true 时补偿 x/y，使图形在屏幕上保持不动 */
export function setPivot(el: CanvasElement, fx: number, fy: number, keepShape?: boolean): void {
    fx = clamp(finite(fx, 0.5), -2, 3);
    fy = clamp(finite(fy, 0.5), -2, 3);
    const h = el.type === 'line' ? lineHeightFor(el) : el.h;
    if (keepShape && (el.rotation || el.skewX || el.skewY)) {
        const p = pivotWorld(el);
        const rad = finite(el.rotation, 0) * Math.PI / 180, cos = Math.cos(rad), sin = Math.sin(rad);
        const { kx, ky } = skewTans(el);
        const dx = (fx - el.pivotX) * el.w, dy = (fy - el.pivotY) * h;
        const sx = dx + kx * dy, sy = dy + ky * dx;
        const tx = sx * cos - sy * sin, ty = sx * sin + sy * cos;
        el.x = round2(p.x + tx - fx * el.w);
        el.y = round2(p.y + ty - fy * h);
    }
    el.pivotX = round2(fx * 100) / 100;
    el.pivotY = round2(fy * 100) / 100;
}
export function selectionAABB(): AABB | null {
    const els = selectedEls();
    if (!els.length) return null;
    let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
    els.forEach(el => {
        const a = getAABB(el);
        l = Math.min(l, a.left); t = Math.min(t, a.top);
        r = Math.max(r, a.right); b = Math.max(b, a.bottom);
    });
    return { left: l, top: t, right: r, bottom: b, w: r - l, h: b - t, cx: (l + r) / 2, cy: (t + b) / 2 };
}
export function normalizeZFromOrder(order: CanvasElement[]): void {
    order.forEach((el, i) => { el.zIndex = i + 1; });
}
/** 点到线段的最短距离（纯几何，供线条命中容差等使用） */
export function pointSegDistance(p: Point, a: Point, b: Point): number {
    const vx = b.x - a.x, vy = b.y - a.y;
    const len2 = vx * vx + vy * vy;
    if (len2 < 1e-9) return Math.hypot(p.x - a.x, p.y - a.y);
    let t = ((p.x - a.x) * vx + (p.y - a.y) * vy) / len2;
    t = clamp(t, 0, 1);
    return Math.hypot(p.x - (a.x + vx * t), p.y - (a.y + vy * t));
}
/** 线条中心线两端点的世界坐标（含旋转 / 倾斜 / 自定义枢轴；波浪线取包围盒竖直中线） */
export function lineCenterEnds(el: CanvasElement): [Point, Point] | null {
    if (el.type !== 'line' || !el.line) return null;
    const h = lineHeightFor(el);
    return [elementFrameToWorld(el, 0, h / 2), elementFrameToWorld(el, el.w, h / 2)];
}

