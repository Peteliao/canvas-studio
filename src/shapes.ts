/* 形状特征参数：所有渲染/导出/布尔运算共用的动态点位生成 */
import { POLYGON_POINTS } from './constants';
import { blobPoints, splashPoints, wavePoints } from './fluid';
import type { CanvasElement, ElementType } from './types';
import { clamp, finite, round2 } from './utils';

export interface ShapeParamSpec {
    key: string;
    label: string;
    min: number;
    max: number;
    step: number;
    def: number;
    unit?: string;
}

function p(key: string, label: string, min: number, max: number, step: number, def: number, unit = ''): ShapeParamSpec {
    return { key, label, min, max, step, def, unit };
}

function getShapeParamSpecs(): Partial<Record<ElementType, ShapeParamSpec[]>> {
    return {
    rect: [p('corner', '圆角', 0, 500, 1, 0, 'px')],
    circle: [p('sweep', '扇形角度', 10, 360, 1, 360, '°'), p('rotate', '起始角度', -180, 180, 1, 0, '°')],
    triangle: [p('apex', '顶点位置', 0, 100, 1, 50, '%')],
    star: [p('points', '角数', 3, 20, 1, 5, '个'), p('inner', '内径比例', 5, 95, 1, 37, '%')],
    arrow: [p('head', '箭头长度', 20, 100, 1, 40, '%'), p('shaft', '杆粗', 10, 100, 1, 60, '%')],
    hexagon: [p('sides', '边数', 3, 12, 1, 6, '边')],
    pentagon: [p('sides', '边数', 3, 12, 1, 5, '边')],
    diamond: [p('waist', '腰线位置', 20, 80, 1, 50, '%')],
    trapezoid: [p('top', '顶边宽度', 0, 100, 1, 56, '%')],
    parallelogram: [p('slant', '倾斜度', 0, 50, 1, 25, '%')],
    cross: [p('arm', '臂宽', 10, 80, 1, 30, '%')],
    semicircle: [p('arch', '拱高', 20, 100, 1, 100, '%')],
    heart: [p('cleft', '凹口深度', 0, 60, 1, 27.4, '%')],
    cloud: [p('puff', '蓬松度', 50, 160, 1, 100, '%')],
    moon: [p('thickness', '月牙厚度', 50, 150, 1, 100, '%')],
    speech: [p('tail', '尾巴位置', 10, 90, 1, 43, '%'), p('tailSize', '尾巴长度', 40, 160, 1, 100, '%')],
    drop: [p('tip', '上尖长度', 40, 160, 1, 100, '%')],
    blob: [p('lobes', '波瓣数', 3, 9, 1, 5, '个'), p('depth', '起伏', 5, 40, 1, 24, '%')],
    wave: [p('amp', '波幅', 0, 40, 1, 14, '%'), p('thick', '带宽', 10, 80, 1, 44, '%')],
    splash: [p('spikes', '尖角数', 3, 12, 1, 7, '个'), p('depth', '飞溅强度', 5, 35, 1, 24, '%')]
    };
}

/** 惰性求值避开 utils → state → model → shapes 循环初始化时的 TDZ */
export const SHAPE_PARAM_SPECS: Partial<Record<ElementType, ShapeParamSpec[]>> = getShapeParamSpecs();

export function shapeParamSpecs(type: ElementType): ShapeParamSpec[] | null {
    return getShapeParamSpecs()[type] || null;
}

/** 带硬尖角、支持通用角点处理（圆角 / 倒直角）的形状 */
export const CORNER_SHAPES: ReadonlySet<ElementType> = new Set<ElementType>([
    'rect', 'image', 'triangle', 'star', 'arrow', 'hexagon', 'pentagon',
    'diamond', 'trapezoid', 'parallelogram', 'cross'
]);
export function supportsCornerTreatment(type: ElementType): boolean {
    return CORNER_SHAPES.has(type);
}

/** 角点模式：0 = 直角（无处理）、1 = 圆角、2 = 倒直角；兼容旧版 rect/image 的 borderRadius */
export function cornerStateOf(el: CanvasElement): { mode: number; size: number } {
    const sp = el.shapeParams || {};
    let mode = typeof sp.cornerMode === 'number' && Number.isFinite(sp.cornerMode) ? Math.round(clamp(sp.cornerMode, 0, 2)) : 0;
    let size = typeof sp.cornerSize === 'number' && Number.isFinite(sp.cornerSize) ? clamp(sp.cornerSize, 0, 500) : 0;
    if (mode === 0 && (el.type === 'rect' || el.type === 'image') && el.borderRadius > 0) {
        mode = 1;
        size = clamp(el.borderRadius, 0, 500);
    }
    return { mode, size };
}

/** 校验并清洗存档中的形状参数，未知键直接丢弃，数值按规格夹取 */
export function sanitizeShapeParams(type: ElementType, raw: unknown): Record<string, number> {
    const specs = getShapeParamSpecs()[type];
    const out: Record<string, number> = {};
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
    const o = raw as Record<string, unknown>;
    if (specs) specs.forEach(s => {
        if (s.key === 'corner') return;
        const v = Number(o[s.key]);
        if (Number.isFinite(v)) out[s.key] = clamp(round2(v), s.min, s.max);
    });
    if (supportsCornerTreatment(type)) {
        const cm = Math.round(clamp(finite(o.cornerMode, 0), 0, 2));
        if (cm > 0) out.cornerMode = cm;
        const cs = clamp(round2(finite(o.cornerSize, 0)), 0, 500);
        if (cs > 0) out.cornerSize = cs;
    }
    return out;
}

const num = (el: CanvasElement, key: string, def: number): number => {
    const v = el.shapeParams && el.shapeParams[key];
    return typeof v === 'number' && Number.isFinite(v) ? v : def;
};
const has = (el: CanvasElement, key: string): boolean => {
    const v = el.shapeParams && el.shapeParams[key];
    return typeof v === 'number' && Number.isFinite(v);
};

function normalizeBox(pts: [number, number][]): [number, number][] {
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    pts.forEach(([x, y]) => {
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;
    });
    if (!(maxX > minX) || !(maxY > minY)) return pts;
    return pts.map(([x, y]) => [round2((x - minX) / (maxX - minX) * 100), round2((y - minY) / (maxY - minY) * 100)]);
}

function normalizeY(pts: [number, number][]): [number, number][] {
    let min = Infinity, max = -Infinity;
    pts.forEach(([, y]) => { if (y < min) min = y; if (y > max) max = y; });
    if (!(max > min)) return pts;
    return pts.map(([x, y]) => [x, round2((y - min) / (max - min) * 100)]);
}

function ngon(sides: number): [number, number][] {
    const pts: [number, number][] = [];
    for (let i = 0; i < sides; i++) {
        const a = (-90 + i * 360 / sides) * Math.PI / 180;
        pts.push([50 + 50 * Math.cos(a), 50 + 50 * Math.sin(a)]);
    }
    return normalizeBox(pts);
}

/** 在像素空间对每个尖角施加圆角(fillet)或倒直角(chamfer)，返回归一化百分比点位。
 *  size 为沿两条邻边各切除的像素长度；圆角以角为控制点做二次贝塞尔平滑过渡（凹角同样适用） */
function applyCornerTreatment(pts: [number, number][], w: number, h: number, mode: number, size: number): [number, number][] {
    if (mode === 0 || size <= 0 || pts.length < 3) return pts;
    const n = pts.length;
    const px = pts.map(([x, y]) => [x / 100 * w, y / 100 * h] as [number, number]);
    const out: [number, number][] = [];
    for (let i = 0; i < n; i++) {
        const prev = px[(i - 1 + n) % n], cur = px[i], next = px[(i + 1) % n];
        const lp = Math.hypot(prev[0] - cur[0], prev[1] - cur[1]);
        const ln = Math.hypot(next[0] - cur[0], next[1] - cur[1]);
        if (lp < 1e-6 || ln < 1e-6) { out.push(pts[i]); continue; }
        const ux = (prev[0] - cur[0]) / lp, uy = (prev[1] - cur[1]) / lp;
        const vx = (next[0] - cur[0]) / ln, vy = (next[1] - cur[1]) / ln;
        const t = Math.min(size, lp * 0.49, ln * 0.49);
        if (t < 0.5) { out.push(pts[i]); continue; }
        const entry: [number, number] = [cur[0] + ux * t, cur[1] + uy * t];
        const exit: [number, number] = [cur[0] + vx * t, cur[1] + vy * t];
        if (mode === 2) {
            out.push([entry[0] / w * 100, entry[1] / h * 100]);
            out.push([exit[0] / w * 100, exit[1] / h * 100]);
        } else {
            const seg = 6;
            for (let s = 0; s <= seg; s++) {
                const u = s / seg, v = 1 - u;
                const bx = v * v * entry[0] + 2 * v * u * cur[0] + u * u * exit[0];
                const by = v * v * entry[1] + 2 * v * u * cur[1] + u * u * exit[1];
                out.push([bx / w * 100, by / h * 100]);
            }
        }
    }
    return out;
}

/** 基础轮廓点位（未施加通用角点处理） */
function baseShapePoints(el: CanvasElement): [number, number][] | null {
    const t = el.type;
    const base = POLYGON_POINTS[t];
    if (t === 'circle') {
        const sweep = clamp(num(el, 'sweep', 360), 10, 360);
        if (sweep >= 360) return null;
        const rot = clamp(num(el, 'rotate', 0), -180, 180);
        const start = (rot - 90) * Math.PI / 180;
        const n = Math.max(12, Math.ceil(sweep / 3));
        const pts: [number, number][] = [[50, 50]];
        for (let i = 0; i <= n; i++) {
            const a = start + sweep * Math.PI / 180 * i / n;
            pts.push([round2(50 + 50 * Math.cos(a)), round2(50 + 50 * Math.sin(a))]);
        }
        return pts;
    }
    if (!base) return null;

    if (t === 'blob' && (has(el, 'lobes') || has(el, 'depth'))) {
        return blobPoints(num(el, 'lobes', 5), num(el, 'depth', 24));
    }
    if (t === 'wave' && (has(el, 'amp') || has(el, 'thick'))) {
        return wavePoints(num(el, 'amp', 14), num(el, 'thick', 44));
    }
    if (t === 'splash' && (has(el, 'spikes') || has(el, 'depth'))) {
        return splashPoints(num(el, 'spikes', 7), num(el, 'depth', 24));
    }
    if (t === 'triangle' && has(el, 'apex')) {
        const x = clamp(num(el, 'apex', 50), 0, 100);
        return [[x, 0], [0, 100], [100, 100]];
    }
    if (t === 'star' && (has(el, 'points') || has(el, 'inner'))) {
        const n = Math.round(clamp(num(el, 'points', 5), 3, 20));
        const innerR = 50 * clamp(num(el, 'inner', 37), 5, 95) / 100;
        const pts: [number, number][] = [];
        for (let i = 0; i < n * 2; i++) {
            const a = (-90 + i * 180 / n) * Math.PI / 180;
            const r = i % 2 === 0 ? 50 : innerR;
            pts.push([round2(50 + r * Math.cos(a)), round2(50 + r * Math.sin(a))]);
        }
        return pts;
    }
    if ((t === 'hexagon' || t === 'pentagon') && has(el, 'sides')) {
        const defSides = t === 'pentagon' ? 5 : 6;
        return ngon(Math.round(clamp(num(el, 'sides', defSides), 3, 12)));
    }
    if (t === 'arrow' && (has(el, 'head') || has(el, 'shaft'))) {
        const head = clamp(num(el, 'head', 40), 20, 100);
        const half = clamp(num(el, 'shaft', 60), 10, 100) / 2;
        const hx = 100 - head;
        return [[0, 50 - half], [hx, 50 - half], [hx, 0], [100, 50], [hx, 100], [hx, 50 + half], [0, 50 + half]];
    }
    if (t === 'diamond' && has(el, 'waist')) {
        const w = clamp(num(el, 'waist', 50), 20, 80);
        return [[50, 0], [100, w], [50, 100], [0, w]];
    }
    if (t === 'trapezoid' && has(el, 'top')) {
        const d = clamp(num(el, 'top', 56), 0, 100) / 2;
        return [[50 - d, 0], [50 + d, 0], [100, 100], [0, 100]];
    }
    if (t === 'parallelogram' && has(el, 'slant')) {
        const s = clamp(num(el, 'slant', 25), 0, 50);
        return [[s, 0], [100, 0], [100 - s, 100], [0, 100]];
    }
    if (t === 'cross' && has(el, 'arm')) {
        const h = clamp(num(el, 'arm', 30), 10, 80) / 2;
        return [[50 - h, 0], [50 + h, 0], [50 + h, 50 - h], [100, 50 - h], [100, 50 + h], [50 + h, 50 + h],
            [50 + h, 100], [50 - h, 100], [50 - h, 50 + h], [0, 50 + h], [0, 50 - h], [50 - h, 50 - h]];
    }
    if (t === 'semicircle' && has(el, 'arch')) {
        const f = clamp(num(el, 'arch', 100), 20, 100) / 100;
        return base.map(([x, y]) => [x, round2(100 - (100 - y) * f)]);
    }
    if (t === 'heart' && has(el, 'cleft')) {
        const f = clamp(num(el, 'cleft', 27.4), 0, 60) / 27.4;
        return base.map(([x, y]) => (Math.abs(x - 50) <= 3 && y < 35 ? [x, round2(y * f)] : [x, y]));
    }
    if (t === 'cloud' && has(el, 'puff')) {
        const f = clamp(num(el, 'puff', 100), 50, 160) / 100;
        if (f === 1) return base;
        return normalizeY(base.map(([x, y]) => [x, round2(y < 60 ? 55 + (y - 55) * f : y)]));
    }
    if (t === 'moon' && has(el, 'thickness')) {
        const f = clamp(num(el, 'thickness', 100), 50, 150) / 100;
        const innerStart = base.findIndex(([x, y], i) => i > 20 && x > 85 && y > 90);
        return base.map(([x, y], i) => (i >= innerStart && innerStart > 0 ? [round2(100 - (100 - x) * f), y] : [x, y]));
    }
    if (t === 'speech' && (has(el, 'tail') || has(el, 'tailSize'))) {
        const shift = has(el, 'tail') ? clamp(num(el, 'tail', 43), 10, 90) - 43 : 0;
        const f = clamp(num(el, 'tailSize', 100), 40, 160) / 100;
        return base.map(([x, y]) => (y > 78.4
            ? [round2(clamp(x + shift, 0, 100)), round2(Math.min(100, 78.4 + (y - 78.4) * f))]
            : [x, y]));
    }
    if (t === 'drop' && has(el, 'tip')) {
        const f = clamp(num(el, 'tip', 100), 40, 160) / 100;
        if (f === 1) return base;
        return normalizeY(base.map(([x, y]) => [x, round2(y < 60 ? 60 - (60 - y) * f : y)]));
    }
    return base;
}

/** 归一化百分比点位；null 表示使用原生 rect/圆形（完整圆）渲染 */
export function shapePoints(el: CanvasElement): [number, number][] | null {
    const t = el.type;
    const { mode, size } = cornerStateOf(el);
    if (t === 'rect' || t === 'image') {
        // 矩形/位图圆角继续走原生 borderRadius（精确圆弧、全链路兼容）；倒直角走切角多边形
        if (mode === 2 && size > 0) {
            return applyCornerTreatment([[0, 0], [100, 0], [100, 100], [0, 100]], el.w, el.h, 2, size);
        }
        return null;
    }
    const pts = baseShapePoints(el);
    if (pts && supportsCornerTreatment(t) && mode > 0 && size > 0) {
        return applyCornerTreatment(pts, el.w, el.h, mode, size);
    }
    return pts;
}

/** CSS clip-path；null 表示无裁剪（rect）或完整圆 */
export function shapeClipPath(el: CanvasElement): string | null {
    const pts = shapePoints(el);
    if (!pts) return null;
    return `polygon(${pts.map(([x, y]) => `${x}% ${y}%`).join(', ')})`;
}
