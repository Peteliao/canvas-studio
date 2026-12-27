/* 高设计感原生矢量模板 · 造型工具箱（纯数据 + 纯函数） */
import type { VectorElementSpec, VectorPalette } from './template-core';

export type El = VectorElementSpec;
export type Extra = Partial<VectorElementSpec>;

export const SANS = '"Noto Sans SC", sans-serif';
export const SERIF = '"Noto Serif SC", serif';
/**
 * Syne Variable 只有 400–800 五个字重，其中 800 是「加宽体」（比 700 宽约 60%）。
 * 写 900 时浏览器会回退到 800，巨型标题会被横向撑开、压到相邻图形上，
 * 预览看起来就像整张海报被拉伸变形 —— 因此 DISPLAY 一律用 700。
 */
export const DISPLAY = '"Syne Variable", "Noto Sans SC", sans-serif';
export const GROTESK = '"Space Grotesk Variable", "Noto Sans SC", sans-serif';
export const PLAYFAIR = '"Playfair Display Variable", "Noto Serif SC", serif';
export const FRAUNCES = '"Fraunces Variable", "Noto Serif SC", serif';
export const KAI = '"LXGW WenKai", "Noto Serif SC", serif';

export function pal(
    id: string, name: string,
    bg: string, surface: string, accent: string, accent2: string,
    ink: string, muted: string, line: string
): VectorPalette {
    return { id, name, bg, surface, accent, accent2, ink, muted, line };
}

export function rect(x: number, y: number, w: number, h: number, fill: string, extra: Extra = {}): El {
    return { type: 'rect', x, y, w, h, fill, ...extra };
}

export function ellipse(x: number, y: number, w: number, h: number, fill: string, extra: Extra = {}): El {
    return { type: 'circle', x, y, w, h, fill, ...extra };
}

export function circle(x: number, y: number, d: number, fill: string, extra: Extra = {}): El {
    return { type: 'circle', x, y, w: d, h: d, fill, ...extra };
}

export function ring(cx: number, cy: number, r: number, stroke: string, sw = 2, extra: Extra = {}): El {
    return {
        type: 'circle', x: cx - r, y: cy - r, w: r * 2, h: r * 2,
        fill: 'none', stroke, strokeWidth: sw, ...extra
    };
}

export function line(x: number, y: number, w: number, color: string, thick = 2, extra: Extra = {}): El {
    return { type: 'line', x, y, w, h: thick, fill: color, lineWidth: thick, ...extra };
}

/** 垂直细线用窄矩形表达，避免旋转线段在边缘出现负坐标 */
export function vline(x: number, y: number, h: number, color: string, thick = 2, extra: Extra = {}): El {
    return { type: 'rect', x, y, w: thick, h, fill: color, ...extra };
}

export function segment(
    x1: number, y1: number, x2: number, y2: number,
    color: string, thick = 2, extra: Extra = {}
): El {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy);
    const cx = (x1 + x2) / 2;
    const cy = (y1 + y2) / 2;
    return {
        type: 'line',
        x: cx - len / 2,
        y: cy - thick / 2,
        w: Math.max(1, len),
        h: thick,
        fill: color,
        lineWidth: thick,
        rotation: Math.atan2(dy, dx) * 180 / Math.PI,
        ...extra
    };
}

export function polyline(points: [number, number][], color: string, thick = 3, extra: Extra = {}): El[] {
    const out: El[] = [];
    for (let i = 1; i < points.length; i++) {
        out.push(segment(points[i - 1][0], points[i - 1][1], points[i][0], points[i][1], color, thick, extra));
    }
    return out;
}

/**
 * 圆环进度弧：0° 在正上方，顺时针为正。
 * 用短旋转线段拼弧，画布与 SVG 预览表现一致。
 */
export function arc(
    cx: number, cy: number, r: number,
    a0: number, a1: number, color: string, thick: number, extra: Extra = {}
): El[] {
    const sweep = a1 - a0;
    if (Math.abs(sweep) < 0.5) return [];
    const parts = Math.max(1, Math.ceil(Math.abs(sweep) / 3));
    const out: El[] = [];
    const len = (2 * Math.PI * r * Math.abs(sweep) / 360 / parts) * 1.2;
    for (let i = 0; i < parts; i++) {
        const mid = a0 + sweep * (i + 0.5) / parts;
        const rad = (mid - 90) * Math.PI / 180;
        const mx = cx + r * Math.cos(rad);
        const my = cy + r * Math.sin(rad);
        out.push({
            type: 'line',
            x: mx - len / 2,
            y: my - thick / 2,
            w: len,
            h: thick,
            fill: color,
            lineWidth: thick,
            rotation: mid,
            ...extra
        });
    }
    return out;
}

/** 自中心向外的放射线（角度按屏幕坐标：0° 向右，90° 向下） */
export function rays(
    cx: number, cy: number, inner: number, outer: number,
    count: number, color: string, thick = 2, extra: Extra = {},
    a0 = -180, a1 = 0
): El[] {
    const out: El[] = [];
    for (let i = 0; i < count; i++) {
        const t = count === 1 ? 0.5 : i / (count - 1);
        const rad = (a0 + (a1 - a0) * t) * Math.PI / 180;
        const x1 = cx + inner * Math.cos(rad);
        const y1 = cy + inner * Math.sin(rad);
        const x2 = cx + outer * Math.cos(rad);
        const y2 = cy + outer * Math.sin(rad);
        out.push(segment(x1, y1, x2, y2, color, thick, extra));
    }
    return out;
}

/** 按轨道环绕排列的椭圆（花瓣 / 叶片 / 花环） */
export function orbit(
    cx: number, cy: number, orbitR: number,
    count: number, w: number, h: number, fill: string,
    extra: Extra = {}, startDeg = 0, rotOffset = 90
): El[] {
    const out: El[] = [];
    for (let i = 0; i < count; i++) {
        const a = startDeg + i * 360 / count;
        const rad = a * Math.PI / 180;
        const ex = cx + orbitR * Math.cos(rad);
        const ey = cy + orbitR * Math.sin(rad);
        out.push({
            type: 'circle',
            x: ex - w / 2,
            y: ey - h / 2,
            w, h,
            fill,
            rotation: a + rotOffset,
            ...extra
        });
    }
    return out;
}

export function text(
    x: number, y: number, w: number, h: number,
    content: string, fontSize: number, fill = 'ink', extra: Extra = {}
): El {
    const lh = extra.lineHeight ?? 1.25;
    const lines = content.split('\n').length;
    const need = Math.ceil(fontSize * lh * lines);
    return {
        type: 'text', x, y, w, h: Math.max(h, need),
        text: content, fontSize, fill, lineHeight: lh, ...extra
    };
}

export function star(
    x: number, y: number, d: number, fill: string,
    points = 5, inner = 40, extra: Extra = {}
): El {
    return { type: 'star', x, y, w: d, h: d, fill, shapeParams: { points, inner }, ...extra };
}

export function diamond(cx: number, cy: number, d: number, fill: string, extra: Extra = {}): El {
    return {
        type: 'rect', x: cx - d / 2, y: cy - d / 2, w: d, h: d,
        fill, rotation: 45, ...extra
    };
}

export function triangle(
    x: number, y: number, w: number, h: number, fill: string,
    apex = 50, extra: Extra = {}
): El {
    return { type: 'triangle', x, y, w, h, fill, shapeParams: { apex }, ...extra };
}

/** 点阵：中心点按 x + c*gap 排布 */
export function dotMatrix(
    x: number, y: number, cols: number, rows: number,
    gapX: number, gapY: number, color: string,
    sizeAt: number | ((c: number, r: number) => number),
    extra: Extra = {}
): El[] {
    const out: El[] = [];
    for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
            const d = typeof sizeAt === 'number' ? sizeAt : sizeAt(c, r);
            if (d <= 0) continue;
            const cx = x + c * gapX;
            const cy = y + r * gapY;
            out.push({ type: 'circle', x: cx - d / 2, y: cy - d / 2, w: d, h: d, fill: color, ...extra });
        }
    }
    return out;
}

/** 波浪点线 */
export function dotWave(
    x0: number, x1: number, y: number,
    amp: number, cycles: number, count: number,
    d: number, fill: string, extra: Extra = {}
): El[] {
    const out: El[] = [];
    for (let i = 0; i < count; i++) {
        const t = count === 1 ? 0 : i / (count - 1);
        const cx = x0 + (x1 - x0) * t;
        const cy = y + Math.sin(t * Math.PI * 2 * cycles) * amp;
        out.push({ type: 'circle', x: cx - d / 2, y: cy - d / 2, w: d, h: d, fill, ...extra });
    }
    return out;
}

/** 刻度尺 */
export function ruler(
    x: number, y: number, length: number, count: number,
    color: string, thick = 2, vertical = false, longEvery = 5
): El[] {
    const out: El[] = [vertical ? vline(x, y, length, color, thick) : line(x, y, length, color, thick)];
    const gap = length / (count - 1);
    for (let i = 0; i < count; i++) {
        const p = i * gap;
        const major = i % longEvery === 0;
        const tickLen = major ? 16 : 8;
        if (vertical) out.push(line(x, y + p, tickLen, color, thick));
        else out.push(vline(x + p, y, tickLen, color, thick));
    }
    return out;
}

/** 水平 / 垂直虚线圆点（票根撕线、引导点） */
export function perforation(
    x: number, y: number, length: number, gap: number,
    d: number, color: string, vertical = false, extra: Extra = {}
): El[] {
    const out: El[] = [];
    for (let p = 0; p <= length; p += gap) {
        const cx = vertical ? x : x + p;
        const cy = vertical ? y + p : y;
        out.push({ type: 'circle', x: cx - d / 2, y: cy - d / 2, w: d, h: d, fill: color, ...extra });
    }
    return out;
}

/** 交错齿孔（胶片边） */
export function sprockets(
    x: number, y: number, count: number, gap: number,
    w: number, h: number, fill: string, extra: Extra = {}
): El[] {
    const out: El[] = [];
    for (let i = 0; i < count; i++) {
        out.push(rect(x, y + i * gap, w, h, fill, { radius: 3, ...extra }));
    }
    return out;
}

/** 条形码（确定性伪随机宽度） */
export function barcode(
    x: number, y: number, w: number, h: number, color: string, seed = 1
): El[] {
    const out: El[] = [];
    const widths = [2, 1, 3, 1, 2, 1, 4, 2, 1, 2, 3, 1, 1, 3, 2, 1];
    let pos = x;
    let i = seed * 7;
    while (pos < x + w - 1) {
        const bw = widths[i % widths.length];
        if (pos + bw > x + w) break;
        out.push(rect(pos, y, bw, h, color));
        pos += bw + widths[(i + 5) % widths.length];
        i++;
    }
    return out;
}

/** 折角 / 裁切标记 */
export function cornerMarks(
    x: number, y: number, w: number, h: number,
    size: number, color: string, thick = 2
): El[] {
    return [
        line(x, y, size, color, thick),
        vline(x, y, size, color, thick),
        line(x + w - size, y, size, color, thick),
        vline(x + w - thick, y, size, color, thick),
        line(x, y + h - thick, size, color, thick),
        vline(x, y + h - size, size, color, thick),
        line(x + w - size, y + h - thick, size, color, thick),
        vline(x + w - thick, y + h - size, size, color, thick)
    ];
}

/** 斜线阴影填充（用于建筑 / 图表底纹） */
export function hatch(
    x: number, y: number, w: number, h: number,
    gap: number, color: string, thick = 1, opacity = 0.5
): El[] {
    const out: El[] = [];
    const steps = Math.ceil((w + h) / gap);
    for (let i = 0; i < steps; i++) {
        const offset = i * gap;
        const x1 = x + Math.max(0, offset - h);
        const y1 = y + Math.min(h, offset);
        const x2 = x + Math.min(w, offset);
        const y2 = y + Math.max(0, offset - w);
        if (x2 - x1 < 4) continue;
        out.push(segment(x1, y1, x2, y2, color, thick, { opacity }));
    }
    return out;
}

/** 水平进度条 */
export function progressBar(
    x: number, y: number, w: number, h: number,
    pct: number, track: string, fill: string, radius?: number
): El[] {
    const r = radius ?? h / 2;
    const fw = Math.max(h, w * Math.max(0, Math.min(1, pct)));
    return [
        rect(x, y, w, h, track, { radius: r }),
        rect(x, y, fw, h, fill, { radius: r })
    ];
}
