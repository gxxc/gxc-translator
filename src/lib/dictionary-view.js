import { formatSize } from "./dictionaries.js";

export function phoneticRowsFromText(text) {
  const ipa = String(text || "").replace(/^\/|\/$/g, "").trim();
  return ipa
    ? { uk: [{ ipa, pos: [] }], us: [], showTags: { uk: false, us: false } }
    : { uk: [], us: [], showTags: { uk: false, us: false } };
}

export function phoneticRows(entry) {
  const homographs = Array.isArray(entry?.homographs) ? entry.homographs : [];
  const rowsFor = (accent) => {
    const rows = [];
    const byIpa = new Map();
    for (const homograph of homographs) {
      const ipa = String(homograph?.phonetic?.[accent] || "").trim();
      if (!ipa) continue;
      const pos = String(homograph?.posGroups?.[0]?.pos || "").split("(")[0].trim();
      const existing = byIpa.get(ipa);
      if (existing) {
        if (pos && !existing.pos.includes(pos)) existing.pos.push(pos);
      } else {
        const row = { ipa, pos: pos ? [pos] : [] };
        rows.push(row);
        byIpa.set(ipa, row);
      }
    }
    return rows;
  };
  const uk = rowsFor("uk");
  const us = rowsFor("us");
  return { uk, us, showTags: { uk: uk.length > 1, us: us.length > 1 } };
}

export function describeDictionary(meta) {
  const status = String(meta?.status || "unknown");
  const statusText =
    status === "ok" ? "正常" : status === "needsPermission" ? "需要重新授权" : status;
  const entryCount = Number(meta?.entryCount) || 0;
  const size = (Number(meta?.mdxSize) || 0) + (Number(meta?.mddSize) || 0);

  return {
    status,
    statusText,
    files: [
      `MDX：${meta?.mdxName || "未记录"}`,
      meta?.mddName ? `MDD：${meta.mddName}` : "MDD：无"
    ].join(" · "),
    summary: `${entryCount.toLocaleString()} 词条 · ${formatSize(size)}`,
    audio: meta?.audio ? "音频：有" : "音频：无"
  };
}

export function sortDictionaries(list, activeId) {
  return [...(Array.isArray(list) ? list : [])].sort((left, right) => {
    if ((left.id === activeId) !== (right.id === activeId)) return left.id === activeId ? -1 : 1;
    return 0;
  });
}

export function canActivate(meta) {
  return Boolean(meta?.id) && meta.status === "ok";
}

export function dictionaryOptions(list) {
  const dictionaries = Array.isArray(list) ? list : [];
  if (dictionaries.length === 0) {
    return [{ value: "", label: "无本地词典", disabled: true, danger: false, directAi: false }];
  }
  if (!dictionaries.some(canActivate)) {
    return [{ value: "", label: "无可用词典", disabled: true, danger: false, directAi: false }];
  }

  const directAi = {
    value: "",
    label: "不用本地词典（直接 AI）",
    disabled: false,
    danger: false,
    directAi: true
  };

  const toOption = (meta) => {
    const available = canActivate(meta);
    return {
      value: String(meta?.id || ""),
      label: `${meta?.name || meta?.id || "未命名词典"}${available ? "" : "（需重新授权）"}`,
      disabled: !available,
      danger: !available,
      directAi: false
    };
  };
  const available = dictionaries.filter(canActivate);
  const unavailable = dictionaries.filter((meta) => !canActivate(meta));

  return [directAi, ...available.map(toOption), ...unavailable.map(toOption)];
}

export function resolveSelection(options, activeId) {
  const list = Array.isArray(options) ? options : [];
  const matched = list.find((option) => option.value === activeId);
  if (matched) return matched.value;
  return list[0]?.value ?? "";
}
