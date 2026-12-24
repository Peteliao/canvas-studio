import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
// utils / model / state 存在循环依赖，以 state 为入口先加载
import '../src/state';
import { makeText } from '../src/model';
import { autoTextCap, AUTO_TEXT_MAX_WIDTH, textLineHeight, textInkPadding, normalizeRunText } from '../src/text-baseline';

const read = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8');

describe('文本框不再自动撑得过大', () => {
    it('实际行高计入行间距（px）', () => {
        expect(textLineHeight(30, 1.2, 0)).toBeCloseTo(36);
        expect(textLineHeight(30, 1.2, 8)).toBeCloseTo(44);
        expect(textLineHeight(20, 1.5, -3)).toBeCloseTo(27);
    });

    it('自动宽度上限受画布宽度约束', () => {
        expect(AUTO_TEXT_MAX_WIDTH).toBe(600);
        expect(autoTextCap(1200)).toBe(600);
        expect(autoTextCap(420)).toBe(380);
        expect(autoTextCap(100)).toBe(120);
    });

    it('makeText 行间距默认 0 并限幅 0–100', () => {
        expect(makeText({}).lineSpacing).toBe(0);
        expect(makeText({ lineSpacing: 12 }).lineSpacing).toBe(12);
        expect(makeText({ lineSpacing: -5 }).lineSpacing).toBe(0);
        expect(makeText({ lineSpacing: 500 }).lineSpacing).toBe(100);
    });

    it('长文本超过上限后转为定宽自动高度，编辑时收回固定框多余高度', () => {
        const src = read('../src/render.ts');
        expect(src).toContain('if (nw > cap) {');
        expect(src).toContain("t.sizeMode = 'autoH';");
        expect(src).toContain('export function applyAutoSize(el: CanvasElement, shrinkFixed = false)');
        expect(src).toContain('(shrinkFixed && needH < el.h)');
        const richtext = read('../src/richtext.ts');
        expect(richtext).toContain('applyAutoSize(el, true);');
    });

    it('CRLF 末尾换行不产生多余空行', () => {
        expect(normalizeRunText('一颗开启轻盈感\r\n', true)).toBe('一颗开启轻盈感');
        expect(normalizeRunText('a\r\nb', true)).toBe('a\nb');
        expect(normalizeRunText('a\n', false)).toBe('a\n');
        const t = makeText({ runs: [{ text: '一颗开启轻盈感\r\n', bold: false, italic: false, underline: false, color: '' }] });
        expect(t.runs[0].text).toBe('一颗开启轻盈感');
        expect(makeText({ runs: [{ text: '\n两颗', bold: false, italic: false, underline: false, color: '' }] }).runs[0].text).toBe('两颗');
        const richtext = read('../src/richtext.ts');
        expect(richtext).toContain('editStartRuns');
        expect(richtext).toContain('JSON.stringify(nextRuns) !== editStartRuns');
        expect(richtext).toContain("replace(/\\u200B/g, '')");
        expect(read('../style.css')).toContain('.canvas-element.text-auto-wh');
        expect(read('../src/render.ts')).toContain('normalizeRunText(run.text, isLast)');
        expect(read('../src/exporter.ts')).toContain('normalizeRunText(run.text, isLast)');
    });
});

describe('段落文本行间距调整功能', () => {
    it('检查器提供行间距输入并接入样式更新', () => {
        expect(read('../index.html')).toContain('id="lineSpacingInput"');
        expect(read('../src/actions.ts')).toContain("lineSpacingInput: () => updateTextStyle('lineSpacing'),");
        expect(read('../src/panel.ts')).toContain("$<HTMLInputElement>('lineSpacingInput').value = String(t.lineSpacing);");
        const richtext = read('../src/richtext.ts');
        expect(richtext).toContain("prop === 'lineSpacing'");
        expect(richtext).toContain("t.lineSpacing = clamp(finite($<HTMLInputElement>('lineSpacingInput').value, t.lineSpacing), 0, 100);");
    });

    it('编辑器、PNG 导出与 SVG 导出都计入行间距', () => {
        const render = read('../src/render.ts');
        expect(render).toContain("container.style.lineHeight = textLineHeight(t.fontSize, t.lineHeight, t.lineSpacing) + 'px';");
        const exporter = read('../src/exporter.ts');
        expect(exporter).toContain('const lh = textLineHeight(t.fontSize, t.lineHeight, t.lineSpacing);');
        expect(exporter).toContain('t.lineHeight + t.lineSpacing / Math.max(1, t.fontSize)');
        const vector = read('../src/vector-export.ts');
        expect(vector).toContain('const lh = textLineHeight(t.fontSize, t.lineHeight, t.lineSpacing);');
    });

    it('样式刷复制文本时同步行间距', () => {
        expect(read('../src/selectiontools.ts')).toContain('t.lineSpacing = s.lineSpacing;');
    });
});

describe('自动文本框为字形墨迹留出空间', () => {
    it('按 CSS 基线计算上下墨迹留白', () => {
        // 30px 行高 1.2：行框 36、基线 30（字体盒 ascent 32 / descent 8 居中）
        // 末行降部墨迹 8 → 底部越出 2px；首行升部 24 < 30 → 顶部无需留白
        expect(textInkPadding(36, 30, 24, 8)).toEqual({ top: 0, bottom: 2 });
        // 行高极小时基线偏下到 16.5：升部 20 / 降部 8 上下都越出行框
        expect(textInkPadding(9, 16.5, 20, 8)).toEqual({ top: 3.5, bottom: 15.5 });
        // 行高充足时不留多余空白
        expect(textInkPadding(36, 30, 21, 4)).toEqual({ top: 0, bottom: 0 });
    });

    it('自动尺寸、编辑器渲染与导出共用同一份墨迹留白', () => {
        const render = read('../src/render.ts');
        expect(render).toContain('export function textInkFit(el: CanvasElement, lines?: TextLine[])');
        expect(render).toContain('if (ink.padTop > 0) para.style.paddingTop = ink.padTop');
        expect(render).toContain('const needH = round2(Math.max(lh, (lines.length + extraLines) * lh + paraBreaks * t.paraSpacing) + ink.padTop + ink.padBottom);');
        const exporter = read('../src/exporter.ts');
        expect(exporter).toContain('const ink = textInkFit(el, lines);');
        expect(exporter).toContain('let y = ink.padTop;');
        const vector = read('../src/vector-export.ts');
        expect(vector).toContain('let lineY = ink.padTop;');
    });
});

