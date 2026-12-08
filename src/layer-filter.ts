/* 图层筛选：关键词匹配与类型分类（纯函数，供图层列表与测试使用） */
import { TYPE_LABELS } from './constants';
import type { CanvasElement } from './types';

export type LayerTypeFilter = '' | 'image' | 'text' | 'line' | 'curve' | 'shape' | 'group' | 'component';

export const LAYER_TYPE_FILTER_LABELS: Record<Exclude<LayerTypeFilter, ''>, string> = {
    image: '图片',
    text: '文字',
    shape: '形状',
    line: '线条',
    curve: '曲线',
    group: '组合',
    component: '组件'
};

export function layerTypeOf(el: CanvasElement): Exclude<LayerTypeFilter, ''> {
    if (el.componentId) return 'component';
    if (el.type === 'image') return 'image';
    if (el.type === 'text') return 'text';
    if (el.type === 'line') return 'line';
    if (el.type === 'curve') return 'curve';
    if (el.groupId) return 'group';
    return 'shape';
}

export function matchesLayerFilter(el: CanvasElement, query: string, type: LayerTypeFilter = ''): boolean {
    if (type && layerTypeOf(el) !== type) return false;
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (el.name || '').toLowerCase().includes(q) || (TYPE_LABELS[el.type] || '').toLowerCase().includes(q);
}

/** 连续范围选择：返回 order 中 a 与 b 之间（含两端）的 id 列表；任一不在列表时返回 null */
export function rangeIds(order: readonly string[], a: string, b: string): string[] | null {
    const ia = order.indexOf(a), ib = order.indexOf(b);
    if (ia < 0 || ib < 0) return null;
    const [lo, hi] = ia <= ib ? [ia, ib] : [ib, ia];
    return order.slice(lo, hi + 1);
}
