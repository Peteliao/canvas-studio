/* 多选 / 整组选中框的纯几何决策：挑出唯一承载缩放手柄的代表元素（零运行时依赖） */
import type { CanvasElement, AABB } from './types';

/**
 * 优先选择与整体选区 AABB 完全贴合的元素（如二维码背景底板），其次面积最大且未锁定的元素。
 * 其余成员仍保持选中语义与整体变换，但不渲染各自的密集手柄。
 */
export function pickChromeRepresentative(
    ids: readonly string[],
    getEl: (id: string) => CanvasElement | null,
    getAABB: (el: CanvasElement) => AABB,
    box: AABB | null
): string | null {
    if (ids.length === 1) return ids[0];
    let best: string | null = null, bestScore = -Infinity;
    for (const id of ids) {
        const el = getEl(id);
        if (!el || el.locked) continue;
        const a = getAABB(el);
        const area = Math.max(0, a.w * a.h);
        const fit = box
            ? 1 - (Math.abs(a.left - box.left) + Math.abs(a.top - box.top) + Math.abs(a.w - box.w) + Math.abs(a.h - box.h)) / Math.max(1, box.w + box.h)
            : 0;
        const score = fit * 1e9 + area;
        if (score > bestScore) { bestScore = score; best = id; }
    }
    return best;
}
