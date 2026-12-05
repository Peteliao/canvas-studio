export interface BoxPercent {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type StackRole = "headline" | "subhead" | "body" | "tag" | "cta";

export interface PillStyle {
  fill: string;
  paddingX: number;
  paddingY: number;
  radius: number;
}

export interface CardStyle {
  fill: string;
  paddingPx: number;
  radiusPx: number;
  opacity?: number;
}

export interface StackItemBlueprint {
  role: StackRole;
  /** Existing Canvas Studio text layer to adjust. Preferred when textLayers are present. */
  elementId?: string;
  text: string;
  fontFamily: string;
  fontWeight: number;
  /** Font size relative to the canvas short edge. 0.065 ≈ 65 px on a 1000 px edge. */
  fontSizeRatio: number;
  lineHeight: number;
  letterSpacing?: number;
  color: string;
  pillBackground?: PillStyle;
  shadow?: boolean;
}

export interface TextStackBlueprint {
  id: string;
  anchorPercent: { x: number; y: number; maxWidthPercent: number };
  align: "left" | "center" | "right";
  verticalAlign?: "top" | "middle" | "bottom";
  gapPx: number;
  cardBackground?: CardStyle;
  items: StackItemBlueprint[];
}

export interface PlaceAssetBlueprint {
  kind: "place_asset";
  /** Existing Canvas Studio image layer to move/resize/crop. */
  elementId?: string;
  assetId: string;
  boxPercent: BoxPercent;
  fit: "cover" | "contain";
  borderRadius?: number;
  opacity?: number;
  zRole: "background" | "hero" | "badge";
}

export interface ShapeDecorBlueprint {
  kind: "shape_decor";
  shape: "rect" | "circle" | "line";
  boxPercent: BoxPercent;
  fill: string;
  opacity?: number;
  blurOrGradientScrim?: boolean;
}

export type VisualLayerBlueprint = PlaceAssetBlueprint | ShapeDecorBlueprint;

export interface ThemeBlueprint {
  background: {
    type: "solid" | "gradient";
    colors: string[];
    angle?: number;
  };
  palette: {
    primary: string;
    textMain: string;
    textMuted: string;
    accent: string;
  };
}

export interface AiDesignBlueprint {
  theme: ThemeBlueprint;
  visualLayers: VisualLayerBlueprint[];
  textStacks: TextStackBlueprint[];
}

export interface ContextAsset {
  assetId: string;
  /** Existing image element that owns this asset, if any. */
  elementId?: string;
  layerName: string;
  kind: "image" | "vector" | "group";
  width: number;
  height: number;
  aspectRatio: number;
  dominantColors: string[];
  avgBrightness?: number;
  isLocked?: boolean;
  roleHint?: string;
  /** 256 px JPEG data URL used only for vision-capable models. */
  thumbnailDataUrl?: string;
}

export interface ContextTextLayer {
  elementId: string;
  text: string;
  layerName: string;
  box: { x: number; y: number; width: number; height: number };
  fontFamily: string;
  fontSize: number;
  fontWeight: number;
  color: string;
  align: "left" | "center" | "right" | "justify";
  roleHint?: string;
}

export interface DesignContext {
  canvas: {
    width: number;
    height: number;
    safeMarginPx: number;
  };
  availableFonts: string[];
  assets: ContextAsset[];
  /** Existing text layers. AI should move/restyle these instead of inventing new copy. */
  textLayers?: ContextTextLayer[];
  /** True when the current operation must adjust existing layers. */
  reuseExisting?: boolean;
  userCopy: string;
  stylePrompt?: string;
  brandName?: string;
  brandColors?: string[];
  locale?: string;
}

export interface DesignEnvelope {
  designs: AiDesignBlueprint[];
  warnings: string[];
}

export interface DesignRequestOptions {
  variantCount?: number;
  signal?: AbortSignal;
  extraInstruction?: string;
  /** Second pass: send the render back to a vision model for QA patches. */
  selfReview?: boolean;
}

export type PatchAction =
  | { op: "update_text"; layerId: string; text: string }
  | {
      op: "update_style";
      layerId: string;
      patch: {
        fontFamily?: string;
        fontWeight?: number;
        fontSize?: number;
        lineHeight?: number;
        letterSpacing?: number;
        color?: string;
        align?: "left" | "center" | "right";
        shadow?: boolean;
      };
    }
  | { op: "move_layer"; layerId: string; xPercent?: number; yPercent?: number }
  | { op: "hide_layer"; layerId: string; hidden: boolean }
  | { op: "delete_layer"; layerId: string }
  | { op: "swap_asset"; layerId: string; assetId: string }
  | {
      op: "re_layout";
      stackId: string;
      anchorPercent?: { x: number; y: number; maxWidthPercent: number };
      align?: "left" | "center" | "right";
      verticalAlign?: "top" | "middle" | "bottom";
      gapPx?: number;
    };

export interface PatchEnvelope {
  actions: PatchAction[];
  summary?: string;
}

export interface LayerSummary {
  layerId: string;
  type: string;
  name: string;
  role?: StackRole;
  stackId?: string;
  text?: string;
  fontFamily?: string;
  fontSize?: number;
  fontWeight?: number;
  color?: string;
  box?: { x: number; y: number; width: number; height: number };
}

export interface TextMeasurement {
  lines: string[];
  width: number;
  height: number;
  lineWidths: number[];
  lineHeightPx: number;
}

export interface TextStyleInput {
  fontFamily: string;
  fontWeight: number;
  fontSizePx: number;
  lineHeight: number;
  letterSpacing: number;
}

export interface TextMeasurer {
  measure(text: string, style: TextStyleInput, maxWidthPx: number): TextMeasurement;
  clearCache?(): void;
}

export interface GeneratedLayerMeta {
  stackId?: string;
  itemIndex?: number;
  role?: string;
  assetId?: string;
  archive?: boolean;
}