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

const CAMBRIDGE_HOT = [
  '<b><font size="+1">hot</font></b><br>',
  '<font size="+0">—<font color="blue"><b>hot</b></font> <a href="sound://ukhorsi025.spx">uk</a> <a href="sound://hot.spx">us</a> /hɒt/ <font color="green"><b>aep</b></font> /hɑːt/ <font color="green"><b>adjective</b></font></font><br>',
  '<span style="display:block;"><font style="color:darkred;font-size:70%;">►</font> <font color="green"><b>A1</b></font> having a high temperature: </span>',
  '<span style="display:block;"><font color="gray">» a hot day</font></span>'
].join("\n");

const CAMBRIDGE_SINGLE = [
  '<b><font size="+1">apple</font></b><br>',
  '<font size="+0"><font color="blue"><b>apple</b></font> <a href="sound://ukappen014.spx">uk</a> <a href="sound://apple.spx">us</a> /ˈæp.l̩/ <font color="green"><b>noun</b></font></font><br>',
  '<span style="display:block;"><font style="color:darkred;font-size:70%;">►</font> a round fruit: </span>'
].join("\n");

test("separates the aep-marked US phonetic", () => {
  const entry = parseCambridgeEntry(CAMBRIDGE_HOT, "hot");
  assert.equal(entry.homographs[0].phonetic.uk, "hɒt");
  assert.equal(entry.homographs[0].phonetic.us, "hɑːt");
});

const CAMBRIDGE_RECORD = [
  '<b><font size="+1">record</font></b><br>',
  '<font size="+0">—<font color="blue"><b>record</b></font> <a href="sound://ukrecor001.spx">uk</a> <a href="sound://record_01_01.spx">us</a> /ˈrek.ɔːd/ <font color="green"><b>aep</b></font> /-ɚd/ <font color="green"><b>noun</b></font></font><br>',
  '<span style="display:block;"><font color="crimson"><b>Ⅰ</b></font></span>',
  '<span style="display:block;"><font style="color:darkred;font-size:70%;">►</font> a thing written down: </span>',
  '<font size="+0">—<font color="blue"><b>record</b></font> <a href="sound://ukrecor002.spx">uk</a> <a href="sound://record_01_00.spx">us</a> /rɪˈkɔːd/ <font color="green"><b>verb</b></font></font><br>',
  '<span style="display:block;"><font color="crimson"><b>Ⅱ</b></font></span>',
  '<span style="display:block;"><font style="color:darkred;font-size:70%;">►</font> to store sounds: </span>'
].join("\n");

test("gives each Cambridge homograph the phonetic from its own head line", () => {
  const entry = parseCambridgeEntry(CAMBRIDGE_RECORD, "record");
  assert.deepEqual(entry.homographs.map((homograph) => homograph.phonetic), [
    { uk: "ˈrek.ɔːd", us: "-ɚd" },
    { uk: "rɪˈkɔːd", us: "rɪˈkɔːd" }
  ]);
});

test("reuses the UK phonetic as US when the dictionary gives only one", () => {
  const entry = parseCambridgeEntry(CAMBRIDGE_SINGLE, "apple");
  assert.equal(entry.homographs[0].phonetic.uk, "ˈæp.l̩");
  assert.equal(entry.homographs[0].phonetic.us, "ˈæp.l̩");
});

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
