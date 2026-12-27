import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const read = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8');

describe('选择工具：Alt+拖动复制', () => {
    it('原地复制返回副本，坐标与原件一致', () => {
        const elements = read('../src/elements.ts');
        expect(elements).toContain('export function cloneSelectedInPlace(): CanvasElement[]');
        expect(elements).toMatch(/cloneSelectedInPlace[\s\S]{0,1000}c\.zIndex = nextZIndex\(\);/);
        expect(elements).toMatch(/cloneSelectedInPlace[\s\S]{0,1000}state\.model\.elements\.push\(\.\.\.clones\);/);
    });

    it('按下 Alt 时复制后再拖副本，原件不动', () => {
        const src = read('../src/interaction.ts');
        expect(src).toContain('function startAltDuplicateDrag(e: PointerEvent): boolean');
        expect(src).toContain('const clones = cloneSelectedInPlace();');
        expect(src).toContain('setSelection(clones.map(c => c.id));');
        expect(src).toContain("items: clones.map(c => ({ id: c.id, x: c.x, y: c.y }))");
        expect(src).toMatch(/if \(hitEl\) \{[\s\S]{0,400}startAltDuplicateDrag\(e\)/);
    });

    it('选择工具仍保留拖拽与框选', () => {
        const src = read('../src/interaction.ts');
        expect(src).toMatch(/kind: 'drag', startX: e\.clientX, startY: e\.clientY, startBox: selectionAABB\(\)/);
        expect(src).toContain('startBoxSelection(e)');
    });
});

describe('移动工具已移除', () => {
    it('工具类型 / 工具架 / 快捷键 / 样式中均无移动工具', () => {
        expect(read('../src/types.ts')).not.toContain("'select' | 'pan' | 'move'");
        const html = read('../index.html');
        expect(html).not.toContain('railMove');
        expect(html).not.toContain('i-move4');
        const tools = read('../src/tools.ts');
        expect(tools).not.toContain('railMove');
        expect(tools).not.toContain('tool-move');
        expect(tools).not.toContain("name === 'move'");
        expect(read('../src/shortcuts.ts')).not.toContain("setTool('move')");
        expect(read('../style.css')).not.toContain('.viewport.tool-move');
        expect(read('../src/constants.ts')).not.toContain('export const SHORTCUTS');
        expect(read('../README.md')).toContain('Alt + 拖动');
    });

    it('指针逻辑不再有移动工具分支', () => {
        const src = read('../src/interaction.ts');
        expect(src).not.toContain("state.tool === 'move'");
    });
});
