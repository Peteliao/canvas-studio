import { isColor } from "./color";
import { clamp, round, truncate } from "./util";
import type {
  AiDesignBlueprint,
  BoxPercent,
  CardStyle,
  DesignContext,
  DesignEnvelope,
  PatchAction,
  PatchEnvelope,
  PillStyle,
  ShapeDecorBlueprint,
  StackItemBlueprint,
  StackRole,
  TextStackBlueprint,
  ThemeBlueprint,
  VisualLayerBlueprint,
} from "./types";

export class BlueprintValidationError extends Error {
  readonly issues: string[];

  constructor(message: string, issues: string[] = []) {
    super(issues.length ? `${message}：${issues.slice(0, 5).join("；")}` : message);
    this.name = "BlueprintValidationError";
    this.issues = issues;
  }
}

type JsonRecord = Record<string, unknown>;

const isRecord = (value: unknown): value is JsonRecord =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const asNumber = (value: unknown, fallback: number): number =>
  typeof value === "number" && Number.isFinite(value) ? value : fallback;

const asString = (value: unknown, fallback = ""): string =>
  typeof value === "string" ? value : fallback;

const asBoolean = (value: unknown, fallback = false): boolean =>
  typeof value === "boolean" ? value : fallback;

const percent = (value: unknown, fallback: number, min = 0, max = 1): number => {
  let parsed = asNumber(value, fallback);
  if (parsed > 1.5 && parsed <= 100) parsed /= 100;
  return round(clamp(parsed, min, max), 4);
};

const sanitizeText = (value: unknown, maxLength: number, warnings: string[], path: string): string => {
  if (typeof value !== "string") return "";
  let text = value.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "");
  text = text.trim();
  if (text.length > maxLength) {
    warnings.push(`${path} 超过 ${maxLength} 字，已截断`);
    text = truncate(text, maxLength);
  }
  return text;
};

const safeColor = (value: unknown, fallback: string): string => {
  if (typeof value !== "string") return fallback;
  const trimmed = value.trim();
  return isColor(trimmed) ? trimmed : fallback;
};

const safeOpacity = (value: unknown, fallback: number): number =>
  round(clamp(asNumber(value, fallback), 0, 1), 3);

const safeNumber = (value: unknown, fallback: number, min: number, max: number): number =>
  round(clamp(asNumber(value, fallback), min, max), 2);

const safeRatio = (value: unknown, fallback: number, min: number, max: number): number =>
  round(clamp(asNumber(value, fallback), min, max), 4);

const ROLES: StackRole[] = ["headline", "subhead", "body", "tag", "cta"];
const ALIGNMENTS = ["left", "center", "right"] as const;
const VERTICAL_ALIGNMENTS = ["top", "middle", "bottom"] as const;
const Z_ROLES = ["background", "hero", "badge"] as const;

const normalizeFont = (
  value: unknown,
  context: DesignContext,
  warnings: string[],
  path: string,
): string => {
  const requested = asString(value).trim();
  const fonts = context.availableFonts.filter(Boolean);
  if (!fonts.length) return requested || "sans-serif";
  if (requested) {
    const exact = fonts.find((font) => font === requested);
    const loose = fonts.find((font) => font.toLowerCase() === requested.toLowerCase());
    const found = exact ?? loose;
    if (found) return found;
    warnings.push(`${path} 字体「${requested}」不在可用列表，已回退`);
  }
  return fonts.includes("思源黑体") ? "思源黑体" : fonts[0]!;
};

const normalizeBox = (value: unknown, fallback: BoxPercent): BoxPercent => {
  const box = isRecord(value) ? value : {};
  return {
    x: percent(box.x, fallback.x),
    y: percent(box.y, fallback.y),
    w: percent(box.w, fallback.w, 0.02, 1),
    h: percent(box.h, fallback.h, 0.02, 1),
  };
};

const normalizeTheme = (raw: unknown, context: DesignContext, warnings: string[]): ThemeBlueprint => {
  const theme = isRecord(raw) ? raw : {};
  const background = isRecord(theme.background) ? theme.background : {};
  const palette = isRecord(theme.palette) ? theme.palette : {};
  const brand = context.brandColors?.filter((color) => isColor(color)) ?? [];
  const type = background.type === "gradient" ? "gradient" : "solid";
  const rawColors = Array.isArray(background.colors)
    ? background.colors.filter((color): color is string => typeof color === "string" && isColor(color))
    : [];
  if (!rawColors.length) warnings.push("theme.background.colors 为空或不合法，已使用默认背景");
  const colors = rawColors.length
    ? rawColors.slice(0, 3).map((color) => safeColor(color, "#ffffff"))
    : ["#f8fafc"];
  if (type === "gradient" && colors.length === 1) colors.push(colors[0]!);

  const fallbackMain = "#111827";
  const fallbackPrimary = brand[0] ?? "#111827";
  const fallbackAccent = brand[1] ?? "#f97316";

  return {
    background: {
      type,
      colors,
      angle: safeNumber(background.angle, 90, 0, 360),
    },
    palette: {
      primary: safeColor(palette.primary, fallbackPrimary),
      textMain: safeColor(palette.textMain, fallbackMain),
      textMuted: safeColor(palette.textMuted, "#6b7280"),
      accent: safeColor(palette.accent, fallbackAccent),
    },
  };
};

const normalizePill = (raw: unknown): PillStyle | undefined => {
  if (!isRecord(raw)) return undefined;
  return {
    fill: safeColor(raw.fill, "rgba(0,0,0,0.72)"),
    paddingX: safeNumber(raw.paddingX, 18, 0, 48),
    paddingY: safeNumber(raw.paddingY, 10, 0, 48),
    radius: safeNumber(raw.radius, 999, 0, 400),
  };
};

const normalizeCard = (raw: unknown): CardStyle | undefined => {
  if (!isRecord(raw)) return undefined;
  return {
    fill: safeColor(raw.fill, "rgba(0,0,0,0.55)"),
    paddingPx: safeNumber(raw.paddingPx, 28, 0, 120),
    radiusPx: safeNumber(raw.radiusPx, 16, 0, 200),
    opacity: safeOpacity(raw.opacity, 1),
  };
};

const normalizeItem = (
  raw: unknown,
  index: number,
  context: DesignContext,
  palette: ThemeBlueprint["palette"],
  warnings: string[],
  stackPath: string,
): StackItemBlueprint | null => {
  const item = isRecord(raw) ? raw : {};
  const path = `${stackPath}.items[${index}]`;
  const elementId = asString(item.elementId).trim();
  const existing = elementId
    ? context.textLayers?.find(layer => layer.elementId === elementId)
    : undefined;
  if (elementId && !existing) {
    warnings.push(`${path} 引用了不存在的文字图层「${elementId}」，已忽略`);
    return null;
  }
  if (!elementId && context.reuseExisting && (context.textLayers?.length || 0) > 0) {
    warnings.push(`${path} 未引用现有文字图层，已忽略，避免凭空新增文案`);
    return null;
  }
  const role = ROLES.includes(item.role as StackRole) ? (item.role as StackRole) : "body";
  const text = existing
    ? existing.text
    : sanitizeText(item.text, 500, warnings, `${path}.text`);
  if (!text) {
    warnings.push(`${path} 文案为空，已忽略`);
    return null;
  }
  const defaultColor = existing?.color
    ?? (role === "cta" ? "#ffffff" : role === "body" ? palette.textMuted : palette.textMain);
  const fontFamily = normalizeFont(
    existing?.fontFamily ?? item.fontFamily,
    context,
    warnings,
    `${path}.fontFamily`,
  );
  const fontWeightRaw = asNumber(item.fontWeight, existing?.fontWeight ?? (role === "headline" ? 700 : 400));
  const fontWeight = Math.round(clamp(fontWeightRaw, 100, 900) / 100) * 100;
  const shortEdge = Math.max(1, Math.min(context.canvas.width, context.canvas.height));
  const existingRatio = existing ? existing.fontSize / shortEdge : undefined;
  const fontSizeRatio =
    role === "headline"
      ? safeRatio(item.fontSizeRatio, existingRatio ?? 0.075, 0.012, 0.18)
      : role === "subhead"
        ? safeRatio(item.fontSizeRatio, existingRatio ?? 0.04, 0.012, 0.18)
        : role === "cta"
          ? safeRatio(item.fontSizeRatio, existingRatio ?? 0.032, 0.012, 0.18)
          : role === "tag"
            ? safeRatio(item.fontSizeRatio, existingRatio ?? 0.022, 0.012, 0.18)
            : safeRatio(item.fontSizeRatio, existingRatio ?? 0.028, 0.012, 0.18);

  return {
    elementId: existing?.elementId,
    role,
    text,
    fontFamily,
    fontWeight,
    fontSizeRatio,
    lineHeight: safeNumber(item.lineHeight, role === "headline" ? 1.15 : 1.5, 0.85, 2.4),
    letterSpacing: safeNumber(item.letterSpacing, 0, -4, 24),
    color: safeColor(item.color, defaultColor),
    pillBackground: normalizePill(item.pillBackground),
    shadow: asBoolean(item.shadow, false),
  };
};

const normalizeStack = (
  raw: unknown,
  index: number,
  context: DesignContext,
  palette: ThemeBlueprint["palette"],
  warnings: string[],
  usedIds: Set<string>,
): TextStackBlueprint | null => {
  if (!isRecord(raw)) return null;
  const path = `textStacks[${index}]`;
  const anchor = isRecord(raw.anchorPercent) ? raw.anchorPercent : {};
  let id = asString(raw.id, `stack_${index + 1}`)
    .replace(/[^\w-]/g, "_")
    .slice(0, 40);
  if (!id) id = `stack_${index + 1}`;
  if (usedIds.has(id)) id = `${id}_${index + 1}`;
  usedIds.add(id);

  const itemsRaw = Array.isArray(raw.items) ? raw.items : [];
  const items = itemsRaw
    .slice(0, 10)
    .map((item, itemIndex) => normalizeItem(item, itemIndex, context, palette, warnings, path))
    .filter((item): item is StackItemBlueprint => item !== null);
  if (!items.length) {
    warnings.push(`${path} 没有有效文案，已忽略`);
    return null;
  }

  return {
    id,
    anchorPercent: {
      x: percent(anchor.x, 0.08),
      y: percent(anchor.y, 0.5),
      maxWidthPercent: percent(anchor.maxWidthPercent, 0.84, 0.05, 1),
    },
    align: ALIGNMENTS.includes(raw.align as (typeof ALIGNMENTS)[number])
      ? (raw.align as TextStackBlueprint["align"])
      : "left",
    verticalAlign: VERTICAL_ALIGNMENTS.includes(raw.verticalAlign as (typeof VERTICAL_ALIGNMENTS)[number])
      ? (raw.verticalAlign as TextStackBlueprint["verticalAlign"])
      : "top",
    gapPx: safeNumber(raw.gapPx, 18, 0, 160),
    cardBackground: normalizeCard(raw.cardBackground),
    items,
  };
};

const normalizeVisual = (
  raw: unknown,
  index: number,
  context: DesignContext,
  palette: ThemeBlueprint["palette"],
  warnings: string[],
): VisualLayerBlueprint | null => {
  if (!isRecord(raw)) return null;
  const path = `visualLayers[${index}]`;
  const kind = raw.kind === "shape_decor" ? "shape_decor" : "place_asset";
  const boxPercent = normalizeBox(raw.boxPercent, { x: 0, y: 0, w: 1, h: 1 });
  const opacity = safeOpacity(raw.opacity, 1);

  if (kind === "shape_decor") {
    const shape =
      raw.shape === "circle" || raw.shape === "line" ? raw.shape : "rect";
    const decor: ShapeDecorBlueprint = {
      kind: "shape_decor",
      shape,
      boxPercent,
      fill: safeColor(raw.fill, palette.accent),
      opacity,
      blurOrGradientScrim: asBoolean(raw.blurOrGradientScrim, false),
    };
    return decor;
  }

  const elementId = asString(raw.elementId).trim();
  const existing = elementId
    ? context.assets.find(asset => asset.elementId === elementId)
    : undefined;
  if (elementId && !existing) {
    warnings.push(`${path} 引用了不存在的图片图层「${elementId}」，已移除`);
    return null;
  }
  let assetId = asString(raw.assetId).trim() || existing?.assetId || "";
  if (existing) {
    if (assetId && assetId !== existing.assetId) {
      warnings.push(`${path} 的 assetId 与现有图层不一致，已按现有图层修正`);
    }
    assetId = existing.assetId;
  }
  if (!assetId || !context.assets.some((asset) => asset.assetId === assetId)) {
    warnings.push(`${path} 引用了不存在的素材「${assetId || "空"}」，已移除`);
    return null;
  }
  const zRole = Z_ROLES.includes(raw.zRole as (typeof Z_ROLES)[number])
    ? (raw.zRole as (typeof Z_ROLES)[number])
    : "hero";
  const placement: VisualLayerBlueprint = {
    kind: "place_asset",
    elementId: existing?.elementId,
    assetId,
    boxPercent,
    fit: raw.fit === "contain" ? "contain" : "cover",
    borderRadius: safeNumber(raw.borderRadius, 0, 0, 400),
    opacity,
    zRole,
  };
  return placement;
};

export const normalizeBlueprint = (
  raw: unknown,
  context: DesignContext,
): { blueprint: AiDesignBlueprint; warnings: string[] } => {
  const warnings: string[] = [];
  if (!isRecord(raw)) {
    throw new BlueprintValidationError("设计蓝图不是对象");
  }
  const theme = normalizeTheme(raw.theme, context, warnings);

  const visualRaw = Array.isArray(raw.visualLayers) ? raw.visualLayers : [];
  const visualLayers = visualRaw
    .slice(0, 10)
    .map((layer, index) => normalizeVisual(layer, index, context, theme.palette, warnings))
    .filter((layer): layer is VisualLayerBlueprint => layer !== null);

  const stacksRaw = Array.isArray(raw.textStacks) ? raw.textStacks : [];
  if (!stacksRaw.length) {
    throw new BlueprintValidationError("设计蓝图缺少 textStacks，无法排版文字");
  }
  const usedIds = new Set<string>();
  const textStacks = stacksRaw
    .slice(0, 6)
    .map((stack, index) => normalizeStack(stack, index, context, theme.palette, warnings, usedIds))
    .filter((stack): stack is TextStackBlueprint => stack !== null);
  if (!textStacks.length) {
    throw new BlueprintValidationError("所有 textStacks 均无有效文案");
  }

  return {
    blueprint: { theme, visualLayers, textStacks },
    warnings,
  };
};

const stripCodeFence = (text: string): string => {
  let value = text.trim().replace(/^\uFEFF/, "");
  const fenced = /^```(?:json|JSON)?\s*\n?([\s\S]*?)\n?```$/m.exec(value);
  if (fenced?.[1]) value = fenced[1].trim();
  return value;
};

const scanBalancedJson = (text: string): string[] => {
  const candidates: string[] = [];
  for (let start = 0; start < text.length; start += 1) {
    const first = text[start];
    if (first !== "{" && first !== "[") continue;
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let index = start; index < text.length; index += 1) {
      const char = text[index]!;
      if (inString) {
        if (escaped) escaped = false;
        else if (char === "\\") escaped = true;
        else if (char === '"') inString = false;
        continue;
      }
      if (char === '"') inString = true;
      else if (char === "{" || char === "[") depth += 1;
      else if (char === "}" || char === "]") {
        depth -= 1;
        if (depth === 0) {
          candidates.push(text.slice(start, index + 1));
          break;
        }
      }
    }
  }
  return candidates;
};

export const extractJsonValue = (input: unknown): unknown => {
  if (typeof input !== "string") return input;
  const cleaned = stripCodeFence(input);
  try {
    return JSON.parse(cleaned);
  } catch {
    // Fall through to balanced-brace scanning.
  }
  const candidates = scanBalancedJson(cleaned);
  for (const candidate of candidates) {
    try {
      return JSON.parse(candidate);
    } catch {
      try {
        return JSON.parse(candidate.replace(/,\s*([}\]])/g, "$1"));
      } catch {
        // Try the next candidate.
      }
    }
  }
  throw new BlueprintValidationError("模型返回内容不是合法 JSON");
};

const unwrapDesigns = (value: unknown): unknown[] => {
  if (Array.isArray(value)) return value;
  if (isRecord(value)) {
    for (const key of ["designs", "variants", "blueprints"]) {
      const candidate = value[key];
      if (Array.isArray(candidate)) return candidate;
      if (isRecord(candidate)) return [candidate];
    }
    if (value.theme || value.textStacks) return [value];
  }
  return [];
};

export const parseDesignResponse = (raw: unknown, context: DesignContext): DesignEnvelope => {
  const value = typeof raw === "string" ? extractJsonValue(raw) : raw;
  const candidates = unwrapDesigns(value);
  if (!candidates.length) {
    throw new BlueprintValidationError("模型返回 JSON 中找不到 designs 数组");
  }
  const designs: AiDesignBlueprint[] = [];
  const warnings: string[] = [];
  const issues: string[] = [];
  candidates.slice(0, 3).forEach((candidate, index) => {
    try {
      const normalized = normalizeBlueprint(candidate, context);
      designs.push(normalized.blueprint);
      warnings.push(...normalized.warnings.map((warning) => `方案 ${index + 1}：${warning}`));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      issues.push(`方案 ${index + 1}：${message}`);
    }
  });
  if (!designs.length) {
    throw new BlueprintValidationError("所有设计方案均校验失败", issues);
  }
  return { designs, warnings };
};

const normalizePatchAction = (raw: unknown, index: number, warnings: string[]): PatchAction | null => {
  if (!isRecord(raw)) return null;
  const path = `actions[${index}]`;
  const layerId = asString(raw.layerId).trim();
  const stackId = asString(raw.stackId).trim();
  const op = asString(raw.op);

  switch (op) {
    case "update_text": {
      if (!layerId) return null;
      const text = sanitizeText(raw.text, 500, warnings, `${path}.text`);
      if (!text) return null;
      return { op, layerId, text };
    }
    case "update_style": {
      if (!layerId || !isRecord(raw.patch)) return null;
      const patch: Extract<PatchAction, { op: "update_style" }>["patch"] = {};
      if (typeof raw.patch.fontFamily === "string" && raw.patch.fontFamily.trim()) {
        patch.fontFamily = raw.patch.fontFamily.trim();
      }
      if (typeof raw.patch.fontWeight === "number") {
        patch.fontWeight = Math.round(clamp(raw.patch.fontWeight, 100, 900) / 100) * 100;
      }
      if (typeof raw.patch.fontSize === "number") {
        patch.fontSize = safeNumber(raw.patch.fontSize, 24, 8, 400);
      }
      if (typeof raw.patch.lineHeight === "number") {
        patch.lineHeight = safeNumber(raw.patch.lineHeight, 1.4, 0.85, 2.4);
      }
      if (typeof raw.patch.letterSpacing === "number") {
        patch.letterSpacing = safeNumber(raw.patch.letterSpacing, 0, -4, 24);
      }
      if (typeof raw.patch.color === "string" && isColor(raw.patch.color)) {
        patch.color = raw.patch.color.trim();
      }
      if (ALIGNMENTS.includes(raw.patch.align as (typeof ALIGNMENTS)[number])) {
        patch.align = raw.patch.align as "left" | "center" | "right";
      }
      if (typeof raw.patch.shadow === "boolean") patch.shadow = raw.patch.shadow;
      if (!Object.keys(patch).length) return null;
      return { op, layerId, patch };
    }
    case "move_layer": {
      if (!layerId) return null;
      const xPercent = raw.xPercent === undefined ? undefined : percent(raw.xPercent, 0);
      const yPercent = raw.yPercent === undefined ? undefined : percent(raw.yPercent, 0);
      if (xPercent === undefined && yPercent === undefined) return null;
      return { op, layerId, xPercent, yPercent };
    }
    case "hide_layer": {
      if (!layerId) return null;
      return { op, layerId, hidden: asBoolean(raw.hidden, true) };
    }
    case "delete_layer": {
      return layerId ? { op, layerId } : null;
    }
    case "swap_asset": {
      const assetId = asString(raw.assetId).trim();
      if (!layerId || !assetId) return null;
      return { op, layerId, assetId };
    }
    case "re_layout": {
      if (!stackId) return null;
      const action: PatchAction = { op, stackId };
      if (isRecord(raw.anchorPercent)) {
        action.anchorPercent = {
          x: percent(raw.anchorPercent.x, 0.08),
          y: percent(raw.anchorPercent.y, 0.5),
          maxWidthPercent: percent(raw.anchorPercent.maxWidthPercent, 0.84, 0.05, 1),
        };
      }
      if (ALIGNMENTS.includes(raw.align as (typeof ALIGNMENTS)[number])) {
        action.align = raw.align as "left" | "center" | "right";
      }
      if (VERTICAL_ALIGNMENTS.includes(raw.verticalAlign as (typeof VERTICAL_ALIGNMENTS)[number])) {
        action.verticalAlign = raw.verticalAlign as "top" | "middle" | "bottom";
      }
      if (typeof raw.gapPx === "number") action.gapPx = safeNumber(raw.gapPx, 18, 0, 160);
      return action;
    }
    default:
      warnings.push(`${path} 未知操作「${op}」，已忽略`);
      return null;
  }
};

export const parsePatchResponse = (raw: unknown): PatchEnvelope & { warnings: string[] } => {
  const value = typeof raw === "string" ? extractJsonValue(raw) : raw;
  const record = isRecord(value) ? value : {};
  const actionsRaw = Array.isArray(value)
    ? value
    : Array.isArray(record.actions)
      ? record.actions
      : Array.isArray(record.patches)
        ? record.patches
        : [];
  if (!actionsRaw.length) {
    throw new BlueprintValidationError("模型未返回任何局部修改动作");
  }
  const warnings: string[] = [];
  const actions = actionsRaw
    .slice(0, 12)
    .map((action, index) => normalizePatchAction(action, index, warnings))
    .filter((action): action is PatchAction => action !== null);
  if (!actions.length) {
    throw new BlueprintValidationError("局部修改动作均不合法");
  }
  return {
    actions,
    summary: typeof record.summary === "string" ? truncate(record.summary, 300) : undefined,
    warnings,
  };
};
