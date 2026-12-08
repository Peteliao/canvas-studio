import { describe, expect, it } from 'vitest';
import { fontFamilyCss, fontNameFromFile, fontOptionValue, isFontFileName, sanitizeFontFamily } from '../src/font-core';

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
});
