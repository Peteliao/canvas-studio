import { describe, expect, it } from 'vitest';
import { buildFontAliasCss } from '../src/template-font-alias';

describe('模板字体别名（待确认 #2 字体去重）', () => {
    it('将宿主可变思源字体映射为模板字体名并把相对 URL 解析为绝对 URL', () => {
        const css = buildFontAliasCss([
            '@font-face { font-family: "Noto Sans SC Variable"; font-style: normal; font-weight: 100 900; src: url(../assets/noto-sans-abc.woff2) format("woff2"); unicode-range: U+4e00-9fff; }',
            '@font-face { font-family: "Noto Serif SC Variable"; src: url(../assets/noto-serif-abc.woff2) format("woff2"); }',
            '@font-face { font-family: "Smiley Sans"; src: url(../assets/smiley.woff2); }'
        ], 'https://example.com/canvas-studio/assets/index.css');
        expect(css).toContain('font-family: "Noto Sans SC";');
        expect(css).toContain('font-family: "Noto Serif SC";');
        expect(css).toContain('url(https://example.com/canvas-studio/assets/noto-sans-abc.woff2)');
        expect(css).toContain('font-weight: 100 900;');
        expect(css).not.toContain('Smiley Sans');
    });
});
