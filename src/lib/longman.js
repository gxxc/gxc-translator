import { resourceKey } from "./mdict.js";

const ENTITY_PATTERN = /&(?:amp|#38|lt|#60|gt|#62|quot|#34|apos|#39|nbsp|#160);/gi;

function decodeEntities(value) {
  return String(value || "").replace(ENTITY_PATTERN, (entity) => {
    const lower = entity.toLowerCase();
    if (lower === "&amp;" || lower === "&#38;") return "&";
    if (lower === "&lt;" || lower === "&#60;") return "<";
    if (lower === "&gt;" || lower === "&#62;") return ">";
    if (lower === "&quot;" || lower === "&#34;") return '"';
    if (lower === "&apos;" || lower === "&#39;") return "'";
    return " ";
  });
}

function attributes(tag) {
  const values = {};
  for (const match of tag.matchAll(/([^\s=/]+)\s*=\s*("([^"]*)"|'([^']*)')/g)) {
    values[match[1].toLowerCase()] = decodeEntities(match[3] ?? match[4] ?? "");
  }
  return values;
}

function elementSlice(html, match, tagName) {
  let depth = 1;
  const lowerTag = `<${tagName}`;
  const closer = `</${tagName}`;
  let position = match.index + match[0].length;
  while (position < html.length && depth > 0) {
    const open = html.indexOf(lowerTag, position);
    const close = html.indexOf(closer, position);
    if (close < 0) return null;
    if (open >= 0 && open < close) {
      depth += 1;
      position = open + lowerTag.length;
    } else {
      depth -= 1;
      position = close + closer.length;
    }
  }
  const end = html.indexOf(">", position);
  return end < 0 ? null : { start: match.index, end: end + 1 };
}

function collectNodes(html, tagName, start = 0, end = html.length, offset = 0) {
  const open = new RegExp("<" + tagName + "(\\s[^>]*)?>", "gi");
  open.lastIndex = start;
  const nodes = [];
  let match;
  while ((match = open.exec(html)) && match.index < end) {
    const range = elementSlice(html, match, tagName);
    if (!range) break;
    open.lastIndex = range.end;
    const node = {
      start: range.start,
      end: range.end,
      absoluteStart: offset + range.start,
      absoluteEnd: offset + range.end,
      attrs: attributes(match[1] || ""),
      html: html.slice(range.start, range.end),
    };
    nodes.push(node, ...collectNodes(node.html, tagName, match[0].length, node.html.length, offset + range.start));
  }
  return nodes;
}

function matchingNodes(html, tagName, predicate, max = Infinity) {
  return collectNodes(html, tagName).filter(predicate).slice(0, max);
}

function hasClass(node, className) {
  return node.attrs.class?.split(/\s+/).includes(className) ?? false;
}

function className(node) {
  return node.attrs.class || "";
}

function textNodes(html, start, end) {
  const text = [];
  let position = start;
  while (position < end) {
    const open = html.indexOf("<", position);
    if (open < 0 || open >= end) break;
    if (html[open + 1] === "!") {
      const close = html.indexOf("-->", open + 4);
      position = close < 0 ? end : close + 3;
      continue;
    }
    const close = html.indexOf(">", open + 1);
    if (close < 0 || close >= end) break;
    const tag = html.slice(open, close + 1);
    if (/^<(script|style)\b/i.test(tag)) {
      const name = /^<(\w+)/i.exec(tag)[1];
      const blockEnd = html.indexOf(`</${name}`, close + 1);
      position = blockEnd < 0 ? end : blockEnd;
      continue;
    }
    if (/^<img\b/i.test(tag)) {
      position = close + 1;
      continue;
    }
    const nextOpen = html.indexOf("<", close + 1);
    const nextClose = html.indexOf("</", close + 1);
    const stop = nextClose < 0 || (nextOpen >= 0 && nextOpen < nextClose) ? nextOpen : nextClose;
    const boundary = Math.min(end, stop < 0 ? end : stop);
    if (boundary > close + 1) {
      text.push(decodeEntities(html.slice(close + 1, boundary)));
    }
    position = boundary < end ? boundary : end;
  }
  return text;
}

function textSegments(node) {
  return textNodes(node.html, 0, node.html.length)
    .map((value) => value.replace(/\s+/g, " ").trim())
    .filter(Boolean)
}

function textFrom(node) {
  return textSegments(node).join(" ");
}

function normalizedTexts(node) {
  const text = textFrom(node);
  return text ? [text] : [];
}

function extractAudio(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  const attribute = /(?:data-src-mp3|data-src|href|src)\s*=\s*["']([^"']+)["']/i.exec(raw);
  const source = attribute ? attribute[1] : raw;
  return resourceKey(source);
}

function speakerAudios(html, start, end) {
  const audio = {};
  const tags = html.slice(start, end).match(/<(?:a|audio|span)\b[^>]*>/gi) || [];
  for (const tag of tags) {
    const attrs = attributes(tag.replace(/^<[a-z]+/i, ""));
    if (!/\bspeaker\b/i.test(attrs.class || "")) continue;
    const value = attrs["data-src-mp3"] || attrs["data-src"] || attrs.href || attrs.src;
    if (!value) continue;
    const key = resourceKey(value);
    const sourceKey = String(value);
    if (/\bame(?:pron)?\b/i.test(attrs.class) || /ameProns/i.test(sourceKey)) audio.us = key;
    else if (/\bbre(?:pron)?\b/i.test(attrs.class) || /breProns/i.test(sourceKey)) audio.uk = key;
  }
  return audio;
}

function labels(head) {
  const values = [];
  const add = (value) => {
    if (value && !values.includes(value)) values.push(value);
  };
  for (const node of matchingNodes(head.html, "span", (node) => /\bFREQ\b/.test(className(node)))) {
    const [text] = normalizedTexts(node);
    add(text);
  }
  const level = matchingNodes(head.html, "span", (node) => /\bLEVEL\b/.test(className(node)), 1)[0];
  if (level) {
    const title = level.attrs.title || "";
    const cefr = title.match(/\b(A1|A2|B1|B2|C1|C2)\b/i);
    if (cefr) add(cefr[1].toUpperCase());
  }
  return values;
}

function exampleFromNode(node) {
  const audioTag = /<a\b[^>]*class=["'][^"']*\bexafile\b[^>]*>[\s\S]*?<\/a>/i.exec(node.html);
  const audio = audioTag ? extractAudio(audioTag[0]) : "";
  const englishNode = matchingNodes(node.html, "span", (child) => /\benglish\b/.test(className(child)), 1)[0];
  const zhNode = matchingNodes(node.html, "span", (child) => /\bcn_txt\b/.test(className(child)), 1)[0];
  const chineseStart = englishNode?.html.search(/<span\b[^>]*\bcn_txt\b/i);
  const englishSource = englishNode && chineseStart >= 0 ? { html: englishNode.html.slice(0, chineseStart) } : englishNode || node;
  const en = textFrom(englishSource);
  const zh = zhNode ? textFrom(zhNode) : "";
  if (!en && !zh) return undefined;
  return { en: en || "", zh: zh || "", ...(audio ? { audio } : {}) };
}

function senseFromNode(node) {
  const definitions = matchingNodes(node.html, "span", (child) => /\bDEF\b/.test(className(child)), 2)
    .map((child) => normalizedTexts(child)[0])
    .filter(Boolean);
  if (!definitions.length) return null;
  const signpostNode = matchingNodes(node.html, "span", (child) => /\bSIGNPOST\b/.test(className(child)), 1)[0];
  const signpost = signpostNode ? normalizedTexts(signpostNode)[0] : "";
  const exampleNode = matchingNodes(node.html, "span", (child) => /\bEXAMPLE\b/.test(className(child)), 1)[0];
  const example = exampleNode ? exampleFromNode(exampleNode) : undefined;
  const sense = {
    ...(signpost ? { signpost } : {}),
    defEn: definitions[0],
    defZh: definitions[1] || "",
    labels: [],
  };
  if (example && (example.en || example.zh)) sense.example = example;
  return sense;
}

function entryRange(html) {
  const nodes = matchingNodes(html, "span", (node) => hasClass(node, "ldoceEntry") && hasClass(node, "Entry"), 1);
  const node = nodes[0];
  return nodes.length ? { start: node.start, end: node.end, absoluteStart: node.absoluteStart, absoluteEnd: node.absoluteEnd, html: node.html } : null;
}

const POS_ALIASES = {
  noun: "n.",
  verb: "v.",
  adjective: "adj.",
  adverb: "adv.",
  preposition: "prep.",
  conjunction: "conj.",
  pronoun: "pron.",
  determiner: "det.",
  number: "num.",
  "modal verb": "modal v.",
  "auxiliary verb": "aux v.",
  exclamation: "exclam.",
  "phrasal verb": "phr. v."
};

function normalizePos(value) {
  const text = String(value || "").trim();
  return POS_ALIASES[text.toLowerCase()] || text;
}

function phoneticFromHead(head) {
  const pronNode = matchingNodes(head.html, "a", (node) => hasClass(node, "PronCodes"), 1)[0]
    || matchingNodes(head.html, "span", (node) => hasClass(node, "PronCodes"), 1)[0];
  if (!pronNode) return undefined;
  const uk = textSegments(childSpan(pronNode, "PRON")).join("");
  const usRaw = textSegments(childSpan(pronNode, "AMEVARPRON")).join("").replace(/^\$\s*/, "");
  if (!uk) return undefined;
  return { uk, ...(usRaw ? { us: usRaw } : {}) };
}

function childSpan(parent, cls) {
  const found = matchingNodes(parent.html, "span", (child) => hasClass(child, cls), 1)[0];
  return found || { html: "" };
}

function homographFromNode(head, entry, index) {
  const phonetic = phoneticFromHead(head);
  const posNodes = matchingNodes(head.html, "span", (node) => /\blm5pp_POS\b/.test(className(node)));
  const positions = posNodes.length
    ? posNodes.map((node) => ({
        pos: normalizePos(normalizedTexts(node)[0]),
        start: node.start,
        end: node.end
      }))
    : [{ pos: "", start: 0, end: entry.html.length }];
  const senses = [];
  const seen = new Set();
  const senseLabels = labels(head);
  let cursor = head.absoluteEnd;
  for (const position of positions) {
    const { pos } = position;
    const next = positions[positions.indexOf(position) + 1];
    const nextPosStart = next?.start ?? entry.html.length;
    const nextHead = matchingNodes(entry.html, "span", (node) => hasClass(node, "Head") && node.absoluteStart > cursor, 1)[0];
    const end = Math.min(nextPosStart, nextHead?.start ?? entry.html.length);
    const bodyHtml = entry.html.slice(head.absoluteEnd - entry.start, end);
    for (const node of matchingNodes(bodyHtml, "span", (child) => /\b(?:Sense|Subsense)\b/.test(className(child)))) {
      const sense = senseFromNode(node);
      if (!sense) continue;
      const signature = [sense.signpost || "", sense.defEn, sense.defZh].join("\n");
      if (seen.has(signature)) continue;
      seen.add(signature);
      senses.push({ ...sense, labels: senseLabels });
    }
    if (senses.length) {
      return {
        ...(index ? { index } : {}),
        ...(phonetic ? { phonetic } : {}),
        posGroups: [{ pos, senses }]
      };
    }
    cursor = position.end;
  }
  return null;
}

export function isLongmanEntry(html) {
  return Boolean(entryRange(String(html || "")));
}

export function parseLongmanEntry(html, word) {
  const source = String(html || "");
  const entries = matchingNodes(source, "span", (node) => hasClass(node, "ldoceEntry") && hasClass(node, "Entry"));
  if (!entries.length) return null;
  const homographs = [];
  for (const entryNode of entries) {
    const head = matchingNodes(entryNode.html, "span", (node) => hasClass(node, "Head"))[0];
    if (!head) continue;
    const numberText = matchingNodes(head.html, "span", (node) => /\bHOMNUM\b/.test(className(node)), 1)[0];
    const number = normalizedTexts(numberNode(numberText))[0];
    const homograph = homographFromNode(head, entryNode, Number(number) || 0);
    if (homograph) homographs.push(homograph);
  }
  if (!homographs.length) return null;
  const head = matchingNodes(entries[0].html, "span", (node) => hasClass(node, "Head"))[0];
  const pron = matchingNodes(head.html, "span", (node) => /\bPRON\b/.test(className(node)), 1)[0];
  const phonetic = pron ? normalizedTexts(pron)[0] : "";
  const audio = speakerAudios(head.html, 0, head.html.length);
  return {
    word,
    ...(phonetic ? { phonetic } : {}),
    source: "longman",
    audio,
    homographs,
  };
}

function numberNode(node) {
  return node || { start: 0, end: 0, attrs: {}, html: "" };
}
