import { resourceKey } from "./mdict.js";

export async function resolveAudio({ key, dictionaryId } = {}, { openReader, activeId }) {
  const id = dictionaryId || (await activeId());
  if (!id) return { ok: false, error: "没有当前词典" };

  const reader = await openReader(id);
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
