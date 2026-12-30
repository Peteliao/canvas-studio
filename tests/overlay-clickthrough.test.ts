import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { isCanvasChromeTarget } from '../src/ui-guard';

const read = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8');

/** 模拟 DOM 元素：只实现 isCanvasChromeTarget 用到的 closest */
function fakeTarget(insideViewport: boolean, uiSelectors: string[] = []): Element {
    return {
        closest(sel: string): object | null {
            if (sel === '#viewport') return insideViewport ? {} : null;
            return uiSelectors.includes(sel) ? {} : null;
        }
    } as unknown as Element;
}

describe('画布浮层穿透防护（isCanvasChromeTarget）', () => {
    it('凡是不在 #viewport 内的界面元素都视为 UIKit，不参与画布命中', () => {
        // 更新提示条、填充/描边弹窗、线条端点弹窗、页条、右键菜单、顶栏等 body 级界面
        expect(isCanvasChromeTarget(fakeTarget(false))).toBe(true);
        expect(isCanvasChromeTarget(fakeTarget(false, ['.update-banner']))).toBe(true);
        expect(isCanvasChromeTarget(fakeTarget(false, ['.paint-pop']))).toBe(true);
        expect(isCanvasChromeTarget(fakeTarget(false, ['.cap-pop']))).toBe(true);
    });

    it('#viewport 内的画布内容与操作手柄不被误判为界面', () => {
        for (const sel of ['.canvas', '.canvas-element', '.shape-layer', '.resizer', '.rotator',
            '.pivot-handle', '.rotate-mark', '.curve-node', '.curve-ctrl', '.guide-line',
            '.dimension-handle', '.light-rig-handle', '.transparency-handle']) {
            expect(isCanvasChromeTarget(fakeTarget(true, [sel])), sel).toBe(false);
        }
    });

    it('#viewport 内的界面浮层仍会拦截点击', () => {
        for (const sel of ['.selection-tools', '.fit-float', '.measure-tag', '.guide-ctrl',
            '.style-brush-menu', '.shape-convert-menu']) {
            expect(isCanvasChromeTarget(fakeTarget(true, [sel])), sel).toBe(true);
        }
    });

    it('空目标或非元素目标安全返回 false', () => {
        expect(isCanvasChromeTarget(null)).toBe(false);
        expect(isCanvasChromeTarget(undefined)).toBe(false);
        expect(isCanvasChromeTarget({} as EventTarget)).toBe(false);
    });

    it('交互与右键菜单统一走共享防护，且不再维护易失配的 class 名单', () => {
        const interaction = read('../src/interaction.ts');
        const contextmenu = read('../src/contextmenu.ts');
        expect(interaction).toContain("import { isCanvasChromeTarget } from './ui-guard';");
        expect(contextmenu).toContain("import { isCanvasChromeTarget } from './ui-guard';");
        expect(interaction).not.toContain('.paint-popover');
        expect(contextmenu).not.toContain('.paint-popover');
        // 指针按下 / 双击 / 右键 / 颜料桶悬停都要先过界面判定
        expect(interaction).toMatch(/function onPointerDown[\s\S]{0,4000}if \(!bucketMeasure && isChromeUI\(target\)\) return;/);
        expect(interaction).toMatch(/window\.addEventListener\('dblclick',[\s\S]{0,240}if \(isChromeUI\(t\)\) return;/);
        expect(interaction).toMatch(/window\.addEventListener\('contextmenu',[\s\S]{0,420}if \(isChromeUI\(t\)\) return;/);
        expect(interaction).toMatch(/if \(state\.tool === 'bucket'\) \{\s*clearAnchorHover\(\);\s*if \(isChromeUI\(e\.target as HTMLElement\)\) \{/);
    });
});
