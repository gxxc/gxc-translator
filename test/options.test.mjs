import test from "node:test";
import assert from "node:assert/strict";
import { buildMdx, memoryFile } from "./helpers/mdx-fixture.mjs";
import { FakeIndexedDB } from "./helpers/fake-indexeddb.mjs";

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
  return {
    id,
    value: "",
    textContent: "",
    className: "",
    hidden: false,
    disabled: false,
    checked: false,
    style: {},
    dataset: {},
    children: [],
    listeners: {},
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
        return { settings: {} };
      },
      async set() {}
    }
  }
};
globalThis.showDirectoryPicker = async () => directory;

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
