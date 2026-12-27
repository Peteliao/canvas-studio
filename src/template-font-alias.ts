/* 模板字体别名：把宿主内置可变思源字体映射为模板使用的 'Noto Sans SC' / 'Noto Serif SC' */

const FONT_FAMILY_ALIAS: Record<string, string> = {
    'Noto Sans SC Variable': 'Noto Sans SC',
    'Noto Serif SC Variable': 'Noto Serif SC'
};

/** 从宿主 @font-face cssText 提取并生成别名规则，把相对字体 URL 解析为绝对 URL */
export function buildFontAliasCss(rules: readonly string[], baseHref: string): string {
    const out: string[] = [];
    for (const raw of rules) {
        const famMatch = /font-family:\s*([^;}]+)/i.exec(raw);
        if (!famMatch) continue;
        const fam = famMatch[1].trim().replace(/^['"]|['"]$/g, '');
        const target = FONT_FAMILY_ALIAS[fam];
        if (!target) continue;
        const rewritten = raw
            .replace(/url\(\s*['"]?([^'")]+)['"]?\s*\)/g, (_m, u: string) => `url(${new URL(u, baseHref).href})`)
            .replace(/font-family:\s*[^;]+;/i, `font-family: "${target}";`);
        out.push(rewritten);
    }
    return out.join('\n');
}

/** 读取宿主文档样式表中的内置可变思源字体 @font-face 并生成模板别名样式 */
export function collectHostFontAliasCss(): string {
    const chunks: string[] = [];
    for (const sheet of Array.from(document.styleSheets)) {
        try {
            const texts: string[] = [];
            for (const rule of Array.from(sheet.cssRules || [])) {
                if (rule.type === CSSRule.FONT_FACE_RULE) texts.push(rule.cssText);
            }
            const css = buildFontAliasCss(texts, sheet.href || document.baseURI);
            if (css) chunks.push(css);
        } catch { /* 跨源样式表不可读时跳过 */ }
    }
    return chunks.join('\n');
}
