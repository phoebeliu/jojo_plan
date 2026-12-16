import test from "node:test";
import assert from "node:assert/strict";
import { suggestKind } from "../../apps/desktop/src/intake.js";
test("local suggestions distinguish deliverables from topics", () => {
  for (const [goal, kind] of [
    ["帮我开发销售穿行系统", "system"],
    ["护照校验系统", "system"],
    ["制作一个整理简报的Skill", "skill"],
    ["给我写一份系统测试报告", "document"],
    ["介绍如何开发 Skill", "document"],
    ["整理 CI/CD 分享", "document"],
    ["看看这些内容", "document"],
  ])
    assert.equal(suggestKind(goal), kind);
});
