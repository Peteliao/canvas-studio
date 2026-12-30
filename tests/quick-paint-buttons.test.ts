import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const read = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8');

describe('选中物件浮动工具条：快捷填充/描边按钮', () => {
    const html = read('../app.html');
    const selectiontools = read('../src/selectiontools.ts');
    const bucket = read('../src/bucket.ts');
    const css = read('../style.css');

    it('工具条在样式刷后提供填充与描边两个快捷按钮', () => {
        const bar = html.match(/<div class="selection-tools"[\s\S]*?<\/div>/)?.[0] || '';
        expect(bar).toContain('id="btnQuickStyle"');
        expect(bar).toContain('id="btnQuickFill"');
        expect(bar).toContain('id="btnQuickStroke"');
        expect(bar.indexOf('btnQuickFill')).toBeGreaterThan(bar.indexOf('btnQuickStyle'));
        expect(bar.indexOf('btnQuickStroke')).toBeGreaterThan(bar.indexOf('btnQuickFill'));
        expect(bar).toMatch(/id="btnQuickFill"[^>]*class="quick-paint"/);
        expect(bar).toMatch(/id="btnQuickStroke"[^>]*class="quick-paint"/);
    });

    it('按选中物件能力显隐按钮，并显示当前填充/描边色与描边宽度', () => {
        expect(selectiontools).toContain("import { quickPaintCapabilities } from './capabilities';");
        expect(selectiontools).toContain('const quick = quickPaintCapabilities(selected);');
        expect(selectiontools).toMatch(/fillBtn\.hidden = !quick\.fill;[\s\S]{0,120}syncQuickPaintButton\(fillBtn, 'fill', editable\)/);
        expect(selectiontools).toMatch(/strokeBtn\.hidden = !quick\.stroke;[\s\S]{0,120}syncQuickPaintButton\(strokeBtn, 'stroke', editable\)/);
        expect(selectiontools).toContain("const iconName = slot === 'fill' ? 'style-fill' : 'style-stroke';");
        expect(selectiontools).toContain("btn.classList.toggle('none', none);");
        expect(selectiontools).toContain('（点击修改选中物件）');
        expect(selectiontools).toContain('(single ? 152 : 96)');
        expect(css).toContain('.selection-tools button.quick-paint { position: relative; }');
        expect(css).toContain(".selection-tools button.quick-paint .quick-paint-chip { position: absolute;");
        expect(css).toContain('.selection-tools button.quick-paint.popover-open {');
    });

    it('点击快捷按钮就近打开同一颜色弹窗，且点击按钮不会先关闭导致无法切换', () => {
        expect(bucket).toMatch(/\[\['btnQuickFill', 'fill'\], \['btnQuickStroke', 'stroke'\]\] as \[string, BucketSlot\]\[\]/);
        expect(bucket).toContain('openBucketPicker(slot, true, b);');
        expect(bucket).toContain("t.closest('#bucketFillSlot, #bucketStrokeSlot, #btnQuickFill, #btnQuickStroke')");
        // 弹窗优先右/左贴靠按钮，空间不足翻到另一侧或上方
        expect(bucket).toContain('const leftSide = r ? r.left - pw - gap : 76;');
        expect(bucket).toContain('const above = r.top - ph - gap;');
    });

    it('原生取色器（选择颜色…）以触发按钮为锚点就近弹出，而不是固定在左下角', () => {
        expect(bucket).toMatch(/function positionNativeColorInput[\s\S]{0,900}input\.style\.position = 'fixed';[\s\S]{0,400}void input\.offsetWidth;/);
        expect(bucket).toMatch(/function openNativePaintPicker[\s\S]{0,700}positionNativeColorInput\(input\);[\s\S]{0,200}showPicker\(\)/);
        expect(bucket).toContain("$opt('paintPopPick') || $opt('paintPopover')");
    });
});
