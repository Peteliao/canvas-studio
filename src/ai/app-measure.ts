import type { FontWeight, TextRun } from '../types';
import { buildElement, makeFill } from '../model';
import { measureTextDom } from '../render';
import type { TextMeasurement, TextMeasurer, TextStyleInput } from './types';

const ALLOWED_WEIGHTS: FontWeight[] = [100, 300, 400, 500, 700, 900];

export const appFontWeight = (value: number): FontWeight => {
    let best: FontWeight = 400;
    let distance = Infinity;
    ALLOWED_WEIGHTS.forEach(weight => {
        const d = Math.abs(weight - value);
        if (d < distance) { best = weight; distance = d; }
    });
    return best;
};

/** 用 Canvas Studio 自己的离屏 DOM 排版测量，保证求解器与编辑器高度一致 */
export class AppTextMeasurer implements TextMeasurer {
    measure(text: string, style: TextStyleInput, maxWidthPx: number): TextMeasurement {
        const el = buildElement('text', 0, 0);
        el.w = Math.max(1, maxWidthPx);
        el.h = 1;
        el.fill = makeFill({ mode: 'solid', color: '#000000' });
        const run: TextRun = { text, bold: false, italic: false, underline: false, color: '' };
        el.text = {
            runs: [run],
            fontSize: Math.max(1, style.fontSizePx),
            fontFamily: style.fontFamily,
            fontWeight: appFontWeight(style.fontWeight),
            lineHeight: style.lineHeight,
            lineSpacing: 0,
            letterSpacing: style.letterSpacing,
            paraSpacing: 0,
            indent: 0,
            align: 'left',
            sizeMode: 'fixed'
        };
        const measured = measureTextDom(el, Math.max(1, maxWidthPx));
        const natural = measureTextDom(el, null);
        const lineHeightPx = Math.max(1, style.fontSizePx * style.lineHeight);
        const width = Math.min(Math.max(1, maxWidthPx), Math.max(1, natural.w));
        return {
            lines: text.split('\n'),
            width,
            height: Math.max(lineHeightPx, measured.h),
            lineWidths: [width],
            lineHeightPx
        };
    }
    clearCache(): void { /* DOM 测量无缓存 */ }
}
