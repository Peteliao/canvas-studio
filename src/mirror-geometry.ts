/* 沿轴镜像的几何推导（纯函数）：θ'=2α−θ，倾角取反，flipY 翻转，再由内容锚点反推左上角 */
import { clamp, round2 } from './utils';
import { lineHeightFor } from './style';
import { elementLocalToWorld } from './geometry';
import type { CanvasElement, Point } from './types';

const DEG = Math.PI / 180;

export interface MirrorAxis { x: number; y: number; angle: number; }

/** 把单个物件沿世界轴反射（轴线过 (x,y)、方向角 angle） */
export function mirrorElementThroughAxis(el: CanvasElement, axis: MirrorAxis): void {
    const rad = axis.angle * DEG;
    const c2 = Math.cos(2 * rad), s2 = Math.sin(2 * rad);
    const reflect = (p: Point): Point => {
        const dx = p.x - axis.x, dy = p.y - axis.y;
        return { x: axis.x + dx * c2 + dy * s2, y: axis.y + dx * s2 - dy * c2 };
    };

    // 取内容局部 (0,0) 为参照点：反射后的世界位置必须与镜像变换后的落点一致
    const target = reflect(elementLocalToWorld(el, 0, 0));

    const h = el.type === 'line' ? lineHeightFor(el) : el.h;
    // 光照起点 / 目标点按同一镜像轴反射（先于几何重算读取，避免旋转后坐标错位）
    if (el.light) {
        if (el.light.origin) { const r = reflect(el.light.origin); el.light.origin = { x: round2(r.x), y: round2(r.y) }; }
        if (el.light.target) { const r = reflect(el.light.target); el.light.target = { x: round2(r.x), y: round2(r.y) }; }
    }
    const norm = ((2 * axis.angle - el.rotation) % 360 + 540) % 360 - 180;
    el.rotation = round2(norm);
    el.skewX = round2(clamp(-(el.skewX || 0), -85, 85));
    el.skewY = round2(clamp(-(el.skewY || 0), -85, 85));
    el.flipY = !el.flipY;

    const px = el.pivotX * el.w, py = el.pivotY * h;
    const ox = el.flipX ? el.w : 0, oy = el.flipY ? h : 0;
    const kx = Math.tan(clamp(el.skewX, -85, 85) * DEG);
    const ky = Math.tan(clamp(el.skewY, -85, 85) * DEG);
    const dx = ox - px, dy = oy - py;
    const sx = dx + kx * dy, sy = dy + ky * dx;
    const r = el.rotation * DEG, cos = Math.cos(r), sin = Math.sin(r);
    const vx = sx * cos - sy * sin, vy = sx * sin + sy * cos;
    el.x = round2(target.x - px - vx);
    el.y = round2(target.y - py - vy);
}
