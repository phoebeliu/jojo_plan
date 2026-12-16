import test from "node:test";
import assert from "node:assert/strict";
import {
  sections,
  spliceSection,
  changedRange,
} from "../../packages/core/src/sections.js";
test("Markdown ranges preserve exact adjacent text, duplicated headings and CRLF", () => {
  const text =
    "# 文档\r\n## 示例\r\n旧值\r\n\r\n~~~text\r\n## ignored\r\n~~~\r\n## 示例\r\n第二次\r\n\r\n## 局限\r\n不变";
  assert.deepEqual(
    sections(text).map((s) => s.title),
    ["示例", "示例", "局限"],
  );
  assert.equal(
    spliceSection(text, 1, "修改\n第二行"),
    text.replace("第二次", "修改\r\n第二行"),
  );
  for (const invalid of [
    "",
    "# 整篇重写",
    "## 别的标题",
    "第二次",
    "~~~js\nabc",
    "x".repeat(4001),
  ])
    assert.equal(spliceSection(text, 1, invalid), null);
  assert.equal(spliceSection(text, 5, "bad"), null);
});
test("comparison excludes common prefix and suffix even with repeated lines", () => {
  assert.deepEqual(changedRange("A\nA\nB\nC", "A\nA\nB2\nC"), {
    before: "B",
    after: "B2",
    start: 3,
  });
  assert.deepEqual(changedRange("A\nB", "A\nB\nC"), {
    before: "",
    after: "C",
    start: 3,
  });
});
