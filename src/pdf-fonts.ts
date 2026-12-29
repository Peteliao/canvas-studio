/* PDF 字体资源：内置思源黑体 / 思源宋体静态 TTF 按需加载 + 自定义字体原始字节 + 系统/WOFF2 字体风格回退。
 * 运行时仅在浏览器中按需 fetch（离线优先，Service Worker 运行时缓存），PDF 核心保持纯函数。 */
import type { CanvasElement } from './types';
import type { PdfFontMatch, PdfFontProvider } from './pdf-vector';
import { parseFontStack } from './font-core';
import { getCustomFontData } from './fonts';
import { parseTTF } from './ttf';

export type PdfBuiltinKind = 'sans' | 'serif';
type BuiltinKey = 'sans-400' | 'sans-700' | 'serif-400' | 'serif-700';

const BUILTIN_FILES: Record<BuiltinKey, string> = {
    'sans-400': 'NotoSansSC-Regular.ttf',
    'sans-700': 'NotoSansSC-Bold.ttf',
    'serif-400': 'NotoSerifSC-Regular.ttf',
    'serif-700': 'NotoSerifSC-Bold.ttf'
};
const BUILTIN_NAMES: Record<BuiltinKey, string> = {
    'sans-400': 'NotoSansSC-Regular',
    'sans-700': 'NotoSansSC-Bold',
    'serif-400': 'NotoSerifSC-Regular',
    'serif-700': 'NotoSerifSC-Bold'
};
const KIND_LABEL: Record<PdfBuiltinKind, string> = { sans: '思源黑体', serif: '思源宋体' };

const fontCache = new Map<BuiltinKey, Promise<Uint8Array>>();
const loaded = new Map<BuiltinKey, Uint8Array>();
const failed = new Set<BuiltinKey>();

function fontUrl(file: string): string {
    const base = typeof document !== 'undefined' ? document.baseURI : 'http://localhost/';
    return new URL(`./templates/src/fonts/${file}`, base).href;
}

function loadBuiltin(key: BuiltinKey): Promise<Uint8Array> {
    if (loaded.has(key)) return Promise.resolve(loaded.get(key)!);
    if (failed.has(key)) return Promise.reject(new Error('字体加载失败'));
    let p = fontCache.get(key);
    if (!p) {
        p = fetch(fontUrl(BUILTIN_FILES[key]))
            .then(res => {
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                return res.arrayBuffer();
            })
            .then(buf => {
                const bytes = new Uint8Array(buf);
                loaded.set(key, bytes);
                return bytes;
            })
            .catch(err => {
                failed.add(key);
                fontCache.delete(key);
                throw err;
            });
        fontCache.set(key, p);
    }
    return p;
}

const SERIF_RE = /serif|song|sung|ming|kai|wenkai|xiaowei|playfair|fraunces|times|georgia|garamond|baskerville|simsun|宋|明|楷|文楷|小薇/i;
const SANS_RE = /sans|hei|gothic|yahei|pingfang|smiley|grotesk|syne|arial|helvetica|segoe|roboto|inter|黑|雅黑|苹方/i;

/** 字体家族风格判定：精确内置思源字体返回 exact=true，其余按名称关键词归入黑体/宋体 */
export function classifyPdfFontFamily(family: string): { kind: PdfBuiltinKind; exact: boolean } {
    const f = (family || '').trim().replace(/^['"]|['"]$/g, '');
    const lower = f.toLowerCase();
    if (lower === 'noto sans sc' || lower === 'noto sans sc variable') return { kind: 'sans', exact: true };
    if (lower === 'noto serif sc' || lower === 'noto serif sc variable') return { kind: 'serif', exact: true };
    if (lower === 'serif' || lower === 'ui-serif') return { kind: 'serif', exact: false };
    if (lower === 'sans-serif' || lower === 'ui-sans-serif' || lower === 'system-ui' || lower === 'monospace') return { kind: 'sans', exact: false };
    if (SERIF_RE.test(f)) return { kind: 'serif', exact: false };
    if (SANS_RE.test(f)) return { kind: 'sans', exact: false };
    return { kind: 'sans', exact: false };
}

function isTrueTypeBytes(bytes: Uint8Array): boolean {
    if (bytes.length < 12) return false;
    const tag = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
    return tag === 'true' || (bytes[0] === 0 && bytes[1] === 1 && bytes[2] === 0 && bytes[3] === 0);
}

interface FontNeed { family: string; bold: boolean; }

function primaryFamily(stack: string): string {
    const fams = parseFontStack(stack);
    return fams[0] || 'sans-serif';
}

/** 某个字体家族 + 字重最终需要的内置字体（自定义 TTF 返回 null，表示无需内置） */
function builtinKeyFor(family: string, bold: boolean): BuiltinKey | null {
    const custom = getCustomFontData(family);
    if (custom && isTrueTypeBytes(new Uint8Array(custom))) return null;
    const kind = classifyPdfFontFamily(family).kind;
    return `${kind}-${bold ? 700 : 400}` as BuiltinKey;
}

function collectNeeds(elements: readonly CanvasElement[]): FontNeed[] {
    const needs: FontNeed[] = [];
    const addStack = (stack: string, bold: boolean): void => {
        needs.push({ family: primaryFamily(stack), bold });
    };
    for (const el of elements) {
        if (!el.visible || !el.exportVisible) continue;
        if (el.type === 'text' && el.text) {
            const t = el.text;
            const boldAny = t.fontWeight >= 600 || t.runs.some(r => r.bold);
            addStack(t.fontFamily, boldAny);
            if (!boldAny) addStack(t.fontFamily, false);
        } else if (el.type === 'table' && el.table) {
            const spec = el.table;
            let boldAny = false;
            for (const row of spec.cells) {
                for (const cell of row) {
                    if (!cell) continue;
                    if ((cell.fontWeight || 0) >= 600 || cell.bold || cell.runs.some(r => r.bold)) boldAny = true;
                }
            }
            addStack(spec.fontFamily, boldAny);
        } else if (el.type === 'dimension' && el.dimension) {
            addStack(el.dimension.fontFamily, false);
        }
    }
    return needs;
}

/** 预加载本次导出实际需要的内置 TTF（按字体风格与字重按需加载，避免一次拉取全部字体） */
export async function preloadPdfFonts(elements: readonly CanvasElement[]): Promise<void> {
    const keys = new Set<BuiltinKey>();
    for (const need of collectNeeds(elements)) {
        const key = builtinKeyFor(need.family, need.bold);
        if (key) {
            keys.add(key);
            if (!need.bold) keys.add(key.replace('-700', '-400') as BuiltinKey);
        }
    }
    if (!keys.size) keys.add('sans-400');
    const tasks: Promise<unknown>[] = [];
    for (const key of keys) {
        tasks.push(loadBuiltin(key).catch(async () => {
            // 粗体缺失时回退同风格常规体，保证仍可嵌入真字体
            const fallback = key.replace('-700', '-400') as BuiltinKey;
            if (fallback !== key) await loadBuiltin(fallback).catch(() => undefined);
        }));
    }
    await Promise.all(tasks);
}

/** 扫描会回退到内置思源字体的字体家族（用于界面提示） */
export function pdfFontFallbacks(elements: readonly CanvasElement[]): string[] {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const need of collectNeeds(elements)) {
        const custom = getCustomFontData(need.family);
        if (custom && isTrueTypeBytes(new Uint8Array(custom))) continue;
        const cls = classifyPdfFontFamily(need.family);
        if (cls.exact) continue;
        const label = `${need.family} → ${KIND_LABEL[cls.kind]}`;
        if (!seen.has(label)) { seen.add(label); out.push(label); }
    }
    return out;
}

/** 创建同步字体解析器：必须先在 preloadPdfFonts 之后调用 */
export function createPdfFontProvider(): PdfFontProvider {
    return {
        resolve(stack: string, bold: boolean): PdfFontMatch | null {
            const family = primaryFamily(stack);
            const custom = getCustomFontData(family);
            if (custom) {
                const bytes = new Uint8Array(custom);
                if (isTrueTypeBytes(bytes)) {
                    let baseName = family.replace(/[^A-Za-z0-9_-]/g, '') || 'CustomFont';
                    try {
                        const parsed = parseTTF(bytes);
                        baseName = parsed.postScriptName || baseName;
                    } catch { /* 解析失败时使用清理后的家族名 */ }
                    return {
                        key: `custom:${family}`,
                        baseName, bytes, bold: false,
                        serif: classifyPdfFontFamily(family).kind === 'serif',
                        fallbackFrom: null
                    };
                }
            }
            const cls = classifyPdfFontFamily(family);
            let key: BuiltinKey = `${cls.kind}-${bold ? 700 : 400}` as BuiltinKey;
            let actualBold = bold;
            let bytes = loaded.get(key);
            if (!bytes && bold) {
                key = `${cls.kind}-400` as BuiltinKey;
                actualBold = false;
                bytes = loaded.get(key);
            }
            if (!bytes) {
                key = 'sans-400';
                actualBold = false;
                bytes = loaded.get(key);
            }
            if (!bytes) return null;
            return {
                key: `builtin:${key}`,
                baseName: BUILTIN_NAMES[key],
                bytes,
                serif: key.startsWith('serif'),
                bold: actualBold,
                fallbackFrom: cls.exact ? null : family
            };
        }
    };
}

/** 供导出界面/测试查询：某字体栈最终落到的内置字体标签 */
export function pdfFontTargetLabel(family: string): string {
    const custom = getCustomFontData(family);
    if (custom && isTrueTypeBytes(new Uint8Array(custom))) return '嵌入自定义 TTF';
    const cls = classifyPdfFontFamily(family);
    if (cls.exact) return KIND_LABEL[cls.kind];
    return `${KIND_LABEL[cls.kind]}（回退）`;
}

/** 导出文本中所有用到的字体家族（用于测试与提示） */
export function collectPdfFontFamilies(elements: readonly CanvasElement[]): string[] {
    const out = new Set<string>();
    for (const need of collectNeeds(elements)) out.add(need.family);
    return [...out];
}

