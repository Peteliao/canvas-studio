/* 文本贪心换行排版：编辑器自动尺寸与 PNG / SVG / PDF 导出共用同一套行模型（纯函数，无 DOM 依赖） */
import type { CanvasElement, TextLine, TextRun } from './types';
import { normalizeRunText } from './text-baseline';

/* 排版原子：CJK 逐字可断行，西文按单词，空白独立成原子 */
const TEXT_ATOM_RE = /([⺀-﫿！-｠、-〿])|([^\s⺀-﫿！-｠、-〿]+)|(\s+)/g;

/** 贪心换行排版：编辑器自动尺寸与 PNG/SVG 导出共用同一套行模型
 *  paraStart 标记段落首行（用于段间距与首行缩进） */
export function layoutText(el: CanvasElement, maxW: number, measure: (run: TextRun, text: string) => number): TextLine[] {
    const lines: TextLine[] = [[]];
    lines[0].paraStart = true;
    let cur = 0;
    const newline = (forced?: boolean) => {
        if (forced) lines[lines.length - 1].forcedEnd = true;
        const next: TextLine = [];
        next.paraStart = !!forced;
        lines.push(next);
        cur = 0;
    };
    const cap = (): number => Math.max(1, maxW - (lines[lines.length - 1].paraStart ? el.text!.indent : 0));
    const spacing = el.text!.letterSpacing;
    el.text!.runs.forEach((run, ri) => {
        const isLast = ri === el.text!.runs.length - 1;
        normalizeRunText(run.text, isLast).split('\n').forEach((part, pi) => {
            if (pi > 0) newline(true);
            if (!part) return;
            (part.match(TEXT_ATOM_RE) || []).forEach(atom => {
                const w = measure(run, atom);
                // token 宽度不再包含末字右侧字间距；行内相邻 token 之间仍保留 1× letterSpacing
                let gap = cur > 0 ? spacing : 0;
                if (cur + gap + w > cap() + 0.5 && cur > 0) {
                    newline();
                    if (/^\s+$/.test(atom)) return;
                    gap = 0;
                }
                if (w > cap()) {
                    for (const ch of atom) {
                        const cw = measure(run, ch);
                        const chGap = cur > 0 ? spacing : 0;
                        if (cur + chGap + cw > cap() + 0.5 && cur > 0) newline();
                        const placedGap = cur > 0 ? spacing : 0;
                        lines[lines.length - 1].push({ run, text: ch, w: cw });
                        cur += placedGap + cw;
                    }
                    return;
                }
                lines[lines.length - 1].push({ run, text: atom, w });
                cur += gap + w;
            });
        });
    });
    return lines;
}
