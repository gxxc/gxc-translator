import { activeEndpoint } from "./defaults.js";
import { parseDictionaryEntry } from "./dictionary-entry.js";

const WORD_MAX = 80;
const CJK = /[\u2E80-\u9FFF\u3040-\u30FF\uAC00-\uD7AF\uF900-\uFAFF]/;

export function normalizeQuery(text) {
  const value = String(text || "")
    .replace(/\s+/g, " ")
    .replace(/^[^\p{L}\p{N}\p{Pc}]+/u, "")
    .replace(/[^\p{L}\p{N}\p{Pc}]+$/u, "")
    .trim();
  return value && value.length <= WORD_MAX ? value : "";
}

export async function lookupWord(text, deps) {
  const word = normalizeQuery(text);
  if (!word) return { ok: false, code: "tooLong" };
  if (CJK.test(word) || word.split(" ").length > 4) return { ok: false, code: "notWord" };

  const settings = deps.normalizeSettings
    ? deps.normalizeSettings(await deps.loadSettings())
    : await deps.loadSettings();
  const dictionaryId = await deps.dictionary.activeId();
  const meta = dictionaryId ? await deps.dictionary.get?.(dictionaryId) : null;
  const format = meta?.format || "longman";
  const cacheKey = dictionaryId
    ? [format, dictionaryId, word].join("\u0000")
    : ["ai", activeEndpoint(settings)?.id || "", settings.targetLang, word].join("\u0000");
  const cached = deps.cache.get(cacheKey);
  if (cached) return { ok: true, entry: cached };

  if (dictionaryId) {
    const reader = await deps.openReader(dictionaryId);
    if (!reader) return { ok: false, code: "needsPermission" };

    const resolved = await reader.resolve(word);
    if (resolved) {
      const parsed = parseDictionaryEntry(resolved.html, resolved.key, format);
      if (parsed) {
        const entry = {
          ...parsed,
          dictionaryId,
          ...(resolved.key.toLowerCase() === word.toLowerCase() ? {} : { redirectFrom: word })
        };
        setCache(deps.cache, cacheKey, entry);
        return { ok: true, entry };
      }
    }

    if (!settings.aiFallback) return { ok: false, code: "notFound" };
  }

  try {
    const entry = { ...(await deps.askAi(word, settings)), source: "ai" };
    setCache(deps.cache, cacheKey, entry);
    return { ok: true, entry };
  } catch (error) {
    return { ok: false, code: "error", error: error?.message || String(error) };
  }
}

function setCache(cache, key, value) {
  cache.set(key, value);
  while (cache.size > 120) cache.delete(cache.keys().next().value);
}
