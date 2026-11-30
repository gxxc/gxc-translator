import { openMdict } from "./mdict.js";

const EXTENSIONS = new Map([
  [".mdx", "mdx"],
  [".mdd", "mdd"]
]);

function extension(name) {
  const dot = name.lastIndexOf(".");
  if (dot <= 0) return "";
  return name.slice(dot).toLowerCase();
}

export function pairDictionaryFiles(files) {
  const grouped = new Map();

  for (const file of files) {
    const kind = EXTENSIONS.get(extension(file.name));
    if (!kind) continue;
    const key = file.name.slice(0, -extension(file.name).length).toLowerCase();
    if (!grouped.has(key)) grouped.set(key, {});
    const group = grouped.get(key);
    if (!group[kind]) group[kind] = { name: file.name, size: file.size };
  }

  return [...grouped]
    .filter(([, group]) => Boolean(group.mdx))
    .map(([key, group]) => ({
      key,
      name: group.mdx.name.slice(0, -extension(group.mdx.name).length),
      mdx: group.mdx,
      mdd: group.mdd,
      audio: Boolean(group.mdd)
    }))
    .sort((left, right) => left.name.localeCompare(right.name));
}

export function probeStructure(html) {
  const source = String(html || "");
  const hasMarker = (name) => new RegExp(`class="[^"]*\\b${name}\\b`).test(source);
  return hasMarker("Entry") && hasMarker("Sense") && hasMarker("DEF") ? "longman" : "unsupported";
}

export function formatSize(bytes) {
  const units = ["B", "KB", "MB", "GB"];
  let value = Math.max(0, Number(bytes) || 0);
  let unit = 0;
  while (value >= 1000 && unit < units.length - 1) {
    value /= 1000;
    unit += 1;
  }
  return `${value >= 100 ? Math.round(value) : value >= 10 ? Math.round(value * 10) / 10 : Math.round(value * 100) / 100} ${units[unit]}`;
}
