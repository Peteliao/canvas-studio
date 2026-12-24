/* 导出文字基线：与 CSS line-height 的半行距居中保持一致 */
import type { TextStyle } from './types';

/** 整段文字是否处于加粗态：容器字重 >=700，或所有非空 run 都带行内加粗 */
export function isWholeTextBold(t: Pick<TextStyle, 'fontWeight' | 'runs'>): boolean {
    if (t.fontWeight >= 700) return true;
    const textRuns = (t.runs || []).filter(r => r.text);
    return textRuns.length > 0 && textRuns.every(r => r.bold);
}

/** 整段文字是否全部斜体（与加粗一致：所有非空 run 都斜体才算高亮） */
export function isWholeTextItalic(t: Pick<TextStyle, 'runs'>): boolean {
    const textRuns = (t.runs || []).filter(r => r.text);
    return textRuns.length > 0 && textRuns.every(r => r.italic);
}

/** 整段文字是否全部带下划线（与加粗一致：所有非空 run 都带下划线才算高亮） */
export function isWholeTextUnderline(t: Pick<TextStyle, 'runs'>): boolean {
    const textRuns = (t.runs || []).filter(r => r.text);
    return textRuns.length > 0 && textRuns.every(r => r.underline);
}

/** 把连续带下划线的 token 合并成区间 [x, end]，避免字间距 / 两端对齐时下划线断成虚线 */
export function underlineSegments(flags: readonly boolean[], xs: readonly number[], widths: readonly number[]): { x: number; end: number; from: number; to: number }[] {
    const out: { x: number; end: number; from: number; to: number }[] = [];
    let i = 0;
    while (i < flags.length) {
        if (!flags[i]) { i++; continue; }
        let j = i;
        while (j + 1 < flags.length && flags[j + 1]) j++;
        out.push({ x: xs[i], end: xs[j] + widths[j], from: i, to: j });
        i = j + 1;
    }
    return out;
}

/** 单个文本片段宽度：字间距只加在字符之间，末字右侧不再多算 1× letterSpacing */
export function textRunWidth(measureChar: (ch: string) => number, letterSpacing: number, text: string): number {
    let w = 0;
    let index = 0;
    for (const ch of text) {
        if (index > 0) w += letterSpacing;
        w += measureChar(ch);
        index++;
    }
    return w;
}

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
