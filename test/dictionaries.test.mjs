import test from "node:test";
import assert from "node:assert/strict";
import { formatSize, pairDictionaryFiles } from "../src/lib/dictionaries.js";
import {
  canActivate,
  phoneticRows,
  phoneticRowsFromText,
  describeDictionary,
  dictionaryOptions,
  resolveSelection,
  sortDictionaries
} from "../src/lib/dictionary-view.js";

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

test("shows a single disabled placeholder when no dictionaries exist", () => {
  assert.deepEqual(dictionaryOptions([]), [
    { value: "", label: "无本地词典", disabled: true, danger: false, directAi: false }
  ]);
});

test("shows a single disabled placeholder when every dictionary is unavailable", () => {
  const options = dictionaryOptions([
    { id: "one", name: "朗文", status: "needsPermission" },
    { id: "two", name: "剑桥", status: "needsPermission" }
  ]);
  assert.deepEqual(options, [
    { value: "", label: "无可用词典", disabled: true, danger: false, directAi: false }
  ]);
});

test("lists direct AI first, then available dictionaries, then unavailable ones without needing an active id", () => {
  const options = dictionaryOptions([
    { id: "broken", name: "朗文", status: "needsPermission" },
    { id: "ok", name: "剑桥", status: "ok" }
  ]);
  assert.deepEqual(options, [
    { value: "", label: "不用本地词典（直接 AI）", disabled: false, danger: false, directAi: true },
    { value: "ok", label: "剑桥", disabled: false, danger: false, directAi: false },
    { value: "broken", label: "朗文（需重新授权）", disabled: true, danger: true, directAi: false }
  ]);
});

const selectableOptions = dictionaryOptions([
  { id: "one", name: "朗文", status: "ok" },
  { id: "two", name: "剑桥", status: "ok" }
]);

test("selects the dictionary matching the active id", () => {
  assert.equal(resolveSelection(selectableOptions, "two"), "two");
});

test("keeps direct AI selected when the active id is empty", () => {
  assert.equal(resolveSelection(selectableOptions, ""), "");
});

test("falls back to direct AI when the active id points at a missing dictionary", () => {
  assert.equal(resolveSelection(selectableOptions, "deleted"), "");
});

test("falls back to the placeholder when an empty list is selected from", () => {
  assert.equal(resolveSelection(dictionaryOptions([]), "one"), "");
});

const recordEntry = {
  word: "record",
  homographs: [
    { index: 1, phonetic: { uk: "ˈrekɔːd", us: "-ərd" }, posGroups: [{ pos: "n.", senses: [{ defEn: "a" }] }] },
    { index: 2, phonetic: { uk: "rɪˈkɔːd", us: "-ɔːrd" }, posGroups: [{ pos: "v.", senses: [{ defEn: "b" }] }] }
  ]
};

const bankEntry = {
  word: "bank",
  homographs: [
    { index: 1, phonetic: { uk: "bæŋk" }, posGroups: [{ pos: "n.", senses: [{ defEn: "a" }] }] },
    { index: 2, posGroups: [{ pos: "v.", senses: [{ defEn: "b" }] }] }
  ]
};

test("gives one row per distinct pronunciation and tags each with its part of speech", () => {
  const rows = phoneticRows(recordEntry);
  assert.deepEqual(rows.uk, [
    { ipa: "ˈrekɔːd", pos: ["n."] },
    { ipa: "rɪˈkɔːd", pos: ["v."] }
  ]);
  assert.deepEqual(rows.us, [
    { ipa: "-ərd", pos: ["n."] },
    { ipa: "-ɔːrd", pos: ["v."] }
  ]);
  assert.deepEqual(rows.showTags, { uk: true, us: true });
});

test("collapses homographs that share a pronunciation into one row", () => {
  const rows = phoneticRows(bankEntry);
  assert.deepEqual(rows.uk, [{ ipa: "bæŋk", pos: ["n."] }]);
  assert.deepEqual(rows.showTags, { uk: false, us: false });
});

test("merges the same pronunciation even when homographs are not adjacent", () => {
  const presentEntry = {
    word: "present",
    homographs: [
      { index: 1, phonetic: { uk: "ˈprezənt" }, posGroups: [{ pos: "adj.", senses: [{ defEn: "a" }] }] },
      { index: 2, phonetic: { uk: "prɪˈzent" }, posGroups: [{ pos: "v.", senses: [{ defEn: "b" }] }] },
      { index: 3, phonetic: { uk: "ˈprezənt" }, posGroups: [{ pos: "n.", senses: [{ defEn: "c" }] }] }
    ]
  };
  const rows = phoneticRows(presentEntry);
  assert.deepEqual(rows.uk, [
    { ipa: "ˈprezənt", pos: ["adj.", "n."] },
    { ipa: "prɪˈzent", pos: ["v."] }
  ]);
  assert.deepEqual(rows.showTags, { uk: true, us: false });
});

test("reports no rows when the entry carries no phonetics", () => {
  const rows = phoneticRows({ word: "x", homographs: [{ posGroups: [{ pos: "n.", senses: [{ defEn: "a" }] }] }] });
  assert.deepEqual(rows.uk, []);
  assert.deepEqual(rows.us, []);
  assert.deepEqual(rows.showTags, { uk: false, us: false });
});

test("drops Cambridge sense signposts from the part-of-speech tag", () => {
  const rows = phoneticRows({
    word: "record",
    homographs: [
      { index: 1, phonetic: { uk: "ˈrek.ɔːd" }, posGroups: [{ pos: "noun (INFORMATION)", senses: [{ defEn: "a" }] }] },
      { index: 2, phonetic: { uk: "rɪˈkɔːd" }, posGroups: [{ pos: "verb (STORE)", senses: [{ defEn: "b" }] }] }
    ]
  });
  assert.deepEqual(rows.uk.map((row) => row.pos), [["noun"], ["verb"]]);
  assert.deepEqual(rows.showTags, { uk: true, us: false });
});

test("wraps a free-form phonetic as one untagged UK row", () => {
  const rows = phoneticRowsFromText("/ˈæpəl/");
  assert.deepEqual(rows, {
    uk: [{ ipa: "ˈæpəl", pos: [] }],
    us: [],
    showTags: { uk: false, us: false }
  });
});
