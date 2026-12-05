export interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

const NAMED_COLORS: Record<string, string> = {
  black: "#000000",
  white: "#ffffff",
  red: "#ff0000",
  green: "#008000",
  blue: "#0000ff",
  gray: "#808080",
  grey: "#808080",
  silver: "#c0c0c0",
  orange: "#ffa500",
  purple: "#800080",
  navy: "#000080",
  teal: "#008080",
  yellow: "#ffff00",
  transparent: "#00000000",
};

const clampByte = (value: number): number => Math.min(255, Math.max(0, Math.round(value)));

const hslToRgb = (h: number, s: number, l: number): [number, number, number] => {
  const hue = ((h % 360) + 360) % 360;
  const saturation = Math.min(1, Math.max(0, s));
  const lightness = Math.min(1, Math.max(0, l));
  const c = (1 - Math.abs(2 * lightness - 1)) * saturation;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = lightness - c / 2;
  let rgb: [number, number, number];
  if (hue < 60) rgb = [c, x, 0];
  else if (hue < 120) rgb = [x, c, 0];
  else if (hue < 180) rgb = [0, c, x];
  else if (hue < 240) rgb = [0, x, c];
  else if (hue < 300) rgb = [x, 0, c];
  else rgb = [c, 0, x];
  return [rgb[0] + m, rgb[1] + m, rgb[2] + m].map((channel) =>
    clampByte(channel * 255),
  ) as [number, number, number];
};

/**
 * Parses the CSS color subset that design models realistically emit:
 * #rgb/#rgba/#rrggbb/#rrggbbaa, rgb()/rgba(), hsl()/hsla(), a few named colors.
 */
export const parseColor = (input: string): Rgba | null => {
  if (typeof input !== "string") return null;
  let value = input.trim().toLowerCase();
  if (!value) return null;
  if (NAMED_COLORS[value]) value = NAMED_COLORS[value]!;

  if (value.startsWith("#")) {
    const hex = value.slice(1);
    if (/^[0-9a-f]{3,4}$/.test(hex)) {
      const r = parseInt(hex[0]! + hex[0]!, 16);
      const g = parseInt(hex[1]! + hex[1]!, 16);
      const b = parseInt(hex[2]! + hex[2]!, 16);
      const a = hex[3] ? parseInt(hex[3]! + hex[3]!, 16) / 255 : 1;
      return { r, g, b, a };
    }
    if (/^[0-9a-f]{6}$/.test(hex) || /^[0-9a-f]{8}$/.test(hex)) {
      const r = parseInt(hex.slice(0, 2), 16);
      const g = parseInt(hex.slice(2, 4), 16);
      const b = parseInt(hex.slice(4, 6), 16);
      const a = hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1;
      return { r, g, b, a };
    }
    return null;
  }

  const match = /^(rgba?|hsla?)\(([^)]+)\)$/.exec(value);
  if (!match) return null;
  const fn = match[1]!;
  const raw = match[2]!;
  const parts = raw
    .replace(/\//g, " ")
    .split(/[\s,]+/)
    .filter(Boolean);
  if (parts.length < 3) return null;

  if (fn.startsWith("rgb")) {
    const channel = (part: string): number => {
      if (part.endsWith("%")) return (parseFloat(part) / 100) * 255;
      return parseFloat(part);
    };
    const r = channel(parts[0]!);
    const g = channel(parts[1]!);
    const b = channel(parts[2]!);
    if ([r, g, b].some((channelValue) => !Number.isFinite(channelValue))) return null;
    let a = 1;
    if (parts[3] !== undefined) {
      a = parts[3].endsWith("%") ? parseFloat(parts[3]) / 100 : parseFloat(parts[3]);
      if (!Number.isFinite(a)) return null;
    }
    return { r: clampByte(r), g: clampByte(g), b: clampByte(b), a: Math.min(1, Math.max(0, a)) };
  }

  const h = parseFloat(parts[0]!);
  const s = parseFloat(parts[1]!) / 100;
  const l = parseFloat(parts[2]!) / 100;
  if ([h, s, l].some((component) => !Number.isFinite(component))) return null;
  let a = 1;
  if (parts[3] !== undefined) {
    a = parts[3].endsWith("%") ? parseFloat(parts[3]) / 100 : parseFloat(parts[3]);
    if (!Number.isFinite(a)) return null;
  }
  const [r, g, b] = hslToRgb(h, s, l);
  return { r, g, b, a: Math.min(1, Math.max(0, a)) };
};

export const isColor = (input: unknown): input is string =>
  typeof input === "string" && parseColor(input) !== null;

const toLinear = (channel: number): number => {
  const normalized = channel / 255;
  return normalized <= 0.04045
    ? normalized / 12.92
    : ((normalized + 0.055) / 1.055) ** 2.4;
};

/** WCAG relative luminance, 0..1. */
export const relativeLuminance = (color: string | Rgba | null): number => {
  const rgba = typeof color === "string" ? parseColor(color) : color;
  if (!rgba) return 0;
  const r = toLinear(rgba.r);
  const g = toLinear(rgba.g);
  const b = toLinear(rgba.b);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

export const contrastRatio = (a: string | Rgba, b: string | Rgba): number => {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const lighter = Math.max(la, lb);
  const darker = Math.min(la, lb);
  return (lighter + 0.05) / (darker + 0.05);
};

export const averageLuminance = (colors: Array<string | Rgba>): number => {
  if (!colors.length) return 0;
  return colors.reduce((total, color) => total + relativeLuminance(color), 0) / colors.length;
};

export const withAlpha = (color: string, alpha: number): string => {
  const rgba = parseColor(color);
  if (!rgba) return color;
  const a = Math.min(1, Math.max(0, alpha * rgba.a));
  return `rgba(${rgba.r}, ${rgba.g}, ${rgba.b}, ${Number(a.toFixed(3))})`;
};

export const toHex = (color: string): string => {
  const rgba = parseColor(color);
  if (!rgba) return "#000000";
  const channel = (value: number): string => value.toString(16).padStart(2, "0");
  return `#${channel(rgba.r)}${channel(rgba.g)}${channel(rgba.b)}`;
};

/** Picks a readable text color when the model's choice is unusable. */
export const bestTextColor = (background: number, preferred: string): string => {
  const preferredLuminance = relativeLuminance(preferred);
  const ratio =
    (Math.max(preferredLuminance, background) + 0.05) /
    (Math.min(preferredLuminance, background) + 0.05);
  if (ratio >= 3) return preferred;
  return background > 0.5 ? "#111111" : "#ffffff";
};
