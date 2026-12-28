import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const source = readFileSync(new URL('../src/selftest.ts', import.meta.url), 'utf8');

describe('内置自检：标注类检查隔离用户 HUD 偏好与视口', () => {
    it('提供 withIsolatedHud 沙箱并恢复用户设置与抽屉状态', () => {
        expect(source).toContain('const withIsolatedHud = <T>(fn: () => T): T => {');
        expect(source).toContain('s.measureSize = true; s.measureCanvas = true;');
        expect(source).toContain('insp?.classList.add(\'collapsed\')');
        expect(source).toContain('Object.assign(s, prev);');
        expect(source).toContain('if (insp && !prevCollapsed) insp.classList.remove(\'collapsed\');');
    });

    it('角度与标注数值检查均运行在隔离 HUD + 空白模型中，不依赖当前画布与缩放', () => {
        const angle = source.slice(source.indexOf("check('画布角度数值可编辑'"), source.indexOf("check('虚线描边渲染'"));
        expect(angle).toContain('withIsolatedHud(() =>');
        expect(angle).toContain('withIsolatedModel(() =>');
        expect(angle).toContain("buildElement('rect', 40, 180)");
        const editable = source.slice(source.indexOf("check('标注数值可编辑'"), source.indexOf("check('物件间距标注'"));
        expect(editable).toContain('withIsolatedHud(() => withIsolatedModel(() =>');
        expect(editable).toContain("buildElement('rect', 40, 180)");
        expect(editable).not.toContain('state.model.elements.find(e => !e.locked)');
    });
});
