import type { CanvasElement, Fill } from '../types';
import { buildElement, makeFill, makeShadow } from '../model';
import { putAsset } from '../db';
import { state } from '../state';
import { deepCopy, loadImage, round2, uid } from '../utils';
import type {
    AiDesignBlueprint,
    DesignContext,
    GeneratedLayerMeta,
    PlaceAssetBlueprint,
    ShapeDecorBlueprint,
    StackItemBlueprint,
    TextStackBlueprint,
    TextMeasurer
} from './types';
import { cssFontFamily } from './app-context';
import { appFontWeight } from './app-measure';
import {
    averageLuminance,
    bestTextColor,
    contrastRatio,
    parseColor,
    relativeLuminance,
    withAlpha
} from './color';
import { clamp, round } from './util';

export interface AppResolveOptions {
    blueprint: AiDesignBlueprint;
    context: DesignContext;
    measurer: TextMeasurer;
    sourceElements?: CanvasElement[];
    reuseExisting?: boolean;
    archiveUnused?: boolean;
    minFontSizePx?: number;
}

export interface AppResolvedDesign {
    elements: CanvasElement[];
    warnings: string[];
    meta: Map<string, GeneratedLayerMeta>;
    stats: {
        usedAssetIds: string[];
        unusedAssetIds: string[];
        stackScales: Record<string, number>;
        textLayers: number;
        contrastFixes: number;
    };
}

const ROLE_LABELS: Record<string, string> = {
    headline: '主标题', subhead: '副标题', body: '正文', tag: '标签', cta: '按钮'
};
const ROLE_MIN: Record<string, number> = {
    headline: 18, subhead: 14, body: 12, tag: 10, cta: 12
};
const Z_RANK: Record<string, number> = { background: 0, hero: 10, badge: 30 };

const fillSolid = (color: string): Fill => makeFill({ mode: 'solid', color, enabled: true });

const gradientFill = (colors: string[], angle = 90): Fill => makeFill({
    mode: 'linear',
    color: colors[0] || '#ffffff',
    start: colors[0] || '#ffffff',
    end: colors[colors.length - 1] || colors[0] || '#ffffff',
    stops: colors.map((color, index) => ({
        color,
        pos: colors.length <= 1 ? 0 : (index / (colors.length - 1)) * 100
    })),
    angle,
    posX: 50,
    posY: 50,
    alpha: 1,
    enabled: true
});

const cropCache = new Map<string, { assetId: string; originalAssetId: string; crop: { x: number; y: number; w: number; h: number } }>();

const coverCrop = (assetW: number, assetH: number, boxW: number, boxH: number) => {
    const boxRatio = boxW / Math.max(1, boxH);
    const assetRatio = assetW / Math.max(1, assetH);
    if (assetRatio > boxRatio) {
        const w = assetH * boxRatio;
        return { x: (assetW - w) / 2, y: 0, w, h: assetH };
    }
    const h = assetW / boxRatio;
    return { x: 0, y: (assetH - h) / 2, w: assetW, h };
};

async function croppedAsset(sourceId: string, dataUrl: string, naturalW: number, naturalH: number, boxW: number, boxH: number) {
    const ratioKey = `${sourceId}|${Math.round(boxW)}x${Math.round(boxH)}`;
    const cached = cropCache.get(ratioKey);
    if (cached) return cached;
    const crop = coverCrop(naturalW, naturalH, boxW, boxH);
    const outW = Math.max(1, Math.round(Math.min(crop.w, 1600)));
    const outH = Math.max(1, Math.round(outW / (boxW / Math.max(1, boxH))));
    try {
        const image = await loadImage(dataUrl);
        const canvas = document.createElement('canvas');
        canvas.width = outW;
        canvas.height = outH;
        const ctx = canvas.getContext('2d');
        if (!ctx) return { assetId: sourceId, originalAssetId: sourceId, crop: null };
        ctx.drawImage(image, crop.x, crop.y, crop.w, crop.h, 0, 0, outW, outH);
        const assetId = uid('ai_img');
        const data = canvas.toDataURL('image/jpeg', 0.92);
        await putAsset(assetId, data);
        const result = { assetId, originalAssetId: sourceId, crop: {
            x: round2(crop.x), y: round2(crop.y), w: round2(crop.w), h: round2(crop.h)
        } };
        cropCache.set(ratioKey, result);
        return result;
    } catch {
        return { assetId: sourceId, originalAssetId: sourceId, crop: null };
    }
}

async function buildImageElement(
    visual: PlaceAssetBlueprint,
    context: DesignContext,
    existing?: CanvasElement
): Promise<{ element: CanvasElement; assetId: string } | null> {
    const asset = context.assets.find(item => item.assetId === visual.assetId);
    const dataUrl = asset ? state.assets[asset.assetId] : undefined;
    if (!asset || !dataUrl) return null;
    const cw = context.canvas.width;
    const ch = context.canvas.height;
    const x = clamp(visual.boxPercent.x * cw, 0, cw - 1);
    const y = clamp(visual.boxPercent.y * ch, 0, ch - 1);
    const w = clamp(visual.boxPercent.w * cw, 1, cw - x);
    const h = clamp(visual.boxPercent.h * ch, 1, ch - y);
    let boxX = x, boxY = y, boxW = w, boxH = h;
    const originalAssetId = existing?.image?.originalAssetId || asset.assetId;
    let image = { assetId: asset.assetId, originalAssetId, crop: null as null | { x: number; y: number; w: number; h: number } };
    if (visual.fit === 'cover') {
        const cropped = await croppedAsset(asset.assetId, dataUrl, asset.width, asset.height, w, h);
        image = { assetId: cropped.assetId, originalAssetId, crop: cropped.crop };
    } else {
        const ratio = asset.width / asset.height;
        if (w / h > ratio) {
            boxW = h * ratio;
            boxX = x + (w - boxW) / 2;
        } else {
            boxH = w / ratio;
            boxY = y + (h - boxH) / 2;
        }
    }
    const el = existing ?? buildElement('image', round2(boxX), round2(boxY));
    el.x = round2(boxX);
    el.y = round2(boxY);
    el.w = round2(boxW);
    el.h = round2(boxH);
    el.visible = true;
    el.rotation = 0;
    el.skewX = 0;
    el.skewY = 0;
    el.flipX = false;
    el.flipY = false;
    el.opacity = clamp(visual.opacity ?? 1, 0, 1);
    el.borderRadius = clamp(visual.borderRadius ?? 0, 0, Math.min(boxW, boxH) / 2);
    el.image = image;
    if (existing && visual.fit === 'cover') el.svgEditable = false;
    if (!existing) el.name = asset.layerName.slice(0, 60) || 'AI 图片';
    return { element: el, assetId: asset.assetId };
}

const buildShapeElement = (
    visual: ShapeDecorBlueprint,
    context: DesignContext
): CanvasElement => {
    const cw = context.canvas.width;
    const ch = context.canvas.height;
    const x = clamp(visual.boxPercent.x * cw, 0, cw - 1);
    const y = clamp(visual.boxPercent.y * ch, 0, ch - 1);
    const w = clamp(visual.boxPercent.w * cw, 1, cw - x);
    const h = clamp(visual.boxPercent.h * ch, 1, ch - y);
    if (visual.shape === 'line') {
        const el = buildElement('line', round2(x), round2(y + h / 2));
        el.w = round2(w);
        el.h = 2;
        el.line = { ...el.line!, color: visual.fill, width: 2, style: 'solid' };
        el.fill = fillSolid(visual.fill);
        el.opacity = clamp(visual.opacity ?? 1, 0, 1);
        el.name = 'AI 装饰线';
        return el;
    }
    const el = buildElement(visual.shape === 'circle' ? 'circle' : 'rect', round2(x), round2(y));
    el.w = round2(w);
    el.h = round2(h);
    el.borderRadius = visual.shape === 'circle' ? Math.min(w, h) / 2 : 0;
    el.opacity = clamp(visual.opacity ?? 1, 0, 1);
    if (visual.blurOrGradientScrim) {
        el.fill = gradientFill([withAlpha(visual.fill, 0.02), withAlpha(visual.fill, 0.58), withAlpha(visual.fill, 0.88)], 90);
        el.name = 'AI 渐变遮罩';
    } else {
        el.fill = fillSolid(visual.fill);
        el.name = 'AI 装饰形状';
    }
    return el;
};

interface PlannedItem {
    blueprint: StackItemBlueprint;
    fontSize: number;
    measureWidth: number;
    width: number;
    height: number;
    relY: number;
    padX: number;
    padY: number;
    pillWidth: number;
    pillX: number;
}

interface PlannedStack {
    blueprint: TextStackBlueprint;
    left: number;
    width: number;
    contentWidth: number;
    cardPad: number;
    totalHeight: number;
    scale: number;
    top: number;
    items: PlannedItem[];
}

const measureStack = (
    stack: TextStackBlueprint,
    context: DesignContext,
    measurer: TextMeasurer,
    scale: number,
    minFontSizePx: number
): PlannedStack => {
    const cw = context.canvas.width;
    const ch = context.canvas.height;
    const shortEdge = Math.min(cw, ch);
    const margin = clamp(context.canvas.safeMarginPx, 0, shortEdge * 0.12);
    const width = clamp(stack.anchorPercent.maxWidthPercent * cw, 80, cw - 2 * margin);
    const left = clamp(stack.anchorPercent.x * cw, margin, cw - margin - width);
    const cardPad = stack.cardBackground
        ? clamp(stack.cardBackground.paddingPx, 0, Math.min(120, width * 0.2)) : 0;
    const contentWidth = Math.max(40, width - cardPad * 2);
    const gap = stack.gapPx * scale;
    const items: PlannedItem[] = [];
    let cursor = cardPad;
    for (const item of stack.items) {
        const padX = item.pillBackground ? clamp(item.pillBackground.paddingX * scale, 0, contentWidth * 0.3) : 0;
        const padY = item.pillBackground ? clamp(item.pillBackground.paddingY * scale, 0, 60) : 0;
        const measureWidth = Math.max(12, contentWidth - padX * 2);
        const fontSize = Math.round(clamp(
            item.fontSizeRatio * shortEdge * scale,
            Math.max(minFontSizePx, ROLE_MIN[item.role] || minFontSizePx),
            shortEdge * 0.22
        ));
        const measured = measurer.measure(item.text, {
            fontFamily: cssFontFamily(item.fontFamily),
            fontWeight: item.fontWeight,
            fontSizePx: fontSize,
            lineHeight: item.lineHeight,
            letterSpacing: item.letterSpacing ?? 0
        }, measureWidth);
        const itemHeight = measured.height + padY * 2;
        const pillWidth = item.pillBackground
            ? Math.min(contentWidth, measured.width + padX * 2) : measured.width;
        let pillX = 0;
        if (item.pillBackground) {
            if (stack.align === 'center') pillX = (contentWidth - pillWidth) / 2;
            else if (stack.align === 'right') pillX = contentWidth - pillWidth;
        }
        items.push({
            blueprint: item,
            fontSize,
            measureWidth,
            width: item.pillBackground ? Math.max(12, measured.width) : contentWidth,
            height: measured.height,
            relY: cursor,
            padX,
            padY,
            pillWidth,
            pillX
        });
        cursor += itemHeight + gap;
    }
    const totalHeight = cursor - gap + cardPad;
    return { blueprint: stack, left, width, contentWidth, cardPad, totalHeight, scale, top: 0, items };
};

const placeStack = (planned: PlannedStack, context: DesignContext, warnings: string[]): void => {
    const ch = context.canvas.height;
    const shortEdge = Math.min(context.canvas.width, ch);
    const margin = clamp(context.canvas.safeMarginPx, 0, shortEdge * 0.12);
    const available = ch - margin * 2;
    const anchorY = clamp(planned.blueprint.anchorPercent.y * ch, margin, ch - margin);
    let top = planned.blueprint.verticalAlign === 'middle'
        ? anchorY - planned.totalHeight / 2
        : planned.blueprint.verticalAlign === 'bottom'
            ? anchorY - planned.totalHeight
            : anchorY;
    if (planned.totalHeight <= available) top = clamp(top, margin, ch - margin - planned.totalHeight);
    else {
        top = margin;
        warnings.push(`文案组 ${planned.blueprint.id} 超出安全区，已贴顶`);
    }
    planned.top = round2(top);
};

const area = (a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }): number => {
    const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
    const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
    return w > 0 && h > 0 ? w * h : 0;
};

const avoidCollision = (planned: PlannedStack, placed: Array<{ x: number; y: number; w: number; h: number }>, context: DesignContext, warnings: string[]): void => {
    for (let i = 0; i < 5; i++) {
        const rect = { x: planned.left, y: planned.top, w: planned.width, h: planned.totalHeight };
        const hit = placed.find(other => area(rect, other) > Math.min(rect.w * rect.h, other.w * other.h) * 0.04);
        if (!hit) break;
        const below = hit.y + hit.h + 16;
        if (below + planned.totalHeight <= context.canvas.height - 16) {
            planned.top = round2(below);
            warnings.push(`文案组 ${planned.blueprint.id} 已向下避让`);
        } else {
            warnings.push(`文案组 ${planned.blueprint.id} 无法完全避让`);
            break;
        }
    }
};

const backdropLuminance = (rect: { x: number; y: number; w: number; h: number }, visuals: CanvasElement[], context: DesignContext, blueprint: AiDesignBlueprint): number => {
    for (let i = visuals.length - 1; i >= 0; i--) {
        const el = visuals[i];
        const ebox = { x: el.x, y: el.y, w: el.w, h: el.h };
        if (area(rect, ebox) < rect.w * rect.h * 0.3) continue;
        if (el.type === 'image' && el.image) {
            const asset = context.assets.find(item => item.assetId === el.image!.originalAssetId) ||
                context.assets.find(item => item.assetId === el.image!.assetId);
            if (asset?.avgBrightness !== undefined) return clamp(asset.avgBrightness, 0, 1);
            if (asset?.dominantColors.length) return clamp(averageLuminance(asset.dominantColors), 0, 1);
            return 0.5;
        }
        if (el.fill.enabled) {
            if (el.fill.mode !== 'solid' && el.fill.stops.length) {
                return clamp(averageLuminance(el.fill.stops.map(stop => stop.color)), 0, 1);
            }
            if (parseColor(el.fill.color)) return relativeLuminance(el.fill.color);
        }
    }
    return clamp(averageLuminance(blueprint.theme.background.colors), 0, 1);
};

const buildStackElements = (
    planned: PlannedStack,
    visuals: CanvasElement[],
    context: DesignContext,
    blueprint: AiDesignBlueprint,
    meta: Map<string, GeneratedLayerMeta>,
    warnings: string[],
    counters: { contrast: number },
    sourceById: Map<string, CanvasElement>,
    usedExisting: Set<string>,
    reuseExisting: boolean
): CanvasElement[] => {
    const out: CanvasElement[] = [];
    const stack = planned.blueprint;
    const rect = { x: planned.left, y: planned.top, w: planned.width, h: planned.totalHeight };
    const cardLum = stack.cardBackground ? relativeLuminance(stack.cardBackground.fill) : undefined;
    const primary = stack.items[0]?.color || blueprint.theme.palette.textMain;
    const primaryLum = relativeLuminance(primary);
    const backdrop = cardLum ?? backdropLuminance(rect, visuals, context, blueprint);
    const ratio = (Math.max(primaryLum, backdrop) + 0.05) / (Math.min(primaryLum, backdrop) + 0.05);
    const fix = ratio < 3;
    let colorOverrides = new Map<number, string>();
    if (fix) {
        counters.contrast += 1;
        if (stack.cardBackground) {
            stack.items.forEach((item, index) => {
                if (contrastRatio(item.color, stack.cardBackground!.fill) < 3.5) {
                    colorOverrides.set(index, bestTextColor(cardLum!, item.color));
                }
            });
        } else {
            const scrim = buildElement('rect', round2(Math.max(0, rect.x - 18)), round2(Math.max(0, rect.y - 18)));
            scrim.w = round2(Math.min(context.canvas.width, rect.w + 36));
            scrim.h = round2(Math.min(context.canvas.height, rect.h + 36));
            scrim.borderRadius = 18;
            scrim.fill = gradientFill([withAlpha(primaryLum >= backdrop ? '#000000' : '#ffffff', 0.58), withAlpha(primaryLum >= backdrop ? '#000000' : '#ffffff', 0.08)], 90);
            scrim.name = 'AI 对比度遮罩';
            out.push(scrim);
            warnings.push(`文案组 ${stack.id} 对比度不足，已补遮罩`);
        }
    }
    if (stack.cardBackground) {
        const card = buildElement('rect', round2(planned.left), round2(planned.top));
        card.w = round2(planned.width);
        card.h = round2(planned.totalHeight);
        card.borderRadius = clamp(stack.cardBackground.radiusPx, 0, Math.min(card.w, card.h) / 2);
        card.fill = fillSolid(stack.cardBackground.fill);
        card.opacity = clamp(stack.cardBackground.opacity ?? 1, 0, 1);
        card.name = 'AI 文字卡片';
        out.push(card);
    }
    planned.items.forEach((item, index) => {
        const source = item.blueprint;
        const color = colorOverrides.get(index) || source.color;
        const top = planned.top + item.relY;
        if (source.pillBackground) {
            const pill = buildElement('rect', round2(planned.left + item.pillX), round2(top));
            pill.w = round2(item.pillWidth);
            pill.h = round2(item.height + item.padY * 2);
            pill.borderRadius = clamp(source.pillBackground.radius, 0, Math.min(pill.w, pill.h) / 2);
            pill.fill = fillSolid(source.pillBackground.fill);
            pill.name = `AI 胶囊 · ${ROLE_LABELS[source.role] || source.role}`;
            out.push(pill);
        }
        const existing = source.elementId ? sourceById.get(source.elementId) : undefined;
        let text: CanvasElement;
        if (existing && existing.type === 'text' && existing.text) {
            if (usedExisting.has(existing.id)) {
                warnings.push(`图层 ${existing.id} 被重复引用，已忽略后续项`);
                return;
            }
            usedExisting.add(existing.id);
            text = deepCopy(existing);
            text.visible = true;
            text.rotation = 0;
            text.skewX = 0;
            text.skewY = 0;
            text.flipX = false;
            text.flipY = false;
        } else if (reuseExisting) {
            warnings.push(`文案「${source.text.slice(0, 20)}」没有对应的现有图层，已跳过`);
            return;
        } else {
            text = buildElement('text', 0, 0);
            text.name = `AI 文案 · ${ROLE_LABELS[source.role] || source.role}`;
        }
        text.x = round2(planned.left + (source.pillBackground ? item.pillX + item.padX : 0));
        text.y = round2(top + (source.pillBackground ? item.padY : 0));
        text.w = round2(source.pillBackground ? item.width : item.measureWidth);
        text.h = round2(item.height);
        text.fill = fillSolid(color);
        const runs = existing && existing.text
            ? existing.text.runs
            : [{ text: source.text, bold: source.fontWeight >= 700, italic: false, underline: false, color: '' }];
        text.text = {
            ...(existing?.text ?? {}),
            runs,
            fontSize: item.fontSize,
            fontFamily: cssFontFamily(source.fontFamily),
            fontWeight: appFontWeight(source.fontWeight),
            lineHeight: source.lineHeight,
            lineSpacing: 0,
            letterSpacing: source.letterSpacing ?? 0,
            paraSpacing: 0,
            indent: 0,
            align: source.pillBackground ? 'left' : stack.align,
            sizeMode: 'fixed'
        };
        if (source.shadow || fix) {
            text.shadow = makeShadow({ enabled: true, type: 'drop', color: '#000000', x: 0, y: Math.max(2, item.fontSize * 0.04), blur: Math.max(8, item.fontSize * 0.18), opacity: 0.5 });
        }
        meta.set(text.id, { stackId: stack.id, itemIndex: index, role: source.role });
        out.push(text);
    });
    return out;
};

export async function resolveForApp(options: AppResolveOptions): Promise<AppResolvedDesign> {
    const { blueprint, context, measurer } = options;
    const warnings: string[] = [];

    // 先加载蓝图实际用到的字体子集，避免回退字体测量出过高行数
    if (typeof document !== 'undefined' && document.fonts?.load) {
        const jobs: Array<Promise<unknown>> = [];
        for (const stack of blueprint.textStacks) {
            for (const item of stack.items) {
                const spec = `${item.fontWeight} 16px ${cssFontFamily(item.fontFamily)}`;
                jobs.push(document.fonts.load(spec, item.text).catch(() => undefined));
            }
        }
        await Promise.all(jobs);
        await document.fonts.ready.catch(() => undefined);
    }
    const meta = new Map<string, GeneratedLayerMeta>();
    const used = new Set<string>();
    const sourceElements = options.sourceElements ?? [];
    const sourceById = new Map(sourceElements.map(element => [element.id, element]));
    const reuseExisting = options.reuseExisting === true || context.reuseExisting === true;
    const usedExisting = new Set<string>();
    const cw = context.canvas.width;
    const ch = context.canvas.height;

    const background = buildElement('rect', 0, 0);
    background.w = cw;
    background.h = ch;
    background.borderRadius = 0;
    background.fill = blueprint.theme.background.type === 'gradient' && blueprint.theme.background.colors.length >= 2
        ? gradientFill(blueprint.theme.background.colors, blueprint.theme.background.angle ?? 90)
        : fillSolid(blueprint.theme.background.colors[0] || '#ffffff');
    background.name = 'AI 背景';
    const visualElements: CanvasElement[] = [background];

    const sorted = blueprint.visualLayers
        .map((item, index) => ({ item, index }))
        .sort((a, b) => {
            const rank = (item: ShapeDecorBlueprint | PlaceAssetBlueprint) =>
                item.kind === 'place_asset' ? (Z_RANK[item.zRole] ?? 10) : 20;
            return rank(a.item) - rank(b.item) || a.index - b.index;
        })
        .map(item => item.item);

    for (const visual of sorted) {
        if (visual.kind === 'place_asset') {
            const sourceImage = visual.elementId ? sourceById.get(visual.elementId) : undefined;
            const existing = sourceImage ? deepCopy(sourceImage) : undefined;
            if (existing && usedExisting.has(existing.id)) {
                warnings.push(`图片图层 ${existing.id} 被重复引用，已忽略后续项`);
                continue;
            }
            if (!existing && reuseExisting) {
                warnings.push(`图片「${visual.elementId || visual.assetId}」没有对应的现有图层，已跳过`);
                continue;
            }
            if (existing && existing.type !== 'image') {
                warnings.push(`图层 ${existing.id} 不是图片，已跳过`);
                continue;
            }
            const built = await buildImageElement(visual, context, existing);
            if (!built) {
                warnings.push(`素材 ${visual.assetId} 不存在，已跳过`);
                continue;
            }
            if (existing) usedExisting.add(existing.id);
            used.add(built.assetId);
            meta.set(built.element.id, { assetId: built.assetId, role: visual.zRole });
            visualElements.push(built.element);
        } else {
            visualElements.push(buildShapeElement(visual, context));
        }
    }

    const placedStacks: Array<{ x: number; y: number; w: number; h: number }> = [];
    const stackScales: Record<string, number> = {};
    const counters = { contrast: 0 };
    const maxSteps = 3;
    const margin = clamp(context.canvas.safeMarginPx, 0, Math.min(cw, ch) * 0.12);
    const availableHeight = ch - margin * 2;

    for (const stack of blueprint.textStacks) {
        let scale = 1;
        let planned = measureStack(stack, context, measurer, scale, options.minFontSizePx ?? 10);
        let attempts = 0;
        while (planned.totalHeight > availableHeight && attempts < maxSteps) {
            scale *= 0.92;
            attempts += 1;
            planned = measureStack(stack, context, measurer, scale, options.minFontSizePx ?? 10);
        }
        if (attempts > 0) {
            warnings.push(`文案组 ${stack.id} 自动缩放至 ${Math.round(scale * 100)}%`);
        }
        if (planned.totalHeight > availableHeight) warnings.push(`文案组 ${stack.id} 仍超出安全区，请精简文案`);
        stackScales[stack.id] = round(scale, 3);
        placeStack(planned, context, warnings);
        avoidCollision(planned, placedStacks, context, warnings);
        placedStacks.push({ x: planned.left, y: planned.top, w: planned.width, h: planned.totalHeight });
        visualElements.push(...buildStackElements(planned, visualElements, context, blueprint, meta, warnings, counters, sourceById, usedExisting, reuseExisting));
    }

    const unused = context.assets.map(asset => asset.assetId).filter(assetId => !used.has(assetId));
    if (reuseExisting) {
        // 未引用的原图层先隐藏保留，用户可随时恢复；不删除手动内容。
        for (const element of sourceElements) {
            if (usedExisting.has(element.id)) continue;
            const clone = deepCopy(element);
            clone.visible = false;
            visualElements.push(clone);
        }
    } else if (options.archiveUnused !== false) {
        const groupId = uid('ai_archive');
        for (const assetId of unused) {
            const asset = context.assets.find(item => item.assetId === assetId);
            const dataUrl = state.assets[assetId];
            if (!asset || !dataUrl) continue;
            const el = buildElement('image', 12, 12);
            const width = Math.min(cw * 0.16, 220);
            el.w = width;
            el.h = width / Math.max(0.1, asset.aspectRatio);
            el.image = { assetId, originalAssetId: assetId, crop: null };
            el.visible = false;
            el.groupId = groupId;
            el.name = `原素材 · ${asset.layerName}`.slice(0, 60);
            meta.set(el.id, { assetId, archive: true });
            visualElements.push(el);
        }
    }

    visualElements.forEach((el, index) => { el.zIndex = index + 1; });
    return {
        elements: visualElements,
        warnings: [...new Set(warnings)],
        meta,
        stats: {
            usedAssetIds: [...used],
            unusedAssetIds: unused,
            stackScales,
            textLayers: visualElements.filter(el => el.type === 'text').length,
            contrastFixes: counters.contrast
        }
    };
}
