import { state } from '../state';
import type { CanvasElement } from '../types';
import { loadImage } from '../utils';
import type { ContextAsset, ContextTextLayer, DesignContext, LayerSummary } from './types';
import { inspectImage } from './vision';
import { round } from './util';

export interface FontOption {
    label: string;
    css: string;
    aliases: string[];
}

export const AI_FONTS: FontOption[] = [
    {
        label: '思源黑体',
        css: "'Noto Sans SC Variable', 'Source Han Sans SC', 'Microsoft YaHei', sans-serif",
        aliases: ['noto sans sc', 'source han sans', '思源黑体']
    },
    {
        label: '思源宋体',
        css: "'Noto Serif SC Variable', 'Source Han Serif SC', 'SimSun', serif",
        aliases: ['noto serif sc', 'source han serif', '思源宋体']
    },
    { label: '微软雅黑', css: "'Microsoft YaHei', sans-serif", aliases: ['microsoft yahei', '微软雅黑'] },
    { label: '宋体', css: "'SimSun', serif", aliases: ['simsun', '宋体'] },
    { label: '楷体', css: "'KaiTi', serif", aliases: ['kaiti', '楷体'] },
    { label: 'Arial', css: 'Arial, sans-serif', aliases: ['arial'] },
    { label: 'Impact', css: 'Impact, sans-serif', aliases: ['impact'] }
];

export const AI_FONT_LABELS = AI_FONTS.map(font => font.label);

export function fontLabelFromCss(css: string): string {
    const key = css.toLowerCase();
    if (key.includes('noto sans sc') || key.includes('source han sans')) return '思源黑体';
    if (key.includes('noto serif sc') || key.includes('source han serif') || key.includes('simsun')) return '思源宋体';
    if (key.includes('microsoft yahei')) return '微软雅黑';
    if (key.includes('kaiti')) return '楷体';
    if (key.includes('impact')) return 'Impact';
    if (key.includes('arial')) return 'Arial';
    return '思源黑体';
}

export function cssFontFamily(label: string): string {
    const key = label.trim().toLowerCase();
    const found = AI_FONTS.find(font =>
        font.label.toLowerCase() === key || font.aliases.some(alias => alias === key)
    );
    return found?.css ?? AI_FONTS[0].css;
}

export interface AppContextOptions {
    userCopy: string;
    stylePrompt?: string;
    includeHidden?: boolean;
    /** Adjust existing elements instead of generating a brand-new set. */
    reuseExisting?: boolean;
}

const assetSizeCache = new Map<string, { width: number; height: number }>();

const imageSize = async (dataUrl: string, fallback: { width: number; height: number }): Promise<{ width: number; height: number }> => {
    const cached = assetSizeCache.get(dataUrl);
    if (cached) return cached;
    try {
        const image = await loadImage(dataUrl);
        const size = {
            width: Math.max(1, image.naturalWidth || fallback.width),
            height: Math.max(1, image.naturalHeight || fallback.height)
        };
        assetSizeCache.set(dataUrl, size);
        return size;
    } catch {
        return fallback;
    }
};

const isVisibleAssetLayer = (el: CanvasElement): boolean =>
    el.type === 'image' && !!el.image && el.visible && el.exportVisible;

/** 从当前 Canvas Studio 文档提取精简素材上下文，绝不把整份项目 JSON 发给模型 */
export async function extractAppDesignContext(options: AppContextOptions): Promise<DesignContext> {
    const width = state.model.canvas.w;
    const height = state.model.canvas.h;
    const seen = new Set<string>();
    const assets: ContextAsset[] = [];

    for (const el of state.model.elements) {
        if (!isVisibleAssetLayer(el) || !el.image) continue;
        const dataUrl = state.assets[el.image.assetId] || state.assets[el.image.originalAssetId];
        if (!dataUrl || seen.has(el.image.assetId)) continue;
        seen.add(el.image.assetId);
        const size = await imageSize(dataUrl, { width: el.w, height: el.h });
        const inspected = await inspectImage(dataUrl, { maxEdge: 320 });
        assets.push({
            assetId: el.image.assetId,
            elementId: el.id,
            layerName: el.name || '素材',
            kind: dataUrl.startsWith('data:image/svg') ? 'vector' : 'image',
            width: size.width,
            height: size.height,
            aspectRatio: round(size.width / size.height, 4),
            dominantColors: inspected?.dominantColors ?? [],
            avgBrightness: inspected?.avgBrightness,
            isLocked: el.locked,
            roleHint: el.name || undefined,
            thumbnailDataUrl: inspected?.thumbnailDataUrl
        });
    }

    const textLayers: ContextTextLayer[] = [];
    if (options.reuseExisting) {
        for (const el of state.model.elements) {
            if (el.type !== 'text' || !el.text || !el.visible) continue;
            textLayers.push({
                elementId: el.id,
                text: el.text.runs.map(run => run.text).join(''),
                layerName: el.name,
                box: { x: Math.round(el.x), y: Math.round(el.y), width: Math.round(el.w), height: Math.round(el.h) },
                fontFamily: fontLabelFromCss(el.text.fontFamily),
                fontSize: el.text.fontSize,
                fontWeight: el.text.fontWeight,
                color: el.fill.color,
                align: el.text.align,
                roleHint: el.name
            });
        }
    }

    return {
        canvas: {
            width,
            height,
            safeMarginPx: Math.round(Math.min(width, height) * 0.04)
        },
        availableFonts: AI_FONT_LABELS,
        assets,
        textLayers,
        reuseExisting: options.reuseExisting === true,
        userCopy: options.userCopy.trim(),
        stylePrompt: options.stylePrompt?.trim() || undefined,
        locale: 'zh-CN'
    };
}

export function appLayerSummaries(elements: CanvasElement[], limit = 60): LayerSummary[] {
    const out: LayerSummary[] = [];
    for (const el of elements) {
        if (!el.visible) continue;
        const summary: LayerSummary = {
            layerId: el.id,
            type: el.type,
            name: el.name,
            box: { x: Math.round(el.x), y: Math.round(el.y), width: Math.round(el.w), height: Math.round(el.h) }
        };
        if (el.text) {
            summary.text = el.text.runs.map(run => run.text).join('').slice(0, 240);
            summary.fontFamily = el.text.fontFamily;
            summary.fontSize = el.text.fontSize;
            summary.fontWeight = el.text.fontWeight;
            summary.color = el.fill.color;
        }
        out.push(summary);
        if (out.length >= limit) break;
    }
    return out;
}
