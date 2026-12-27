/* SVG 图片 → Canvas Studio 原生可解组矢量元素转换（浏览器层）
 * 复用纯函数解析器 svg-parse.ts，生成独立原生 curve/rect/circle/line 元素，
 * 保证解组后可单独改色、缩放、编辑曲线节点，且画布 / PNG / SVG / PDF 导出一致。 */
import { state } from './state';
import type { CanvasElement, CurveNode, CurveNodeType } from './types';
import { buildElement, makeFill, makeLine, makeStroke } from './model';
import type { QrPathNode } from './qr-core';
import { decodeSvgDataUrl, parseSvgMarkup } from './svg-parse';
import type { SvgPathRing, SvgPrim } from './svg-parse';

const noFill = () => makeFill({ mode: 'solid', color: '#ffffff', enabled: false, alpha: 1 });
const solidFill = (color: string, opacity: number) => makeFill({ mode: 'solid', color, enabled: true, alpha: opacity });
const strokeObj = (color: string, width: number) => makeStroke({ color, width: Math.max(0, width), style: 'solid', align: 'center' });

function toCurveNode(n: QrPathNode, ox: number, oy: number, sx: number, sy: number, minX: number, minY: number, w: number, h: number): CurveNode {
    const px = ox + n.x * sx, py = oy + n.y * sy;
    const ix = n.ix !== undefined ? ox + n.ix * sx : px, iy = n.iy !== undefined ? oy + n.iy * sy : py;
    const ox2 = n.ox !== undefined ? ox + n.ox * sx : px, oy2 = n.oy !== undefined ? oy + n.oy * sy : py;
    return {
        x: (px - minX) / w, y: (py - minY) / h,
        ix: (ix - minX) / w, iy: (iy - minY) / h,
        ox: (ox2 - minX) / w, oy: (oy2 - minY) / h,
        t: 'cusp' as CurveNodeType
    };
}

interface Mapper { ox: number; oy: number; sx: number; sy: number; scale: number; baseZ: number; seq: number; }

function ringBounds(ring: SvgPathRing, m: Mapper): [number, number, number, number] {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    const acc = (x: number, y: number): void => {
        const wx = m.ox + x * m.sx, wy = m.oy + y * m.sy;
        if (wx < minX) minX = wx; if (wx > maxX) maxX = wx;
        if (wy < minY) minY = wy; if (wy > maxY) maxY = wy;
    };
    for (const n of ring.nodes) {
        acc(n.x, n.y);
        if (n.ix !== undefined && n.iy !== undefined) acc(n.ix, n.iy);
        if (n.ox !== undefined && n.oy !== undefined) acc(n.ox, n.oy);
    }
    return [minX, minY, maxX, maxY];
}

function normalBounds(rings: SvgPathRing[], m: Mapper): { minX: number; minY: number; w: number; h: number } {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const r of rings) {
        const [a, b, c, d] = ringBounds(r, m);
        if (a < minX) minX = a; if (c > maxX) maxX = c;
        if (b < minY) minY = b; if (d > maxY) maxY = d;
    }
    if (maxX - minX < 1) { const c = (minX + maxX) / 2; minX = c - 0.5; maxX = c + 0.5; }
    if (maxY - minY < 1) { const c = (minY + maxY) / 2; minY = c - 0.5; maxY = c + 0.5; }
    return { minX, minY, w: Math.max(1, maxX - minX), h: Math.max(1, maxY - minY) };
}

function makeCurveFromRings(
    rings: SvgPathRing[], closed: boolean, fill: string | null, stroke: string | null, sw: number, opacity: number, m: Mapper
): CanvasElement | null {
    if (!rings.length) return null;
    const b = normalBounds(rings, m);
    const toNodes = (r: SvgPathRing): CurveNode[] => r.nodes.map(n => toCurveNode(n, m.ox, m.oy, m.sx, m.sy, b.minX, b.minY, b.w, b.h));
    const el = buildElement('curve', b.minX, b.minY);
    el.w = b.w; el.h = b.h;
    el.curve = {
        nodes: toNodes(rings[0]),
        closed,
        filled: !!fill,
        strokeOn: !!stroke,
        ...(rings.length > 1 ? { subpaths: rings.slice(1).map(r => ({ nodes: toNodes(r) })) } : {}),
        ...(!closed && stroke ? { lineCap: 'round' as const } : {})
    };
    el.fill = fill ? solidFill(fill, opacity) : noFill();
    el.stroke = strokeObj(stroke || fill || '#000000', 0); // 曲线描边走 line.width，避免 shape 描边叠加
    el.line = makeLine({ style: 'solid', width: Math.max(1, sw), color: stroke || fill || '#000000', startCap: 'none', endCap: 'none' });
    el.line.width = Math.max(0.5, sw);
    el.opacity = opacity;
    el.name = closed ? `SVG 矢量块 ${m.seq}` : `SVG 描边路径 ${m.seq}`;
    return el;
}

function convertPrim(p: SvgPrim, m: Mapper): CanvasElement[] {
    const out: CanvasElement[] = [];
    const sw = Math.max(0.5, p.strokeWidth * m.scale);
    const push = (el: CanvasElement | null): void => { if (el) { el.zIndex = m.baseZ + m.seq++; out.push(el); } };

    if (p.kind === 'path' && p.rings?.length) {
        const closedRings = p.rings.filter(r => r.closed);
        const openRings = p.rings.filter(r => !r.closed);
        const fillRings = closedRings.length ? closedRings : (p.fill ? p.rings : []);
        if (p.fill && fillRings.length) {
            // 闭合填充路径：含多个子路径时用 evenodd 保留孔洞；若同时有描边且无开放段，直接同元素描边
            const useStroke = p.stroke && !openRings.length ? p.stroke : null;
            push(makeCurveFromRings(fillRings, true, p.fill, useStroke, sw, p.opacity, m));
        }
        if (p.stroke) {
            const strokeRings = p.fill && !openRings.length ? [] : p.rings;
            for (const r of strokeRings) {
                push(makeCurveFromRings([r], r.closed, null, p.stroke, sw, p.opacity, m));
            }
        }
    } else if (p.kind === 'rect' && p.rect) {
        const r = p.rect;
        const x = m.ox + r.x * m.sx, y = m.oy + r.y * m.sy;
        const el = buildElement('rect', x, y);
        el.w = Math.max(0.5, r.w * m.sx); el.h = Math.max(0.5, r.h * m.sy);
        el.borderRadius = Math.min(el.w / 2, el.h / 2, Math.max(r.rx * m.sx, r.ry * m.sy));
        el.fill = p.fill ? solidFill(p.fill, p.opacity) : noFill();
        el.stroke = p.stroke ? strokeObj(p.stroke, sw) : strokeObj('#000000', 0);
        el.opacity = p.opacity;
        el.name = `SVG 矩形 ${m.seq}`;
        push(el);
    } else if ((p.kind === 'circle' || p.kind === 'ellipse') && p.circle) {
        const c = p.circle;
        const w = Math.max(0.5, 2 * c.rx * m.sx), h = Math.max(0.5, 2 * c.ry * m.sy);
        const el = buildElement('circle', m.ox + c.cx * m.sx - w / 2, m.oy + c.cy * m.sy - h / 2);
        el.w = w; el.h = h;
        el.fill = p.fill ? solidFill(p.fill, p.opacity) : noFill();
        el.stroke = p.stroke ? strokeObj(p.stroke, sw) : strokeObj('#000000', 0);
        el.opacity = p.opacity;
        el.name = `SVG 圆形 ${m.seq}`;
        push(el);
    } else if (p.kind === 'line' && p.line) {
        const x1 = m.ox + p.line.x1 * m.sx, y1 = m.oy + p.line.y1 * m.sy;
        const x2 = m.ox + p.line.x2 * m.sx, y2 = m.oy + p.line.y2 * m.sy;
        const len = Math.max(1, Math.hypot(x2 - x1, y2 - y1));
        const el = buildElement('line', (x1 + x2) / 2 - len / 2, (y1 + y2) / 2 - sw / 2);
        el.w = len; el.h = sw;
        el.line = makeLine({ style: 'solid', width: sw, color: p.stroke || p.fill || '#000000', startCap: 'none', endCap: 'none' });
        el.line.width = sw;
        el.rotation = Math.atan2(y2 - y1, x2 - x1) * 180 / Math.PI;
        el.fill = noFill();
        el.stroke = strokeObj(p.stroke || p.fill || '#000000', 0);
        el.opacity = p.opacity;
        el.name = `SVG 线条 ${m.seq}`;
        push(el);
    }
    return out;
}

/**
 * 将画布上选中的 SVG 图片元素解组为原生可编辑矢量元素：
 * 返回新元素数组（独立、无 groupId），失败返回 null。
 */
export function ungroupSvgImage(el: CanvasElement): CanvasElement[] | null {
    if (el.type !== 'image' || !el.image) return null;
    const src = state.assets[el.image.originalAssetId] || state.assets[el.image.assetId];
    if (!src) return null;
    const markup = decodeSvgDataUrl(src);
    if (!markup) return null;
    const parsed = parseSvgMarkup(markup);
    if (!parsed.primitives.length) return null;
    const vb = parsed.viewBox;
    const sx = el.w / Math.max(1, vb.w || parsed.width);
    const sy = el.h / Math.max(1, vb.h || parsed.height);
    const mapper: Mapper = {
        ox: el.x - vb.x * sx, oy: el.y - vb.y * sy,
        sx, sy, scale: Math.min(sx, sy), baseZ: el.zIndex, seq: 1
    };
    const out: CanvasElement[] = [];
    for (const p of parsed.primitives) {
        const converted = convertPrim(p, mapper);
        if (converted.length) out.push(...converted);
    }
    return out.length ? out : null;
}
