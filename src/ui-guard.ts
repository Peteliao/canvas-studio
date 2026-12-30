/* 画布事件穿透防护：区分「界面控件」与「画布内容」。
 * 结构规则优先：凡是不在 #viewport 内的元素（顶栏、工具架、检查器、状态栏、页条、弹窗、
 * 更新提示条，以及各种挂到 body 的浮层/菜单）一律视为界面，不参与画布命中，
 * 避免新增浮层时因为漏写 class 名单而再次出现点击穿透选中后方物件。 */

/** 位于 #viewport 内部、但属于界面控件而非画布内容的浮层 */
const VIEWPORT_CHROME_SELECTORS = [
    '.selection-tools',
    '.fit-float',
    '.measure-tag',
    '.guide-ctrl',
    '.style-brush-menu',
    '.shape-convert-menu'
];

/** 判断指针事件目标是否属于界面 UIKit（应拦截，不穿透到画布） */
export function isCanvasChromeTarget(target: EventTarget | null | undefined): boolean {
    const el = target as Element | null;
    if (!el || typeof el.closest !== 'function') return false;
    if (!el.closest('#viewport')) return true;
    return VIEWPORT_CHROME_SELECTORS.some(sel => !!el.closest(sel));
}
