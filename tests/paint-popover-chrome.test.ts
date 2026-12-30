import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const read = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8');

describe('填充/描边设置弹窗（#paintPopover）不穿透选中后方物件', () => {
    const html = read('../app.html');
    const interaction = read('../src/interaction.ts');
    const contextmenu = read('../src/contextmenu.ts');

    function popoverClasses(): string[] {
        const tag = html.match(/<[^>]*\bid="paintPopover"[^>]*>/)?.[0] || '';
        const cls = tag.match(/\bclass="([^"]*)"/)?.[1] || '';
        return cls.split(/\s+/).filter(Boolean);
    }

    it('弹窗实际 class 被 isChromeUI / isChrome 识别，点击弹窗内控件不会落入画布命中', () => {
        const classes = popoverClasses();
        expect(classes.length).toBeGreaterThan(0);
        for (const cls of classes) {
            expect(interaction).toContain(`target.closest('.${cls}')`);
            expect(contextmenu).toContain(`target.closest('.${cls}')`);
        }
        expect(interaction).not.toContain(".closest('.paint-popover')");
        expect(contextmenu).not.toContain(".closest('.paint-popover')");
    });
});
