import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import '../src/state';
import { hudLimitFor, HUD_PRECISE_LIMIT, HUD_SIMPLE_LIMIT } from '../src/measure-geometry';

const read = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8');

function luminance(hex: string): number {
    const channels = hex.replace('#', '').match(/../g)!.map(x => parseInt(x, 16) / 255)
        .map(v => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
    return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}
function contrast(a: string, b: string): number {
    const l1 = luminance(a), l2 = luminance(b);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

const css = read('../style.css');
const html = read('../index.html');

describe('主题对比度与高对比度模式', () => {
    it('浅色与深色次级文字达到 WCAG AA（≥4.5:1）', () => {
        expect(css).toMatch(/:root\s*\{[\s\S]*?--text-3:\s*#657088;/);
        expect(css).toMatch(/body\[data-theme="dark"\]\s*\{[\s\S]*?--text-3:\s*#9aa5bc;/);
        expect(contrast('#657088', '#ffffff')).toBeGreaterThanOrEqual(4.5);
        expect(contrast('#657088', '#f8f9fd')).toBeGreaterThanOrEqual(4.5);
        expect(contrast('#9aa5bc', '#1a1e28')).toBeGreaterThanOrEqual(4.5);
    });

    it('深色 + 高对比度有独立配色，不再出现深底深字', () => {
        expect(css).toMatch(/body\[data-theme="dark"\]\[data-contrast="high"\]\s*\{[^}]*--text-2:\s*#e8ebf3;[^}]*--text-3:\s*#cdd5e6;/);
        expect(contrast('#e8ebf3', '#1a1e28')).toBeGreaterThanOrEqual(7);
        expect(contrast('#cdd5e6', '#1a1e28')).toBeGreaterThanOrEqual(7);
        expect(contrast('#2c3548', '#ffffff')).toBeGreaterThanOrEqual(7);
    });

    it('白字主色按钮使用 --primary-strong 并达到 AA', () => {
        expect(css).toMatch(/\.btn-primary\s*\{[^}]*background:\s*var\(--primary-strong\)/);
        expect(css).toMatch(/:root\s*\{[\s\S]*?--primary-strong:\s*#3d57e8;/);
        expect(css).toMatch(/body\[data-theme="dark"\]\s*\{[\s\S]*?--primary-strong:\s*#4a63f5;/);
        expect(contrast('#ffffff', '#3d57e8')).toBeGreaterThanOrEqual(4.5);
        expect(contrast('#ffffff', '#4a63f5')).toBeGreaterThanOrEqual(4.5);
    });

    it('不再使用 9px 辅助字号', () => {
        expect(css).not.toMatch(/font-size:\s*9px/);
    });

    it('视图菜单提供高对比度模式开关并带勾选态', () => {
        expect(html).toContain('data-act="toggleContrast"');
        expect(html).toContain('id="btnContrast"');
        expect(html).toContain('role="menuitemcheckbox"');
        expect(html).toContain('id="i-contrast"');
        const actions = read('../src/actions.ts');
        expect(actions).toContain('toggleContrast: () => toggleContrast()');
        const theme = read('../src/theme.ts');
        expect(theme).toContain("cb.setAttribute('aria-checked', String(on))");
    });
});

describe('标注 HUD 档位（简洁 / 精准）', () => {
    it('简洁档收紧阈值，精准档或按住 Alt 时恢复全量', () => {
        expect(HUD_SIMPLE_LIMIT.gap).toBeLessThan(HUD_PRECISE_LIMIT.gap);
        expect(HUD_SIMPLE_LIMIT.align).toBeLessThan(HUD_PRECISE_LIMIT.align);
        expect(HUD_SIMPLE_LIMIT.guide).toBeLessThan(HUD_PRECISE_LIMIT.guide);
        expect(hudLimitFor('gap', true, false)).toBe(HUD_SIMPLE_LIMIT.gap);
        expect(hudLimitFor('gap', true, true)).toBe(HUD_PRECISE_LIMIT.gap);
        expect(hudLimitFor('gap', false, false)).toBe(HUD_PRECISE_LIMIT.gap);
        expect(hudLimitFor('align', true, false)).toBe(HUD_SIMPLE_LIMIT.align);
        expect(hudLimitFor('guide', true, false)).toBe(HUD_SIMPLE_LIMIT.guide);
    });

    it('状态栏提供档位切换按钮，动作表已注册', () => {
        expect(html).toContain('id="statusHudMode"');
        expect(html).toContain('data-act="toggleHudMode"');
        const actions = read('../src/actions.ts');
        expect(actions).toContain('toggleHudMode: () => { toggleHudMode(); drawMeasure(); }');
        const measure = read('../src/measure.ts');
        expect(measure).toContain("state.settings.hudMode !== 'precise'");
        expect(measure).toContain('bindHudBoost()');
        expect(measure).toContain('simple && !hudBoost && nearest.indexOf(m) < 0');
    });

    it('空态卡片提供插入文字 / 模板库 / 导入图片快捷入口', () => {
        const hint = html.slice(html.indexOf('id="emptyHint"'), html.indexOf('id="selectionPanel"'));
        expect(hint).toContain('class="empty-actions"');
        expect(hint).toContain('data-act="addShape" data-arg="text"');
        expect(hint).toContain('data-act="openTemplateLibrary"');
        expect(hint).toContain('data-act="placeImageLocalFile"');
    });
});

describe('设置默认值与非法值回落', () => {
    afterEach(() => { vi.unstubAllGlobals(); });

    it('默认使用简洁档与普通对比度，非法存档值自动回落', async () => {
        const store = new Map<string, string>();
        vi.stubGlobal('localStorage', {
            getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
            setItem: (k: string, v: string) => { store.set(k, v); },
            removeItem: (k: string) => { store.delete(k); }
        });
        const { loadSettings } = await import('../src/db');
        const defaults = loadSettings();
        expect(defaults.hudMode).toBe('simple');
        expect(defaults.contrast).toBe('normal');

        const key = 'canvas_studio_settings_v3';
        store.set(key, JSON.stringify({ contrast: 'weird', hudMode: 'weird', theme: 'dark' }));
        const loaded = loadSettings();
        expect(loaded.theme).toBe('dark');
        expect(loaded.contrast).toBe('normal');
        expect(loaded.hudMode).toBe('simple');

        store.set(key, JSON.stringify({ contrast: 'high', hudMode: 'precise' }));
        const strict = loadSettings();
        expect(strict.contrast).toBe('high');
        expect(strict.hudMode).toBe('precise');
    });
});
