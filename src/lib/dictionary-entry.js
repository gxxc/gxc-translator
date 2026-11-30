import { parseLongmanEntry } from "./longman.js";
import { parseCambridgeEntry } from "./cambridge.js";

export function parseDictionaryEntry(html, word, format) {
  if (format === "longman") {
    const parsed = parseLongmanEntry(html, word);
    if (parsed) return parsed;
  }
  if (format === "cambridge") {
    const parsed = parseCambridgeEntry(html, word);
    if (parsed) return parsed;
  }
  return rawEntry(html, word);
}

function rawEntry(html, word) {
  const source = String(html || "");
  if (!/<[a-z][\s\S]*>/i.test(source)) return null;
  return { word, source: "dictionary", html: source };
}
