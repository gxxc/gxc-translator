function defaultIndexedDB() {
  return globalThis.indexedDB;
}

function defaultStorage() {
  return globalThis.chrome?.storage?.local;
}

function requestValue(request) {
  if (request?.then) return request;
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function transactionDone(transaction) {
  if (transaction?.then) return transaction;
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error || new Error("词典存储事务中断"));
    transaction.onerror = () => reject(transaction.error || new Error("词典存储事务失败"));
  });
}

function waitForOpen(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () =>
      reject(new Error("词典数据库被其他设置页占用，请关闭其他设置页后重试"));
  });
}

const DATABASE_NAME = "gxc-dictionary";
const DATABASE_VERSION = 2;
const REQUIRED_STORES = ["dictionaries", "indexes"];

function createStores(database) {
  if (!database.objectStoreNames.contains("dictionaries")) {
    database.createObjectStore("dictionaries", { keyPath: "id" });
  }
  if (!database.objectStoreNames.contains("indexes")) {
    database.createObjectStore("indexes");
  }
}

function missingStores(database) {
  return REQUIRED_STORES.filter((name) => !database.objectStoreNames.contains(name));
}

export function createDictionaryStore({ indexedDB = defaultIndexedDB(), storage = defaultStorage() } = {}) {
  const openVersion = (version) => {
    const request = indexedDB.open(DATABASE_NAME, version);
    request.onupgradeneeded = () => createStores(request.result);
    return waitForOpen(request);
  };

  const openDatabase = async () => {
    if (!indexedDB) throw new Error("IndexedDB 不可用");
    const database = await openVersion(DATABASE_VERSION);
    const missing = missingStores(database);
    if (missing.length === 0) return database;

    const nextVersion = database.version + 1;
    database.close();
    const repaired = await openVersion(nextVersion);
    const stillMissing = missingStores(repaired);
    if (stillMissing.length > 0) {
      repaired.close();
      throw new Error(`词典数据库缺少 ${stillMissing.join("、")}，请在浏览器设置中清除本站数据后重试`);
    }
    return repaired;
  };

  const withDatabase = async (callback) => {
    const database = await openDatabase();
    try {
      return await callback(database);
    } finally {
      database.close();
    }
  };

  const withStores = async (callback, mode) =>
    withDatabase((database) => {
      const transaction = database.transaction(["dictionaries", "indexes"], mode);
      const result = callback(transaction.objectStore("dictionaries"), transaction.objectStore("indexes"), transaction);
      return transactionDone(transaction).then(() => result);
    });

  const fallbackActive = async () => {
    const all = await list();
    const activeId = all.find((item) => item.status === "ok")?.id || all[0]?.id || "";
    await saveActive(activeId);
    return activeId;
  };

  const saveActive = async (id) => {
    if (!storage) throw new Error("chrome.storage.local 不可用");
    const stored = await storage.get("settings");
    const settings = stored.settings || {};
    await storage.set({ settings: { ...settings, activeDictionaryId: id } });
    return id;
  };

  const bumpRevision = async () => {
    if (!storage) return;
    const stored = await storage.get("settings");
    const settings = stored.settings || {};
    await storage.set({
      settings: {
        ...settings,
        dictionaryRevision: (Number(settings.dictionaryRevision) || 0) + 1
      }
    });
  };

  const list = async () =>
    withDatabase(async (database) =>
      requestValue(database.transaction("dictionaries", "readonly").objectStore("dictionaries").getAll())
    );

  const get = async (id) =>
    withDatabase(async (database) =>
      requestValue(database.transaction("dictionaries", "readonly").objectStore("dictionaries").get(id))
    );

  const getIndex = async (id) =>
    withDatabase(async (database) =>
      requestValue(database.transaction("indexes", "readonly").objectStore("indexes").get(id))
    );

  const add = async (meta, dictionaryIndex) => {
    if (!meta?.id) throw new Error("词典缺少 id");
    const previous = await get(meta.id);
    await withStores((dictionaries, indexes) => {
      dictionaries.put(meta);
      indexes.put(dictionaryIndex, meta.id);
    }, "readwrite");
    if (previous) return meta;
    await bumpRevision();
    const all = await list();
    if (all.length === 1) await saveActive(meta.id);
    return meta;
  };

  const update = async (id, patch) => {
    const current = await get(id);
    if (!current) throw new Error("词典不存在");
    const next = { ...current, ...patch, id };
    await withDatabase((database) => {
      const transaction = database.transaction("dictionaries", "readwrite");
      transaction.objectStore("dictionaries").put(next);
      return transactionDone(transaction);
    });
    return next;
  };

  const remove = async (id) => {
    const current = await get(id);
    if (!current) return false;
    await withStores((dictionaries, indexes) => {
      dictionaries.delete(id);
      indexes.delete(id);
    }, "readwrite");
    const active = await activeId();
    if (active === id) await fallbackActive();
    await bumpRevision();
    return true;
  };

  const activeId = async () => {
    if (!storage) throw new Error("chrome.storage.local 不可用");
    const stored = await storage.get("settings");
    return stored.settings?.activeDictionaryId || "";
  };

  const pruneDuplicates = async () => {
    const all = await list();
    const active = await activeId();
    const groups = new Map();
    for (const item of all) {
      const key = `${String(item.mdxName || "").toLowerCase()}\u0000${Number(item.mdxSize) || 0}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(item);
    }

    let removed = 0;
    for (const group of groups.values()) {
      if (group.length < 2) continue;
      const keep = group.find((item) => item.id === active) || group[0];
      for (const item of group) {
        if (item.id === keep.id) continue;
        await remove(item.id);
        removed += 1;
      }
    }
    return removed;
  };

  const setActive = async (id) => {
    const dictionary = await get(id);
    if (!dictionary) throw new Error("词典不存在");
    return saveActive(id);
  };

  const clearActive = async () => saveActive("");

  const select = async (id) => (id ? setActive(id) : clearActive());

  return { list, get, add, remove, update, getIndex, activeId, setActive, clearActive, select, pruneDuplicates };
}
