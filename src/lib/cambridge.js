import { resourceKey } from "./mdict.js";

const ENTITY = /&(?:amp|lt|gt|quot|apos|nbsp|#\d+);/gi;
const ROMAN = ["Ⅰ", "Ⅱ", "Ⅲ", "Ⅳ", "Ⅴ", "Ⅵ", "Ⅶ", "Ⅷ", "Ⅸ", "Ⅹ"];
const SENSE_MARK = /<font style="color:darkred;[^"]*">\s*►?\s*<\/font>/i;
const NUMBER_MARK = /color:darkred;font-weight:bold;">\s*\d+\s*<\/span>/i;
const POS_MARK = /background-color:\s*#3F7373;">\s*([^<]+?)\s*<\/span>/i;
const HEAD_POS = /<font color="green"><b>((?:modal )?(?:noun|verb|adjective|adverb|preposition|conjunction|pronoun|determiner|exclamation|prefix|suffix|number))<\/b><\/font>/i;
const LABEL_MARK = /<font color="mediumvioletred"><b>\(([^)]+)\)<\/b><\/font>/i;
const GRAY = /<font color="gray">\s*»/i;

function decodeEntities(value) {
  return String(value || "").replace(ENTITY, (entity) => {
    const lower = entity.toLowerCase();
    if (lower === "&amp;") return "&";
    if (lower === "&lt;") return "<";
    if (lower === "&gt;") return ">";
    if (lower === "&quot;") return '"';
    if (lower === "&apos;") return "'";
    if (lower === "&nbsp;") return " ";
    const code = /^&#(\d+);$/.exec(lower);
    return code ? String.fromCodePoint(Number(code[1])) : " ";
  });
}

function textOf(html) {
  return decodeEntities(String(html || "").replace(/<[^>]*>/g, " "))
    .replace(/[\u00a0\s]+/g, " ")
    .trim();
}

function headAudio(line) {
  const audio = {};
  for (const match of String(line).matchAll(/href="sound:\/\/([^"]+)"/gi)) {
    const name = match[1];
    const key = resourceKey(`sound://${name}`);
    if (!key) continue;
    if (/^uk/i.test(name)) audio.uk = key;
    else audio.us = key;
  }
  return audio;
}

function phoneticsFromLine(line) {
  const values = [...textOf(line).matchAll(/\/([^/]{1,40})\//g)]
    .map((match) => match[1].trim())
    .filter(Boolean);
  if (!values.length) return undefined;
  return { uk: values[0], us: values[1] || values[0] };
}

function cleanDefinition(html) {
  const withoutCodes = String(html).replace(/<font color="green">[\s\S]*?<\/font>/gi, " ");
  return textOf(withoutCodes)
    .replace(/^►\s*/, "")
    .replace(/^\s*\[[^\]]*\]\s*/, "")
    .replace(/[:：]\s*$/, "")
    .trim();
}

export function parseCambridgeEntry(html, word) {
  const source = String(html || "");
  if (!/<font size="\+1"/.test(source)) return null;

  const headMatch = source.match(/<b><font size="\+1">([^<]+)<\/font><\/b>/);
  const headword = textOf(headMatch?.[1]) || word;
  const lines = source.split(/\r?\n/);

  let phonetic = "";
  let audio = {};
  let headPos = "";
  for (const line of lines) {
    if (!/sound:\/\//.test(line)) continue;
    audio = headAudio(line);
    const plain = textOf(line);
    const found = plain.match(/\/([^/]{1,40})\//);
    if (found) phonetic = `/${found[1].trim()}/`;
    const pos = HEAD_POS.exec(line);
    if (pos) headPos = textOf(pos[1]).toLowerCase();
    if (phonetic && Object.keys(audio).length) break;
  }

  const homographs = [];
  let pendingPhonetic;
  let current = null;
  let group = null;
  let sense = null;
  let extra = false;
  let pendingPos = headPos;

  const beginHomograph = (index) => {
    current = { index, ...(pendingPhonetic ? { phonetic: pendingPhonetic } : {}), posGroups: [] };
    homographs.push(current);
    group = null;
    sense = null;
    extra = false;
  };

  const ensureGroup = () => {
    if (!current) beginHomograph(0);
    if (!group) {
      group = { pos: pendingPos, senses: [] };
      current.posGroups.push(group);
    }
    return group;
  };

  for (const line of lines) {
    if (/sound:\/\//.test(line)) pendingPhonetic = phoneticsFromLine(line) || pendingPhonetic;

    const roman = ROMAN.findIndex((symbol) => line.includes(`>${symbol}</b>`));
    if (roman >= 0) beginHomograph(roman + 1);

    const pos = POS_MARK.exec(line);
    if (pos) {
      const label = LABEL_MARK.exec(line);
      pendingPos = [textOf(pos[1]), label ? `(${textOf(label[1])})` : ""].filter(Boolean).join(" ");
      group = current ? { pos: pendingPos, senses: [] } : null;
      if (group) current.posGroups.push(group);
      sense = null;
      extra = false;
      continue;
    }

    const numbered = NUMBER_MARK.exec(line);
    if (numbered) {
      const definition = cleanDefinition(line.slice(numbered.index + numbered[0].length));
      if (!definition) continue;
      ensureGroup();
      sense = { defEn: definition, defZh: "" };
      group.senses.push(sense);
      extra = false;
      continue;
    }

    if (SENSE_MARK.test(line)) {
      const definition = cleanDefinition(line.replace(SENSE_MARK, " "));
      if (!definition) continue;
      ensureGroup();
      sense = { defEn: definition, defZh: "" };
      group.senses.push(sense);
      extra = false;
      continue;
    }

    if (/Extra Examples/i.test(line)) {
      extra = true;
      continue;
    }

    if (GRAY.test(line) && sense && !extra && !sense.example) {
      const at = line.indexOf("»");
      const example = textOf(line.slice(at + 1));
      if (example) sense.example = { en: example };
    }
  }

  const usable = homographs
    .map((homograph) => ({
      index: homograph.index,
      ...(homograph.phonetic ? { phonetic: homograph.phonetic } : {}),
      posGroups: homograph.posGroups.filter((item) => item.senses.length > 0)
    }))
    .filter((homograph) => homograph.posGroups.length > 0);

  if (!usable.length) return null;

  return {
    word: headword,
    ...(phonetic ? { phonetic } : {}),
    source: "cambridge",
    audio,
    homographs: usable
  };
}
