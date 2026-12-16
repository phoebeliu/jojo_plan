import { test } from "node:test";
import assert from "node:assert/strict";
import { unzipSync, strFromU8 } from "fflate";
import { wordDocument } from "../../packages/core/src/word.js";
test("DOCX has editable Unicode headings and tables, never active links or injected markup", () => {
  const files = unzipSync(
    wordDocument(
      "# 中文 <标题> & 结果\n## 证据\n| 维度 | 观察 |\n| --- | --- |\n| 导出 | **通过** |\n\n- https://example.invalid\n</w:t><w:object/>\n~~~js\n# 原始文本\n~~~",
    ),
  );
  const xml = strFromU8(files["word/document.xml"]);
  for (const token of [
    "中文 &lt;标题&gt; &amp; 结果",
    "Heading1",
    "<w:tbl>",
    "<w:tblHeader/>",
    "<w:numPr>",
    "<w:b/>",
    "# 原始文本",
    "&lt;w:object/&gt;",
  ])
    assert.ok(xml.includes(token), token);
  assert.doesNotMatch(xml, /<w:object/);
  for (const [key, value] of Object.entries(files))
    if (key.endsWith(".rels"))
      assert.doesNotMatch(
        strFromU8(value),
        /TargetMode="External"|example.invalid/,
      );
});
