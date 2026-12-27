/* 剪切蒙版几何：把蒙版轮廓换算到目标元素的本地坐标，供 DOM / PNG / SVG 共用 */
import type { CanvasElement } from './types';
import { shapePoints } from './shapes';
import { curveSegPts, cubicAt } from './model';
import { lineHeightFor } from './style';
import { round2 } from './utils';

export interface Affine { a: number; b: number; c: number; d: number; e: number; f: number; }
export interface ClipPoint { x: number; y: number; }

const rad = (deg: number): number => deg * Math.PI / 180;

export function elementBoxH(el: CanvasElement): number {
    return el.type === 'line' ? lineHeightFor(el) : el.h;
}

/** 元素本地坐标 → 画布世界坐标（与 DOM transform 顺序一致：rotate · skew，围绕枢轴） */
export function elementToWorld(el: CanvasElement, boxH = elementBoxH(el)): Affine {
    const px = el.pivotX * el.w, py = el.pivotY * boxH;
    const cos = Math.cos(rad(el.rotation)), sin = Math.sin(rad(el.rotation));
    const kx = Math.tan(rad(el.skewX || 0)), ky = Math.tan(rad(el.skewY || 0));
    // K = [[1, kx], [ky, 1]]，M = R · K
    const a = cos - sin * ky, b = sin + cos * ky;
    const c = cos * kx - sin, d = sin * kx + cos;
    return {
        a, b, c, d,
        e: el.x + px - (a * px + c * py),
        f: el.y + py - (b * px + d * py)
    };
}

export function invertAffine(m: Affine): Affine | null {
    const det = m.a * m.d - m.b * m.c;
    if (!Number.isFinite(det) || Math.abs(det) < 1e-9) return null;
    const ia = m.d / det, ib = -m.b / det, ic = -m.c / det, id = m.a / det;
    return { a: ia, b: ib, c: ic, d: id, e: -(ia * m.e + ic * m.f), f: -(ib * m.e + id * m.f) };
}

export function applyAffine(m: Affine, p: ClipPoint): ClipPoint {
    return { x: m.a * p.x + m.c * p.y + m.e, y: m.b * p.x + m.d * p.y + m.f };
}

function ellipsePoints(w: number, h: number): ClipPoint[] {
    const pts: ClipPoint[] = [];
    for (let i = 0; i < 48; i++) {
        const a = i / 48 * Math.PI * 2;
        pts.push({ x: w / 2 + w / 2 * Math.cos(a), y: h / 2 + h / 2 * Math.sin(a) });
    }
    return pts;
}

function roundedRectPoints(w: number, h: number, radius: number): ClipPoint[] {
    const r = Math.max(0, Math.min(radius, w / 2, h / 2));
    if (!(r > 0)) return [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }];
    const pts: ClipPoint[] = [];
    const corners = [
        { cx: w - r, cy: r, from: -90 }, { cx: w - r, cy: h - r, from: 0 },
        { cx: r, cy: h - r, from: 90 }, { cx: r, cy: r, from: 180 }
    ];
    corners.forEach(c => {
        for (let i = 0; i <= 8; i++) {
            const a = rad(c.from + i / 8 * 90);
            pts.push({ x: c.cx + r * Math.cos(a), y: c.cy + r * Math.sin(a) });
        }
    });
    return pts;
}

/** 闭合路径采样为多边形点集（贝塞尔细分，供 DOM / PNG / SVG 剪切蒙版共用） */
function curveOutlinePoints(el: CanvasElement, w: number, h: number): ClipPoint[] {
    const c = el.curve;
    if (!c || !c.closed) return [];
    const rings = [c.nodes, ...(c.subpaths || []).map(p => p.nodes)].filter(r => r && r.length >= 2);
    const out: ClipPoint[] = [];
    rings.forEach(nodes => {
        const n = nodes.length;
        for (let i = 0; i < n; i++) {
            const cp = curveSegPts(nodes, i, (i + 1) % n, w, h);
            for (let s = 0; s < 16; s++) {
                const p = cubicAt(cp[0], cp[1], cp[2], cp[3], s / 16);
                out.push({ x: round2(p.x), y: round2(p.y) });
            }
        }
    });
    return out;
}

/** 蒙版轮廓（蒙版自身本地坐标，未包含元素变换与镜像） */
export function maskOutline(el: CanvasElement, boxH = elementBoxH(el)): ClipPoint[] {
    const w = el.w, h = boxH;
    const dyn = shapePoints(el);
    if (dyn) return dyn.map(([x, y]) => ({ x: x * w / 100, y: y * h / 100 }));
    if (el.type === 'circle') return ellipsePoints(w, h);
    if (el.type === 'rect') return roundedRectPoints(w, h, el.borderRadius);
    if (el.type === 'curve' && el.curve?.closed) {
        const pts = curveOutlinePoints(el, w, h);
        if (pts.length >= 3) return pts;
    }
    return [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }];
}

/** 蒙版轮廓在画布中的世界坐标点（考虑镜像） */
export function maskWorldPoints(mask: CanvasElement, boxH = elementBoxH(mask)): ClipPoint[] {
    const m = elementToWorld(mask, boxH);
    return maskOutline(mask, boxH).map(p => {
        const local = { x: mask.flipX ? mask.w - p.x : p.x, y: mask.flipY ? boxH - p.y : p.y };
        return applyAffine(m, local);
    });
}

/** 蒙版轮廓换算到目标元素本地坐标（含目标镜像的逆变换，保证三种渲染器最终世界轮廓一致） */
export function clipPointsForTarget(target: CanvasElement, mask: CanvasElement, targetBoxH = elementBoxH(target)): ClipPoint[] {
    const inv = invertAffine(elementToWorld(target, targetBoxH));
    if (!inv) return [];
    const w = target.w, h = targetBoxH;
    return maskWorldPoints(mask).map(p => {
        const q = applyAffine(inv, p);
        const x = target.flipX ? w - q.x : q.x;
        const y = target.flipY ? h - q.y : q.y;
        return {
            x: round2(Math.max(-w * 10, Math.min(w * 11, x))),
            y: round2(Math.max(-h * 10, Math.min(h * 11, y)))
        };
    });
}

export function clipPathD(points: readonly ClipPoint[]): string {
    if (points.length < 3) return '';
    for (let i = 1; i < points.length; i++) {
        if (points[i].x !== points[0].x || points[i].y !== points[0].y) {
            return `M ${points.map(p => `${p.x} ${p.y}`).join(' L ')} Z`;
        }
    }
    return '';
}

/** 目标元素实际使用的剪切蒙版（无蒙版 / 引用失效 / 自引用时返回 null） */
export function clipMaskOf(el: CanvasElement, all: readonly CanvasElement[]): CanvasElement | null {
    const id = el.clipId;
    if (!id || id === el.id) return null;
    return all.find(e => e.id === id) || null;
}

/** 作为蒙版被引用的元素集合：这些元素只提供轮廓，本体不直接渲染 */
export function clipMaskIdSet(elements: readonly CanvasElement[]): Set<string> {
    const ids = new Set(elements.map(e => e.id));
    const out = new Set<string>();
    elements.forEach(e => { if (e.clipId && e.clipId !== e.id && ids.has(e.clipId)) out.add(e.clipId); });
    return out;
}
