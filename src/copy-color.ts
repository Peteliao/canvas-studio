/* 吸管取色后的色值复制：统一输出 #RRGGBB 色标 */
import { normalizeHex } from './color-utils';
import { copyTextToClipboard } from './clipboard-utils';

/** 将颜色以 #RRGGBB 形式复制到系统剪贴板；非安全上下文回退到 execCommand */
export async function copyHexColor(raw: string): Promise<boolean> {
    const color = normalizeHex(raw);
    if (!color) return false;
    return copyTextToClipboard(color);
}
