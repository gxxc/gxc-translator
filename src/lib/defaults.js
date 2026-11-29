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

export const DEFAULT_SETTINGS = {
  baseUrl: "https://api.openai.com/v1",
  apiKey: "",
  model: "gpt-4o-mini",
  temperature: 0.3,
  targetLang: "简体中文",
  displayMode: "bilingual",
  batchSize: 8,
  concurrency: 3,
  selectionEnabled: true,
  personas: DEFAULT_PERSONAS,
  activePersonaId: "general"
};

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export function normalizeSettings(raw = {}) {
  const merged = { ...DEFAULT_SETTINGS, ...raw };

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

  merged.baseUrl = String(merged.baseUrl || DEFAULT_SETTINGS.baseUrl).trim();
  merged.apiKey = String(merged.apiKey || "").trim();
  merged.model = String(merged.model || "").trim();
  merged.targetLang = String(merged.targetLang || DEFAULT_SETTINGS.targetLang).trim();
  merged.displayMode = merged.displayMode === "translation" ? "translation" : "bilingual";
  merged.temperature = clamp(Number(merged.temperature) || 0, 0, 2);
  merged.batchSize = clamp(Math.round(Number(merged.batchSize) || 8), 1, 20);
  merged.concurrency = clamp(Math.round(Number(merged.concurrency) || 3), 1, 4);
  merged.selectionEnabled = merged.selectionEnabled !== false;

  return merged;
}

export async function loadSettings() {
  const stored = await chrome.storage.local.get("settings");
  return normalizeSettings(stored.settings);
}