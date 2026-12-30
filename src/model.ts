/* 模型与 schema 校验：所有存档/历史/项目文件的统一入口 */
import {
    VERSION, COMPAT_VERSIONS, TYPES, FILL_MODES, LINE_STYLES, LINE_CAP_STYLES, TEXT_ALIGNS, STROKE_STYLES, STROKE_ALIGNS,
    BLEND_MODES, SHADOW_TYPES, TYPE_LABELS, MAX_CANVAS_SIDE, MAX_CURVE_NODES, CURVE_NODE_TYPES, DATA_IMAGE_RE,
    VECTOR_SHAPE_TYPES, VECTOR_SHAPE_PRESETS, RIM_ARC_DEFAULT,
    DEFAULT_CANVAS_WIDTH, DEFAULT_CANVAS_HEIGHT
} from './constants';
import type {
    Fill, Stroke, StrokeGradient, Shadow, TextStyle, TextRun, LineSpec, Curve, CurveNode,
    CanvasElement, ComponentDefinition, Guide, Model, ElementType, StrokeStyle, StrokeAlign,
    TextSizeMode, CurveNodeType, FontWeight, Point, Box, TransparencyGradient, LightSpec, LightKind, LightRole
} from './types';
import { state, nodeMap } from './state';
import { sanitizeShapeParams } from './shapes';
import { clamp, deepCopy, finite, normalizeStops, validColor, round2, round3, uid } from './utils';
import { makeImage } from './image-ref';
import { migrateSharedElements, syncSharedFromActive } from './page-model';
import { sanitizeTableSpec } from './table-core';
import { makeDimensionSpec } from './dimension-core';
import type { DimensionSpec, TableSpec } from './types';

export { makeImage } from './image-ref';

const enumOf = <T extends string | number>(list: T[], v: unknown, d: T): T => (list.includes(v as T) ? (v as T) : d);
const asRecord = (raw: unknown): Record<string, unknown> => (raw && typeof raw === 'object' ? raw as Record<string, unknown> : {});

export function makeFill(raw: unknown): Fill {
    const o = asRecord(raw);
    const stops = normalizeStops(o.stops) || [
        { color: validColor(o.start, '#ffffff'), pos: 0 },
        { color: validColor(o.end, '#dddddd'), pos: 100 }
    ];
    const fill: Fill = {
        enabled: o.enabled !== false,
        mode: enumOf(FILL_MODES, o.mode, 'solid'),
        color: validColor(o.color, '#cccccc'),
        start: stops[0].color,
        end: stops[stops.length - 1].color,
        stops,
        angle: clamp(finite(o.angle, 90), 0, 360),
        posX: clamp(finite(o.posX, 50), 0, 100),
        posY: clamp(finite(o.posY, 50), 0, 100),
        alpha: clamp(finite(o.alpha, 1), 0, 1)
    };
    const groupStops = normalizeStops(o.groupStops);
    if (groupStops) fill.groupStops = groupStops;
    const rx = finite(o.radialSizeX, NaN), ry = finite(o.radialSizeY, NaN);
    if (Number.isFinite(rx) && Number.isFinite(ry) && rx > 0 && ry > 0) {
        fill.radialSizeX = clamp(round2(rx), 1, 500);
        fill.radialSizeY = clamp(round2(ry), 1, 500);
    }
    return fill;
}
const LIGHT_KINDS: LightKind[] = ['point', 'spot', 'rays', 'rim', 'flare'];
const LIGHT_ROLES: LightRole[] = ['core', 'coreSharp', 'cone', 'lamp', 'ray', 'rim', 'rimInner', 'streak', 'bokeh', 'halo', 'flare'];
const asPoint = (raw: unknown): Point | null => {
    if (!raw || typeof raw !== 'object') return null;
    const p = asRecord(raw);
    const x = finite(p.x, NaN), y = finite(p.y, NaN);
    return Number.isFinite(x) && Number.isFinite(y) ? { x: round2(x), y: round2(y) } : null;
};
export function makeLight(raw: unknown): LightSpec | null {
    if (!raw || typeof raw !== 'object') return null;
    const o = asRecord(raw);
    const kind = enumOf(LIGHT_KINDS, o.kind, 'point');
    const role = enumOf(LIGHT_ROLES, o.role, 'core');
    const sp: LightSpec = {
        kind, role,
        mood: typeof o.mood === 'string' && /^[a-z0-9_-]{1,24}$/.test(o.mood) ? o.mood : 'sun',
        intensity: clamp(round2(finite(o.intensity, 100)), 0, 200),
        feather: clamp(round2(finite(o.feather, 60)), 0, 100),
        gain: clamp(round2(finite(o.gain, 1)), 0.05, 2)
    };
    if (typeof o.groupId === 'string' && /^[A-Za-z0-9_]{1,120}$/.test(o.groupId)) sp.groupId = o.groupId;
    if (typeof o.bindId === 'string' && /^[A-Za-z0-9_]{1,120}$/.test(o.bindId)) sp.bindId = o.bindId;
    if (typeof o.customColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(o.customColor)) sp.customColor = o.customColor;
    const arc = o.arc && typeof o.arc === 'object' ? asRecord(o.arc) : null;
    if (arc) {
        sp.arc = {
            start: clamp(round2(finite(arc.start, 0)), -360, 360),
            sweep: clamp(round2(finite(arc.sweep, 180)), 1, 360),
            eccentricity: clamp(round2(finite(arc.eccentricity, 0.5)), 0, 1)
        };
    }
    const origin = asPoint(o.origin), target = asPoint(o.target);
    if (origin) sp.origin = origin;
    if (target) sp.target = target;
    return sp;
}
export function makeTransparency(raw: unknown): TransparencyGradient | null {
    if (!raw || typeof raw !== 'object') return null;
    const o = asRecord(raw);
    const mode = o.mode === 'radial' ? 'radial' : o.mode === 'linear' ? 'linear' : null;
    if (!mode) return null;
    let start = clamp(round2(finite(o.start, 0)), -200, 300);
    let end = clamp(round2(finite(o.end, 100)), -200, 300);
    if (end - start < 1) {
        if (start + 1 <= 300) end = start + 1;
        else start = end - 1;
    }
    return {
        mode,
        start,
        end,
        step: clamp(round2(finite(o.step, 10)), 1, 50),
        angle: clamp(round2(finite(o.angle, 90)), 0, 360),
        posX: clamp(finite(o.posX, 50), 0, 100),
        posY: clamp(finite(o.posY, 50), 0, 100),
        startAlpha: clamp(finite(o.startAlpha, 1), 0, 1),
        endAlpha: clamp(finite(o.endAlpha, 0), 0, 1)
    };
}
export function makeStrokeGradient(raw: unknown): StrokeGradient | null {
    if (!raw || typeof raw !== 'object') return null;
    const o = asRecord(raw);
    const mode = enumOf(FILL_MODES, o.mode, 'solid');
    if (mode === 'solid') return null;
    return {
        mode,
        stops: normalizeStops(o.stops) || [{ color: '#ffffff', pos: 0 }, { color: '#1f2937', pos: 100 }],
        angle: clamp(finite(o.angle, 45), 0, 360),
        posX: clamp(finite(o.posX, 50), 0, 100),
        posY: clamp(finite(o.posY, 50), 0, 100)
    };
}
export function makeStroke(raw: unknown): Stroke {
    const o = asRecord(raw);
    return {
        color: validColor(o.color, '#1f2937'),
        width: clamp(finite(o.width, 0), 0, 60),
        style: enumOf(STROKE_STYLES, o.style, 'solid'),
        align: enumOf<StrokeAlign>(STROKE_ALIGNS, o.align, 'center'),
        gradient: makeStrokeGradient(o.gradient)
    };
}
export function makeShadow(raw: unknown): Shadow {
    const o = asRecord(raw);
    return {
        enabled: !!o.enabled,
        type: enumOf(SHADOW_TYPES, o.type, 'drop'),
        color: validColor(o.color, '#000000'),
        x: clamp(finite(o.x, 8), -100, 100),
        y: clamp(finite(o.y, 8), -100, 100),
        blur: clamp(finite(o.blur, 16), 0, 120),
        opacity: clamp(finite(o.opacity, 0.72), 0, 1)
    };
}
function makeRun(raw: unknown): TextRun {
    const r = asRecord(raw);
    return {
        text: typeof r.text === 'string' ? r.text.slice(0, 20000) : '',
        bold: !!r.bold, italic: !!r.italic, underline: !!r.underline,
        color: validColor(r.color, '')
    };
}
export function makeText(raw: unknown): TextStyle {
    const o = asRecord(raw);
    const runs: TextRun[] = Array.isArray(o.runs) ? (o.runs as unknown[]).slice(0, 2000).map(makeRun) : [];
    if (!runs.length) runs.push({ text: '双击输入文本', bold: false, italic: false, underline: false, color: '' });
    // 老文件可能带 CRLF / 首尾换行，导入时清理，避免渲染出多余空行
    runs.forEach(r => { r.text = r.text.replace(/\r\n?/g, '\n'); });
    runs[0].text = runs[0].text.replace(/^\n+/, '');
    runs[runs.length - 1].text = runs[runs.length - 1].text.replace(/\n+$/, '');
    return {
        runs,
        fontSize: clamp(finite(o.fontSize, 30), 1, 500),
        fontFamily: typeof o.fontFamily === 'string' && o.fontFamily.length < 200 ? o.fontFamily : 'sans-serif',
        fontWeight: enumOf<FontWeight>([100, 300, 400, 500, 600, 700, 900], o.fontWeight, 400),
        lineHeight: clamp(finite(o.lineHeight, 1.2), 0.3, 5),
        lineSpacing: clamp(finite(o.lineSpacing, 0), 0, 100),
        letterSpacing: clamp(finite(o.letterSpacing, 0), -20, 100),
        paraSpacing: clamp(finite(o.paraSpacing, 0), 0, 300),
        indent: clamp(finite(o.indent, 0), 0, 600),
        align: enumOf(TEXT_ALIGNS, o.align, 'left'),
        sizeMode: enumOf<TextSizeMode>(['fixed', 'autoH', 'autoWH'], o.sizeMode, 'autoWH')
    };
}
export function makeTable(raw: unknown): TableSpec | null {
    if (raw === undefined || raw === null) return null;
    return sanitizeTableSpec(raw);
}
export function makeDimension(raw: unknown): DimensionSpec | null {
    if (raw === undefined || raw === null) return null;
    return makeDimensionSpec(raw);
}
export function makeLine(raw: unknown): LineSpec {
    const o = asRecord(raw);
    return {
        style: enumOf(LINE_STYLES, o.style, 'solid'),
        width: clamp(finite(o.width, 4), 1, 50),
        color: validColor(o.color, '#000000'),
        wavyAmp: clamp(finite(o.wavyAmp, 5), 1, 20),
        dash: enumOf<StrokeStyle>(['solid', 'dashed', 'dotted'], o.dash, 'solid'),
        startCap: enumOf(LINE_CAP_STYLES, o.startCap, 'none'),
        endCap: enumOf(LINE_CAP_STYLES, o.endCap, 'none'),
        wavyFreq: clamp(finite(o.wavyFreq, 1), 0.5, 3),
        lineCap: enumOf<'round' | 'butt'>(['round', 'butt'], o.lineCap, 'round')
    };
}
/** 贝塞尔路径：节点以元素宽高的比例存储，缩放元素时路径随之缩放
 *  控制柄与锚点重合表示该侧为直线段，支持任意节点数、开放/闭合路径 */
export function makeCurveNode(raw: unknown): CurveNode {
    const o = asRecord(raw);
    const pt = (v: unknown, d: number): number => clamp(round3(finite(v, d)), -3, 4);
    const x = pt(o.x, 0), y = pt(o.y, 0);
    return {
        x, y,
        ix: pt(o.ix, x), iy: pt(o.iy, y),
        ox: pt(o.ox, x), oy: pt(o.oy, y),
        t: enumOf<CurveNodeType>(CURVE_NODE_TYPES, o.t, 'smooth'),
        radius: clamp(round3(finite(o.radius, 0)), 0, 10000),
        cornerMode: enumOf(['fillet', 'scallop', 'chamfer'] as const, o.cornerMode, 'fillet')
    };
}
export function makeCurve(raw: unknown): Curve {
    const o = asRecord(raw);
    if (Array.isArray(o.nodes) && o.nodes.length >= 2) {
        const subpaths = Array.isArray(o.subpaths) ? o.subpaths.slice(0, 2000).map(rawPath => {
            const path = asRecord(rawPath);
            return { nodes: Array.isArray(path.nodes) ? path.nodes.slice(0, MAX_CURVE_NODES).map(makeCurveNode) : [] };
        }).filter(path => path.nodes.length >= 3) : undefined;
        const lineCap = o.lineCap === 'round' || o.lineCap === 'butt' ? o.lineCap : undefined;
        const fillRule = o.fillRule === 'evenodd' || o.fillRule === 'nonzero' ? o.fillRule : undefined;
        return { nodes: (o.nodes as unknown[]).slice(0, MAX_CURVE_NODES).map(makeCurveNode), closed: !!o.closed,
            filled: !!o.filled, strokeOn: o.strokeOn !== false, subpaths, ...(lineCap ? { lineCap } : {}), ...(fillRule ? { fillRule } : {}) };
    }
    // 旧版单段贝塞尔（四点）→ 两节点路径，形状完全一致
    const pt = (v: unknown, d: number): number => clamp(round3(finite(v, d)), -3, 4);
    const x1 = pt(o.x1, 0.02), y1 = pt(o.y1, 0.85);
    const cx1 = pt(o.cx1, 0.28), cy1 = pt(o.cy1, 0.05);
    const cx2 = pt(o.cx2, 0.72), cy2 = pt(o.cy2, 0.95);
    const x2 = pt(o.x2, 0.98), y2 = pt(o.y2, 0.15);
    return {
        nodes: [
            { x: x1, y: y1, ix: x1, iy: y1, ox: cx1, oy: cy1, t: 'cusp' },
            { x: x2, y: y2, ix: cx2, iy: cy2, ox: x2, oy: y2, t: 'cusp' }
        ],
        closed: false,
        filled: false,
        strokeOn: true
    };
}
/** 仅「闭合 + 已启用填充」才绘制填充；开放路径只描边，避免隐式闭合产生意外色块 */
export function curveFillOn(el: CanvasElement | null): boolean {
    return !!(el && el.type === 'curve' && el.curve && el.curve.closed && el.curve.filled && el.fill.enabled);
}
/** 曲线描边是否显示（旧存档无 strokeOn 字段时默认显示） */
export function curveStrokeOn(el: CanvasElement | null): boolean {
    return !!(el && el.type === 'curve' && el.curve && el.curve.strokeOn !== false);
}
/** 单段路径：两侧控制柄都贴着锚点即输出直线，否则输出三次贝塞尔 */
export function curveSegD(a: CurveNode, b: CurveNode, w: number, h: number): string {
    const x1 = a.x * w, y1 = a.y * h, x2 = b.x * w, y2 = b.y * h;
    const c1x = a.ox * w, c1y = a.oy * h, c2x = b.ix * w, c2y = b.iy * h;
    const flat = Math.abs(c1x - x1) < 1e-6 && Math.abs(c1y - y1) < 1e-6 &&
        Math.abs(c2x - x2) < 1e-6 && Math.abs(c2y - y2) < 1e-6;
    if (flat) return ` L ${round2(x2)} ${round2(y2)}`;
    return ` C ${round2(c1x)} ${round2(c1y)}, ${round2(c2x)} ${round2(c2y)}, ${round2(x2)} ${round2(y2)}`;
}
function curveSinglePathD(c: Curve | null, w: number, h: number): string {
    const n = c && c.nodes;
    if (!n || !n.length) return '';
    const closed = c.closed && n.length > 1;
    const scale = Math.min(w, h);
    const point = (i: number): Point => ({ x: n[i].x * w, y: n[i].y * h });
    const rounded = n.map((node, i) => {
        const prevNode = n[(i - 1 + n.length) % n.length], nextNode = n[(i + 1) % n.length];
        if (!(node.radius && node.radius > 0) || (!closed && (i === 0 || i === n.length - 1)) ||
            curveNodeHasIn(node) || curveNodeHasOut(node) || curveNodeHasOut(prevNode) || curveNodeHasIn(nextNode)) return null;
        const prev = point((i - 1 + n.length) % n.length), cur = point(i), next = point((i + 1) % n.length);
        const lp = Math.hypot(prev.x - cur.x, prev.y - cur.y), ln = Math.hypot(next.x - cur.x, next.y - cur.y);
        if (lp < 1e-6 || ln < 1e-6) return null;
        const ux = (prev.x - cur.x) / lp, uy = (prev.y - cur.y) / lp;
        const vx = (next.x - cur.x) / ln, vy = (next.y - cur.y) / ln;
        const cos = Math.max(-0.999, Math.min(0.999, ux * vx + uy * vy));
        const angle = Math.acos(cos);
        const tangent = Math.tan(angle / 2);
        if (!Number.isFinite(tangent) || tangent < 1e-5) return null;
        const requestedRadius = node.radius * scale;
        const requestedTrim = node.cornerMode === 'chamfer' ? requestedRadius : requestedRadius / tangent;
        const trim = Math.min(requestedTrim, lp * 0.49, ln * 0.49);
        if (trim < 0.01) return null;
        const entry = { x: cur.x + ux * trim, y: cur.y + uy * trim };
        const exit = { x: cur.x + vx * trim, y: cur.y + vy * trim };
        const cross = (-ux) * vy - (-uy) * vx;
        const sweep = (cross >= 0) === (node.cornerMode !== 'scallop') ? 1 : 0;
        return { entry, exit, mode: node.cornerMode || 'fillet', radius: trim * tangent, sweep };
    });
    const fmt = (p: Point): string => `${round2(p.x)} ${round2(p.y)}`;
    const start = closed && rounded[0] ? rounded[0]!.exit : point(0);
    let d = `M ${fmt(start)}`;
    const first = closed ? 1 : 1;
    for (let i = first; i < n.length; i++) {
        const corner = rounded[i];
        if (corner) d += ` L ${fmt(corner.entry)} ${corner.mode === 'chamfer' ? `L ${fmt(corner.exit)}` : `A ${round2(corner.radius)} ${round2(corner.radius)} 0 0 ${corner.sweep} ${fmt(corner.exit)}`}`;
        else d += curveSegD(n[i - 1], n[i], w, h);
    }
    if (closed) {
        const corner = rounded[0];
        if (corner) d += ` L ${fmt(corner.entry)} ${corner.mode === 'chamfer' ? `L ${fmt(corner.exit)}` : `A ${round2(corner.radius)} ${round2(corner.radius)} 0 0 ${corner.sweep} ${fmt(corner.exit)}`} Z`;
        else d += curveSegD(n[n.length - 1], n[0], w, h) + ' Z';
    }
    return d;
}
export function curvePathD(c: Curve | null, w: number, h: number): string {
    if (!c) return '';
    return [curveSinglePathD(c, w, h), ...(c.subpaths || []).map(path => curveSinglePathD({ ...c, nodes: path.nodes, closed: true, subpaths: undefined }, w, h))].filter(Boolean).join(' ');
}
/** 曲线段的端点（像素坐标），含起止控制点，用于分割与命中测试 */
export function curveSegPts(nodes: CurveNode[], a: number, b: number, w: number, h: number): [Point, Point, Point, Point] {
    const A = nodes[a], B = nodes[b];
    return [
        { x: A.x * w, y: A.y * h },
        { x: A.ox * w, y: A.oy * h },
        { x: B.ix * w, y: B.iy * h },
        { x: B.x * w, y: B.y * h }
    ];
}
export function cubicAt(p0: Point, p1: Point, p2: Point, p3: Point, t: number): Point {
    const m = 1 - t;
    const a = m * m * m, b = 3 * m * m * t, c = 3 * m * t * t, d = t * t * t;
    return { x: a * p0.x + b * p1.x + c * p2.x + d * p3.x, y: a * p0.y + b * p1.y + c * p2.y + d * p3.y };
}
/** 把一段贝塞尔在 t 处切开，返回左右两段（控制点列表），用于插入节点 */
export function splitCubic(pts: [Point, Point, Point, Point], t: number): { left: [Point, Point, Point, Point]; right: [Point, Point, Point, Point]; mid: Point } {
    const lerp = (a: Point, b: Point): Point => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    const [p0, p1, p2, p3] = pts;
    const p01 = lerp(p0, p1), p12 = lerp(p1, p2), p23 = lerp(p2, p3);
    const p012 = lerp(p01, p12), p123 = lerp(p12, p23);
    const mid = lerp(p012, p123);
    return { left: [p0, p01, p012, mid], right: [mid, p123, p23, p3], mid };
}
/** 节点是否带控制柄（用于判断直线/曲线连接） */
export function curveNodeHasIn(n: CurveNode): boolean { return Math.abs(n.ix - n.x) > 1e-6 || Math.abs(n.iy - n.y) > 1e-6; }
export function curveNodeHasOut(n: CurveNode): boolean { return Math.abs(n.ox - n.x) > 1e-6 || Math.abs(n.oy - n.y) > 1e-6; }
function cubicValue(p0: number, p1: number, p2: number, p3: number, t: number): number {
    const u = 1 - t;
    return u * u * u * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t * p3;
}
function cubicExtrema(p0: number, p1: number, p2: number, p3: number): number[] {
    const a = -p0 + 3 * p1 - 3 * p2 + p3;
    const b = 2 * (p0 - 2 * p1 + p2);
    const c = p1 - p0;
    const out: number[] = [];
    if (Math.abs(a) < 1e-9) {
        if (Math.abs(b) > 1e-9) {
            const t = -c / b;
            if (t > 0 && t < 1) out.push(t);
        }
        return out;
    }
    const disc = b * b - 4 * a * c;
    if (disc < 0) return out;
    const root = Math.sqrt(disc);
    [-b - root, -b + root].forEach(v => {
        const t = v / (2 * a);
        if (t > 0 && t < 1) out.push(t);
    });
    return out;
}
/** 路径在指定单位下的实际视觉范围（贝塞尔极值），不含外伸控制柄 */
export function curveNodesBox(nodes: CurveNode[], w: number, h: number, closed: boolean): Box {
    if (!nodes.length) return { left: 0, top: 0, right: 0, bottom: 0, w: 1, h: 1 };
    let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
    const put = (x: number, y: number): void => { l = Math.min(l, x); t = Math.min(t, y); r = Math.max(r, x); b = Math.max(b, y); };
    const segs = closed ? nodes.length : nodes.length - 1;
    if (!segs) {
        const n = nodes[0];
        put(n.x * w, n.y * h);
    }
    for (let i = 0; i < segs; i++) {
        const A = nodes[i], B = nodes[(i + 1) % nodes.length];
        const x0 = A.x * w, y0 = A.y * h;
        const x1 = A.ox * w, y1 = A.oy * h;
        const x2 = B.ix * w, y2 = B.iy * h;
        const x3 = B.x * w, y3 = B.y * h;
        put(x0, y0); put(x3, y3);
        const ts = new Set([...cubicExtrema(x0, x1, x2, x3), ...cubicExtrema(y0, y1, y2, y3)]);
        ts.forEach(tv => put(cubicValue(x0, x1, x2, x3, tv), cubicValue(y0, y1, y2, y3, tv)));
    }
    return { left: l, top: t, right: r, bottom: b, w: Math.max(1, r - l), h: Math.max(1, b - t) };
}
export function curveLocalBox(el: CanvasElement): Box {
    const c = el.curve!;
    return curveNodesBox(c.nodes, el.w, el.h, c.closed);
}
export function lineDashArray(ln: LineSpec): string {
    if (ln.style === 'dashed') return `${ln.width * 3} ${ln.width * 2}`;
    if (ln.style === 'dotted') return `0.1 ${ln.width * 1.8}`;
    return '';
}
/** 老版本文本升级：补齐 runs 与最新字段，但保留原始 x/y/w/h 与对齐方式 */
function migrateLegacyText(raw: unknown, legacy: boolean): unknown {
    if (!legacy || !raw || typeof raw !== 'object' || Array.isArray(raw)) return raw;
    const r = raw as Record<string, unknown>;
    if (r.type !== 'text' || !r.text || typeof r.text !== 'object' || Array.isArray(r.text)) return raw;
    const t = r.text as Record<string, unknown>;
    const next: Record<string, unknown> = { ...t };
    if (!Array.isArray(t.runs)) {
        const content = typeof t.content === 'string' ? t.content
            : typeof t.value === 'string' ? t.value
            : typeof t.text === 'string' ? t.text : '';
        if (content) next.runs = [{ text: content, bold: false, italic: false, underline: false, color: '' }];
    }
    if (next.sizeMode === undefined) next.sizeMode = 'fixed';
    return { ...r, text: next, legacyTextLayoutPreserved: true };
}

export function validateElement(raw: unknown): CanvasElement {
    if (!raw || typeof raw !== 'object') throw new Error('元素数据不是对象');
    const r = raw as Record<string, unknown>;
    if (typeof r.id !== 'string' || !/^[A-Za-z0-9_]{1,120}$/.test(r.id)) throw new Error('元素 id 不合法');
    if (!TYPES.includes(r.type as ElementType)) throw new Error('未知元素类型: ' + String(r.type).slice(0, 40));
    const type = r.type as ElementType;
    let line: LineSpec | null = null;
    if (type === 'line') line = makeLine(r.line);
    else if (type === 'curve') { line = makeLine(r.line); if (line.style === 'wavy') line.style = 'solid'; }
    const el: CanvasElement = {
        id: r.id,
        type,
        x: clamp(finite(r.x, 0), -MAX_CANVAS_SIDE, MAX_CANVAS_SIDE),
        y: clamp(finite(r.y, 0), -MAX_CANVAS_SIDE, MAX_CANVAS_SIDE),
        w: clamp(finite(r.w, 200), 1, MAX_CANVAS_SIDE),
        h: clamp(finite(r.h, 150), 1, MAX_CANVAS_SIDE),
        rotation: clamp(finite(r.rotation, 0), -36000, 36000),
        skewX: clamp(finite(r.skewX, 0), -85, 85),
        skewY: clamp(finite(r.skewY, 0), -85, 85),
        flipX: r.flipX === true,
        flipY: r.flipY === true,
        pivotX: clamp(finite(r.pivotX, 0.5), -2, 3),
        pivotY: clamp(finite(r.pivotY, 0.5), -2, 3),
        zIndex: clamp(finite(r.zIndex, 1), 0, 100000),
        locked: !!r.locked,
        exportVisible: r.exportVisible !== false,
        opacity: clamp(finite(r.opacity, 1), 0, 1),
        borderRadius: clamp(finite(r.borderRadius, 0), 0, 10000),
        shapeParams: sanitizeShapeParams(type, r.shapeParams),
        fill: makeFill(r.fill),
        text: type === 'text' ? makeText(r.text) : null,
        line,
        curve: type === 'curve' ? makeCurve(r.curve) : null,
        image: makeImage(r.image),
        maskAssetId: typeof r.maskAssetId === 'string' && /^[A-Za-z0-9_]{1,120}$/.test(r.maskAssetId) ? r.maskAssetId : null,
        // ---- V12：图层元数据与视觉效果 ----
        name: typeof r.name === 'string' ? r.name.slice(0, 80) : (TYPE_LABELS[type] || '元素'),
        visible: r.visible !== false,
        groupId: typeof r.groupId === 'string' && /^[A-Za-z0-9_]{1,120}$/.test(r.groupId) ? r.groupId : null,
        linkId: typeof r.linkId === 'string' && /^[A-Za-z0-9_]{1,120}$/.test(r.linkId) ? r.linkId : null,
        stroke: makeStroke(r.stroke),
        shadow: makeShadow(r.shadow),
        blendMode: enumOf(BLEND_MODES, r.blendMode, 'normal'),
        effectTint: typeof r.effectTint === 'number' && Number.isFinite(r.effectTint)
            ? clamp(round2(r.effectTint), 0, 1) : null,
        componentId: typeof r.componentId === 'string' && /^[A-Za-z0-9_]{1,120}$/.test(r.componentId) ? r.componentId : null,
        componentInstanceId: typeof r.componentInstanceId === 'string' && /^[A-Za-z0-9_]{1,120}$/.test(r.componentInstanceId) ? r.componentInstanceId : null,
        componentSourceId: typeof r.componentSourceId === 'string' && /^[A-Za-z0-9_]{1,120}$/.test(r.componentSourceId) ? r.componentSourceId : null
    };
    if (type === 'table') el.table = makeTable(r.table);
    if (type === 'dimension') el.dimension = makeDimension(r.dimension);
    if (r.svgEditable === true) el.svgEditable = true;
    if (r.legacyTextLayoutPreserved === true) el.legacyTextLayoutPreserved = true;
    if (typeof r.clipId === 'string' && /^[A-Za-z0-9_]{1,120}$/.test(r.clipId) && r.clipId !== el.id) {
        el.clipId = r.clipId;
    }
    const transparency = makeTransparency(r.transparency);
    if (transparency) el.transparency = transparency;
    else if (r.transparency === null) el.transparency = null;
    const light = makeLight(r.light);
    if (light) el.light = light;
    else if (r.light === null) el.light = null;
    return el;
}
export function validateGuide(raw: unknown): Guide {
    if (!raw || typeof raw !== 'object') throw new Error('辅助线数据不是对象');
    const r = raw as Record<string, unknown>;
    if (typeof r.id !== 'string' || !/^[A-Za-z0-9_]{1,120}$/.test(r.id)) throw new Error('辅助线 id 不合法');
    return {
        id: r.id,
        angle: clamp(finite(r.angle, 0), -36000, 36000),
        x: clamp(finite(r.x, 0), -MAX_CANVAS_SIDE, MAX_CANVAS_SIDE),
        y: clamp(finite(r.y, 0), -MAX_CANVAS_SIDE, MAX_CANVAS_SIDE)
    };
}
export function validateAssets(raw: unknown): Record<string, string> {
    const out: Record<string, string> = {};
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
    const r = raw as Record<string, unknown>;
    Object.keys(r).slice(0, 5000).forEach(k => {
        const v = r[k];
        if (/^[A-Za-z0-9_]{1,120}$/.test(k) && typeof v === 'string' && v.length < 40 * 1024 * 1024 && DATA_IMAGE_RE.test(v)) {
            out[k] = v;
        }
    });
    return out;
}
export function validateComponent(raw: unknown, legacy = false): ComponentDefinition {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('组件数据格式不正确');
    const r = raw as Record<string, unknown>;
    if (typeof r.id !== 'string' || !/^[A-Za-z0-9_]{1,120}$/.test(r.id)) throw new Error('组件 id 不合法');
    if (!Array.isArray(r.elements) || !r.elements.length || r.elements.length > 200) throw new Error('组件元素数量无效');
    const ids = new Set<string>();
    const elements = r.elements.map(e => {
        const el = validateElement(migrateLegacyText(e, legacy));
        if (ids.has(el.id)) throw new Error('组件内存在重复的元素 id');
        ids.add(el.id);
        return { ...el, componentId: null, componentInstanceId: null, componentSourceId: null };
    });
    sanitizeClipLinks(elements);
    return {
        id: r.id,
        name: typeof r.name === 'string' ? r.name.trim().slice(0, 80) || '组件' : '组件',
        elements
    };
}
/** 清理失效的剪切蒙版引用：悬空、自引用与循环引用 */
export function sanitizeClipLinks(elements: CanvasElement[]): void {
    const byId = new Map(elements.map(e => [e.id, e]));
    elements.forEach(el => {
        if (!el.clipId) return;
        if (el.clipId === el.id || !byId.has(el.clipId)) delete el.clipId;
    });
    elements.forEach(el => {
        if (!el.clipId) return;
        const seen = new Set<string>([el.id]);
        let cur: CanvasElement | undefined = el;
        while (cur && cur.clipId) {
            if (seen.has(cur.clipId)) { delete cur.clipId; break; }
            seen.add(cur.clipId);
            cur = byId.get(cur.clipId);
        }
    });
}
/** 清理失效的光照绑定：绑定目标被删除时解绑轮廓逆光，并移除其剪切引用 */
export function sanitizeLightBindings(elements: CanvasElement[]): void {
    const byId = new Map(elements.map(e => [e.id, e]));
    elements.forEach(el => {
        const bindId = el.light?.bindId;
        if (!bindId) return;
        if (bindId === el.id || !byId.has(bindId)) {
            delete el.light!.bindId;
            if (el.clipId === bindId) delete el.clipId;
            // 解绑后恢复开口月牙弧光（外圈与内缘高光都补 arc，避免内圈留下闭合虚影），并撤掉绑定时附加的描边与镜像轮廓
                if (el.light!.kind === 'rim') {
                    if (!el.light!.arc) el.light!.arc = { ...RIM_ARC_DEFAULT };
                    if (el.light!.role === 'rim') {
                        if (el.stroke.width > 0 && el.stroke.align === 'outside') {
                            el.stroke = makeStroke({ color: el.stroke.color, width: 0, style: 'solid', align: 'center' });
                        }
                        el.opacity = 1;
                    }
                    el.type = 'circle';
                    el.shapeParams = {};
                    el.borderRadius = 0;
                }
        }
    });
}
/** 统一入口：自动保存快照、撤销历史条目、项目文件都经过这里 */
export function validateProject(raw: unknown): Model {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('项目数据格式不正确');
    const r = raw as Record<string, unknown>;
    // 兼容旧存档：v2 补齐图层元数据，v3 的单段曲线自动迁移为多节点路径
    if (!COMPAT_VERSIONS.includes(r.version as number)) throw new Error('项目版本不匹配（需要 v' + VERSION + '）');
    const c = r.canvas as Record<string, unknown> | undefined;
    if (!c || typeof c !== 'object') throw new Error('缺少画布设置');
    const w = clamp(finite(c.w, DEFAULT_CANVAS_WIDTH), 1, MAX_CANVAS_SIDE);
    const h = clamp(finite(c.h, DEFAULT_CANVAS_HEIGHT), 1, MAX_CANVAS_SIDE);
    if (!Array.isArray(r.elements)) throw new Error('元素列表格式不正确');
    if (r.elements.length > 5000) throw new Error('元素数量超出上限');
    const legacy = finite(r.version, VERSION) < VERSION;
    const ids = new Set<string>();
    const elements = (r.elements as unknown[]).map(e => {
        const rawEl = e && typeof e === 'object' && !Array.isArray(e) ? e as Record<string, unknown> : null;
        const rawText = rawEl && rawEl.text && typeof rawEl.text === 'object' && !Array.isArray(rawEl.text)
            ? rawEl.text as Record<string, unknown> : null;
        const oldText = rawEl?.type === 'text' && !!rawText && rawText.sizeMode === undefined;
        const el = validateElement(migrateLegacyText(e, legacy || oldText));
        if (ids.has(el.id)) throw new Error('存在重复的元素 id');
        ids.add(el.id);
        return el;
    });
    sanitizeClipLinks(elements);
    sanitizeLightBindings(elements);
    const guides: Guide[] = [];
    if (r.guides !== undefined) {
        if (!Array.isArray(r.guides)) throw new Error('辅助线列表格式不正确');
        if (r.guides.length > 200) throw new Error('辅助线数量超出上限');
        const gids = new Set<string>();
        (r.guides as unknown[]).forEach(g => {
            const gd = validateGuide(g);
            if (gids.has(gd.id)) throw new Error('存在重复的辅助线 id');
            gids.add(gd.id);
            guides.push(gd);
        });
    }
    const components: ComponentDefinition[] = [];
    if (r.components !== undefined) {
        if (!Array.isArray(r.components)) throw new Error('组件列表格式不正确');
        if (r.components.length > 100) throw new Error('组件数量超出上限');
        const cids = new Set<string>();
        r.components.forEach(rawComponent => {
            const component = validateComponent(rawComponent, legacy);
            if (cids.has(component.id)) throw new Error('存在重复的组件 id');
            cids.add(component.id);
            components.push(component);
        });
    }
    const sharedElements = Array.isArray(r.sharedElements)
        ? r.sharedElements.map(e => validateElement(e))
        : undefined;
    const model: Model = {
        version: VERSION,
        name: typeof r.name === 'string' ? r.name.slice(0, 80) : '未命名设计',
        canvas: { w, h, background: makeFill(c.background), lockedRatio: !!c.lockedRatio },
        elements,
        guides,
        components: components.length ? components : undefined,
        assets: r.assets ? validateAssets(r.assets) : undefined,
        sharedElements: sharedElements?.length ? sharedElements : undefined
    };
    if (Array.isArray(r.pages) && r.pages.length) {
        if (r.pages.length > 100) throw new Error('页面数量超出上限');
        const pageIds = new Set<string>();
        model.pages = r.pages.map((rawPage, index) => {
            const p = asRecord(rawPage);
            const id = typeof p.id === 'string' && p.id ? p.id.slice(0, 80) : uid('page');
            if (pageIds.has(id)) throw new Error('存在重复的页面 id');
            pageIds.add(id);
            const page = validateProject({ ...r, pages: undefined, components: undefined, assets: undefined, sharedElements: undefined, canvas: p.canvas, elements: p.elements, guides: p.guides });
            return { id, name: typeof p.name === 'string' ? p.name.slice(0, 80) : `页面 ${index + 1}`, canvas: page.canvas, elements: page.elements, guides: page.guides };
        });
        model.activePageId = pageIds.has(String(r.activePageId)) ? String(r.activePageId) : model.pages[0].id;
    }
    migrateSharedElements(model);
    return model;
}
export function defaultModel(): Model {
    const mk = (id: string, x: number, y: number, color: string, z: number): CanvasElement => validateElement({
        id, type: 'rect', x, y, w: 200, h: 200, rotation: 0, zIndex: z,
        locked: false, exportVisible: true, opacity: 1, borderRadius: 0,
        fill: { mode: 'solid', color, start: '#ffffff', end: '#dddddd', angle: 90, posX: 50, posY: 50 }
    });
    const model: Model = {
        version: VERSION,
        name: '未命名设计',
        canvas: { w: DEFAULT_CANVAS_WIDTH, h: DEFAULT_CANVAS_HEIGHT, lockedRatio: false, background: makeFill({ mode: 'solid', color: '#ffffff' }) },
        elements: [mk('el_1', 50, 50, '#ffcccb', 1), mk('el_2', 150, 150, '#add8e6', 2)],
        guides: []
    };
    const pageId = 'page_1';
    model.pages = [{ id: pageId, name: '页面 1', canvas: deepCopy(model.canvas), elements: deepCopy(model.elements), guides: [] }];
    model.activePageId = pageId;
    return model;
}
export function getEl(id: string): CanvasElement | null { return state.model.elements.find(e => e.id === id) || null; }
export function selectedEls(): CanvasElement[] { return state.selection.map(getEl).filter((e): e is CanvasElement => !!e); }

/** 原子联动单元 key：原生组合 groupId 或多部件光组 light.groupId 均视为整体 */
export function atomicUnitKey(el: CanvasElement | null | undefined): string | null {
    if (!el) return null;
    return el.light?.groupId || el.groupId || null;
}
/** 把选中 id 展开到其所属的全部原子联动单元成员（包含多部件光组） */
export function expandAtomicUnits(ids: readonly string[]): string[] {
    const out = new Set(ids);
    const keys = new Set<string>();
    ids.forEach(id => { const k = atomicUnitKey(getEl(id)); if (k) keys.add(k); });
    if (!keys.size) return Array.from(out);
    state.model.elements.forEach(e => { const k = atomicUnitKey(e); if (k && keys.has(k)) out.add(e.id); });
    return Array.from(out);
}
/** 按原子联动单元展开元素列表：光组任一成员被选中即联动整组，非联动元素原样保留 */
export function expandAtomicMembers(els: readonly CanvasElement[]): CanvasElement[] {
    const keys = new Set<string>();
    const solo = new Set<string>();
    els.forEach(el => {
        const k = atomicUnitKey(el);
        if (k) keys.add(k); else solo.add(el.id);
    });
    if (!keys.size) return els.slice();
    return state.model.elements.filter(e => {
        const k = atomicUnitKey(e);
        return (k && keys.has(k)) || (!k && solo.has(e.id));
    });
}
/** 复制 / 粘贴 / 阵列副本：为光照光组重生成 groupId，并按副本位移同步 origin/target 与 bindId */
export function rekeyLightClones(
    clones: readonly CanvasElement[],
    sources: readonly CanvasElement[],
    idMap?: ReadonlyMap<string, string>
): void {
    const groupMap = new Map<string, string>();
    clones.forEach((c, i) => {
        const sp = c.light;
        if (!sp) return;
        const src = sources[i];
        const dx = src ? c.x - src.x : 0;
        const dy = src ? c.y - src.y : 0;
        if (sp.groupId) {
            let gid = groupMap.get(sp.groupId);
            if (!gid) { gid = uid('lg'); groupMap.set(sp.groupId, gid); }
            sp.groupId = gid;
        }
        if (sp.origin) sp.origin = { x: round2(sp.origin.x + dx), y: round2(sp.origin.y + dy) };
        if (sp.target) sp.target = { x: round2(sp.target.x + dx), y: round2(sp.target.y + dy) };
        if (sp.bindId) {
            if (idMap && idMap.has(sp.bindId)) sp.bindId = idMap.get(sp.bindId)!;
            else delete sp.bindId;
        }
    });
}
export function nextZIndex(): number {
    return state.model.elements.reduce((m, e) => Math.max(m, e.zIndex), 0) + 1;
}
export function normalizeZ(): void {
    state.model.elements.slice().sort((a, b) => a.zIndex - b.zIndex).forEach((e, i) => { e.zIndex = i + 1; });
    nodeMap.forEach((d, id) => {
        const el = getEl(id);
        if (el) d.style.zIndex = String(el.zIndex);
    });
}
export function sortedElements(): CanvasElement[] {
    return state.model.elements.slice().sort((a, b) => a.zIndex - b.zIndex);
}
/** 自动保存/历史只存结构，图片等大资源由 IndexedDB 按内容哈希单独存储，快照内只保留 ID 引用 */
export function snapshotJSON(): string {
    syncSharedFromActive(state.model);
    const pages = state.model.pages || [];
    const activePage = pages.find(page => page.id === state.model.activePageId);
    if (activePage) {
        activePage.canvas = deepCopy(state.model.canvas);
        activePage.elements = deepCopy(state.model.elements);
        activePage.guides = deepCopy(state.model.guides || []);
    }
    return JSON.stringify({
        version: VERSION,
        name: state.model.name || '未命名设计',
        canvas: state.model.canvas,
        elements: state.model.elements,
        guides: state.model.guides || [],
        components: state.model.components,
        sharedElements: state.model.sharedElements,
        pages,
        activePageId: state.model.activePageId
    });
}
export function buildElement(type: ElementType, x: number, y: number): CanvasElement {
    const base: Record<string, unknown> = {
        id: uid('el'), type, x, y, w: 200, h: 150, rotation: 0, skewX: 0, skewY: 0, zIndex: nextZIndex(),
        locked: false, exportVisible: true, opacity: 1, borderRadius: 0,
        shapeParams: {},
        fill: makeFill({ mode: 'solid', color: '#cccccc' }),
        text: null, line: null, image: null, maskAssetId: null,
        effectTint: null, transparency: null
    };
    if (type === 'circle') { base.w = 150; base.h = 150; }
    if (type === 'triangle' || type === 'star') { base.w = 150; base.h = 150; }
    if (VECTOR_SHAPE_TYPES.includes(type)) {
        const preset = VECTOR_SHAPE_PRESETS.find(p => p.type === type);
        if (preset) { base.w = preset.w; base.h = preset.h; }
    }
    if (type === 'arrow') { base.w = 200; base.h = 100; }
    if (type === 'line') {
        base.w = 300; base.h = 4;
        base.line = makeLine({ style: 'solid', width: 4, color: '#000000', wavyAmp: 5 });
    }
    if (type === 'curve') {
        base.w = 300; base.h = 160;
        base.line = makeLine({ style: 'solid', width: 4, color: '#000000' });
        base.curve = makeCurve({});
    }
    if (type === 'text') {
        base.w = 300; base.h = 54;
        base.text = makeText({ fontSize: 30 });
        base.fill = makeFill({ mode: 'solid', color: '#000000' });
    }
    if (type === 'image') {
        base.w = 300; base.h = 200;
        base.fill = makeFill({ mode: 'solid', color: '#cccccc', enabled: false });
    }
    if (type === 'table') {
        base.w = 480; base.h = 240;
        base.table = makeTable({ rows: 4, cols: 5 });
        // 表格底色由单元格 / 表头 / 行列表格参数控制，元素自身不铺底色，透明单元格才能透出画布与下层物件
        base.fill = makeFill({ mode: 'solid', color: '#ffffff', enabled: false });
    }
    if (type === 'dimension') {
        base.w = 120; base.h = 60;
        base.dimension = makeDimension({ kind: 'linear', pts: [{ x: 0, y: 0 }, { x: 100, y: 0 }], offset: -30 });
        base.fill = makeFill({ mode: 'solid', color: '#ffffff', enabled: false });
    }
    base.name = TYPE_LABELS[type] + ' ' + (state.model.elements.length + 1);
    return validateElement(base);
}
