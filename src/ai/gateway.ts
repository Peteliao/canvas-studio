import { truncate } from "./util";
import {
  extractJsonValue,
  parseDesignResponse,
  parsePatchResponse,
} from "./blueprint";
import {
  buildDesignSystemPrompt,
  buildDesignUserText,
  buildPatchSystemPrompt,
  buildPatchUserText,
  buildReviewSystemPrompt,
  buildReviewUserText,
  buildVisionCaption,
  selectVisionAssets,
} from "./prompts";
import {
  DESIGN_RESPONSE_SCHEMA,
  PATCH_RESPONSE_SCHEMA,
} from "./schema";
import type { ProviderConfig, JsonMode } from "./providers";
import { getPreset, validateProviderConfig } from "./providers";
import type {
  DesignContext,
  DesignEnvelope,
  LayerSummary,
  PatchEnvelope,
} from "./types";

export interface StructuredRequest {
  system: string;
  userText: string;
  images: RequestImage[];
  schemaName: string;
  schema: Record<string, unknown>;
  maxTokens?: number;
}

export interface RequestImage {
  mimeType: string;
  base64: string;
  caption: string;
}

export interface StructuredResponse {
  payload: unknown;
  rawText: string;
  usage: TokenUsage;
  finishReason?: string;
  latencyMs: number;
  warnings: string[];
}

export interface TokenUsage {
  inputTokens?: number;
  outputTokens?: number;
}

export interface GatewayOptions {
  fetchImpl?: typeof fetch;
  maxRetries?: number;
  /** Called before each network attempt, useful for progress UI. */
  onAttempt?: (attempt: number, protocol: string) => void;
}

export type AiErrorCode =
  | "config"
  | "network"
  | "timeout"
  | "aborted"
  | "auth"
  | "permission"
  | "not_found"
  | "rate_limit"
  | "invalid_request"
  | "server"
  | "parse"
  | "unknown";

export class AiRequestError extends Error {
  readonly code: AiErrorCode;
  readonly status?: number;
  readonly retryable: boolean;
  readonly detail?: string;

  constructor(
    code: AiErrorCode,
    message: string,
    options: { status?: number; retryable?: boolean; detail?: string } = {},
  ) {
    super(message);
    this.name = "AiRequestError";
    this.code = code;
    this.status = options.status;
    this.retryable = options.retryable ?? false;
    this.detail = options.detail;
  }
}

const RETRYABLE_STATUS = new Set([408, 409, 425, 429, 500, 502, 503, 504]);

const sleep = (ms: number, signal?: AbortSignal): Promise<void> =>
  new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new AiRequestError("aborted", "请求已取消", { retryable: false }));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(new AiRequestError("aborted", "请求已取消", { retryable: false }));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });

const friendlyStatusMessage = (status: number): string => {
  if (status === 401) return "API Key 无效或已过期（401）";
  if (status === 403) return "无权限、模型未开通或地区受限（403）";
  if (status === 404) return "接口地址或模型不存在，请检查 Base URL 与模型名（404）";
  if (status === 408) return "请求超时（408）";
  if (status === 413) return "请求体过大（413）";
  if (status === 422) return "请求参数被拒绝，可能不支持当前 JSON/视觉模式（422）";
  if (status === 429) return "触发频率或额度限制（429）";
  if (status >= 500) return `模型服务端错误（${status}）`;
  return `请求失败（${status}）`;
};

const codeForStatus = (status: number): AiErrorCode => {
  if (status === 401) return "auth";
  if (status === 403) return "permission";
  if (status === 404) return "not_found";
  if (status === 429) return "rate_limit";
  if (status >= 500) return "server";
  if (status >= 400) return "invalid_request";
  return "unknown";
};

const redact = (text: string, apiKey: string): string => {
  let value = text;
  if (apiKey && apiKey.length >= 6) value = value.split(apiKey).join("[REDACTED_KEY]");
  return truncate(value.replace(/\s+/g, " ").trim(), 400);
};

const errorMessageFromBody = (body: string): string => {
  try {
    const parsed = JSON.parse(body) as Record<string, unknown>;
    const error = parsed.error;
    if (typeof error === "string") return error;
    if (typeof error === "object" && error !== null) {
      const record = error as Record<string, unknown>;
      const message = record.message ?? record.msg ?? record.detail;
      if (typeof message === "string") return message;
    }
    for (const key of ["message", "msg", "error_msg", "detail"]) {
      if (typeof parsed[key] === "string") return parsed[key] as string;
    }
    if (typeof parsed.base_resp === "object" && parsed.base_resp !== null) {
      const base = parsed.base_resp as Record<string, unknown>;
      if (typeof base.status_msg === "string") return base.status_msg;
    }
  } catch {
    // Body is not JSON.
  }
  return truncate(body, 300);
};

const dataUrlToImage = (dataUrl: string | undefined): { mimeType: string; base64: string } | null => {
  if (!dataUrl) return null;
  const match = /^data:([^;,]+);base64,(.+)$/s.exec(dataUrl);
  if (!match?.[1] || !match[2]) return null;
  return { mimeType: match[1], base64: match[2].replace(/\s+/g, "") };
};

const contextToImages = (context: DesignContext): RequestImage[] => {
  const images: RequestImage[] = [];
  for (const asset of selectVisionAssets(context)) {
    const image = dataUrlToImage(asset.thumbnailDataUrl);
    if (!image) continue;
    images.push({ ...image, caption: buildVisionCaption(asset) });
  }
  return images;
};

const isReasoningModel = (model: string): boolean =>
  /^(o1|o3|o4|gpt-5)/i.test(model.trim()) || /reasoner/i.test(model);

const mergeHeaders = (...groups: Array<Record<string, string> | undefined>): Record<string, string> => {
  const result: Record<string, string> = {};
  for (const group of groups) {
    if (!group) continue;
    for (const [key, value] of Object.entries(group)) result[key] = value;
  }
  return result;
};

export class AiGateway {
  private config: ProviderConfig;
  private fetchImpl: typeof fetch;
  private maxRetries: number;
  private onAttempt?: GatewayOptions["onAttempt"];

  constructor(config: ProviderConfig, options: GatewayOptions = {}) {
    this.config = { ...config };
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis);
    this.maxRetries = Math.max(0, options.maxRetries ?? 2);
    this.onAttempt = options.onAttempt;
  }

  updateConfig(config: ProviderConfig): void {
    this.config = { ...config };
  }

  async generateDesigns(
    context: DesignContext,
    options: { variantCount?: number; signal?: AbortSignal; extraInstruction?: string } = {},
  ): Promise<DesignEnvelope & { usage: TokenUsage; latencyMs: number }> {
    const variantCount = Math.max(1, Math.min(3, options.variantCount ?? 2));
    const images = this.config.vision ? contextToImages(context) : [];
    const includeSchema = !this.usesNativeSchema();
    const promptOptions = {
      variantCount,
      vision: images.length > 0,
      includeSchema,
      extraInstruction: options.extraInstruction,
    };
    const response = await this.callStructured(
      {
        system: buildDesignSystemPrompt(context, promptOptions),
        userText: buildDesignUserText(context, promptOptions),
        images,
        schemaName: "submit_design_blueprints",
        schema: DESIGN_RESPONSE_SCHEMA as unknown as Record<string, unknown>,
        maxTokens: this.config.maxOutputTokens,
      },
      options.signal,
    );
    const envelope = parseDesignResponseSafe(response.payload, context);
    const warnings = [...response.warnings, ...envelope.warnings];
    if (this.config.vision && !images.length) {
      warnings.push("已开启视觉，但素材没有可用缩略图，本次按纯文本模式生成");
    }
    return { ...envelope, warnings, usage: response.usage, latencyMs: response.latencyMs };
  }

  async patchDesign(
    layers: LayerSummary[],
    instruction: string,
    context: DesignContext,
    signal?: AbortSignal,
  ): Promise<PatchEnvelope & { usage: TokenUsage; latencyMs: number }> {
    const promptOptions = {
      instruction,
      layers,
      availableFonts: context.availableFonts,
      canvas: { width: context.canvas.width, height: context.canvas.height },
      includeSchema: !this.usesNativeSchema(),
    };
    const response = await this.callStructured(
      {
        system: buildPatchSystemPrompt(promptOptions),
        userText: buildPatchUserText(promptOptions),
        images: [],
        schemaName: "apply_design_patches",
        schema: PATCH_RESPONSE_SCHEMA as unknown as Record<string, unknown>,
        maxTokens: Math.min(1400, this.config.maxOutputTokens),
      },
      signal,
    );
    const envelope = parsePatchResponse(response.payload);
    return {
      actions: envelope.actions,
      summary: envelope.summary,
      usage: response.usage,
      latencyMs: response.latencyMs,
    };
  }

  async reviewDesign(
    layers: LayerSummary[],
    screenshotDataUrl: string,
    signal?: AbortSignal,
  ): Promise<PatchEnvelope & { usage: TokenUsage }> {
    const image = dataUrlToImage(screenshotDataUrl);
    if (!image) throw new AiRequestError("config", "截图不是合法的 data URL");
    const response = await this.callStructured(
      {
        system: buildReviewSystemPrompt(),
        userText: buildReviewUserText(layers),
        images: [{ ...image, caption: "当前设计稿截图" }],
        schemaName: "review_design_patches",
        schema: PATCH_RESPONSE_SCHEMA as unknown as Record<string, unknown>,
        maxTokens: 1200,
      },
      signal,
    );
    const envelope = parsePatchResponse(response.payload);
    return {
      actions: envelope.actions,
      summary: envelope.summary,
      usage: response.usage,
    };
  }

  async testConnection(signal?: AbortSignal): Promise<{ ok: true; latencyMs: number; message: string }> {
    const response = await this.callStructured(
      {
        system: 'You are a connectivity probe. Return JSON only.',
        userText: 'Return exactly {"ok":true} as JSON.',
        images: [],
        schemaName: "connection_probe",
        schema: {
          type: "object",
          required: ["ok"],
          properties: { ok: { type: "boolean" } },
        },
        maxTokens: 32,
      },
      signal,
    );
    return {
      ok: true,
      latencyMs: response.latencyMs,
      message: `连接成功，模型 ${this.config.model}，耗时 ${response.latencyMs} ms`,
    };
  }

  private usesNativeSchema(): boolean {
    if (this.config.protocol === "anthropic") return true;
    if (this.config.protocol !== "openai") return false;
    return this.resolveJsonMode() === "json_schema";
  }

  private resolveJsonMode(): JsonMode {
    const configured = this.config.jsonMode ?? "auto";
    if (configured !== "auto") return configured;
    const presetId = getPreset(this.config.presetId).id;
    return ["openai", "azure", "openrouter"].includes(presetId) ? "json_schema" : "json_object";
  }

  private async callStructured(
    request: StructuredRequest,
    signal?: AbortSignal,
  ): Promise<StructuredResponse> {
    const issues = validateProviderConfig(this.config);
    if (issues.length) {
      throw new AiRequestError("config", issues.join("；"));
    }
    let lastError: AiRequestError | null = null;
    for (let attempt = 0; attempt <= this.maxRetries; attempt += 1) {
      if (signal?.aborted) throw new AiRequestError("aborted", "请求已取消");
      this.onAttempt?.(attempt + 1, this.config.protocol);
      try {
        return await this.dispatch(request, signal);
      } catch (error) {
        const normalized =
          error instanceof AiRequestError
            ? error
            : new AiRequestError("unknown", error instanceof Error ? error.message : String(error));
        lastError = normalized;
        if (!normalized.retryable || attempt >= this.maxRetries) throw normalized;
        const backoff = Math.min(6000, 500 * 2 ** attempt) + Math.random() * 250;
        await sleep(backoff, signal);
      }
    }
    throw lastError ?? new AiRequestError("unknown", "请求失败");
  }

  private async dispatch(
    request: StructuredRequest,
    externalSignal?: AbortSignal,
  ): Promise<StructuredResponse> {
    if (this.config.protocol === "anthropic") return this.callAnthropic(request, externalSignal);
    if (this.config.protocol === "gemini") return this.callGemini(request, externalSignal);
    return this.callOpenAi(request, externalSignal);
  }

  private async callOpenAi(
    request: StructuredRequest,
    externalSignal?: AbortSignal,
  ): Promise<StructuredResponse> {
    const mode = this.resolveJsonMode();
    const url = this.openAiUrl();
    const headers = this.headers({
      "Content-Type": "application/json",
      Accept: "application/json",
    });
    const content: unknown[] = [{ type: "text", text: request.userText }];
    for (const image of request.images) {
      content.push({ type: "text", text: image.caption });
      content.push({
        type: "image_url",
        image_url: { url: `data:${image.mimeType};base64,${image.base64}`, detail: "low" },
      });
    }
    const userContent = request.images.length ? content : request.userText;
    const buildBody = (jsonMode: JsonMode): Record<string, unknown> => {
      const reasoning = isReasoningModel(this.config.model);
      const body: Record<string, unknown> = {
        ...(this.config.extraBody ?? {}),
        model: this.config.model,
        messages: [
          { role: "system", content: request.system },
          { role: "user", content: userContent },
        ],
        stream: false,
      };
      if (reasoning) body.max_completion_tokens = request.maxTokens ?? this.config.maxOutputTokens;
      else body.max_tokens = request.maxTokens ?? this.config.maxOutputTokens;
      if (!reasoning) body.temperature = this.config.temperature;
      if (jsonMode === "json_object") body.response_format = { type: "json_object" };
      if (jsonMode === "json_schema") {
        body.response_format = {
          type: "json_schema",
          json_schema: { name: request.schemaName, schema: request.schema, strict: false },
        };
      }
      return body;
    };

    const started = performance.now();
    let response = await this.fetchWithTimeout(url, {
      method: "POST",
      headers,
      body: JSON.stringify(buildBody(mode)),
    }, externalSignal);

    // Many domestic OpenAI-compatible proxies reject response_format=json_schema.
    if (!response.ok && mode === "json_schema" && [400, 422].includes(response.status)) {
      const firstBody = await response.text();
      const retried = await this.fetchWithTimeout(url, {
        method: "POST",
        headers,
        body: JSON.stringify(buildBody("json_object")),
      }, externalSignal);
      if (retried.ok) {
        response = retried;
      } else {
        throw this.responseError(retried, await retried.text(), firstBody);
      }
    }

    const latencyMs = Math.round(performance.now() - started);
    if (!response.ok) throw this.responseError(response, await response.text());

    const text = await response.text();
    const parsed = this.parseJsonBody(text);
    const choices = parsed.choices;
    if (!Array.isArray(choices) || !choices.length) {
      throw new AiRequestError("parse", "OpenAI 兼容响应中没有 choices", {
        detail: redact(text, this.config.apiKey),
      });
    }
    const choice = choices[0] as Record<string, unknown>;
    const message = (choice.message ?? {}) as Record<string, unknown>;
    const payload = contentToText(message.content);
    const usage = parsed.usage as Record<string, unknown> | undefined;
    const finishReason =
      typeof choice.finish_reason === "string" ? choice.finish_reason : undefined;
    const warnings: string[] = [];
    if (finishReason === "length") warnings.push("模型输出被截断（length），建议提高 maxOutputTokens");
    return {
      payload,
      rawText: payload,
      usage: {
        inputTokens: typeof usage?.prompt_tokens === "number" ? usage.prompt_tokens : undefined,
        outputTokens:
          typeof usage?.completion_tokens === "number" ? usage.completion_tokens : undefined,
      },
      finishReason,
      latencyMs,
      warnings,
    };
  }

  private async callAnthropic(
    request: StructuredRequest,
    externalSignal?: AbortSignal,
  ): Promise<StructuredResponse> {
    const url = this.appendPath(this.config.baseUrl, "/messages");
    const headers = this.headers({
      "Content-Type": "application/json",
      "anthropic-version": "2023-06-01",
      Accept: "application/json",
    });
    if (typeof window !== "undefined") {
      headers["anthropic-dangerous-direct-browser-access"] = "true";
    }
    const content: unknown[] = [{ type: "text", text: request.userText }];
    for (const image of request.images) {
      content.push({ type: "text", text: image.caption });
      content.push({
        type: "image",
        source: { type: "base64", media_type: image.mimeType, data: image.base64 },
      });
    }
    const body = {
      ...(this.config.extraBody ?? {}),
      model: this.config.model,
      max_tokens: request.maxTokens ?? this.config.maxOutputTokens,
      temperature: this.config.temperature,
      system: request.system,
      messages: [{ role: "user", content }],
      tools: [
        {
          name: request.schemaName,
          description: "Return the complete structured result. All required fields must be present.",
          input_schema: request.schema,
        },
      ],
      tool_choice: { type: "tool", name: request.schemaName },
    };
    const started = performance.now();
    const response = await this.fetchWithTimeout(
      url,
      { method: "POST", headers, body: JSON.stringify(body) },
      externalSignal,
    );
    const latencyMs = Math.round(performance.now() - started);
    if (!response.ok) throw this.responseError(response, await response.text());
    const text = await response.text();
    const parsed = this.parseJsonBody(text);
    const blocks = Array.isArray(parsed.content) ? parsed.content : [];
    let payload: unknown = "";
    for (const block of blocks) {
      if (typeof block !== "object" || block === null) continue;
      const record = block as Record<string, unknown>;
      if (record.type === "tool_use" && record.input && typeof record.input === "object") {
        payload = record.input;
        break;
      }
      if (record.type === "text" && typeof record.text === "string") {
        payload = record.text;
      }
    }
    const usage = parsed.usage as Record<string, unknown> | undefined;
    const finishReason =
      typeof parsed.stop_reason === "string" ? parsed.stop_reason : undefined;
    const warnings: string[] = [];
    if (finishReason === "max_tokens") warnings.push("模型输出被截断（max_tokens）");
    if (!payload) {
      throw new AiRequestError("parse", "Claude 未返回 tool_use 或文本内容", {
        detail: redact(text, this.config.apiKey),
      });
    }
    return {
      payload,
      rawText: typeof payload === "string" ? payload : JSON.stringify(payload),
      usage: {
        inputTokens: typeof usage?.input_tokens === "number" ? usage.input_tokens : undefined,
        outputTokens: typeof usage?.output_tokens === "number" ? usage.output_tokens : undefined,
      },
      finishReason,
      latencyMs,
      warnings,
    };
  }

  private async callGemini(
    request: StructuredRequest,
    externalSignal?: AbortSignal,
  ): Promise<StructuredResponse> {
    const url = this.geminiUrl();
    const headers = this.headers({
      "Content-Type": "application/json",
      Accept: "application/json",
    });
    const parts: unknown[] = [{ text: request.userText }];
    for (const image of request.images) {
      parts.push({ text: image.caption });
      parts.push({ inline_data: { mime_type: image.mimeType, data: image.base64 } });
    }
    const body = {
      ...(this.config.extraBody ?? {}),
      systemInstruction: { parts: [{ text: request.system }] },
      contents: [{ role: "user", parts }],
      generationConfig: {
        temperature: this.config.temperature,
        maxOutputTokens: request.maxTokens ?? this.config.maxOutputTokens,
        responseMimeType: "application/json",
      },
    };
    const started = performance.now();
    const response = await this.fetchWithTimeout(
      url,
      { method: "POST", headers, body: JSON.stringify(body) },
      externalSignal,
    );
    const latencyMs = Math.round(performance.now() - started);
    if (!response.ok) throw this.responseError(response, await response.text());
    const text = await response.text();
    const parsed = this.parseJsonBody(text);
    const candidates = Array.isArray(parsed.candidates) ? parsed.candidates : [];
    const candidate = candidates[0] as Record<string, unknown> | undefined;
    const content = (candidate?.content ?? {}) as Record<string, unknown>;
    const responseParts = Array.isArray(content.parts) ? content.parts : [];
    const payload = responseParts
      .map((part) => {
        if (typeof part !== "object" || part === null) return "";
        const textPart = (part as Record<string, unknown>).text;
        return typeof textPart === "string" ? textPart : "";
      })
      .join("");
    if (!payload) {
      throw new AiRequestError("parse", "Gemini 响应中没有文本内容", {
        detail: redact(text, this.config.apiKey),
      });
    }
    const usage = parsed.usageMetadata as Record<string, unknown> | undefined;
    const finishReason =
      typeof candidate?.finishReason === "string" ? candidate.finishReason : undefined;
    const warnings: string[] = [];
    if (finishReason === "MAX_TOKENS") warnings.push("模型输出被截断（MAX_TOKENS）");
    return {
      payload,
      rawText: payload,
      usage: {
        inputTokens:
          typeof usage?.promptTokenCount === "number" ? usage.promptTokenCount : undefined,
        outputTokens:
          typeof usage?.candidatesTokenCount === "number" ? usage.candidatesTokenCount : undefined,
      },
      finishReason,
      latencyMs,
      warnings,
    };
  }

  private openAiUrl(): string {
    return this.appendPath(this.config.baseUrl, "/chat/completions");
  }

  private geminiUrl(): string {
    const base = this.config.baseUrl.trim();
    if (/:generateContent/i.test(base)) return base;
    const cleaned = base.replace(/\/+$/, "");
    return `${cleaned}/models/${encodeURIComponent(this.config.model)}:generateContent`;
  }

  private appendPath(base: string, suffix: string): string {
    const trimmed = base.trim();
    try {
      const url = new URL(trimmed);
      if (url.pathname.replace(/\/+$/, "").endsWith(suffix)) return trimmed;
      url.pathname = `${url.pathname.replace(/\/+$/, "")}${suffix}`;
      return url.toString();
    } catch {
      if (trimmed.replace(/\/+$/, "").endsWith(suffix)) return trimmed;
      return `${trimmed.replace(/\/+$/, "")}${suffix}`;
    }
  }

  private headers(defaults: Record<string, string>): Record<string, string> {
    const config = this.config;
    const auth: Record<string, string> = {};
    const key = config.apiKey.trim();
    const header = config.apiKeyHeader ?? "authorization";
    if (key && header !== "none") {
      if (header === "authorization") auth.Authorization = `Bearer ${key}`;
      else if (header === "x-api-key") auth["x-api-key"] = key;
      else if (header === "api-key") auth["api-key"] = key;
      else if (header === "x-goog-api-key") auth["x-goog-api-key"] = key;
    }
    return mergeHeaders(defaults, auth, config.extraHeaders);
  }

  private async fetchWithTimeout(
    url: string,
    init: RequestInit,
    externalSignal?: AbortSignal,
  ): Promise<Response> {
    const timeoutMs = Math.max(5000, this.config.timeoutMs ?? 90_000);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const onExternalAbort = (): void => controller.abort();
    if (externalSignal?.aborted) controller.abort();
    else externalSignal?.addEventListener("abort", onExternalAbort, { once: true });
    try {
      return await this.fetchImpl(url, { ...init, signal: controller.signal });
    } catch (error) {
      if (externalSignal?.aborted) {
        throw new AiRequestError("aborted", "请求已取消");
      }
      if (controller.signal.aborted) {
        throw new AiRequestError("timeout", `请求超时（${Math.round(timeoutMs / 1000)} 秒）`);
      }
      const message = error instanceof Error ? error.message : String(error);
      throw new AiRequestError(
        "network",
        "网络请求失败，可能是断网、域名不可达或浏览器 CORS 限制。生产环境建议使用代理。",
        { detail: redact(message, this.config.apiKey), retryable: true },
      );
    } finally {
      clearTimeout(timer);
      externalSignal?.removeEventListener("abort", onExternalAbort);
    }
  }

  private responseError(response: Response, body: string, fallbackBody?: string): AiRequestError {
    const status = response.status;
    const detail = errorMessageFromBody(body || fallbackBody || "");
    const base = friendlyStatusMessage(status);
    const message = detail && !base.includes(detail) ? `${base}：${redact(detail, this.config.apiKey)}` : base;
    return new AiRequestError(codeForStatus(status), message, {
      status,
      retryable: RETRYABLE_STATUS.has(status),
      detail: redact(detail, this.config.apiKey),
    });
  }

  private parseJsonBody(text: string): Record<string, unknown> {
    try {
      const value = JSON.parse(text) as unknown;
      if (typeof value !== "object" || value === null) {
        throw new Error("not an object");
      }
      return value as Record<string, unknown>;
    } catch {
      throw new AiRequestError("parse", "接口返回内容不是合法 JSON（可能是代理错误页）", {
        detail: redact(text, this.config.apiKey),
      });
    }
  }
}

const contentToText = (content: unknown): string => {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === "string") return part;
        if (typeof part === "object" && part !== null) {
          const record = part as Record<string, unknown>;
          if (typeof record.text === "string") return record.text;
        }
        return "";
      })
      .join("");
  }
  return "";
};

const parseDesignResponseSafe = (
  payload: unknown,
  context: DesignContext,
): DesignEnvelope => {
  // Kept separate so gateway errors (HTTP, auth) stay distinct from schema errors.
  const value = typeof payload === "string" ? extractJsonValue(payload) : payload;
  return parseDesignResponse(value, context);
};
