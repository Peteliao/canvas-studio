/* PDF 文档核心：对象/流写入、TrueType 子集嵌入（Type0 / CIDFontType2 + ToUnicode）、图像与 PDF 字节输出。
 * 纯 TypeScript、无 DOM 依赖；兼容旧版整页 JPEG 图像 PDF（buildPDF / buildPDFDocument）。 */
import { glyphWidth1000, parseTTF, subsetTTF } from './ttf';
import type { ParsedTTF } from './ttf';

const encoder = new TextEncoder();

export function pdfNum(v: number, digits = 3): string {
    if (!Number.isFinite(v)) return '0';
    const m = 10 ** digits;
    const r = Math.round(v * m) / m;
    if (Object.is(r, -0) || r === 0) return '0';
    return String(r);
}

export function pdfHex16(code: number): string {
    return (code & 0xffff).toString(16).toUpperCase().padStart(4, '0');
}

/** 码点 → UTF-16BE 十六进制（BMP 4 位、增补平面 8 位） */
export function utf16BeHex(cp: number): string {
    if (cp <= 0xffff) return pdfHex16(cp);
    const v = cp - 0x10000;
    return pdfHex16(0xd800 + (v >> 10)) + pdfHex16(0xdc00 + (v & 0x3ff));
}

/** PDF 文本字符串（UTF-16BE + BOM，用于 /Info 标题等） */
export function pdfTextString(s: string): string {
    let hex = 'FEFF';
    for (const ch of s) hex += utf16BeHex(ch.codePointAt(0) || 0);
    return `<${hex}>`;
}

/** 低层 PDF 对象写入器：支持预留对象号、流对象、xref 与 trailer */
export class PdfWriter {
    private bodies: (string | Uint8Array | null)[] = [];

    reserve(): number {
        this.bodies.push(null);
        return this.bodies.length;
    }

    set(id: number, body: string | Uint8Array): void {
        if (id < 1 || id > this.bodies.length) throw new Error('PDF 对象号无效');
        this.bodies[id - 1] = body;
    }

    add(body: string | Uint8Array): number {
        const id = this.reserve();
        this.set(id, body);
        return id;
    }

    /** 写入流对象：dict 为不含 /Length 的字典条目（如 "/Type /XObject ..."） */
    addStream(dict: string, data: Uint8Array | string): number {
        const bytes = typeof data === 'string' ? encoder.encode(data) : data;
        const d = dict.trim();
        const head = `<< ${d}${d ? ' ' : ''}/Length ${bytes.length} >>\nstream\n`;
        const tail = '\nendstream';
        const headBytes = encoder.encode(head);
        const tailBytes = encoder.encode(tail);
        const out = new Uint8Array(headBytes.length + bytes.length + tailBytes.length);
        out.set(headBytes, 0);
        out.set(bytes, headBytes.length);
        out.set(tailBytes, headBytes.length + bytes.length);
        return this.add(out);
    }

    build(rootId: number, info?: { title?: string; creator?: string; producer?: string }): Uint8Array {
        const chunks: Uint8Array[] = [];
        const offsets: number[] = [];
        let length = 0;
        const push = (b: Uint8Array): void => { chunks.push(b); length += b.length; };
        push(encoder.encode('%PDF-1.7\n'));
        push(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));
        let infoId = 0;
        if (info && (info.title || info.creator || info.producer)) {
            infoId = this.add(`<< ${info.title ? `/Title ${pdfTextString(info.title)} ` : ''}${info.creator ? `/Creator ${pdfTextString(info.creator)} ` : ''}${info.producer ? `/Producer ${pdfTextString(info.producer)}` : ''}>>`);
        }
        const maxId = this.bodies.length;
        for (let i = 0; i < maxId; i++) {
            const body = this.bodies[i];
            if (body === null || body === undefined) throw new Error(`PDF 对象 ${i + 1} 未写入`);
            offsets[i] = length;
            push(encoder.encode(`${i + 1} 0 obj\n`));
            push(typeof body === 'string' ? encoder.encode(body) : body);
            push(encoder.encode('\nendobj\n'));
        }
        const xrefPos = length;
        let xref = `xref\n0 ${maxId + 1}\n0000000000 65535 f \n`;
        for (let i = 0; i < maxId; i++) xref += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
        push(encoder.encode(xref));
        push(encoder.encode(`trailer\n<< /Size ${maxId + 1} /Root ${rootId} 0 R${infoId ? ` /Info ${infoId} 0 R` : ''} >>\nstartxref\n${xrefPos}\n%%EOF\n`));
        const out = new Uint8Array(length);
        let p = 0;
        for (const c of chunks) { out.set(c, p); p += c.length; }
        return out;
    }
}

export interface PdfPageSpec {
    width: number;
    height: number;
    content: string | Uint8Array;
    /** 资源字典内部条目，如 "/Font << /F1 5 0 R >> /XObject << /Im0 8 0 R >>" */
    resources: string;
}

/** 由页面描述构建完整 PDF 字节（自动生成 Catalog / Pages / Page / Contents 对象） */
export function buildPdfBytes(pages: PdfPageSpec[], meta?: { title?: string; creator?: string; producer?: string }): Uint8Array {
    if (!pages.length) throw new Error('PDF 至少需要一个页面');
    const w = new PdfWriter();
    const catalogId = w.reserve();
    const pagesId = w.reserve();
    const pageIds: number[] = [];
    for (const p of pages) {
        const pageId = w.reserve();
        const contentId = w.addStream('', p.content);
        pageIds.push(pageId);
        w.set(pageId, `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${pdfNum(p.width)} ${pdfNum(p.height)}] /Resources << ${p.resources} >> /Contents ${contentId} 0 R >>`);
    }
    w.set(pagesId, `<< /Type /Pages /Kids [${pageIds.map(id => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`);
    w.set(catalogId, `<< /Type /Catalog /Pages ${pagesId} 0 R >>`);
    return w.build(catalogId, meta);
}

/** 轻量 zlib 包装（stored 块）：无法使用 CompressionStream 时的兜底 */
export function zlibStore(data: Uint8Array): Uint8Array {
    const blocks = Math.max(1, Math.ceil(data.length / 65535));
    const out = new Uint8Array(2 + blocks * 5 + data.length + 4);
    let p = 0;
    out[p++] = 0x78; out[p++] = 0x01;
    let off = 0;
    for (let i = 0; i < blocks; i++) {
        const len = Math.min(65535, data.length - off);
        const last = i === blocks - 1 ? 1 : 0;
        out[p++] = last;
        out[p++] = len & 0xff; out[p++] = (len >> 8) & 0xff;
        out[p++] = ~len & 0xff; out[p++] = (~len >> 8) & 0xff;
        out.set(data.subarray(off, off + len), p);
        p += len; off += len;
    }
    let a = 1, b = 0;
    for (let i = 0; i < data.length; i++) { a = (a + data[i]) % 65521; b = (b + a) % 65521; }
    const adler = ((b << 16) | a) >>> 0;
    out[p++] = (adler >>> 24) & 0xff; out[p++] = (adler >>> 16) & 0xff;
    out[p++] = (adler >>> 8) & 0xff; out[p++] = adler & 0xff;
    return out.subarray(0, p);
}

export interface PdfRasterImage {
    width: number;
    height: number;
    format: 'jpeg' | 'raw';
    /** jpeg：JPEG 字节；raw：zlib 压缩后的 RGB 8bit 数据 */
    data: Uint8Array;
    /** raw 格式的 alpha 通道（zlib 压缩后的 8bit 灰度，尺寸相同） */
    smask?: Uint8Array;
}

/** 写入图像 XObject（DCTDecode 或 FlateDecode + SMask），返回对象号 */
export function addPdfImage(writer: PdfWriter, img: PdfRasterImage): number {
    if (!(img.width > 0) || !(img.height > 0)) throw new Error('PDF 图像尺寸无效');
    if (img.format === 'jpeg') {
        return writer.addStream(`/Type /XObject /Subtype /Image /Width ${img.width} /Height ${img.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode`, img.data);
    }
    let smaskRef = '';
    if (img.smask && img.smask.length) {
        const sid = writer.addStream(`/Type /XObject /Subtype /Image /Width ${img.width} /Height ${img.height} /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode`, img.smask);
        smaskRef = ` /SMask ${sid} 0 R`;
    }
    return writer.addStream(`/Type /XObject /Subtype /Image /Width ${img.width} /Height ${img.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode${smaskRef}`, img.data);
}

function subsetTag(key: string, cps: Iterable<number>): string {
    let h = 2166136261 >>> 0;
    for (const ch of key) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
    for (const cp of cps) { h = Math.imul(h ^ cp, 16777619) >>> 0; }
    let out = '';
    let v = h >>> 0;
    for (let i = 0; i < 6; i++) { out += String.fromCharCode(65 + (v % 26)); v = Math.floor(v / 26) + (i + 1) * 17; }
    return out;
}

export interface PdfFontInit {
    /** 资源名（如 F1） */
    resourceName: string;
    /** PostScript 名（不含子集标签） */
    baseName: string;
    bytes: Uint8Array;
    serif?: boolean;
    /** 描边专用副本：ToUnicode 留空，避免同一字形在填充/描边两遍绘制时被复制出重复文本 */
    silentToUnicode?: boolean;
}

/** PDF 嵌入字体：按需登记字符 → CID，最终生成子集 TrueType + Type0/CIDFontType2 + ToUnicode + 显式 CIDToGIDMap */
export class PdfFontEmbedder {
    readonly resourceName: string;
    readonly baseName: string;
    readonly ttf: ParsedTTF;
    readonly serif: boolean;
    private writer: PdfWriter;
    private silent: boolean;
    private cidByChar = new Map<number, number>();
    private cidChars: number[] = [];
    private cidOldGids: number[] = [];
    private objId: number;
    private fontReady = false;
    private fallbackFrom: string | null = null;

    constructor(writer: PdfWriter, init: PdfFontInit) {
        this.writer = writer;
        this.resourceName = init.resourceName;
        this.baseName = init.baseName.replace(/[^A-Za-z0-9_-]/g, '');
        this.ttf = parseTTF(init.bytes);
        this.serif = !!init.serif;
        this.silent = !!init.silentToUnicode;
        if (!this.ttf.hasGlyf) throw new Error('仅支持 TrueType（glyf）字体嵌入');
        this.objId = writer.reserve();
    }

    get fontObjId(): number { return this.objId; }
    get markedFallback(): string | null { return this.fallbackFrom; }
    markFallback(from: string): void { if (!this.fallbackFrom) this.fallbackFrom = from; }

    hasChar(cp: number): boolean {
        return !!this.ttf.cmap.get(cp);
    }

    /** 登记字符串中的所有字符，返回 Identity-H 十六进制串（含尖括号） */
    encode(text: string): string {
        let hex = '';
        for (const ch of text) {
            const cp = ch.codePointAt(0) || 0;
            let cid = this.cidByChar.get(cp);
            if (cid === undefined) {
                const gid = this.ttf.cmap.get(cp) || 0;
                if (gid === 0) {
                    cid = 0;
                } else {
                    cid = this.cidChars.length + 1;
                    this.cidByChar.set(cp, cid);
                    this.cidChars.push(cp);
                    this.cidOldGids.push(gid);
                }
            }
            hex += pdfHex16(cid);
        }
        return `<${hex}>`;
    }

    /** 单字符的 PDF 字宽（1000 单位 em） */
    charWidth1000(cp: number): number {
        const gid = this.ttf.cmap.get(cp) || 0;
        return glyphWidth1000(this.ttf, gid);
    }

    textWidth(text: string, fontSize: number): number {
        let w = 0;
        for (const ch of text) w += this.charWidth1000(ch.codePointAt(0) || 0);
        return (w / 1000) * fontSize;
    }

    /** 生成子集字体对象并写入；必须在所有 encode 调用之后执行 */
    finalize(): void {
        if (this.fontReady) return;
        this.fontReady = true;
        const usedChars = this.cidChars.slice();
        let subset: ReturnType<typeof subsetTTF>;
        try {
            subset = subsetTTF(this.ttf, usedChars);
        } catch {
            subset = subsetTTF(this.ttf, [0x20]);
        }
        const tag = subsetTag(this.baseName, usedChars);
        const baseFont = `${tag}+${this.baseName}`;
        const upm = this.ttf.unitsPerEm || 1000;
        const scale = 1000 / upm;
        const bbox = [
            Math.floor(this.ttf.xMin * scale), Math.floor(this.ttf.yMin * scale),
            Math.ceil(this.ttf.xMax * scale), Math.ceil(this.ttf.yMax * scale)
        ];
        const ascent = Math.round(this.ttf.ascender * scale);
        const descent = Math.round(this.ttf.descender * scale);
        const capHeight = Math.round(Math.max(ascent * 0.7, 0));

        const fontFileId = this.writer.addStream(`/Length1 ${subset.data.length}`, subset.data);

        // 显式 CIDToGIDMap：CID → 子集新 GID
        const map = new Uint8Array((usedChars.length + 1) * 2);
        for (let cid = 1; cid <= usedChars.length; cid++) {
            const oldGid = this.cidOldGids[cid - 1];
            const newGid = subset.gidMap.get(oldGid) || 0;
            map[cid * 2] = (newGid >> 8) & 0xff;
            map[cid * 2 + 1] = newGid & 0xff;
        }
        const cidToGidId = this.writer.addStream('', map);

        // /W 字宽数组（连续 CID 合并为一段）
        const widths: number[] = [];
        for (let cid = 1; cid <= usedChars.length; cid++) widths.push(glyphWidth1000(this.ttf, this.cidOldGids[cid - 1]));
        const wParts: string[] = [];
        let i = 0;
        while (i < widths.length) {
            let j = i;
            while (j + 1 < widths.length && j - i < 255) j++;
            wParts.push(`${i + 1} [${widths.slice(i, j + 1).map(v => pdfNum(v, 2)).join(' ')}]`);
            i = j + 1;
        }
        const wArray = wParts.join(' ');

        // ToUnicode CMap（每块最多 100 条 bfchar）
        const bf: string[] = [];
        for (let cid = 1; cid <= usedChars.length; cid++) {
            bf.push(`<${pdfHex16(cid)}> <${utf16BeHex(usedChars[cid - 1])}>`);
        }
        const cmapBody = this.silent ? '' : Array.from({ length: Math.ceil(bf.length / 100) }, (_, s) => {
            const block = bf.slice(s * 100, s * 100 + 100);
            return `${block.length} beginbfchar\n${block.join('\n')}\nendbfchar\n`;
        }).join('');
        const toUnicode = `/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n${cmapBody}endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend\n`;
        const toUnicodeId = this.writer.addStream('', toUnicode);

        const flags = 4 | (this.serif ? 2 : 0);
        const descId = this.writer.add(`<< /Type /FontDescriptor /FontName /${baseFont} /Flags ${flags} /FontBBox [${bbox.join(' ')}] /ItalicAngle ${pdfNum(this.ttf.italicAngle, 2)} /Ascent ${ascent} /Descent ${descent} /CapHeight ${capHeight} /StemV 80 /FontFile2 ${fontFileId} 0 R >>`);
        const cidFontId = this.writer.add(`<< /Type /Font /Subtype /CIDFontType2 /BaseFont /${baseFont} /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ${descId} 0 R /DW 1000 /W [${wArray}] /CIDToGIDMap ${cidToGidId} 0 R >>`);
        this.writer.set(this.objId, `<< /Type /Font /Subtype /Type0 /BaseFont /${baseFont} /Encoding /Identity-H /DescendantFonts [${cidFontId} 0 R] /ToUnicode ${toUnicodeId} 0 R >>`);
    }
}

/* -------------------- 兼容：整页 JPEG 图像 PDF -------------------- */

export interface PDFImagePage { jpegDataURL: string; w: number; h: number; }

function decodeDataURL(url: string): Uint8Array {
    const b64 = url.split(',')[1] || '';
    if (!b64) throw new Error('PDF 图片编码失败');
    const s = atob(b64);
    const bytes = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i);
    return bytes;
}

/** 整页位图 PDF（兼容旧版导出链路与测试） */
export function buildPDFDocument(pages: PDFImagePage[]): Blob {
    if (!pages.length) throw new Error('PDF 至少需要一个页面');
    const prepared = pages.map(page => {
        if (!/^data:image\/jpeg;base64,/.test(page.jpegDataURL) || !Number.isFinite(page.w) || !Number.isFinite(page.h) || page.w <= 0 || page.h <= 0) {
            throw new Error('PDF 图片编码失败');
        }
        return { ...page, bytes: decodeDataURL(page.jpegDataURL) };
    });
    const w = new PdfWriter();
    const catalogId = w.reserve();
    const pagesId = w.reserve();
    const kids: number[] = [];
    prepared.forEach((p, i) => {
        const imgId = w.addStream(`/Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode`, p.bytes);
        const name = `Im${i}`;
        const content = `q\n${p.w} 0 0 ${p.h} 0 0 cm\n/${name} Do\nQ\n`;
        const contentId = w.addStream('', content);
        const pageId = w.add(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${p.w} ${p.h}] /Resources << /XObject << /${name} ${imgId} 0 R >> >> /Contents ${contentId} 0 R >>`);
        kids.push(pageId);
    });
    w.set(pagesId, `<< /Type /Pages /Kids [${kids.map(id => `${id} 0 R`).join(' ')}] /Count ${kids.length} >>`);
    w.set(catalogId, `<< /Type /Catalog /Pages ${pagesId} 0 R >>`);
    const bytes = w.build(catalogId);
    return new Blob([bytes as BlobPart], { type: 'application/pdf' });
}

export function buildPDF(jpegDataURL: string, w: number, h: number): Blob {
    return buildPDFDocument([{ jpegDataURL, w, h }]);
}
