import { relativeLuminance } from "./color";
import { clamp, round } from "./util";
import type { DesignContext } from "./types";

export interface VisualInspection {
  width: number;
  height: number;
  dominantColors: string[];
  avgBrightness: number;
  thumbnailDataUrl: string;
  thumbnailMimeType: string;
}

export interface VisionOptions {
  maxEdge?: number;
  quality?: number;
}

const cache = new Map<string, VisualInspection>();

const hash = (value: string): string => {
  let h = 5381;
  for (let index = 0; index < value.length; index += 1) {
    h = ((h << 5) + h + value.charCodeAt(index)) | 0;
  }
  return `${value.length}_${(h >>> 0).toString(36)}`;
};

const loadImage = (dataUrl: string): Promise<HTMLImageElement> =>
  new Promise((resolve, reject) => {
    const image = new Image();
    const timer = setTimeout(() => reject(new Error("图片加载超时")), 10_000);
    image.onload = () => {
      clearTimeout(timer);
      resolve(image);
    };
    image.onerror = () => {
      clearTimeout(timer);
      reject(new Error("图片加载失败"));
    };
    image.src = dataUrl;
  });

const toHex = (r: number, g: number, b: number): string =>
  `#${[r, g, b].map((channel) => channel.toString(16).padStart(2, "0")).join("")}`;

const dominantFromPixels = (data: Uint8ClampedArray): string[] => {
  const buckets = new Map<number, { count: number; r: number; g: number; b: number }>();
  for (let index = 0; index < data.length; index += 16) {
    const alpha = data[index + 3] ?? 255;
    if (alpha < 32) continue;
    const r = data[index] ?? 0;
    const g = data[index + 1] ?? 0;
    const b = data[index + 2] ?? 0;
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    const existing = buckets.get(key);
    if (existing) {
      existing.count += 1;
      existing.r += r;
      existing.g += g;
      existing.b += b;
    } else {
      buckets.set(key, { count: 1, r, g, b });
    }
  }
  return [...buckets.values()]
    .sort((a, b) => b.count - a.count)
    .slice(0, 8)
    .filter((bucket, index, all) => {
      const red = Math.round(bucket.r / bucket.count);
      const green = Math.round(bucket.g / bucket.count);
      const blue = Math.round(bucket.b / bucket.count);
      return !all.slice(0, index).some((previous) => {
        const pr = Math.round(previous.r / previous.count);
        const pg = Math.round(previous.g / previous.count);
        const pb = Math.round(previous.b / previous.count);
        return Math.abs(pr - red) + Math.abs(pg - green) + Math.abs(pb - blue) < 40;
      });
    })
    .slice(0, 4)
    .map((bucket) =>
      toHex(
        Math.round(bucket.r / bucket.count),
        Math.round(bucket.g / bucket.count),
        Math.round(bucket.b / bucket.count),
      ),
    );
};

/**
 * Browser-only: downsizes an image to a vision-safe thumbnail and samples its
 * palette. Returns null in Node, for invalid images, or on canvas taint errors.
 */
export const inspectImage = async (
  dataUrl: string,
  options: VisionOptions = {},
): Promise<VisualInspection | null> => {
  if (typeof document === "undefined" || !dataUrl.startsWith("data:image/")) return null;
  const maxEdge = options.maxEdge ?? 256;
  const quality = options.quality ?? 0.72;
  const key = `${hash(dataUrl)}_${maxEdge}_${quality}`;
  const cached = cache.get(key);
  if (cached) return cached;

  try {
    const image = await loadImage(dataUrl);
    const width = image.naturalWidth || 512;
    const height = image.naturalHeight || 512;

    const analysisCanvas = document.createElement("canvas");
    analysisCanvas.width = 48;
    analysisCanvas.height = 48;
    const analysisContext = analysisCanvas.getContext("2d", { willReadFrequently: true });
    if (!analysisContext) return null;
    analysisContext.drawImage(image, 0, 0, 48, 48);
    const pixels = analysisContext.getImageData(0, 0, 48, 48).data;

    let luminanceTotal = 0;
    let samples = 0;
    for (let index = 0; index < pixels.length; index += 16) {
      const alpha = pixels[index + 3] ?? 255;
      if (alpha < 16) continue;
      luminanceTotal += relativeLuminance({
        r: pixels[index] ?? 0,
        g: pixels[index + 1] ?? 0,
        b: pixels[index + 2] ?? 0,
        a: 1,
      });
      samples += 1;
    }

    const scale = Math.min(1, maxEdge / Math.max(width, height));
    const thumbWidth = Math.max(1, Math.round(width * scale));
    const thumbHeight = Math.max(1, Math.round(height * scale));
    const thumbCanvas = document.createElement("canvas");
    thumbCanvas.width = thumbWidth;
    thumbCanvas.height = thumbHeight;
    const thumbContext = thumbCanvas.getContext("2d");
    if (!thumbContext) return null;
    thumbContext.fillStyle = "#ffffff";
    thumbContext.fillRect(0, 0, thumbWidth, thumbHeight);
    thumbContext.drawImage(image, 0, 0, thumbWidth, thumbHeight);
    const thumbnailDataUrl = thumbCanvas.toDataURL("image/jpeg", quality);

    const result: VisualInspection = {
      width,
      height,
      dominantColors: dominantFromPixels(pixels),
      avgBrightness: round(clamp(samples ? luminanceTotal / samples : 0, 0, 1), 3),
      thumbnailDataUrl,
      thumbnailMimeType: "image/jpeg",
    };
    if (cache.size > 60) {
      const oldest = cache.keys().next().value;
      if (oldest !== undefined) cache.delete(oldest);
    }
    cache.set(key, result);
    return result;
  } catch {
    return null;
  }
};

export const enrichContextWithVision = async (
  context: DesignContext,
  getDataUrl: (assetId: string) => string | undefined,
  options: VisionOptions = {},
): Promise<{ context: DesignContext; inspected: number }> => {
  let inspected = 0;
  const assets = await Promise.all(
    context.assets.map(async (asset) => {
      const dataUrl = getDataUrl(asset.assetId);
      if (!dataUrl) return asset;
      const result = await inspectImage(dataUrl, options);
      if (!result) return asset;
      inspected += 1;
      return {
        ...asset,
        thumbnailDataUrl: asset.thumbnailDataUrl ?? result.thumbnailDataUrl,
        dominantColors: asset.dominantColors.length
          ? asset.dominantColors
          : result.dominantColors,
        avgBrightness: asset.avgBrightness ?? result.avgBrightness,
      };
    }),
  );
  return { context: { ...context, assets }, inspected };
};
