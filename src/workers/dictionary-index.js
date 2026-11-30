import { index as buildIndex } from "../lib/mdict.js";

self.onmessage = async (event) => {
  const { mdxFile, mddFile, hasMdd } = event.data || {};
  try {
    self.postMessage({ type: "progress", progress: { stage: "读取头部", percent: 4 } });
    const index = await buildIndex(mdxFile);
    self.postMessage({ type: "progress", progress: { stage: "建 key 索引", percent: 45 } });
    self.postMessage({ type: "progress", progress: { stage: "建记录索引", percent: 78 } });
    const mddIndex = hasMdd ? await buildIndex(mddFile) : null;
    self.postMessage({
      type: "done",
      index: {
        ...index,
        mddIndex,
        audio: Boolean(mddIndex)
      }
    });
  } catch (error) {
    self.postMessage({ type: "error", error: error.message || String(error) });
  }
};
