/* CAD 标注四端共享绘制：SVG 标记与 Canvas 2D 指令全部来自 computeDimensionLayout */
import { computeDimensionLayout } from './dimension-core';
import type { DimensionCapMark, DimensionLayout } from './dimension-core';
import type { DimensionSpec } from './types';

const r2 = (v: number): number => Math.round(v * 1000) / 1000;
const esc = (s: string): string => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');

function capSvg(c: DimensionCapMark, color: string, dx = 0, dy = 0): string {
    const cx = c.x - dx, cy = c.y - dy;
    const rad = c.angle * Math.PI / 180;
    const cos = Math.cos(rad), sin = Math.sin(rad);
    const tx = (x: number, y: number): string => `${r2(cx + x * cos - y * sin)},${r2(cy + x * sin + y * cos)}`;
    const s = c.size, hw = s * 0.3;
    if (c.style === 'arrow') {
        return `<polygon points="${tx(0, 0)} ${tx(-s, -hw)} ${tx(-s, hw)}" fill="${color}"/>`;
    }
    if (c.style === 'arrowOpen') {
        return `<polyline points="${tx(-s, -hw)} ${tx(0, 0)} ${tx(-s, hw)}" fill="none" stroke="${color}" stroke-width="${r2(c.width)}" stroke-linejoin="round"/>`;
    }
    if (c.style === 'tick') {
        const t = s * 0.46;
        return `<line x1="${tx(-t, -t).replace(',', '" y1="')}" x2="${tx(t, t).replace(',', '" y2="')}" stroke="${color}" stroke-width="${r2(c.width * 1.4)}"/>`;
    }
    return `<circle cx="${r2(cx)}" cy="${r2(cy)}" r="${r2(s * 0.28)}" fill="${color}"/>`;
}

/** 生成 SVG 片段（编辑器 DOM 层与矢量导出共用），坐标整体平移 -dx,-dy */
export function dimensionSvgMarkup(spec: DimensionSpec, dx = 0, dy = 0, colorOverride?: string): string {
    const l = computeDimensionLayout(spec);
    const color = colorOverride || spec.color;
    const out: string[] = [];
    for (const s of l.lines) {
        const dash = s.dash.length ? ` stroke-dasharray="${s.dash.map(r2).join(' ')}"` : '';
        out.push(`<line x1="${r2(s.x1 - dx)}" y1="${r2(s.y1 - dy)}" x2="${r2(s.x2 - dx)}" y2="${r2(s.y2 - dy)}" stroke="${color}" stroke-width="${r2(s.width)}"${dash}/>`);
    }
    for (const a of l.arcs) {
        const sweep = a.a1 - a.a0;
        const large = Math.abs(sweep) > Math.PI ? 1 : 0;
        const dir = sweep >= 0 ? 1 : 0;
        const x0 = a.cx + Math.cos(a.a0) * a.r, y0 = a.cy + Math.sin(a.a0) * a.r;
        const x1 = a.cx + Math.cos(a.a1) * a.r, y1 = a.cy + Math.sin(a.a1) * a.r;
        out.push(`<path d="M ${r2(x0 - dx)} ${r2(y0 - dy)} A ${r2(a.r)} ${r2(a.r)} 0 ${large} ${dir} ${r2(x1 - dx)} ${r2(y1 - dy)}" fill="none" stroke="${color}" stroke-width="${r2(a.width)}"/>`);
    }
    for (const c of l.caps) {
        out.push(capSvg(c, color, dx, dy));
    }
    for (const t of l.texts) {
        const anchor = t.align === 'left' ? 'start' : t.align === 'right' ? 'end' : 'middle';
        out.push(`<text x="${r2(t.x - dx)}" y="${r2(t.y - dy)}" transform="rotate(${r2(t.angle)} ${r2(t.x - dx)} ${r2(t.y - dy)})"`
            + ` font-family="${esc(t.fontFamily)}" font-size="${r2(t.fontSize)}" fill="${color}" text-anchor="${anchor}"`
            + ` dominant-baseline="alphabetic">${esc(t.text)}</text>`);
    }
    return out.join('');
}

function capCanvas(ctx: CanvasRenderingContext2D, c: DimensionCapMark, color: string): void {
    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.rotate(c.angle * Math.PI / 180);
    const s = c.size, hw = s * 0.3;
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = c.width;
    ctx.lineJoin = 'round';
    if (c.style === 'arrow') {
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(-s, -hw); ctx.lineTo(-s, hw); ctx.closePath(); ctx.fill();
    } else if (c.style === 'arrowOpen') {
        ctx.beginPath(); ctx.moveTo(-s, -hw); ctx.lineTo(0, 0); ctx.lineTo(-s, hw); ctx.stroke();
    } else if (c.style === 'tick') {
        const t = s * 0.46;
        ctx.lineWidth = c.width * 1.4;
        ctx.beginPath(); ctx.moveTo(-t, -t); ctx.lineTo(t, t); ctx.stroke();
    } else {
        ctx.beginPath(); ctx.arc(0, 0, s * 0.28, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
}

/** Canvas 2D 绘制（PNG / PDF 与 SVG 共享同一布局结果） */
export function dimensionDrawCanvas(ctx: CanvasRenderingContext2D, spec: DimensionSpec, dx = 0, dy = 0, colorOverride?: string): void {
    const l: DimensionLayout = computeDimensionLayout(spec);
    const color = colorOverride || spec.color;
    ctx.save();
    ctx.translate(-dx, -dy);
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineCap = 'round';
    for (const s of l.lines) {
        ctx.lineWidth = s.width;
        ctx.setLineDash(s.dash);
        ctx.beginPath(); ctx.moveTo(s.x1, s.y1); ctx.lineTo(s.x2, s.y2); ctx.stroke();
    }
    ctx.setLineDash([]);
    for (const a of l.arcs) {
        ctx.lineWidth = a.width;
        ctx.beginPath(); ctx.arc(a.cx, a.cy, a.r, a.a0, a.a1, a.a1 < a.a0); ctx.stroke();
    }
    for (const c of l.caps) capCanvas(ctx, c, color);
    ctx.textBaseline = 'alphabetic';
    for (const t of l.texts) {
        ctx.save();
        ctx.translate(t.x, t.y);
        ctx.rotate(t.angle * Math.PI / 180);
        ctx.font = `${t.fontSize}px ${t.fontFamily}`;
        ctx.textAlign = t.align;
        ctx.fillStyle = color;
        const lines = t.text.split('\n');
        lines.forEach((ln, i) => ctx.fillText(ln, 0, i * t.fontSize * 1.25));
        ctx.restore();
    }
    ctx.restore();
}
