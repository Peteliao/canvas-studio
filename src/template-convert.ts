/*
 * 可编辑模板导入：在隐藏 iframe 中真实渲染内置 HTML 模板，
 * 遍历 DOM 计算后的几何与样式，把文字 / 色块 / 渐变 / 边框 / 图片
 * 拆解为画布原生可单独编辑的 CanvasElement。
 * 视觉布局由浏览器 CSS 引擎精确计算，转换后每个部分都能独立选中与编辑。
 */
import type { CanvasElement, CurveNode, Fill, GradientStop, FontWeight, TextAlign, TextRun, ImageFit } from './types';
import { uid, round2, round3 } from './utils';
import { buildElement, makeFill } from './model';
import { putAsset } from './db';
import { collectHostFontAliasCss } from './template-font-alias';
import { hexToRgba } from './style';
import { matrixBlockContours, qrMatrix } from './qr-core';

export interface ConvertedTemplate {
    elements: CanvasElement[];
    width: number;
    height: number;
}

const SCALE = 1; // iframe 内按模板真实宽高渲染，转换后再统一缩放到工作区

/* -------------------- CSS 颜色解析 -------------------- */
function clamp255(n: number): number { return Math.max(0, Math.min(255, Math.round(n))); }
function toHex(v: number): string { return clamp255(v).toString(16).padStart(2, '0'); }
function rgbToHex(r: number, g: number, b: number): string {
    return '#' + toHex(r) + toHex(g) + toHex(b);
}

/** 将计算后的 CSS 颜色转成 #rrggbb；alpha < 1 时由调用方单独处理 */
export function parseCssColor(input: string): { hex: string; alpha: number } | null {
    if (!input) return null;
    const s = input.trim().toLowerCase();
    if (s === 'transparent' || s === 'none' || s === 'currentcolor') return null;
    let m = /^#([0-9a-f]{3,8})$/.exec(s);
    if (m) {
        const h = m[1];
        if (h.length === 3 || h.length === 4) {
            return { hex: rgbToHex(parseInt(h[0] + h[0], 16), parseInt(h[1] + h[1], 16), parseInt(h[2] + h[2], 16)),
                alpha: h.length === 4 ? parseInt(h[3] + h[3], 16) / 255 : 1 };
        }
        return { hex: '#' + h.slice(0, 6), alpha: h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1 };
    }
    m = /^rgba?\(\s*([^)]+)\)$/.exec(s);
    if (m) {
        const parts = m[1].split(/[\s,/]+/).filter(Boolean);
        const nums = parts.map((p, i) => p.endsWith('%') && i < 3 ? parseFloat(p) * 2.55 :
            (p.endsWith('%') && i === 3 ? parseFloat(p) / 100 : parseFloat(p)));
        if (nums.length >= 3 && nums.slice(0, 3).every(Number.isFinite)) {
            return { hex: rgbToHex(nums[0], nums[1], nums[2]), alpha: Number.isFinite(nums[3]) ? nums[3] : 1 };
        }
    }
    // Chrome 对 color-mix() 的计算值常为 color(srgb r g b / a)
    m = /^color\(srgb\s+([^)]+)\)$/.exec(s);
    if (m) {
        const parts = m[1].split(/[\s,/]+/).filter(Boolean);
        const nums = parts.map((p, i) => p.endsWith('%') ? (i === 3 ? parseFloat(p) / 100 : parseFloat(p) * 2.55) :
            (i === 3 ? parseFloat(p) : parseFloat(p) * 255));
        if (nums.length >= 3 && nums.slice(0, 3).every(Number.isFinite)) {
            return { hex: rgbToHex(nums[0], nums[1], nums[2]), alpha: Number.isFinite(nums[3]) ? nums[3] : 1 };
        }
    }
    return null;
}

/* -------------------- 渐变解析 -------------------- */
function parseGradientAngle(str: string): number | null {
    const m = /(\d+(?:\.\d+)?)deg/.exec(str);
    if (m) return parseFloat(m[1]);
    if (/\bto\s+top\b/.test(str)) return 0;
    if (/\bto\s+right\b/.test(str)) return 90;
    if (/\bto\s+bottom\b/.test(str)) return 180;
    if (/\bto\s+left\b/.test(str)) return 270;
    if (/\bto\s+top\s+right\b/.test(str)) return 45;
    if (/\bto\s+bottom\s+right\b/.test(str)) return 135;
    if (/\bto\s+bottom\s+left\b/.test(str)) return 225;
    if (/\bto\s+top\s+left\b/.test(str)) return 315;
    return 180;
}

/** CSS 计算值中的颜色前缀（rgb / rgba / color() / hex / 具名色） */
const GRADIENT_COLOR_RE = /^(rgba?\([^)]*\)|color\([^)]*\)|#[0-9a-fA-F]{3,8}|[a-z]+)/i;

/** 拆分一个色标：颜色 + 位置列表（支持双位置与无单位 0） */
function splitStopPart(part: string): { colorStr: string; positions: { v: number; unit: string }[] } {
    const m = GRADIENT_COLOR_RE.exec(part.trim());
    const colorStr = m ? m[0] : '';
    const rest = part.trim().slice(colorStr.length).trim();
    const positions: { v: number; unit: string }[] = [];
    rest.split(/\s+/).filter(Boolean).forEach(tok => {
        const pm = /^(-?\d*\.?\d+)(px|%)?$/.exec(tok);
        if (!pm) return;
        positions.push({ v: parseFloat(pm[1]), unit: pm[2] || '' });
    });
    return { colorStr, positions };
}

/** 位置 → 百分比（px 相对渐变线长度；无单位 0 视为 0%） */
function posToPercent(v: number, unit: string, len: number): number {
    if (unit === '%') return v;
    if (unit === 'px') return len > 0 ? v / len * 100 : v;
    if (v === 0) return 0;
    return len > 0 ? v / len * 100 : v;
}

/** 按逗号拆分渐变函数体（跳过 rgba()/color() 内部逗号） */
function splitGradientBody(body: string): string[] {
    const parts: string[] = [];
    let cur = '', d = 0;
    for (let k = 0; k < body.length; k++) {
        const ch = body[k];
        if (ch === '(') d++;
        else if (ch === ')') d--;
        if (ch === ',' && d === 0) { parts.push(cur.trim()); cur = ''; }
        else cur += ch;
    }
    if (cur.trim()) parts.push(cur.trim());
    return parts;
}

/** 渐变线长度（px）：px 位置 → 百分比的换算基准 */
function gradientLineLength(angle: number, w: number, h: number): number {
    const rad = angle * Math.PI / 180;
    return Math.abs(w * Math.sin(rad)) + Math.abs(h * Math.cos(rad)) || 1;
}

/**
 * 解析渐变色标：Chrome 的计算值可能是「双位置色标」（rgb(0,0,0) 0px 3px）或无单位的 0，
 * 双位置展开为同色两个位置，从而还原 CSS 的硬边过渡（条码 / 胶片齿孔等依赖此特性）。
 */
function parseGradientStops(body: string, len: number): GradientStop[] {
    const parts = splitGradientBody(body);
    const raws: { color: string; alpha?: number; pos?: number; pos2?: number }[] = [];
    parts.forEach(p => {
        if (/^(to\s|[\d.]+deg)/.test(p)) return;
        const { colorStr, positions } = splitStopPart(p);
        const col = parseCssColor(colorStr);
        if (!col) return;
        const raw: { color: string; alpha?: number; pos?: number; pos2?: number } =
            { color: col.hex, alpha: col.alpha < 1 ? col.alpha : undefined };
        if (positions.length) raw.pos = posToPercent(positions[0].v, positions[0].unit, len);
        if (positions.length > 1) raw.pos2 = posToPercent(positions[1].v, positions[1].unit, len);
        raws.push(raw);
    });
    if (raws.length < 2) return [];
    if (!raws.some(r => r.pos !== undefined)) {
        raws.forEach((r, i) => { r.pos = Math.round(100 * i / Math.max(1, raws.length - 1) * 100) / 100; });
    } else {
        raws.forEach((r, i) => {
            if (r.pos !== undefined) return;
            let prev = -1, next = -1;
            for (let k = i - 1; k >= 0; k--) if (raws[k].pos !== undefined) { prev = k; break; }
            for (let k = i + 1; k < raws.length; k++) if (raws[k].pos !== undefined) { next = k; break; }
            if (prev < 0 && next < 0) r.pos = 0;
            else if (prev < 0) r.pos = (raws[next].pos as number) / 2;
            else if (next < 0) r.pos = raws[prev].pos as number;
            else r.pos = ((raws[prev].pos as number) + (raws[next].pos as number)) / 2;
        });
    }
    const out: GradientStop[] = [];
    raws.forEach(r => {
        out.push({ color: r.color, pos: Math.max(0, Math.min(100, r.pos as number)), alpha: r.alpha });
        if (r.pos2 !== undefined) out.push({ color: r.color, pos: Math.max(0, Math.min(100, r.pos2)), alpha: r.alpha });
    });
    for (let i = 1; i < out.length; i++) if (out[i].pos < out[i - 1].pos) out[i].pos = out[i - 1].pos;
    return out;
}

/** 解析 linear-gradient(...) 的色标与角度（按最外层一层处理） */
export function parseLinearGradient(str: string, box?: Box): { angle: number; stops: GradientStop[] } | null {
    const i = str.indexOf('linear-gradient(');
    if (i < 0 || /repeating-$/.test(str.slice(Math.max(0, i - 10), i))) return null;
    // 提取最外层括号内的内容
    let depth = 0, start = i + 'linear-gradient('.length, end = -1;
    for (let k = start; k < str.length; k++) {
        if (str[k] === '(') depth++;
        else if (str[k] === ')') { if (depth === 0) { end = k; break; } depth--; }
    }
    if (end < 0) return null;
    const body = str.slice(start, end);
    const angle = parseGradientAngle(body) ?? 180;
    const len = gradientLineLength(angle, box?.w || 1080, box?.h || 1920);
    const stops = parseGradientStops(body, len);
    if (stops.length < 2) return null;
    return { angle, stops };
}

/** 解析 repeating-linear-gradient 的单周期色标与角度，供像素级烘焙 */
export function parseRepeatingLinearGradient(str: string, box?: Box): {
    angle: number; stops: GradientStop[]; period: number; start: number;
} | null {
    const i = str.indexOf('repeating-linear-gradient(');
    if (i < 0) return null;
    let depth = 0, start = i + 'repeating-linear-gradient('.length, end = -1;
    for (let k = start; k < str.length; k++) {
        if (str[k] === '(') depth++;
        else if (str[k] === ')') { if (depth === 0) { end = k; break; } depth--; }
    }
    if (end < 0) return null;
    const body = str.slice(start, end);
    const angle = parseGradientAngle(body) ?? 180;
    const len = gradientLineLength(angle, box?.w || 1080, box?.h || 1920);
    const base = parseGradientStops(body, len);
    if (base.length < 2) return null;
    const first = base[0].pos;
    const period = base[base.length - 1].pos - first;
    if (!(period > 0.0001)) return null;
    return { angle, stops: base.map(s => ({ ...s, pos: s.pos - first })), period, start: first };
}

export function parseRadialGradient(str: string, box?: Box): {
    stops: GradientStop[]; posX: number; posY: number; radialSizeX?: number; radialSizeY?: number;
} | null {
    const i = str.indexOf('radial-gradient(');
    if (i < 0 || /repeating-$/.test(str.slice(Math.max(0, i - 10), i))) return null;
    let depth = 0, start = i + 'radial-gradient('.length, end = -1;
    for (let k = start; k < str.length; k++) {
        if (str[k] === '(') depth++;
        else if (str[k] === ')') { if (depth === 0) { end = k; break; } depth--; }
    }
    if (end < 0) return null;
    const body = str.slice(start, end);
    const parts: string[] = [];
    let cur = '', d = 0;
    for (let k = 0; k < body.length; k++) {
        const ch = body[k];
        if (ch === '(') d++; else if (ch === ')') d--;
        if (ch === ',' && d === 0) { parts.push(cur.trim()); cur = ''; } else cur += ch;
    }
    if (cur.trim()) parts.push(cur.trim());
    const toPct = (v: string, span: number): number => {
        const n = parseFloat(v);
        if (!Number.isFinite(n)) return 0;
        return v.endsWith('%') ? n : (span > 0 ? n / span * 100 : 0);
    };
    let posX = 50, posY = 50, radialSizeX: number | undefined, radialSizeY: number | undefined;
    const at = /\bat\s+([^\s,]+)\s+([^\s,]+)/.exec(body);
    if (at) {
        posX = toPct(at[1], box?.w || 1080);
        posY = toPct(at[2], box?.h || 1920);
    }
    const size = /(?:^|\(|,)\s*(?:ellipse|circle)?\s*([0-9.]+(?:%|px))\s+([0-9.]+(?:%|px))\s+at\b/.exec(body);
    if (size) {
        radialSizeX = toPct(size[1], box?.w || 1080);
        radialSizeY = toPct(size[2], box?.h || 1920);
    }
    const stops: GradientStop[] = [];
    parts.forEach(p => {
        if (/\bat\b/.test(p) || /^(ellipse|circle|closest-|farthest-)/.test(p)) return;
        const pm = /^(.*?)\s+(\d+(?:\.\d+)?)%$/.exec(p);
        const colorStr = pm ? pm[1].trim() : p;
        const pos = pm ? parseFloat(pm[2]) : (stops.length ? 100 : 0);
        const col = parseCssColor(colorStr);
        if (col) stops.push({ color: col.hex, pos, alpha: col.alpha < 1 ? col.alpha : undefined });
    });
    return stops.length >= 2 ? { stops, posX, posY, radialSizeX, radialSizeY } : null;
}

/* -------------------- 字体 -------------------- */
/* 把模板自带的 Noto Sans/Serif SC TTF 注册到主文档，使画布使用与 PNG 预览完全相同的字形，
   从而消除变量字体与静态 TTF 之间的字宽/行高差异 */
let templateFontsPromise: Promise<void> | null = null;
function ensureTemplateFonts(): Promise<void> {
    if (templateFontsPromise) return templateFontsPromise;
    templateFontsPromise = (async () => {
        // 复用宿主内置可变思源字体（别名映射为模板的 Noto Sans SC / Noto Serif SC），不再重复下载 24 MB 全量字体
        if (!document.getElementById('templateFontAliasStyle')) {
            const style = document.createElement('style');
            style.id = 'templateFontAliasStyle';
            style.textContent = collectHostFontAliasCss();
            document.head.appendChild(style);
        }
        if (document.fonts?.ready) await document.fonts.ready;
    })();
    return templateFontsPromise;
}

/** 直接沿用 iframe 的计算字体栈：编辑器与预览同机同浏览器，字体回落结果完全一致 */
function mapFontFamily(cs: CSSStyleDeclaration): string {
    return cs.fontFamily || "'Noto Sans SC', sans-serif";
}

function mapFontWeight(cs: CSSStyleDeclaration): FontWeight {
    const w = parseInt(cs.fontWeight, 10) || 400;
    if (w >= 800) return 900;
    if (w >= 700) return 700;
    if (w >= 600) return 600;
    if (w >= 500) return 500;
    if (w >= 400) return 400;
    return 300;
}

function mapAlign(cs: CSSStyleDeclaration): TextAlign {
    const a = cs.textAlign;
    if (a === 'center' || a === 'right' || a === 'justify') return a;
    return 'left';
}

/* -------------------- 图片处理 -------------------- */
async function fetchImageAsDataURL(url: string, filter?: string): Promise<{ dataURL: string; w: number; h: number } | null> {
    try {
        const res = await fetch(url);
        if (!res.ok) return null;
        const blob = await res.blob();
        const raw = await new Promise<string>((resolve, reject) => {
            const fr = new FileReader();
            fr.onload = () => resolve(String(fr.result));
            fr.onerror = () => reject(new Error('读取图片失败'));
            fr.readAsDataURL(blob);
        });
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
            const im = new Image();
            im.onload = () => resolve(im);
            im.onerror = () => reject(new Error('图片解码失败'));
            im.src = raw;
        });
        const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
        if (!w || !h) return null;
        // 烘焙 CSS filter（brightness/contrast/saturate 等）到像素，保证与预览一致
        if (filter && filter !== 'none' && /\b(brightness|contrast|saturate|grayscale|hue-rotate|invert|blur|opacity)\b/.test(filter)) {
            try {
                const cv = document.createElement('canvas');
                cv.width = w; cv.height = h;
                const ctx = cv.getContext('2d');
                if (ctx) {
                    ctx.filter = filter;
                    ctx.drawImage(img, 0, 0);
                    const baked = cv.toDataURL('image/png');
                    return { dataURL: baked, w, h };
                }
            } catch { /* 烘焙失败则回退原图 */ }
        }
        return { dataURL: raw, w, h };
    } catch { return null; }
}

function mapObjectFit(fit: string): ImageFit {
    if (fit === 'cover') return 'cover';
    if (fit === 'contain') return 'contain';
    return 'fill';
}

/* -------------------- DOM 遍历 -------------------- */
interface Box { x: number; y: number; w: number; h: number; }

/** 解析 object-position 的两个分量（返回相对 (容器-绘制尺寸) 的比例） */
function parseObjectPosition(pos: string): [number, number] {
    const p = (pos || '50% 50%').trim().split(/\s+/);
    const one = (s: string): number => (s.endsWith('%') ? parseFloat(s) / 100 : parseFloat(s)) || 0;
    return [one(p[0] || '50%'), one(p[1] || '50%')];
}

/** 找到最近的 overflow:hidden / clip 裁切祖先 */
function findClipAncestor(node: Element, poster: HTMLElement): Element | null {
    let cur = node.parentElement;
    while (cur && cur !== poster) {
        const cs = getComputedStyle(cur);
        if (/hidden|clip/.test(cs.overflow + ' ' + cs.overflowX + ' ' + cs.overflowY)) return cur;
        cur = cur.parentElement;
    }
    return null;
}

/** 按 CSS object-fit / object-position / filter / transform + 父级 overflow 裁切，精确烘焙 <img> 的可见区域 */
async function bakeImageInClip(
    img: HTMLImageElement, cs: CSSStyleDeclaration, poster: HTMLElement, base: DOMRect
): Promise<{ dataURL: string; box: Box } | null> {
    const savedTransform = img.style.transform;
    img.style.transform = 'none';
    const layout = img.getBoundingClientRect();
    img.style.transform = savedTransform;
    const imgBox: Box = { x: layout.left - base.left, y: layout.top - base.top, w: layout.width, h: layout.height };
    if (!(imgBox.w > 0.5) || !(imgBox.h > 0.5) || !img.naturalWidth || !img.naturalHeight) return null;

    const clipEl = findClipAncestor(img, poster);
    let clipBox: Box = clipEl ? relBox(clipEl, base) : imgBox;
    // CSS overflow 裁切到内边距盒（边框内侧），避免烘焙图片盖住父容器的边框
    if (clipEl) {
        const ccs = getComputedStyle(clipEl);
        const bl = parseFloat(ccs.borderLeftWidth) || 0, bt = parseFloat(ccs.borderTopWidth) || 0;
        const br = parseFloat(ccs.borderRightWidth) || 0, bb = parseFloat(ccs.borderBottomWidth) || 0;
        clipBox = { x: clipBox.x + bl, y: clipBox.y + bt, w: Math.max(1, clipBox.w - bl - br), h: Math.max(1, clipBox.h - bt - bb) };
    }
    const cv = document.createElement('canvas');
    cv.width = Math.max(1, Math.round(clipBox.w));
    cv.height = Math.max(1, Math.round(clipBox.h));
    const ctx = cv.getContext('2d');
    if (!ctx) return null;

    ctx.save();
    ctx.translate(-clipBox.x, -clipBox.y);
    // 裁切到容器（支持四角圆角 / 百分比圆形，如拱形 370px 370px 0 0）
    const clipCs = clipEl ? getComputedStyle(clipEl) : null;
    const cornerRadius = (v: string): number =>
        v.includes('%') ? Math.min(clipBox.w, clipBox.h) * parseFloat(v) / 100 : parseFloat(v) || 0;
    const radii: [number, number, number, number] | null = clipCs ? [
        cornerRadius(clipCs.borderTopLeftRadius), cornerRadius(clipCs.borderTopRightRadius),
        cornerRadius(clipCs.borderBottomRightRadius), cornerRadius(clipCs.borderBottomLeftRadius)
    ] : null;
    ctx.beginPath();
    if (radii && radii.some(r => r > 0) && ctx.roundRect) {
        ctx.roundRect(clipBox.x, clipBox.y, clipBox.w, clipBox.h, radii);
    } else ctx.rect(clipBox.x, clipBox.y, clipBox.w, clipBox.h);
    ctx.clip();

    // 应用 img 的 transform（相对自身中心）
    const tf = parseTransform(cs);
    const cx = imgBox.x + imgBox.w / 2, cy = imgBox.y + imgBox.h / 2;
    if (tf.tx || tf.ty || tf.rot || tf.sx !== 1 || tf.sy !== 1) {
        ctx.translate(cx + tf.tx, cy + tf.ty);
        if (tf.rot) ctx.rotate(tf.rot * Math.PI / 180);
        if (tf.sx !== 1 || tf.sy !== 1) ctx.scale(tf.sx, tf.sy);
        ctx.translate(-cx, -cy);
    }
    if (cs.filter && cs.filter !== 'none') ctx.filter = cs.filter;

    // object-fit 计算绘制矩形
    const iw = img.naturalWidth, ih = img.naturalHeight;
    const fit = cs.objectFit;
    let dw = imgBox.w, dh = imgBox.h;
    if (fit === 'cover' || fit === 'contain') {
        const s = fit === 'cover' ? Math.max(imgBox.w / iw, imgBox.h / ih) : Math.min(imgBox.w / iw, imgBox.h / ih);
        dw = iw * s; dh = ih * s;
    }
    const [px, py] = parseObjectPosition(cs.objectPosition);
    const ox = imgBox.x + (imgBox.w - dw) * px;
    const oy = imgBox.y + (imgBox.h - dh) * py;
    try { ctx.drawImage(img, ox, oy, dw, dh); } catch { ctx.restore(); return null; }
    ctx.restore();
    return { dataURL: cv.toDataURL('image/png'), box: clipBox };
}

/** 解析 clip-path: polygon(...) 为相对 poster 的顶点（百分比或 px） */
function parseClipPolygon(cs: CSSStyleDeclaration, box: Box): { x: number; y: number }[] | null {
    const cp = cs.clipPath || '';
    const m = /polygon\(\s*([^)]+)\)/.exec(cp);
    if (!m) return null;
    const pts: { x: number; y: number }[] = [];
    m[1].split(',').forEach(part => {
        const nums = part.trim().split(/\s+/);
        if (nums.length < 2) return;
        const vx = nums[0].endsWith('%') ? box.w * parseFloat(nums[0]) / 100 : parseFloat(nums[0]);
        const vy = nums[1].endsWith('%') ? box.h * parseFloat(nums[1]) / 100 : parseFloat(nums[1]);
        if (Number.isFinite(vx) && Number.isFinite(vy)) pts.push({ x: box.x + vx, y: box.y + vy });
    });
    return pts.length >= 3 ? pts : null;
}

/** 由多边形顶点构造填充的封闭 curve 元素 */
function buildPolygonCurve(pts: { x: number; y: number }[], fill: Fill | null, z: number, name: string): CanvasElement {
    const minX = Math.min(...pts.map(p => p.x)), minY = Math.min(...pts.map(p => p.y));
    const maxX = Math.max(...pts.map(p => p.x)), maxY = Math.max(...pts.map(p => p.y));
    const el = buildElement('curve', round2(minX), round2(minY));
    el.w = Math.max(1, round2(maxX - minX)); el.h = Math.max(1, round2(maxY - minY));
    el.zIndex = z;
    el.curve = {
        nodes: pts.map(p => {
            const nx = round2((p.x - minX) / el.w), ny = round2((p.y - minY) / el.h);
            return { x: nx, y: ny, ix: nx, iy: ny, ox: nx, oy: ny, t: 'cusp' };
        }),
        closed: true, filled: true, strokeOn: false
    };
    if (fill) el.fill = fill; else el.fill.enabled = false;
    el.name = name;
    return el;
}

function relBox(el: Element, base: DOMRect): Box {
    const r = el.getBoundingClientRect();
    return { x: r.left - base.left, y: r.top - base.top, w: r.width, h: r.height };
}

function isVisible(cs: CSSStyleDeclaration, box: Box): boolean {
    return cs.display !== 'none' && cs.visibility !== 'hidden' && parseFloat(cs.opacity) > 0.001 &&
        box.w > 0.5 && box.h > 0.5;
}

/** 处理 transform 中的 translate / rotate / scale（用于图片偏移等） */
function parseTransform(cs: CSSStyleDeclaration): { tx: number; ty: number; rot: number; sx: number; sy: number } {
    const t = cs.transform;
    const out = { tx: 0, ty: 0, rot: 0, sx: 1, sy: 1 };
    if (!t || t === 'none') return out;
    const m = /^matrix\(([^)]+)\)$/.exec(t);
    if (m) {
        const n = m[1].split(',').map(Number);
        if (n.length === 6) {
            out.sx = Math.hypot(n[0], n[1]);
            out.sy = Math.hypot(n[2], n[3]);
            out.rot = Math.atan2(n[1], n[0]) * 180 / Math.PI;
            out.tx = n[4]; out.ty = n[5];
        }
    }
    return out;
}

const BLOCK_TAGS = new Set(['div', 'section', 'header', 'footer', 'main', 'aside', 'figure', 'article',
    'p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'table', 'tr', 'td', 'form', 'nav', 'blockquote']);

/** 元素是否为「文本叶子」：含直接文本或仅含行内子元素，且无块级子元素 */
function isTextLeaf(el: Element): boolean {
    let hasText = false;
    for (const child of Array.from(el.childNodes)) {
        if (child.nodeType === Node.TEXT_NODE) {
            if ((child.textContent || '').trim()) hasText = true;
        } else if (child.nodeType === Node.ELEMENT_NODE) {
            const ce = child as Element;
            const tag = ce.tagName.toLowerCase();
            if (tag === 'br') { hasText = true; continue; }
            if (BLOCK_TAGS.has(tag)) return false;
            if (!isTextLeaf(ce)) return false;
        }
    }
    return hasText;
}

/** 收集元素自身直接文本 + 行内子元素的文本，生成 runs（支持 <em> 高亮、<br> 换行） */
function collectTextRuns(node: Node, parentCs: CSSStyleDeclaration, runs: TextRun[], skip?: Set<Element>): void {
    if (node.nodeType === Node.TEXT_NODE) {
        const text = (node.textContent || '').replace(/\s+/g, ' ');
        if (!text) return;
        const col = parseCssColor(parentCs.color);
        const w = parseInt(parentCs.fontWeight, 10) || 400;
        runs.push({
            text, bold: w >= 700, italic: /italic|oblique/.test(parentCs.fontStyle),
            underline: /underline/.test(parentCs.textDecorationLine),
            color: col ? col.hex : '#1c2230'
        });
        return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as HTMLElement;
    const tag = el.tagName.toLowerCase();
    if (tag === 'br') {
        runs.push({ text: '\n', bold: false, italic: false, underline: false, color: '' });
        return;
    }
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || skip?.has(el)) return;
    Array.from(el.childNodes).forEach(child => collectTextRuns(child, cs, runs, skip));
}

function mergeRuns(runs: TextRun[]): TextRun[] {
    const out: TextRun[] = [];
    for (const r of runs) {
        const prev = out[out.length - 1];
        if (prev && prev.bold === r.bold && prev.italic === r.italic &&
            prev.underline === r.underline && prev.color === r.color && r.text !== '\n') {
            prev.text += r.text;
        } else out.push({ ...r });
    }
    return out;
}

function buildFillFromBg(cs: CSSStyleDeclaration, box?: Box): Fill | null {
    const bg = cs.backgroundImage;
    if (bg && bg !== 'none') {
        const lin = parseLinearGradient(bg, box);
        if (lin) {
            return makeFill({ mode: 'linear', angle: lin.angle, stops: lin.stops,
                start: lin.stops[0].color, end: lin.stops[lin.stops.length - 1].color });
        }
        const rad = parseRadialGradient(bg, box);
        if (rad) {
            const fill = makeFill({ mode: 'radial', stops: rad.stops, posX: rad.posX, posY: rad.posY,
                start: rad.stops[0].color, end: rad.stops[rad.stops.length - 1].color });
            if (rad.radialSizeX && rad.radialSizeY) {
                fill.radialSizeX = round2(rad.radialSizeX);
                fill.radialSizeY = round2(rad.radialSizeY);
            }
            return fill;
        }
    }
    const col = parseCssColor(cs.backgroundColor);
    if (col && col.alpha > 0.001) {
        return makeFill({ mode: 'solid', color: col.hex, alpha: round2(col.alpha) });
    }
    return null;
}

interface BorderSide { color: string; width: number; style: string; alpha: number; }
interface Borders {
    top: BorderSide | null; right: BorderSide | null; bottom: BorderSide | null; left: BorderSide | null;
}

function borderSide(cs: CSSStyleDeclaration, side: 'Top' | 'Right' | 'Bottom' | 'Left'): BorderSide | null {
    const props = {
        Top: [cs.borderTopWidth, cs.borderTopStyle, cs.borderTopColor],
        Right: [cs.borderRightWidth, cs.borderRightStyle, cs.borderRightColor],
        Bottom: [cs.borderBottomWidth, cs.borderBottomStyle, cs.borderBottomColor],
        Left: [cs.borderLeftWidth, cs.borderLeftStyle, cs.borderLeftColor]
    }[side];
    const w = parseFloat(props[0]) || 0;
    const style = props[1];
    if (!(w > 0) || style === 'none' || style === 'hidden') return null;
    const col = parseCssColor(props[2]);
    return col ? { color: col.hex, width: w, style, alpha: col.alpha } : null;
}

function bordersOf(cs: CSSStyleDeclaration): Borders {
    return { top: borderSide(cs, 'Top'), right: borderSide(cs, 'Right'),
        bottom: borderSide(cs, 'Bottom'), left: borderSide(cs, 'Left') };
}

function symmetricBorder(b: Borders): BorderSide | null {
    const sides = [b.top, b.right, b.bottom, b.left];
    const ref = sides.find(Boolean);
    if (!ref || sides.some(s => !s || s.width !== ref.width || s.color !== ref.color || s.style !== ref.style)) return null;
    return ref;
}

function radiusOf(cs: CSSStyleDeclaration, box?: Box): number {
    const raw = cs.borderTopLeftRadius || '0';
    if (raw.includes('%')) return box ? Math.min(box.w, box.h) * (parseFloat(raw) / 100) : 0;
    return parseFloat(raw) || 0;
}

/** 四角圆角（px）：四角不一致时（如 370px 370px 0 0 的拱门框）需生成精确曲线 */
function radiiOf(cs: CSSStyleDeclaration, box?: Box): [number, number, number, number] {
    const one = (raw: string): number => {
        if (!raw) return 0;
        if (raw.includes('%')) return box ? Math.min(box.w, box.h) * (parseFloat(raw) / 100) : 0;
        return parseFloat(raw) || 0;
    };
    return [
        one(cs.borderTopLeftRadius), one(cs.borderTopRightRadius),
        one(cs.borderBottomRightRadius), one(cs.borderBottomLeftRadius)
    ];
}

export interface ParsedBoxShadow {
    /** drop = 普通投影；outer = blur=0 且 spread>0 的实心外框阴影（转为居外描边） */
    kind: 'drop' | 'outer';
    x: number;
    y: number;
    blur: number;
    spread: number;
    color: string;
    alpha: number;
}

/**
 * 解析 CSS box-shadow 计算值。
 * blur=0 且 spread>0 的实心外框阴影在画布上没有对应效果，转成「居外描边」更贴近原设计。
 */
export function parseBoxShadow(css: string): ParsedBoxShadow | null {
    if (!css || css === 'none') return null;
    const cm = /(rgba?\([^)]+\)|color\([^)]+\)|#[0-9a-fA-F]{3,8})/.exec(css);
    const col = cm ? parseCssColor(cm[1]) : null;
    if (!col) return null;
    const nums: number[] = [];
    const numRe = /(-?\d+(?:\.\d+)?)px/g;
    let nm: RegExpExecArray | null;
    while ((nm = numRe.exec(css)) !== null && nums.length < 4) nums.push(parseFloat(nm[1]));
    if (nums.length < 3) return null;
    const [x, y, blur] = nums;
    const spread = nums.length > 3 ? nums[3] : 0;
    return {
        kind: blur === 0 && spread > 0 ? 'outer' : 'drop',
        x, y, blur, spread,
        color: col.hex,
        alpha: col.alpha
    };
}

/** 四角圆角 → 闭合曲线节点（纯函数，便于单测；radius 为短边比例） */
export function roundedRectCurveNodes(
    radii: [number, number, number, number], w: number, h: number
): CurveNode[] {
    const scale = Math.max(1, Math.min(Math.max(1, w), Math.max(1, h)));
    const corners: [number, number, number][] = [
        [0, 0, radii[0]], [1, 0, radii[1]], [1, 1, radii[2]], [0, 1, radii[3]]
    ];
    return corners.map(([cx, cy, r]) => ({
        x: cx, y: cy, ix: cx, iy: cy, ox: cx, oy: cy, t: 'cusp' as const,
        radius: scale > 0 ? Math.max(0, Math.min(4, round3(r / scale))) : 0,
        cornerMode: 'fillet' as const
    }));
}

/** 四角圆角是否不一致（不一致时需生成精确曲线） */
export function hasAsymmetricRadii(radii: [number, number, number, number]): boolean {
    return radii.some(r => Math.abs(r - radii[0]) > 0.5);
}

/** 四角圆角不一致 → 精确的原生闭合 curve（保留上圆下平，不退化成同圆角胶囊框） */
function buildRoundedRectCurve(
    box: Box, radii: [number, number, number, number], fill: Fill | null,
    sym: BorderSide | null, z: number, name: string, opacity: number, rotation: number
): CanvasElement {
    const el = buildElement('curve', round2(box.x), round2(box.y));
    el.w = Math.max(1, round2(box.w));
    el.h = Math.max(1, round2(box.h));
    el.zIndex = z;
    el.opacity = opacity;
    el.rotation = rotation;
    el.curve = {
        nodes: roundedRectCurveNodes(radii, el.w, el.h),
        closed: true, filled: true, strokeOn: !!sym
    };
    if (fill) el.fill = fill; else el.fill.enabled = false;
    if (sym) {
        el.stroke.color = sym.color;
        el.stroke.width = sym.width;
        el.stroke.align = 'center';
        el.stroke.style = sym.style === 'dashed' ? 'dashed' : sym.style === 'dotted' ? 'dotted' : 'solid';
    }
    el.name = name;
    return el;
}

/** 真实可编辑矢量二维码：按 4-连通域拆块，每块一个闭合 curve */
function buildQrVectorElements(text: string, box: Box, color: string, z: number, opacity: number): CanvasElement[] {
    const m = qrMatrix((text || '').trim(), 'M');
    if (!m) return [];
    const contours = matrixBlockContours(m.cells);
    const pad = Math.min(box.w, box.h) * 0.1;
    const size = Math.min(box.w, box.h) - pad * 2;
    if (!(size > 4)) return [];
    const mod = size / m.size;
    const out: CanvasElement[] = [];
    contours.forEach((blk, i) => {
        const xs = blk.outer.map(p => p[0]);
        const ys = blk.outer.map(p => p[1]);
        const minX = Math.min(...xs), maxX = Math.max(...xs);
        const minY = Math.min(...ys), maxY = Math.max(...ys);
        const el = buildElement('curve', round2(box.x + pad + minX * mod), round2(box.y + pad + minY * mod));
        el.w = Math.max(1, round2((maxX - minX) * mod));
        el.h = Math.max(1, round2((maxY - minY) * mod));
        el.zIndex = z + i;
        el.opacity = opacity;
        el.name = '二维码 · 矢量块';
        el.fill = makeFill({ mode: 'solid', color, enabled: true });
        const nx = (gx: number): number => round2((gx - minX) / Math.max(0.0001, maxX - minX) * 100) / 100;
        const ny = (gy: number): number => round2((gy - minY) / Math.max(0.0001, maxY - minY) * 100) / 100;
        const toNodes = (ring: [number, number][]) => ring.map(p => {
            const x = nx(p[0]), y = ny(p[1]);
            return { x, y, ix: x, iy: y, ox: x, oy: y, t: 'cusp' as const };
        });
        const nodes = toNodes(blk.outer);
        const subpaths = blk.holes.map(h => ({ nodes: toNodes(h) }));
        el.curve = { nodes, closed: true, filled: true, strokeOn: false, ...(subpaths.length ? { subpaths } : {}) };
        out.push(el);
    });
    return out;
}

/** 解析伪元素装饰（::before / ::after），返回可生成的色块信息（含圆角） */
function pseudoDecor(el: Element, which: '::before' | '::after', parent: Box): {
    box: Box; fill: Fill | null; borders: Borders; opacity: number;
    radius: number; radii: [number, number, number, number];
} | null {
    let cs: CSSStyleDeclaration;
    try { cs = getComputedStyle(el, which); } catch { return null; }
    const content = cs.content;
    const w = parseFloat(cs.width) || 0, h = parseFloat(cs.height) || 0;
    if (!(w > 0) || !(h > 0)) return null;
    const fill = buildFillFromBg(cs, { x: 0, y: 0, w, h });
    const borders = bordersOf(cs);
    if (!fill && !symmetricBorder(borders) && !Object.values(borders).some(Boolean)) return null;
    if (content !== 'none' && content !== 'normal' && content !== '""' && content !== "''" && !/^url\(/.test(content)) return null;
    const top = parseFloat(cs.top), left = parseFloat(cs.left), bottom = parseFloat(cs.bottom), right = parseFloat(cs.right);
    const x = Number.isFinite(left) ? left : (Number.isFinite(right) ? parent.w - w - right : 0);
    const y = Number.isFinite(top) ? top : (Number.isFinite(bottom) ? parent.h - h - bottom : 0);
    const pbox = { x: parent.x + x, y: parent.y + y, w, h };
    return {
        box: pbox, fill, borders,
        opacity: parseFloat(cs.opacity) || 1,
        radius: radiusOf(cs, pbox),
        radii: radiiOf(cs, pbox)
    };
}

/** 计算 CSS line-height: normal 的实际像素值（与 iframe 字体度量一致） */
function makeNormalLineHeight(poster: HTMLElement): (cs: CSSStyleDeclaration) => number {
    const cache = new Map<string, number>();
    return cs => {
        const key = `${cs.fontFamily}|${cs.fontSize}|${cs.fontWeight}|${cs.fontStyle}|${cs.letterSpacing}`;
        const hit = cache.get(key);
        if (hit !== undefined) return hit;
        const probe = document.createElement('span');
        probe.style.cssText = `position:absolute;left:-9999px;top:0;visibility:hidden;white-space:nowrap;line-height:normal;` +
            `font-family:${cs.fontFamily};font-size:${cs.fontSize};font-weight:${cs.fontWeight};font-style:${cs.fontStyle};` +
            `letter-spacing:${cs.letterSpacing};`;
        probe.textContent = '中文Hg国';
        poster.appendChild(probe);
        const h = probe.getBoundingClientRect().height || parseFloat(cs.fontSize) * 1.4;
        probe.remove();
        cache.set(key, h);
        return h;
    };
}

/** 旋转/缩放时 getBoundingClientRect 返回变换后外接框；还原 CSS 原始盒（中心不变） */
function cssBox(cs: CSSStyleDeclaration, box: Box, tf: ReturnType<typeof parseTransform>): Box {
    if (!tf.rot && tf.sx === 1 && tf.sy === 1) return box;
    const w = parseFloat(cs.width) || box.w;
    const h = parseFloat(cs.height) || box.h;
    return { x: box.x + (box.w - w) / 2, y: box.y + (box.h - h) / 2, w, h };
}

/** 竖排文字：用 Range 测量每个字形/拉丁词组的真实位置，生成可独立编辑的文字元素 */
function buildVerticalTextElements(
    node: Element, cs: CSSStyleDeclaration, base: DOMRect, opacity: number, zBase: number, label: string
): CanvasElement[] {
    const out: CanvasElement[] = [];
    let z = zBase;
    const fs = parseFloat(cs.fontSize) || 24;
    const ls = parseFloat(cs.letterSpacing) || 0;
    const upright = /upright/.test(cs.textOrientation);
    const isCJK = (ch: string): boolean => upright || /[\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef\u3000-\u303f]/.test(ch);
    const range = node.ownerDocument.createRange();
    const mctx = node.ownerDocument.defaultView?.document.createElement('canvas').getContext('2d');
    if (mctx) mctx.font = `${mapFontWeight(cs)} ${fs}px ${mapFontFamily(cs)}`;
    const metricsOf = (ch: string): { fa: number; fd: number; ia: number; id: number } => {
        if (!mctx) return { fa: fs * 1.15, fd: fs * 0.29, ia: fs * 0.85, id: fs * 0.09 };
        const m = mctx.measureText(ch);
        return { fa: m.fontBoundingBoxAscent || fs * 1.15, fd: m.fontBoundingBoxDescent || fs * 0.29,
            ia: m.actualBoundingBoxAscent || fs * 0.85, id: m.actualBoundingBoxDescent || fs * 0.09 };
    };
    const relRect = (r: Range): Box => {
        const b = r.getBoundingClientRect();
        return { x: b.left - base.left, y: b.top - base.top, w: b.width, h: b.height };
    };
    const makeText = (text: string, box: Box, rotation: number, lineHeight: number, letterSpacing: number,
        color: string, bold: boolean, italic: boolean): CanvasElement => {
        const el = buildElement('text', round2(box.x), round2(box.y));
        el.w = Math.max(1, round2(box.w)); el.h = Math.max(1, round2(box.h));
        el.zIndex = z++;
        el.opacity = opacity;
        el.rotation = rotation;
        el.legacyTextLayoutPreserved = true;
        const col = parseCssColor(color);
        el.opacity = round2(opacity * (col ? col.alpha : 1));
        el.fill = makeFill({ mode: 'solid', color: col ? col.hex : '#1c2230', enabled: true });
        el.text = {
            runs: [{ text, bold, italic, underline: false, color: col ? col.hex : '#1c2230' }],
            fontSize: fs, fontFamily: mapFontFamily(cs), fontWeight: mapFontWeight(cs),
            lineHeight, lineSpacing: 0, letterSpacing, paraSpacing: 0, indent: 0,
            align: 'left', sizeMode: 'fixed'
        };
        el.name = '文字 · ' + (text.trim().slice(0, 18) || label);
        out.push(el);
        return el;
    };
    const walkNodes = (parent: Node): void => {
        let pendingSideways: { node: Text; start: number; end: number } | null = null;
        const flushSideways = (): void => {
            if (!pendingSideways) return;
            const { node: tn, start, end } = pendingSideways;
            pendingSideways = null;
            range.setStart(tn, start); range.setEnd(tn, end);
            const r = relRect(range);
            if (r.w < 0.5 || r.h < 0.5) return;
            // 横排文本旋转 90° 后外接框为 (h, w)，以同中心定位
            const rw = Math.max(fs * 1.15, r.h), rh = Math.max(fs * 0.8, r.w);
            const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
            const pcs = getComputedStyle(tn.parentElement || node);
            const col = parseCssColor(pcs.color);
            makeText(tn.textContent!.slice(start, end),
                { x: cx - rw / 2, y: cy - rh / 2, w: rw, h: rh },
                90, 1, ls, col ? col.hex : '#1c2230',
                (parseInt(pcs.fontWeight, 10) || 400) >= 700, /italic|oblique/.test(pcs.fontStyle));
        };
        for (const child of Array.from(parent.childNodes)) {
            if (child.nodeType === Node.TEXT_NODE) {
                const text = child.textContent || '';
                for (let i = 0; i < text.length; i++) {
                    const ch = text[i];
                    if (!ch.trim()) { flushSideways(); continue; }
                    if (isCJK(ch)) {
                        flushSideways();
                        range.setStart(child, i); range.setEnd(child, i + 1);
                        const r = relRect(range);
                        if (r.w < 0.5 || r.h < 0.5) continue;
                        const pcs = getComputedStyle(parent as Element);
                        const col = parseCssColor(pcs.color);
                        const mt = metricsOf(ch);
                        const baseline = (r.h - (mt.fa + mt.fd)) / 2 + mt.fa;
                        const box: Box = {
                            x: r.x + (r.w - fs) / 2,
                            y: r.y + (r.h - (mt.ia + mt.id)) / 2 - (baseline - mt.ia),
                            w: fs, h: r.h
                        };
                        makeText(ch, box, 0, Math.max(1, r.h / fs), 0, col ? col.hex : '#1c2230',
                            (parseInt(pcs.fontWeight, 10) || 400) >= 700, /italic|oblique/.test(pcs.fontStyle));
                    } else {
                        if (pendingSideways && pendingSideways.node === child && pendingSideways.end === i) pendingSideways.end = i + 1;
                        else { flushSideways(); pendingSideways = { node: child as Text, start: i, end: i + 1 }; }
                    }
                }
            } else if (child.nodeType === Node.ELEMENT_NODE) {
                flushSideways();
                const ce = child as Element;
                const ccs = getComputedStyle(ce);
                if (ccs.display !== 'none' && ccs.visibility !== 'hidden') {
                    const b = relBox(ce, base);
                    const bg = buildFillFromBg(ccs, b);
                    if (bg && b.w > 0.5 && b.h > 0.5) {
                        const rect = buildElement('rect', round2(b.x), round2(b.y));
                        rect.w = round2(b.w); rect.h = round2(b.h);
                        rect.zIndex = z++; rect.opacity = opacity;
                        rect.fill = bg;
                        rect.name = '高亮 · ' + label;
                        out.push(rect);
                    }
                    walkNodes(ce);
                }
            }
        }
        flushSideways();
    };
    walkNodes(node);
    return out;
}

/** 行内 <em> 带背景块或描边字时拆为独立可编辑元素（反白块 / 空心字） */
function buildSpecialInlineEms(
    node: Element, base: DOMRect, opacity: number, zBase: number, label: string
): { elements: CanvasElement[]; skip: Set<Element>; z: number } {
    const skip = new Set<Element>();
    const elements: CanvasElement[] = [];
    let z = zBase;
    node.querySelectorAll('em').forEach(em => {
        const cs = getComputedStyle(em) as CSSStyleDeclaration & { webkitTextStrokeWidth?: string; webkitTextStrokeColor?: string };
        const emBox = relBox(em, base);
        const bgFill = buildFillFromBg(cs, { x: 0, y: 0, w: emBox.w, h: emBox.h });
        const strokeW = parseFloat(cs.webkitTextStrokeWidth || '0') || 0;
        if (!bgFill && !(strokeW > 0)) return;
        skip.add(em);
        const padL = parseFloat(cs.paddingLeft) || 0, padR = parseFloat(cs.paddingRight) || 0;
        const padT = parseFloat(cs.paddingTop) || 0, padB = parseFloat(cs.paddingBottom) || 0;
        const fs = parseFloat(cs.fontSize) || 24;
        const lh = parseFloat(cs.lineHeight);
        const linePx = Number.isFinite(lh) ? lh : fs * 1.2;
        const ls = parseFloat(cs.letterSpacing);
        // inline-block 用内边距盒；纯 inline 元素的 getBoundingClientRect 为字体盒（含负半行距），需还原到行盒
        const contentBox: Box = /inline-block/.test(cs.display)
            ? { x: emBox.x + padL, y: emBox.y + padT,
                w: Math.max(1, emBox.w - padL - padR), h: Math.max(1, emBox.h - padT - padB) }
            : { x: emBox.x, y: emBox.y + Math.max(0, (emBox.h - linePx) / 2), w: emBox.w, h: linePx };
        const col = parseCssColor(cs.color);
        if (bgFill) {
            const bgEl = buildElement('rect', round2(emBox.x), round2(emBox.y));
            bgEl.w = round2(emBox.w); bgEl.h = round2(emBox.h);
            bgEl.zIndex = z++; bgEl.opacity = opacity;
            bgEl.fill = bgFill;
            bgEl.name = '高亮 · ' + label;
            elements.push(bgEl);
        }
        const sc = strokeW > 0 ? parseCssColor(cs.webkitTextStrokeColor || cs.color) : null;
        const fillAlpha = col ? col.alpha : 1;
        const effAlpha = fillAlpha > 0.001 ? fillAlpha : (sc ? sc.alpha : 1);
        const tEl = buildElement('text', round2(contentBox.x), round2(contentBox.y));
        tEl.w = Math.max(1, round2(contentBox.w));
        tEl.h = Math.max(1, round2(contentBox.h));
        tEl.zIndex = z++; tEl.opacity = round2(opacity * effAlpha);
        tEl.legacyTextLayoutPreserved = true;
        if (fillAlpha > 0.001 && col) tEl.fill = makeFill({ mode: 'solid', color: col.hex, enabled: true });
        else tEl.fill.enabled = false;
        if (strokeW > 0) {
            tEl.stroke = { width: strokeW, color: sc ? sc.hex : '#000000', style: 'solid', align: 'center', gradient: null };
        }
        const w = parseInt(cs.fontWeight, 10) || 400;
        tEl.text = {
            runs: [{ text: (em.textContent || '').replace(/\s+/g, ' '), bold: w >= 700,
                italic: /italic|oblique/.test(cs.fontStyle), underline: /underline/.test(cs.textDecorationLine),
                color: col && col.alpha > 0.001 ? col.hex : '' }],
            fontSize: fs, fontFamily: mapFontFamily(cs), fontWeight: mapFontWeight(cs),
            lineHeight: Number.isFinite(lh) ? lh / fs : 1.2,
            lineSpacing: 0, letterSpacing: Number.isFinite(ls) ? ls : 0,
            paraSpacing: 0, indent: 0, align: 'left', sizeMode: 'fixed'
        };
        tEl.name = '文字 · ' + (em.textContent || '').trim().slice(0, 18);
        elements.push(tEl);
    });
    return { elements, skip, z };
}

/** 将 repeating-linear-gradient 逐周期绘制为可编辑图片（编辑器渐变色标上限 8 个） */
async function bakeRepeatingGradient(cs: CSSStyleDeclaration, box: Box): Promise<string | null> {
    const parsed = parseRepeatingLinearGradient(cs.backgroundImage, box);
    if (!parsed) return null;
    const cv = document.createElement('canvas');
    cv.width = Math.max(1, Math.round(box.w));
    cv.height = Math.max(1, Math.round(box.h));
    const ctx = cv.getContext('2d');
    if (!ctx) return null;
    const rad = parsed.angle * Math.PI / 180;
    const ux = Math.sin(rad), uy = -Math.cos(rad);
    const px = -uy, py = ux;
    const len = Math.abs(box.w * ux) + Math.abs(box.h * uy) || 1;
    const cx = box.w / 2, cy = box.h / 2;
    const periodPx = parsed.period / 100 * len;
    const startPx = parsed.start / 100 * len - len / 2;
    const ts = [[0, 0], [box.w, 0], [0, box.h], [box.w, box.h]]
        .map(([x, y]) => (x - cx) * ux + (y - cy) * uy);
    const kMin = Math.floor((Math.min(...ts) - startPx) / periodPx) - 1;
    const kMax = Math.ceil((Math.max(...ts) - startPx) / periodPx) + 1;
    const big = len * 2;
    for (let k = kMin; k <= kMax; k++) {
        const t0 = startPx + k * periodPx, t1 = t0 + periodPx;
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(cx + ux * t0 - px * big, cy + uy * t0 - py * big);
        ctx.lineTo(cx + ux * t0 + px * big, cy + uy * t0 + py * big);
        ctx.lineTo(cx + ux * t1 + px * big, cy + uy * t1 + py * big);
        ctx.lineTo(cx + ux * t1 - px * big, cy + uy * t1 - py * big);
        ctx.closePath();
        ctx.clip();
        const g = ctx.createLinearGradient(cx + ux * t0, cy + uy * t0, cx + ux * t1, cy + uy * t1);
        parsed.stops.forEach(s => g.addColorStop(
            Math.max(0, Math.min(1, s.pos / parsed.period)),
            hexToRgba(s.color, s.alpha ?? 1)));
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, cv.width, cv.height);
        ctx.restore();
    }
    return cv.toDataURL('image/png');
}

async function buildElementsFromDom(doc: Document, poster: HTMLElement, zBase: number, qrText = ''): Promise<CanvasElement[]> {
    const base = poster.getBoundingClientRect();
    const posterCs = getComputedStyle(poster);
    const out: CanvasElement[] = [];
    const normalLineHeight = makeNormalLineHeight(poster);
    let z = zBase;

    const pushRect = (box: Box, fill: Fill | null, opts: {
        opacity?: number; radius?: number; radii?: [number, number, number, number]; borders?: Borders; name?: string;
        rotation?: number; shadow?: { x: number; y: number; blur: number; color: string; opacity: number };
        outerStroke?: { color: string; width: number; opacity: number };
    } = {}) => {
        if (box.w < 0.5 || box.h < 0.5) return;
        const borders = opts.borders;
        const sym = borders ? symmetricBorder(borders) : null;
        // 四角圆角不一致（如 370px 370px 0 0 的拱门框）→ 精确的原生闭合曲线
        const radii = opts.radii;
        if (radii && hasAsymmetricRadii(radii)) {
            const el = buildRoundedRectCurve(box, radii, fill, sym, z++,
                opts.name || '色块', opts.opacity ?? 1, opts.rotation ?? 0);
            if (opts.shadow) {
                el.shadow = { enabled: true, type: 'drop', x: opts.shadow.x, y: opts.shadow.y,
                    blur: opts.shadow.blur, color: opts.shadow.color, opacity: opts.shadow.opacity };
            }
            out.push(el);
            return;
        }
        // 非对称边框（如二维码角标 L 形边）拆成四条可编辑细色块
        if (borders && !sym && Object.values(borders).some(Boolean)) {
            const sides: [BorderSide | null, Box][] = [
                [borders.top, { x: box.x, y: box.y, w: box.w, h: borders.top?.width || 0 }],
                [borders.right, { x: box.x + box.w - (borders.right?.width || 0), y: box.y, w: borders.right?.width || 0, h: box.h }],
                [borders.bottom, { x: box.x, y: box.y + box.h - (borders.bottom?.width || 0), w: box.w, h: borders.bottom?.width || 0 }],
                [borders.left, { x: box.x, y: box.y, w: borders.left?.width || 0, h: box.h }]
            ];
            sides.forEach(([side, sb], idx) => {
                if (!side) return;
                pushRect(sb, makeFill({ mode: 'solid', color: side.color, alpha: round2(side.alpha) }),
                    { opacity: opts.opacity, name: (opts.name || '色块') + ' · 边' + idx });
            });
            return;
        }
        const el = buildElement('rect', box.x, box.y);
        el.w = box.w; el.h = box.h;
        el.zIndex = z++;
        el.opacity = opts.opacity ?? 1;
        el.borderRadius = opts.radius ?? 0;
        if (opts.rotation) el.rotation = opts.rotation;
        if (fill) el.fill = fill;
        else el.fill.enabled = false;
        if (sym) {
            el.stroke.color = sym.color;
            el.stroke.width = sym.width;
            el.stroke.align = 'inside';
            el.stroke.style = sym.style === 'dashed' ? 'dashed' : sym.style === 'dotted' ? 'dotted' : 'solid';
        }
        // 实心外框阴影（blur=0 且 spread>0）→ 居外描边
        if (opts.outerStroke && opts.outerStroke.width > 0) {
            el.stroke.color = opts.outerStroke.color;
            el.stroke.width = opts.outerStroke.width;
            el.stroke.align = 'outside';
            el.stroke.style = 'solid';
        }
        if (opts.shadow) {
            el.shadow = { enabled: true, type: 'drop', x: opts.shadow.x, y: opts.shadow.y,
                blur: opts.shadow.blur, color: opts.shadow.color, opacity: opts.shadow.opacity };
        }
        el.name = opts.name || '色块 ' + (out.length + 1);
        out.push(el);
    };

    // 底板
    const posterFill = buildFillFromBg(posterCs, { x: 0, y: 0, w: base.width, h: base.height });
    if (posterFill) pushRect({ x: 0, y: 0, w: base.width, h: base.height }, posterFill, { name: '背景' });

    const walk = async (node: Element, parentRot = 0): Promise<void> => {
        const tag = node.tagName.toLowerCase();
        if (tag === 'script' || tag === 'style' || tag === 'link' || tag === 'meta' || tag === 'noscript') return;
        const cs = getComputedStyle(node);
        const box = relBox(node, base);
        if (!isVisible(cs, box)) return;
        const opacity = parseFloat(cs.opacity) || 1;
        const name = (node.getAttribute('data-slot') || node.className || tag).toString().trim().split(/\s+/)[0] || tag;
        const tf = parseTransform(cs);
        const rot = parentRot + tf.rot;

        // 1) 图片元素：按 object-fit/position/filter/transform + 容器裁切精确烘焙
        if (tag === 'img') {
            const img = node as HTMLImageElement;
            const baked = await bakeImageInClip(img, cs, poster, base);
            let dataURL = baked?.dataURL || null;
            let imgX = baked?.box.x ?? box.x;
            let imgY = baked?.box.y ?? box.y;
            let imgW = baked?.box.w ?? box.w;
            let imgH = baked?.box.h ?? box.h;
            let fit: ImageFit = 'fill';
            if (!dataURL) {
                const src = img.currentSrc || img.src;
                if (src) {
                    const data = await fetchImageAsDataURL(new URL(src, doc.baseURI).href, cs.filter);
                    if (data) {
                        dataURL = data.dataURL;
                        const tfImg = parseTransform(cs);
                        imgX += tfImg.tx; imgY += tfImg.ty;
                        fit = mapObjectFit(cs.objectFit);
                    }
                }
            }
            if (dataURL) {
                const assetId = uid('img');
                if (await putAsset(assetId, dataURL)) {
                    const el = buildElement('image', imgX, imgY);
                    el.w = imgW; el.h = imgH;
                    el.zIndex = z++;
                    el.opacity = opacity;
                    el.image = { assetId, originalAssetId: assetId, crop: null, fit };
                    el.name = '图片 · ' + name;
                    out.push(el);
                }
            }
            return;
        }

        // 2) 背景 / 边框 / 伪元素装饰
        const shapeBox = cssBox(cs, box, tf);
        const bgImage = cs.backgroundImage;
        const unsupportedGradient = bgImage && bgImage !== 'none' && /gradient/.test(bgImage) &&
            !parseLinearGradient(bgImage, shapeBox) && !parseRadialGradient(bgImage, shapeBox);
        if (unsupportedGradient) {
            const dataURL = /repeating-linear-gradient/.test(bgImage)
                ? await bakeRepeatingGradient(cs, shapeBox)
                : null;
            if (dataURL) {
                const assetId = uid('img');
                if (await putAsset(assetId, dataURL)) {
                    const el = buildElement('image', shapeBox.x, shapeBox.y);
                    el.w = shapeBox.w; el.h = shapeBox.h;
                    el.zIndex = z++; el.opacity = opacity;
                    el.borderRadius = radiusOf(cs, shapeBox);
                    el.image = { assetId, originalAssetId: assetId, crop: null, fit: 'fill' };
                    el.name = '渐变底 · ' + name;
                    out.push(el);
                }
            }
        }
        const fill = unsupportedGradient ? null : buildFillFromBg(cs, shapeBox);
        const borders = bordersOf(cs);
        const radius = radiusOf(cs, shapeBox);
        const radii = radiiOf(cs, shapeBox);
        // clip-path: polygon(...) 斜切色块 → 填充多边形 curve（可编辑）
        const clipPoly = parseClipPolygon(cs, shapeBox);
        if (clipPoly && fill) {
            const el = buildPolygonCurve(clipPoly, fill, z++, name);
            el.opacity = opacity;
            out.push(el);
            // 继续遍历子节点（斜切色带内往往含标题文字）；不再重复生成矩形背景
            for (const which of ['::before', '::after'] as const) {
                const pd = pseudoDecor(node, which, shapeBox);
                if (pd) pushRect(pd.box, pd.fill, { opacity: pd.opacity * opacity, borders: pd.borders,
                    radius: pd.radius, radii: pd.radii,
                    rotation: parseTransform(getComputedStyle(node, which)).rot, name: '装饰 · ' + name });
            }
            for (const child of Array.from(node.children)) await walk(child, rot);
            return;
        }
        const shadowCs = cs.boxShadow;
        let shadow: { x: number; y: number; blur: number; color: string; opacity: number } | undefined;
        let outerStroke: { color: string; width: number; opacity: number } | undefined;
        const parsedShadow = parseBoxShadow(shadowCs);
        if (parsedShadow) {
            if (parsedShadow.kind === 'outer') {
                // 实心外框阴影：转成居外描边（阴影本身在画布上无效）
                outerStroke = { color: parsedShadow.color, width: parsedShadow.spread, opacity: parsedShadow.alpha };
            } else {
                shadow = { x: parsedShadow.x, y: parsedShadow.y, blur: parsedShadow.blur, color: parsedShadow.color, opacity: parsedShadow.alpha };
            }
        }
        // 二维码占位区：填入真实可编辑矢量二维码，替代纯文字 "QR"
        if (qrText && node.matches('.qr-box')) {
            const plate = cssBox(cs, box, tf);
            pushRect(plate, fill, { opacity, radius, radii, borders, name: '二维码底板 · ' + name });
            const qrColor = borders.top?.color || (parseCssColor(cs.color)?.hex) || '#1c2230';
            const qrEls = buildQrVectorElements(qrText, plate, qrColor, z, opacity);
            z += qrEls.length;
            out.push(...qrEls);
            return;
        }
        // 只有自身有视觉样式才生成色块，避免纯布局容器重复叠加
        if (fill || Object.values(borders).some(Boolean) || outerStroke) {
            pushRect(shapeBox, fill, { opacity, radius, radii, borders, shadow, outerStroke, rotation: rot, name });
        }
        // 伪元素装饰
        for (const which of ['::before', '::after'] as const) {
            const pd = pseudoDecor(node, which, shapeBox);
            if (pd) pushRect(pd.box, pd.fill, { opacity: pd.opacity * opacity, borders: pd.borders,
                radius: pd.radius, radii: pd.radii,
                rotation: parseTransform(getComputedStyle(node, which)).rot, name: '装饰 · ' + name });
        }

        // 3) 文本：仅当元素是「文本叶子」（含直接文本/行内子元素，无块级子元素）
        let runs: TextRun[] = [];
        let skipEms: Set<Element> | undefined;
        if (isTextLeaf(node)) {
            const special = buildSpecialInlineEms(node, base, opacity, z, name);
            if (special.elements.length) {
                out.push(...special.elements);
                z = special.z;
                skipEms = special.skip;
            }
            const rawRuns: TextRun[] = [];
            collectTextRuns(node, cs, rawRuns, skipEms);
            runs = mergeRuns(rawRuns);
        }
        const hasText = runs.some(r => r.text.trim());
        if (hasText) {
            const vertical = /vertical/.test(cs.writingMode);
            if (vertical) {
                const vertEls = buildVerticalTextElements(node, cs, base, opacity, z, name);
                z += vertEls.length;
                out.push(...vertEls);
                return;
            }
            const fs = parseFloat(cs.fontSize) || 24;
            const lhPx = parseFloat(cs.lineHeight);
            const lineHeight = Number.isFinite(lhPx) && fs > 0
                ? lhPx / fs
                : normalLineHeight(cs) / fs;
            const ls = parseFloat(cs.letterSpacing);
            const tBox = cssBox(cs, box, tf);
            let align = mapAlign(cs);
            // nowrap 且为收缩贴合宽度时，按真实字体度量补足宽度，防止末字掉行；同时按对齐锚点补偿 x
            if (/nowrap/.test(cs.whiteSpace) && !runs.some(r => r.text.includes('\n'))) {
                const spacing = Number.isFinite(ls) ? ls : 0;
                const m = doc.defaultView?.document.createElement('canvas').getContext('2d');
                if (m) m.font = `${mapFontWeight(cs)} ${fs}px ${mapFontFamily(cs)}`;
                let est = 0;
                for (const r of runs) {
                    for (const ch of r.text) {
                        est += (m ? m.measureText(ch).width : fs * (/[\u2e80-\u9fff]/.test(ch) ? 1 : 0.6)) + spacing;
                    }
                }
                const need = est + Math.max(6, fs * 0.2);
                if (need > tBox.w) {
                    const delta = need - tBox.w;
                    if (align === 'center') tBox.x -= delta / 2;
                    else if (align === 'right') tBox.x -= delta;
                    tBox.w = need;
                }
            }
            const el = buildElement('text', tBox.x, tBox.y);
            el.w = tBox.w;
            el.h = tBox.h;
            if (rot) el.rotation = rot;
            el.zIndex = z++;
            el.opacity = opacity;
            el.legacyTextLayoutPreserved = true;
            const col = parseCssColor(cs.color);
            el.opacity = round2(opacity * (col ? col.alpha : 1));
            el.fill = makeFill({ mode: 'solid', color: col ? col.hex : '#1c2230', enabled: true });
            let y = tBox.y;
            let h = tBox.h;
            // flex/grid 容器内匿名文本被 place-items:center / align-items:center 居中
            if ((cs.display === 'flex' || cs.display === 'inline-flex' || cs.display === 'grid') &&
                /center/.test(cs.alignItems) && (/center/.test(cs.justifyContent) || /center/.test(cs.justifyItems)) &&
                node.textContent?.trim()) {
                align = 'center';
                const inkH = Math.min(tBox.h, fs * lineHeight);
                y = tBox.y + (tBox.h - inkH) / 2;
                h = inkH;
                el.y = round2(y);
                el.h = round2(h);
            } else {
                // 紧行高时大写重音/升部可能越出行盒：向上扩展元素框而不移动基线，避免 .text-content 裁切
                // 与 renderer 的 textInkFit 同公式计算 padTop：保留该 padding 并向上扩框，基线不变且升部不被裁切
                const tm = doc.defaultView?.document.createElement('canvas').getContext('2d');
                if (tm) {
                    const fm0 = tm.font;
                    const lhPx = fs * lineHeight;
                    let baseline = 0, inkAsc = 0;
                    const fontSet = new Set<string>([`${mapFontWeight(cs)} ${fs}px ${mapFontFamily(cs)}`]);
                    for (const r of runs) if (r.text) fontSet.add(`${r.bold ? 700 : mapFontWeight(cs)} ${fs}px ${mapFontFamily(cs)}`);
                    for (const f of fontSet) {
                        tm.font = f;
                        const m = tm.measureText('中文Hg');
                        const fa = m.fontBoundingBoxAscent || fs * 0.85, fd = m.fontBoundingBoxDescent || fs * 0.15;
                        baseline = Math.max(baseline, (lhPx - fa - fd) / 2 + fa);
                    }
                    for (const r of runs) {
                        if (!r.text.trim()) continue;
                        tm.font = `${r.bold ? 700 : mapFontWeight(cs)} ${fs}px ${mapFontFamily(cs)}`;
                        inkAsc = Math.max(inkAsc, tm.measureText(r.text).actualBoundingBoxAscent || 0);
                    }
                    tm.font = fm0;
                    const padTop = Math.max(0, inkAsc - baseline);
                    if (padTop > 0) {
                        el.y = round2(el.y - padTop); el.h = round2(el.h + padTop);
                        el.legacyTextLayoutPreserved = false;
                    }
                }
            }
            el.text = {
                runs,
                fontSize: fs,
                fontFamily: mapFontFamily(cs),
                fontWeight: mapFontWeight(cs),
                lineHeight,
                lineSpacing: 0,
                letterSpacing: Number.isFinite(ls) ? ls * SCALE : 0,
                paraSpacing: 0,
                indent: parseFloat(cs.textIndent) || 0,
                align,
                sizeMode: 'fixed'
            };
            el.name = '文字 · ' + (runs.map(r => r.text).join('').trim().slice(0, 18) || name);
            out.push(el);
            return; // 文本节点不再深入
        }

        for (const child of Array.from(node.children)) await walk(child, rot);
    };

    // 从 poster 子元素开始遍历（底板已单独生成），避免重复叠加
    for (const child of Array.from(poster.children)) await walk(child);
    return out;
}

/** 等待 iframe 内字体与图片全部就绪 */
async function waitForRender(win: Window, doc: Document): Promise<void> {
    await new Promise<void>(resolve => {
        if (doc.readyState === 'complete') resolve();
        else win.addEventListener('load', () => resolve(), { once: true });
    });
    try { await doc.fonts.ready; } catch { /* 忽略 */ }
    const imgs = Array.from(doc.images);
    await Promise.all(imgs.map(im => im.complete ? Promise.resolve() :
        new Promise<void>(res => { im.addEventListener('load', () => res(), { once: true });
            im.addEventListener('error', () => res(), { once: true }); })));
    await new Promise(r => setTimeout(r, 60));
}

export interface TemplateConvertOptions {
    /** 二维码内容：填入后模板内的 .qr-box 占位会替换为真实可编辑矢量二维码（留空保留原 "QR" 文字） */
    qrText?: string;
}

/**
 * 将模板 HTML 渲染并拆分为画布原生元素。
 * @param srcUrl 相对 public/templates/src 的 HTML URL（含 ?demo=&palette=）
 * @param scale 导入缩放比例（相对模板真实尺寸）
 * @param originX / originY 导入后左上角的画布坐标
 * @param tplW / tplH 模板真实宽高（不再写死 1080×1920）
 */
export async function convertTemplateToElements(
    srcUrl: string, scale: number, originX: number, originY: number, zBase = 1,
    tplW = 1080, tplH = 1920, opts: TemplateConvertOptions = {}
): Promise<ConvertedTemplate | null> {
    await ensureTemplateFonts();
    const abs = new URL('./templates/src/' + srcUrl, document.baseURI).href;
    // 用真实 iframe src 渲染，保留 ?demo=&palette= 查询参数与相对资源路径
    const iframe = document.createElement('iframe');
    iframe.style.cssText = 'position:fixed;left:-99999px;top:0;'
        + `width:${Math.max(1, Math.round(tplW))}px;height:${Math.max(1, Math.round(tplH))}px;`
        + 'border:0;pointer-events:none;opacity:0;';
    iframe.setAttribute('aria-hidden', 'true');
    // 模板均为仓库内置静态 HTML：需要 allow-scripts 运行排版引擎、allow-same-origin 供宿主读取渲染后 DOM
    iframe.setAttribute('sandbox', 'allow-same-origin allow-scripts');
    document.body.appendChild(iframe);
    try {
        const loaded = new Promise<void>(resolve => {
            iframe.addEventListener('load', () => resolve(), { once: true });
            iframe.addEventListener('error', () => resolve(), { once: true });
        });
        iframe.src = abs;
        await loaded;
        const doc = iframe.contentDocument;
        const win = iframe.contentWindow;
        if (!doc || !win) return null;
        const fontStyle = doc.createElement('style');
        fontStyle.textContent = collectHostFontAliasCss();
        doc.head.appendChild(fontStyle);
        await waitForRender(win, doc);
        const poster = doc.querySelector('.poster') as HTMLElement | null;
        if (!poster) return null;
        const elements = await buildElementsFromDom(doc, poster, zBase, (opts.qrText || '').trim());
        // 统一缩放与平移到工作区
        elements.forEach(el => {
            el.x = Math.round((originX + el.x * scale) * 100) / 100;
            el.y = Math.round((originY + el.y * scale) * 100) / 100;
            el.w = Math.round(el.w * scale * 100) / 100;
            el.h = Math.round(el.h * scale * 100) / 100;
            if (el.type === 'text' && el.text) {
                el.text.fontSize = Math.round(el.text.fontSize * scale * 100) / 100;
                el.text.letterSpacing = Math.round(el.text.letterSpacing * scale * 100) / 100;
            }
            if (el.stroke) el.stroke.width = Math.round(el.stroke.width * scale * 100) / 100;
            if (el.borderRadius) el.borderRadius = Math.round(el.borderRadius * scale * 100) / 100;
            if (el.shadow && el.shadow.enabled) {
                el.shadow.x = Math.round(el.shadow.x * scale * 100) / 100;
                el.shadow.y = Math.round(el.shadow.y * scale * 100) / 100;
                el.shadow.blur = Math.round(el.shadow.blur * scale * 100) / 100;
            }
        });
        return { elements, width: poster.offsetWidth * scale, height: poster.offsetHeight * scale };
    } finally {
        iframe.remove();
    }
}
