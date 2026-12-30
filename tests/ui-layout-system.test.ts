import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const read = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8');
const css = read('../style.css');
const html = read('../app.html');

describe('工具架信息架构与固定色槽', () => {
    it('高频创建工具排在装饰工具之前，色槽固定在滚动区外', () => {
        const railStart = html.indexOf('class="tool-rail"');
        const railEnd = html.indexOf('</aside>', railStart);
        const rail = html.slice(railStart, railEnd);
        const pos = (needle: string) => {
            const i = rail.indexOf(needle);
            expect(i, needle).toBeGreaterThan(-1);
            return i;
        };
        expect(pos('id="railTextGroup"')).toBeLessThan(pos('id="railEffectGroup"'));
        expect(pos('id="railBucket"')).toBeLessThan(pos('id="railEffectGroup"'));
        expect(pos('data-act="openTemplateLibrary"')).toBeLessThan(pos('id="railEffectGroup"'));
        // 色槽卡片位于 rail-scroll 闭合之后（工具架底部固定区）
        const scrollEnd = rail.indexOf('id="bucketColorCard"');
        expect(scrollEnd).toBeGreaterThan(pos('id="railTransparency"'));
        expect(rail.indexOf('class="rail-menu rail-menu-shapes"')).toBeGreaterThan(scrollEnd);
    });

    it('工具按钮高度收敛到 44px，色槽有固定底栏样式', () => {
        expect(css).toMatch(/\.rail-btn\s*\{[^}]*min-height:\s*44px/);
        expect(css).toMatch(/\.rail-color-card\s*\{[^}]*margin-top:\s*auto/);
        expect(css).toMatch(/\.rail-scroll\s*\{[^}]*min-height:\s*0/);
    });
});

describe('上下文工具条分区与条件显示', () => {
    it('页面操作条嵌入顶部工具条，选中物件操作条独立成行', () => {
        expect(html).toContain('class="contextbar-main" id="contextbarMain"');
        expect(html).toContain('class="contextbar-fixed"');
        const mainStart = html.indexOf('id="contextbarMain"');
        const pageStart = html.indexOf('class="page-strip"', mainStart);
        const fixedStart = html.indexOf('class="contextbar-fixed"', pageStart);
        expect(mainStart).toBeLessThan(pageStart);
        expect(pageStart).toBeLessThan(fixedStart);
        const main = html.slice(mainStart, pageStart);
        expect(main).toContain('id="btnUndo"');
        expect(main).toContain('id="canvasW"');
        expect(main).not.toContain('id="alignTools"');
        const fixed = html.slice(fixedStart, html.indexOf('id="selectionStrip"', fixedStart));
        expect(fixed).toContain('id="btnPreview"');
        expect(fixed).toContain('id="btnGuides"');
        expect(fixed).toContain('id="moveStep"');
        const stripStart = html.indexOf('id="selectionStrip"');
        const strip = html.slice(stripStart, html.indexOf('<!-- ============ 工作区', stripStart));
        ['alignTools', 'distributeTools', 'booleanTools', 'groupTools', 'linkTools', 'componentTools'].forEach(id => {
            expect(strip).toContain(`id="${id}"`);
        });
        expect(css).toMatch(/\.contextbar-main\s*\{[^}]*overflow-x:\s*auto/);
        // 左侧全局控件按内容宽度占位，页面操作紧跟在画布设置之后靠左排列，右上角固定开关靠右
        expect(css).toMatch(/\.contextbar-main\s*\{[^}]*flex:\s*0 1 auto/);
        expect(css).toMatch(/\.contextbar-fixed\s*\{[^}]*flex-shrink:\s*0[^}]*margin-left:\s*auto/);
        expect(css).toMatch(/\.selection-strip\s*\{[^}]*display:\s*flex/);
        expect(css).toMatch(/\.page-strip\s*\{[^}]*flex:\s*0 0 auto/);
        expect(css).toMatch(/\.contextbar\s*\{[^}]*overflow:\s*visible/);
    });

    it('单选不再铺开整组组合/关联不可用按钮', () => {
        const panel = read('../src/panel.ts');
        expect(panel).toContain("$('groupTools').style.display = (n >= 2 || hasGroupRel)");
        expect(panel).toContain("$('linkTools').style.display = (n >= 2 || hasLinkRel)");
    });
});

describe('响应式断点与窄屏底部抽屉', () => {
    it('统一 1280 / 1024 / 768 三档断点，旧断点已移除', () => {
        expect(css).toContain('@media (max-width: 1279px)');
        expect(css).toContain('@media (max-width: 1023px)');
        expect(css).toContain('@media (max-width: 767px)');
        expect(css).not.toContain('@media (max-width: 1180px)');
        expect(css).not.toContain('@media (max-width: 900px)');
        expect(css).not.toContain('@media (max-width: 680px)');
    });

    it('窄屏抽屉具备横向标签、关闭按钮与可点击遮罩', () => {
        expect(html).toContain('id="btnInspectorClose"');
        expect(html).toContain('id="inspectorBackdrop"');
        expect(html).toContain('data-act="closeInspector"');
        const narrow = css.slice(css.indexOf('@media (max-width: 767px)'));
        expect(narrow).toContain('border-radius: 14px 14px 0 0');
        expect(narrow).toContain('.inspector-drawer-close { display: inline-flex; }');
        expect(narrow).toContain('.inspector-backdrop:not([hidden]) { display: block; }');
        const tools = read('../src/tools.ts');
        expect(tools).toContain('export function syncInspectorDrawer()');
        expect(tools).toContain('export function closeInspectorDrawer()');
        const actions = read('../src/actions.ts');
        expect(actions).toContain('closeInspector: () => closeInspectorDrawer()');
    });
});

describe('模板库口径与固定导入 CTA', () => {
    it('标题说明套数与配色成品数关系，导入按钮固定在滚动区外', () => {
        expect(read('../src/templates.ts')).toContain('共 ${GALLERY_TEMPLATES.length} 套模板 · 含 ${GALLERY_TOTAL_IMAGES} 张配色成品');
        expect(html).toContain('class="tpl-side-scroll"');
        const sideStart = html.indexOf('<div class="tpl-side">');
        const sideEnd = html.indexOf('<div class="modal-btns">', sideStart);
        const side = html.slice(sideStart, sideEnd);
        const importIdx = side.indexOf('tpl-import-bar');
        const openScrollIdx = side.indexOf('tpl-side-scroll');
        expect(importIdx).toBeGreaterThan(openScrollIdx);
        expect(side.slice(0, importIdx)).toMatch(/<\/div>\s*<\/div>\s*<div class="$/);
        expect(css).toContain('.tpl-side-scroll { flex: 1; min-height: 0; overflow-y: auto;');
    });
});

describe('全局 UI 层级令牌', () => {
    it('定义 8 级 --z-* 语义令牌并用于全局浮层', () => {
        for (const [name, val] of [
            ['--z-canvas', 1], ['--z-handle', 20], ['--z-toolbar', 30], ['--z-rail', 40],
            ['--z-menu', 60], ['--z-popover', 80], ['--z-modal', 300], ['--z-toast', 400]
        ]) {
            expect(css).toContain(`${name}: ${val};`);
        }
        expect(css).toMatch(/\.modal\s*\{[^}]*z-index:\s*var\(--z-modal\)/);
        expect(css).toMatch(/\.context-menu\s*\{[^}]*z-index:\s*var\(--z-toast\)/);
        expect(css).toMatch(/\.rail-menu\s*\{[^}]*z-index:\s*var\(--z-popover\)/);
        expect(css).toMatch(/\.topbar\s*\{[^}]*z-index:\s*var\(--z-menu\)/);
        // 原 30000 以上的全局离散层级已消除
        for (const v of ['30000', '30001', '31000', '40000']) expect(css).not.toContain(`z-index: ${v};`);
    });
});
