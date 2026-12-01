/* 导出文字基线：与 CSS line-height 的半行距居中保持一致 */
export function textLineBaseline(fontSize: number, lineHeight: number, ascent: number, descent: number): number {
    const lh = fontSize * lineHeight;
    return (lh - ascent - descent) / 2 + ascent;
}
