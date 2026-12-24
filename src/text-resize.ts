/* 文字缩放：拖动选择框角点时，字号等文字度量随框等比放大缩小（纯逻辑，便于测试） */

/** 缩放开始时记录的文字度量基准 */
export interface TextResizeBase {
    fontSize: number;
    letterSpacing: number;
    lineSpacing: number;
    paraSpacing: number;
    indent: number;
    strokeWidth: number;
}

const round2 = (v: number): number => Math.round(v * 100) / 100;
const clampNum = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, round2(v)));

/** 角点手柄 = 两个方向字母（nw / ne / sw / se），边手柄只有一个字母 */
export function isCornerResize(dir: string): boolean {
    return dir.length === 2;
}

/**
 * 文字随框缩放的比例：
 * - 单个文字：取主方向等比（框整体等比缩放，字号与框同步，不会因单轴拖拽把文字压扁）
 * - 多选：按面积几何平均，避免组内文字比例失真
 */
export function textResizeScale(corner: boolean, singleText: boolean, sx: number, sy: number): number {
    if (!corner) return 1;
    const ax = Number.isFinite(sx) && sx > 0 ? sx : 1;
    const ay = Number.isFinite(sy) && sy > 0 ? sy : 1;
    if (singleText) return Math.max(ax, ay);
    return Math.sqrt(Math.max(1e-4, ax * ay));
}

/** 按比例换算字号相关度量，并套用与检查器一致的上下限（行高比例不变） */
export function scaleTextMetrics(base: TextResizeBase, scale: number): TextResizeBase {
    const k = Number.isFinite(scale) && scale > 0 ? scale : 1;
    return {
        fontSize: clampNum(base.fontSize * k, 1, 500),
        letterSpacing: clampNum(base.letterSpacing * k, -20, 100),
        lineSpacing: clampNum((base.lineSpacing || 0) * k, 0, 100),
        paraSpacing: clampNum(base.paraSpacing * k, 0, 300),
        indent: clampNum(base.indent * k, 0, 600),
        strokeWidth: clampNum(base.strokeWidth * k, 0, 60)
    };
}
