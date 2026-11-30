import { activeEndpoint, loadSettings, normalizeSettings, TERM_MAX } from "../lib/defaults.js";
import { buildTermInstruction, matchTerms } from "../lib/terms.js";
import { createDictionaryStore } from "../lib/dictionary-store.js";
import { lookupWord } from "../lib/lookup.js";
import { openMdictFromIndex, resourceKey } from "../lib/mdict.js";

const CACHE_LIMIT = 600;
const WORD_MAX = 80;
const cache = new Map();
const lookupCache = new Map();
const readers = new Map();
let readersRevision = -1;
const dictionaryStore = createDictionaryStore();
const LOCAL_HOST = /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0)(?::|\/|$)/i;
const CJK = /[\u2E80-\u9FFF\u3040-\u30FF\uAC00-\uD7AF\uF900-\uFAFF]/;
const MENU = {
  toggle: "gxc-page-toggle"
};
const CONTENT_FILES = [
  "src/content/page-translator.js",
  "src/content/selection-translator.js"
];

let menuQueue = Promise.resolve();

chrome.runtime.onInstalled.addListener(async () => {
  const stored = await chrome.storage.local.get("settings");
  if (!stored.settings) {
    await chrome.storage.local.set({ settings: normalizeSettings() });
  }
  syncMenus();
});

chrome.runtime.onStartup.addListener(() => {
  syncMenus();
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.settings) syncMenus();
});

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== "toggle-translate") return;
  const settings = await loadSettings();
  if (!settings.pageEnabled) return;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) return;
  deliver(tab.id, { type: "gxc:page", action: "toggle" });
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId !== MENU.toggle || !tab?.id) return;
  deliver(tab.id, { type: "gxc:page", action: "toggle" });
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  handle(message, sender)
    .then(sendResponse)
    .catch((error) => sendResponse({ ok: false, error: toMessage(error) }));
  return true;
});

async function handle(message, sender) {
  switch (message?.type) {
    case "gxc:translate":
      return translate(message);
    case "gxc:lookup":
      return lookup(message);
    case "gxc:audio":
      return audio(message);
    case "gxc:glossary":
      return addGlossary(sender?.tab?.id, message.text);
    case "gxc:page":
      return forwardPage(message, sender);
    case "gxc:test":
      return testConnection(message.settings);
    default:
      return { ok: false, error: "未知请求" };
  }
}

function syncMenus() {
  menuQueue = menuQueue.then(applyMenus, applyMenus);
  return menuQueue;
}

async function applyMenus() {
  const settings = await loadSettings();
  await chrome.contextMenus.removeAll();

  if (settings.pageEnabled) {
    chrome.contextMenus.create({
      id: MENU.toggle,
      title: "翻译 / 还原当前网页",
      contexts: ["page"]
    });
  }
}

function termProblem(term) {
  if (!term) return "请先选中要加入术语表的英文词";
  const core = term.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
  if (!core || /[\s,，、;；]/.test(core)) return "只能加入单个单词，不能加入多个词";
  if (CJK.test(term)) return "术语表只收英文词条，含中文的选中内容不加入";
  if (term.length > TERM_MAX) return `选中内容太长（最多 ${TERM_MAX} 个字符）`;
  return "";
}

async function addGlossary(tabId, raw) {
  const term = String(raw || "").replace(/\s+/g, " ").trim();
  const problem = termProblem(term);
  if (problem) {
    if (tabId) notify(tabId, problem);
    return { ok: false, error: problem };
  }

  if (!tabId) return { ok: false, error: "无法定位当前标签页" };

  const settings = await loadSettings();
  const existing = settings.dictionary.find(
    (item) => item.source.toLowerCase() === term.toLowerCase()
  );
  if (existing) {
    notify(tabId, `术语表里已有「${existing.source}」`);
    return { ok: false, error: "术语已存在" };
  }

  settings.dictionary.push({ id: crypto.randomUUID(), source: term, target: "", mode: "keep" });
  await chrome.storage.local.set({ settings: normalizeSettings(settings) });
  notify(tabId, `已加入术语表：${term}`);
  return { ok: true };
}

function notify(tabId, text) {
  chrome.tabs.sendMessage(tabId, { type: "gxc:toast", text }).catch(() => {});
}

async function forwardPage(message, sender) {
  const tabId = sender?.tab?.id;
  if (!tabId) return { ok: false, error: "无法定位当前标签页" };
  try {
    await chrome.tabs.sendMessage(tabId, { type: "gxc:page", action: message.action });
    return { ok: true };
  } catch (error) {
    return { ok: false, error: toMessage(error) };
  }
}

async function deliver(tabId, message) {
  try {
    await chrome.tabs.sendMessage(tabId, message);
    return;
  } catch {
    // 页面在扩展加载前就已打开，下面补注入一次。
  }

  try {
    await chrome.scripting.insertCSS({
      target: { tabId },
      files: ["src/content/content.css"]
    });
    await chrome.scripting.executeScript({
      target: { tabId },
      files: CONTENT_FILES
    });
    await chrome.tabs.sendMessage(tabId, message);
  } catch {
    // chrome:// 等页面无法注入，忽略。
  }
}

async function translate({ texts, settings: override }) {
  if (!Array.isArray(texts) || texts.length === 0) {
    return { ok: false, error: "没有需要翻译的文本" };
  }

  const settings = override ? normalizeSettings(override) : await loadSettings();
  const problem = validate(settings);
  if (problem) return { ok: false, error: problem };

  const persona = activePersona(settings);
  const termInstruction = buildTermInstruction(matchTerms(texts, settings.dictionary));
  const endpointId = activeEndpoint(settings).id;

  const results = new Array(texts.length);
  const missing = [];

  texts.forEach((text, index) => {
    const key = [endpointId, settings.targetLang, persona.id, persona.prompt, text].join("\u0000");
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
      persona,
      termInstruction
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

function activePersona(settings) {
  return (
    settings.personas.find((item) => item.id === settings.activePersonaId) ||
    settings.personas[0]
  );
}

function validate(settings) {
  const endpoint = activeEndpoint(settings);
  if (!endpoint.baseUrl) return "尚未配置接口地址";
  if (!endpoint.model) return "尚未配置模型名称";
  if (!endpoint.apiKey && !LOCAL_HOST.test(endpoint.baseUrl)) {
    return "尚未配置 API Key，请先在设置中填写";
  }
  return "";
}

async function lookup({ text, settings: override }) {
  return lookupWord(text, {
    normalizeSettings,
    loadSettings: async () => override || (await loadSettings()),
    dictionary: dictionaryStore,
    openReader: openDictionaryReader,
    askAi: askAiLookup,
    cache: lookupCache
  });
}

async function askAiLookup(word, settings) {
  const problem = validate(settings);
  if (problem) throw new Error(problem);
  return parseLookup(await requestLookup(word, settings), word);
}

async function openDictionaryReader(id) {
  const revision = Number((await loadSettings()).dictionaryRevision) || 0;
  if (revision !== readersRevision) {
    readers.clear();
    readersRevision = revision;
  }
  if (readers.has(id)) return readers.get(id);

  const dictionary = await dictionaryStore.get(id);
  const handle = dictionary?.mdxHandle;
  if (!handle || typeof handle.queryPermission !== "function" || typeof handle.getFile !== "function") {
    return null;
  }
  if ((await handle.queryPermission({ mode: "read" })) !== "granted") return null;

  const index = await dictionaryStore.getIndex(id);
  if (!index?.info) return null;
  const reader = openMdictFromIndex(await handle.getFile(), index);
  reader.format = dictionary.format || "longman";
  if (index.mddIndex && dictionary.mddHandle && (await dictionary.mddHandle.queryPermission({ mode: "read" })) === "granted") {
    reader.audio = openMdictFromIndex(await dictionary.mddHandle.getFile(), index.mddIndex);
  }
  readers.set(id, reader);
  return reader;
}

async function audio({ key }) {
  const id = await dictionaryStore.activeId();
  if (!id) return { ok: false, error: "没有当前词典" };

  const reader = await openDictionaryReader(id);
  if (!reader) return { ok: false, error: "词典文件权限已失效，请到设置页重新授权" };
  if (!reader.audio) return { ok: false, error: "当前词典没有发音资源" };

  const resource = resourceKey(key);
  if (!resource || !/\.mp3$/i.test(resource)) return { ok: false, error: "不支持的音频格式" };
  const bytes = await reader.audio.resource(resource);
  if (!bytes) return { ok: false, error: "发音资源不存在" };
  return { ok: true, base64: toBase64(bytes), mime: "audio/mpeg" };
}

function toBase64(bytes) {
  let binary = "";
  for (let start = 0; start < bytes.length; start += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(start, start + 0x8000));
  }
  return btoa(binary);
}

async function requestLookup(word, settings) {
  const system = [
    "你是一名双语词典编纂助手，为给定的单词或短语提供词典式释义。",
    `释义语言：${settings.targetLang}`,
    "输出一个 JSON 对象，不要 markdown 代码块，不要任何解释：",
    '{"word":"原词","phonetic":"/音标/","senses":[{"pos":"n.","def":"释义"}]}',
    "要求：音标只对单词给出，未知则留空；每个义项单独一条，按常用程度排序，最多 8 条；pos 使用词典缩写（n. / v. / adj. / adv. / prep. / conj. / pron. / phr. 等）；def 精炼，不超过 40 个汉字；不要编造生僻义项。"
  ].join("\n");

  return callChat(system, word, settings);
}

function parseLookup(raw, word) {
  const text = String(raw || "").trim();
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const body = fenced ? fenced[1].trim() : text;
  const startBrace = body.indexOf("{");
  const endBrace = body.lastIndexOf("}");
  const startBracket = body.indexOf("[");
  const endBracket = body.lastIndexOf("]");
  const arrayFirst =
    startBracket !== -1 &&
    endBracket > startBracket &&
    (startBrace === -1 || startBracket < startBrace);
  const sliced = arrayFirst
    ? body.slice(startBracket, endBracket + 1)
    : startBrace !== -1 && endBrace > startBrace
      ? body.slice(startBrace, endBrace + 1)
      : "";

  if (sliced) {
    try {
      const data = JSON.parse(sliced);
      const rawSenses = Array.isArray(data) ? data : Array.isArray(data?.senses) ? data.senses : [];
      const senses = rawSenses
        .map((sense) => ({
          pos: String(sense?.pos || "").trim().slice(0, 16),
          def: String(sense?.def || sense?.meaning || "").trim().slice(0, 120)
        }))
        .filter((sense) => sense.def)
        .slice(0, 8);

      if (senses.length > 0) {
        return {
          word: String(data?.word || word).trim().slice(0, WORD_MAX),
          phonetic: String(data?.phonetic || "").trim().slice(0, 60),
          senses
        };
      }
    } catch {
      // 解析失败时退化为纯文本释义。
    }
  }

  return { word, phonetic: "", senses: [{ pos: "", def: text.slice(0, 240) }] };
}

async function requestTranslations(texts, settings, persona, termInstruction) {
  try {
    return await callModel(texts, settings, persona, termInstruction);
  } catch (error) {
    if (error.code === "PARSE" && texts.length > 1) {
      const output = [];
      for (const text of texts) {
        const [value] = await callModel([text], settings, persona, termInstruction);
        output.push(value);
      }
      return output;
    }
    throw error;
  }
}

function requestUrl(baseUrl) {
  const trimmed = baseUrl.replace(/\/+$/, "");
  return /\/chat\/completions$/i.test(trimmed) ? trimmed : `${trimmed}/chat/completions`;
}

async function callChat(system, user, settings) {
  const endpoint = activeEndpoint(settings);
  const headers = { "Content-Type": "application/json" };
  if (endpoint.apiKey) headers.Authorization = `Bearer ${endpoint.apiKey}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 90000);
  let response;

  try {
    response = await fetch(requestUrl(endpoint.baseUrl), {
      method: "POST",
      headers,
      body: JSON.stringify({
        model: endpoint.model,
        temperature: endpoint.temperature,
        stream: false,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user }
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

  return content;
}

async function callModel(texts, settings, persona, termInstruction) {
  const system = [
    persona.prompt,
    termInstruction,
    `目标语言：${settings.targetLang}`,
    "输入是一个 JSON 字符串数组。请逐条翻译，输出等长的 JSON 字符串数组，顺序与输入完全一致。只输出 JSON 数组本身，不要 markdown 代码块，不要任何解释。"
  ]
    .filter(Boolean)
    .join("\n\n");

  const content = await callChat(system, JSON.stringify(texts), settings);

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

  const [text] = await callModel(["Hello, world."], settings, activePersona(settings), "");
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
