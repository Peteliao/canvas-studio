import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const read = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8');

describe('移动工具（对齐主流设计软件）', () => {
    it('工具架平移按钮下方有移动工具', () => {
        const html = read('../index.html');
        expect(read('../src/types.ts')).toContain("'move'");
        expect(html).toMatch(/id="railPan"[\s\S]{0,520}id="railMove" data-act="setTool" data-arg="move"/);
        expect(html).toContain('Alt+拖动复制');
    });

    it('切换工具时高亮按钮 / 挂类 / 提示', () => {
        const tools = read('../src/tools.ts');
        expect(tools).toContain("'railMove'");
        expect(tools).toContain("name === 'move' ? 'railMove'");
        expect(tools).toContain("classList.toggle('tool-move', name === 'move')");
        expect(tools).toContain('Alt+拖动复制一份');
    });

    it('保留选中框 / 手柄 / 标注，仅光标改为 move', () => {
        const css = read('../style.css');
        expect(css).toContain('.viewport.tool-move .canvas-element { cursor: move !important; }');
        expect(css).not.toContain('.viewport.tool-move .canvas-element .resizer');
        expect(css).not.toContain('.viewport.tool-move #measureLayer');
    });

    it('左键拖动复用拖动交互（多选 / 吸附仍生效）', () => {
        const src = read('../src/interaction.ts');
        expect(src).toMatch(/if \(state\.tool === 'move'\) \{[\s\S]{0,900}kind: 'drag'/);
        expect(src).toContain('setInteractionCursor(\'move\')');
    });

    it('空白处拖拽框选', () => {
        const src = read('../src/interaction.ts');
        expect(src).toMatch(/if \(state\.tool === 'move'\) \{[\s\S]{0,260}startBoxSelection\(e\)/);
    });

    it('Alt+拖动先复制再拖副本（选择 / 移动工具均支持）', () => {
        const src = read('../src/interaction.ts');
        expect(src).toContain('function startAltDuplicateDrag(e: PointerEvent): boolean');
        expect(src).toContain('const clones = cloneSelectedInPlace();');
        expect(src).toContain('setSelection(clones.map(c => c.id));');
        expect(src).toContain("items: clones.map(c => ({ id: c.id, x: c.x, y: c.y }))");
        expect(src.match(/startAltDuplicateDrag\(e\)/g)?.length).toBeGreaterThanOrEqual(2);
        const elements = read('../src/elements.ts');
        expect(elements).toContain('export function cloneSelectedInPlace(): CanvasElement[]');
        expect(elements).toMatch(/cloneSelectedInPlace[\s\S]{0,700}c\.zIndex = nextZIndex\(\);/);
    });

    it('右键恢复上下文菜单行为，不再用于复制', () => {
        const src = read('../src/interaction.ts');
        expect(src).not.toContain('duplicateSelectedInPlace');
        expect(src).not.toContain("state.tool === 'move' && it.kind === 'drag' && e && e.button !== 0");
        expect(src).toContain('function confirmCurrentCommand(): boolean');
    });

    it('M 键切换移动工具', () => {
        expect(read('../src/shortcuts.ts')).toContain("(e.key === 'm' || e.key === 'M')) { setTool('move'); return; }");
        expect(read('../src/constants.ts')).toContain("['选择 / 移动工具：Alt+拖动', '复制物件']");
    });
});
