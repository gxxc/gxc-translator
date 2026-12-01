import test from "node:test";
import assert from "node:assert/strict";
import "../src/lib/placement.js";

const { choosePlacement } = globalThis.__gxcPlacement;

const card = { width: 360, height: 400 };

function place(selection, { viewport = { width: 1000, height: 800 }, cardSize = card } = {}) {
  return choosePlacement({ selection, card: cardSize, viewport });
}

test("放得下就放在选区下方", () => {
  const result = place({ left: 100, top: 100, right: 160, bottom: 120 });
  assert.deepEqual(result, { side: "below", left: 100, top: 128, maxHeight: null });
});

test("下方放不下时放到选区右侧", () => {
  const result = place({ left: 100, top: 700, right: 160, bottom: 720 });
  assert.deepEqual(result, { side: "right", left: 168, top: 392, maxHeight: null });
});

test("下方和右侧都放不下时放到选区上方", () => {
  const result = place({ left: 900, top: 700, right: 990, bottom: 720 });
  assert.deepEqual(result, { side: "above", left: 632, top: 292, maxHeight: null });
});

test("上方放不下时收缩高度，不压住选区", () => {
  const viewport = { width: 1000, height: 600 };
  const selection = { left: 700, top: 300, right: 980, bottom: 320 };
  const result = place(selection, { viewport });
  assert.equal(result.side, "above");
  assert.equal(result.top, 8);
  assert.equal(result.maxHeight, 284);
  assert.ok(result.top + result.maxHeight <= selection.top - 8);
});

test("下方空间更大时收缩在下侧，不压住选区", () => {
  const viewport = { width: 1000, height: 600 };
  const selection = { left: 700, top: 250, right: 980, bottom: 270 };
  const result = place(selection, { viewport });
  assert.equal(result.side, "below");
  assert.equal(result.top, 278);
  assert.equal(result.maxHeight, 314);
  assert.ok(result.top >= selection.bottom + 8);
});

test("四边都低于最小高度时允许遮挡并夹进视口", () => {
  const viewport = { width: 1000, height: 300 };
  const result = place(
    { left: 700, top: 150, right: 990, bottom: 170 },
    { viewport, cardSize: { width: 360, height: 250 } }
  );
  assert.equal(result.side, "above");
  assert.equal(result.top, 8);
  assert.equal(result.maxHeight, null);
});

test("窄视口下卡片宽度收缩并夹在边距内", () => {
  const viewport = { width: 300, height: 800 };
  const result = place({ left: 10, top: 100, right: 60, bottom: 120 }, { viewport });
  assert.equal(result.side, "below");
  assert.equal(result.left, 8);
  assert.ok(result.left + 284 <= viewport.width - 8);
});

test("水平方向超过右边界时向左夹", () => {
  const result = place({ left: 900, top: 100, right: 990, bottom: 120 });
  assert.equal(result.side, "below");
  assert.equal(result.left, 632);
});

test("视口小于边距时返回 null", () => {
  assert.equal(place({ left: 0, top: 0, right: 5, bottom: 5 }, { viewport: { width: 10, height: 10 } }), null);
});
