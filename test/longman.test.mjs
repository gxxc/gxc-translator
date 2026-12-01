import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { isLongmanEntry, parseLongmanEntry } from "../src/lib/longman.js";

const fixtures = join(dirname(fileURLToPath(import.meta.url)), "fixtures");

async function fixture(word) {
  return readFile(join(fixtures, `${word}.html`), "utf8");
}

function total(entry, selector) {
  return entry.homographs.reduce(
    (sum, homograph) => sum + homograph.posGroups.reduce((count, group) => count + selector(group), 0),
    0,
  );
}

test("parses the real apple entry", async () => {
  const entry = parseLongmanEntry(await fixture("apple"), "apple");
  assert.equal(entry.word, "apple");
  assert.equal(entry.source, "longman");
  assert.match(entry.phonetic, /^ˈæp/);
  assert.ok(entry.homographs.length >= 1);
  assert.ok(entry.homographs[0].posGroups.length >= 1);
  assert.ok(total(entry, (group) => group.senses.filter((sense) => sense.defEn).length) >= 1);
  assert.ok(total(entry, (group) => group.senses.filter((sense) => sense.defZh).length) >= 1);
  assert.ok(total(entry, (group) => group.senses.filter((sense) => sense.example?.en).length) >= 1);
  assert.ok(entry.audio.uk || entry.audio.us);
});

test("gives each homograph its own UK and US phonetic", async () => {
  const entry = parseLongmanEntry(await fixture("go"), "go");
  assert.ok(entry.homographs.length >= 1);
  assert.deepEqual(entry.homographs[0].phonetic, { uk: "ɡəʊ", us: "ɡoʊ" });
  assert.equal(entry.homographs[0].posGroups[0].pos, "v.");
});

test("marks homographs without their own phonetic instead of inventing one", async () => {
  const entry = parseLongmanEntry(await fixture("bank"), "bank");
  assert.equal(entry.homographs[0].phonetic.uk, "bæŋk");
  assert.equal(entry.homographs[0].phonetic.us, undefined);
  assert.equal(entry.homographs[1].phonetic, undefined);
});

test("separates real bank homographs by part of speech", async () => {
  const entry = parseLongmanEntry(await fixture("bank"), "bank");
  assert.ok(entry.homographs.length >= 2);
  assert.deepEqual(entry.homographs.map((homograph) => homograph.index), [1, 2]);
  assert.equal(entry.homographs[0].posGroups[0].pos, "n.");
  assert.equal(entry.homographs[1].posGroups[0].pos, "v.");
});

test("keeps enough real run senses for truncation", async () => {
  const entry = parseLongmanEntry(await fixture("run"), "run");
  assert.ok(entry.homographs.some((homograph) => homograph.posGroups.some((group) => group.senses.length > 8)));
  assert.ok(total(entry, (group) => group.senses.length) > 8);
});

test("parses both real go entries", async () => {
  const entry = parseLongmanEntry(await fixture("go"), "go");
  assert.deepEqual(entry.homographs.map((homograph) => homograph.index), [1, 2]);
  for (const homograph of entry.homographs) {
    assert.ok(homograph.posGroups.every((group) => group.senses.every((sense) => sense.defEn)));
  }
});

test("rejects non-Longman HTML", () => {
  const html = "<html><body>hi</body></html>";
  assert.equal(isLongmanEntry(html), false);
  assert.equal(parseLongmanEntry(html, "hi"), null);
});

test("parses English-only senses without empty Chinese definitions", () => {
  const html = [
    '<span class="ldoceEntry Entry"><span class="Head"><span class="HWD">word</span></span>',
    '<span class="Sense"><span class="DEF">only english</span><span class="EXAMPLE"><span class="english">an example</span></span></span>',
    "</span>",
  ].join("");
  const entry = parseLongmanEntry(html, "word");
  const sense = entry.homographs[0].posGroups[0].senses[0];
  assert.equal(sense.defEn, "only english");
  assert.equal(sense.defZh, "");
  assert.equal(sense.example.en, "an example");
});

test("converts example audio references", () => {
  const html = [
    '<span class="ldoceEntry Entry"><span class="Head"><span class="HWD">word</span></span>',
    '<span class="Sense"><span class="DEF">first</span><span class="EXAMPLE"><a class="speaker exafile" href="sound://media/a.mp3"></a><span class="english">sound<span class="cn_txt">中文</span></span></span></span>',
    '<span class="Sense"><span class="DEF">second</span><span class="EXAMPLE"><a class="speaker exafile" data-src-mp3="/media/b.mp3"></a><span class="english">data</span></span></span>',
    "</span>",
  ].join("");
  const entry = parseLongmanEntry(html, "word");
  const senses = entry.homographs[0].posGroups[0].senses;
  assert.equal(senses[0].example.audio, "\\media\\a.mp3");
  assert.equal(senses[1].example.audio, "\\media\\b.mp3");
  assert.equal(senses[0].example.zh, "中文");
});
