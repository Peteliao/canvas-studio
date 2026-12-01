/* 吸管取色后的色值复制：统一输出 #RRGGBB 色标 */
import { HEX_RE } from './constants';

/** 将颜色以 #RRGGBB 形式复制到系统剪贴板；非安全上下文回退到 execCommand */
export async function copyHexColor(raw: string): Promise<boolean> {
    const color = (raw.startsWith('#') ? raw : '#' + raw).toUpperCase();
    if (!HEX_RE.test(color)) return false;
    try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
            await navigator.clipboard.writeText(color);
            return true;
        }
    } catch { /* 权限受限时回退 */ }
    try {
        const ta = document.createElement('textarea');
        ta.value = color;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand('copy');
        ta.remove();
        return ok;
    } catch { return false; }
}
