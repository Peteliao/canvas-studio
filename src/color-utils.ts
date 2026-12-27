/* 纯颜色工具：零 DOM 依赖，供样式计算与模板渲染共用 */
import { HEX_RE } from './constants';

/** 规范化十六进制色标：支持 3/6 位与可选 #，无效返回 null */
export function normalizeHex(raw: string): string | null {
    const s = raw.trim().replace(/^#/, '');
    const hex = s.length === 3 ? s.split('').map(c => c + c).join('') : s;
    const out = '#' + hex.toUpperCase();
    return HEX_RE.test(out) ? out : null;
}

/** 两色按比例混合（t=0 取 a，t=1 取 b），用于透明特效与模板光效派生 */
export function mixHex(a: string, b: string, t: number): string {
    if (!HEX_RE.test(a) || !HEX_RE.test(b)) return a;
    const x = parseInt(a.slice(1), 16), y = parseInt(b.slice(1), 16);
    const k = Math.min(1, Math.max(0, t));
    const f = (sh: number): number => {
        const ca = (x >> sh) & 255, cb = (y >> sh) & 255;
        return Math.round(ca + (cb - ca) * k);
    };
    return '#' + ((f(16) << 16) | (f(8) << 8) | f(0)).toString(16).padStart(6, '0');
}
