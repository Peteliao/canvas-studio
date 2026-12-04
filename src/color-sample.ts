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
