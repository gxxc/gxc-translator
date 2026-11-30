import test from "node:test";
import assert from "node:assert/strict";
import { normalizeSettings } from "../src/lib/defaults.js";

test("enables selection auto by default and keeps an explicit false", () => {
  assert.equal(normalizeSettings().selectionAuto, true);
  assert.equal(normalizeSettings({ selectionAuto: false }).selectionAuto, false);
  assert.equal(normalizeSettings({ selectionAuto: true }).selectionAuto, true);
});
