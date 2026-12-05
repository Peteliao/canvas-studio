import { createProviderConfig, getPreset, type ProviderConfig } from "./providers";

const STORAGE_KEY = "canvas-studio.ai.settings.v1";

export interface AiSettings {
  config: ProviderConfig;
  rememberKey: boolean;
  visionThumbnails: boolean;
}

export const defaultAiSettings = (): AiSettings => ({
  config: createProviderConfig("deepseek"),
  rememberKey: false,
  visionThumbnails: true,
});

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const readLocal = (): string | null => {
  try {
    if (typeof localStorage === "undefined") return null;
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
};

export const loadAiSettings = (): AiSettings => {
  const fallback = defaultAiSettings();
  const raw = readLocal();
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!isRecord(parsed) || !isRecord(parsed.config)) return fallback;
    const presetId =
      typeof parsed.config.presetId === "string"
        ? getPreset(parsed.config.presetId).id
        : fallback.config.presetId;
    const base = createProviderConfig(presetId);
    const config = parsed.config;
    return {
      config: {
        ...base,
        baseUrl: typeof config.baseUrl === "string" && config.baseUrl ? config.baseUrl : base.baseUrl,
        apiKey: typeof config.apiKey === "string" ? config.apiKey : "",
        model: typeof config.model === "string" && config.model ? config.model : base.model,
        vision: config.vision === true,
        maxOutputTokens:
          typeof config.maxOutputTokens === "number"
            ? Math.max(256, Math.min(32_000, Math.round(config.maxOutputTokens)))
            : base.maxOutputTokens,
        temperature:
          typeof config.temperature === "number"
            ? Math.max(0, Math.min(2, config.temperature))
            : base.temperature,
        apiKeyHeader:
          config.apiKeyHeader === "api-key" ||
          config.apiKeyHeader === "x-api-key" ||
          config.apiKeyHeader === "x-goog-api-key" ||
          config.apiKeyHeader === "none"
            ? config.apiKeyHeader
            : base.apiKeyHeader,
        extraBody: isRecord(config.extraBody) ? config.extraBody : undefined,
        extraHeaders: isRecord(config.extraHeaders)
          ? Object.fromEntries(
              Object.entries(config.extraHeaders).filter(
                (entry): entry is [string, string] => typeof entry[1] === "string",
              ),
            )
          : undefined,
        timeoutMs:
          typeof config.timeoutMs === "number"
            ? Math.max(5000, Math.min(300_000, Math.round(config.timeoutMs)))
            : base.timeoutMs,
        jsonMode:
          config.jsonMode === "json_object" ||
          config.jsonMode === "json_schema" ||
          config.jsonMode === "none"
            ? config.jsonMode
            : "auto",
        protocol:
          config.protocol === "anthropic" || config.protocol === "gemini"
            ? config.protocol
            : base.protocol,
      },
      rememberKey: parsed.rememberKey === true,
      visionThumbnails: parsed.visionThumbnails !== false,
    };
  } catch {
    return fallback;
  }
};

export const saveAiSettings = (settings: AiSettings): void => {
  try {
    if (typeof localStorage === "undefined") return;
    const config = { ...settings.config };
    if (!settings.rememberKey) config.apiKey = "";
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        config,
        rememberKey: settings.rememberKey,
        visionThumbnails: settings.visionThumbnails,
      }),
    );
  } catch {
    // Quota or privacy mode: settings simply won't persist.
  }
};

export const clearAiSettings = (): void => {
  try {
    if (typeof localStorage !== "undefined") localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore.
  }
};

export const maskKey = (key: string): string => {
  const trimmed = key.trim();
  if (!trimmed) return "未填写";
  if (trimmed.length <= 8) return "********";
  return `${trimmed.slice(0, 4)}…${trimmed.slice(-4)}`;
};

export const redactConfig = (config: ProviderConfig): ProviderConfig => {
  let extraHeaders: Record<string, string> | undefined;
  if (config.extraHeaders) {
    extraHeaders = {};
    for (const [key, value] of Object.entries(config.extraHeaders)) {
      extraHeaders[key] = /authorization|key|token/i.test(key) ? "[REDACTED]" : value;
    }
  }
  return {
    ...config,
    apiKey: config.apiKey ? "[REDACTED]" : "",
    extraHeaders,
  };
};
