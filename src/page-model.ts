/* 多页面模型公共纯函数：导出/打包/资源收集/签名/重映射共用，零 DOM 与零运行时依赖 */
import type { CanvasConfig, CanvasElement, DocumentPage, Model } from './types';

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const num = (v: number | undefined, fallback: number): number => typeof v === 'number' && Number.isFinite(v) ? v : fallback;

/** 与 geometry.elementFrameToWorld 一致的旋转/倾斜感知 AABB，避免把共享逻辑拉进循环依赖 */
function boundsOf(el: CanvasElement): { left: number; top: number; right: number; bottom: number } {
    const h = el.type === 'line' ? Math.max(1, el.line?.width || 1) : el.h;
    const rad = num(el.rotation, 0) * Math.PI / 180, cos = Math.cos(rad), sin = Math.sin(rad);
    const kx = Math.tan(num(el.skewX, 0) * Math.PI / 180), ky = Math.tan(num(el.skewY, 0) * Math.PI / 180);
    const px = num(el.pivotX, 0.5) * el.w, py = num(el.pivotY, 0.5) * h;
    let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
    for (const [lx, ly] of [[0, 0], [el.w, 0], [el.w, h], [0, h]]) {
        const dx = lx - px, dy = ly - py;
        const sx = dx + kx * dy, sy = dy + ky * dx;
        const x = el.x + px + sx * cos - sy * sin, y = el.y + py + sx * sin + sy * cos;
        left = Math.min(left, x); top = Math.min(top, y); right = Math.max(right, x); bottom = Math.max(bottom, y);
    }
    return { left, top, right, bottom };
}

export function uniqueById(list: readonly CanvasElement[]): CanvasElement[] {
    const seen = new Set<string>();
    const out: CanvasElement[] = [];
    for (const el of list) {
        if (seen.has(el.id)) continue;
        seen.add(el.id);
        out.push(el);
    }
    return out;
}

/** 元素旋转后的 AABB 与画布无交集（含 1px 容差）即视为画布外物件 */
export function isOutsideCanvas(el: CanvasElement, canvas: CanvasConfig): boolean {
    const b = boundsOf(el);
    const eps = 1;
    return b.right <= eps || b.bottom <= eps || b.left >= canvas.w - eps || b.top >= canvas.h - eps;
}

export function partitionSharedElements(elements: readonly CanvasElement[], canvas: CanvasConfig): { pageElements: CanvasElement[]; shared: CanvasElement[] } {
    const pageElements: CanvasElement[] = [], shared: CanvasElement[] = [];
    elements.forEach(el => (isOutsideCanvas(el, canvas) ? shared : pageElements).push(el));
    return { pageElements, shared };
}

/** 将顶层当前页元素按画布边界拆分：画布外物件归入共享层，其余写回当前页 */
export function syncSharedFromActive(model: Model): void {
    if (!model.pages?.length) return;
    const active = model.pages.find(page => page.id === model.activePageId) || model.pages[0];
    active.canvas = clone(model.canvas);
    const { pageElements, shared } = partitionSharedElements(model.elements, model.canvas);
    active.elements = clone(pageElements);
    active.guides = clone(model.guides || []);
    model.sharedElements = clone(uniqueById(shared));
    model.activePageId = active.id;
}

/** 切页 / 载入快照后把共享物件合并进当前顶层元素列表，供渲染、命中与图层面板统一使用 */
export function mergeSharedIntoActive(model: Model): void {
    if (!model.sharedElements?.length) return;
    const existing = new Set(model.elements.map(e => e.id));
    model.elements = uniqueById([...model.elements, ...model.sharedElements.filter(e => !existing.has(e.id))]).map(clone);
}

/** 旧项目迁移：各页中完全位于画布外的元素统一提取为跨页共享，并合并到当前页 */
export function migrateSharedElements(model: Model): void {
    if (!model.pages?.length) {
        const { shared } = partitionSharedElements(model.elements, model.canvas);
        model.sharedElements = uniqueById([...(model.sharedElements || []), ...shared]).map(clone);
        return;
    }
    const shared: CanvasElement[] = [...(model.sharedElements || [])];
    model.pages.forEach(page => {
        const part = partitionSharedElements(page.elements, page.canvas);
        page.elements = part.pageElements;
        shared.push(...part.shared);
    });
    const active = model.pages.find(page => page.id === model.activePageId) || model.pages[0];
    model.activePageId = active.id;
    model.canvas = clone(active.canvas);
    const top = partitionSharedElements(model.elements, model.canvas);
    shared.push(...top.shared);
    model.sharedElements = uniqueById(shared).map(clone);
    const sharedIds = new Set(model.sharedElements.map(e => e.id));
    model.elements = uniqueById([...top.pageElements.filter(e => !sharedIds.has(e.id)), ...model.sharedElements]).map(clone);
}

/** 将顶层当前页状态回写到 pages 中对应页，保证导出/打包包含最新编辑 */
export function syncActivePageToModel(model: Model): DocumentPage | null {
    const pages = model.pages;
    if (!pages?.length) return null;
    const active = pages.find(page => page.id === model.activePageId) || pages[0];
    active.canvas = clone(model.canvas);
    active.elements = clone(model.elements);
    active.guides = clone(model.guides || []);
    model.activePageId = active.id;
    // 共享物件随每一页一同导出/打包，保持「画布外物件所有页面共用」的语义
    if (model.sharedElements?.length) {
        const ids = new Set(model.sharedElements.map(e => e.id));
        pages.forEach(page => {
            page.elements = [...page.elements.filter(e => !ids.has(e.id)), ...clone(model.sharedElements!)];
        });
    }
    return active;
}

/** 当前页元素 + 组件定义元素 + 其他页面元素（跳过已镜像到顶层的当前页，避免重复计数） */
export function allModelElements(model: Pick<Model, 'elements' | 'components' | 'pages' | 'activePageId' | 'sharedElements'>): CanvasElement[] {
    const out: CanvasElement[] = [...model.elements, ...(model.sharedElements || [])];
    model.components?.forEach(component => out.push(...component.elements));
    model.pages?.forEach(page => {
        if (page.id === model.activePageId) return;
        out.push(...page.elements);
    });
    return uniqueById(out);
}

/** 按 zIndex 返回页面元素副本，供多页 PDF 导出保持一致图层顺序 */
export function sortedPageElements(page: DocumentPage): CanvasElement[] {
    return page.elements.slice().sort((a, b) => a.zIndex - b.zIndex);
}
