const NUMBER = { type: "number" } as const;

const boxPercent = {
  type: "object",
  additionalProperties: false,
  required: ["x", "y", "w", "h"],
  properties: {
    x: { type: "number", minimum: 0, maximum: 1 },
    y: { type: "number", minimum: 0, maximum: 1 },
    w: { type: "number", minimum: 0.02, maximum: 1 },
    h: { type: "number", minimum: 0.02, maximum: 1 },
  },
} as const;

const stackItem = {
  type: "object",
  additionalProperties: false,
  required: ["role", "text", "fontFamily", "fontWeight", "fontSizeRatio", "lineHeight", "color"],
  properties: {
    elementId: { type: "string" },
    role: { type: "string", enum: ["headline", "subhead", "body", "tag", "cta"] },
    text: { type: "string", minLength: 1, maxLength: 500 },
    fontFamily: { type: "string" },
    fontWeight: { type: "integer", minimum: 100, maximum: 900 },
    fontSizeRatio: { type: "number", minimum: 0.012, maximum: 0.18 },
    lineHeight: { type: "number", minimum: 0.85, maximum: 2.4 },
    letterSpacing: { type: "number", minimum: -4, maximum: 24 },
    color: { type: "string" },
    shadow: { type: "boolean" },
    pillBackground: {
      type: "object",
      additionalProperties: false,
      required: ["fill", "paddingX", "paddingY", "radius"],
      properties: {
        fill: { type: "string" },
        paddingX: { type: "number", minimum: 0, maximum: 48 },
        paddingY: { type: "number", minimum: 0, maximum: 48 },
        radius: { type: "number", minimum: 0, maximum: 200 },
      },
    },
  },
} as const;

const textStack = {
  type: "object",
  additionalProperties: false,
  required: ["id", "anchorPercent", "align", "gapPx", "items"],
  properties: {
    id: { type: "string" },
    anchorPercent: {
      type: "object",
      additionalProperties: false,
      required: ["x", "y", "maxWidthPercent"],
      properties: {
        x: { type: "number", minimum: 0, maximum: 1 },
        y: { type: "number", minimum: 0, maximum: 1 },
        maxWidthPercent: { type: "number", minimum: 0.05, maximum: 1 },
      },
    },
    align: { type: "string", enum: ["left", "center", "right"] },
    verticalAlign: { type: "string", enum: ["top", "middle", "bottom"] },
    gapPx: { type: "number", minimum: 0, maximum: 160 },
    cardBackground: {
      type: "object",
      additionalProperties: false,
      required: ["fill", "paddingPx", "radiusPx"],
      properties: {
        fill: { type: "string" },
        paddingPx: { type: "number", minimum: 0, maximum: 120 },
        radiusPx: { type: "number", minimum: 0, maximum: 200 },
        opacity: { type: "number", minimum: 0, maximum: 1 },
      },
    },
    items: { type: "array", minItems: 1, maxItems: 10, items: stackItem },
  },
} as const;

const visualLayer = {
  type: "object",
  additionalProperties: false,
  required: ["kind", "boxPercent"],
  properties: {
    elementId: { type: "string" },
    kind: { type: "string", enum: ["place_asset", "shape_decor"] },
    assetId: { type: "string" },
    boxPercent,
    fit: { type: "string", enum: ["cover", "contain"] },
    borderRadius: { type: "number", minimum: 0, maximum: 400 },
    opacity: { type: "number", minimum: 0, maximum: 1 },
    zRole: { type: "string", enum: ["background", "hero", "badge"] },
    shape: { type: "string", enum: ["rect", "circle", "line"] },
    fill: { type: "string" },
    blurOrGradientScrim: { type: "boolean" },
  },
} as const;

export const BLUEPRINT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["theme", "visualLayers", "textStacks"],
  properties: {
    theme: {
      type: "object",
      additionalProperties: false,
      required: ["background", "palette"],
      properties: {
        background: {
          type: "object",
          additionalProperties: false,
          required: ["type", "colors"],
          properties: {
            type: { type: "string", enum: ["solid", "gradient"] },
            colors: {
              type: "array",
              minItems: 1,
              maxItems: 3,
              items: { type: "string" },
            },
            angle: NUMBER,
          },
        },
        palette: {
          type: "object",
          additionalProperties: false,
          required: ["primary", "textMain", "textMuted", "accent"],
          properties: {
            primary: { type: "string" },
            textMain: { type: "string" },
            textMuted: { type: "string" },
            accent: { type: "string" },
          },
        },
      },
    },
    visualLayers: {
      type: "array",
      minItems: 0,
      maxItems: 10,
      items: visualLayer,
    },
    textStacks: {
      type: "array",
      minItems: 1,
      maxItems: 6,
      items: textStack,
    },
  },
} as const;

export const DESIGN_RESPONSE_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["designs"],
  properties: {
    designs: {
      type: "array",
      minItems: 1,
      maxItems: 3,
      items: BLUEPRINT_SCHEMA,
    },
  },
} as const;

const patchAction = {
  type: "object",
  required: ["op"],
  properties: {
    op: {
      type: "string",
      enum: [
        "update_text",
        "update_style",
        "move_layer",
        "hide_layer",
        "delete_layer",
        "swap_asset",
        "re_layout",
      ],
    },
    layerId: { type: "string" },
    text: { type: "string", maxLength: 500 },
    patch: {
      type: "object",
      properties: {
        fontFamily: { type: "string" },
        fontWeight: { type: "integer", minimum: 100, maximum: 900 },
        fontSize: { type: "number", minimum: 8, maximum: 400 },
        lineHeight: { type: "number", minimum: 0.85, maximum: 2.4 },
        letterSpacing: { type: "number", minimum: -4, maximum: 24 },
        color: { type: "string" },
        align: { type: "string", enum: ["left", "center", "right"] },
        shadow: { type: "boolean" },
      },
    },
    xPercent: { type: "number", minimum: 0, maximum: 1 },
    yPercent: { type: "number", minimum: 0, maximum: 1 },
    hidden: { type: "boolean" },
    assetId: { type: "string" },
    stackId: { type: "string" },
    anchorPercent: {
      type: "object",
      properties: {
        x: NUMBER,
        y: NUMBER,
        maxWidthPercent: NUMBER,
      },
    },
    align: { type: "string", enum: ["left", "center", "right"] },
    verticalAlign: { type: "string", enum: ["top", "middle", "bottom"] },
    gapPx: { type: "number", minimum: 0, maximum: 160 },
  },
} as const;

export const PATCH_RESPONSE_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["actions"],
  properties: {
    actions: {
      type: "array",
      minItems: 1,
      maxItems: 12,
      items: patchAction,
    },
    summary: { type: "string", maxLength: 300 },
  },
} as const;
