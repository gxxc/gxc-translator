export const DEFAULT_PERSONAS = [
  {
    id: "general",
    name: "通用翻译",
    prompt:
      "你是一名专业翻译。准确传达原文含义，使用自然、地道的目标语言表达。保留专有名词、代码、链接和数字不变。不要省略信息，不要添加原文没有的内容。"
  },
  {
    id: "tech",
    name: "技术文档",
    prompt:
      "你是一名技术文档译者。术语翻译遵循业界通用译法，首次出现的关键术语保留英文原文。代码、命令、API 名称、文件路径一律不翻译。保持原文的结构和语气。"
  },
  {
    id: "literary",
    name: "文学润色",
    prompt:
      "你是一名文学译者。在准确传达原意的基础上，追求译文的节奏感和可读性，避免翻译腔。"
  }
];

export const DICTIONARY_LIMIT = 1000;
export const TERM_MAX = 60;

const TERM_SEPARATOR = /[,，、;；\n]+/;

export function parseBulk(raw) {
  return String(raw || "")
    .split(TERM_SEPARATOR)
    .map((chunk) => chunk.trim())
    .filter(Boolean)
    .map((chunk) => {
      const at = chunk.indexOf("=");
      return {
        source: (at === -1 ? chunk : chunk.slice(0, at)).trim(),
        target: at === -1 ? "" : chunk.slice(at + 1).trim()
      };
    })
    .filter((item) => item.source);
}

export const DEFAULT_SETTINGS = {
  endpoints: [],
  activeEndpointId: "",
  targetLang: "简体中文",
  displayMode: "bilingual",
  batchSize: 8,
  concurrency: 3,
  pageEnabled: true,
  selectionEnabled: true,
  selectionAuto: true,
  personas: DEFAULT_PERSONAS,
  activePersonaId: "general",
  activeDictionaryId: "",
  aiFallback: true,
  dictionary: []
};

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function normalizeTerm(raw) {
  const target = String(raw?.target || "").trim();
  const explicit = raw?.mode === "keep" || raw?.mode === "translate" ? raw.mode : "";
  const mode = explicit || (target ? "translate" : "keep");
  return {
    id: String(raw?.id || crypto.randomUUID()),
    source: String(raw?.source || "").trim(),
    target: mode === "translate" ? target : "",
    mode
  };
}

function normalizeDictionary(raw) {
  const list = Array.isArray(raw) ? raw : [];
  const seen = new Set();
  const output = [];

  for (const item of list) {
    const term = normalizeTerm(item);
    if (!term.source) continue;

    const key = term.source.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    output.push(term);

    if (output.length >= DICTIONARY_LIMIT) break;
  }

  return output;
}

const DEFAULT_ENDPOINT = {
  baseUrl: "https://api.openai.com/v1",
  apiKey: "",
  model: "gpt-4o-mini"
};

function normalizeEndpoint(raw, fallbackTemperature = 0.3) {
  const rawTemperature = raw?.temperature;
  const temperature =
    rawTemperature === undefined || rawTemperature === "" ? fallbackTemperature : Number(rawTemperature);
  return {
    id: String(raw?.id || crypto.randomUUID()),
    baseUrl: String(raw?.baseUrl || "").trim(),
    apiKey: String(raw?.apiKey || "").trim(),
    model: String(raw?.model || "").trim(),
    temperature: clamp(Number.isFinite(temperature) ? temperature : 0.3, 0, 2)
  };
}

export function normalizeEndpoints(raw, fallbackTemperature = 0.3) {
  const list = Array.isArray(raw) ? raw : [];
  const output = [];

  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const endpoint = normalizeEndpoint(item, fallbackTemperature);
    if (!endpoint.baseUrl && !endpoint.model) continue;
    output.push(endpoint);
  }

  if (output.length === 0) output.push(normalizeEndpoint(DEFAULT_ENDPOINT, fallbackTemperature));
  return output;
}

export function activeEndpoint(settings) {
  const list = settings.endpoints;
  return list.find((item) => item.id === settings.activeEndpointId) || list[0];
}

export function normalizeSettings(raw = {}) {
  const merged = { ...DEFAULT_SETTINGS, ...raw };
  const legacyTemperature = Number.isFinite(Number(raw.temperature)) ? clamp(Number(raw.temperature), 0, 2) : 0.3;

  if (!Array.isArray(merged.personas) || merged.personas.length === 0) {
    merged.personas = DEFAULT_PERSONAS.map((persona) => ({ ...persona }));
  }

  merged.personas = merged.personas
    .filter((persona) => persona && typeof persona === "object")
    .map((persona) => ({
      id: String(persona.id || crypto.randomUUID()),
      name: String(persona.name || "未命名人设"),
      prompt: String(persona.prompt || "")
    }));

  if (!merged.personas.some((persona) => persona.id === merged.activePersonaId)) {
    merged.activePersonaId = merged.personas[0].id;
  }

  if (!Array.isArray(raw.endpoints)) {
    merged.endpoints = [
      {
        id: "",
        baseUrl: raw.baseUrl,
        apiKey: raw.apiKey,
        model: raw.model
      }
    ];
    merged.activeEndpointId = "";
  }

  merged.endpoints = normalizeEndpoints(merged.endpoints, legacyTemperature);
  if (!merged.endpoints.some((item) => item.id === merged.activeEndpointId)) {
    merged.activeEndpointId = merged.endpoints[0].id;
  }
  delete merged.baseUrl;
  delete merged.apiKey;
  delete merged.model;

  merged.targetLang = String(merged.targetLang || DEFAULT_SETTINGS.targetLang).trim();
  merged.displayMode = merged.displayMode === "translation" ? "translation" : "bilingual";
  delete merged.temperature;
  merged.batchSize = clamp(Math.round(Number(merged.batchSize) || 8), 1, 20);
  merged.concurrency = clamp(Math.round(Number(merged.concurrency) || 3), 1, 4);
  merged.pageEnabled = merged.pageEnabled !== false;
  merged.selectionEnabled = merged.selectionEnabled !== false;
  merged.selectionAuto = merged.selectionAuto !== false;
  merged.activeDictionaryId = String(merged.activeDictionaryId || "");
  merged.aiFallback = merged.aiFallback !== false;
  merged.dictionary = normalizeDictionary(merged.dictionary);

  return merged;
}

export async function loadSettings() {
  const stored = await chrome.storage.local.get("settings");
  return normalizeSettings(stored.settings);
}
