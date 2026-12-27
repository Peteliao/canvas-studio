/* 统一世界坐标几何命中检测（Hit-Test）：按 Z 序精确拾取，无填充图形内部可穿透到下层。
 * 摆脱 DOM 盒子 / .stroke-overlay 容器对透明内部的拦截，供点击、双击、右键、悬停与框选共用。 */
import { state } from './state';
import { curveFillOn, curveStrokeOn, curveSegPts, cubicAt, sortedElements } from './model';
import { elementWorldToLocal, elementLocalToWorld, lineCenterEnds, pointSegDistance } from './geometry';
import { shapePoints } from './shapes';
import { fillStops, lineHeightFor } from './style';
import { clamp, finite } from './utils';
import { dimensionHit } from './dimension-core';
import type { AABB, CanvasElement, Fill, Point } from './types';

/** 屏幕恒定容差（世界坐标）：保证 1–2px 细描边缩放时也能轻松点中 */
export function hitTolerance(zoom = state.zoom): number {
    return Math.max(4, 5 / Math.max(0.05, zoom || 1));
}

function stopAlpha(color: string, alpha?: number): number {
    if (!color || !/^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(color)) return clamp(finite(alpha ?? 1, 1), 0, 1);
    const a = color.length === 9 ? parseInt(color.slice(7, 9), 16) / 255 : 1;
    return clamp(finite(alpha ?? 1, 1) * a, 0, 1);
}

/** 填充是否实际可见（含渐变色标 alpha 判断） */
export function fillHasVisiblePaint(fill: Fill): boolean {
    if (!fill || !fill.enabled || finite(fill.alpha, 1) <= 0.001) return false;
    if (fill.mode !== 'solid') {
        // 仅当所有渐变色标都透明时视为透空
        return fillStops(fill).some(s => stopAlpha(s.color, s.alpha) > 0.001);
    }
    return stopAlpha(fill.color, 1) > 0.001;
}

/** 闭合曲线是否置入了可显示的图片 */
export function curveImageOn(el: CanvasElement): string | null {
    if (el.type !== 'curve' || !el.curve?.closed || !el.image) return null;
    return state.assets[el.image.assetId] || state.assets[el.image.originalAssetId] || null;
}

/** 元素内部是否有可见主体（决定点击内部是否命中或穿透） */
export function elementHasBody(el: CanvasElement): boolean {
    if (el.type === 'line') return false;
    // 例外保护：图片、文字、光照物件始终以整体可点选
    if (el.type === 'image' || el.type === 'text' || el.type === 'table' || el.light || el.maskAssetId) return true;
    if (el.type === 'curve') return (curveFillOn(el) && fillHasVisiblePaint(el.fill)) || !!curveImageOn(el);
    return fillHasVisiblePaint(el.fill);
}

/** 描边是否实际存在（line / curve 用 line.width，其余用 stroke.width） */
function strokeWidthOf(el: CanvasElement): number {
    if (el.type === 'line') return Math.max(0, finite(el.line && el.line.width, 0));
    if (el.type === 'curve') return curveStrokeOn(el) ? Math.max(0, finite(el.line && el.line.width, 0)) : 0;
    return Math.max(0, finite(el.stroke && el.stroke.width, 0));
}

/** 到轮廓边界的有符号距离（正=外侧，负=内侧）判定描边带命中，支持三种对齐 */
function strokeBandHit(signedDist: number, sw: number, align: string, tol: number): boolean {
    if (sw <= 0) return false;
    if (align === 'outside') return signedDist >= -tol && signedDist <= sw + tol;
    if (align === 'inside') return signedDist >= -sw - tol && signedDist <= tol;
    return Math.abs(signedDist) <= sw / 2 + tol;
}

/** 圆角矩形有符号距离（r=0 退化为直角矩形），负值为内部 */
function sdRoundRect(px: number, py: number, w: number, h: number, r: number): number {
    r = clamp(r, 0, Math.min(w, h) / 2);
    const qx = Math.abs(px - w / 2) - (w / 2 - r);
    const qy = Math.abs(py - h / 2) - (h / 2 - r);
    return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

/** 椭圆有符号距离近似（负值为内部） */
function sdEllipse(px: number, py: number, rx: number, ry: number): number {
    if (rx <= 0 || ry <= 0) return Infinity;
    const x = Math.abs(px - rx), y = Math.abs(py - ry);
    const k0 = Math.hypot(x / rx, y / ry);
    const k1 = Math.hypot(x / (rx * rx), y / (ry * ry));
    return k1 > 1e-9 ? k0 * (k0 - 1) / k1 : -Math.min(rx, ry);
}

function pointInPolygon(px: number, py: number, poly: Point[]): boolean {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const a = poly[i], b = poly[j];
        if ((a.y > py) !== (b.y > py) && px < (b.x - a.x) * (py - a.y) / (b.y - a.y) + a.x) inside = !inside;
    }
    return inside;
}

/** 多边形有符号距离（负值为内部） */
function sdPolygon(px: number, py: number, poly: Point[]): number {
    let min = Infinity;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const d = pointSegDistance({ x: px, y: py }, poly[j], poly[i]);
        if (d < min) min = d;
    }
    return pointInPolygon(px, py, poly) ? -min : min;
}

/** 形状的局部轮廓采样点（世界坐标），用于交叉框选的描边相交检测 */
export function elementContourWorld(el: CanvasElement): Point[] {
    const h = el.type === 'line' ? lineHeightFor(el) : el.h;
    const toW = (x: number, y: number): Point => elementLocalToWorld(el, x, y);
    const pts = shapePoints(el);
    if (pts) return pts.map(([x, y]) => toW(x / 100 * el.w, y / 100 * h));
    if (el.type === 'circle') {
        const out: Point[] = [];
        for (let i = 0; i < 64; i++) {
            const a = i * Math.PI * 2 / 64;
            out.push(toW(el.w / 2 + el.w / 2 * Math.cos(a), h / 2 + h / 2 * Math.sin(a)));
        }
        return out;
    }
    if (el.type === 'rect') {
        const r = Math.max(0, finite(el.borderRadius, 0));
        const out: Point[] = [];
        const corners: [number, number, number][] = [
            [el.w - r, r, -Math.PI / 2], [el.w - r, h - r, 0],
            [r, h - r, Math.PI / 2], [r, r, Math.PI]
        ];
        corners.forEach(([cx, cy, start]) => {
            for (let i = 0; i <= 6; i++) {
                const a = start + i * Math.PI / 2 / 6;
                out.push(toW(cx + r * Math.cos(a), cy + r * Math.sin(a)));
            }
        });
        return out;
    }
    if (el.type === 'curve' && el.curve) {
        const out: Point[] = [];
        const paths = [el.curve.nodes, ...(el.curve.subpaths || []).map(p => p.nodes)];
        paths.forEach((nodes, pi) => {
            const n = nodes.length;
            const segs: [number, number][] = [];
            for (let i = 1; i < n; i++) segs.push([i - 1, i]);
            if (pi === 0 && el.curve!.closed && n > 1) segs.push([n - 1, 0]);
            segs.forEach(([a, b]) => {
                const cp = curveSegPts(nodes, a, b, el.w, h);
                for (let s = 0; s <= 12; s++) {
                    const p = cubicAt(cp[0], cp[1], cp[2], cp[3], s / 12);
                    out.push(toW(p.x, p.y));
                }
            });
        });
        return out;
    }
    return [];
}

/** 曲线路径命中（描边距离 + 闭合填充区域） */
function curveHit(el: CanvasElement, loc: Point, tol: number): boolean {
    const c = el.curve;
    if (!c) return false;
    const sw = strokeWidthOf(el);
    const paths = [c.nodes, ...(c.subpaths || []).map(p => p.nodes)];
    let inside = false;
    for (let pi = 0; pi < paths.length; pi++) {
        const nodes = paths[pi];
        const n = nodes.length;
        const segs: [number, number][] = [];
        for (let i = 1; i < n; i++) segs.push([i - 1, i]);
        if (pi === 0 && c.closed && n > 1) segs.push([n - 1, 0]);
        for (const [a, b] of segs) {
            const cp = curveSegPts(nodes, a, b, el.w, el.h);
            let prev = cubicAt(cp[0], cp[1], cp[2], cp[3], 0);
            for (let s = 1; s <= 24; s++) {
                const cur = cubicAt(cp[0], cp[1], cp[2], cp[3], s / 24);
                if (sw > 0 && pointSegDistance(loc, prev, cur) <= sw / 2 + tol) return true;
                // evenodd 射线法判断填充区域
                if ((prev.y > loc.y) !== (cur.y > loc.y) &&
                    loc.x < (cur.x - prev.x) * (loc.y - prev.y) / (cur.y - prev.y) + prev.x) inside = !inside;
                prev = cur;
            }
        }
    }
    return inside && ((curveFillOn(el) && fillHasVisiblePaint(el.fill)) || !!curveImageOn(el));
}

/** 单个元素在世界坐标下是否被指针命中 */
export function elementHitAt(el: CanvasElement, world: Point, tol = hitTolerance()): boolean {
    if (el.visible === false || finite(el.opacity, 1) <= 0.001) return false;
    const sw = strokeWidthOf(el);
    const fill = elementHasBody(el);

    if (el.type === 'line') {
        const ends = lineCenterEnds(el);
        return !!ends && pointSegDistance(world, ends[0], ends[1]) <= sw / 2 + tol;
    }
    if (el.type === 'curve') return curveHit(el, elementWorldToLocal(el, world), tol);

    const loc = elementWorldToLocal(el, world);
    const h = el.h;
    if (el.type === 'dimension' && el.dimension) return dimensionHit(el.dimension, loc.x, loc.y, tol, el.x, el.y);
    if (el.type === 'text' || el.type === 'image' || el.type === 'table' || el.light || el.maskAssetId) {
        const pad = tol;
        return loc.x >= -pad && loc.y >= -pad && loc.x <= el.w + pad && loc.y <= h + pad;
    }
    if (el.type === 'boolean') {
        if (loc.x < -tol || loc.y < -tol || loc.x > el.w + tol || loc.y > h + tol) return false;
        if (fill) return true;
        return strokeBandHit(sdRoundRect(loc.x, loc.y, el.w, h, 0), sw, el.stroke && el.stroke.align || 'center', tol);
    }

    const pts = shapePoints(el);
    let sd: number;
    if (pts) {
        sd = sdPolygon(loc.x, loc.y, pts.map(([x, y]) => ({ x: x / 100 * el.w, y: y / 100 * h })));
    } else if (el.type === 'circle') {
        sd = sdEllipse(loc.x, loc.y, el.w / 2, h / 2);
    } else {
        sd = sdRoundRect(loc.x, loc.y, el.w, h, finite(el.borderRadius, 0));
    }
    if (fill && sd <= 0) return true;
    return strokeBandHit(sd, sw, (el.stroke && el.stroke.align) || 'center', tol);
}

/** 按 Z 序从上到下执行世界坐标精确拾取，返回最上层命中的元素 */
export function hitTestWorld(world: Point, opts: { tol?: number; includeLocked?: boolean } = {}): CanvasElement | null {
    const tol = opts.tol ?? hitTolerance();
    const els = sortedElements();
    for (let i = els.length - 1; i >= 0; i--) {
        const el = els[i];
        if (opts.includeLocked === false && el.locked) continue;
        if (elementHitAt(el, world, tol)) return el;
    }
    return null;
}

/** 线段与（外扩）矩形是否相交，Liang–Barsky 裁剪 */
function segIntersectsRect(a: Point, b: Point, r: AABB): boolean {
    let t0 = 0, t1 = 1;
    const dx = b.x - a.x, dy = b.y - a.y;
    const checks: [number, number][] = [
        [-dx, a.x - r.left], [dx, r.right - a.x],
        [-dy, a.y - r.top], [dy, r.bottom - a.y]
    ];
    for (const [p, q] of checks) {
        if (Math.abs(p) < 1e-9) { if (q < 0) return false; continue; }
        const t = q / p;
        if (p < 0) { if (t > t1) return false; if (t > t0) t0 = t; }
        else { if (t < t0) return false; if (t < t1) t1 = t; }
    }
    return t0 <= t1;
}

/**
 * 框选命中：
 * - 左→右（containOnly）保持 AABB 完全包裹语义；
 * - 右→左（交叉框选）对无填充空心图形，仅当框选矩形触及其描边轮廓带时才选中，
 *   完全落在空心内部空白中时不误选。
 */
export function marqueeHitElement(el: CanvasElement, rect: AABB, containOnly: boolean, tol = hitTolerance(), aabb?: AABB): boolean {
    if (el.visible === false) return false;
    const box = aabb || elementAABB(el);
    if (containOnly) {
        return box.left >= rect.left && box.right <= rect.right && box.top >= rect.top && box.bottom <= rect.bottom;
    }
    if (elementHasBody(el)) {
        return !(rect.right < box.left || rect.left > box.right || rect.bottom < box.top || rect.top > box.bottom);
    }
    // 空心图形：检测轮廓是否与外扩后的框选矩形相交
    const band = strokeWidthOf(el) / 2 + tol;
    const expanded: AABB = {
        left: rect.left - band, right: rect.right + band, top: rect.top - band, bottom: rect.bottom + band,
        w: rect.w + band * 2, h: rect.h + band * 2, cx: rect.cx, cy: rect.cy
    };
    if (el.type === 'line') {
        const ends = lineCenterEnds(el);
        return !!ends && segIntersectsRect(ends[0], ends[1], expanded);
    }
    const contour = elementContourWorld(el);
    for (let i = 0, j = contour.length - 1; i < contour.length; j = i++) {
        if (segIntersectsRect(contour[j], contour[i], expanded)) return true;
    }
    return false;
}

function elementAABB(el: CanvasElement): AABB {
    const c = [elementLocalToWorld(el, 0, 0), elementLocalToWorld(el, el.w, 0),
        elementLocalToWorld(el, el.w, el.h), elementLocalToWorld(el, 0, el.h)];
    let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
    c.forEach(p => { left = Math.min(left, p.x); top = Math.min(top, p.y); right = Math.max(right, p.x); bottom = Math.max(bottom, p.y); });
    return { left, top, right, bottom, w: right - left, h: bottom - top, cx: (left + right) / 2, cy: (top + bottom) / 2 };
}
