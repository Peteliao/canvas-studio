/* 等分参考线：计算区间内的等分位置（纯函数） */
export type DivideAxis = 'v' | 'h';

export interface DivideOptions {
    axis: DivideAxis;
    parts: number;
    inset: number;
}

export function normalizeDivide(o: Partial<DivideOptions> | null | undefined): DivideOptions {
    const src = o || {};
    const parts = Math.round(Number(src.parts));
    const inset = Math.round(Number(src.inset));
    return {
        axis: src.axis === 'h' ? 'h' : 'v',
        parts: Number.isFinite(parts) ? Math.min(50, Math.max(2, parts)) : 3,
        inset: Number.isFinite(inset) ? Math.min(100000, Math.max(0, inset)) : 0
    };
}

/** 返回区间内部等分位置（不含两端）；区间过小时返回空数组 */
export function dividePositions(start: number, size: number, parts: number, inset = 0): number[] {
    if (!(size > 0)) return [];
    const n = Math.min(50, Math.max(2, Math.round(parts)));
    const m = Math.min(Math.max(0, inset), size / 2);
    const usable = size - m * 2;
    if (!(usable > 0)) return [];
    const out: number[] = [];
    for (let i = 1; i < n; i++) out.push(Math.round((start + m + usable * i / n) * 100) / 100);
    return out;
}
