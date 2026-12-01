import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8');

describe('锁徽标与右键快捷菜单', () => {
    it('锁徽标可点击解除单个物件锁定', () => {
        const render = read('../src/render.ts');
        const actions = read('../src/actions.ts');
        expect(render).toContain("badge.dataset.act = 'unlockOne'");
        expect(actions).toMatch(/unlockOne:\s*arg\s*=>/);
    });

    it('锁徽标按缩放反向补偿保持可点尺寸', () => {
        const render = read('../src/render.ts');
        const css = read('../style.css');
        expect(render).toContain("layer.style.setProperty('--lock-scale'");
        expect(css).toContain('scale(var(--lock-scale, 1))');
    });

    it('右键菜单提供锁定、组合与文本排版动作', () => {
        const ctx = read('../src/contextmenu.ts');
        const actions = read('../src/actions.ts');
        expect(ctx).toContain("act: 'toggleLock'");
        expect(ctx).toContain("act: 'groupSelected'");
        expect(ctx).toContain("subId: 'font'");
        expect(ctx).toContain("subId: 'weight'");
        expect(actions).toMatch(/setTextStyle:\s*arg\s*=>/);
    });

    it('右键菜单提供置顶与置底', () => {
        const ctx = read('../src/contextmenu.ts');
        expect(ctx).toContain("label: '置顶', act: 'layer', arg: 'top'");
        expect(ctx).toContain("label: '置底', act: 'layer', arg: 'bottom'");
    });

    it('界面内统一屏蔽浏览器原生右键菜单', () => {
        const interaction = read('../src/interaction.ts');
        expect(interaction).toMatch(/window\.addEventListener\('contextmenu', e => \{[\s\S]{0,180}e\.preventDefault\(\);/);
    });
});
