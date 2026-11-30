import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, openSync, readSync, statSync } from "node:fs";
import { index, openMdict, openMdictFromIndex, resourceKey } from "../src/lib/mdict.js";

const REAL_DIR = "D:\\欧路词典库\\1.朗文当代5双解版本带发音(推荐)";
const REAL_MDX = process.env.GXC_MDX || `${REAL_DIR}\\LDOCE5++ V 1-35.mdx`;
const REAL_MDD = process.env.GXC_MDD || `${REAL_DIR}\\LDOCE5++ V 1-35.mdd`;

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

function block(payload) {
  return join([u32(0), u32(0), payload]);
}

function buildMdx(records) {
  const header = utf16(
    `<Dictionary GeneratedByEngineVersion="2.0" RequiredEngineVersion="2.0" Encrypted="0" Encoding="UTF-8" KeyCaseSensitive="No" Title="Fixture" Description="fixture"/>`
  );
  const offsets = [];
  let total = 0;
  for (const item of records) {
    offsets.push(total);
    total += new TextEncoder().encode(item.html).length;
  }

  const keyPayload = join(
    records.map((item, index) =>
      join([u64(offsets[index]), new TextEncoder().encode(item.key), new Uint8Array([0])])
    )
  );
  const keyBlock = block(keyPayload);

  const recordPayload = join(records.map((item) => new TextEncoder().encode(item.html)));
  const recordBlock = block(recordPayload);

  const first = new TextEncoder().encode(records[0].key);
  const last = new TextEncoder().encode(records[records.length - 1].key);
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
  const info = block(infoItem);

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

function memoryFile(bytes) {
  return {
    size: bytes.length,
    slice(start, end) {
      return bytes.slice(start, end);
    }
  };
}

function diskFile(path) {
  const fd = openSync(path, "r");
  const stats = statSync(path);
  let read = 0;
  return {
    size: stats.size,
    readBytes: () => read,
    slice(start, end) {
      read += end - start;
      const buffer = Buffer.alloc(end - start);
      readSync(fd, buffer, 0, end - start, start);
      return new Uint8Array(buffer);
    }
  };
}

test("reads keys and records from a plain MDX", async () => {
  const file = memoryFile(
    buildMdx([
      { key: "apple", html: "<div>apple body</div>" },
      { key: "apples", html: "@@@LINK=apple" },
      { key: "banana", html: "<div>banana body</div>" }
    ])
  );
  const dict = await openMdict(file);
  assert.equal(dict.entryCount, 3);
  assert.deepEqual(dict.keys(), ["apple", "apples", "banana"]);
  assert.equal(await dict.record("apple"), "<div>apple body</div>");
  assert.equal(await dict.record("missing"), null);
});

test("follows @@@LINK and matches keys case-insensitively", async () => {
  const dict = await openMdict(
    memoryFile(
      buildMdx([
        { key: "apple", html: "<div>apple body</div>" },
        { key: "apples", html: "@@@LINK=apple\r\n\u0000" },
        { key: "banana", html: "<div>banana body</div>" }
      ])
    )
  );
  const resolved = await dict.resolve("Apples");
  assert.equal(resolved.key, "apple");
  assert.equal(resolved.html, "<div>apple body</div>");
  assert.equal(dict.has("APPLE"), true);
  assert.equal(await dict.resolve("kiwi"), null);
});

test("keeps @@LINK chains short and reports missing targets", async () => {
  const dict = await openMdict(
    memoryFile(
      buildMdx([
        { key: "a", html: "@@@LINK=b" },
        { key: "b", html: "@@@LINK=c" },
        { key: "c", html: "@@@LINK=d" },
        { key: "d", html: "@@@LINK=e" },
        { key: "e", html: "<div>deep</div>" }
      ])
    )
  );
  assert.equal(await dict.resolve("a"), null);
  assert.equal((await dict.resolve("b")).key, "e");
});

test("maps sound paths onto MDD resource keys", () => {
  assert.equal(resourceKey("sound://media/english/ameProns/above1.mp3"), "\\media\\english\\ameProns\\above1.mp3");
  assert.equal(resourceKey("data-src-mp3=\"media/english/ameProns/above1.mp3\""), "\\media\\english\\ameProns\\above1.mp3");
  assert.equal(resourceKey("\\media\\english\\ameProns\\above1.mp3"), "\\media\\english\\ameProns\\above1.mp3");
});

test("reads the real LDOCE5++ dictionary", { skip: !existsSync(REAL_MDX) }, async () => {
  const file = diskFile(REAL_MDX);
  const dict = await openMdict(file);
  assert.equal(dict.entryCount, 236547);
  assert.equal(dict.info.version, "2.0");
  const apple = await dict.record("apple");
  assert.match(apple, /^<link href="LM5style_vanilla\.css"/);
  assert.equal(apple.length, 45020);
  const resolved = await dict.resolve("apples");
  assert.equal(resolved.key, "apple");
  assert.ok(resolved.html.includes("apple"));
  assert.ok(file.readBytes() < 5 * 1024 * 1024);
});

test("reads mp3 bytes from the real MDD", { skip: !existsSync(REAL_MDD) }, async () => {
  const file = diskFile(REAL_MDD);
  const dict = await openMdict(file);
  assert.equal(dict.entryCount, 183927);
  const key = resourceKey("sound://media/english/ameProns/above1.mp3");
  assert.equal(dict.hasResource(key), true);
  const bytes = await dict.resource(key);
  assert.ok(bytes.length > 1000);
  assert.equal(bytes[0], 0xff);
  assert.equal(bytes[1] & 0xe0, 0xe0);
});

test("serializes an index and rebuilds the same reader", async () => {
  const file = memoryFile(
    buildMdx([
      { key: "apple", html: "<div>apple body</div>" },
      { key: "apples", html: "@@@LINK=apple" },
      { key: "banana", html: "<div>banana body</div>" }
    ])
  );
  const original = await openMdict(file);
  const serialized = JSON.parse(JSON.stringify(original.index));
  const rebuilt = openMdictFromIndex(file, serialized);

  assert.equal(rebuilt.entryCount, 3);
  assert.deepEqual(rebuilt.keys(), ["apple", "apples", "banana"]);
  assert.deepEqual(rebuilt.index, serialized);
  assert.equal(await rebuilt.record("apple"), "<div>apple body</div>");
  assert.deepEqual(await rebuilt.resolve("Apples"), { key: "apple", html: "<div>apple body</div>" });
  assert.equal(rebuilt.has("APPLE"), original.has("APPLE"));
  assert.equal(await rebuilt.record("missing"), null);
  assert.ok(JSON.stringify(serialized).length < 2000);
});

test("creates the same compact index from the helper", async () => {
  const file = memoryFile(
    buildMdx([
      { key: "apple", html: "<div>apple body</div>" },
      { key: "banana", html: "@@@LINK=apple" }
    ])
  );
  const compact = await index(file);
  const rebuilt = openMdictFromIndex(file, compact);
  assert.deepEqual(compact.keys, ["apple", "banana"]);
  assert.deepEqual(compact.compressed.length, 2);
  assert.deepEqual(compact.expanded.length, 2);
  assert.deepEqual(await rebuilt.resolve("banana"), { key: "apple", html: "<div>apple body</div>" });
});
