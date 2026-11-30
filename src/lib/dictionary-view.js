import { formatSize } from "./dictionaries.js";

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
