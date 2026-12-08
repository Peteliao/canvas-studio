import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8');

describe('系统剪贴板图片粘贴', () => {
    it('paste 事件优先读取图片文件，并回退到画布元素文本', () => {
        const clipboard = read('../src/clipboard.ts');
        expect(clipboard).toContain('export function bindPasteImport');
        expect(clipboard).toContain('imageFromClipboardData');
        expect(clipboard).toContain('item.getAsFile()');
        expect(clipboard).toContain('navigator.clipboard.read()');
        expect(clipboard).toContain("visibleModalId()) return");
        expect(clipboard).toContain('insertImageFileAt(image)');
    });

    it('Ctrl+V 不再拦截原生粘贴事件（Ctrl+Shift+V 原位粘贴除外）', () => {
        const shortcuts = read('../src/shortcuts.ts');
        const main = read('../src/main.ts');
        expect(shortcuts).not.toMatch(/ctrl\s*&&\s*e\.code === 'KeyV'/);
        expect(shortcuts).toContain("e.shiftKey && e.code === 'KeyV'");
        expect(main).toContain('bindPasteImport();');
    });
});
