/* 吸管取色的像素工具：与 DOM / 渲染解耦，便于单元测试 */
import type { Point } from './types';

const byteHex = (n: number): string =>
    Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0').toUpperCase();

/** RGB 分量 → #RRGGBB */
export function rgbaToHex(r: number, g: number, b: number): string {
    return '#' + byteHex(r) + byteHex(g) + byteHex(b);
}

/** 从 RGBA 像素数据里取指定像素的 HEX；越界返回 null，完全透明视为取不到颜色 */
export function samplePixelHex(data: ArrayLike<number>, width: number, x: number, y: number): string | null {
    const w = Math.floor(width);
    const px = Math.floor(x), py = Math.floor(y);
    if (w <= 0 || px < 0 || py < 0) return null;
    const i = (py * w + px) * 4;
    if (i + 3 >= data.length) return null;
    if (data[i + 3] <= 2) return null;
    return rgbaToHex(data[i], data[i + 1], data[i + 2]);
}

/** 世界坐标 → 离屏取样画布像素坐标（scale 为离屏渲染倍率）；画布外返回 null */
export function worldToSamplePixel(world: Point, scale: number, width: number, height: number): { x: number; y: number } | null {
    if (!Number.isFinite(scale) || scale <= 0) return null;
    const x = Math.floor(world.x * scale), y = Math.floor(world.y * scale);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    if (x < 0 || y < 0 || x >= width || y >= height) return null;
    return { x, y };
}

/** 世界坐标是否落在画布范围内 */
export function insideCanvasWorld(world: Point, canvasW: number, canvasH: number): boolean {
    return world.x >= 0 && world.y >= 0 && world.x <= canvasW && world.y <= canvasH;
}

/** 解析 CSS 颜色（#rgb / #rrggbb / rgb() / rgba()）为 RGB；透明或无法解析返回 null */
export function parseCssColorRgb(raw: string): [number, number, number] | null {
    const s = (raw || '').trim();
    if (s.startsWith('#')) {
        const hex = s.slice(1);
        if (!/^[0-9a-f]{3}$|^[0-9a-f]{6}$/i.test(hex)) return null;
        const full = hex.length === 3 ? hex.split('').map(c => c + c).join('') : hex;
        return [parseInt(full.slice(0, 2), 16), parseInt(full.slice(2, 4), 16), parseInt(full.slice(4, 6), 16)];
    }
    const m = s.match(/^rgba?\(([^)]+)\)$/i);
    if (!m) return null;
    const parts = m[1].split(',').map(v => Number(v.trim()));
    if (parts.length < 3 || parts.slice(0, 3).some(v => !Number.isFinite(v))) return null;
    const alpha = parts.length > 3 && Number.isFinite(parts[3]) ? Math.max(0, Math.min(1, parts[3])) : 1;
    if (alpha <= 0.002) return null;
    // 半透明与白色合成，得到不透明的等效色
    const mix = (v: number): number => Math.max(0, Math.min(255, v)) * alpha + 255 * (1 - alpha);
    return [mix(parts[0]), mix(parts[1]), mix(parts[2])];
}

/**
 * 带底色的取色：取样画布在画板外是透明的，透明像素按舞台底色合成，
 * 得到用户实际看到的颜色。越界返回 null。
 */
export function samplePixelHexOver(data: ArrayLike<number>, width: number, x: number, y: number, background: [number, number, number]): string | null {
    const w = Math.floor(width);
    const px = Math.floor(x), py = Math.floor(y);
    if (w <= 0 || px < 0 || py < 0) return null;
    const i = (py * w + px) * 4;
    if (i + 3 >= data.length) return null;
    const a = Math.max(0, Math.min(1, data[i + 3] / 255));
    const mix = (v: number, idx: number): number => v * a + background[idx] * (1 - a);
    return rgbaToHex(mix(data[i], 0), mix(data[i + 1], 1), mix(data[i + 2], 2));
}

/**
 * 圆形放大镜的取样区域：以指针世界坐标为中心、按「相对屏幕的放大倍率」换算取样画布像素。
 * 返回值以取样画布像素为单位，供 ctx.drawImage 使用。
 */
export function loupeSourceRect(world: Point, sampleScale: number, zoom: number, loupeSize: number, magnify: number): { x: number; y: number; size: number } {
    const z = zoom > 0 ? zoom : 1;
    const m = magnify > 0 ? magnify : 1;
    const scale = sampleScale > 0 ? sampleScale : 1;
    const size = Math.max(1, (loupeSize / m / z) * scale);
    return { x: world.x * scale - size / 2, y: world.y * scale - size / 2, size };
}
