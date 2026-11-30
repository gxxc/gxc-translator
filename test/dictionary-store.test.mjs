import test from "node:test";
import assert from "node:assert/strict";
import { createDictionaryStore } from "../src/lib/dictionary-store.js";
import { createImporter } from "../src/lib/dictionary-import.js";

class FakeRequest {
  constructor(result, fail) {
    this.result = result;
    this.error = fail;
  }
}

class FakeStore {
  constructor(database, name, keyPath) {
    this.database = database;
    this.name = name;
    this.keyPath = keyPath;
  }

  get(key) {
    const values = this.database.data[this.name];
    return dispatch(new FakeRequest(keyPathValue(this.keyPath, values.get(key))));
  }

  getAll() {
    const values = [...this.database.data[this.name].values()];
    return dispatch(new FakeRequest(values.map((item) => keyPathValue(this.keyPath, item))));
  }

  put(value, key) {
    const values = this.database.data[this.name];
    const stored = keyPathValue(this.keyPath, value);
    const storedKey = this.keyPath ? stored[this.keyPath] : key;
    if (!storedKey && storedKey !== 0) throw new Error("DataError");
    values.set(storedKey, stored);
    return new FakeRequest(storedKey);
  }

  delete(key) {
    this.database.data[this.name].delete(key);
    return new FakeRequest(undefined);
  }
}

function keyPathValue(keyPath, value) {
  return value && typeof value === "object" ? { ...value } : value;
}

function dispatch(request) {
  queueMicrotask(() => {
    if (request.error) request.onerror?.();
    else request.onsuccess?.();
  });
  return request;
}

class FakeDatabase {
  constructor(data) {
    this.data = data;
    this.objectStoreNames = { contains: (name) => name === "dictionaries" || name === "indexes" };
  }

  transaction(names) {
    const storeNames = Array.isArray(names) ? names : [names];
    const stores = Object.fromEntries(
      storeNames.map((name) => [name, new FakeStore(this, name, name === "dictionaries" ? "id" : "")])
    );
    const transaction = {
      objectStore: (name) => stores[name],
      objectStoreNames: stores,
      error: null
    };
    return new Proxy(transaction, {
      set(target, property, value) {
        target[property] = value;
        if (property === "oncomplete") queueMicrotask(() => value());
        return true;
      }
    });
  }

  close() {}
}

class FakeIndexedDB {
  constructor() {
    this.data = { dictionaries: new Map(), indexes: new Map() };
  }

  open() {
    const database = new FakeDatabase(this.data);
    const request = new FakeRequest(database);
    queueMicrotask(() => {
      request.onupgradeneeded?.();
      request.onsuccess?.();
    });
    return request;
  }
}

function fakeStorage() {
  const values = new Map([["settings", { settings: { activeDictionaryId: "" } }]]);
  return {
    values,
    async get(key) {
      return { [key]: values.get(key) };
    },
    async set(patch) {
      Object.entries(patch).forEach(([key, value]) => values.set(key, value));
    }
  };
}

function meta(id, name = `Dictionary ${id}`) {
  return {
    id,
    name,
    mdxName: `${name}.mdx`,
    mddName: "",
    dirHandle: { name: "dictionary-directory" },
    pathNote: "",
    entryCount: 2,
    audio: false
  };
}

test("stores dictionary metadata and indexes", async () => {
  const store = createDictionaryStore({ indexedDB: new FakeIndexedDB(), storage: fakeStorage() });
  await store.add(meta("one"), { keys: ["apple"] });
  await store.add(meta("two"), { keys: ["banana"] });

  assert.deepEqual((await store.list()).map((item) => item.id), ["one", "two"]);
  assert.equal((await store.get("one")).name, "Dictionary one");
  assert.deepEqual((await store.get("one")).dirHandle, { name: "dictionary-directory" });
  assert.deepEqual(await store.getIndex("two"), { keys: ["banana"] });
  await store.setActive("two");
  assert.equal(await store.activeId(), "two");

  await store.update("two", { entryCount: 9 });
  assert.equal((await store.get("two")).entryCount, 9);

  await store.remove("two");
  assert.equal(await store.get("two"), undefined);
  assert.equal(await store.getIndex("two"), undefined);
  assert.equal(await store.activeId(), "one");

  await store.remove("one");
  assert.equal(await store.activeId(), "");
});

test("removes partial records after import failure", async () => {
  const storage = fakeStorage();
  const store = createDictionaryStore({ indexedDB: new FakeIndexedDB(), storage });
  await store.add(meta("broken"), { keys: ["partial"] });
  await store.setActive("broken");
  const importer = createImporter({
    store,
    scanner: async () => {
      throw new Error("scan failed");
    }
  });

  await assert.rejects(
    importer({ id: "broken", name: "Broken", mdxHandle: { name: "a.mdx" } }),
    /scan failed/
  );
  assert.equal(await store.get("broken"), undefined);
  assert.equal(await store.getIndex("broken"), undefined);
  assert.equal(await store.activeId(), "");
});

test("preserves an existing dictionary when rescan fails", async () => {
  const store = createDictionaryStore({ indexedDB: new FakeIndexedDB(), storage: fakeStorage() });
  const original = meta("existing");
  await store.add(original, { keys: ["apple"] });
  const importer = createImporter({
    store,
    scanner: async () => {
      throw new Error("scan failed");
    }
  });

  await assert.rejects(
    importer(
      { id: "existing", name: original.name, mdxHandle: { name: original.mdxName } },
      { preserveExisting: true }
    ),
    /scan failed/
  );
  assert.deepEqual(await store.get("existing"), original);
  assert.deepEqual(await store.getIndex("existing"), { keys: ["apple"] });
});

test("cancels an import before scanning", async () => {
  const controller = new AbortController();
  const store = createDictionaryStore({ indexedDB: new FakeIndexedDB(), storage: fakeStorage() });
  const importer = createImporter({
    store,
    scanner: async (_request, _onProgress, signal) => {
      assert.equal(signal.aborted, true);
      const error = new Error("导入已取消");
      error.name = "AbortError";
      throw error;
    }
  });

  controller.abort();
  await assert.rejects(
    importer({ id: "cancel", name: "Cancel", mdxHandle: { name: "a.mdx" } }, { signal: controller.signal }),
    /导入已取消/
  );
  assert.equal(await store.get("cancel"), undefined);
});
