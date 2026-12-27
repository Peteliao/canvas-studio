import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/db', () => ({ loadSettings: () => ({}), saveSettings: vi.fn(), dbAvailable: false }));

// utils / model / state 存在循环依赖，以 state 为入口先加载
import '../src/state';
import { state } from '../src/state';
import { buildElement, makeText } from '../src/model';
import { replaceProjectTextInModel, replaceRunsInPlace } from '../src/text-inventory';
import { fontUsage } from '../src/fonts';
import { isWholeTextBold, isWholeTextItalic, isWholeTextUnderline, textRunWidth, underlineSegments } from '../src/text-baseline';
import type { TextRun } from '../src/types';

const read = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8');
const run = (text: string, extra: Partial<TextRun> = {}): TextRun => ({
    text, bold: false, italic: false, underline: false, color: '', ...extra
});

describe('查找替换：跨 TextRun 匹配', () => {
    beforeEach(() => { state.model.elements = []; state.model.components = []; });

    it('匹配跨 run 的词语，替换文本沿用起始 run 样式，其余 run 样式保持不变', () => {
        const runs = [run('你好', { bold: true }), run('世界', { italic: true, color: '#ff0000' }), run('！')];
        const ok = replaceRunsInPlace(runs, '好世', '新');
        expect(ok).toBe(true);
        expect(runs.map(r => r.text).join('')).toBe('你新界！');
        expect(runs[0]).toMatchObject({ text: '你新', bold: true });
        expect(runs[1]).toMatchObject({ text: '界', italic: true, color: '#ff0000' });
        expect(runs[2]).toMatchObject({ text: '！', bold: false });
    });

    it('支持同一文本内多次跨 run 命中，未命中时保持原 runs 不变', () => {
        const runs = [run('ab', { bold: true }), run('ab', { italic: true })];
        expect(replaceRunsInPlace(runs, 'ba', 'X')).toBe(true);
        expect(runs.map(r => r.text).join('')).toBe('aXb');
        expect(runs[0]).toMatchObject({ text: 'aX', bold: true });
        expect(runs[1]).toMatchObject({ text: 'b', italic: true });

        const untouched = [run('abc'), run('def')];
        const snapshot = JSON.stringify(untouched);
        expect(replaceRunsInPlace(untouched, '不存在', 'x')).toBe(false);
        expect(JSON.stringify(untouched)).toBe(snapshot);
    });

    it('全部内容替换为空时保留空 run，避免载入时回填占位文本', () => {
        const runs = [run('标题', { bold: true })];
        expect(replaceRunsInPlace(runs, '标题', '')).toBe(true);
        expect(runs).toHaveLength(1);
        expect(runs[0]).toMatchObject({ text: '', bold: true });
    });

    it('replaceProjectTextInModel 同时作用于画布与组件模板', () => {
        const canvasEl = buildElement('text', 0, 0);
        canvasEl.text!.runs = [run('加粗', { bold: true }), run('文字')];
        const compEl = buildElement('text', 0, 0);
        compEl.text!.runs = [run('组件'), run('模板')];
        state.model.elements = [canvasEl];
        state.model.components = [{ id: 'c1', name: '组件', elements: [compEl] } as never];
        const touched = replaceProjectTextInModel('粗文', 'XX');
        expect(touched).toEqual([canvasEl]);
        expect(canvasEl.text!.runs.map(r => r.text).join('')).toBe('加XX字');
        expect(canvasEl.text!.runs[0]).toMatchObject({ text: '加XX', bold: true });
        const touched2 = replaceProjectTextInModel('件模', 'Y');
        expect(touched2).toEqual([compEl]);
        expect(compEl.text!.runs.map(r => r.text).join('')).toBe('组Y板');
    });

    it('文字列表提供「定位」按钮并接入动作', () => {
        const inventory = read('../src/text-inventory.ts');
        const actions = read('../src/actions.ts');
        expect(inventory).toContain("locate.dataset.act = 'locateTextItem'");
        expect(inventory).toContain("locate.textContent = '定位'");
        expect(inventory).toContain('export async function textEntryElement');
        expect(actions).toContain('locateTextItem: async arg => {');
        expect(actions).toContain("closeModal('textInventoryModal');");
        expect(actions).toContain('setSelection([el.id]);');
        expect(actions).toContain('state.pan.x = vr.width / 2 - box.cx * state.zoom;');
        expect(actions).toContain('state.pan.y = vr.height / 2 - box.cy * state.zoom;');
    });

    it('全部替换与样式刷后同步轮廓逆光', () => {
        const actions = read('../src/actions.ts');
        expect(actions).toMatch(/replaceProjectTextInModel[\s\S]{0,700}repairTextFit\(touched\);[\s\S]{0,200}syncBoundRimLights\(touched\.map\(e => e\.id\)\);/);
        const selectiontools = read('../src/selectiontools.ts');
        expect(selectiontools).toContain("import { syncBoundRimLights } from './lighting';");
        expect(selectiontools).toMatch(/applyAutoSize\(target\);[\s\S]{0,200}syncBoundRimLights\(\[target\.id\]\);/);
    });
});

describe('canvasTextWidth：末字不溢加 letterSpacing', () => {
    const measureChar = (ch: string): number => 10 * ch.length;

    it('正字间距只加在字符之间', () => {
        expect(textRunWidth(measureChar, 5, 'abc')).toBeCloseTo(40); // 3×10 + 2×5
        expect(textRunWidth(measureChar, 5, 'a')).toBeCloseTo(10);
        expect(textRunWidth(measureChar, 5, '')).toBe(0);
        const render = read('../src/render.ts');
        expect(render).toContain('return textRunWidth(ch => ctx.measureText(ch).width, t.letterSpacing, text);');
    });

    it('负字间距不再裁掉末字', () => {
        expect(textRunWidth(measureChar, -4, 'abc')).toBeCloseTo(22); // 30 - 2×4
    });

    it('导出绘制与整行宽度同步计入 token 间字间距、下划线不伸出尾巴', () => {
        const exporter = read('../src/exporter.ts');
        expect(exporter).toContain('const total = tokens.reduce((a, tok) => a + tok.w, 0) + Math.max(0, gaps) * spacing;');
        expect(exporter).toContain('x += tok.w + (ti < tokens.length - 1 ? spacing + extra : 0);');
        expect(exporter).toContain('if (ci < chars.length - 1) cx += spacing;');
        const render = read('../src/render.ts');
        expect(render).toContain('+ Math.max(0, ln.length - 1) * t.letterSpacing;');
        const vector = read('../src/vector-export.ts');
        expect(vector).toContain('+ Math.max(0, gaps) * t.letterSpacing;');
        expect(vector).toContain('x += tok.w + (ti < tokens.length - 1 ? t.letterSpacing + extra : 0);');
    });

    it('连续带下划线的相邻 token 合并为一整段下划线', () => {
        expect(underlineSegments([true, true, false, true], [0, 12, 24, 36], [10, 10, 10, 10]))
            .toEqual([{ x: 0, end: 22, from: 0, to: 1 }, { x: 36, end: 46, from: 3, to: 3 }]);
        expect(underlineSegments([true, true, true], [0, 10, 20], [8, 8, 8]))
            .toEqual([{ x: 0, end: 28, from: 0, to: 2 }]);
        expect(underlineSegments([false, false], [0, 10], [8, 8])).toEqual([]);
        const exporter = read('../src/exporter.ts');
        expect(exporter).toContain("underlineSegments(tokens.map(tok => !!tok.run.underline), tokenX, tokens.map(tok => tok.w))");
        expect(exporter).toContain('ctx.fillRect(seg.x, tokenBaseline[seg.from] + t.fontSize * 0.14, Math.max(1, seg.end - seg.x), Math.max(1, t.fontSize / 16));');
        expect(exporter).not.toContain('ctx.fillRect(x, baseline + t.fontSize * 0.14, tok.w');
    });
});

describe('文字字重与字体统计', () => {
    beforeEach(() => { state.model.elements = []; state.model.components = []; });

    it('isWholeTextBold 同时识别整段字重与整段行内加粗', () => {
        const t = makeText({ fontWeight: 400, runs: [{ text: 'a' }, { text: 'b', bold: true }] });
        expect(isWholeTextBold(t)).toBe(false);
        t.runs.forEach(r => { r.bold = true; });
        expect(isWholeTextBold(t)).toBe(true);
        t.fontWeight = 700;
        t.runs.forEach(r => { r.bold = false; });
        expect(isWholeTextBold(t)).toBe(true);
        const empty = makeText({ fontWeight: 400, runs: [] });
        expect(isWholeTextBold(empty)).toBe(false);
    });

    it('fontUsage 解析字体栈后精确匹配，不因子串误判', () => {
        const el = buildElement('text', 0, 0);
        el.text!.fontFamily = "'Noto Sans SC Variable', 'Source Han Sans SC', sans-serif";
        const custom = buildElement('text', 0, 0);
        custom.text!.fontFamily = "'My Font', sans-serif";
        state.model.elements = [el, custom];
        expect(fontUsage('Noto Sans SC Variable')).toBe(1);
        expect(fontUsage('Sans')).toBe(0);
        expect(fontUsage('Noto Sans')).toBe(0);
        expect(fontUsage('My')).toBe(0);
        expect(fontUsage('My Font')).toBe(1);
        const compEl = buildElement('text', 0, 0);
        compEl.text!.fontFamily = "'My Font', sans-serif";
        state.model.components = [{ id: 'c1', name: '组件', elements: [compEl] } as never];
        expect(fontUsage('My Font')).toBe(2);
    });

    it('字体下拉回显缺失 / 外部字体，并统一整段字重覆盖', () => {
        const panel = read('../src/panel.ts');
        expect(panel).toContain("sel.querySelectorAll('option[data-missing-font]').forEach(o => o.remove());");
        expect(panel).toContain('matchFontOption(Array.from(sel.options).map(o => o.value), t.fontFamily, t.fontWeight)');
        expect(panel).toContain('（缺失/外部字体）');
        expect(panel).toContain("opt.dataset.missingFont = '1';");
        expect(panel).toContain("$('btnBold').classList.toggle('active', isWholeTextBold(t));");
        const richtext = read('../src/richtext.ts');
        expect(richtext).toMatch(/prop === 'weight'[\s\S]{0,500}t\.runs\.forEach\(r => \{ r\.bold = false; \}\);/);
        expect(richtext).toContain("t.fontWeight = isWholeTextBold(t) ? 400 : 700;");
    });

    it('字体加载后带描边文字重绘描边画布', () => {
        const render = read('../src/render.ts');
        expect(render).toMatch(/const hasStroke = !!\(el\.stroke && el\.stroke\.width > 0\);[\s\S]{0,200}if \(!sizeChanged && !hasStroke\) return;[\s\S]{0,100}syncElement\(el\.id\);/);
    });
});

describe('文字工具交互细节', () => {
    it('拖框新建单行文字保持 fixed，不在创建时写入占位快照', () => {
        const src = read('../src/interaction.ts');
        expect(src).toMatch(/else if \(dragged\) \{[\s\S]{0,260}el\.text!\.sizeMode = 'fixed';/);
        expect(src).not.toMatch(/else if \(dragged\) \{[\s\S]{0,260}rememberTextAutoMode\(el\)/);
        const fn = src.slice(src.indexOf('function createTextFromRect'), src.indexOf('export function syncGeoInputs'));
        expect(fn).not.toContain('commit()');
        expect(fn).toMatch(/state\.model\.elements\.push\(el\);[\s\S]{0,260}startTextEdit\(el\);/);
        expect(src).toContain('startTextEdit(el, e ? { clientX: e.clientX, clientY: e.clientY } : undefined)');
    });

    it('编辑态 B/I/U 支持切换并保留选区，空内容不写回占位文本', () => {
        const src = read('../src/richtext.ts');
        expect(src).toContain('nodes.every(n => hasInline(n, meta, tc))');
        expect(src).toContain('splitRangeBoundaries(range)');
        expect(src).toContain('nodes.forEach(t => wrapTextNode(t, meta))');
        expect(src).toContain('nodes.forEach(t => stripInlineFromTextNode(t, meta, tc))');
        expect(src).toContain('selectTextNodes(sel, texts, tc)');
        expect(src).not.toContain('range.surroundContents');
        expect(src).not.toContain('range.extractContents');
        expect(src).not.toContain('sel.removeAllRanges();\n    onTextInput();');
        expect(src).toContain('el.text!.runs = parseRuns(tc, true);');
        expect(src).toContain('if (allowEmpty) return [];');
        expect(src).toContain("if (!(tc.textContent || '').replace(/\\u200B/g, '').trim()) {");
    });

    it('编辑态对齐等容器样式实时生效、末尾回车即时撑高', () => {
        const render = read('../src/render.ts');
        expect(render).toContain('export function applyTextContainerStyle(container: HTMLElement, el: CanvasElement): void');
        expect(render).toMatch(/if \(editing\) applyTextContainerStyle\(tc, el\);[\s\S]{0,120}else renderRuns\(tc, el\);/);
        expect(render).toContain('function editorTrailingEmptyLines(el: CanvasElement): number');
        expect(render).toContain('const extraLines = editorTrailingEmptyLines(el);');
        expect(render).toContain('(lines.length + extraLines) * lh');
    });

    it('右键菜单补全两端对齐，双击文字按落点定位光标', () => {
        const ctx = read('../src/contextmenu.ts');
        expect(ctx).toContain("{ label: '两端对齐', act: 'textAlign', arg: 'justify', icon: 'align-justify' }");
        const richtext = read('../src/richtext.ts');
        expect(richtext).toContain('caretPositionFromPoint');
        expect(richtext).toContain('caretRangeFromPoint');
        expect(richtext).toContain('export function startTextEdit(el: CanvasElement, caretPoint?: { clientX: number; clientY: number }): void');
        expect(richtext).toContain('range.selectNodeContents(tc);');
    });
});

describe('第二轮文字工具修复与优化', () => {
    it('跨行选区 B/I/U 逐 Text 节点处理，不把块级 div 塞进 span', () => {
        const src = read('../src/richtext.ts');
        expect(src).toContain('function splitRangeBoundaries(range: Range): void');
        expect(src).toContain('const right = t.splitText(range.startOffset);');
        expect(src).toContain('t.splitText(eo);');
        expect(src).toContain('function wrapTextNode(node: Text, meta: InlineMeta): void');
        expect(src).toContain('function stripInlineFromTextNode(node: Text, meta: InlineMeta, tc: HTMLElement): void');
        expect(src).toContain('// 先按 range 边界 splitText，再按完整 Text 节点逐个处理，避免跨块包裹把 div 塞进 span');
        expect(src).not.toContain('range.surroundContents');
        expect(src).not.toContain('range.extractContents');
        // 基础粗体（容器 fontWeight >= 700）局部取消：降容器字重 + 非选中部分转行内加粗
        expect(src).toContain("const baseBold = meta.attr === 'b' && !!edited?.text && edited.text.fontWeight >= 700;");
        expect(src).toContain('edited!.text!.fontWeight = 400;');
        expect(src).toContain('if (!hasInline(t, meta, tc)) wrapTextNode(t, meta);');
    });

    it('autoWH 描边画布使用 layers.w / layers.h 避免被横向挤压', () => {
        const render = read('../src/render.ts');
        expect(render).toContain("cv.style.width = (layers.w + layers.pad * 2) + 'px';");
        expect(render).toContain("cv.style.height = (layers.h + layers.pad * 2) + 'px';");
        expect(render).not.toContain("cv.style.width = (el.w + layers.pad * 2) + 'px';");
    });

    it('编辑态同步段落 paddingTop，并允许整段属性更新模型', () => {
        const render = read('../src/render.ts');
        expect(render).toContain("p.style.paddingTop = i === 0");
        expect(render).toContain("(ink.padTop > 0 ? ink.padTop + 'px' : '')");
        expect(render).toContain("(t.paraSpacing > 0 ? t.paraSpacing + 'px' : '')");
        const richtext = read('../src/richtext.ts');
        expect(richtext).toContain("if (prop === 'bold') { applyInlineStyle('b', 1); return; }");
        expect(richtext).toContain('// 其余整段属性在编辑态继续更新模型：syncNode 仅同步容器级样式，不重建 innerHTML');
        expect(richtext).toContain('const node = nodeMap.get(e.id);');
        expect(richtext).toContain('if (node) syncNode(e, node);');
    });

    it('左侧文字按钮单击直达上次文字工具，角标/再次点击/右键才弹菜单', () => {
        const rail = read('../src/rail.ts');
        expect(rail).toContain("let lastTextTool: 'text' | 'paragraphText' = 'text';");
        expect(rail).toContain("if (name === 'text') { lastTextTool = 'text'; setTextGlyph('font'); }");
        expect(rail).toContain("if (name === 'paragraphText') { lastTextTool = 'paragraphText'; setTextGlyph('paragraph'); }");
        expect(rail).toContain('const inTextTool = state.tool === \'text\' || state.tool === \'paragraphText\';');
        expect(rail).toContain('const onCorner = e.clientX >= rect.right - 16 && e.clientY >= rect.bottom - 16;');
        expect(rail).toContain('if (inTextTool || onCorner) openMenu(textMenu, textBtn);');
        expect(rail).toContain('else setTool(lastTextTool);');
        expect(rail).toContain("textBtn.addEventListener('contextmenu', e => {");
    });

    it('编辑态拦截 Ctrl/⌘+B/I/U 并实时刷新按钮高亮，非编辑态语义统一', () => {
        const shortcuts = read('../src/shortcuts.ts');
        expect(shortcuts).toContain("if (state.isTextEditing && ctrl && !e.altKey && (e.code === 'KeyB' || e.code === 'KeyI' || e.code === 'KeyU')) {");
        expect(shortcuts).toContain("applyInlineStyle(e.code === 'KeyB' ? 'b' : e.code === 'KeyI' ? 'i' : 'u', 1);");
        const richtext = read('../src/richtext.ts');
        expect(richtext).toContain('export function syncInlineStyleButtons(): void');
        expect(richtext).toContain("document.addEventListener('selectionchange', () => {");
        expect(richtext).toContain('bindEditorSelectionSync();');
        expect(richtext).toContain("setActive('btnBold', bold);");
        const panel = read('../src/panel.ts');
        expect(panel).toContain("$('btnItalic').classList.toggle('active', isWholeTextItalic(t));");
        expect(panel).toContain("$('btnUnderline').classList.toggle('active', isWholeTextUnderline(t));");
        const italic = makeText({ runs: [{ text: 'a', italic: true }, { text: 'b', italic: false }] });
        expect(isWholeTextItalic(italic)).toBe(false);
        italic.runs[1].italic = true;
        expect(isWholeTextItalic(italic)).toBe(true);
        const underline = makeText({ runs: [{ text: 'a', underline: true }, { text: 'b', underline: false }] });
        expect(isWholeTextUnderline(underline)).toBe(false);
        underline.runs[1].underline = true;
        expect(isWholeTextUnderline(underline)).toBe(true);
    });

    it('清空新建文字退出仅在历史已含该元素或模型变化时提交', () => {
        const richtext = read('../src/richtext.ts');
        expect(richtext).toContain('if (historyContainsElement(id) || current !== headSnapshotJSON()) commit();');
        expect(richtext).toContain('else saveAuto(current);');
        const history = read('../src/history.ts');
        expect(history).toContain('export function historyContainsElement(id: string): boolean');
        expect(history).toContain('export function headSnapshotJSON(): string | null');
    });

    it('自定义字体增删后重绘画布，右键字体菜单过滤缺失字体项', () => {
        const fonts = read('../src/fonts.ts');
        expect(fonts).toContain("import('./render'), import('./panel')");
        expect(fonts).toContain('renderAll();');
        expect(fonts).toContain('refitAllTextAfterFonts(allModelElements(state.model));');
        expect(fonts).toContain('updateUI();');
        expect((fonts.match(/await refreshAfterFontChange\(\);/g) || []).length).toBe(2);
        const ctx = read('../src/contextmenu.ts');
        expect(ctx).toContain("select.querySelectorAll<HTMLOptionElement>('option:not([data-missing-font])')");
    });

    it('空格查找、autoWH 降级恢复与段落文字单击默认 autoH', () => {
        const inventory = read('../src/text-inventory.ts');
        expect(inventory).toContain("return $opt<HTMLInputElement>('textFindInput')?.value || '';");
        expect(inventory).not.toContain("?.value || '').trim();");
        const render = read('../src/render.ts');
        expect(render).toContain('const autoWHWish = new WeakSet<CanvasElement>();');
        expect(render).toContain('export function forgetAutoWHWish(el: CanvasElement): void');
        expect(render).toContain('if (mode === \'autoH\' && autoWHWish.has(el)) {');
        expect(render).toContain('if (probeW <= cap) {');
        expect(render).toContain('autoWHWish.add(el);');
        const richtext = read('../src/richtext.ts');
        expect(richtext).toContain('forgetAutoWHWish(e);');
        const interaction = read('../src/interaction.ts');
        expect(interaction).toContain("el.text!.sizeMode = dragged ? 'fixed' : 'autoH';");
    });
});
