import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8');

describe('段落文字工具', () => {
    it('文本工具展开单行与段落两个子工具', () => {
        const html = read('../index.html');
        const rail = read('../src/rail.ts');
        expect(html).toContain('id="railTextMenu"');
        expect(rail).toContain("label: '单行文字'");
        expect(rail).toContain("label: '段落文字'");
        expect(rail).toContain("arg: 'paragraphText'");
    });

    it('文字工具按钮使用与线条菜单一致的简洁样式', () => {
        const html = read('../index.html');
        const rail = read('../src/rail.ts');
        const css = read('../style.css');
        expect(html).toContain('class="rail-menu rail-menu-lines" id="railTextMenu"');
        expect(rail).toContain("makeItem(it.act, it.arg, iconEl(it.icon), it.label, it.hint)");
        expect(rail).toContain("syncTextMenuActive");
        expect(rail).toContain("host.style.gridTemplateColumns = '168px'");
        expect(css).toContain('#railTextMenu .rail-menu-item kbd');
        expect(css).not.toContain('.rail-menu-text');
    });

    it('段落文字使用固定宽度框并保留按框换行', () => {
        const interaction = read('../src/interaction.ts');
        expect(interaction).toContain('if (paragraph) {');
        expect(interaction).toContain("el.text!.sizeMode = dragged ? 'fixed' : 'autoH';");
        expect(interaction).toContain('el.text!.paraSpacing = 6;');
        expect(interaction).not.toMatch(/if \(paragraph\) \{[\s\S]{0,400}rememberTextAutoMode\(el\)/);
    });

    it('Shift+T 切换到段落文字工具', () => {
        const shortcuts = read('../src/shortcuts.ts');
        expect(shortcuts).toContain("setTool(e.shiftKey ? 'paragraphText' : 'text')");
    });
});
