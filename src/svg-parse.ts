/* 纯函数 SVG 解析器：将 SVG 字符串解析为可直接转换为 Canvas Studio 原生元素的图元描述
 * 无 DOM 依赖，严格 TypeScript；支持 path（含 A 圆弧转三次贝塞尔）、rect、circle、ellipse、line、polyline/polygon，
 * 支持 g 变换矩阵链、样式继承与 viewBox。渐变 / 文本 / 位图等不支持的元素安全跳过。 */
import type { QrPathNode } from './qr-core';

export interface SvgPathRing { nodes: QrPathNode[]; closed: boolean; }

export interface SvgPrim {
    kind: 'path' | 'rect' | 'circle' | 'ellipse' | 'line';
    fill: string | null;
    stroke: string | null;
    strokeWidth: number;
    fillRule: 'evenodd' | 'nonzero';
    opacity: number;
    /** path：开放/闭合子路径链 */
    rings?: SvgPathRing[];
    rect?: { x: number; y: number; w: number; h: number; rx: number; ry: number };
    circle?: { cx: number; cy: number; rx: number; ry: number };
    line?: { x1: number; y1: number; x2: number; y2: number };
}

export interface SvgParseResult {
    width: number;
    height: number;
    viewBox: { x: number; y: number; w: number; h: number };
    primitives: SvgPrim[];
    /** 被跳过的元素数量（text/image/滤镜等） */
    skipped: number;
}

type Mat = [number, number, number, number, number, number];
const IDENTITY: Mat = [1, 0, 0, 1, 0, 0];

const matMul = (m: Mat, n: Mat): Mat => [
    m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]
];

const applyMat = (m: Mat, x: number, y: number): [number, number] => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

function parseTransform(s: string): Mat {
    if (!s) return IDENTITY;
    let out: Mat = IDENTITY;
    const re = /([a-zA-Z]+)\s*\(([^)]*)\)/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(s))) {
        const nums = (m[2].match(/[-+]?(?:\d*\.\d+|\d+\.?\d*)(?:e[-+]?\d+)?/gi) || []).map(Number);
        const name = m[1].toLowerCase();
        let t: Mat = IDENTITY;
        if (name === 'translate') t = [1, 0, 0, 1, nums[0] || 0, nums[1] || 0];
        else if (name === 'scale') t = [nums[0] ?? 1, 0, 0, nums[1] ?? nums[0] ?? 1, 0, 0];
        else if (name === 'rotate') {
            const deg = nums[0] || 0, rad = deg * Math.PI / 180, c = Math.cos(rad), sn = Math.sin(rad);
            t = [c, sn, -sn, c, 0, 0];
            if (nums.length >= 3) {
                const cx = nums[1], cy = nums[2];
                t = matMul(matMul([1, 0, 0, 1, cx, cy], t), [1, 0, 0, 1, -cx, -cy]);
            }
        } else if (name === 'skewx') t = [1, 0, Math.tan((nums[0] || 0) * Math.PI / 180), 1, 0, 0];
        else if (name === 'skewy') t = [1, Math.tan((nums[0] || 0) * Math.PI / 180), 0, 1, 0, 0];
        else if (name === 'matrix' && nums.length >= 6) t = [nums[0], nums[1], nums[2], nums[3], nums[4], nums[5]];
        out = matMul(out, t);
    }
    return out;
}

interface Style {
    fill: string | null;
    stroke: string | null;
    strokeWidth: number;
    fillRule: 'evenodd' | 'nonzero';
    opacity: number;
}

const DEFAULT_STYLE: Style = { fill: '#000000', stroke: null, strokeWidth: 1, fillRule: 'nonzero', opacity: 1 };

function normalizeColor(raw: string | undefined, fallback: string | null, gradients: Map<string, string>): string | null {
    if (raw === undefined) return fallback;
    const v = raw.trim();
    if (!v || v === 'none' || v === 'transparent') return null;
    const url = v.match(/^url\(\s*#([^)\s]+)\s*\)/i);
    if (url) return gradients.get(url[1].toLowerCase()) || fallback;
    if (/^#[0-9a-f]{3,8}$/i.test(v)) {
        if (v.length === 4) return '#' + v.slice(1).split('').map(c => c + c).join('');
        return v.slice(0, 7).toLowerCase();
    }
    return v.toLowerCase();
}

function parseStyle(attrs: Record<string, string>, base: Style, gradients: Map<string, string>): Style {
    return {
        fill: normalizeColor(attrs.fill, base.fill, gradients),
        stroke: normalizeColor(attrs.stroke, base.stroke, gradients),
        strokeWidth: attrs['stroke-width'] !== undefined ? Math.max(0, Number(attrs['stroke-width']) || 0) : base.strokeWidth,
        fillRule: attrs['fill-rule'] === 'evenodd' ? 'evenodd' : attrs['fill-rule'] ? 'nonzero' : base.fillRule,
        opacity: attrs.opacity !== undefined ? Math.max(0, Math.min(1, Number(attrs.opacity) || 0)) : base.opacity
    };
}

/** 解析路径 d 字符串为子路径节点链（绝对坐标，控制柄已就绪，未应用变换） */
export function parsePathData(d: string): SvgPathRing[] {
    const tokens = d.match(/[MmLlHhVvCcSsQqTtAaZz]|[-+]?(?:\d*\.\d+|\d+\.?\d*)(?:e[-+]?\d+)?/gi) || [];
    const rings: SvgPathRing[] = [];
    let ring: SvgPathRing | null = null;
    let cx = 0, cy = 0, sx = 0, sy = 0;
    let lastCtrlX = 0, lastCtrlY = 0, lastCmd = '';
    let i = 0;
    const num = (): number => Number(tokens[i++]);
    const isCmd = (t: string): boolean => /^[MmLlHhVvCcSsQqTtAaZz]$/.test(t);
    const node = (x: number, y: number): QrPathNode => ({ x, y, ix: x, iy: y, ox: x, oy: y });
    const ensureRing = (x: number, y: number): SvgPathRing => {
        if (!ring) { ring = { nodes: [node(x, y)], closed: false }; rings.push(ring); }
        return ring;
    };
    const lastNode = (): QrPathNode | null => ring && ring.nodes.length ? ring.nodes[ring.nodes.length - 1] : null;

    while (i < tokens.length) {
        let cmd = isCmd(tokens[i]) ? tokens[i++] : lastCmd;
        if (!cmd) break;
        const rel = cmd === cmd.toLowerCase();
        const up = cmd.toUpperCase();
        if (up === 'Z') {
            if (ring) { ring.closed = true; ring = null; }
            cx = sx; cy = sy;
            lastCmd = cmd;
            continue;
        }
        if (up === 'M') {
            const x = num(), y = num();
            const px = rel ? cx + x : x, py = rel ? cy + y : y;
            ring = { nodes: [node(px, py)], closed: false };
            rings.push(ring);
            cx = px; cy = py; sx = px; sy = py;
            cmd = rel ? 'l' : 'L'; // 后续坐标对按隐式 L 处理
            lastCmd = 'M';
            // 隐式 L 分支在本轮继续消费剩余坐标
            lastCtrlX = cx; lastCtrlY = cy;
            while (i < tokens.length && !isCmd(tokens[i])) {
                const lx = num(), ly = num(), ax = rel ? cx + lx : lx, ay = rel ? cy + ly : ly;
                const prev = lastNode()!;
                prev.ox = cx; prev.oy = cy;
                ring.nodes.push(node(ax, ay));
                cx = ax; cy = ay;
            }
            continue;
        }
        if (up === 'L' || up === 'H' || up === 'V') {
            const count = up === 'L' ? 2 : 1;
            while (i + count <= tokens.length && !isCmd(tokens[i])) {
                const nx = up === 'L' ? (rel ? cx + num() : num()) : up === 'H' ? (rel ? cx + num() : num()) : cx;
                const ny = up === 'L' ? (rel ? cy + num() : num()) : up === 'V' ? (rel ? cy + num() : num()) : cy;
                const cur = ensureRing(cx, cy);
                const prev = lastNode()!;
                prev.ox = cx; prev.oy = cy;
                cur.nodes.push(node(nx, ny));
                cx = nx; cy = ny;
                lastCtrlX = cx; lastCtrlY = cy;
            }
            lastCmd = cmd;
            continue;
        }
        if (up === 'C' || up === 'S') {
            while (i + (up === 'C' ? 6 : 4) <= tokens.length && !isCmd(tokens[i])) {
                let c1x: number, c1y: number;
                if (up === 'C') {
                    const x1 = num(), y1 = num();
                    c1x = rel ? cx + x1 : x1; c1y = rel ? cy + y1 : y1;
                } else {
                    // 反射上一段第二控制柄关于当前点（已是绝对坐标，不再叠加 rel 偏移）
                    c1x = 2 * cx - lastCtrlX; c1y = 2 * cy - lastCtrlY;
                }
                const x2 = num(), y2 = num(), x = num(), y = num();
                const c2x = rel ? cx + x2 : x2, c2y = rel ? cy + y2 : y2;
                const ex = rel ? cx + x : x, ey = rel ? cy + y : y;
                const cur = ensureRing(cx, cy);
                const prev = lastNode()!;
                prev.ox = c1x; prev.oy = c1y;
                cur.nodes.push({ x: ex, y: ey, ix: c2x, iy: c2y, ox: ex, oy: ey });
                cx = ex; cy = ey; lastCtrlX = c2x; lastCtrlY = c2y;
            }
            lastCmd = cmd;
            continue;
        }
        if (up === 'Q' || up === 'T') {
            while (i + (up === 'Q' ? 4 : 2) <= tokens.length && !isCmd(tokens[i])) {
                let cqx: number, cqy: number;
                if (up === 'Q') {
                    const qx = num(), qy = num();
                    cqx = rel ? cx + qx : qx; cqy = rel ? cy + qy : qy;
                } else {
                    cqx = 2 * cx - lastCtrlX; cqy = 2 * cy - lastCtrlY;
                }
                const x = num(), y = num();
                const ex = rel ? cx + x : x, ey = rel ? cy + y : y;
                const c1x = cx + (2 / 3) * (cqx - cx), c1y = cy + (2 / 3) * (cqy - cy);
                const c2x = ex + (2 / 3) * (cqx - ex), c2y = ey + (2 / 3) * (cqy - ey);
                const cur = ensureRing(cx, cy);
                const prev = lastNode()!;
                prev.ox = c1x; prev.oy = c1y;
                cur.nodes.push({ x: ex, y: ey, ix: c2x, iy: c2y, ox: ex, oy: ey });
                cx = ex; cy = ey; lastCtrlX = cqx; lastCtrlY = cqy;
            }
            lastCmd = cmd;
            continue;
        }
        if (up === 'A') {
            while (i + 7 <= tokens.length && !isCmd(tokens[i])) {
                const rx = Math.abs(num()), ry = Math.abs(num()), rot = num() * Math.PI / 180;
                const large = num() ? 1 : 0, sweep = num() ? 1 : 0;
                const x = num(), y = num();
                const ex = rel ? cx + x : x, ey = rel ? cy + y : y;
                const arcNodes = svgArcToCubic(cx, cy, rx, ry, rot, large, sweep, ex, ey);
                if (arcNodes.length) {
                    const cur = ensureRing(cx, cy);
                    const prev = lastNode()!;
                    prev.ox = arcNodes[0].ox ?? arcNodes[0].x;
                    prev.oy = arcNodes[0].oy ?? arcNodes[0].y;
                    // 首段起点控制柄已写入 prev；后续节点含入柄与出柄
                    for (let k = 1; k < arcNodes.length; k++) {
                        const nd = arcNodes[k];
                        if (k === arcNodes.length - 1) {
                            cur.nodes.push({ x: nd.x, y: nd.y, ix: nd.ix ?? nd.x, iy: nd.iy ?? nd.y, ox: nd.x, oy: nd.y });
                        } else {
                            cur.nodes.push(nd);
                        }
                    }
                }
                cx = ex; cy = ey;
                lastCtrlX = cx; lastCtrlY = cy;
            }
            lastCmd = cmd;
            continue;
        }
        break;
    }
    return rings.filter(r => r.nodes.length >= 2);
}

/** SVG 椭圆弧 A 命令 endpoint→center 参数化 + 每段 ≤90° 的 κ 三次贝塞尔拟合 */
export function svgArcToCubic(
    x0: number, y0: number, rx: number, ry: number, rot: number,
    large: number, sweep: number, x1: number, y1: number
): QrPathNode[] {
    if (rx < 1e-7 || ry < 1e-7 || (x0 === x1 && y0 === y1)) return [{ x: x1, y: y1, ix: x1, iy: y1, ox: x1, oy: y1 }];
    const cos = Math.cos(rot), sin = Math.sin(rot);
    const dx = (x0 - x1) / 2, dy = (y0 - y1) / 2;
    const xp = cos * dx + sin * dy, yp = -sin * dx + cos * dy;
    const lam = xp * xp / (rx * rx) + yp * yp / (ry * ry);
    const scale = lam > 1 ? Math.sqrt(lam) : 1;
    const arx = rx * scale, ary = ry * scale;
    const sign = large === sweep ? -1 : 1;
    const num = arx * arx * yp * yp + ary * ary * xp * xp;
    const k = sign * Math.sqrt(Math.max(0, (arx * arx * ary * ary - arx * arx * yp * yp - ary * ary * xp * xp) / (num || 1)));
    const cxp = k * arx * yp / ary, cyp = -k * ary * xp / arx;
    const cx = cos * cxp - sin * cyp + (x0 + x1) / 2;
    const cy = sin * cxp + cos * cyp + (y0 + y1) / 2;
    const angle = (ux: number, uy: number, vx: number, vy: number): number => Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
    let a0 = angle(1, 0, (xp - cxp) / arx, (yp - cyp) / ary);
    let da = angle((xp - cxp) / arx, (yp - cyp) / ary, (-xp - cxp) / arx, (-yp - cyp) / ary);
    if (!sweep && da > 0) da -= Math.PI * 2;
    if (sweep && da < 0) da += Math.PI * 2;
    const segs = Math.max(1, Math.ceil(Math.abs(da) / (Math.PI / 2) - 1e-9));
    const step = da / segs;
    const kappa = (4 / 3) * Math.tan(step / 4);
    const out: QrPathNode[] = [];
    for (let s = 0; s <= segs; s++) {
        const a = a0 + step * s;
        const ca = Math.cos(a), sa = Math.sin(a);
        const ex = cx + arx * cos * ca - ary * sin * sa;
        const ey = cy + arx * sin * ca + ary * cos * sa;
        // 参数角增大方向的切线 E'(a) = (-arx*cos*sin(a) - ary*sin*cos(a), -arx*sin*sin(a) + ary*cos*cos(a))
        const tx = -(arx * cos * sa + ary * sin * ca), ty = ary * cos * ca - arx * sin * sa;
        // 控制柄偏移 = κ · E'(a)（已含切向量长度，等价于 κ·r·单位切线）
        const ux = kappa * tx, uy = kappa * ty;
        out.push({
            x: ex, y: ey,
            ix: s === 0 ? ex : ex - ux, iy: s === 0 ? ey : ey - uy,
            ox: s === segs ? ex : ex + ux, oy: s === segs ? ey : ey + uy
        });
    }
    return out;
}

const applyMatToRing = (ring: SvgPathRing, m: Mat): SvgPathRing => ({
    closed: ring.closed,
    nodes: ring.nodes.map(n => {
        const [x, y] = applyMat(m, n.x, n.y);
        const [ix, iy] = applyMat(m, n.ix ?? n.x, n.iy ?? n.y);
        const [ox, oy] = applyMat(m, n.ox ?? n.x, n.oy ?? n.y);
        return { x, y, ix, iy, ox, oy };
    })
});

/** 解码 data:image/svg+xml 数据为 SVG 文本（base64 与 URL 编码均支持） */
export function decodeSvgDataUrl(url: string): string | null {
    if (!/^data:image\/svg\+xml[;,]/i.test(url)) return null;
    const comma = url.indexOf(',');
    if (comma < 0) return null;
    const header = url.slice(0, comma), body = url.slice(comma + 1);
    try {
        if (/;base64$/i.test(header)) {
            const bin = atob(body);
            const bytes = Uint8Array.from(bin, ch => ch.charCodeAt(0));
            return new TextDecoder().decode(bytes);
        }
        return decodeURIComponent(body);
    } catch { return null; }
}

const SKIP_TAGS = new Set(['defs', 'clippath', 'mask', 'marker', 'pattern', 'symbol', 'metadata', 'title', 'desc', 'style', 'script', 'filter', 'text', 'tspan', 'image', 'use', 'foreignobject']);

/** 解析完整 SVG 文本为原生图元描述 */
export function parseSvgMarkup(svg: string): SvgParseResult {
    const clean = svg.replace(/<\?[\s\S]*?\?>/g, '').replace(/<!DOCTYPE[\s\S]*?>/gi, '').replace(/<!--[\s\S]*?-->/g, '');
    const tagRe = /<\s*(\/?)\s*([A-Za-z][\w:.-]*)([^>]*?)(\/?)>/g;
    const attrRe = /([A-Za-z_:][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
    const readAttrs = (raw: string): Record<string, string> => {
        const attrs: Record<string, string> = {};
        let m: RegExpExecArray | null;
        while ((m = attrRe.exec(raw))) attrs[m[1].toLowerCase()] = m[2] !== undefined ? m[2] : (m[3] || '');
        return attrs;
    };
    const gradients = new Map<string, string>();
    const primitives: SvgPrim[] = [];
    let width = 0, height = 0;
    let viewBox = { x: 0, y: 0, w: 0, h: 0 };
    let skipped = 0;

    // 第一遍：收集渐变首色标 + 根画布尺寸
    let tag: RegExpExecArray | null;
    while ((tag = tagRe.exec(clean))) {
        const name = tag[2].toLowerCase();
        const attrs = readAttrs(tag[3]);
        if (name === 'svg' && !tag[1]) {
            width = Number(attrs.width) || 0;
            height = Number(attrs.height) || 0;
            if (attrs.viewbox) {
                const vb = (attrs.viewbox.match(/[-+]?(?:\d*\.\d+|\d+\.?\d*)(?:e[-+]?\d+)?/gi) || []).map(Number);
                if (vb.length >= 4) viewBox = { x: vb[0], y: vb[1], w: vb[2], h: vb[3] };
            }
        }
        if ((name === 'lineargradient' || name === 'radialgradient') && attrs.id) {
            const seg = clean.slice(tag.index);
            const firstStop = seg.match(/<stop\b[^>]*>/i);
            if (firstStop) {
                const sa = readAttrs(firstStop[0].slice(6, -1));
                gradients.set(attrs.id.toLowerCase(), sa['stop-color'] ? sa['stop-color'].toLowerCase() : '#cccccc');
            }
        }
    }

    // 第二遍：按 transform 栈与样式继承收集图元
    tagRe.lastIndex = 0;
    const stack: { mat: Mat; style: Style; skip: boolean }[] = [{ mat: IDENTITY, style: DEFAULT_STYLE, skip: false }];
    while ((tag = tagRe.exec(clean))) {
        const closing = !!tag[1], name = tag[2].toLowerCase(), attrs = readAttrs(tag[3]), selfClose = !!tag[4];
        if (closing) {
            if (stack.length > 1) stack.pop();
            continue;
        }
        const parent = stack[stack.length - 1];
        const mat = matMul(parent.mat, parseTransform(attrs.transform || ''));
        const style = parseStyle(attrs, parent.style, gradients);
        const skip = parent.skip || SKIP_TAGS.has(name);
        if (skip) {
            if (SKIP_TAGS.has(name)) skipped++;
            if (!selfClose) stack.push({ mat, style, skip: true });
            continue;
        }
        if (name === 'path' && attrs.d) {
            const rings = parsePathData(attrs.d).map(r => applyMatToRing(r, mat));
            if (rings.length) {
                primitives.push({ kind: 'path', fill: style.fill, stroke: style.stroke, strokeWidth: style.strokeWidth, fillRule: style.fillRule, opacity: style.opacity, rings });
            }
        } else if (name === 'rect') {
            const x = Number(attrs.x) || 0, y = Number(attrs.y) || 0, w = Number(attrs.width) || 0, h = Number(attrs.height) || 0;
            if (w > 0 && h > 0) {
                const rx = Math.min(w / 2, h / 2, Number(attrs.rx ?? attrs.ry) || 0);
                const ry = Math.min(w / 2, h / 2, Number(attrs.ry ?? attrs.rx) || 0);
                const corners = [[x, y], [x + w, y], [x + w, y + h], [x, y + h]].map(([px, py]) => applyMat(mat, px, py));
                const scaleX = Math.hypot(mat[0], mat[1]), scaleY = Math.hypot(mat[2], mat[3]);
                const rotated = Math.abs(mat[1]) > 1e-6 || Math.abs(mat[2]) > 1e-6;
                if (rotated || (rx < 1e-6 && ry < 1e-6)) {
                    // 含旋转或直角矩形：用精确变换后的路径保真（避免包围盒丢失旋转角）
                    const nodes = corners.map(([px, py]) => ({ x: px, y: py, ix: px, iy: py, ox: px, oy: py }));
                    primitives.push({
                        kind: 'path', fill: style.fill, stroke: style.stroke, strokeWidth: style.strokeWidth * Math.max(scaleX, scaleY),
                        fillRule: style.fillRule, opacity: style.opacity, rings: [{ nodes, closed: true }]
                    });
                } else {
                    const minX = Math.min(...corners.map(p => p[0])), minY = Math.min(...corners.map(p => p[1]));
                    const maxX = Math.max(...corners.map(p => p[0])), maxY = Math.max(...corners.map(p => p[1]));
                    primitives.push({
                        kind: 'rect', fill: style.fill, stroke: style.stroke, strokeWidth: style.strokeWidth * Math.max(scaleX, scaleY),
                        fillRule: style.fillRule, opacity: style.opacity,
                        rect: { x: minX, y: minY, w: maxX - minX, h: maxY - minY, rx: rx * scaleX, ry: ry * scaleY }
                    });
                }
            }
        } else if (name === 'circle' || name === 'ellipse') {
            const cx = Number(attrs.cx) || 0, cy = Number(attrs.cy) || 0;
            const r = name === 'circle' ? (Number(attrs.r) || 0) : 0;
            const rx = name === 'circle' ? r : (Number(attrs.rx) || 0);
            const ry = name === 'circle' ? r : (Number(attrs.ry) || 0);
            if (rx > 0 && ry > 0) {
                const [mcx, mcy] = applyMat(mat, cx, cy);
                const scaleX = Math.hypot(mat[0], mat[1]), scaleY = Math.hypot(mat[2], mat[3]);
                const rotated = Math.abs(mat[1]) > 1e-6 || Math.abs(mat[2]) > 1e-6;
                if (rotated) {
                    const nodes: QrPathNode[] = [];
                    for (let s = 0; s < 48; s++) {
                        const a = (s / 48) * Math.PI * 2;
                        const [px, py] = applyMat(mat, cx + rx * Math.cos(a), cy + ry * Math.sin(a));
                        nodes.push({ x: px, y: py, ix: px, iy: py, ox: px, oy: py });
                    }
                    primitives.push({
                        kind: 'path', fill: style.fill, stroke: style.stroke, strokeWidth: style.strokeWidth * Math.max(scaleX, scaleY),
                        fillRule: style.fillRule, opacity: style.opacity, rings: [{ nodes, closed: true }]
                    });
                } else {
                    primitives.push({
                        kind: 'ellipse', fill: style.fill, stroke: style.stroke, strokeWidth: style.strokeWidth * Math.max(scaleX, scaleY),
                        fillRule: style.fillRule, opacity: style.opacity,
                        circle: { cx: mcx, cy: mcy, rx: rx * scaleX, ry: ry * scaleY }
                    });
                }
            }
        } else if (name === 'line') {
            const [x1, y1] = applyMat(mat, Number(attrs.x1) || 0, Number(attrs.y1) || 0);
            const [x2, y2] = applyMat(mat, Number(attrs.x2) || 0, Number(attrs.y2) || 0);
            primitives.push({ kind: 'line', fill: null, stroke: style.stroke || style.fill, strokeWidth: style.strokeWidth, fillRule: style.fillRule, opacity: style.opacity, line: { x1, y1, x2, y2 } });
        } else if (name === 'polyline' || name === 'polygon') {
            const nums = (attrs.points || '').match(/[-+]?(?:\d*\.\d+|\d+\.?\d*)(?:e[-+]?\d+)?/gi)?.map(Number) || [];
            const nodes: QrPathNode[] = [];
            for (let j = 0; j + 1 < nums.length; j += 2) {
                const [px, py] = applyMat(mat, nums[j], nums[j + 1]);
                nodes.push({ x: px, y: py, ix: px, iy: py, ox: px, oy: py });
            }
            if (nodes.length >= 2) {
                primitives.push({
                    kind: 'path', fill: name === 'polygon' ? style.fill : null, stroke: style.stroke, strokeWidth: style.strokeWidth,
                    fillRule: style.fillRule, opacity: style.opacity,
                    rings: [{ nodes, closed: name === 'polygon' }]
                });
            }
        }
        if (!selfClose) stack.push({ mat, style, skip: false });
    }
    if (viewBox.w > 0 && viewBox.h > 0 && (!width || !height)) { width = viewBox.w; height = viewBox.h; }
    return { width: width || viewBox.w || 100, height: height || viewBox.h || 100, viewBox, primitives, skipped };
}
