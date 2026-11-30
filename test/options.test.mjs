import test from "node:test";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

const OPTIONS_URL = new URL("../src/options/options.js", import.meta.url);

function u16(value) {
  const bytes = new Uint8Array(2);
  new DataView(bytes.buffer).setUint16(0, value, false);
  return bytes;
}

function u32(value) {
  const bytes = new Uint8Array(4);
  new DataView(bytes.buffer).setUint32(0, value, false);
  return bytes;
}

function u64(value) {
  const bytes = new Uint8Array(8);
  new DataView(bytes.buffer).setBigUint64(0, BigInt(value), false);
  return bytes;
}

function utf16(text) {
  const bytes = new Uint8Array(text.length * 2);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < text.length; i += 1) view.setUint16(i * 2, text.charCodeAt(i), true);
  return bytes;
}

function join(parts) {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    bytes.set(part, offset);
    offset += part.length;
  }
  return bytes;
}

function chunk(payload) {
  return join([u32(0), u32(0), payload]);
}

const LONG_COLUMN_HTML = [
  '<link href="LM5style.css" rel="stylesheet" type="text/css" />',
  '<div class="entry_content">',
  '<div class="Entry head"><span class="Sense"><span class="DEF">apple</span></span></div>',
  "</div>"
].join("");

function buildMdx(records) {
  const header = utf16(
    '<Dictionary GeneratedByEngineVersion="2.0" RequiredEngineVersion="2.0" Encrypted="0" Encoding="UTF-8" KeyCaseSensitive="No" Title="Fixture"/>'
  );
  const encoder = new TextEncoder();
  const offsets = [];
  let total = 0;
  for (const item of records) {
    offsets.push(total);
    total += encoder.encode(item.html).length;
  }

  const keyPayload = join(
    records.map((item, index) => join([u64(offsets[index]), encoder.encode(item.key), new Uint8Array([0])]))
  );
  const recordPayload = join(records.map((item) => encoder.encode(item.html)));
  const first = encoder.encode(records[0].key);
  const last = encoder.encode(records[records.length - 1].key);
  const keyBlock = chunk(keyPayload);
  const recordBlock = chunk(recordPayload);

  const infoItem = join([
    u64(records.length),
    u16(first.length),
    first,
    new Uint8Array([0]),
    u16(last.length),
    last,
    new Uint8Array([0]),
    u64(keyBlock.length),
    u64(keyPayload.length)
  ]);
  const info = chunk(infoItem);
  const recordInfo = join([
    u64(1),
    u64(records.length),
    u64(16),
    u64(recordBlock.length),
    u64(recordBlock.length),
    u64(recordPayload.length)
  ]);

  return join([
    u32(header.length),
    header,
    u32(0),
    u64(1),
    u64(records.length),
    u64(infoItem.length),
    u64(info.length),
    u64(keyBlock.length),
    u32(0),
    info,
    keyBlock,
    recordInfo,
    recordBlock
  ]);
}

function memoryFile(name, bytes) {
  return {
    name,
    size: bytes.length,
    slice(start, end) {
      return bytes.slice(start, end);
    }
  };
}

function fakeIndexedDB() {
  return {
    open() {
      const request = {};
      const transaction = {
        objectStore: () => ({ getAll: () => ({}), get: () => ({}), put: () => ({}), delete: () => ({}) })
      };
      const database = {
        objectStoreNames: { contains: () => true },
        transaction() {
          const created = { ...transaction, objectStore: transaction.objectStore };
          setTimeout(() => created.oncomplete?.(), 0);
          return created;
        },
        close() {}
      };
      setTimeout(() => {
        request.result = database;
        request.onsuccess?.();
      }, 0);
      return request;
    }
  };
}

const nodes = new Map();
function node(id = "") {
  if (nodes.has(id)) return nodes.get(id);
  const created = {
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
  nodes.set(id, created);
  return created;
}

const fixture = memoryFile("LDOCE.mdx", buildMdx([{ key: "apple", html: LONG_COLUMN_HTML }]));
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
  createElement: () => node(`node-${nodes.size + 1}`)
};
globalThis.indexedDB = fakeIndexedDB();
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
  const detail = results.children.map((item) => item.children[1]?.textContent || "").join(" | ");

  assert.doesNotMatch(detail, /探测失败/);
  assert.doesNotMatch(hint.textContent, /格式暂不支持/);
  assert.equal(node("dictionaryConfirm").hidden, false);
  assert.match(detail, /MDX：LDOCE\.mdx/);
});
