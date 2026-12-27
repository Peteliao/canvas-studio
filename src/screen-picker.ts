/* 原生屏幕吸管统一封装：不支持时走业务回退，取消时静默返回 null */
import { HEX_RE } from './constants';
import { copyTextToClipboard } from './clipboard-utils';

export interface ScreenPickResult { hex: string; copied: boolean; }

export async function pickScreenHex(onFallback?: () => void): Promise<ScreenPickResult | null> {
    const ED = window.EyeDropper;
    if (typeof ED !== 'function') {
        onFallback?.();
        return null;
    }
    try {
        const result = await new ED().open();
        if (!result || !HEX_RE.test(result.sRGBHex)) return null;
        const hex = result.sRGBHex.toUpperCase();
        return { hex, copied: await copyTextToClipboard(hex) };
    } catch { /* 用户取消 */ return null; }
}
