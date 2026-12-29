/* 一维条形码（1D Barcode）生成核心：纯 TS、零外部依赖、无 DOM。
 * 输出结构化 QrVectorScene，直接复用 Canvas Studio 的插入画布 / SVG 下载 / 复制 / PNG 导出双出口。 */
import type { QrPrimitive, QrVectorScene } from './qr-core';

export type BarcodeFormat = 'EAN-13' | 'EAN-8' | 'UPC-A' | 'CODE-128' | 'CODE-39' | 'ITF-14' | 'CODABAR';

export interface BarcodeBuildOptions {
    format: BarcodeFormat;
    value: string;
    /** 两侧静区（≥10X），默认 10 */
    quietZoneModules?: number;
    /** 条高（SVG 坐标 px），默认 150 */
    barHeight?: number;
    /** 油墨扩墨补偿 Bar Width Reduction（0–0.15X），每根黑条中心不变、左右各内缩 bwr/2 */
    bwr?: number;
    /** 装饰圆角竖条半径（默认 0 为标准直角；>0 会增加扫码风险） */
    barRadius?: number;
    showText?: boolean;
    fontSize?: number;
    color?: string;
    bgColor?: string;
    transparent?: boolean;
    /** ITF-14 外置保护框（bearer frame） */
    frame?: boolean;
    /** Code 39 可选校验位：'none' | 'mod43' */
    checkDigit?: 'auto' | 'none' | 'mod43';
}

export interface BarcodeHri { text: string; x: number; y: number; fontSize: number; }

export interface BarcodeBuildResult {
    scene: QrVectorScene;
    format: BarcodeFormat;
    value: string;
    checkDigit?: string;
    moduleCount: number;
    barsCount: number;
    detail: string;
    /** 黑白位串（1 = 黑条，0 = 白空），含静区 */
    bits: string;
    /** 每根黑条是否为 EAN/UPC 长护条（向下延伸包裹 HRI 数字） */
    guard: boolean[];
    X: number;
    hri: BarcodeHri[];
}

/* -------------------- 标准编码表 -------------------- */

export const EAN_L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
export const EAN_G = ['0100111', '0110011', '0011011', '0100001', '0011101', '0111001', '0000101', '0010001', '0001001', '0010111'];
export const EAN_R = ['1110010', '1100110', '1101100', '1000010', '1011100', '1001110', '1010000', '1000100', '1001000', '1110100'];
export const EAN_PARITY = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];

export const CODE128_PATTERNS = [
    '11011001100', '11001101100', '11001100110', '10010011000', '10010001100', '10001001100', '10011001000', '10011000100',
    '10001100100', '11001001000', '11001000100', '11000100100', '10110011100', '10011011100', '10011001110', '10111001100',
    '10011101100', '10011100110', '11001110010', '11001011100', '11001001110', '11011100100', '11001110100', '11101101110',
    '11101001100', '11100101100', '11100100110', '11101100100', '11100110100', '11100110010', '11011011000', '11011000110',
    '11000110110', '10100011000', '10001011000', '10001000110', '10110001000', '10001101000', '10001100010', '11010001000',
    '11000101000', '11000100010', '10110111000', '10110001110', '10001101110', '10111011000', '10111000110', '10001110110',
    '11101110110', '11010001110', '11000101110', '11011101000', '11011100010', '11011101110', '11101011000', '11101000110',
    '11100010110', '11101101000', '11101100010', '11100011010', '11101111010', '11001000010', '11110001010', '10100110000',
    '10100001100', '10010110000', '10010000110', '10000101100', '10000100110', '10110010000', '10110000100', '10011010000',
    '10011000010', '10000110100', '10000110010', '11000010010', '11001010000', '11110111010', '11000010100', '10001111010',
    '10100111100', '10010111100', '10010011110', '10111100100', '10011110100', '10011110010', '11110100100', '11110010100',
    '11110010010', '11011011110', '11011110110', '11110110110', '10101111000', '10100011110', '10001011110', '10111101000',
    '10111100010', '11110101000', '11110100010', '10111011110', '10111101110', '11101011110', '11110101110',
    '11010000100', '11010010000', '11010011100', '1100011101011'
];

// Code 39：每字符 9 元素（5 条 4 空）+ 1 窄白间隔；n 窄 / w 宽
export const CODE39_PATTERNS: Record<string, string> = {
    '0': 'nnnwwnwnn', '1': 'wnnwnnnnw', '2': 'nnwwnnnnw', '3': 'wnwwnnnnn', '4': 'nnnwwnnnw',
    '5': 'wnnwwnnnn', '6': 'nnwwwnnnn', '7': 'nnnwnnwnw', '8': 'wnnwnnwnn', '9': 'nnwwnnwnn',
    A: 'wnnnnwnnw', B: 'nnwnnwnnw', C: 'wnwnnwnnn', D: 'nnnnwwnnw', E: 'wnnnwwnnn', F: 'nnwnwwnnn',
    G: 'nnnnnwwnw', H: 'wnnnnwwnn', I: 'nnwnnwwnn', J: 'nnnnwwwnn', K: 'wnnnnnnww', L: 'nnwnnnnww',
    M: 'wnwnnnnwn', N: 'nnnnwnnww', O: 'wnnnwnnwn', P: 'nnwnwnnwn', Q: 'nnnnnnwww', R: 'wnnnnnwwn',
    S: 'nnwnnnwwn', T: 'nnnnwnwwn', U: 'wwnnnnnnw', V: 'nwwnnnnnw', W: 'wwwnnnnnn', X: 'nwnnwnnnw',
    Y: 'wwnnwnnnn', Z: 'nwwnwnnnn', '-': 'nwnnnnwnw', '.': 'wwnnnnwnn', ' ': 'nwwnnnwnn',
    '*': 'nwnnwnwnn', $: 'nwnwnwnnn', '/': 'nwnwnnnwn', '+': 'nwnnnwnwn', '%': 'nnnwnwnwn'
};
const CODE39_VALUES: Record<string, number> = {
    '0': 0, '1': 1, '2': 2, '3': 3, '4': 4, '5': 5, '6': 6, '7': 7, '8': 8, '9': 9,
    A: 10, B: 11, C: 12, D: 13, E: 14, F: 15, G: 16, H: 17, I: 18, J: 19,
    K: 20, L: 21, M: 22, N: 23, O: 24, P: 25, Q: 26, R: 27, S: 28, T: 29,
    U: 30, V: 31, W: 32, X: 33, Y: 34, Z: 35, '-': 36, '.': 37, ' ': 38,
    $: 39, '/': 40, '+': 41, '%': 42
};
const CODE39_BY_VALUE = Object.fromEntries(Object.entries(CODE39_VALUES).map(([k, v]) => [v, k])) as Record<number, string>;

// ITF-14 / 交叉二五码：每个数字 5 个宽窄元素，wide = 3X，narrow = X
export const ITF_WIDTHS: Record<string, number[]> = {
    '0': [1, 1, 3, 3, 1], '1': [3, 1, 1, 1, 3], '2': [1, 3, 1, 1, 3], '3': [3, 3, 1, 1, 1],
    '4': [1, 1, 1, 3, 3], '5': [3, 1, 1, 3, 1], '6': [1, 3, 1, 3, 1], '7': [3, 1, 3, 1, 1],
    '8': [1, 3, 3, 1, 1], '9': [1, 1, 3, 1, 3]
};

// Codabar：1=窄条/宽条按连续 1 个数，0=空（JsBarcode / barcodesymbols 标准表）
export const CODABAR_PATTERNS: Record<string, string> = {
    '0': '101010011', '1': '101011001', '2': '101001011', '3': '110010101', '4': '101101001',
    '5': '110101001', '6': '100101011', '7': '100101101', '8': '100110101', '9': '110100101',
    '-': '101001101', '$': '101100101', ':': '1101011011', '/': '1101101011', '.': '1101101101',
    '+': '1011011011', A: '1011001001', B: '1001001011', C: '1010010011', D: '1010011001'
};

function mod10(digits: string): string {
    let sum = 0;
    for (let i = digits.length - 1, w = 1; i >= 0; i--, w++) {
        const d = Number(digits[i]);
        sum += w % 2 === 1 ? d * 3 : d;
    }
    return String((10 - (sum % 10)) % 10);
}

/** 把 'n'/'w' 9 元素 Code 39 模式转成条空交替的 1/0 位串（宽 = 3X） */
const code39Bits = (p: string): string =>
    Array.from(p).map((c, i) => (i % 2 === 0 ? '1' : '0').repeat(c === 'w' ? 3 : 1)).join('');

/** Code 128 Auto A/B/C 智能切换（双数字压缩 + Mod-103 校验） */
export function encodeCode128(text: string): { bits: string; check: string } {
    const upper = text;
    if (!upper) throw new Error('Code 128 内容不能为空');
    // 将输入拆为 Code 128 符号值
    const charVal = (ch: string, set: 'A' | 'B'): number => {
        const code = ch.charCodeAt(0);
        if (set === 'A') {
            if (code >= 32 && code <= 95) return code - 32;
            if (code >= 0 && code <= 31) return code + 64;
            return 64; // DEL → 127 用 64+63
        }
        if (code >= 32 && code <= 126) return code - 32;
        throw new Error(`Code 128 不支持字符: ${ch}`);
    };
    const symbols: number[] = [];
    let i = 0;
    let set: 'A' | 'B' | 'C' = /^\d{2}/.test(upper) ? 'C' : (/[\x00-\x1f]/.test(upper) ? 'A' : 'B');
    symbols.push(set === 'C' ? 105 : set === 'B' ? 104 : 103);
    while (i < upper.length) {
        if (set === 'C') {
            if (/^\d{2}/.test(upper.slice(i))) {
                symbols.push(Number(upper.slice(i, i + 2)));
                i += 2;
                continue;
            }
            // 切换到 A/B
            const next = upper[i];
            const target: 'A' | 'B' = next.charCodeAt(0) < 32 ? 'A' : 'B';
            symbols.push(target === 'B' ? 100 : 101);
            set = target;
            continue;
        }
        const remaining = upper.slice(i);
        // 连续 4 个及以上数字或末尾恰好偶数个数字时切换 C 压缩
        const digitRun = /^\d+/.exec(remaining)?.[0].length || 0;
        if (digitRun >= 4 || (digitRun >= 2 && digitRun % 2 === 0 && digitRun === remaining.length)) {
            symbols.push(99); // Code C
            set = 'C';
            continue;
        }
        if (/^[\x00-\x1f]/.test(remaining) && set === 'B') { symbols.push(101); set = 'A'; continue; }
        if (/^[\x60-\x7f]/.test(remaining) && set === 'A') { symbols.push(100); set = 'B'; continue; }
        symbols.push(charVal(upper[i], set));
        i++;
    }
    let sum = symbols[0];
    for (let k = 1; k < symbols.length; k++) sum += symbols[k] * k;
    const check = sum % 103;
    return {
        bits: [...symbols, check, 106].map(v => CODE128_PATTERNS[v]).join(''),
        check: CODE39_BY_VALUE[check] || String(check)
    };
}

interface RawBarcode {
    bits: string;
    guard: boolean[];
    hri: BarcodeHri[];
    checkDigit?: string;
    detail: string;
}

/** 生成不含静区的原始条空位串与 HRI 布局 */
function encodeRaw(format: BarcodeFormat, value: string, fontSize: number, barHeight: number, checkDigitMode?: 'auto' | 'none' | 'mod43'): RawBarcode {
    const hriY = barHeight + fontSize * 0.95;
    const hri: BarcodeHri[] = [];
    const guard = new Array<boolean>(0);
    let bits = '';
    let checkDigit: string | undefined;
    let detail = '';

    if (format === 'EAN-13' || format === 'UPC-A' || format === 'EAN-8') {
        const isEan8 = format === 'EAN-8';
        const isUpcA = format === 'UPC-A';
        const len = isEan8 ? 8 : 13;
        let digits = value.replace(/\D/g, '');
        if (isUpcA && digits.length === 11) digits = '0' + digits; // UPC-A 11 位数据隐含前导 0
        if (digits.length === len - 1) {
            const cd = mod10(digits);
            digits += cd;
            checkDigit = cd;
        } else if (digits.length > len) {
            digits = digits.slice(0, len);
        }
        if (digits.length !== len) throw new Error(`${format} 需要 ${len - 1} 或 ${len} 位数字`);
        if (isUpcA && digits[0] !== '0') throw new Error('UPC-A 首位必须为 0');
        if (checkDigit === undefined && mod10(digits.slice(0, -1)) !== digits[len - 1]) {
            throw new Error(`${format} 校验位错误，应为 ${mod10(digits.slice(0, -1))}`);
        }
        const guardBit = (from: number, to: number): void => {
            for (let k = from; k < to; k++) guard[k] = true;
        };
        if (isEan8) {
            bits += '101';
            for (let k = 0; k < 4; k++) bits += EAN_L[Number(digits[k])];
            bits += '01010';
            for (let k = 4; k < 8; k++) bits += EAN_R[Number(digits[k])];
            bits += '101';
            const gl = bits.length;
            guard.length = gl; guard.fill(false);
            guardBit(0, 3); guardBit(31, 36); guardBit(gl - 3, gl);
            hri.push({ text: digits.slice(0, 4), x: 19, y: hriY, fontSize });
            hri.push({ text: digits.slice(4), x: 48, y: hriY, fontSize });
            detail = `EAN-8 · ${digits}`;
        } else {
            const first = Number(digits[0]);
            const parity = EAN_PARITY[first];
            bits += '101';
            for (let k = 1; k <= 6; k++) bits += (parity[k - 1] === 'L' ? EAN_L : EAN_G)[Number(digits[k])];
            bits += '01010';
            for (let k = 7; k <= 12; k++) bits += EAN_R[Number(digits[k])];
            bits += '101';
            const gl = bits.length;
            guard.length = gl; guard.fill(false);
            guardBit(0, 3); guardBit(45, 50); guardBit(gl - 3, gl);
            if (isUpcA) {
                hri.push({ text: digits.slice(0, 6), x: 24, y: hriY, fontSize });
                hri.push({ text: digits.slice(6), x: 71, y: hriY, fontSize });
            } else {
                hri.push({ text: digits[0], x: -6, y: hriY, fontSize });
                hri.push({ text: digits.slice(1, 7), x: 27, y: hriY, fontSize });
                hri.push({ text: digits.slice(7), x: 73, y: hriY, fontSize });
            }
            detail = `${format} · ${digits}`;
        }
    } else if (format === 'CODE-128') {
        const enc = encodeCode128(value);
        bits = enc.bits;
        guard.length = bits.length; guard.fill(false);
        hri.push({ text: value, x: bits.length / 2, y: hriY, fontSize });
        detail = `Code 128 (Auto A/B/C) · ${value} · 校验 ${enc.check}`;
    } else if (format === 'CODE-39') {
        const allowed = /^[0-9A-Z\- .$/+%]+$/;
        const body = value.toUpperCase();
        if (!allowed.test(body)) throw new Error('Code 39 仅支持 0-9 A-Z - . 空格 $ / + %');
        let data = body;
        if (checkDigitMode === 'mod43') {
            const sum = Array.from(body).reduce((s, c) => s + (CODE39_VALUES[c] ?? 0), 0);
            const cd = CODE39_BY_VALUE[sum % 43];
            data += cd;
            checkDigit = cd;
        }
        const full = '*' + data + '*';
        bits = Array.from(full).map(ch => code39Bits(CODE39_PATTERNS[ch]) + '0').join('');
        guard.length = bits.length; guard.fill(false);
        hri.push({ text: `*${data}*`, x: bits.length / 2, y: hriY, fontSize });
        detail = `Code 39${checkDigit ? ' (Mod-43)' : ''} · ${data}`;
    } else if (format === 'ITF-14') {
        let digits = value.replace(/\D/g, '');
        if (digits.length === 13) { const cd = mod10(digits); digits += cd; checkDigit = cd; }
        if (digits.length % 2 !== 0 || digits.length < 2 || digits.length > 14) throw new Error('ITF-14 需要 13 或 14 位偶数长度数字');
        bits = '1010';
        for (let k = 0; k < digits.length; k += 2) {
            const barW = ITF_WIDTHS[digits[k]], spcW = ITF_WIDTHS[digits[k + 1]];
            for (let j = 0; j < 5; j++) bits += '1'.repeat(barW[j]) + '0'.repeat(spcW[j]);
        }
        bits += '11101'; // 停止符：宽条 + 窄空 + 窄条
        guard.length = bits.length; guard.fill(false);
        hri.push({ text: digits, x: bits.length / 2, y: hriY, fontSize });
        detail = `ITF-14 · ${digits}`;
    } else if (format === 'CODABAR') {
        let data = value.toUpperCase();
        if (!/^[A-D]/.test(data)) data = 'A' + data;
        if (!/[A-D]$/.test(data)) data += 'A';
        if (!new RegExp('^[A-D][0-9\\-\\$:./+]+[A-D]$').test(data)) throw new Error('Codabar 字符集不合法');
        const parts: string[] = [];
        for (let k = 0; k < data.length; k++) {
            const p = CODABAR_PATTERNS[data[k]];
            let run = '';
            let cur = p[0], cnt = 0;
            const flush = (): void => { run += cur.repeat(cnt); };
            for (const ch of p) {
                if (ch === cur) cnt++;
                else { flush(); cur = ch; cnt = 1; }
            }
            flush();
            parts.push(run);
            if (k < data.length - 1) parts.push('0'); // 字符间窄空
        }
        bits = parts.join('');
        guard.length = bits.length; guard.fill(false);
        hri.push({ text: data.replace(/[A-D]/g, ''), x: bits.length / 2, y: hriY, fontSize });
        detail = `Codabar · ${data}`;
    } else {
        throw new Error(`不支持的条码制式: ${format}`);
    }
    return { bits, guard, hri, checkDigit, detail };
}

/** 生成可直接插入画布 / 导出 SVG 的条码矢量场景 */
export function buildBarcodeScene(opts: BarcodeBuildOptions): BarcodeBuildResult {
    const quiet = Math.max(0, Math.min(30, Math.round(opts.quietZoneModules ?? 10)));
    const barHeight = Math.max(20, Math.min(600, opts.barHeight ?? 150));
    const bwr = Math.max(0, Math.min(0.15, opts.bwr ?? 0));
    const barRadius = Math.max(0, opts.barRadius ?? 0);
    const fontSize = Math.max(6, Math.min(40, opts.fontSize ?? 14));
    const color = opts.color || '#1c2230';
    const bgColor = opts.bgColor || '#ffffff';
    const transparent = !!opts.transparent;
    const raw = encodeRaw(opts.format, opts.value, fontSize, barHeight, opts.checkDigit);

    const padQ = '0'.repeat(quiet);
    const bits = padQ + raw.bits + padQ;
    const guard = [...new Array<boolean>(quiet).fill(false), ...raw.guard, ...new Array<boolean>(quiet).fill(false)];
    const moduleCount = bits.length;
    const X = 512 / moduleCount;
    const textArea = opts.showText === false ? 10 : fontSize * 1.6 + 10;
    const guardExtra = opts.showText === false ? 0 : fontSize * 0.85;
    const padY = 10;
    const height = Math.round(padY * 2 + barHeight + guardExtra + textArea);

    const primitives: QrPrimitive[] = [];
    // 连续黑模块合并为单根无描边 <rect>；BWR 使每根黑条中心不变、宽度减少 bwr·X
    let barsCount = 0;
    for (let i = 0; i < bits.length; i++) {
        if (bits[i] !== '1') continue;
        let j = i;
        while (j + 1 < bits.length && bits[j + 1] === '1') j++;
        const shrunk = Math.max(0.05, (j - i + 1 - bwr) * X);
        const x = (i + bwr / 2) * X;
        const isGuard = guard.slice(i, j + 1).some(Boolean);
        const h = barHeight + (isGuard ? guardExtra : 0);
        primitives.push({
            kind: 'rect', x, y: padY, w: shrunk, h,
            radius: barRadius ? Math.min(barRadius, shrunk / 2, h / 2) : 0,
            fill: color
        });
        barsCount++;
        i = j;
    }
    if (opts.frame && opts.format === 'ITF-14') {
        const fw = Math.max(X * 2, Math.min(X * 3, 6));
        const x0 = Math.max(0, quiet * X * 0.3), x1 = moduleCount * X - x0;
        const y0 = Math.max(0, padY - fw), y1 = padY + barHeight + fw;
        primitives.push({ kind: 'rect', x: x0, y: y0, w: x1 - x0, h: fw, fill: color });
        primitives.push({ kind: 'rect', x: x0, y: y1 - fw, w: x1 - x0, h: fw, fill: color });
        primitives.push({ kind: 'rect', x: x0, y: y0, w: fw, h: y1 - y0, fill: color });
        primitives.push({ kind: 'rect', x: x1 - fw, y: y0, w: fw, h: y1 - y0, fill: color });
    }
    if (opts.showText !== false) {
        for (const h of raw.hri) {
            primitives.push({
                kind: 'text', text: h.text,
                x: (quiet + h.x) * X, y: padY + barHeight + guardExtra + fontSize * 0.9,
                fontSize, fontFamily: 'OCR-B, "Courier New", monospace', textAlign: 'center', fill: color
            });
        }
    }
    const scene: QrVectorScene = {
        width: 512, height, color, transparent, bgColor, bgRadius: 0, bgEnabled: !transparent, primitives
    };
    return {
        scene, format: opts.format, value: opts.value, checkDigit: raw.checkDigit,
        moduleCount, barsCount, detail: `${raw.detail} · ${barsCount} 根矢量黑条 · BWR ${bwr.toFixed(2)}X`,
        bits, guard, X, hri: raw.hri
    };
}
