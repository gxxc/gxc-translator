import { index as buildIndex, openMdict } from "../lib/mdict.js";

async function resourceKeys(file, hasMdd) {
  if (!hasMdd) return [];
  const reader = await openMdict(file);
  return reader.keys();
}

self.onmessage = async (event) => {
  const { mdxFile, mddFile, hasMdd } = event.data || {};
  try {
    self.postMessage({ type: "progress", progress: { stage: "读取头部", percent: 4 } });
    const index = await buildIndex(mdxFile);
    self.postMessage({ type: "progress", progress: { stage: "建 key 索引", percent: 45 } });
    self.postMessage({ type: "progress", progress: { stage: "建记录索引", percent: 78 } });
    const resourceList = await resourceKeys(mddFile, hasMdd);
    self.postMessage({
      type: "done",
      index: {
        ...index,
        resourceKeys: resourceList,
        audio: hasMdd
      }
    });
  } catch (error) {
    self.postMessage({ type: "error", error: error.message || String(error) });
  }
};
