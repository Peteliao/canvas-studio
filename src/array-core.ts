/* 阵列复制：按行/列生成复制偏移（纯函数，便于测试） */
export interface ArrayOptions {
    rows: number;
    cols: number;
    gapX: number;
    gapY: number;
}

export interface ArrayOffset { x: number; y: number; row: number; col: number; }

export const ARRAY_MAX_COPIES = 400;

export function normalizeArrayOptions(o: Partial<ArrayOptions> | null | undefined): ArrayOptions {
    const src = o || {};
    const int = (v: unknown, d: number): number => {
        const n = Math.round(Number(v));
        return Number.isFinite(n) ? n : d;
    };
    return {
        rows: Math.min(50, Math.max(1, int(src.rows, 1))),
        cols: Math.min(50, Math.max(1, int(src.cols, 1))),
        gapX: Math.min(10000, Math.max(-10000, Number.isFinite(Number(src.gapX)) ? Number(src.gapX) : 0)),
        gapY: Math.min(10000, Math.max(-10000, Number.isFinite(Number(src.gapY)) ? Number(src.gapY) : 0))
    };
}

/** 以选区包围盒为单元生成阵列偏移，返回除原点外的所有副本位置 */
export function arrayOffsets(boxW: number, boxH: number, o: Partial<ArrayOptions>): ArrayOffset[] {
    const opt = normalizeArrayOptions(o);
    const stepX = Math.max(1, boxW) + opt.gapX;
    const stepY = Math.max(1, boxH) + opt.gapY;
    const total = opt.rows * opt.cols;
    const out: ArrayOffset[] = [];
    for (let row = 0; row < opt.rows; row++) {
        for (let col = 0; col < opt.cols; col++) {
            if (row === 0 && col === 0) continue;
            if (out.length >= ARRAY_MAX_COPIES) return out;
            out.push({ x: col * stepX, y: row * stepY, row, col });
        }
    }
    if (total > ARRAY_MAX_COPIES) out.length = ARRAY_MAX_COPIES;
    return out;
}
