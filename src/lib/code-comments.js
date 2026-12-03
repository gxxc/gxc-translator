(() => {
  const MARKERS = /^([ \t]*)(\/\/|<!--|\/\*|--|#|;)(.*)$/;
  const DIRECTIVE_START = /^\s*(?:include|define|ifdef|ifndef|endif|pragma|undef)\b/;
  const DIRECTIVE_JOINED = /^(?:if|elif|else|endif)\b/;
  const DIRECTIVE_SPACED = /^\s+(?:if|elif)\b\s*(?:defined\b|!|\(|-?\d|[A-Z_][A-Z0-9_]*\b)/;
  const DIRECTIVE_ELSE = /^\s+else\s*$/;
  const DIRECTIVE_DIAG = /^\s*(?:error|warning)\s*["<]/;
  const CJK = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af]/;
  const URL_ONLY = /^(?:https?:\/\/|www\.)\S+$/i;
  const URL = /(?:https?:\/\/|www\.)[^\s<>"'`]+/gi;
  const TRAILING = /[.,;:!?)\]]+$/;
  const BATCH_SIZE = 20;

  function parseLine(line, index) {
    const match = MARKERS.exec(String(line ?? ""));
    if (!match) return null;

    const [, indent, marker, rest] = match;
    const directive =
      rest.startsWith("!") ||
      DIRECTIVE_START.test(rest) ||
      DIRECTIVE_JOINED.test(rest) ||
      DIRECTIVE_SPACED.test(rest) ||
      DIRECTIVE_ELSE.test(rest) ||
      DIRECTIVE_DIAG.test(rest);
    if (marker === "#" && directive) return null;

    let body;
    let closer = "";

    if (marker === "<!--") {
      const html = /^\s?(.*?)\s*-->\s*$/.exec(rest);
      if (!html) return null;
      body = html[1];
      closer = " -->";
    } else if (marker === "/*") {
      const block = /^\s?(.*?)\s*\*\/\s*$/.exec(rest);
      if (!block) return null;
      body = block[1];
      closer = " */";
    } else {
      body = rest;
      if (marker === "--" && /^[-\s]*$/.test(rest)) return null;
    }

    body = body.replace(/^[ \t]/, "").trimEnd();
    if (!body) return null;
    if (CJK.test(body)) return null;
    if (body.replace(/[^A-Za-z]/g, "").length < 2) return null;
    if (URL_ONLY.test(body)) return null;

    const { masked, tokens } = maskUrls(body);

    return { index, indent, marker, closer, body, masked, tokens };
  }

  function maskUrls(text) {
    const tokens = [];
    const masked = text.replace(URL, (raw) => {
      const tail = TRAILING.exec(raw);
      const suffix = tail ? tail[0] : "";
      const url = suffix ? raw.slice(0, -suffix.length) : raw;
      tokens.push(url);
      return `{{${tokens.length}}}${suffix}`;
    });
    return { masked, tokens };
  }

  function restoreUrls(text, tokens) {
    const seen = new Set();
    let ok = true;

    const restored = String(text).replace(/\{\{\s*(\d+)\s*\}\}/g, (raw, digits) => {
      const position = Number(digits);
      if (position < 1 || position > tokens.length || seen.has(position)) {
        ok = false;
        return raw;
      }
      seen.add(position);
      return tokens[position - 1];
    });

    if (seen.size !== tokens.length) ok = false;
    return { text: restored, ok };
  }

  function planComments(lines) {
    const entries = [];
    for (let index = 0; index < lines.length; index += 1) {
      const entry = parseLine(lines[index], index);
      if (entry) entries.push(entry);
    }

    const batches = [];
    for (let start = 0; start < entries.length; start += BATCH_SIZE) {
      batches.push(entries.slice(start, start + BATCH_SIZE));
    }

    return { entries, batches };
  }

  function formatLine(entry, text) {
    return `${entry.indent}${entry.marker} ${text}${entry.closer}`;
  }

  function buildEdits(entries, translations, mode) {
    const edits = [];

    entries.forEach((entry, position) => {
      const raw = translations?.[position];
      if (typeof raw !== "string") return;

      const cleaned = raw.replace(/\s+/g, " ").trim();
      if (!cleaned) return;

      const { text, ok } = restoreUrls(cleaned, entry.tokens);
      if (!ok) return;

      if (mode === "translation") {
        edits.push({ index: entry.index, replaceBody: text });
      } else {
        edits.push({ index: entry.index, insertLine: formatLine(entry, text) });
      }
    });

    return edits;
  }

  globalThis.__gxcCodeComments = {
    planComments,
    buildEdits,
    maskUrls,
    restoreUrls
  };
})();
