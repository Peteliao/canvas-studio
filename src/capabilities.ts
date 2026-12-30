/* 检查器通用能力声明表：基于当前选中集合（单选 / 多选求交集）统一驱动卡片显隐与禁用，
 * 取代 panel.ts / railstroke.ts / styles.ts 中散落的 isLine || isCurve 硬编码 */
import { supportsCornerTreatment } from './shapes';
import { supportsTransparency } from './transparency';
import type { CanvasElement } from './types';

export interface ElementCapabilities {
    /** 当前单选或多选全部为原生表格 */
    allTable: boolean;
    count: number;
    single: boolean;
    /** 单选或多选全部为同一类型 */
    allSameType: boolean;
    allText: boolean;
    allLine: boolean;
    allCurve: boolean;
    allLight: boolean;
    /** 全部为普通位图（非可编辑 SVG） */
    allBitmapImage: boolean;
    /** 填充卡片：纯色 / 渐变填充（形状、文字、闭合已填充曲线、可编辑 SVG） */
    canFill: boolean;
    /** 填充透明度（形状、文字、曲线、位图；线条与光照不支持） */
    canFillAlpha: boolean;
    /** 描边（形状、文字、线条、曲线、可编辑 SVG；光照与布尔结果不支持） */
    canStroke: boolean;
    /** 描边对齐（形状、文字、可编辑 SVG；线条与开放曲线不支持） */
    canStrokeAlign: boolean;
    /** 描边渐变类型（线条与形状支持；曲线走独立曲线描边控件） */
    canStrokeGradient: boolean;
    /** 线端形状（线条与曲线） */
    canStrokeLineCaps: boolean;
    /** 波浪线（仅线条） */
    canWavy: boolean;
    /** 通用角点区（11 种硬角形状，非光照） */
    canCornerRadius: boolean;
    /** 混合模式与元素不透明度（所有元素通用，含光照） */
    canBlendOpacity: boolean;
    /** 投影（光照由光照面板控制，禁用冲突投影） */
    canShadow: boolean;
    /** 透明渐变 */
    canTransparency: boolean;
}

function isBitmapImage(el: CanvasElement): boolean {
    return el.type === 'image' && !!el.image && !el.svgEditable;
}

/** 单个元素是否支持填充（纯色或渐变）；文字、形状、闭合已填充曲线、可编辑 SVG 支持 */
export function elCanFill(el: CanvasElement): boolean {
    if (el.light || el.type === 'line' || el.type === 'text' || el.type === 'table') return false;
    if (el.type === 'image') return !!el.svgEditable;
    if (el.type === 'curve') return !!(el.curve?.closed && el.curve?.filled);
    return el.type !== 'boolean';
}

/** 单个元素是否支持描边：文字、形状、线条/曲线、位图、可编辑 SVG（光照与旧布尔对象除外） */
export function elCanStroke(el: CanvasElement): boolean {
    // 表格底色 / 边框 / 字体均在「表格参数」卡片内控制，不参与通用填充描边
    return !el.light && el.type !== 'boolean' && el.type !== 'table';
}

/** 描边对齐：仅形状、文字、可编辑 SVG（线条与开放曲线不支持对齐） */
function elCanStrokeAlign(el: CanvasElement): boolean {
    return elCanStroke(el) && el.type !== 'line' && el.type !== 'curve';
}

/** 选中浮条「填充」快捷按钮：文字填文字颜色、闭合曲线可填充，其余沿用填充能力表 */
export function elQuickFillable(el: CanvasElement): boolean {
    if (el.locked) return false;
    if (el.type === 'text') return true;
    if (el.type === 'curve') return !!el.curve?.closed;
    return elCanFill(el);
}

/** 选中浮条「描边」快捷按钮：文字走填充色快捷入口，不重复提供描边按钮 */
export function elQuickStrokable(el: CanvasElement): boolean {
    return !el.locked && el.type !== 'text' && elCanStroke(el);
}

/** 选中物件是否有可用的快捷填充 / 描边入口（空选、全锁定或能力不齐时为 false） */
export function quickPaintCapabilities(els: readonly CanvasElement[]): { fill: boolean; stroke: boolean } {
    return {
        fill: els.length > 0 && els.every(elQuickFillable),
        stroke: els.length > 0 && els.every(elQuickStrokable)
    };
}

/** 基于选中集合求交集计算能力标志；空选时全部为 false */
export function elementCapabilities(els: readonly CanvasElement[]): ElementCapabilities {
    const cap: ElementCapabilities = {
        allTable: false,
        count: els.length,
        single: els.length === 1,
        allSameType: false,
        allText: false,
        allLine: false,
        allCurve: false,
        allLight: false,
        allBitmapImage: false,
        canFill: false,
        canFillAlpha: false,
        canStroke: false,
        canStrokeAlign: false,
        canStrokeGradient: false,
        canStrokeLineCaps: false,
        canWavy: false,
        canCornerRadius: false,
        canBlendOpacity: false,
        canShadow: false,
        canTransparency: false
    };
    if (!els.length) return cap;
    const first = els[0];
    cap.allSameType = els.every(e => e.type === first.type);
    cap.allTable = els.every(e => e.type === 'table');
    cap.allText = els.every(e => e.type === 'text');
    cap.allLine = els.every(e => e.type === 'line');
    cap.allCurve = els.every(e => e.type === 'curve');
    cap.allLight = els.every(e => !!e.light);
    cap.allBitmapImage = els.every(isBitmapImage);
    cap.canFill = els.every(elCanFill);
    cap.canFillAlpha = els.every(e => !e.light && e.type !== 'line' && e.type !== 'table');
    cap.canStroke = els.every(elCanStroke);
    cap.canStrokeAlign = els.every(elCanStrokeAlign);
    cap.canStrokeGradient = els.every(e => elCanStroke(e) && e.type !== 'curve');
    cap.canStrokeLineCaps = els.every(e => e.type === 'line' || e.type === 'curve');
    cap.canWavy = els.every(e => e.type === 'line');
    cap.canCornerRadius = els.every(e => !e.light && (supportsCornerTreatment(e.type) || e.type === 'table'));
    cap.canBlendOpacity = true; // 不透明度与混合模式对所有元素（含光照、多选）通用
    cap.canShadow = els.every(e => !e.light);
    cap.canTransparency = els.every(supportsTransparency);
    return cap;
}
