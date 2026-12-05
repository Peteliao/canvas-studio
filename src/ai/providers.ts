export type ApiProtocol = "openai" | "anthropic" | "gemini";

export type ApiKeyHeader =
  | "authorization"
  | "api-key"
  | "x-api-key"
  | "x-goog-api-key"
  | "none";

export type JsonMode = "auto" | "json_object" | "json_schema" | "none";

export interface ProviderConfig {
  presetId: string;
  protocol: ApiProtocol;
  baseUrl: string;
  apiKey: string;
  model: string;
  vision: boolean;
  maxOutputTokens: number;
  temperature: number;
  apiKeyHeader?: ApiKeyHeader;
  extraHeaders?: Record<string, string>;
  /** Provider-specific request body fields, merged without overriding core fields. */
  extraBody?: Record<string, unknown>;
  timeoutMs?: number;
  jsonMode?: JsonMode;
}

export interface ModelOption {
  id: string;
  label: string;
  vision?: boolean;
}

export interface ProviderPreset {
  id: string;
  label: string;
  protocol: ApiProtocol;
  baseUrl: string;
  defaultModel: string;
  apiKeyHeader: ApiKeyHeader;
  requiresApiKey: boolean;
  models: ModelOption[];
  note?: string;
  homepage?: string;
}

const MODELS = {
  openai: [
    { id: "gpt-4.1", label: "GPT-4.1", vision: true },
    { id: "gpt-4.1-mini", label: "GPT-4.1 mini（性价比）", vision: true },
    { id: "gpt-4o", label: "GPT-4o", vision: true },
    { id: "gpt-4o-mini", label: "GPT-4o mini", vision: true },
    { id: "o4-mini", label: "o4-mini", vision: true },
  ],
  anthropic: [
    { id: "claude-sonnet-4-20250514", label: "Claude Sonnet 4", vision: true },
    { id: "claude-3-7-sonnet-20250219", label: "Claude 3.7 Sonnet", vision: true },
    { id: "claude-3-5-haiku-20241022", label: "Claude 3.5 Haiku", vision: true },
  ],
  gemini: [
    { id: "gemini-2.5-flash", label: "Gemini 2.5 Flash", vision: true },
    { id: "gemini-2.5-pro", label: "Gemini 2.5 Pro", vision: true },
    { id: "gemini-2.0-flash", label: "Gemini 2.0 Flash", vision: true },
  ],
  deepseek: [
    { id: "deepseek-chat", label: "DeepSeek Chat" },
    { id: "deepseek-reasoner", label: "DeepSeek Reasoner" },
  ],
  qwen: [
    { id: "qwen-plus", label: "Qwen Plus" },
    { id: "qwen-max", label: "Qwen Max" },
    { id: "qwen-vl-max", label: "Qwen VL Max（视觉）", vision: true },
    { id: "qwen2.5-vl-72b-instruct", label: "Qwen2.5 VL 72B（视觉）", vision: true },
  ],
  zhipu: [
    { id: "glm-4-plus", label: "GLM-4 Plus" },
    { id: "glm-4v-plus", label: "GLM-4V Plus（视觉）", vision: true },
    { id: "glm-4-flash", label: "GLM-4 Flash（免费档）" },
  ],
  moonshot: [
    { id: "moonshot-v1-8k", label: "Moonshot 8K" },
    { id: "kimi-latest", label: "Kimi Latest" },
    { id: "moonshot-v1-8k-vision-preview", label: "Moonshot 8K Vision", vision: true },
  ],
  hunyuan: [
    { id: "hunyuan-turbos-latest", label: "混元 TurboS" },
    { id: "hunyuan-t1-latest", label: "混元 T1" },
    { id: "hunyuan-vision", label: "混元 Vision", vision: true },
  ],
  spark: [
    { id: "4.0Ultra", label: "星火 4.0 Ultra" },
    { id: "generalv3.5", label: "星火 3.5" },
    { id: "spark-vision", label: "星火视觉", vision: true },
  ],
  qianfan: [
    { id: "ernie-4.5-turbo-128k", label: "文心 4.5 Turbo 128K" },
    { id: "ernie-4.0-8k", label: "文心 4.0 8K" },
    { id: "ernie-4.0-turbo-8k", label: "文心 4.0 Turbo 8K" },
  ],
  siliconflow: [
    { id: "Qwen/Qwen2.5-72B-Instruct", label: "Qwen2.5 72B" },
    { id: "deepseek-ai/DeepSeek-V3", label: "DeepSeek V3" },
    { id: "Qwen/Qwen2.5-VL-72B-Instruct", label: "Qwen2.5 VL 72B", vision: true },
  ],
  openrouter: [
    { id: "openai/gpt-4.1-mini", label: "GPT-4.1 mini", vision: true },
    { id: "anthropic/claude-sonnet-4", label: "Claude Sonnet 4", vision: true },
    { id: "google/gemini-2.5-flash", label: "Gemini 2.5 Flash", vision: true },
  ],
  ollama: [
    { id: "qwen2.5:7b", label: "Qwen2.5 7B（本地）" },
    { id: "qwen2.5vl:7b", label: "Qwen2.5 VL 7B（本地视觉）", vision: true },
    { id: "llama3.1:8b", label: "Llama 3.1 8B（本地）" },
  ],
  lmstudio: [{ id: "local-model", label: "当前加载的本地模型（本地视觉取决于模型）" }],
  azure: [{ id: "your-deployment", label: "Azure 部署名" }],
  custom: [],
} satisfies Record<string, ModelOption[]>;

export const PROVIDER_PRESETS: ProviderPreset[] = [
  {
    id: "openai",
    label: "OpenAI",
    protocol: "openai",
    baseUrl: "https://api.openai.com/v1",
    defaultModel: "gpt-4.1-mini",
    apiKeyHeader: "authorization",
    requiresApiKey: true,
    models: MODELS.openai,
    note: "官方接口。浏览器直连需网络可达，生产环境建议走代理。",
  },
  {
    id: "anthropic",
    label: "Anthropic Claude",
    protocol: "anthropic",
    baseUrl: "https://api.anthropic.com/v1",
    defaultModel: "claude-sonnet-4-20250514",
    apiKeyHeader: "x-api-key",
    requiresApiKey: true,
    models: MODELS.anthropic,
    note: "使用 Messages API + tool 强制结构化输出，支持视觉。",
  },
  {
    id: "gemini",
    label: "Google Gemini",
    protocol: "gemini",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta",
    defaultModel: "gemini-2.5-flash",
    apiKeyHeader: "x-goog-api-key",
    requiresApiKey: true,
    models: MODELS.gemini,
    note: "使用 generateContent，支持内联图片。",
  },
  {
    id: "deepseek",
    label: "DeepSeek 深度求索",
    protocol: "openai",
    baseUrl: "https://api.deepseek.com/v1",
    defaultModel: "deepseek-chat",
    apiKeyHeader: "authorization",
    requiresApiKey: true,
    models: MODELS.deepseek,
    note: "OpenAI 兼容。当前无视觉模型，建议关闭视觉。",
  },
  {
    id: "qwen",
    label: "阿里通义千问",
    protocol: "openai",
    baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    defaultModel: "qwen-plus",
    apiKeyHeader: "authorization",
    requiresApiKey: true,
    models: MODELS.qwen,
    note: "DashScope OpenAI 兼容模式；视觉可用 qwen-vl-max。",
  },
  {
    id: "zhipu",
    label: "智谱 GLM",
    protocol: "openai",
    baseUrl: "https://open.bigmodel.cn/api/paas/v4",
    defaultModel: "glm-4-plus",
    apiKeyHeader: "authorization",
    requiresApiKey: true,
    models: MODELS.zhipu,
    note: "OpenAI 兼容；glm-4v-plus 支持视觉。",
  },
  {
    id: "moonshot",
    label: "Moonshot Kimi",
    protocol: "openai",
    baseUrl: "https://api.moonshot.cn/v1",
    defaultModel: "moonshot-v1-8k",
    apiKeyHeader: "authorization",
    requiresApiKey: true,
    models: MODELS.moonshot,
  },
  {
    id: "hunyuan",
    label: "腾讯混元",
    protocol: "openai",
    baseUrl: "https://api.hunyuan.cloud.tencent.com/v1",
    defaultModel: "hunyuan-turbos-latest",
    apiKeyHeader: "authorization",
    requiresApiKey: true,
    models: MODELS.hunyuan,
  },
  {
    id: "spark",
    label: "讯飞星火",
    protocol: "openai",
    baseUrl: "https://spark-api-open.xf-yun.com/v1",
    defaultModel: "4.0Ultra",
    apiKeyHeader: "authorization",
    requiresApiKey: true,
    models: MODELS.spark,
  },
  {
    id: "qianfan",
    label: "百度千帆",
    protocol: "openai",
    baseUrl: "https://qianfan.baidubce.com/v2",
    defaultModel: "ernie-4.5-turbo-128k",
    apiKeyHeader: "authorization",
    requiresApiKey: true,
    models: MODELS.qianfan,
  },
  {
    id: "siliconflow",
    label: "硅基流动 SiliconFlow",
    protocol: "openai",
    baseUrl: "https://api.siliconflow.cn/v1",
    defaultModel: "Qwen/Qwen2.5-72B-Instruct",
    apiKeyHeader: "authorization",
    requiresApiKey: true,
    models: MODELS.siliconflow,
  },
  {
    id: "openrouter",
    label: "OpenRouter（聚合国际模型）",
    protocol: "openai",
    baseUrl: "https://openrouter.ai/api/v1",
    defaultModel: "openai/gpt-4.1-mini",
    apiKeyHeader: "authorization",
    requiresApiKey: true,
    models: MODELS.openrouter,
    note: "一个 Key 访问多家国际模型；可加 HTTP-Referer 头。",
  },
  {
    id: "ollama",
    label: "Ollama（本地）",
    protocol: "openai",
    baseUrl: "http://localhost:11434/v1",
    defaultModel: "qwen2.5:7b",
    apiKeyHeader: "none",
    requiresApiKey: false,
    models: MODELS.ollama,
    note: "完全离线可用。若浏览器被 CORS 拦截，设置 OLLAMA_ORIGINS 或经本地代理。",
  },
  {
    id: "lmstudio",
    label: "LM Studio（本地）",
    protocol: "openai",
    baseUrl: "http://localhost:1234/v1",
    defaultModel: "local-model",
    apiKeyHeader: "none",
    requiresApiKey: false,
    models: MODELS.lmstudio,
    note: "本地 OpenAI 兼容服务，无需 Key。",
  },
  {
    id: "azure",
    label: "Azure OpenAI",
    protocol: "openai",
    baseUrl: "https://YOUR-RESOURCE.openai.azure.com/openai/deployments/YOUR-DEPLOYMENT/chat/completions?api-version=2024-06-01",
    defaultModel: "gpt-4o-mini",
    apiKeyHeader: "api-key",
    requiresApiKey: true,
    models: MODELS.azure,
    note: "把 baseUrl 填完整（含部署名与 api-version），Key 使用 api-key 头。",
  },
  {
    id: "custom",
    label: "自定义 OpenAI 兼容接口",
    protocol: "openai",
    baseUrl: "https://your-proxy.example.com/v1",
    defaultModel: "your-model",
    apiKeyHeader: "authorization",
    requiresApiKey: true,
    models: MODELS.custom,
    note: "所有 OpenAI Chat Completions 兼容服务均可接入，包括自建代理。",
  },
];

export const getPreset = (id: string): ProviderPreset =>
  PROVIDER_PRESETS.find((preset) => preset.id === id) ?? PROVIDER_PRESETS[PROVIDER_PRESETS.length - 1]!;

export const detectPresetId = (baseUrl: string): string => {
  const normalized = baseUrl.trim().toLowerCase();
  if (!normalized) return "custom";
  const found = PROVIDER_PRESETS.find((preset) => {
    try {
      const origin = new URL(preset.baseUrl).origin.toLowerCase();
      return origin !== "null" && normalized.startsWith(origin);
    } catch {
      return false;
    }
  });
  return found?.id ?? "custom";
};

export const createProviderConfig = (
  presetId: string,
  overrides: Partial<ProviderConfig> = {},
): ProviderConfig => {
  const preset = getPreset(presetId);
  return {
    presetId: preset.id,
    protocol: preset.protocol,
    baseUrl: preset.baseUrl,
    apiKey: "",
    model: preset.defaultModel,
    vision: false,
    maxOutputTokens: 3000,
    temperature: 0.7,
    apiKeyHeader: preset.apiKeyHeader,
    timeoutMs: 90_000,
    jsonMode: "auto",
    ...overrides,
  };
};

export const modelOptionsFor = (presetId: string): ModelOption[] => getPreset(presetId).models;

export const validateProviderConfig = (config: ProviderConfig): string[] => {
  const issues: string[] = [];
  if (!config.baseUrl.trim()) issues.push("Base URL 不能为空");
  else {
    try {
      const url = new URL(config.baseUrl);
      if (!["http:", "https:"].includes(url.protocol)) issues.push("Base URL 必须是 http(s) 地址");
    } catch {
      issues.push("Base URL 格式不正确");
    }
  }
  if (!config.model.trim()) issues.push("模型名称不能为空");
  const preset = getPreset(config.presetId);
  if (preset.requiresApiKey && !config.apiKey.trim()) issues.push("请填写 API Key");
  if (config.maxOutputTokens < 256) issues.push("maxOutputTokens 过小");
  return issues;
};
