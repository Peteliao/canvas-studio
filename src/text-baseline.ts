/* 导出文字基线：与 CSS line-height 的半行距居中保持一致 */
export function textLineBaseline(fontSize: number, lineHeight: number, ascent: number, descent: number): number {
    const lh = fontSize * lineHeight;
    return (lh - ascent - descent) / 2 + ascent;
}

/** 实际行高 = 字号 × 倍数行高 + 额外行间距（px），编辑器与导出共用 */
export function textLineHeight(fontSize: number, lineHeight: number, lineSpacing = 0): number {
    return fontSize * lineHeight + lineSpacing;
}
/** 字形墨迹超出行框的上下留白：baseline 为行框顶到基线的距离（CSS 半行距规则），
 *  firstInkAscent / lastInkDescent 为首行/末行字形墨迹相对基线的上下高度 */
export function textInkPadding(lh: number, baseline: number, firstInkAscent: number, lastInkDescent: number): { top: number; bottom: number } {
    return {
        top: Math.max(0, firstInkAscent - baseline),
        bottom: Math.max(0, baseline + lastInkDescent - lh)
    };
}

/** 自动宽高文本框的最大宽度：超过即改为定宽换行 + 自动高度，避免选取框撑满画布 */
export const AUTO_TEXT_MAX_WIDTH = 600;
export function autoTextCap(canvasW: number): number {
    return Math.max(120, Math.min(AUTO_TEXT_MAX_WIDTH, canvasW - 40));
}

/** 行尾规范化：CRLF / CR 统一为 LF；最后一段去掉末尾换行，避免多出空行 */
export function normalizeRunText(text: string, isLast: boolean): string {
    const s = text.replace(/\r\n?/g, '\n');
    return isLast ? s.replace(/\n+$/, '') : s;
}
