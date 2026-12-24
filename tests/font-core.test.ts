import { describe, expect, it } from 'vitest';
import { fontFamilyCss, fontNameFromFile, fontOptionValue, fontStackUsesFamily, isFontFileName, matchFontOption, parseFontStack, sanitizeFontFamily } from '../src/font-core';

describe('custom font core', () => {
    it('sanitizes family names', () => {
        expect(sanitizeFontFamily('My Font.ttf')).toBe('My Font');
        expect(sanitizeFontFamily('  Bad<>Name  ')).toBe('Bad Name');
        expect(sanitizeFontFamily('思源黑体-Heavy.woff2')).toBe('思源黑体-Heavy');
        expect(sanitizeFontFamily('')).toBe('');
        expect(sanitizeFontFamily('a'.repeat(200)).length).toBe(64);
    });

    it('extracts names from file names and validates extensions', () => {
        expect(fontNameFromFile('HarmonyOS Sans.otf')).toBe('HarmonyOS Sans');
        expect(isFontFileName('font.woff2')).toBe(true);
        expect(isFontFileName('font.ttf')).toBe(true);
        expect(isFontFileName('photo.png')).toBe(false);
    });

    it('builds css stacks and option values', () => {
        expect(fontFamilyCss('My Font')).toBe("'My Font', sans-serif");
        expect(fontOptionValue('My Font', 700)).toBe("'My Font', sans-serif|700");
    });

    it('parses font stacks and matches family names exactly', () => {
        expect(parseFontStack("'Noto Sans SC Variable', 'Source Han Sans SC', 'Microsoft YaHei', sans-serif"))
            .toEqual(['Noto Sans SC Variable', 'Source Han Sans SC', 'Microsoft YaHei', 'sans-serif']);
        expect(parseFontStack('"My, Font", Georgia, serif')).toEqual(['My, Font', 'Georgia', 'serif']);
        expect(parseFontStack('')).toEqual([]);
        // 子串不再误匹配：'Sans' / 'Noto Sans' 都不算命中完整家族
        expect(fontStackUsesFamily("'Noto Sans SC Variable', sans-serif", 'Sans')).toBe(false);
        expect(fontStackUsesFamily("'Noto Sans SC Variable', sans-serif", 'Noto Sans')).toBe(false);
        expect(fontStackUsesFamily("'Noto Sans SC Variable', sans-serif", 'Noto Sans SC Variable')).toBe(true);
        expect(fontStackUsesFamily("'Noto Sans SC Variable', sans-serif", 'noto sans sc variable')).toBe(true);
        expect(fontStackUsesFamily("'My Font', sans-serif", 'My')).toBe(false);
        expect(fontStackUsesFamily("'My Font', sans-serif", 'My Font')).toBe(true);
    });

    it('matches font select options and flags missing / external fonts', () => {
        const values = ["'Noto Sans SC Variable', sans-serif|400", 'sans-serif|400'];
        expect(matchFontOption(values, "'Noto Sans SC Variable', sans-serif", 400))
            .toEqual({ value: "'Noto Sans SC Variable', sans-serif|400", missing: false });
        // 只有 400 选项时，700 字重也回显到同家族的 400 项
        expect(matchFontOption(values, "'Noto Sans SC Variable', sans-serif", 700))
            .toEqual({ value: "'Noto Sans SC Variable', sans-serif|400", missing: false });
        // 缺失 / 外部字体返回 missing 标记与临时选项值，避免静默跳回默认项
        expect(matchFontOption(values, "'My Local Font', sans-serif", 400))
            .toEqual({ value: "'My Local Font', sans-serif|400", missing: true });
        expect(matchFontOption(values, "'My Local Font', sans-serif", 700))
            .toEqual({ value: "'My Local Font', sans-serif|700", missing: true });
    });
});
