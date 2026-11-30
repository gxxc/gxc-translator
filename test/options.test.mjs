import test from "node:test";
import assert from "node:assert/strict";
import { buildMdx, memoryFile } from "./helpers/mdx-fixture.mjs";
import { FakeIndexedDB } from "./helpers/fake-indexeddb.mjs";
import { createDictionaryStore } from "../src/lib/dictionary-store.js";

const OPTIONS_URL = new URL("../src/options/options.js", import.meta.url);

const LONG_COLUMN_HTML = [
  '<link href="LM5style.css" rel="stylesheet" type="text/css" />',
  '<div class="entry_content">',
  '<div class="Entry head"><span class="Sense"><span class="DEF">apple</span></span></div>',
  "</div>"
].join("");

const nodes = new Map();
function node(id = "") {
  if (!nodes.has(id)) nodes.set(id, newNode(id));
  return nodes.get(id);
}

function newNode(id = "") {
  let text = "";
  return {
    id,
    value: "",
    className: "",
    hidden: false,
    disabled: false,
    checked: false,
    style: {},
    dataset: {},
    children: [],
    listeners: {},
    get textContent() {
      return text;
    },
    set textContent(value) {
      text = value;
      if (value === "") this.children = [];
    },
    addEventListener(type, handler) {
      (this.listeners[type] ||= []).push(handler);
    },
    append(...children) {
      this.children.push(...children);
    },
    appendChild(child) {
      this.children.push(child);
      return child;
    },
    focus() {},
    querySelector: () => null
  };
}

const storageState = { settings: {} };
function resetNodes() {
  nodes.clear();
}
function settle() {
  return new Promise((resolve) => setTimeout(resolve, 10));
}
function storedItems() {
  return node("storedDictionaries").children.filter((child) =>
    String(child.className).includes("dictionary-item")
  );
}
function headOf(item) {
  return item.children[0];
}

const fixture = memoryFile(buildMdx([{ key: "apple", html: LONG_COLUMN_HTML }]), "LDOCE.mdx");
const directory = {
  name: "LDOCE",
  async *values() {
    yield { kind: "file", getFile: async () => fixture };
  },
  async getFileHandle() {
    return { getFile: async () => fixture };
  },
  async queryPermission() {
    return "granted";
  }
};

globalThis.window = globalThis;
globalThis.document = {
  getElementById: (id) => node(id),
  createElement: () => newNode()
};
globalThis.indexedDB = new FakeIndexedDB();
globalThis.chrome = {
  storage: {
    local: {
      async get() {
        return { settings: { ...storageState.settings } };
      },
      async set(patch) {
        storageState.settings = { ...storageState.settings, ...patch.settings };
      }
    }
  }
};
globalThis.showDirectoryPicker = async () => directory;

async function loadOptions() {
  resetNodes();
  await import(`${OPTIONS_URL.href}?case=${Math.random()}`);
  await settle();
}

async function seedDictionary(id, name) {
  const store = createDictionaryStore();
  await store.add(
    {
      id,
      name,
      mdxName: `${name}.mdx`,
      mddName: "",
      dirHandle: null,
      pathHint: "",
      entryCount: 1,
      audio: false,
      importedAt: Date.now(),
      status: "ok"
    },
    { keys: ["apple"] }
  );
}

test("scans a dictionary directory and offers the Longman pair for import", async () => {
  await import(OPTIONS_URL.href);
  const picker = node("pickDictionary");
  const click = picker.listeners.click?.[0];
  assert.equal(typeof click, "function");

  await click();

  const hint = node("dictionaryHint");
  const results = node("dictionaryResults");
  const [item] = results.children;
  const [label, detail] = item.children;
  const [checkbox, name, status] = label.children;

  assert.doesNotMatch(detail.textContent, /读取失败|探测失败/);
  assert.doesNotMatch(hint.textContent, /格式暂不支持|读取词典失败/);
  assert.equal(name.textContent, "LDOCE");
  assert.equal(status.textContent, "可导入");
  assert.equal(checkbox.disabled, false);
  assert.equal(checkbox.checked, true);
  assert.match(detail.textContent, /MDX：LDOCE\.mdx/);

  const confirm = node("dictionaryConfirm");
  assert.equal(confirm.hidden, false);
  assert.match(node("confirmDictionary").textContent, /确认导入：LDOCE/);
});

test("reports a read failure instead of claiming an unsupported format", async () => {
  await import(OPTIONS_URL.href);
  const brokenFixture = memoryFile(new TextEncoder().encode("not an mdx"), "Broken.mdx");
  const brokenDirectory = {
    name: "Broken",
    async *values() {
      yield { kind: "file", getFile: async () => brokenFixture };
    },
    async getFileHandle() {
      return { getFile: async () => brokenFixture };
    }
  };
  const original = globalThis.showDirectoryPicker;
  globalThis.showDirectoryPicker = async () => brokenDirectory;
  try {
    await node("pickDictionary").listeners.click[0]();
  } finally {
    globalThis.showDirectoryPicker = original;
  }

  const hint = node("dictionaryHint");
  assert.match(hint.textContent, /读取词典失败/);
  assert.doesNotMatch(hint.textContent, /格式暂不支持/);
  assert.equal(node("dictionaryConfirm").hidden, true);
});

test("shows the direct-ai item even when no dictionary is imported", async () => {
  storageState.settings = {};
  await loadOptions();

  const [item] = storedItems();
  assert.ok(item, "expected the direct-ai item to be rendered");
  assert.equal(item.dataset.directAi, "true");
  const [, title] = headOf(item).children;
  assert.equal(title.textContent, "不用本地词典");
  assert.equal(headOf(item).children[0].checked, true);

  const hint = node("storedDictionaries").children.find(
    (child) => !String(child.className).includes("dictionary-item")
  );
  assert.equal(hint.textContent, "尚未导入本地词典。");
});

test("selecting direct ai clears the active dictionary but keeps the imported list", async () => {
  await seedDictionary("one", "朗文");
  await seedDictionary("two", "剑桥");
  const store = createDictionaryStore();
  await store.setActive("one");

  await loadOptions();
  assert.deepEqual(
    storedItems().map((item) => item.dataset.id),
    ["direct-ai", "one", "two"]
  );
  assert.equal(storedItems()[1].className.includes("active"), true);

  await headOf(storedItems()[0]).children[0].listeners.change[0]();
  await settle();

  assert.equal(await store.activeId(), "");
  const after = storedItems();
  assert.equal(after[0].className.includes("active"), true);
  assert.equal(after[1].className.includes("active"), false);
  assert.deepEqual(
    after.slice(1).map((item) => item.dataset.id),
    ["one", "two"]
  );
});
