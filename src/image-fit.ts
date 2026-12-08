/* 图片填充方式：fill 拉伸铺满 / contain 完整显示 / cover 裁切铺满 */
import type { ImageFit, ImageRef } from './types';

export const IMAGE_FIT_LABELS: Record<ImageFit, string> = {
    fill: '拉伸填充',
    contain: '完整显示',
    cover: '裁切填充'
};

export function normalizeImageFit(value: unknown): ImageFit {
    return value === 'contain' || value === 'cover' ? value : 'fill';
}

export function imageFitOf(ref: ImageRef | null | undefined): ImageFit {
    return normalizeImageFit(ref?.fit);
}

export interface FitRect { x: number; y: number; w: number; h: number; }

/** 在 boxW×boxH 的框内按填充方式摆放 iw×ih 的原始图片 */
export function fitDrawRect(iw: number, ih: number, boxW: number, boxH: number, fit: ImageFit): FitRect {
    if (!(iw > 0) || !(ih > 0) || !(boxW > 0) || !(boxH > 0)) return { x: 0, y: 0, w: boxW, h: boxH };
    if (fit === 'fill') return { x: 0, y: 0, w: boxW, h: boxH };
    const scale = fit === 'cover' ? Math.max(boxW / iw, boxH / ih) : Math.min(boxW / iw, boxH / ih);
    const w = iw * scale, h = ih * scale;
    return { x: (boxW - w) / 2, y: (boxH - h) / 2, w, h };
}

/** CSS background-size：contain 与 cover 可直接映射，fill 用 100% 100% */
export function fitBackgroundSize(fit: ImageFit): string {
    if (fit === 'contain') return 'contain';
    if (fit === 'cover') return 'cover';
    return '100% 100%';
}

export function withImageFit(ref: ImageRef, fit: ImageFit): ImageRef {
    const next: ImageRef = { ...ref };
    if (fit === 'fill') delete next.fit;
    else next.fit = fit;
    return next;
}
