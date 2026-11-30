import test from "node:test";
import assert from "node:assert/strict";
import { formatSize, pairDictionaryFiles, probeStructure } from "../src/lib/dictionaries.js";
import { canActivate, describeDictionary, sortDictionaries } from "../src/lib/dictionary-view.js";

test("pairs mdx and mdd files without case sensitivity", () => {
  const files = [
    { name: "LDOCE.MDX", size: 10 },
    { name: "ldoce.MdD", size: 20 }
  ];
  assert.deepEqual(pairDictionaryFiles(files), [
    { key: "ldoce", name: "LDOCE", mdx: { name: "LDOCE.MDX", size: 10 }, mdd: { name: "ldoce.MdD", size: 20 }, audio: true }
  ]);
});

test("pairs mixed extension orders and accepts missing mdd", () => {
  const files = [
    { name: "Second.mdd", size: 30 },
    { name: "First.mdx", size: 40 },
    { name: "Second.mdx", size: 50 }
  ];
  const pairs = pairDictionaryFiles(files);
  assert.deepEqual(pairs.map((entry) => entry.name), ["First", "Second"]);
  assert.equal(pairs[0].audio, false);
  assert.equal(pairs[0].mdd, undefined);
});

test("ignores isolated mdd files and unsupported extensions", () => {
  const files = [
    { name: "Only.mdd", size: 10 },
    { name: "Nope.css", size: 20 },
    { name: "No.mdx2", size: 30 }
  ];
  assert.equal(pairDictionaryFiles(files).length, 0);
});

test("keeps the first file when names collide after lowering", () => {
  const files = [
    { name: "Same.mdx", size: 10 },
    { name: "same.mdx", size: 20 },
    { name: "Same.mdd", size: 30 },
    { name: "same.mdd", size: 40 }
  ];
  const pairs = pairDictionaryFiles(files);
  assert.equal(pairs.length, 1);
  assert.equal(pairs[0].mdx.size, 10);
  assert.equal(pairs[0].mdd.size, 30);
});

test("probes only the required Longman structure markers", () => {
  assert.equal(probeStructure('<span class="Entry head"><span class="Sense"><span class="DEF">apple</span></span></span>'), "longman");
  assert.equal(probeStructure('<div class="Entry"><div class="Sense">apple</div></div>'), "unsupported");
  assert.equal(probeStructure("<div>unsupported</div>"), "unsupported");
});

test("formats byte sizes", () => {
  assert.equal(formatSize(0), "0 B");
  assert.equal(formatSize(1023), "1.02 KB");
  assert.equal(formatSize(2048000), "2.05 MB");
  assert.equal(formatSize(1_200_000_000), "1.2 GB");
});

test("describes dictionary metadata for display", () => {
  const view = describeDictionary({
    id: "one",
    status: "needsPermission",
    mdxName: "LDOCE.mdx",
    mddName: "LDOCE.mdd",
    mdxSize: 195_000_000,
    mddSize: 5_000_000,
    entryCount: 236_547,
    audio: true
  });

  assert.equal(view.status, "needsPermission");
  assert.equal(view.statusText, "需要重新授权");
  assert.equal(view.files, "MDX：LDOCE.mdx · MDD：LDOCE.mdd");
  assert.equal(view.summary, "236,547 词条 · 200 MB");
  assert.equal(view.audio, "音频：有");
});

test("sorts active dictionaries first and gates activation", () => {
  const list = [
    { id: "one", status: "needsPermission" },
    { id: "two", status: "ok" }
  ];
  const sorted = sortDictionaries(list, "two");

  assert.deepEqual(sorted.map((item) => item.id), ["two", "one"]);
  assert.equal(canActivate(sorted[0]), true);
  assert.equal(canActivate(sorted[1]), false);
  assert.equal(canActivate({}), false);
});
