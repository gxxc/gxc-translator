import { loadSettings, normalizeSettings } from "../lib/defaults.js";

const CACHE_LIMIT = 600;
const cache = new Map();
const LOCAL_HOST = /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0)(?::|\/|$)/i;

chrome.runtime.onInstalled.addListener(async () => {
  const stored = await chrome.storage.local.get("settings");
  if (!stored.settings) {
    await chrome.storage.local.set({ settings: normalizeSettings() });
  }
});

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== "toggle-translate") return;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) return;
  chrome.tabs.sendMessage(tab.id, { type: "gxc:page", action: "toggle" }).catch(() => {});
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  handle(message, sender)
    .then(sendResponse)
    .catch((error) => sendResponse({ ok: false, error: toMessage(error) }));
  return true;
});

async function handle(message) {
  switch (message?.type) {
    case "gxc:translate":
      return translate(message);
    case "gxc:test":
      return testConnection(message.settings);
    case "gxc:open-options":
      await chrome.runtime.openOptionsPage();
      return { ok: true };
    default:
      return { ok: false, error: "未知请求" };
  }
}

async function translate({ texts, settings: override }) {
  if (!Array.isArray(texts) || texts.length === 0) {
    return { ok: false, error: "没有需要翻译的文本" };
  }

  const settings = override ? normalizeSettings(override) : await loadSettings();
  const problem = validate(settings);
  if (problem) return { ok: false, error: problem };

  const persona =
    settings.personas.find((item) => item.id === settings.activePersonaId) ||
    settings.personas[0];

  const results = new Array(texts.length);
  const missing = [];

  texts.forEach((text, index) => {
    const key = [settings.model, settings.targetLang, persona.id, persona.prompt, text].join("\u0000");
    if (cache.has(key)) {
      results[index] = cache.get(key);
    } else {
      missing.push({ index, text, key });
    }
  });

  if (missing.length > 0) {
    const translated = await requestTranslations(
      missing.map((item) => item.text),
      settings,
      persona
    );

    if (translated.length !== missing.length) {
      throw new Error(`返回数量不一致：期望 ${missing.length} 条，实际 ${translated.length} 条`);
    }

    translated.forEach((value, index) => {
      results[missing[index].index] = value;
      cache.set(missing[index].key, value);
    });
    trimCache();
  }

  return { ok: true, translations: results };
}

function validate(settings) {
  if (!settings.baseUrl) return "尚未配置接口地址";
  if (!settings.model) return "尚未配置模型名称";
  if (!settings.apiKey && !LOCAL_HOST.test(settings.baseUrl)) {
    return "尚未配置 API Key，请先在设置中填写";
  }
  return "";
}

async function requestTranslations(texts, settings, persona) {
  try {
    return await callModel(texts, settings, persona);
  } catch (error) {
    if (error.code === "PARSE" && texts.length > 1) {
      const output = [];
      for (const text of texts) {
        const [value] = await callModel([text], settings, persona);
        output.push(value);
      }
      return output;
    }
    throw error;
  }
}

function endpoint(baseUrl) {
  const trimmed = baseUrl.replace(/\/+$/, "");
  return /\/chat\/completions$/i.test(trimmed) ? trimmed : `${trimmed}/chat/completions`;
}

async function callModel(texts, settings, persona) {
  const system = [
    persona.prompt,
    `目标语言：${settings.targetLang}`,
    "输入是一个 JSON 字符串数组。请逐条翻译，输出等长的 JSON 字符串数组，顺序与输入完全一致。只输出 JSON 数组本身，不要 markdown 代码块，不要任何解释。"
  ]
    .filter(Boolean)
    .join("\n\n");

  const headers = { "Content-Type": "application/json" };
  if (settings.apiKey) headers.Authorization = `Bearer ${settings.apiKey}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 90000);
  let response;

  try {
    response = await fetch(endpoint(settings.baseUrl), {
      method: "POST",
      headers,
      body: JSON.stringify({
        model: settings.model,
        temperature: settings.temperature,
        stream: false,
        messages: [
          { role: "system", content: system },
          { role: "user", content: JSON.stringify(texts) }
        ]
      }),
      signal: controller.signal
    });
  } catch (error) {
    if (error.name === "AbortError") throw new Error("请求超时（90 秒）");
    throw new Error(`无法连接接口：${error.message}`);
  } finally {
    clearTimeout(timer);
  }

  if (!response.ok) {
    const detail = await readError(response);
    throw new Error(httpError(response.status, detail));
  }

  const data = await response.json();
  const content = data?.choices?.[0]?.message?.content;
  if (!content) throw new Error("模型返回内容为空");

  try {
    return parseTranslations(content, texts.length);
  } catch (error) {
    if (texts.length === 1 && error.code === "PARSE") {
      const fallback = content
        .trim()
        .replace(/^```(?:json)?/i, "")
        .replace(/```$/, "")
        .trim()
        .replace(/^["']|["']$/g, "")
        .trim();
      if (fallback) return [fallback];
    }
    throw error;
  }
}

function parseTranslations(raw, expected) {
  let text = String(raw).trim();
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) text = fenced[1].trim();

  const start = text.indexOf("[");
  const end = text.lastIndexOf("]");
  if (start === -1 || end <= start) throw parseError(raw);

  let parsed;
  try {
    parsed = JSON.parse(text.slice(start, end + 1));
  } catch {
    throw parseError(raw);
  }

  if (!Array.isArray(parsed)) {
    const candidate = Object.values(parsed).find(Array.isArray);
    if (!candidate) throw parseError(raw);
    parsed = candidate;
  }

  parsed = parsed.map((item) => {
    if (typeof item === "string") return item;
    if (item && typeof item.translation === "string") return item.translation;
    if (item && typeof item.text === "string") return item.text;
    return JSON.stringify(item);
  });

  if (parsed.length !== expected) {
    const error = new Error(`返回数量不一致：期望 ${expected} 条，实际 ${parsed.length} 条`);
    error.code = "PARSE";
    throw error;
  }

  return parsed;
}

function parseError(raw) {
  const error = new Error(`无法解析模型返回：${String(raw).slice(0, 160)}`);
  error.code = "PARSE";
  return error;
}

async function testConnection(override) {
  const settings = normalizeSettings(override);
  const problem = validate(settings);
  if (problem) return { ok: false, error: problem };

  const persona =
    settings.personas.find((item) => item.id === settings.activePersonaId) ||
    settings.personas[0];

  const [text] = await callModel(["Hello, world."], settings, persona);
  return { ok: true, text };
}

async function readError(response) {
  try {
    const text = await response.text();
    try {
      const data = JSON.parse(text);
      return data?.error?.message || data?.message || text.slice(0, 200);
    } catch {
      return text.slice(0, 200);
    }
  } catch {
    return "";
  }
}

function httpError(status, detail) {
  const suffix = detail ? `：${detail}` : "";
  if (status === 401 || status === 403) return `认证失败（${status}），请检查 API Key${suffix}`;
  if (status === 404) return `接口不存在（404），请检查接口地址与模型名称${suffix}`;
  if (status === 429) return `请求过于频繁或额度不足（429）${suffix}`;
  return `接口返回 ${status}${suffix}`;
}

function trimCache() {
  while (cache.size > CACHE_LIMIT) {
    cache.delete(cache.keys().next().value);
  }
}

function toMessage(error) {
  return error?.message || String(error);
}