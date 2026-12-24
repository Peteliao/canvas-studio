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

/** 解析 CSS 字体栈（按逗号切分，保留引号内的逗号），返回去引号后的字体家族列表 */
export function parseFontStack(stack: string): string[] {
    const out: string[] = [];
    let cur = '';
    let quote = '';
    for (const ch of stack || '') {
        if (quote) {
            if (ch === quote) quote = '';
            else cur += ch;
        } else if (ch === '"' || ch === "'") {
            quote = ch;
        } else if (ch === ',') {
            const name = cur.trim();
            if (name) out.push(name);
            cur = '';
        } else {
            cur += ch;
        }
    }
    const name = cur.trim();
    if (name) out.push(name);
    return out;
}

/** 字体栈中是否精确包含某个字体家族（忽略大小写与引号，避免 'Sans' 误匹配 'Noto Sans SC'） */
export function fontStackUsesFamily(stack: string, family: string): boolean {
    const target = (family || '').trim().toLowerCase();
    if (!target) return false;
    return parseFontStack(stack).some(name => name.toLowerCase() === target);
}

/** 在字体下拉选项值中匹配「家族|字重」，找不到时返回缺失标记与临时选项值 */
export function matchFontOption(values: readonly string[], fontFamily: string, fontWeight: number): { value: string; missing: boolean } {
    const exact = `${fontFamily}|${fontWeight}`;
    const fallback = `${fontFamily}|400`;
    const found = values.find(v => v === exact || v === fallback);
    if (found) return { value: found, missing: false };
    return { value: exact, missing: true };
}
