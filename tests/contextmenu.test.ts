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

    it('右键菜单提供翻转、沿轴镜像与镜像副本，且图标精灵齐备', () => {
        const ctx = read('../src/contextmenu.ts');
        const actions = read('../src/actions.ts');
        const html = read('../index.html');
        expect(ctx).toContain("label: '左右翻转', act: 'flipHorizontal', icon: 'flip-h'");
        expect(ctx).toContain("label: '上下翻转', act: 'flipVertical', icon: 'flip-v'");
        expect(ctx).toContain("label: '沿轴镜像', act: 'mirrorAxis', icon: 'mirror-axis'");
        expect(ctx).toContain("label: '镜像副本', act: 'mirrorAxisCopy', icon: 'mirror-copy'");
        expect(actions).toMatch(/flipHorizontal:\s*\(\)\s*=>\s*flipSelected\('x'\)/);
        expect(actions).toMatch(/flipVertical:\s*\(\)\s*=>\s*flipSelected\('y'\)/);
        expect(actions).toMatch(/mirrorAxis:\s*\(\)\s*=>\s*startMirrorPending\(false\)/);
        expect(actions).toMatch(/mirrorAxisCopy:\s*\(\)\s*=>\s*startMirrorPending\(true\)/);
        ['flip-h', 'flip-v', 'mirror-axis', 'mirror-copy'].forEach(name => expect(html).toContain(`<symbol id="i-${name}"`));
    });

    it('翻转只镜像内容层，选框与手柄保持原方向', () => {
        const css = read('../style.css');
        expect(css).toMatch(/\.canvas-element\.flip-x\s*>[\s\S]{0,200}scaleX\(-1\)/);
        expect(css).toMatch(/\.canvas-element\.flip-y\s*>[\s\S]{0,200}scaleY\(-1\)/);
        expect(css).not.toMatch(/\.canvas-element\.flip-x\s+\.resizer/);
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
