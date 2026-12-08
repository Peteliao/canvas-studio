/* 自定义字体：名称清理与选项值生成（纯函数） */
export const FONT_MAX_BYTES = 20 * 1024 * 1024;
const FONT_EXT_RE = /\.(ttf|otf|woff2?|eot)$/i;

export function sanitizeFontFamily(raw: string): string {
    const cleaned = (raw || '')
        .replace(FONT_EXT_RE, '')
        .replace(/[^\p{L}\p{N}\s._-]/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 64);
    return cleaned;
}

export function fontNameFromFile(fileName: string): string {
    return sanitizeFontFamily(fileName);
}

export function isFontFileName(fileName: string): boolean {
    return FONT_EXT_RE.test(fileName || '');
}

/** 生成可直接写入 text.fontFamily 的 CSS 字体栈 */
export function fontFamilyCss(family: string): string {
    const safe = family.replace(/["'\\]/g, '');
    return `'${safe}', sans-serif`;
}

/** 字体下拉框的选项值：家族|字重 */
export function fontOptionValue(family: string, weight = 400): string {
    return `${fontFamilyCss(family)}|${weight}`;
}
