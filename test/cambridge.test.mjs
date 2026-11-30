import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, openSync, readdirSync, readSync, statSync } from "node:fs";
import { openMdict } from "../src/lib/mdict.js";
import { parseCambridgeEntry } from "../src/lib/cambridge.js";
import { detectDictionaryFormat, sampleKeys, detectFormatFromSamples } from "../src/lib/dictionary-format.js";

const ROOT = "D:\\欧路词典库";
const folder = existsSync(ROOT) ? readdirSync(ROOT).find((name) => name.startsWith("剑桥高阶4")) : "";
const MDX = folder ? `${ROOT}\\${folder}\\CALD4.mdx` : "";
const LONGMAN = `${ROOT}\\1.朗文当代5双解版本带发音(推荐)\\LDOCE5++ V 1-35.mdx`;

function diskFile(path) {
  const fd = openSync(path, "r");
  const stats = statSync(path);
  return {
    size: stats.size,
    slice(start, end) {
      const buffer = Buffer.alloc(end - start);
      readSync(fd, buffer, 0, end - start, start);
      return new Uint8Array(buffer);
    }
  };
}

async function cambridge() {
  return openMdict(diskFile(MDX));
}

test("samples spread keys and skips front matter", () => {
  const keys = ["000***Labels***000", "apple", "book", "run", "time", "water"];
  const picked = sampleKeys(keys, 4);
  assert.ok(picked.length <= 4);
  assert.ok(picked.includes("apple"));
  assert.ok(!picked.includes("000***Labels***000"));
});

test("detects format from entry samples", () => {
  const longman = '<span class="ldoceEntry Entry"><span class="Sense"><span class="DEF">x</span></span></span>';
  const cambridgeEntry =
    '<b><font size="+1">apple</font></b><a href="sound://apple.spx">x</a><font style="color:darkred;">►</font>';
  assert.equal(detectFormatFromSamples([longman]), "longman");
  assert.equal(detectFormatFromSamples([cambridgeEntry]), "cambridge");
  assert.equal(detectFormatFromSamples(["<div>plain</div>"]), "generic");
  assert.equal(detectFormatFromSamples([]), "generic");
});

test("detects the real Cambridge dictionary", { skip: !existsSync(MDX) }, async () => {
  const reader = await cambridge();
  assert.equal(await detectDictionaryFormat(reader), "cambridge");
});

test("detects the real Longman dictionary", { skip: !existsSync(LONGMAN) }, async () => {
  const reader = await openMdict(diskFile(LONGMAN));
  assert.equal(await detectDictionaryFormat(reader), "longman");
});

test("parses a single-sense Cambridge entry", { skip: !existsSync(MDX) }, async () => {
  const reader = await cambridge();
  const entry = parseCambridgeEntry(await reader.record("apple"), "apple");
  assert.ok(entry);
  assert.equal(entry.word, "apple");
  assert.equal(entry.source, "cambridge");
  assert.equal(entry.phonetic, "/ˈæp.l̩/");
  assert.ok(entry.audio.uk && entry.audio.us);
  const group = entry.homographs[0].posGroups[0];
  assert.equal(group.pos, "noun");
  assert.match(group.senses[0].defEn, /round fruit/);
  assert.match(group.senses[0].example?.en || "", /peel an apple/);
});

test("parses numbered and unnumbered senses", { skip: !existsSync(MDX) }, async () => {
  const reader = await cambridge();
  const book = parseCambridgeEntry(await reader.record("book"), "book");
  const groups = book.homographs.flatMap((item) => item.posGroups);
  const senses = groups.reduce((sum, group) => sum + group.senses.length, 0);
  assert.equal(book.homographs.length, 4);
  assert.equal(senses, 8);
  assert.match(groups[0].pos, /verb/);
  const run = parseCambridgeEntry(await reader.record("run"), "run");
  const runSenses = run.homographs
    .flatMap((item) => item.posGroups)
    .reduce((sum, group) => sum + group.senses.length, 0);
  assert.equal(runSenses, 29);
});
