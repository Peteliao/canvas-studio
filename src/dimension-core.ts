/* CAD 标注纯几何核心：零 DOM 依赖，编辑器 DOM / PNG / SVG / PDF 四端唯一几何来源 */
import type {
    CanvasElement, DimensionAxis, DimensionBinding, DimensionCap, DimensionKind,
    DimensionSpec, DimensionTextPos, DimensionUnit, Point
} from './types';

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const finite = (v: unknown, d: number): number => {
    if (v === '' || v === null || v === undefined) return d;
    const n = Number(v);
    return Number.isFinite(n) ? n : d;
};
const round3 = (v: number): number => Math.round(v * 1000) / 1000;
const HEX_RE = /^#[0-9a-fA-F]{6}$/;
const UNITS: DimensionUnit[] = ['px', 'mm', 'cm', 'm', 'in', 'pt'];
const KINDS: DimensionKind[] = ['linear', 'aligned', 'angle', 'radius', 'diameter', 'leader'];
const AXES: DimensionAxis[] = ['auto', 'h', 'v'];
const CAPS: DimensionCap[] = ['arrow', 'arrowOpen', 'tick', 'dot'];
const TEXTPOS: DimensionTextPos[] = ['break', 'above', 'outside'];
const enumOf = <T extends string>(list: T[], v: unknown, d: T): T => (list.includes(v as T) ? (v as T) : d);
const rec = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? v as Record<string, unknown> : {});

export interface DimensionBox { x: number; y: number; w: number; h: number; }
export interface DimensionLine { x1: number; y1: number; x2: number; y2: number; width: number; dash: number[]; }
export interface DimensionArc { cx: number; cy: number; r: number; a0: number; a1: number; width: number; }
export interface DimensionCapMark { x: number; y: number; angle: number; style: DimensionCap; size: number; width: number; }
export interface DimensionText {
    text: string; x: number; y: number; angle: number;
    align: 'left' | 'center' | 'right';
    fontSize: number; fontFamily: string; color: string; w: number; h: number;
}
export interface DimensionLayout {
    lines: DimensionLine[];
    arcs: DimensionArc[];
    caps: DimensionCapMark[];
    texts: DimensionText[];
    marks: DimensionLine[];
    /** 测量值（角度为度，其余为原始像素距离） */
    rawValue: number;
    /** 标注文字中点，用于拖动偏移手柄 */
    handle: Point;
    /** 端点点位（用于控制手柄） */
    points: Point[];
}

export function defaultDimensionSpec(kind: DimensionKind = 'linear'): DimensionSpec {
    return {
        kind, axis: 'auto', pts: [{ x: 0, y: 0 }, { x: 100, y: 0 }], offset: -36,
        bindings: [], unit: 'px', pxPerUnit: 1, scaleRatio: 1, precision: 0,
        showUnit: true, prefix: '', suffix: '', customText: '',
        capStyle: 'arrow', textPos: 'break', extGap: 4, extOvershoot: 6,
        lineWidth: 1.5, color: '#2563eb', fontSize: 14, fontFamily: 'sans-serif',
        centerMark: true
    };
}

const readPoint = (v: unknown): Point => {
    const o = rec(v);
    return { x: finite(o.x, 0), y: finite(o.y, 0) };
};

/** 存档清洗：夹取全部数值、校验枚举并修复绑定数组长度 */
export function makeDimensionSpec(raw: unknown): DimensionSpec {
    const o = rec(raw);
    const spec = defaultDimensionSpec(enumOf(KINDS, o.kind, 'linear'));
    const rawPts = Array.isArray(o.pts) ? o.pts : [];
    const minPts = o.kind === 'angle' || o.kind === 'leader' ? 3 : 2;
    const pts = rawPts.slice(0, minPts === 3 ? 3 : 2).map(readPoint);
    while (pts.length < minPts) pts.push({ x: 0, y: 0 });
    spec.pts = pts;
    spec.axis = enumOf(AXES, o.axis, 'auto');
    spec.offset = clamp(finite(o.offset, spec.offset), -100000, 100000);
    const rawBind = Array.isArray(o.bindings) ? o.bindings : [];
    spec.bindings = pts.map((_, i) => {
        const b = rec(rawBind[i]);
        const elId = typeof b.elId === 'string' && /^[A-Za-z0-9_]{1,120}$/.test(b.elId) ? b.elId : '';
        return elId ? { elId, localX: finite(b.localX, 0), localY: finite(b.localY, 0), ...(b.radius ? { radius: true } : {}) } : null;
    });
    spec.unit = enumOf(UNITS, o.unit, 'px');
    spec.pxPerUnit = clamp(finite(o.pxPerUnit, 1), 0.0001, 1000000);
    spec.scaleRatio = clamp(finite(o.scaleRatio, 1), 0.001, 1000000);
    spec.precision = clamp(Math.round(finite(o.precision, 0)), 0, 3);
    spec.showUnit = o.showUnit === undefined ? true : !!o.showUnit;
    spec.prefix = typeof o.prefix === 'string' ? o.prefix.slice(0, 40) : '';
    spec.suffix = typeof o.suffix === 'string' ? o.suffix.slice(0, 40) : '';
    spec.customText = typeof o.customText === 'string' ? o.customText.slice(0, 2000) : '';
    spec.capStyle = enumOf(CAPS, o.capStyle, 'arrow');
    spec.textPos = enumOf(TEXTPOS, o.textPos, 'break');
    spec.extGap = clamp(finite(o.extGap, 4), 0, 200);
    spec.extOvershoot = clamp(finite(o.extOvershoot, 6), 0, 200);
    spec.lineWidth = clamp(finite(o.lineWidth, 1.5), 0.2, 20);
    spec.color = typeof o.color === 'string' && HEX_RE.test(o.color) ? o.color : '#2563eb';
    spec.fontSize = clamp(finite(o.fontSize, 14), 6, 120);
    spec.fontFamily = typeof o.fontFamily === 'string' && o.fontFamily.length < 200 ? o.fontFamily : 'sans-serif';
    spec.centerMark = o.centerMark === undefined ? true : !!o.centerMark;
    return spec;
}

const UNIT_LABEL: Record<DimensionUnit, string> = { px: 'px', mm: 'mm', cm: 'cm', m: 'm', in: 'in', pt: 'pt' };

/** 单位与图纸比例尺换算：实际值 = 像素距离 / pxPerUnit × scaleRatio */
export function formatDimensionValue(spec: DimensionSpec, pxValue: number): string {
    const isAngle = spec.kind === 'angle';
    const value = isAngle ? pxValue : (Math.abs(pxValue) / spec.pxPerUnit * spec.scaleRatio);
    const num = value.toFixed(spec.precision);
    let prefix = spec.prefix;
    if (spec.kind === 'radius' && !/R\s*$/i.test(prefix)) prefix = 'R' + prefix;
    if (spec.kind === 'diameter' && !/Ø|⌀|Φ/i.test(prefix)) prefix = 'Ø' + prefix;
    let suffix = spec.suffix;
    if (isAngle && !suffix.includes('°')) suffix += '°';
    else if (!isAngle && spec.showUnit && spec.unit !== 'px' && !suffix.trim()) suffix += ' ' + UNIT_LABEL[spec.unit];
    else if (!isAngle && spec.showUnit && spec.unit === 'px' && !suffix.trim()) suffix += ' px';
    const auto = `${prefix}${num}${suffix}`;
    if (spec.customText) return spec.customText.includes('{val}') ? spec.customText.replace(/\{val\}/g, auto) : spec.customText;
    return auto;
}

/** 防倒立角度：旋转角落入 (90°, 270°] 时加 180° 并保持文字朝上 */
export function uprightAngle(deg: number): number {
    let a = ((deg + 180) % 360 + 360) % 360 - 180;
    if (a > 90) a -= 180;
    if (a <= -90) a += 180;
    return round3(a);
}

/** 纯启发式文字宽高估算（四端共用，保证居中打断尺寸线完全一致） */
export function estimateTextSize(text: string, fontSize: number, fontFamily = ''): { w: number; h: number } {
    const lines = String(text || '').split('\n');
    const mono = /mono/i.test(fontFamily);
    let maxW = 0;
    for (const line of lines) {
        let w = 0;
        for (const ch of line) {
            const code = ch.codePointAt(0) || 0;
            if (code >= 0x2e80) w += fontSize * 1.0;
            else if (ch === ' ') w += fontSize * 0.32;
            else if (mono) w += fontSize * 0.6;
            else if (/[ilI.,:;|'!]/.test(ch)) w += fontSize * 0.3;
            else if (/[MW@Ø⌀]/.test(ch)) w += fontSize * 0.86;
            else if (/[0-9]/.test(ch)) w += fontSize * 0.58;
            else w += fontSize * 0.56;
        }
        maxW = Math.max(maxW, w);
    }
    return { w: maxW, h: lines.length * fontSize * 1.25 };
}

const addLine = (out: DimensionLine[], x1: number, y1: number, x2: number, y2: number, width: number, dash: number[] = []): void => {
    if (Math.hypot(x2 - x1, y2 - y1) < 0.01) return;
    out.push({ x1, y1, x2, y2, width, dash });
};
const dist = (a: Point, b: Point): number => Math.hypot(b.x - a.x, b.y - a.y);
const add = (a: Point, b: Point): Point => ({ x: a.x + b.x, y: a.y + b.y });
const sub = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y });
const mul = (a: Point, k: number): Point => ({ x: a.x * k, y: a.y * k });
const norm = (a: Point): Point => { const l = Math.hypot(a.x, a.y) || 1; return { x: a.x / l, y: a.y / l }; };
const perp = (a: Point): Point => ({ x: -a.y, y: a.x });

/** 纯几何：目标元素局部坐标 → 世界坐标（含旋转 / 倾斜 / 镜像 / 枢轴） */
export function bindingWorldPoint(binding: DimensionBinding, el: CanvasElement): Point {
    let lx = binding.localX * el.w, ly = binding.localY * (el.type === 'line' ? (el.line?.width || 4) : el.h);
    const h = el.type === 'line' ? (el.line?.width || 4) : el.h;
    if (el.flipX) lx = el.w - lx;
    if (el.flipY) ly = h - ly;
    const rad = el.rotation * Math.PI / 180;
    const cos = Math.cos(rad), sin = Math.sin(rad);
    const kx = Math.tan(clamp(el.skewX || 0, -85, 85) * Math.PI / 180);
    const ky = Math.tan(clamp(el.skewY || 0, -85, 85) * Math.PI / 180);
    const px = el.pivotX * el.w, py = el.pivotY * h;
    const dx = lx - px, dy = ly - py;
    const sx = dx + kx * dy, sy = dy + ky * dx;
    return { x: el.x + px + sx * cos - sy * sin, y: el.y + py + sx * sin + sy * cos };
}

/** 世界坐标 → 目标元素局部坐标（用于生成绑定） */
export function worldToBindingLocal(world: Point, el: CanvasElement): { localX: number; localY: number } {
    const h = el.type === 'line' ? (el.line?.width || 4) : el.h;
    const rad = el.rotation * Math.PI / 180, cos = Math.cos(rad), sin = Math.sin(rad);
    const kx = Math.tan(clamp(el.skewX || 0, -85, 85) * Math.PI / 180);
    const ky = Math.tan(clamp(el.skewY || 0, -85, 85) * Math.PI / 180);
    const px = el.pivotX * el.w, py = el.pivotY * h;
    const dx = world.x - el.x - px, dy = world.y - el.y - py;
    const rx = dx * cos + dy * sin, ry = -dx * sin + dy * cos;
    const det = 1 - kx * ky;
    let lx = px + rx, ly = py + ry;
    if (Math.abs(det) >= 1e-6) { lx = px + (rx - kx * ry) / det; ly = py + (ry - ky * rx) / det; }
    return {
        localX: (el.flipX ? el.w - lx : lx) / Math.max(1e-6, el.w),
        localY: (el.flipY ? h - ly : ly) / Math.max(1e-6, h)
    };
}

/** 关联标注跟随：目标拖动 / 缩放 / 旋转后重算点位与紧贴外框 */
export function syncBoundDimensions(elements: readonly CanvasElement[], onUpdate?: (el: CanvasElement) => void): number {
    const byId = new Map(elements.map(e => [e.id, e]));
    let changed = 0;
    for (const el of elements) {
        if (el.type !== 'dimension' || !el.dimension?.bindings?.length) continue;
        const d = el.dimension;
        const bindings = d.bindings;
        if (!bindings?.length) continue;
        let dirty = false;
        bindings.forEach((b, i) => {
            if (!b || !d.pts[i]) return;
            const target = byId.get(b.elId);
            if (!target) return;
            const p = bindingWorldPoint(b, target);
            if (Math.hypot(p.x - d.pts[i].x, p.y - d.pts[i].y) > 1e-4) {
                d.pts[i] = p;
                dirty = true;
            }
        });
        if (dirty) {
            const box = fitDimensionBox(el.dimension);
            el.x = box.x; el.y = box.y; el.w = box.w; el.h = box.h;
            onUpdate?.(el);
            changed++;
        }
    }
    return changed;
}

/** 删除元素时清理悬挂绑定（返回清理数量） */
export function sanitizeDimensionBindings(elements: readonly CanvasElement[]): number {
    const ids = new Set(elements.map(e => e.id));
    let n = 0;
    for (const el of elements) {
        if (el.type !== 'dimension' || !el.dimension?.bindings) continue;
        el.dimension.bindings = el.dimension.bindings.map(b => {
            if (b && !ids.has(b.elId)) { n++; return null; }
            return b;
        });
    }
    return n;
}

/** 核心布局：输出全部线段、弧、端符、文字（尺寸线在 break 模式下精确打断，绝不用底色遮盖） */
export function computeDimensionLayout(spec: DimensionSpec): DimensionLayout {
    const out: DimensionLayout = {
        lines: [], arcs: [], caps: [], texts: [], marks: [], rawValue: 0,
        handle: { x: 0, y: 0 }, points: spec.pts.slice()
    };
    const lw = spec.lineWidth;
    const capSize = clamp(spec.fontSize * 0.8, 7, 18);
    const sign = spec.offset < 0 ? -1 : 1;
    const off = spec.offset;
    const valueText = (v: number): string => formatDimensionValue(spec, v);
    const addText = (text: string, x: number, y: number, angleDeg: number, align: DimensionText['align'] = 'center'): void => {
        const sz = estimateTextSize(text, spec.fontSize, spec.fontFamily);
        out.texts.push({
            text, x, y, angle: uprightAngle(angleDeg), align,
            fontSize: spec.fontSize, fontFamily: spec.fontFamily, color: spec.color,
            w: sz.w, h: sz.h
        });
    };
    const addExtLines = (p1: Point, p2: Point, n: Point): void => {
        if (Math.abs(off) < 0.01) return;
        const s = sign;
        const d1 = add(p1, mul(n, s * spec.extGap));
        const d2 = add(add(p1, mul(n, off)), mul(n, s * spec.extOvershoot));
        const d3 = add(p2, mul(n, s * spec.extGap));
        const d4 = add(add(p2, mul(n, off)), mul(n, s * spec.extOvershoot));
        addLine(out.lines, d1.x, d1.y, d2.x, d2.y, lw * 0.7);
        addLine(out.lines, d3.x, d3.y, d4.x, d4.y, lw * 0.7);
    };
    const addLinearLike = (p1: Point, p2: Point): void => {
        const raw = sub(p2, p1);
        const u = norm(raw);
        const n = perp(u);
        const q1 = add(p1, mul(n, off));
        const q2 = add(p2, mul(n, off));
        const length = dist(q1, q2);
        const deg = Math.atan2(raw.y, raw.x) * 180 / Math.PI;
        const text = valueText(length);
        const tsz = estimateTextSize(text, spec.fontSize, spec.fontFamily);
        addExtLines(p1, p2, n);
        const needOutside = length < capSize * 2 + tsz.w + 14;
        if (spec.textPos === 'break' && !needOutside && length > tsz.w + 12) {
            const mid = mul(add(q1, q2), 0.5);
            const half = tsz.w / 2 + 6;
            const a = add(q1, mul(u, Math.max(0, length / 2 - half)));
            const b = add(q2, mul(u, -Math.max(0, length / 2 - half)));
            addLine(out.lines, q1.x, q1.y, a.x, a.y, lw);
            addLine(out.lines, b.x, b.y, q2.x, q2.y, lw);
            addText(text, mid.x, mid.y - spec.fontSize * 0.32, deg);
            out.handle = mid;
        } else {
            addLine(out.lines, q1.x, q1.y, q2.x, q2.y, lw);
            let pos: Point;
            let align: DimensionText['align'] = 'center';
            if (spec.textPos === 'outside' || needOutside) {
                pos = add(q2, mul(u, tsz.w / 2 + capSize + 8));
                align = 'center';
            } else {
                pos = add(mul(add(q1, q2), 0.5), mul(n, sign * spec.fontSize * 0.95));
            }
            addText(text, pos.x, pos.y - spec.fontSize * 0.32, deg, align);
            out.handle = mul(add(q1, q2), 0.5);
        }
        // 端符：窄距外翻，箭头朝内指向测量线端点
        const a1 = needOutside ? deg : deg + 180;
        const a2 = needOutside ? deg + 180 : deg;
        out.caps.push({ x: q1.x, y: q1.y, angle: a1, style: spec.capStyle, size: capSize, width: lw });
        out.caps.push({ x: q2.x, y: q2.y, angle: a2, style: spec.capStyle, size: capSize, width: lw });
        out.rawValue = length;
    };

    switch (spec.kind) {
        case 'linear': {
            const [p1, p2] = spec.pts;
            const axis = spec.axis === 'auto'
                ? (Math.abs(p2.x - p1.x) >= Math.abs(p2.y - p1.y) ? 'h' : 'v')
                : spec.axis;
            const q1 = axis === 'h' ? { x: p1.x, y: p1.y } : p1;
            const q2 = axis === 'h' ? { x: p2.x, y: p1.y } : { x: p1.x, y: p2.y };
            addLinearLike(q1, q2);
            break;
        }
        case 'aligned':
            addLinearLike(spec.pts[0], spec.pts[1]);
            break;
        case 'angle': {
            const [v, p1, p2] = spec.pts;
            let a1 = Math.atan2(p1.y - v.y, p1.x - v.x);
            let a2 = Math.atan2(p2.y - v.y, p2.x - v.x);
            let delta = ((a2 - a1 + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
            if (delta < 0) { [a1, a2] = [a2, a1]; delta = -delta; }
            const r = clamp(Math.abs(off) > 10 ? Math.abs(off) : dist(v, p1) * 0.45, 18, 100000);
            const d1 = { x: Math.cos(a1), y: Math.sin(a1) };
            const d2 = { x: Math.cos(a1 + delta), y: Math.sin(a1 + delta) };
            addLine(out.lines, v.x, v.y, v.x + d1.x * (r + spec.extOvershoot), v.y + d1.y * (r + spec.extOvershoot), lw * 0.7);
            addLine(out.lines, v.x, v.y, v.x + d2.x * (r + spec.extOvershoot), v.y + d2.y * (r + spec.extOvershoot), lw * 0.7);
            out.arcs.push({ cx: v.x, cy: v.y, r, a0: a1, a1: a1 + delta, width: lw });
            const mid = a1 + delta / 2;
            const tp = { x: v.x + Math.cos(mid) * (r + spec.fontSize * 1.25), y: v.y + Math.sin(mid) * (r + spec.fontSize * 1.25) };
            out.rawValue = delta * 180 / Math.PI;
            const text = valueText(out.rawValue);
            addText(text, tp.x, tp.y - spec.fontSize * 0.32, 0);
            out.handle = tp;
            out.caps.push({
                x: v.x + d1.x * r, y: v.y + d1.y * r,
                angle: (a1 + delta / 2) * 180 / Math.PI, style: spec.capStyle === 'dot' ? 'dot' : 'tick', size: capSize * 0.7, width: lw
            });
            break;
        }
        case 'radius':
        case 'diameter': {
            const [c, b] = spec.pts;
            const r = dist(c, b);
            const u = norm(sub(b, c));
            const deg = Math.atan2(u.y, u.x) * 180 / Math.PI;
            out.rawValue = spec.kind === 'diameter' ? r * 2 : r;
            const text = valueText(out.rawValue);
            const tsz = estimateTextSize(text, spec.fontSize, spec.fontFamily);
            if (spec.kind === 'radius') {
                const end = add(b, mul(u, spec.offset));
                addLine(out.lines, c.x, c.y, end.x, end.y, lw);
                out.caps.push({ x: b.x, y: b.y, angle: deg + 180, style: spec.capStyle, size: capSize, width: lw });
                const tp = add(end, mul(u, tsz.w / 2 + 6));
                addText(text, tp.x, tp.y - spec.fontSize * 0.9, 0);
                out.handle = end;
            } else {
                const e1 = sub(c, mul(u, r + Math.max(0, spec.offset)));
                const e2 = add(c, mul(u, r + Math.max(0, spec.offset)));
                addLine(out.lines, e1.x, e1.y, e2.x, e2.y, lw);
                out.caps.push({ x: e1.x, y: e1.y, angle: deg, style: spec.capStyle, size: capSize, width: lw });
                out.caps.push({ x: e2.x, y: e2.y, angle: deg + 180, style: spec.capStyle, size: capSize, width: lw });
                const tp = add(e2, mul(u, tsz.w / 2 + 6));
                addText(text, tp.x, tp.y - spec.fontSize * 0.9, 0);
                out.handle = e2;
            }
            if (spec.centerMark) {
                const m = clamp(spec.fontSize * 0.65, 5, 14);
                addLine(out.lines, c.x - m, c.y, c.x + m, c.y, lw * 0.6);
                addLine(out.lines, c.x, c.y - m, c.x, c.y + m, lw * 0.6);
            }
            break;
        }
        case 'leader': {
            const [target, elbow, shoulderEnd] = spec.pts;
            const e = elbow || add(target, { x: 40, y: -40 });
            const s = shoulderEnd || add(e, { x: 60, y: 0 });
            addLine(out.lines, target.x, target.y, e.x, e.y, lw);
            addLine(out.lines, e.x, e.y, s.x, s.y, lw);
            out.caps.push({ x: target.x, y: target.y, angle: Math.atan2(e.y - target.y, e.x - target.x) * 180 / Math.PI + 180, style: spec.capStyle, size: capSize, width: lw });
            const text = spec.customText || valueText(out.rawValue);
            const lines = text.split('\n');
            const rightward = s.x >= e.x;
            lines.forEach((ln, i) => {
                const tsz = estimateTextSize(ln, spec.fontSize, spec.fontFamily);
                addText(ln, s.x + (rightward ? 8 : -8), s.y + spec.fontSize * 0.9 + i * spec.fontSize * 1.25 - spec.fontSize * 0.6,
                    0, rightward ? 'left' : 'right');
                void tsz;
            });
            out.handle = s;
            break;
        }
    }
    return out;
}

/** 精确命中测试：与标注线段 / 弧 / 端符 / 文字相交（本地坐标，已扣除元素原点） */
export function dimensionHit(spec: DimensionSpec, lx: number, ly: number, tol: number, ox = 0, oy = 0): boolean {
    const l = computeDimensionLayout(spec);
    const wx = lx + ox, wy = ly + oy;
    const pointSeg = (px: number, py: number, x1: number, y1: number, x2: number, y2: number): number => {
        const dx = x2 - x1, dy = y2 - y1;
        const len2 = dx * dx + dy * dy;
        const t = len2 > 1e-6 ? clamp(((px - x1) * dx + (py - y1) * dy) / len2, 0, 1) : 0;
        return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
    };
    for (const s of l.lines) if (pointSeg(wx, wy, s.x1, s.y1, s.x2, s.y2) <= tol + s.width / 2) return true;
    for (const a of l.arcs) {
        const r = Math.hypot(wx - a.cx, wy - a.cy);
        let ang = Math.atan2(wy - a.cy, wx - a.cx);
        while (ang < a.a0 - Math.PI) ang += 2 * Math.PI;
        while (ang > a.a1 + Math.PI) ang -= 2 * Math.PI;
        if (Math.abs(r - a.r) <= tol + a.width / 2 && ang >= a.a0 - 0.05 && ang <= a.a1 + 0.05) return true;
    }
    for (const c of l.caps) if (Math.hypot(wx - c.x, wy - c.y) <= tol + c.size) return true;
    for (const t of l.texts) {
        const rad = -t.angle * Math.PI / 180;
        const dx = wx - t.x, dy = wy - t.y;
        const rx = dx * Math.cos(rad) - dy * Math.sin(rad);
        const ry = dx * Math.sin(rad) + dy * Math.cos(rad);
        const cx = t.align === 'left' ? t.w / 2 : t.align === 'right' ? -t.w / 2 : 0;
        if (Math.abs(rx - cx) <= t.w / 2 + tol && Math.abs(ry + t.h / 2) <= t.h / 2 + tol) return true;
    }
    return false;
}

/** 按所有线段、弧、端符与文字外接包络反算元素紧贴的 { x, y, w, h }，保持 rotation = 0 */
export function fitDimensionBox(spec: DimensionSpec): DimensionBox {
    const l = computeDimensionLayout(spec);
    const pad = 4 + spec.lineWidth;
    let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
    const hit = (x: number, y: number): void => {
        left = Math.min(left, x); top = Math.min(top, y);
        right = Math.max(right, x); bottom = Math.max(bottom, y);
    };
    for (const s of l.lines) { hit(s.x1, s.y1); hit(s.x2, s.y2); }
    for (const a of l.arcs) {
        const steps = 24;
        for (let i = 0; i <= steps; i++) {
            const ang = a.a0 + (a.a1 - a.a0) * i / steps;
            hit(a.cx + Math.cos(ang) * a.r, a.cy + Math.sin(ang) * a.r);
        }
    }
    for (const c of l.caps) {
        const s = c.size + c.width * 2;
        hit(c.x - s, c.y - s); hit(c.x + s, c.y + s);
    }
    for (const t of l.texts) {
        const rad = t.angle * Math.PI / 180;
        const hw = t.w / 2, hh = t.h / 2;
        const ox = t.align === 'left' ? hw : t.align === 'right' ? -hw : 0;
        const cx = t.x + ox, cy = t.y;
        const ex = Math.abs(Math.cos(rad)) * hw + Math.abs(Math.sin(rad)) * hh;
        const ey = Math.abs(Math.sin(rad)) * hw + Math.abs(Math.cos(rad)) * hh;
        hit(cx - ex, cy - ey); hit(cx + ex, cy + ey);
    }
    if (!Number.isFinite(left)) {
        const p = spec.pts[0] || { x: 0, y: 0 };
        left = p.x - 10; top = p.y - 10; right = p.x + 10; bottom = p.y + 10;
    }
    const x = left - pad, y = top - pad;
    return { x: round3(x), y: round3(y), w: Math.max(8, round3(right - left + pad * 2)), h: Math.max(8, round3(bottom - top + pad * 2)) };
}
