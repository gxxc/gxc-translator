const TERM_LIMIT = 40;
const CJK = /[\u2E80-\u9FFF\u3040-\u30FF\uAC00-\uD7AF\uF900-\uFAFF]/;

let cache = { key: "", latin: null, cjk: [] };

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function compileLatin(terms) {
  const sorted = [...terms].sort((a, b) => b.source.length - a.source.length);
  const alternatives = sorted.map((term) => {
    const body = escapeRegExp(term.source);
    const head = /^[a-z0-9]/i.test(term.source) ? "\\b" : "";
    const tail = /[a-z0-9]$/i.test(term.source) ? "(?:s|es|ed|ing|'s)?\\b" : "";
    return `${head}${body}${tail}`;
  });

  const map = new Map(sorted.map((term) => [term.source.toLowerCase(), term]));
  const suffixes = ["'s", "ing", "ed", "es", "s"];

  return {
    re: new RegExp(alternatives.join("|"), "gi"),
    lookup(value) {
      if (map.has(value)) return map.get(value);
      for (const suffix of suffixes) {
        if (value.length <= suffix.length || !value.endsWith(suffix)) continue;
        const stem = value.slice(0, -suffix.length);
        if (map.has(stem)) return map.get(stem);
      }
      return null;
    }
  };
}

function index(dictionary) {
  const key = dictionary.map((term) => `${term.source}\u0000${term.target}`).join("\u0001");
  if (cache.key === key) return cache;

  const latin = [];
  const cjk = [];
  for (const term of dictionary) {
    if (!term?.source) continue;
    if (CJK.test(term.source)) cjk.push(term);
    else latin.push(term);
  }

  cache = {
    key,
    latin: latin.length > 0 ? compileLatin(latin) : null,
    cjk
  };
  return cache;
}

export function matchTerms(texts, dictionary) {
  if (!Array.isArray(dictionary) || dictionary.length === 0) return [];

  const haystack = texts.join("\n");
  const table = index(dictionary);
  const hits = new Map();

  const record = (term, at) => {
    const key = term.source.toLowerCase();
    const found = hits.get(key);
    if (!found || at < found.at) hits.set(key, { term, at });
  };

  for (const term of table.cjk) {
    const at = haystack.indexOf(term.source);
    if (at !== -1) record(term, at);
  }

  if (table.latin) {
    table.latin.re.lastIndex = 0;
    let match;
    while ((match = table.latin.re.exec(haystack))) {
      const term = table.latin.lookup(match[0].toLowerCase());
      if (term) record(term, match.index);
    }
  }

  return [...hits.values()]
    .sort((a, b) => a.at - b.at)
    .slice(0, TERM_LIMIT)
    .map((hit) => hit.term);
}

export function buildTermInstruction(terms) {
  if (terms.length === 0) return "";

  const keep = terms
    .filter((term) => term.mode !== "translate")
    .map((term) => term.source);
  const fixed = terms
    .filter((term) => term.mode === "translate" && term.target)
    .map((term) => `${term.source} → ${term.target}`);

  if (keep.length === 0 && fixed.length === 0) return "";

  const lines = ["术语表（优先级最高，覆盖人设卡中的任何风格要求；词条以大小写或复数形式出现时按同一词条处理）："];
  if (keep.length > 0) lines.push(`保持原文、不翻译：${keep.join("、")}`);
  if (fixed.length > 0) lines.push(`必须使用指定译法：${fixed.join("；")}`);
  return lines.join("\n");
}
