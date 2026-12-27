import clipping from 'polygon-clipping';
import type { CanvasElement, CurveNode, Point } from './types';
import { elementLocalToWorld } from './geometry';
import { shapePoints } from './shapes';
import { curvePathD, makeLine } from './model';
import { clamp, deepCopy, uid } from './utils';

type Pair = [number, number];
type Ring = Pair[];
type MultiPolygon = Ring[][];

/** 世界坐标下的极短边去重阈值（px）与退化碎屑环最小面积（px²） */
const SHORT_EDGE = 0.05;
const MIN_AREA = 0.05;
/** 共线点合并容差：转角（rad）与点到相邻两点连线的垂距（px） */
const COLLINEAR_ANGLE = 0.004;
const COLLINEAR_TOL = 0.02;
/** 平滑弧段切线拟合的最大单步转角（约 17°）；直角/倒角仍保持尖角 */
const SMOOTH_TURN = 0.3;

function dist2(a: Pair, b: Pair): number {
    return Math.hypot(a[0] - b[0], a[1] - b[1]);
}

function signedArea(ring: Ring): number {
    let area = 0;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        area += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
    }
    return area / 2;
}

/** 极短边去重 + 共线点合并 + 退化环过滤，闭合环保留首尾重合点 */
function cleanRing(ring: Ring): Ring {
    let pts: Pair[] = ring.map(([x, y]) => [x, y] as Pair);
    if (pts.length > 1 && dist2(pts[0], pts[pts.length - 1]) < 1e-6) pts.pop();
    // 连续重复点（含首尾环绕）去重
    pts = pts.filter((p, i) => i === 0 || dist2(p, pts[i - 1]) >= SHORT_EDGE);
    while (pts.length > 2 && dist2(pts[0], pts[pts.length - 1]) < SHORT_EDGE) pts.pop();
    if (pts.length < 3) return [];

    // 共线点合并：循环扫描，去掉两侧同向且近乎共线的中间节点
    let changed = true;
    while (changed && pts.length > 3) {
        changed = false;
        const next: Pair[] = [];
        const n = pts.length;
        for (let i = 0; i < n; i++) {
            const prev = pts[(i - 1 + n) % n], cur = pts[i], nextPt = pts[(i + 1) % n];
            const ax = cur[0] - prev[0], ay = cur[1] - prev[1];
            const bx = nextPt[0] - cur[0], by = nextPt[1] - cur[1];
            const span = dist2(prev, nextPt);
            const la = Math.hypot(ax, ay), lb = Math.hypot(bx, by);
            const cross = Math.abs(ax * by - ay * bx);
            const dot = ax * bx + ay * by;
            const turn = Math.acos(clamp(dot / (la * lb || 1), -1, 1));
            if (span > 1e-6 && dot > 0 && turn < COLLINEAR_ANGLE && cross / span <= COLLINEAR_TOL) {
                changed = true;
                continue;
            }
            next.push(cur);
        }
        if (next.length < 3) return [];
        pts = next;
    }
    if (pts.length < 3 || Math.abs(signedArea(pts)) < MIN_AREA) return [];
    return [...pts, [pts[0][0], pts[0][1]]];
}

function pointInRing(pt: Pair, ring: Ring): boolean {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [xi, yi] = ring[i], [xj, yj] = ring[j];
        if ((yi > pt[1]) !== (yj > pt[1]) && pt[0] < (xj - xi) * (pt[1] - yi) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
}

function pointNearRing(pt: Pair, ring: Ring, eps = 1e-4): boolean {
    for (let i = 1; i < ring.length; i++) {
        const [x1, y1] = ring[i - 1], [x2, y2] = ring[i];
        const dx = x2 - x1, dy = y2 - y1;
        const len2 = dx * dx + dy * dy;
        const t = len2 > 0 ? clamp(((pt[0] - x1) * dx + (pt[1] - y1) * dy) / len2, 0, 1) : 0;
        if (Math.hypot(pt[0] - (x1 + t * dx), pt[1] - (y1 + t * dy)) <= eps) return true;
    }
    return false;
}

/** 选择落在环上、但不贴在其他环边界上的代表点，避免嵌套深度误判 */
function samplePoint(ring: Ring, others: Ring[]): Pair {
    const candidates: Pair[] = [];
    for (let i = 0; i < ring.length - 1; i++) {
        candidates.push(ring[i]);
        if (i + 1 < ring.length - 1) {
            const a = ring[i], b = ring[i + 1];
            candidates.push([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
        }
    }
    for (const pt of candidates) {
        if (!others.some(other => pointNearRing(pt, other))) return pt;
    }
    return ring[0];
}

/** 按射线法嵌套深度把零散闭环配对为独立的 [外环, ...直接孔洞] Polygon */
function ringsToPolygons(rings: Ring[]): MultiPolygon {
    const cleaned = rings.map(cleanRing).filter(r => r.length >= 4);
    if (!cleaned.length) return [];
    const samples = cleaned.map((r, i) => samplePoint(r, cleaned.filter((_, j) => j !== i)));
    const depth = cleaned.map((_, i) => {
        let d = 0;
        for (let j = 0; j < cleaned.length; j++) {
            if (j !== i && pointInRing(samples[i], cleaned[j])) d++;
        }
        return d;
    });
    const polygons: MultiPolygon = [];
    for (let i = 0; i < cleaned.length; i++) {
        if (depth[i] % 2 !== 0) continue; // 奇数深度属于孔洞或孔洞中的洞，由父环收纳
        const holes = cleaned.filter((_, j) => depth[j] === depth[i] + 1 && pointInRing(samples[j], cleaned[i]));
        polygons.push([cleaned[i], ...holes]);
    }
    return polygons;
}

export function pathRings(d: string): Ring[] {
    const tokens = d.match(/[MLCAZ]|[-+]?(?:\d*\.\d+|\d+\.?\d*)(?:e[-+]?\d+)?/gi) || [];
    const rings: Ring[] = [];
    let ring: Ring = [], i = 0, x = 0, y = 0, sx = 0, sy = 0, cmd = '';
    const num = (): number => Number(tokens[i++]);
    const add = (px: number, py: number): void => { x = px; y = py; ring.push([x, y]); };
    while (i < tokens.length) {
        if (/^[MLCAZ]$/i.test(tokens[i])) cmd = tokens[i++].toUpperCase();
        if (cmd === 'M') {
            x = num(); y = num(); sx = x; sy = y; ring = [[x, y]]; rings.push(ring); cmd = 'L';
        } else if (cmd === 'L') add(num(), num());
        else if (cmd === 'C') {
            const x0 = x, y0 = y, x1 = num(), y1 = num(), x2 = num(), y2 = num(), x3 = num(), y3 = num();
            const steps = clamp(Math.ceil(dist2([x0, y0], [x3, y3]) / 6), 8, 48);
            for (let s = 1; s <= steps; s++) {
                const t = s / steps, m = 1 - t;
                add(m * m * m * x0 + 3 * m * m * t * x1 + 3 * m * t * t * x2 + t * t * t * x3,
                    m * m * m * y0 + 3 * m * m * t * y1 + 3 * m * t * t * y2 + t * t * t * y3);
            }
        } else if (cmd === 'A') {
            const rx0 = num(), ry0 = num(), rot = num() * Math.PI / 180, large = num(), sweep = num(), ex = num(), ey = num();
            const rx = Math.abs(rx0), ry = Math.abs(ry0);
            if (rx < 1e-7 || ry < 1e-7 || (x === ex && y === ey)) { add(ex, ey); continue; }
            const cos = Math.cos(rot), sin = Math.sin(rot), dx = (x - ex) / 2, dy = (y - ey) / 2;
            const xp = cos * dx + sin * dy, yp = -sin * dx + cos * dy;
            const lam = xp * xp / (rx * rx) + yp * yp / (ry * ry), scale = lam > 1 ? Math.sqrt(lam) : 1;
            const arx = rx * scale, ary = ry * scale;
            const sign = large === sweep ? -1 : 1;
            const k = sign * Math.sqrt(Math.max(0, (arx * arx * ary * ary - arx * arx * yp * yp - ary * ary * xp * xp) / (arx * arx * yp * yp + ary * ary * xp * xp || 1)));
            const cxp = k * arx * yp / ary, cyp = -k * ary * xp / arx;
            const cx = cos * cxp - sin * cyp + (x + ex) / 2, cy = sin * cxp + cos * cyp + (y + ey) / 2;
            const angle = (ux: number, uy: number, vx: number, vy: number): number => Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
            const a0 = angle(1, 0, (xp - cxp) / arx, (yp - cyp) / ary);
            let da = angle((xp - cxp) / arx, (yp - cyp) / ary, (-xp - cxp) / arx, (-yp - cyp) / ary);
            if (!sweep && da > 0) da -= Math.PI * 2; if (sweep && da < 0) da += Math.PI * 2;
            const arcLen = Math.abs(da) * Math.sqrt((arx * arx + ary * ary) / 2);
            const steps = clamp(Math.ceil(arcLen / 6), 8, 48);
            for (let s = 1; s <= steps; s++) {
                const a = a0 + da * s / steps;
                add(cx + arx * cos * Math.cos(a) - ary * sin * Math.sin(a), cy + arx * sin * Math.cos(a) + ary * cos * Math.sin(a));
            }
        } else if (cmd === 'Z') {
            if (ring.length && (x !== sx || y !== sy)) add(sx, sy);
            ring = []; cmd = '';
        } else break;
    }
    return rings.filter(r => r.length >= 4);
}

/** 提取元素的完整多边形组（外环 + 直接孔洞），优先复用 shapePoints 保留扇形/倒直角等参数 */
export function elementPolygons(el: CanvasElement): MultiPolygon {
    const rings: Ring[] = [];
    if (el.type === 'curve' && el.curve?.closed) {
        rings.push(...pathRings(curvePathD(el.curve, el.w, el.h)).map(r => r.map(([x, y]) => {
            const p = elementLocalToWorld(el, x, y);
            return [p.x, p.y] as Pair;
        })));
    } else {
        const shape = shapePoints(el);
        let pts: Point[];
        if (shape) {
            pts = shape.map(([x, y]) => ({ x: x / 100 * el.w, y: y / 100 * el.h }));
        } else if (el.type === 'circle') {
            pts = Array.from({ length: 96 }, (_, i) => {
                const a = i * Math.PI / 48;
                return { x: el.w / 2 + Math.cos(a) * el.w / 2, y: el.h / 2 + Math.sin(a) * el.h / 2 };
            });
        } else if (el.type === 'rect') {
            const r = Math.min(el.borderRadius, el.w / 2, el.h / 2);
            if (r <= 0) pts = [{ x: 0, y: 0 }, { x: el.w, y: 0 }, { x: el.w, y: el.h }, { x: 0, y: el.h }];
            else pts = [[el.w - r, r, -Math.PI / 2], [el.w - r, el.h - r, 0], [r, el.h - r, Math.PI / 2], [r, r, Math.PI]]
                .flatMap(([cx, cy, a]) => Array.from({ length: 9 }, (_, i) => {
                    const t = a + i * Math.PI / 16;
                    return { x: cx + r * Math.cos(t), y: cy + r * Math.sin(t) };
                }));
        } else {
            throw new Error(`“${el.name}”暂不支持矢量布尔，请先转换为曲线`);
        }
        const world = pts.map(p => elementLocalToWorld(el, p.x, p.y));
        rings.push([...world.map(p => [p.x, p.y] as Pair), [world[0].x, world[0].y]]);
    }
    return ringsToPolygons(rings);
}

/** 世界坐标闭环 → 元素归一化节点；平滑弧段做轻量切线拟合，尖角保持 cusp */
function nodesForRing(ring: Ring, minX: number, minY: number, w: number, h: number, maxX: number, maxY: number): CurveNode[] {
    const pts = ring.slice(0, -1);
    const n = pts.length;
    const round4 = (v: number): number => Math.round(v * 10000) / 10000;
    const toNode = (x: number, y: number, ix: number, iy: number, ox: number, oy: number, t: 'smooth' | 'cusp'): CurveNode => ({
        x: round4((x - minX) / w), y: round4((y - minY) / h),
        ix: round4((ix - minX) / w), iy: round4((iy - minY) / h),
        ox: round4((ox - minX) / w), oy: round4((oy - minY) / h), t
    });
    return pts.map((cur, i) => {
        const prev = pts[(i - 1 + n) % n], next = pts[(i + 1) % n];
        const ax = cur[0] - prev[0], ay = cur[1] - prev[1];
        const bx = next[0] - cur[0], by = next[1] - cur[1];
        const la = Math.hypot(ax, ay), lb = Math.hypot(bx, by);
        const cos = clamp((ax * bx + ay * by) / (la * lb || 1), -1, 1);
        if (la >= SHORT_EDGE && lb >= SHORT_EDGE && Math.acos(cos) < SMOOTH_TURN) {
            const tx = next[0] - prev[0], ty = next[1] - prev[1];
            const tl = Math.hypot(tx, ty) || 1;
            const ux = tx / tl, uy = ty / tl;
            const hl = Math.min(tl / 6, Math.min(la, lb) * 0.34);
            const ix = clamp(cur[0] - ux * hl, minX, maxX), iy = clamp(cur[1] - uy * hl, minY, maxY);
            const ox = clamp(cur[0] + ux * hl, minX, maxX), oy = clamp(cur[1] + uy * hl, minY, maxY);
            return toNode(cur[0], cur[1], ix, iy, ox, oy, 'smooth');
        }
        return toNode(cur[0], cur[1], cur[0], cur[1], cur[0], cur[1], 'cusp');
    });
}

/** 继承基底外观，但保留真实填充开关与描边（颜色/粗细/对齐），不把空心线框强行变实心 */
function applyBooleanStyle(base: CanvasElement, result: CanvasElement): void {
    const strokeW = Math.max(0, base.stroke?.width || 0);
    const hadStroke = strokeW > 0 || base.curve?.strokeOn === true || (base.line?.width || 0) > 0;
    result.fill = deepCopy(base.fill);
    result.stroke = deepCopy(base.stroke);
    const line = base.line ? deepCopy(base.line) : makeLine({
        style: 'solid', width: Math.max(1, strokeW), color: base.stroke?.color || '#000000'
    });
    line.color = base.stroke?.color || line.color || '#000000';
    line.width = strokeW > 0 ? strokeW : (hadStroke ? Math.max(0, line.width) : 0);
    line.dash = base.stroke?.style || line.dash || 'solid';
    result.line = line;
    result.curve!.filled = base.fill?.enabled !== false;
    result.curve!.strokeOn = hadStroke;
    if (!hadStroke) result.stroke.width = 0;
}

/** 布尔运算前置校验，返回错误提示；返回 null 表示允许运算 */
export function validateBooleanElements(els: readonly CanvasElement[]): string | null {
    if (els.length < 2) return '请至少选择两个元素进行布尔运算';
    if (els.some(e => e.locked)) return '选中了锁定元素，无法进行布尔运算';
    if (els.some(e => e.type === 'curve' && !e.curve?.closed)) return '开放曲线不能参与布尔运算，请先闭合路径';
    if (els.some(e => ['text', 'image', 'line', 'boolean'].includes(e.type))) {
        return '矢量布尔目前只支持闭合形状和曲线，文本、图片、线条及旧布尔对象暂不支持';
    }
    return null;
}

export function combineVectorShapes(op: string, elements: CanvasElement[]): CanvasElement[] {
    if (!elements.length) return [];
    const inputs: MultiPolygon[] = elements.map(elementPolygons);
    const [first, ...rest] = inputs;
    const result = op === 'subtract' ? clipping.difference(first, ...rest)
        : op === 'intersect' ? clipping.intersection(first, ...rest)
        : op === 'xor' ? rest.reduce((a, b) => clipping.xor(a, b), first)
        : op === 'subtractBack' ? clipping.difference(inputs[inputs.length - 1], ...inputs.slice(0, -1))
        : clipping.union(first, ...rest);
    if (!result.length) return [];
    const polygons = ringsToPolygons(result.flatMap(poly => poly));
    if (!polygons.length) return [];
    const base = elements[0];
    const maxZ = Math.max(...elements.map(e => e.zIndex));
    return polygons.map(poly => {
        const pts = poly.flatMap(ring => ring.slice(0, -1));
        const minX = Math.min(...pts.map(p => p[0])), maxX = Math.max(...pts.map(p => p[0]));
        const minY = Math.min(...pts.map(p => p[1])), maxY = Math.max(...pts.map(p => p[1]));
        const w = Math.max(1e-3, maxX - minX), h = Math.max(1e-3, maxY - minY);
        const el: CanvasElement = {
            ...base,
            id: uid('el'),
            type: 'curve',
            x: minX, y: minY, w, h,
            rotation: 0, skewX: 0, skewY: 0, flipX: false, flipY: false,
            pivotX: 0.5, pivotY: 0.5,
            zIndex: maxZ,
            borderRadius: 0, shapeParams: {},
            linkId: null, componentId: null, componentInstanceId: null, componentSourceId: null,
            effectTint: null, light: null, transparency: null,
            svgEditable: false,
            text: null, image: null, maskAssetId: null,
            groupId: null, clipId: null, locked: false,
            curve: {
                nodes: nodesForRing(poly[0], minX, minY, w, h, maxX, maxY),
                closed: true, filled: true, strokeOn: false,
                ...(poly.length > 1 ? { subpaths: poly.slice(1).map(r => ({ nodes: nodesForRing(r, minX, minY, w, h, maxX, maxY) })) } : {})
            },
            line: base.line ? deepCopy(base.line) : null,
            name: '矢量布尔结果'
        };
        applyBooleanStyle(base, el);
        return el;
    });
}

/** 合并（并集）：A ∪ B ∪ ... */
export const booleanUnion = (elements: CanvasElement[]): CanvasElement[] => combineVectorShapes('union', elements);
/** 减去：底层元素减去其余上层元素，A - B - ... */
export const booleanSubtract = (elements: CanvasElement[]): CanvasElement[] => combineVectorShapes('subtract', elements);
/** 交集：仅保留所有元素重叠的部分，A ∩ B ∩ ... */
export const booleanIntersect = (elements: CanvasElement[]): CanvasElement[] => combineVectorShapes('intersect', elements);
/** 异或（保留不重叠部分）：重叠区域被挖空，保留各对象互不重叠的区域 */
export const booleanXor = (elements: CanvasElement[]): CanvasElement[] => combineVectorShapes('xor', elements);
/** 扩展：后减前 / 顶层减底层，B - A */
export const booleanSubtractBack = (elements: CanvasElement[]): CanvasElement[] => combineVectorShapes('subtractBack', elements);
