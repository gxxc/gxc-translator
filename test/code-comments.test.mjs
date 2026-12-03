import test from "node:test";
import assert from "node:assert/strict";
import "../src/lib/code-comments.js";

const { planComments, buildEdits, maskUrls, restoreUrls } = globalThis.__gxcCodeComments;

test("识别带缩进的整行注释，译文保留缩进与注释符号", () => {
  const plan = planComments(["  # Apply sysctl params without reboot"]);
  assert.equal(plan.entries.length, 1);
  assert.equal(plan.entries[0].masked, "Apply sysctl params without reboot");

  const edits = buildEdits(plan.entries, ["无需重启即可应用 sysctl 参数"], "bilingual");
  assert.deepEqual(edits, [{ index: 0, insertLine: "  # 无需重启即可应用 sysctl 参数" }]);
});

test("六种整行注释符号都能识别", () => {
  const plan = planComments([
    "# shell comment here",
    "// js comment here",
    "<!-- html comment here -->",
    "; ini comment here",
    "-- sql comment here",
    "/* c comment here */"
  ]);
  assert.deepEqual(
    plan.entries.map((entry) => entry.marker),
    ["#", "//", "<!--", ";", "--", "/*"]
  );
});

test("行尾注释不识别", () => {
  const plan = planComments([
    "sudo sysctl --system  # apply now",
    "echo hello # note"
  ]);
  assert.equal(plan.entries.length, 0);
});

test("跨行块注释不识别", () => {
  const plan = planComments(["/* foo bar", "   baz quux */"]);
  assert.equal(plan.entries.length, 0);
});

test("已含中文的注释跳过", () => {
  const plan = planComments(["# 这是 mixed 注释"]);
  assert.equal(plan.entries.length, 0);
});

test("过短或纯符号的注释跳过", () => {
  const plan = planComments(["# a", "# 42", "# ---"]);
  assert.equal(plan.entries.length, 0);
});

test("整行是 URL 的注释跳过", () => {
  const plan = planComments(["# https://kubernetes.io/docs/"]);
  assert.equal(plan.entries.length, 0);
});

test("C 预处理指令与 shebang 不当作注释", () => {
  const plan = planComments([
    "#include <stdio.h>",
    "#!/usr/bin/env bash",
    "#if defined(FOO)",
    "#error \"missing\""
  ]);
  assert.equal(plan.entries.length, 0);
});

test("以 if/error 开头的自然语言注释照常翻译", () => {
  const plan = planComments([
    "# if you want to customize, edit the file",
    "# error handling is important"
  ]);
  assert.equal(plan.entries.length, 2);
});

test("无空格的 if/elif 与带空格的代码式条件都按预处理指令跳过", () => {
  const plan = planComments([
    "#if FOO",
    "#elif BAR && BAZ",
    "# if defined(FOO)",
    "# if MAX_SIZE",
    "# else"
  ]);
  assert.equal(plan.entries.length, 0);
});

test("URL 在发送前被掩码，返回后按占位符还原", () => {
  const plan = planComments(["# see https://example.com/a?b=1 for details"]);
  assert.equal(plan.entries[0].masked, "see {{1}} for details");

  const edits = buildEdits(plan.entries, ["详情见 {{1}}"], "bilingual");
  assert.deepEqual(edits, [
    { index: 0, insertLine: "# 详情见 https://example.com/a?b=1" }
  ]);
});

test("模型丢失占位符时放弃该条，不改坏链接", () => {
  const plan = planComments(["# see https://example.com for details"]);
  const edits = buildEdits(plan.entries, ["详情见"], "bilingual");
  assert.deepEqual(edits, []);
});

test("占位符重复出现时放弃该条", () => {
  const plan = planComments(["# see https://example.com for details"]);
  const edits = buildEdits(plan.entries, ["{{1}} 和 {{1}}"], "bilingual");
  assert.deepEqual(edits, []);
});

test("仅译文模式返回替换注释正文的计划", () => {
  const plan = planComments(["  // Apply sysctl params without reboot"]);
  const edits = buildEdits(plan.entries, ["无需重启即可应用参数"], "translation");
  assert.deepEqual(edits, [{ index: 0, replaceBody: "无需重启即可应用参数" }]);
});

test("超过 20 条注释按 20 分片", () => {
  const lines = Array.from({ length: 21 }, (_, i) => `# comment number ${i}`);
  const plan = planComments(lines);
  assert.deepEqual(plan.batches.map((batch) => batch.length), [20, 1]);
});

test("掩码只替换 URL，不影响其他词", () => {
  const { masked, tokens } = maskUrls("open https://a.dev/x, then read docs");
  assert.equal(masked, "open {{1}}, then read docs");
  assert.deepEqual(tokens, ["https://a.dev/x"]);
  assert.deepEqual(restoreUrls(masked, tokens), { text: "open https://a.dev/x, then read docs", ok: true });
});

test("译文里的多余空白会被压平", () => {
  const plan = planComments(["# Apply params now"]);
  const edits = buildEdits(plan.entries, ["  立即   应用参数  "], "bilingual");
  assert.deepEqual(edits, [{ index: 0, insertLine: "# 立即 应用参数" }]);
});
