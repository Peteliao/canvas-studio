import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const read = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8');

describe('移动工具', () => {
    it('工具架平移按钮下方新增移动工具', () => {
        const html = read('../index.html');
        expect(read('../src/types.ts')).toContain("'move'");
        expect(html).toMatch(/id="railPan"[\s\S]{0,420}id="railMove" data-act="setTool" data-arg="move"/);
        expect(html).toContain('id="i-move4"');
    });

    it('切换工具时高亮按钮 / 挂类 / 提示', () => {
        const tools = read('../src/tools.ts');
        expect(tools).toContain("'railMove'");
        expect(tools).toContain("name === 'move' ? 'railMove'");
        expect(tools).toContain("classList.toggle('tool-move', name === 'move')");
        expect(tools).toContain('移动工具：按住左键拖动物件');
    });

    it('隐藏选取外框、手柄与浮层标注', () => {
        const css = read('../style.css');
        expect(css).toContain('.viewport.tool-move .canvas-element,');
        expect(css).toContain('outline: none !important; box-shadow: none !important;');
        expect(css).toContain('.viewport.tool-move .canvas-element .resizer,');
        expect(css).toContain('.viewport.tool-move #measureLayer,');
        expect(css).toContain('.viewport.tool-move .canvas-element { cursor: move !important; }');
    });

    it('左键拖动复用拖动交互（多选 / 吸附仍生效）', () => {
        const src = read('../src/interaction.ts');
        expect(src).toMatch(/if \(state\.tool === 'move'\) \{[\s\S]{0,700}kind: 'drag'/);
        expect(src).toContain('setInteractionCursor(\'move\')');
    });

    it('拖动中右键在当前位置原地复制，且不结束拖动', () => {
        const src = read('../src/interaction.ts');
        expect(src).toContain("state.tool === 'move' && state.interaction && state.interaction.kind === 'drag'");
        expect(src).toContain('duplicateSelectedInPlace()');
        expect(src).toContain("state.tool === 'move' && it.kind === 'drag' && e && e.button !== 0");
        const elements = read('../src/elements.ts');
        expect(elements).toContain('export function duplicateSelectedInPlace(): number');
        expect(elements).toMatch(/duplicateSelectedInPlace[\s\S]{0,700}c\.zIndex = nextZIndex\(\);/);
        // 原地复制不做 +20 偏移，也不改变当前选区
        expect(elements).toMatch(/duplicateSelectedInPlace[\s\S]{0,700}state\.model\.elements\.push\(\.\.\.clones\);\s*renderAll\(\);\s*commit\(\);/);
    });

    it('M 键切换移动工具', () => {
        expect(read('../src/shortcuts.ts')).toContain("(e.key === 'm' || e.key === 'M')) { setTool('move'); return; }");
        expect(read('../src/constants.ts')).toContain("['移动工具：拖动中右键', '原地复制物件']");
    });
});
