/* TrueType (sfnt/glyf) 解析、子集化与字形轮廓提取：纯 TypeScript、零外部依赖、无 DOM 依赖。
 * 供 PDF Type0/CIDFontType2 真字体子集嵌入（ToUnicode 可复制文字）与「转曲」轮廓导出共用。 */

export interface TTFTableRec { tag: string; offset: number; length: number; }

export interface TTFCompositePart {
    glyphIndex: number;
    /** glyphIndex 字段相对 glyph 记录起点的字节偏移，子集重编号时就地改写 */
    indexOffset: number;
    dx: number;
    dy: number;
    /** 2x2 变换：x' = a*x + c*y + dx; y' = b*x + d*y + dy */
    a: number; b: number; c: number; d: number;
}

export interface ParsedTTF {
    bytes: Uint8Array;
    sfnt: number;
    tables: Record<string, TTFTableRec>;
    unitsPerEm: number;
    numGlyphs: number;
    indexToLocFormat: number;
    numberOfHMetrics: number;
    ascender: number;
    descender: number;
    lineGap: number;
    xMin: number; yMin: number; xMax: number; yMax: number;
    weightClass: number;
    italicAngle: number;
    postScriptName: string;
    familyName: string;
    advances: Uint16Array;
    lsbs: Int16Array;
    loca: Uint32Array;
    cmap: Map<number, number>;
    /** 是否包含 TrueType 轮廓表（glyf + loca），CFF/OTF 返回 false */
    hasGlyf: boolean;
}

export interface TTFSubsetResult {
    data: Uint8Array;
    /** 旧 GID → 新 GID（0 恒为 0） */
    gidMap: Map<number, number>;
    /** Unicode 码点 → 新 GID */
    charToGid: Map<number, number>;
    numGlyphs: number;
}

export type OutlineOp = 'M' | 'L' | 'Q' | 'C' | 'Z';
export interface OutlineCmd {
    op: OutlineOp;
    x?: number; y?: number;
    x1?: number; y1?: number;
    x2?: number; y2?: number;
}

const tagOf = (b: Uint8Array, o: number): string =>
    String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);
const u16 = (b: Uint8Array, o: number): number => (b[o] << 8) | b[o + 1];
const i16 = (b: Uint8Array, o: number): number => {
    const v = u16(b, o);
    return v & 0x8000 ? v - 0x10000 : v;
};
const u32 = (b: Uint8Array, o: number): number => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
const f2dot14 = (b: Uint8Array, o: number): number => i16(b, o) / 16384;

function decodeName(bytes: Uint8Array, rec: TTFTableRec | undefined, nameId: number): string {
    if (!rec) return '';
    const base = rec.offset;
    const count = u16(bytes, base + 2);
    const strBase = base + u16(bytes, base + 4);
    let fallback = '';
    for (let i = 0; i < count; i++) {
        const p = base + 6 + i * 12;
        const platform = u16(bytes, p), lang = u16(bytes, p + 4);
        const id = u16(bytes, p + 6), len = u16(bytes, p + 8), off = u16(bytes, p + 10);
        if (id !== nameId || strBase + off + len > bytes.length) continue;
        const raw = bytes.subarray(strBase + off, strBase + off + len);
        if (platform === 3 || platform === 0) {
            let s = '';
            for (let k = 0; k + 1 < raw.length; k += 2) s += String.fromCharCode((raw[k] << 8) | raw[k + 1]);
            if (platform === 3 && lang === 0x409) return s;
            if (!fallback) fallback = s;
        } else if (platform === 1 && !fallback) {
            let s = '';
            for (const ch of raw) s += String.fromCharCode(ch);
            fallback = s;
        }
    }
    return fallback;
}

function parseCmap(bytes: Uint8Array, rec: TTFTableRec | undefined): Map<number, number> {
    const map = new Map<number, number>();
    if (!rec) return map;
    const base = rec.offset;
    const n = u16(bytes, base + 2);
    let best12 = -1, best4 = -1, bestScore = -1, best4Score = -1;
    for (let i = 0; i < n; i++) {
        const p = base + 4 + i * 8;
        const platform = u16(bytes, p), encoding = u16(bytes, p + 2), off = u32(bytes, p + 4);
        const sub = base + off;
        if (sub + 4 > bytes.length) continue;
        const fmt = u16(bytes, sub);
        if (fmt === 12) {
            const score = platform === 3 && encoding === 10 ? 3 : (platform === 0 ? 2 : 1);
            if (score > bestScore) { bestScore = score; best12 = sub; }
        } else if (fmt === 4) {
            const score = platform === 3 && encoding === 1 ? 3 : (platform === 0 ? 2 : 1);
            if (score > best4Score) { best4Score = score; best4 = sub; }
        }
    }
    const parse12 = (sub: number): void => {
        const groups = u32(bytes, sub + 12);
        let total = 0;
        for (let g = 0; g < groups; g++) {
            const p = sub + 16 + g * 12;
            const start = u32(bytes, p), end = u32(bytes, p + 4), startGid = u32(bytes, p + 8);
            if (end < start || end > 0x10ffff) continue;
            total += end - start + 1;
            if (total > 300000) return;
            for (let cp = start; cp <= end; cp++) {
                const gid = startGid + (cp - start);
                if (gid !== 0 && gid < 0x10000) map.set(cp, gid);
            }
        }
    };
    const parse4 = (sub: number): void => {
        const segCount = u16(bytes, sub + 6) >> 1;
        const endBase = sub + 14;
        const startBase = endBase + segCount * 2 + 2;
        const deltaBase = startBase + segCount * 2;
        const rangeBase = deltaBase + segCount * 2;
        for (let s = 0; s < segCount; s++) {
            const end = u16(bytes, endBase + s * 2);
            const start = u16(bytes, startBase + s * 2);
            const delta = u16(bytes, deltaBase + s * 2);
            const rangeOff = u16(bytes, rangeBase + s * 2);
            if (start > end) continue;
            for (let cp = start; cp <= end && cp !== 0xffff; cp++) {
                let gid: number;
                if (rangeOff === 0) {
                    gid = (cp + delta) & 0xffff;
                } else {
                    const addr = rangeBase + s * 2 + rangeOff + (cp - start) * 2;
                    if (addr + 1 >= bytes.length) continue;
                    gid = u16(bytes, addr);
                    if (gid !== 0) gid = (gid + delta) & 0xffff;
                }
                if (gid !== 0) map.set(cp, gid);
            }
        }
    };
    if (best12 >= 0) parse12(best12);
    else if (best4 >= 0) parse4(best4);
    if (!map.size && best4 >= 0 && best12 >= 0) parse4(best4);
    return map;
}

/** 解析 TrueType 字体（sfnt 0x00010000 / 'true'）；CFF OTF 仅解析基础表并标记 hasGlyf=false */
export function parseTTF(input: ArrayBuffer | Uint8Array): ParsedTTF {
    const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
    if (bytes.length < 12) throw new Error('字体数据过短');
    const sfnt = u32(bytes, 0);
    const numTables = u16(bytes, 4);
    const tables: Record<string, TTFTableRec> = {};
    for (let i = 0; i < numTables; i++) {
        const p = 12 + i * 16;
        if (p + 16 > bytes.length) throw new Error('字体表目录损坏');
        const tag = tagOf(bytes, p);
        const offset = u32(bytes, p + 8), length = u32(bytes, p + 12);
        if (offset + length > bytes.length) throw new Error(`字体表 ${tag} 越界`);
        tables[tag] = { tag, offset, length };
    }
    if (!tables.head || !tables.maxp || !tables.hhea) throw new Error('缺少必要的 TrueType 表');
    const head = tables.head.offset;
    const unitsPerEm = u16(bytes, head + 18) || 1000;
    const indexToLocFormat = i16(bytes, head + 50);
    const xMin = i16(bytes, head + 36), yMin = i16(bytes, head + 38);
    const xMax = i16(bytes, head + 40), yMax = i16(bytes, head + 42);
    const maxp = tables.maxp.offset;
    const numGlyphs = u16(bytes, maxp + 4);
    const hhea = tables.hhea.offset;
    const ascender = i16(bytes, hhea + 4), descender = i16(bytes, hhea + 6), lineGap = i16(bytes, hhea + 8);
    const numberOfHMetrics = Math.max(1, Math.min(u16(bytes, hhea + 34), numGlyphs));

    const advances = new Uint16Array(numGlyphs);
    const lsbs = new Int16Array(numGlyphs);
    if (tables.hmtx) {
        const hm = tables.hmtx.offset;
        let lastAdv = 0;
        for (let g = 0; g < numGlyphs; g++) {
            if (g < numberOfHMetrics) {
                const p = hm + g * 4;
                lastAdv = u16(bytes, p);
                advances[g] = lastAdv;
                lsbs[g] = i16(bytes, p + 2);
            } else {
                const p = hm + numberOfHMetrics * 4 + (g - numberOfHMetrics) * 2;
                advances[g] = lastAdv;
                lsbs[g] = p + 1 < bytes.length ? i16(bytes, p) : 0;
            }
        }
    }
    const hasGlyf = !!(tables.glyf && tables.loca);
    const loca = new Uint32Array(numGlyphs + 1);
    if (hasGlyf) {
        const lo = tables.loca.offset;
        for (let g = 0; g <= numGlyphs; g++) {
            if (indexToLocFormat === 0) loca[g] = u16(bytes, lo + g * 2) * 2;
            else loca[g] = u32(bytes, lo + g * 4);
        }
        const glyfLen = tables.glyf.length;
        for (let g = 0; g <= numGlyphs; g++) if (loca[g] > glyfLen) loca[g] = glyfLen;
    }
    let weightClass = 400, italicAngle = 0;
    if (tables['OS/2']) weightClass = u16(bytes, tables['OS/2'].offset + 4) || 400;
    if (tables.post) italicAngle = i16(bytes, tables.post.offset + 4) / 65536;
    return {
        bytes, sfnt, tables, unitsPerEm, numGlyphs, indexToLocFormat, numberOfHMetrics,
        ascender, descender, lineGap, xMin, yMin, xMax, yMax, weightClass, italicAngle,
        postScriptName: decodeName(bytes, tables.name, 6) || decodeName(bytes, tables.name, 4) || 'EmbeddedFont',
        familyName: decodeName(bytes, tables.name, 1) || 'EmbeddedFont',
        advances, lsbs, loca, cmap: parseCmap(bytes, tables.cmap), hasGlyf
    };
}

export function isTrueType(ttf: ParsedTTF): boolean {
    return ttf.hasGlyf && (ttf.sfnt === 0x00010000 || ttf.sfnt === 0x74727565);
}

export function glyphIdFor(ttf: ParsedTTF, codePoint: number): number {
    return ttf.cmap.get(codePoint) || 0;
}

export function glyphAdvance(ttf: ParsedTTF, gid: number): number {
    return ttf.advances[gid] ?? 0;
}

/** 字宽（1000 单位 em，PDF /W 使用） */
export function glyphWidth1000(ttf: ParsedTTF, gid: number): number {
    return Math.round((glyphAdvance(ttf, gid) / ttf.unitsPerEm) * 1000 * 100) / 100;
}

/** 解析复合字形的组件列表（含变换矩阵）；非复合字形返回空数组 */
export function parseCompositeParts(ttf: ParsedTTF, gid: number): TTFCompositePart[] {
    if (!ttf.hasGlyf || gid < 0 || gid >= ttf.numGlyphs) return [];
    const g0 = ttf.loca[gid], g1 = ttf.loca[gid + 1];
    if (g1 - g0 < 10) return [];
    const base = ttf.tables.glyf.offset + g0;
    const b = ttf.bytes;
    if (i16(b, base) >= 0) return [];
    const parts: TTFCompositePart[] = [];
    let p = base + 10;
    const end = ttf.tables.glyf.offset + g1;
    for (let guard = 0; guard < 64 && p + 4 <= end; guard++) {
        const flags = u16(b, p);
        const glyphIndex = u16(b, p + 2);
        const part: TTFCompositePart = { glyphIndex, indexOffset: p + 2 - base, dx: 0, dy: 0, a: 1, b: 0, c: 0, d: 1 };
        p += 4;
        if (flags & 0x0001) {
            if (flags & 0x0002) { part.dx = i16(b, p); part.dy = i16(b, p + 2); }
            p += 4;
        } else {
            if (flags & 0x0002) { part.dx = (b[p] << 24) >> 24; part.dy = (b[p + 1] << 24) >> 24; }
            p += 2;
        }
        if (flags & 0x0008) {
            const s = f2dot14(b, p);
            part.a = s; part.d = s; p += 2;
        } else if (flags & 0x0040) {
            part.a = f2dot14(b, p); part.d = f2dot14(b, p + 2); p += 4;
        } else if (flags & 0x0080) {
            // OpenType 规范：xscale, scale01, scale10, yscale
            // x' = xscale*x + scale10*y + dx; y' = scale01*x + yscale*y + dy
            part.a = f2dot14(b, p);
            part.b = f2dot14(b, p + 2);
            part.c = f2dot14(b, p + 4);
            part.d = f2dot14(b, p + 6);
            p += 8;
        }
        parts.push(part);
        if (!(flags & 0x0020)) break;
    }
    return parts;
}

/** 递归收集复合字形依赖（含自身） */
export function collectGlyphClosure(ttf: ParsedTTF, gids: Iterable<number>): Set<number> {
    const seen = new Set<number>();
    const stack = [...gids].filter(g => g >= 0 && g < ttf.numGlyphs);
    while (stack.length) {
        const g = stack.pop()!;
        if (seen.has(g)) continue;
        seen.add(g);
        for (const part of parseCompositeParts(ttf, g)) {
            if (!seen.has(part.glyphIndex)) stack.push(part.glyphIndex);
        }
    }
    return seen;
}

/** 简单字形 → 二次轮廓命令（字体单位，y 向上）；空字形返回 [] */
function simpleGlyphOutline(ttf: ParsedTTF, gid: number): OutlineCmd[] {
    const g0 = ttf.loca[gid], g1 = ttf.loca[gid + 1];
    if (g1 - g0 < 10) return [];
    const b = ttf.bytes;
    const base = ttf.tables.glyf.offset + g0;
    const end = ttf.tables.glyf.offset + g1;
    const numContours = i16(b, base);
    if (numContours <= 0) return [];
    const endPts: number[] = [];
    let p = base + 10;
    for (let i = 0; i < numContours; i++) { endPts.push(u16(b, p)); p += 2; }
    const instrLen = u16(b, p); p += 2 + instrLen;
    const numPoints = endPts[numContours - 1] + 1;
    const flags: number[] = [];
    while (flags.length < numPoints && p < end) {
        const f = b[p++];
        flags.push(f);
        if (f & 0x08) {
            const rep = b[p++];
            for (let r = 0; r < rep; r++) flags.push(f);
        }
    }
    const xs: number[] = new Array(numPoints).fill(0);
    const ys: number[] = new Array(numPoints).fill(0);
    let v = 0;
    for (let i = 0; i < numPoints; i++) {
        const f = flags[i];
        if (f & 0x02) {
            const d = b[p++];
            v += f & 0x10 ? d : -d;
        } else if (!(f & 0x10)) {
            v += i16(b, p); p += 2;
        }
        xs[i] = v;
    }
    v = 0;
    for (let i = 0; i < numPoints; i++) {
        const f = flags[i];
        if (f & 0x04) {
            const d = b[p++];
            v += f & 0x20 ? d : -d;
        } else if (!(f & 0x20)) {
            v += i16(b, p); p += 2;
        }
        ys[i] = v;
    }
    const out: OutlineCmd[] = [];
    let start = 0;
    for (let c = 0; c < numContours; c++) {
        const last = Math.min(endPts[c], numPoints - 1);
        if (last < start) { start = last + 1; continue; }
        const pts: { x: number; y: number; on: boolean }[] = [];
        for (let i = start; i <= last; i++) pts.push({ x: xs[i], y: ys[i], on: !!(flags[i] & 0x01) });
        start = last + 1;
        const n = pts.length;
        if (!n) continue;
        const mid = (a: { x: number; y: number }, c2: { x: number; y: number }): { x: number; y: number } => ({ x: (a.x + c2.x) / 2, y: (a.y + c2.y) / 2 });
        let firstOn = pts.findIndex(pt => pt.on);
        if (firstOn < 0) {
            const s = mid(pts[n - 1], pts[0]);
            out.push({ op: 'M', x: s.x, y: s.y });
            for (let i = 0; i < n; i++) {
                const cur = pts[i], next = pts[(i + 1) % n], m = mid(cur, next);
                out.push({ op: 'Q', x1: cur.x, y1: cur.y, x: m.x, y: m.y });
            }
            out.push({ op: 'Z' });
            continue;
        }
        const ordered = [...pts.slice(firstOn), ...pts.slice(0, firstOn)];
        out.push({ op: 'M', x: ordered[0].x, y: ordered[0].y });
        let prevOff: { x: number; y: number } | null = null;
        for (let i = 1; i <= n; i++) {
            const pt = ordered[i % n];
            if (pt.on) {
                if (prevOff) {
                    out.push({ op: 'Q', x1: prevOff.x, y1: prevOff.y, x: pt.x, y: pt.y });
                    prevOff = null;
                } else if (i < n) {
                    out.push({ op: 'L', x: pt.x, y: pt.y });
                }
            } else {
                if (prevOff) {
                    const m = mid(prevOff, pt);
                    out.push({ op: 'Q', x1: prevOff.x, y1: prevOff.y, x: m.x, y: m.y });
                }
                prevOff = pt;
            }
        }
        if (prevOff) out.push({ op: 'Q', x1: prevOff.x, y1: prevOff.y, x: ordered[0].x, y: ordered[0].y });
        out.push({ op: 'Z' });
    }
    return out;
}

function transformOutline(cmds: OutlineCmd[], a: number, b: number, c: number, d: number, dx: number, dy: number): OutlineCmd[] {
    const tp = (x: number, y: number): { x: number; y: number } => ({ x: a * x + c * y + dx, y: b * x + d * y + dy });
    return cmds.map(cmd => {
        if (cmd.op === 'Z') return { op: 'Z' as const };
        const out: OutlineCmd = { op: cmd.op };
        if (cmd.x !== undefined && cmd.y !== undefined) {
            const q = tp(cmd.x, cmd.y); out.x = q.x; out.y = q.y;
        }
        if (cmd.x1 !== undefined && cmd.y1 !== undefined) {
            const q = tp(cmd.x1, cmd.y1); out.x1 = q.x; out.y1 = q.y;
        }
        if (cmd.x2 !== undefined && cmd.y2 !== undefined) {
            const q = tp(cmd.x2, cmd.y2); out.x2 = q.x; out.y2 = q.y;
        }
        return out;
    });
}

/** 字形轮廓（字体单位，y 向上），复合字形递归展开并应用变换 */
export function glyphOutline(ttf: ParsedTTF, gid: number, depth = 0, seen?: Set<number>): OutlineCmd[] {
    if (!ttf.hasGlyf || gid < 0 || gid >= ttf.numGlyphs || depth > 8) return [];
    const guard = seen || new Set<number>();
    if (guard.has(gid)) return [];
    guard.add(gid);
    const parts = parseCompositeParts(ttf, gid);
    let out: OutlineCmd[];
    if (parts.length) {
        out = [];
        for (const part of parts) {
            const child = glyphOutline(ttf, part.glyphIndex, depth + 1, guard);
            if (child.length) out.push(...transformOutline(child, part.a, part.b, part.c, part.d, part.dx, part.dy));
        }
    } else {
        out = simpleGlyphOutline(ttf, gid);
    }
    guard.delete(gid);
    return out;
}

/* -------------------- 子集化 -------------------- */

function tableChecksum(data: Uint8Array): number {
    let sum = 0;
    const n = data.length;
    for (let i = 0; i < n; i += 4) {
        const b0 = data[i], b1 = i + 1 < n ? data[i + 1] : 0, b2 = i + 2 < n ? data[i + 2] : 0, b3 = i + 3 < n ? data[i + 3] : 0;
        sum = (sum + ((b0 << 24) | (b1 << 16) | (b2 << 8) | b3)) >>> 0;
    }
    return sum >>> 0;
}

function buildCmapTable(entries: [number, number][]): Uint8Array {
    // 仅包含 format 12（平台 3 / 编码 10），PDF 嵌入字体无需 cmap，但保留便于校验与字体工具识别
    const sorted = entries.slice().sort((a, b) => a[0] - b[0]);
    const groups: [number, number, number][] = [];
    for (const [cp, gid] of sorted) {
        const last = groups[groups.length - 1];
        if (last && cp === last[1] + 1 && gid === last[2] + (cp - last[0])) last[1] = cp;
        else groups.push([cp, cp, gid]);
    }
    const subLen = 16 + groups.length * 12;
    const out = new Uint8Array(12 + subLen);
    const dv = new DataView(out.buffer);
    dv.setUint16(0, 0, false); // version
    dv.setUint16(2, 1, false); // numTables
    dv.setUint16(4, 3, false); // platformID Windows
    dv.setUint16(6, 10, false); // encodingID Unicode full
    dv.setUint32(8, 12, false); // offset
    dv.setUint16(12, 12, false); // format 12
    dv.setUint16(14, 0, false);
    dv.setUint32(16, subLen, false);
    dv.setUint32(20, 0, false); // language
    dv.setUint32(24, groups.length, false);
    groups.forEach((g, i) => {
        const p = 28 + i * 12;
        dv.setUint32(p, g[0], false); dv.setUint32(p + 4, g[1], false); dv.setUint32(p + 8, g[2], false);
    });
    return out;
}

/** 构造子集 TrueType：按使用到的字符裁剪 glyf、重编号 GID（0 恒为 .notdef），返回可直接嵌入 PDF 的字体字节 */
export function subsetTTF(ttf: ParsedTTF, codePoints: Iterable<number>): TTFSubsetResult {
    if (!ttf.hasGlyf) throw new Error('仅支持 TrueType（glyf）字体子集化，CFF/OTF 请回退内置思源字体');
    const charToOld = new Map<number, number>();
    const oldSet = new Set<number>();
    for (const cp of codePoints) {
        const gid = ttf.cmap.get(cp) || 0;
        if (gid > 0) { charToOld.set(cp, gid); oldSet.add(gid); }
    }
    const closure = collectGlyphClosure(ttf, oldSet);
    const ordered = [...closure].sort((a, b) => a - b);
    const gidMap = new Map<number, number>([[0, 0]]);
    ordered.forEach((oldGid, i) => gidMap.set(oldGid, i + 1));
    const newOrder = [0, ...ordered];
    const numGlyphs = newOrder.length;
    const b = ttf.bytes;
    const glyfOff = ttf.tables.glyf.offset;
    const loca = new Uint32Array(numGlyphs + 1);
    const chunks: Uint8Array[] = [];
    let glyfLen = 0;
    newOrder.forEach((oldGid, newGid) => {
        loca[newGid] = glyfLen;
        if (oldGid >= ttf.numGlyphs) return;
        const s = ttf.loca[oldGid], e = ttf.loca[oldGid + 1];
        if (e <= s) return;
        const rec = b.slice(glyfOff + s, glyfOff + e);
        if (rec.length >= 10 && i16(rec, 0) < 0) {
            for (const part of parseCompositeParts(ttf, oldGid)) {
                const mapped = gidMap.get(part.glyphIndex) || 0;
                const off = part.indexOffset;
                if (off + 1 < rec.length) { rec[off] = (mapped >> 8) & 0xff; rec[off + 1] = mapped & 0xff; }
            }
        }
        chunks.push(rec);
        glyfLen += rec.length;
    });
    loca[numGlyphs] = glyfLen;
    const glyf = new Uint8Array(glyfLen);
    let gp = 0;
    for (const c of chunks) { glyf.set(c, gp); gp += c.length; }

    const locaBytes = new Uint8Array((numGlyphs + 1) * 4);
    const ldv = new DataView(locaBytes.buffer);
    for (let i = 0; i <= numGlyphs; i++) ldv.setUint32(i * 4, loca[i], false);

    // hmtx：每个字形一条完整度量（numberOfHMetrics = numGlyphs）
    const hmtx = new Uint8Array(numGlyphs * 4);
    const hdv = new DataView(hmtx.buffer);
    newOrder.forEach((oldGid, newGid) => {
        hdv.setUint16(newGid * 4, oldGid < ttf.numGlyphs ? ttf.advances[oldGid] : 0, false);
        hdv.setInt16(newGid * 4 + 2, oldGid < ttf.numGlyphs ? ttf.lsbs[oldGid] : 0, false);
    });

    const head = b.slice(ttf.tables.head.offset, ttf.tables.head.offset + ttf.tables.head.length);
    if (head.length >= 54) {
        head[8] = head[9] = head[10] = head[11] = 0; // checkSumAdjustment 置零后统一计算
        head[50] = 0; head[51] = 1; // indexToLocFormat = long
    }
    const hhea = b.slice(ttf.tables.hhea.offset, ttf.tables.hhea.offset + ttf.tables.hhea.length);
    if (hhea.length >= 36) { hhea[34] = (numGlyphs >> 8) & 0xff; hhea[35] = numGlyphs & 0xff; }
    const maxp = b.slice(ttf.tables.maxp.offset, ttf.tables.maxp.offset + ttf.tables.maxp.length);
    if (maxp.length >= 6) { maxp[4] = (numGlyphs >> 8) & 0xff; maxp[5] = numGlyphs & 0xff; }
    const post = new Uint8Array(32);
    const pdv = new DataView(post.buffer);
    pdv.setUint32(0, 0x00030000, false);
    pdv.setUint32(4, Math.round(ttf.italicAngle * 65536) >>> 0, false);
    pdv.setInt16(8, -100, false); pdv.setInt16(10, 50, false);
    pdv.setUint32(12, 0, false);

    const cmapEntries: [number, number][] = [];
    for (const [cp, oldGid] of charToOld) {
        const ng = gidMap.get(oldGid);
        if (ng) cmapEntries.push([cp, ng]);
    }
    const cmap = buildCmapTable(cmapEntries);

    const outTables: [string, Uint8Array][] = [
        ['cmap', cmap], ['glyf', glyf], ['head', head], ['hhea', hhea], ['hmtx', hmtx],
        ['loca', locaBytes], ['maxp', maxp], ['post', post]
    ];
    for (const tag of ['OS/2', 'name', 'cvt ', 'fpgm', 'prep']) {
        const rec = ttf.tables[tag];
        if (rec) outTables.push([tag, b.slice(rec.offset, rec.offset + rec.length)]);
    }
    outTables.sort((x, y) => (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0));

    const numTables = outTables.length;
    let total = 12 + numTables * 16;
    for (const [, data] of outTables) total += (data.length + 3) & ~3;
    const font = new Uint8Array(total);
    const fdv = new DataView(font.buffer);
    fdv.setUint32(0, 0x00010000, false);
    fdv.setUint16(4, numTables, false);
    let sr = 1, es = 0;
    while (sr * 2 <= numTables) { sr *= 2; es++; }
    fdv.setUint16(6, sr * 16, false);
    fdv.setUint16(8, es, false);
    fdv.setUint16(10, numTables * 16 - sr * 16, false);
    let pos = 12 + numTables * 16;
    let headOffsetInFont = 0;
    outTables.forEach(([tag, data], i) => {
        const dp = 12 + i * 16;
        for (let k = 0; k < 4; k++) font[dp + k] = tag.charCodeAt(k);
        fdv.setUint32(dp + 4, tableChecksum(data), false);
        fdv.setUint32(dp + 8, pos, false);
        fdv.setUint32(dp + 12, data.length, false);
        font.set(data, pos);
        if (tag === 'head') headOffsetInFont = pos;
        pos += (data.length + 3) & ~3;
    });
    if (headOffsetInFont) {
        const adj = (0xb1b0afba - tableChecksum(font)) >>> 0;
        fdv.setUint32(headOffsetInFont + 8, adj, false);
    }
    const charToGid = new Map<number, number>();
    for (const [cp, oldGid] of charToOld) {
        const ng = gidMap.get(oldGid);
        if (ng) charToGid.set(cp, ng);
    }
    return { data: font, gidMap, charToGid, numGlyphs };
}
