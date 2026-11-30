import test from "node:test";
import assert from "node:assert/strict";
import { createDictionaryStore } from "../src/lib/dictionary-store.js";
import { createImporter } from "../src/lib/dictionary-import.js";
import { FakeIndexedDB } from "./helpers/fake-indexeddb.mjs";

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

test("clears the active dictionary", async () => {
  const store = createDictionaryStore({ indexedDB: new FakeIndexedDB(), storage: fakeStorage() });
  await store.add(meta("one"), { keys: ["apple"] });
  await store.add(meta("two"), { keys: ["banana"] });
  await store.setActive("two");

  await store.clearActive();

  assert.equal(await store.activeId(), "");
});

test("clearing the active dictionary never auto-selects another", async () => {
  const store = createDictionaryStore({ indexedDB: new FakeIndexedDB(), storage: fakeStorage() });
  await store.add(meta("one"), { keys: ["apple"] });
  await store.add(meta("two"), { keys: ["banana"] });
  await store.setActive("one");

  await store.clearActive();
  assert.equal(await store.activeId(), "");

  await store.clearActive();
  assert.equal(await store.activeId(), "");
});

test("clearing an active dictionary that no longer exists does not throw", async () => {
  const storage = fakeStorage();
  storage.values.set("settings", { settings: { activeDictionaryId: "gone" } });
  const store = createDictionaryStore({ indexedDB: new FakeIndexedDB(), storage });

  await store.clearActive();

  assert.equal(await store.activeId(), "");
});

test("selects a dictionary or clears it through a single entry point", async () => {
  const store = createDictionaryStore({ indexedDB: new FakeIndexedDB(), storage: fakeStorage() });
  await store.add(meta("one"), { keys: ["apple"] });

  assert.equal(await store.select("one"), "one");
  assert.equal(await store.activeId(), "one");

  assert.equal(await store.select(""), "");
  assert.equal(await store.activeId(), "");
});

test("creates the object stores when upgrading a database that has none", async () => {
  const indexedDB = new FakeIndexedDB();
  indexedDB.databases.set("gxc-dictionary", { version: 1, stores: new Map(), keyPaths: new Map() });
  const store = createDictionaryStore({ indexedDB, storage: fakeStorage() });

  await store.add(meta("legacy"), { keys: ["apple"] });

  assert.deepEqual((await store.list()).map((item) => item.id), ["legacy"]);
});

test("repairs a database opened at the current version without the stores", async () => {
  const indexedDB = new FakeIndexedDB();
  indexedDB.databases.set("gxc-dictionary", { version: 2, stores: new Map(), keyPaths: new Map() });
  const store = createDictionaryStore({ indexedDB, storage: fakeStorage() });

  await store.add(meta("repaired"), { keys: ["apple"] });

  assert.deepEqual((await store.list()).map((item) => item.id), ["repaired"]);
  assert.equal(indexedDB.databases.get("gxc-dictionary").version, 3);
});

test("prunes duplicate dictionaries keeping the active one", async () => {
  const storage = fakeStorage();
  const store = createDictionaryStore({ indexedDB: new FakeIndexedDB(), storage });
  const first = { ...meta("first"), mdxName: "LDOCE.mdx", mdxSize: 1000 };
  const second = { ...meta("second"), mdxName: "LDOCE.mdx", mdxSize: 1000 };
  const other = { ...meta("other"), mdxName: "Other.mdx", mdxSize: 2000 };
  await store.add(first, { keys: ["apple"] });
  await store.add(second, { keys: ["apple"] });
  await store.add(other, { keys: ["banana"] });
  await store.setActive("second");

  assert.equal(await store.pruneDuplicates(), 1);
  assert.deepEqual((await store.list()).map((item) => item.id).sort(), ["other", "second"]);
  assert.equal(await store.activeId(), "second");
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
