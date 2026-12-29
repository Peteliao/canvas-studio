import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import '../src/state';
import { makeEl } from './element-fixture';
import { makeText } from '../src/model';
import { createTable, setCellText } from '../src/table-core';
import { defaultDimensionSpec } from '../src/dimension-core';
import { parseTTF, subsetTTF } from '../src/ttf';
import { buildVectorPdfBytes } from '../src/pdf-vector';
import type { PdfFontProvider, PdfRasterRequest, PdfTextMetrics } from '../src/pdf-vector';
import type { PdfRasterImage } from '../src/pdf-core';
import type { CanvasElement, Fill } from '../src/types';

const FONT_PATH = new URL('../public/templates/src/fonts/NotoSansSC-Regular.ttf', import.meta.url);
const fontBytes = new Uint8Array(readFileSync(FONT_PATH));

const metrics: PdfTextMetrics = {
    width(_run, style, text) {
        let w = 0;
        for (const ch of text) w += ((ch.codePointAt(0) || 0) > 0x2e80 ? 1 : 0.55) * style.fontSize;
        return w + Math.max(0, [...text].length - 1) * style.letterSpacing;
    },
    fontBox(style) { return { ascent: style.fontSize * 0.88, descent: style.fontSize * 0.22 }; },
    inkAscent() { return 0; },
    inkDescent() { return 0; }
};

const provider: PdfFontProvider = {
    resolve() {
        return { key: 'test-noto-sans', baseName: 'NotoSansSC-Regular', bytes: fontBytes, serif: false, bold: false, fallbackFrom: null };
    }
};

function solid(color: string): Fill {
    return {
        enabled: true, mode: 'solid', color, start: color, end: color,
        stops: [{ color, pos: 0 }, { color, pos: 100 }],
        angle: 90, posX: 50, posY: 50, alpha: 1
    };
}

function textEl(id: string, text: string, x: number, y: number, w: number, h: number, extra?: Partial<CanvasElement>): CanvasElement {
    const el = makeEl(id, 'text', x, y, w, h);
    el.text = makeText({ runs: [{ text, bold: false, italic: false, underline: false, color: '#112233' }], fontSize: 24, fontFamily: "'Noto Sans SC Variable', sans-serif", fontWeight: 400 });
    el.fill = solid('#112233');
    el.stroke = { color: '#334455', width: 0, style: 'solid', align: 'center', gradient: null };
    if (extra) Object.assign(el, extra);
    return el;
}

function latin1(bytes: Uint8Array): string {
    return Buffer.from(bytes).toString('latin1');
}

/** 按字体资源分别解析 ToUnicode CMap 与 Tj，模拟阅读器复制文字（描边专用副本 ToUnicode 为空） */
function extractText(pdf: string): string {
    const obj = (id: number): string => {
        const start = pdf.indexOf(`${id} 0 obj\n`);
        if (start < 0) return '';
        const end = pdf.indexOf('\nendobj', start);
        return pdf.slice(start, end < 0 ? undefined : end);
    };
    // 资源名 → ToUnicode 映射
    const fontMaps = new Map<string, Map<string, string>>();
    const resMatch = /\/Font << ([^>]*) >>/.exec(pdf);
    if (resMatch) {
        for (const fm of resMatch[1].matchAll(/\/(\S+)\s+(\d+) 0 R/g)) {
            const name = fm[1], id = Number(fm[2]);
            const body = obj(id);
            const tu = /\/ToUnicode (\d+) 0 R/.exec(body);
            const map = new Map<string, string>();
            if (tu) {
                const cmap = obj(Number(tu[1]));
                for (const m of cmap.matchAll(/<([0-9A-Fa-f]{4})>\s*<([0-9A-Fa-f]+)>/g)) {
                    const hex = m[2];
                    let s = '';
                    for (let i = 0; i + 3 < hex.length; i += 4) s += String.fromCharCode(parseInt(hex.slice(i, i + 4), 16));
                    map.set(m[1].toUpperCase(), s);
                }
            }
            fontMaps.set(name, map);
        }
    }
    const contentMatch = /\/Contents (\d+) 0 R/.exec(pdf);
    const content = contentMatch ? obj(Number(contentMatch[1])) : pdf;
    let current = new Map<string, string>();
    let out = '';
    for (const line of content.split('\n')) {
        const tf = /^\/(\S+) [\d.]+ Tf$/.exec(line.trim());
        if (tf) { current = fontMaps.get(tf[1]) || new Map(); continue; }
        const tj = /^<([0-9A-Fa-f]+)> Tj$/.exec(line.trim());
        if (tj) {
            const hex = tj[1];
            for (let i = 0; i + 3 < hex.length; i += 4) out += current.get(hex.slice(i, i + 4).toUpperCase()) || '';
        }
    }
    return out;
}

function sceneElements(): CanvasElement[] {
    const rect = makeEl('r1', 'rect', 40, 40, 220, 120);
    rect.fill = solid('#4f6bff');
    rect.stroke = { color: '#112233', width: 3, style: 'dashed', align: 'center', gradient: null };
    rect.borderRadius = 16;

    const circle = makeEl('c1', 'circle', 300, 60, 100, 100);
    circle.fill = solid('#ffb020');
    circle.stroke = { color: '#112233', width: 0, style: 'solid', align: 'center', gradient: null };

    const line = makeEl('l1', 'line', 40, 200, 260, 12);
    line.line = { style: 'solid', width: 4, color: '#d6336c', wavyAmp: 8, dash: 'solid', startCap: 'none', endCap: 'arrow', lineCap: 'round' };
    line.fill = { ...solid('#000000'), enabled: false };
    line.stroke = { color: '#d6336c', width: 0, style: 'solid', align: 'center', gradient: null };

    const title = textEl('t1', '中文矢量 PDF 测试 2026', 40, 250, 500, 40);
    const rotated = textEl('t2', 'Rotated 旋转文字', 60, 320, 260, 36, { rotation: -12 });
    rotated.stroke = { color: '#ff3366', width: 2, style: 'solid', align: 'center', gradient: null };

    const table = makeEl('tb1', 'table', 360, 200, 320, 140);
    let spec = createTable(3, 3, 'grid');
    spec = setCellText(spec, 0, 0, '姓名');
    spec = setCellText(spec, 0, 1, '数量');
    spec = setCellText(spec, 0, 2, '金额');
    spec = setCellText(spec, 1, 0, '苹果');
    spec = setCellText(spec, 1, 1, '12');
    spec = setCellText(spec, 1, 2, '¥36.00');
    spec = setCellText(spec, 2, 0, '合计');
    spec = setCellText(spec, 2, 1, '12');
    spec = setCellText(spec, 2, 2, '¥36.00');
    table.table = spec;
    table.fill = solid('#ffffff');
    table.stroke = { color: '#334455', width: 0, style: 'solid', align: 'center', gradient: null };

    const dim = makeEl('d1', 'dimension', 40, 420, 300, 80);
    dim.dimension = { ...defaultDimensionSpec('linear'), pts: [{ x: 40, y: 430 }, { x: 300, y: 430 }], offset: 24, color: '#0b7285', fontFamily: "'Noto Sans SC Variable', sans-serif", fontSize: 14 };
    dim.fill = { ...solid('#000000'), enabled: false };

    return [rect, circle, line, title, rotated, table, dim];
}

describe('TrueType 子集与 ToUnicode', () => {
    it('解析字体、子集化并生成可被重新解析的 TrueType 字体', () => {
        const ttf = parseTTF(fontBytes);
        expect(ttf.hasGlyf).toBe(true);
        expect(ttf.unitsPerEm).toBe(1000);
        expect(ttf.cmap.get('中'.codePointAt(0)!)).toBeGreaterThan(0);
        const sub = subsetTTF(ttf, [...'中文AB 12'].map(ch => ch.codePointAt(0)!));
        expect(sub.numGlyphs).toBeGreaterThan(4);
        expect(sub.numGlyphs).toBeLessThan(40);
        expect(sub.data.length).toBeLessThan(60_000);
        const reparsed = parseTTF(sub.data);
        expect(reparsed.numGlyphs).toBe(sub.numGlyphs);
        expect(reparsed.cmap.get('中'.codePointAt(0)!)).toBe(sub.charToGid.get('中'.codePointAt(0)!));
        expect(reparsed.advances[reparsed.cmap.get('A'.codePointAt(0)!)!]).toBeGreaterThan(300);
    });
});

describe('真矢量混合 PDF 输出', () => {
    it('包含 Type0/CIDFontType2 子集字体、ToUnicode、CIDToGIDMap 与矢量路径指令，文字可提取', async () => {
        const bytes = await buildVectorPdfBytes({
            pages: [{ bounds: { x: 0, y: 0, w: 760, h: 560 }, elements: sceneElements(), background: solid('#ffffff') }],
            metrics, fonts: provider, assets: {}, title: '矢量测试'
        });
        const pdf = latin1(bytes);
        // 结构
        expect(pdf.startsWith('%PDF-1.7')).toBe(true);
        expect(pdf).toContain('/Subtype /Type0');
        expect(pdf).toContain('/CIDFontType2');
        expect(pdf).toContain('/FontFile2');
        expect(pdf).toContain('/FontDescriptor');
        expect(pdf).toContain('/CIDToGIDMap');
        expect(pdf).toContain('/ToUnicode');
        expect(pdf).toContain('/Encoding /Identity-H');
        expect(pdf).toContain('/W [');
        expect(pdf).toContain('beginbfchar');
        expect(pdf).toContain('/MediaBox [0 0 760 560]');
        // 矢量路径指令（不再只是整页 Do 位图）
        expect(pdf).toContain(' m\n');
        expect(pdf).toContain(' l\n');
        expect(pdf).toContain(' c\n');
        expect(pdf).toContain('\nf\n');
        expect(pdf).toContain('\nS\n');
        expect(pdf).not.toContain('/Subtype /Image');
        expect(pdf).not.toContain(' Do');
        // 文本渲染模式（描边文字）与旋转矩阵
        expect(pdf).toContain('Tr\n');
        expect(pdf).toContain('Tm\n');
        // 文本可复制（ToUnicode 映射）
        expect(pdf).toContain(`<${'中'.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}>`);
        const text = extractText(pdf);
        expect(text).toContain('中文矢量');
        expect(text).toContain('2026');
        expect(text).toContain('Rotated');
        expect(text).toContain('姓名');
        expect(text).toContain('苹果');
        expect(text).toContain('¥36.00');
    });

    it('转曲模式：不嵌入字体、不产生文本对象，仅输出字形轮廓路径', async () => {
        const bytes = await buildVectorPdfBytes({
            pages: [{ bounds: { x: 0, y: 0, w: 400, h: 200 }, elements: [textEl('t', '转曲测试 A', 20, 40, 360, 80)], background: solid('#ffffff') }],
            textMode: 'outline', metrics, fonts: provider
        });
        const pdf = latin1(bytes);
        expect(pdf).not.toContain('/FontFile2');
        expect(pdf).not.toContain('/Type0');
        expect(pdf).not.toContain(' Tj');
        expect(pdf).toContain(' c\n');
        expect(pdf).toContain('\nf\n');
        expect(pdf).not.toContain('/Subtype /Image');
    });

    it('局部光栅兜底：仅特效元素调用 rasterize 并嵌入图像，其余文字仍为矢量文本', async () => {
        const calls: PdfRasterRequest[] = [];
        const rasterize = async (req: PdfRasterRequest): Promise<PdfRasterImage> => {
            calls.push(req);
            return { width: 2, height: 2, format: 'raw', data: new Uint8Array([120, 156, 3, 0, 0, 0, 0, 1]), smask: new Uint8Array([120, 156, 3, 0, 0, 0, 0, 1]) };
        };
        const shadowed = makeEl('s1', 'rect', 40, 40, 120, 80);
        shadowed.fill = solid('#12b886');
        shadowed.shadow = { enabled: true, type: 'drop', color: '#000000', x: 6, y: 8, blur: 12, opacity: 0.5 };
        const text = textEl('t1', '阴影外文字', 220, 60, 260, 40);
        const bytes = await buildVectorPdfBytes({
            pages: [{ bounds: { x: 0, y: 0, w: 520, h: 200 }, elements: [shadowed, text], background: solid('#ffffff') }],
            metrics, fonts: provider, rasterize, dpi: 300
        });
        expect(calls).toHaveLength(1);
        expect(calls[0].element.id).toBe('s1');
        expect(calls[0].dpi).toBe(300);
        expect(calls[0].rect.w).toBeGreaterThan(120);
        const pdf = latin1(bytes);
        expect(pdf).toContain('/Subtype /Image');
        expect(pdf).toContain('/SMask');
        expect(pdf).toContain(' Do');
        expect(extractText(pdf)).toContain('阴影外文字');
        expect(pdf).toContain('/FontFile2');
    });

    it('纯色渐变背景与形状使用原生 Shading，文字仍可提取', async () => {
        const bg: Fill = {
            enabled: true, mode: 'linear', color: '#ff0000', start: '#ff0000', end: '#0000ff',
            stops: [{ color: '#ff0000', pos: 0 }, { color: '#0000ff', pos: 100 }],
            angle: 45, posX: 50, posY: 50, alpha: 1
        };
        const el = textEl('t', '渐变背景', 20, 20, 200, 40);
        const bytes = await buildVectorPdfBytes({
            pages: [{ bounds: { x: 0, y: 0, w: 320, h: 120 }, elements: [el], background: bg }],
            metrics, fonts: provider
        });
        const pdf = latin1(bytes);
        expect(pdf).toContain('/ShadingType 2');
        expect(pdf).toContain(' sh\n');
        expect(extractText(pdf)).toContain('渐变背景');
    });
});
