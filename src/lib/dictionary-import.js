import { createDictionaryStore } from "./dictionary-store.js";
const STAGES = ["读取头部", "建 key 索引", "建记录索引", "保存"];

export function createImporter({ store = createDictionaryStore(), scanner = scannerWorker } = {}) {
  return async function importDictionary(request, options = {}) {
    const { onProgress = () => {}, signal, preserveExisting = false } = options;
    const id = request.id || crypto.randomUUID();
  const dirHandle = request.dirHandle || null;
    const meta = {
      id,
      name: request.name,
      mdxName: request.mdxHandle.name,
      mddName: request.mddHandle?.name || "",
      dirHandle,
      mdxHandle: request.mdxHandle || null,
      mddHandle: request.mddHandle || null,
      pathNote: request.pathNote || "",
      mdxSize: request.mdxSize || 0,
      mddSize: request.mddSize || 0,
      entryCount: 0,
      audio: Boolean(request.mddHandle),
      format: request.format || "longman",
      importedAt: Date.now(),
      verifiedAt: Date.now(),
      status: "ok"
    };

    const progress = (value) => onProgress(value);
    const canceled = new Error("导入已取消");
    canceled.name = "AbortError";

    try {
      progress({ stage: STAGES[0], percent: 0 });
      const result = await scanner(request, progress, signal);

      if (signal?.aborted) throw canceled;
      meta.entryCount = result.index.entryCount;
      meta.audio = Boolean(result.index.audio);
      progress({ stage: STAGES[2], percent: 95 });
      await store.add(meta, result.index);
      await store.setActive(id);
      progress({ stage: STAGES[3], percent: 100 });
      return meta;
    } catch (error) {
      if (!preserveExisting) await store.remove(id);
      throw error;
    } finally {
    }
  };
}

async function scannerWorker(request, onProgress, signal) {
  const worker = new Worker(new URL("../workers/dictionary-index.js", import.meta.url), { type: "module" });
  const [mdxFile, mddFile] = await Promise.all([
    request.mdxHandle.getFile(),
    request.mddHandle?.getFile()
  ]);
  const onAbort = () => worker.terminate();
  signal?.addEventListener("abort", onAbort, { once: true });

  try {
    return await new Promise((resolve, reject) => {
      worker.onmessage = (event) => {
        const data = event.data;
        if (data.type === "progress") {
          onProgress(data.progress);
        } else if (data.type === "done") {
          resolve({ index: data.index });
        } else {
          reject(new Error(data.error || "词典扫描失败"));
        }
      };
      worker.onerror = () => reject(new Error("词典扫描失败"));
      worker.postMessage({ mdxFile, mddFile, hasMdd: Boolean(mddFile) });
    });
  } finally {
    signal?.removeEventListener("abort", onAbort);
    worker.terminate();
  }
}

export { STAGES };
