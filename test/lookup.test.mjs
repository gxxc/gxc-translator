import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, openSync, readFileSync, readSync, statSync } from "node:fs";
import { index, openMdictFromIndex, resourceKey } from "../src/lib/mdict.js";
import { lookupWord, normalizeQuery } from "../src/lib/lookup.js";

const REAL_DIR = "D:\\欧路词典库\\1.朗文当代5双解版本带发音(推荐)";
const REAL_MDX = process.env.GXC_MDX || `${REAL_DIR}\\LDOCE5++ V 1-35.mdx`;
const fixture = (name) => readFileSync(new URL(`./fixtures/${name}.html`, import.meta.url), "utf8");

function deps({ dictionaryId = "one", fallback = true, readers = {}, cache = new Map(), ai, format = "longman" } = {}) {
  const calls = { ai: 0 };
  return {
    deps: {
      normalizeSettings: (settings) => settings,
      loadSettings: async () => ({
        endpoints: [{ id: "endpoint", model: "test" }],
        activeEndpointId: "endpoint",
        targetLang: "简体中文",
        aiFallback: fallback
      }),
      dictionary: {
        activeId: async () => dictionaryId,
        get: async () => ({ format })
      },
      openReader: async (id) => readers[id] || null,
      askAi: async (word) => {
        calls.ai += 1;
        return ai || { word, phonetic: "", senses: [{ pos: "n.", def: `AI ${word}` }] };
      },
      cache
    },
    calls
  };
}

function reader(entries) {
  const map = new Map(Object.entries(entries).map(([key, value]) => [key.toLowerCase(), value]));
  return { resolve: async (key) => map.get(String(key).toLowerCase()) || null };
}

function stableReader(dict) {
  const original = dict.resolve.bind(dict);
  return { resolve: (key) => original(key) };
}

test("normalizes punctuation, whitespace, case and length", () => {
  assert.equal(normalizeQuery("  “Apple,”  "), "Apple");
  assert.equal(normalizeQuery("\twent\n"), "went");
  assert.equal(normalizeQuery(""), "");
  assert.equal(normalizeQuery("a".repeat(81)), "");
  assert.equal(normalizeQuery("a".repeat(80)), "a".repeat(80));
});

test("resolves a longman link and records redirectFrom", async () => {
  const { deps: injected } = deps({
    readers: {
      one: reader({
        apples: { key: "apple", html: fixture("apple") },
        went: { key: "go", html: fixture("go") }
      })
    }
  });

  const result = await lookupWord("“went,”", injected);
  assert.equal(result.ok, true);
  assert.equal(result.entry.source, "longman");
  assert.equal(result.entry.word, "go");
  assert.equal(result.entry.redirectFrom, "went");
  assert.ok(Array.isArray(result.entry.homographs));
  assert.ok(result.entry.homographs[0].posGroups[0].senses.length > 0);
});

test("tags a local hit with the dictionary it came from", async () => {
  const { deps: injected } = deps({
    dictionaryId: "one",
    readers: { one: reader({ apple: { key: "apple", html: fixture("apple") } }) }
  });
  const result = await lookupWord("apple", injected);
  assert.equal(result.ok, true);
  assert.equal(result.entry.dictionaryId, "one");
});

test("keeps the dictionary id on a cache hit", async () => {
  const cache = new Map();
  let resolves = 0;
  const base = reader({ apple: { key: "apple", html: fixture("apple") } });
  const counting = { resolve: (key) => (resolves += 1, base.resolve(key)) };
  const { deps: injected } = deps({ dictionaryId: "one", readers: { one: counting }, cache });

  const first = await lookupWord("apple", injected);
  const second = await lookupWord("apple", injected);
  assert.equal(first.entry.dictionaryId, "one");
  assert.equal(second.entry.dictionaryId, "one");
  assert.equal(resolves, 1);
  assert.equal(cache.size, 1);
});

test("does not tag an ai result with a dictionary id", async () => {
  const missing = deps({ readers: { one: reader({}) } });
  const fellBack = await lookupWord("missing", missing.deps);
  assert.equal(fellBack.entry.source, "ai");
  assert.equal("dictionaryId" in fellBack.entry, false);

  const noDictionary = deps({ dictionaryId: "" });
  const direct = await lookupWord("apple", noDictionary.deps);
  assert.equal(direct.entry.source, "ai");
  assert.equal("dictionaryId" in direct.entry, false);
});

test("falls back to ai when longman misses", async () => {
  const { deps: injected, calls } = deps({ readers: { one: reader({ apple: { key: "apple", html: fixture("apple") } }) } });
  const result = await lookupWord("missing", injected);
  assert.equal(result.ok, true);
  assert.equal(result.entry.source, "ai");
  assert.equal(result.entry.senses[0].def, "AI missing");
  assert.equal(calls.ai, 1);
});

test("does not call ai when fallback is disabled", async () => {
  const { deps: injected, calls } = deps({ fallback: false, readers: { one: reader({}) } });
  const result = await lookupWord("missing", injected);
  assert.deepEqual(result, { ok: false, code: "notFound" });
  assert.equal(calls.ai, 0);
});

test("reports permission loss without ai fallback", async () => {
  const { deps: injected, calls } = deps({ readers: {} });
  const result = await lookupWord("apple", injected);
  assert.deepEqual(result, { ok: false, code: "needsPermission" });
  assert.equal(calls.ai, 0);
});

test("uses ai directly without an active dictionary", async () => {
  const { deps: injected, calls } = deps({ dictionaryId: "" });
  const result = await lookupWord("apple", injected);
  assert.equal(result.entry.source, "ai");
  assert.equal(calls.ai, 1);
});

test("isolates cached entries by dictionary id", async () => {
  const cache = new Map();
  const readers = {
    one: reader({ went: { key: "go", html: fixture("go") } }),
    two: reader({ went: { key: "apple", html: fixture("apple") } })
  };
  const first = deps({ dictionaryId: "one", readers, cache });
  const second = deps({ dictionaryId: "two", readers, cache });

  const one = await lookupWord("went", first.deps);
  const two = await lookupWord("went", second.deps);
  assert.equal(one.entry.word, "go");
  assert.equal(two.entry.word, "apple");
  assert.equal(cache.size, 2);
});

test("looks up the real dictionary through openMdictFromIndex", { skip: !existsSync(REAL_MDX) }, async () => {
  const file = diskFile(REAL_MDX);
  const compact = await index(file);
  const dict = openMdictFromIndex(file, compact);
  const injected = deps({ dictionaryId: "real", readers: { real: stableReader(dict) } }).deps;

  for (const word of ["apple", "apples", "went"]) {
    const result = await lookupWord(word, injected);
    assert.equal(result.ok, true);
    assert.equal(result.entry.source, "longman");
    assert.ok(result.entry.word);
    assert.ok(result.entry.homographs.length > 0);
    assert.ok(result.entry.homographs[0].posGroups.length > 0);
    assert.ok(result.entry.homographs[0].posGroups[0].senses.length > 0);
    if (word === "apples") assert.equal(result.entry.redirectFrom, word);
  }
});

function diskFile(path) {
  const descriptor = openSync(path, "r");
  const { size } = statSync(path);
  return {
    size,
    slice(start, end) {
      const length = Math.min(Number(end), size) - Number(start);
      const bytes = new Uint8Array(length);
      readSync(descriptor, bytes, 0, length, Number(start));
      return bytes;
    },
    readBytes: () => 0
  };
}

test("rejects sentence-like and CJK selections", async () => {
  const { deps: fake } = deps({});
  assert.equal((await lookupWord("今天天气不错", fake)).code, "notWord");
  assert.equal((await lookupWord("this is a fairly long sentence to translate", fake)).code, "notWord");
  const { deps: noDictionary } = deps({ dictionaryId: "" });
  assert.equal((await lookupWord("ice cream", noDictionary)).ok, true);
});

const CAMBRIDGE_HTML = [
  '<b><font size="+1">apple</font></b><br>',
  '<font size="+0"><font color="blue"><b>apple</b></font> <a href="sound://ukappen014.spx"><img src="snd_uk.png"></a> <a href="sound://apple.spx"><img src="snd_us.png"></a> /ˈæp.l̩/ <font color="green"><b>noun</b></font></font><br>',
  '<span style="margin-left:20px;display:block;"><font style="color:darkred;font-size:70%;">►</font> <font color="green"><b>A1</b></font> a round fruit with firm, white flesh: </span>'
].join("\n");

test("parses entries using the dictionary format", async () => {
  const { deps: injected } = deps({
    format: "cambridge",
    readers: { one: reader({ apple: { key: "apple", html: CAMBRIDGE_HTML } }) }
  });
  const result = await lookupWord("apple", injected);
  assert.equal(result.ok, true);
  assert.equal(result.entry.source, "cambridge");
  assert.match(result.entry.homographs[0].posGroups[0].senses[0].defEn, /round fruit/);
});

test("falls back to raw html for generic dictionaries", async () => {
  const { deps: injected } = deps({
    format: "generic",
    readers: { one: reader({ apple: { key: "apple", html: "<div><b>apple</b> 苹果</div>" } }) }
  });
  const result = await lookupWord("apple", injected);
  assert.equal(result.ok, true);
  assert.equal(result.entry.source, "dictionary");
  assert.match(result.entry.html, /苹果/);
});
