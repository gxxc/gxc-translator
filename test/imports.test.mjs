import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const SRC = join(ROOT, "src");
const JS_KEYWORDS = new Set(
  "break case catch class const continue debugger default delete do else export extends finally for function if import in instanceof let new return super switch this throw try typeof var void while with yield await async of from as static get set true false null undefined".split(
    " "
  )
);

function files(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? files(join(dir, entry.name)) : [join(dir, entry.name)]
  );
}

function exportsOf(text) {
  const names = new Set();
  for (const m of text.matchAll(/export\s+(?:async\s+)?function\s+(\w+)/g)) names.add(m[1]);
  for (const m of text.matchAll(/export\s+(?:const|let|var|class)\s+(\w+)/g)) names.add(m[1]);
  for (const m of text.matchAll(/export\s*\{([^}]+)\}/g))
    for (const n of m[1].split(",")) names.add(n.trim().split(/\s+as\s+/).pop());
  return names;
}

function declaredIn(text) {
  const names = new Set();
  for (const m of text.matchAll(/import\s*\{([^}]+)\}\s*from/g))
    for (const n of m[1].split(",")) names.add(n.trim().split(/\s+as\s+/).pop());
  for (const m of text.matchAll(/import\s+(\w+)\s+from/g)) names.add(m[1]);
  for (const m of text.matchAll(/(?:^|\s)(?:async\s+)?function\s+(\w+)/g)) names.add(m[1]);
  for (const m of text.matchAll(/(?:const|let|var)\s+(\w+)/g)) names.add(m[1]);
  for (const m of text.matchAll(/\(([^()]*)\)\s*=>/g))
    for (const n of m[1].split(",")) names.add(n.trim().split("=")[0].trim().split(":").pop().trim());
  for (const m of text.matchAll(/function[^(]*\(([^)]*)\)/g))
    for (const n of m[1].split(",")) names.add(n.trim().split("=")[0].trim());
  for (const m of text.matchAll(/const\s*\{([^}]+)\}\s*=/g))
    for (const n of m[1].split(",")) names.add(n.trim().split(":").pop().trim());
  for (const m of text.matchAll(/const\s*\[([^\]]+)\]\s*=/g))
    for (const n of m[1].split(",")) names.add(n.trim());
  return names;
}

test("every exported function is imported where it is called", () => {
  const sources = files(SRC).filter((file) => file.endsWith(".js"));
  const texts = new Map(sources.map((file) => [file, readFileSync(file, "utf8")]));
  const exported = new Map(sources.map((file) => [file, exportsOf(texts.get(file))]));

  const violations = [];
  for (const [file, text] of texts) {
    const declared = declaredIn(text);
    const own = exported.get(file);
    for (const name of new Set([...exported.values()].flatMap((names) => [...names]))) {
      if (declared.has(name) || own.has(name) || JS_KEYWORDS.has(name)) continue;
      if (new RegExp(`(?<![.\\w$'"\`])${name}\\s*\\(`).test(text)) {
        violations.push(`${relative(ROOT, file)} 使用了 ${name} 但没有 import`);
      }
    }
  }

  assert.deepEqual(violations, [], violations.join("\n"));
});
