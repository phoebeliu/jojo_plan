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

test("route mixed-language requests by intended output, including a preamble", () => {
  for (const [goal, kind] of [
    ["针对当前joJO PLAN ENHANCEMENT PLAN", "document"],
    ["Write a plan to build an audit app", "document"],
    ["Build a passport verification app", "system"],
    ["Create 8 reusable ontology skills", "skill"],
    ["你好，帮我开发一个销售穿行系统", "system"],
    ["我在做审计项目。制作一个整理分析结果的 Skill", "skill"],
    ["不要开发系统，写一份调研报告", "document"],
    ["介绍 how we build an app", "document"],
    ["How to build a website", "document"],
    ["", "document"],
  ])
    assert.equal(suggestKind(goal), kind, goal);
});
