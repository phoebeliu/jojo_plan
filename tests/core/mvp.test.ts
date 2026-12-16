import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { Store, uid } from "../../packages/core/src/store.js";
import { Service } from "../../packages/core/src/service.js";
import { parseFiles, skillCheck } from "../../packages/core/src/delivery.js";
import { unzipSync, strFromU8 } from "fflate";
import { publicAddress, sourceText } from "../../packages/core/src/sources.js";
test("source reader rejects reserved addresses and strips active page elements", () => {
  for (const address of [
    "127.0.0.1",
    "10.1.2.3",
    "172.16.1.2",
    "192.168.1.2",
    "169.254.169.254",
    "100.64.0.1",
    "::1",
    "224.0.0.1",
    "0.0.0.0",
  ])
    assert.equal(publicAddress(address), false);
  assert.equal(publicAddress("8.8.8.8"), true);
  assert.equal(
    sourceText(
      "<script>secret()</script><style>x</style><p>Hello &amp; world</p>",
      "text/html",
    ),
    "Hello & world",
  );
});
const body =
  "# 合成单元测试\n目标与依据\n" +
  "这是确定性fixture而非真实模型验收。".repeat(15) +
  "\n## 假设与局限\n需人工检查。";
function setup(
  response = (
    _n: number,
  ): {
    text: string;
    inputTokens: number | null;
    outputTokens: number | null;
    isSimulation?: boolean;
  } => ({ text: body, inputTokens: 100, outputTokens: 200 }),
) {
  const root = mkdtempSync(join(tmpdir(), "jojo-mvp-test-"));
  const store = new Store(root, resolve("packages/storage/migrations"));
  const prompts: string[] = [];
  const service = new Service(store, {
    run: async (prompt) => {
      prompts.push(prompt);
      return response(prompts.length);
    },
  });
  return {
    store,
    service,
    prompts,
    close() {
      service.stop();
      store.close();
      rmSync(root, { recursive: true, force: true });
    },
  };
}
function request(
  method: string,
  payload: any,
  projectId: string | null = null,
  expectedRevision: number | null = null,
) {
  return {
    schemaVersion: 2,
    requestId: uid(),
    projectId,
    expectedRevision,
    method,
    payload,
  };
}
async function call(
  t: ReturnType<typeof setup>,
  method: string,
  payload: any,
  pid: string | null = null,
  rev: number | null = null,
) {
  const r = await t.service.command(request(method, payload, pid, rev));
  assert.equal(r.ok, true, JSON.stringify(r));
  return r.result;
}
async function create(t: ReturnType<typeof setup>, kind = "document") {
  const p = await call(t, "project.create", { name: "合成unit" });
  const w = await call(
    t,
    "work.create",
    { name: "工作", kind, goal: "目标", criteria: ["依据"] },
    p.id,
  );
  const provider = await call(t, "provider.save", {
    name: "unit fixture",
    protocol: "codex-local",
    baseUrl: "",
    modelId: "",
  });
  return { p, w, provider };
}
async function run(t: ReturnType<typeof setup>, w: any, p: any, provider: any) {
  await call(
    t,
    "work.start",
    {
      workId: w.id,
      providerId: provider.id,
      allowSend: true,
      tokenLimit: 200000,
    },
    p.id,
    t.store.work(w.id).revision,
  );
  while (t.service.active.has(w.id)) await new Promise((r) => setTimeout(r, 5));
  return t.store.detail(w.id);
}
test("material is scoped, hash-verified and bound to prompt and approval fingerprint", async () => {
  const t = setup();
  try {
    const { p, w, provider } = await create(t);
    const d = await run(t, w, p, provider);
    const before = d.fingerprint;
    const material = await call(
      t,
      "material.import",
      {
        workId: w.id,
        name: "source.md",
        text: "# 原始记录\nabc123",
        origin: "https://example.com/source",
      },
      p.id,
    );
    assert.notEqual(t.store.fingerprint(w.id), before);
    assert.equal(
      t.store.readVersion(material.versionId).metadata.origin,
      "https://example.com/source",
    );
    const stale = await t.service.command(
      request(
        "baseline.decide",
        {
          workId: w.id,
          fingerprint: before,
          verdict: "approve",
          reason: "old",
        },
        p.id,
        t.store.work(w.id).revision,
      ),
    );
    assert.equal(stale.error?.code, "STALE_BASELINE");
    await run(t, w, p, provider);
    assert.match(t.prompts.at(-1)!, /abc123/);
    assert.match(t.prompts.at(-1)!, new RegExp(material.versionId));
    const other = await call(t, "project.create", { name: "other" });
    const denied = await t.service.command(
      request(
        "material.import",
        { workId: w.id, name: "x", text: "x", origin: "x" },
        other.id,
      ),
    );
    assert.equal(denied.error?.code, "SCOPE_DENIED");
  } finally {
    t.close();
  }
});
test("system phase approval advances one stage, binds preceding artifacts, never delivers early", async () => {
  const t = setup();
  try {
    const { p, w, provider } = await create(t, "system");
    for (const expected of [
      "research",
      "product",
      "design",
      "architecture",
      "test-design",
    ]) {
      assert.equal(t.store.nextStage(w.id).id, expected);
      const d = await run(t, w, p, provider);
      await call(
        t,
        "baseline.decide",
        {
          workId: w.id,
          fingerprint: d.fingerprint,
          verdict: "approve",
          reason: "unit fixture",
        },
        p.id,
        d.work.revision,
      );
      assert.notEqual(t.store.work(w.id).state, "delivered");
      const repeated = await t.service.command(
        request(
          "baseline.decide",
          {
            workId: w.id,
            fingerprint: d.fingerprint,
            verdict: "approve",
            reason: "twice",
          },
          p.id,
          d.work.revision,
        ),
      );
      assert.equal(repeated.error?.code, "REVISION_CONFLICT");
    }
    assert.equal(t.store.nextStage(w.id).id, "implementation");
    const denied = await t.service.command(
      request(
        "work.start",
        {
          workId: w.id,
          providerId: provider.id,
          allowSend: true,
          tokenLimit: 200000,
        },
        p.id,
        t.store.work(w.id).revision,
      ),
    );
    assert.equal(denied.error?.code, "PERMISSION_REQUIRED");
    assert.match(t.prompts.at(-1)!, /已批准的前序成果/);
    await call(
      t,
      "system.rework",
      { workId: w.id, stage: "architecture", reason: "unit:接口需要重设计" },
      p.id,
      t.store.work(w.id).revision,
    );
    assert.equal(t.store.nextStage(w.id).id, "architecture");
    const skipped = await t.service.command(
      request(
        "system.rework",
        { workId: w.id, stage: "final-review", reason: "skip" },
        p.id,
        t.store.work(w.id).revision,
      ),
    );
    assert.equal(skipped.error?.code, "REVISION_CONFLICT");

    await call(
      t,
      "material.import",
      { workId: w.id, name: "new", text: "changed", origin: "unit" },
      p.id,
    );
    assert.equal(t.store.nextStage(w.id).id, "research");
  } finally {
    t.close();
  }
});
test("supplement invalidates delivered result but memory source does not change task inputs", async () => {
  const t = setup();
  try {
    const { p, w, provider } = await create(t);
    const d = await run(t, w, p, provider);
    await call(
      t,
      "baseline.decide",
      {
        workId: w.id,
        fingerprint: d.fingerprint,
        verdict: "approve",
        reason: "unit",
      },
      p.id,
      d.work.revision,
    );
    const fp = t.store.inputFingerprint(w.id);
    await call(
      t,
      "conversation.send",
      { workId: w.id, text: "偏好", purpose: "memory-source" },
      p.id,
    );
    assert.equal(t.store.inputFingerprint(w.id), fp);
    await call(
      t,
      "conversation.send",
      { workId: w.id, text: "补充新的事实" },
      p.id,
    );
    assert.notEqual(t.store.inputFingerprint(w.id), fp);
    assert.equal(t.store.work(w.id).state, "blocked");
  } finally {
    t.close();
  }
});
test("source bundle forbids traversal, hidden files, dependencies and duplicate paths", () => {
  const files = [
    {
      path: "package.json",
      content: JSON.stringify({
        type: "module",
        scripts: { start: "node server.mjs" },
      }),
    },
    { path: "server.mjs", content: "export {}" },
    { path: "test/api.test.mjs", content: "test" },
  ];
  const encode = (f: any[]) =>
    "```json\n" + JSON.stringify({ files: f }) + "\n```";
  assert.equal(parseFiles(encode(files)).length, 3);
  for (const path of [
    "../secret.js",
    "/tmp/evil.js",
    ".env.json",
    "src/.private.js",
    "node_modules/tool.js",
    "server.mjs",
  ])
    assert.throws(() =>
      parseFiles(encode([...files, { path, content: "evil" }])),
    );
  assert.throws(() =>
    parseFiles(
      encode([
        {
          ...files[0],
          content: JSON.stringify({
            type: "module",
            scripts: { start: "node server.mjs" },
            dependencies: { evil: "*" },
          }),
        },
        ...files.slice(1),
      ]),
    ),
  );
  assert.throws(() => parseFiles(encode(files) + encode(files)));
});
test("Skill exports standard package and can be explicitly reused only after approval in own project", async () => {
  const t = setup();
  try {
    const { p, w, provider } = await create(t, "skill");
    const text =
      "---\nname: unit-skill\ndescription: 用于单元测试技能结构\n---\n# Skill\n## 输入\n内容\n## 步骤\n步骤\n## 输出\n结果\n## 正反例\n例\n## 假设与局限\n" +
      "合成fixture。".repeat(30);
    assert.equal(skillCheck(text), true);
    t.service.runtime = {
      run: async () => ({ text, inputTokens: 1, outputTokens: 1 }),
    };
    const d = await run(t, w, p, provider);
    const version = d.artifacts.find((a: any) => a.kind === "skill")!;
    const target = await call(
      t,
      "work.create",
      {
        name: "另一个工作",
        kind: "document",
        goal: "reuse",
        criteria: ["test"],
      },
      p.id,
    );
    const denied = await t.service.command(
      request(
        "skill.attach",
        { workId: target.id, versionId: version.id },
        p.id,
      ),
    );
    assert.equal(denied.error?.code, "STALE_BASELINE");
    await call(
      t,
      "baseline.decide",
      {
        workId: w.id,
        fingerprint: d.fingerprint,
        verdict: "approve",
        reason: "unit",
      },
      p.id,
      d.work.revision,
    );
    const attached = await call(
      t,
      "skill.attach",
      { workId: target.id, versionId: version.id },
      p.id,
    );
    assert.equal(t.store.readVersion(attached.versionId).text, text);
    const zip = unzipSync(Uint8Array.from(t.store.export(w.id).bytes));
    assert.equal(strFromU8(zip["skills/unit-skill/SKILL.md"]), text);
  } finally {
    t.close();
  }
});

test("system handoff exports code rather than the newer test-evidence artifact", async () => {
  const t = setup();
  try {
    const { w } = await create(t, "system");
    const files = [
      {
        path: "package.json",
        content: JSON.stringify({
          type: "module",
          scripts: { start: "node server.mjs" },
        }),
      },
      { path: "server.mjs", content: "export {}" },
      { path: "test/api.test.mjs", content: "test" },
    ];
    const fp = t.store.inputFingerprint(w.id);
    t.store.artifact(
      w.id,
      "document",
      "源码",
      "```json\n" + JSON.stringify({ files }) + "\n```",
      { stage: "implementation", inputFingerprint: fp },
    );
    t.store.artifact(w.id, "test_evidence", "较新的测试依据", "{}", {
      stage: "implementation",
      inputFingerprint: fp,
    });
    const zip = unzipSync(Uint8Array.from(t.store.export(w.id).bytes));
    assert.equal(strFromU8(zip["system/server.mjs"]), "export {}");
    assert.equal(JSON.parse(strFromU8(zip["handoff.json"])).state, "draft");
  } finally {
    t.close();
  }
});

test("post-development evidence is scoped to the current source and invalidates only terminal review", async () => {
  const t = setup();
  try {
    const { p, w, provider } = await create(t, "system");
    const fp = t.store.inputFingerprint(w.id);
    function baseline(stage: string) {
      const id = uid(),
        run = uid(),
        stageId = uid();
      t.store.run(
        "INSERT INTO workflow_run VALUES(?,?,?,?,?,?,?)",
        run,
        w.id,
        "system@1.0.0",
        "delivered",
        "{}",
        1,
        "2026-11-18",
      );
      t.store.run(
        "INSERT INTO stage_run VALUES(?,?,?,?,?,?)",
        stageId,
        run,
        stage,
        "passed",
        1,
        1,
      );
      const output = t.store.artifact(w.id, "document", stage, body, {
        stage,
        inputFingerprint: fp,
      });
      t.store.run(
        "INSERT INTO baseline VALUES(?,?,?,?,?,?,?,?)",
        id,
        stageId,
        t.store.fingerprint(w.id),
        "approved",
        1,
        1,
        null,
        "2026-11-18",
      );
      t.store.run(
        "INSERT INTO baseline_member VALUES(?,?,?)",
        id,
        output,
        "output",
      );
      t.store.run(
        "UPDATE baseline SET sealed_at=? WHERE id=?",
        "2026-11-18",
        id,
      );
      return { id, output };
    }
    const research = baseline("research");
    for (const stage of ["product", "design", "architecture", "test-design"])
      baseline(stage);
    const code = baseline("implementation"),
      final = baseline("final-review");
    t.store.run("UPDATE work_item SET state='delivered' WHERE id=?", w.id);
    const record = {
      workId: w.id,
      targetVersionId: code.output,
      targetSha256: t.store.readVersion(code.output).object_hash,
      criterion: "AC-21",
      verdict: "inconclusive",
      environment: "unit fixture",
      reviewer: "tester",
      notes: "演练证据，非真实模型",
    };
    const stale = await t.service.command(
      request(
        "evidence.record",
        { ...record, targetVersionId: research.output },
        p.id,
        1,
      ),
    );
    assert.equal(stale.error?.code, "STALE_BASELINE");
    const other = await call(t, "project.create", { name: "另一个项目" });
    const wrongProject = await t.service.command(
      request("evidence.record", record, other.id, 1),
    );
    assert.equal(wrongProject.error?.code, "SCOPE_DENIED");
    const denied = await t.service.command(
      request("evidence.record", record, p.id, 1),
      { kind: "agent", projectId: p.id, workId: w.id },
    );
    assert.equal(denied.error?.code, "PERMISSION_REQUIRED");
    const saved = await call(t, "evidence.record", record, p.id, 1);
    assert.equal(t.store.inputFingerprint(w.id), fp);
    assert.equal(t.store.work(w.id).state, "paused");
    for (const b of [research, code])
      assert.equal(
        t.store.one("SELECT valid FROM baseline WHERE id=?", b.id).valid,
        1,
      );
    assert.equal(
      t.store.one("SELECT valid FROM baseline WHERE id=?", final.id).valid,
      0,
    );
    assert.equal(t.store.acceptanceEvidence(w.id)[0].id, saved.versionId);
    assert.equal(
      t.store.export(w.id).manifest.acceptance[0].targetSha256,
      record.targetSha256,
    );
    assert.equal(t.store.nextStage(w.id).id, "final-review");
    const review = await run(t, w, p, provider);
    assert.match(t.prompts.at(-1)!, /演练证据，非真实模型/);
    const draft = review.baselines.find((b) => b.valid && b.status === "draft");
    assert.ok(
      t.store.one(
        "SELECT 1 FROM baseline_member WHERE baseline_id=? AND version_id=? AND purpose='evidence'",
        draft.id,
        saved.versionId,
      ),
    );
    assert.equal(t.store.work(w.id).state, "paused");
  } finally {
    t.close();
  }
});
for (const mode of [
  "off",
  "fix",
  "fail",
  "unknown",
  "simulation",
  "system",
  "budget",
]) {
  test("bounded structural repair: " + mode, async () => {
    const t = setup((n) => ({
      text: n === 2 && mode === "fix" ? body : "缺项草稿",
      inputTokens: mode === "unknown" ? null : mode === "budget" ? 195000 : 30,
      outputTokens: 30,
      isSimulation: mode === "simulation",
    }));
    try {
      const { p, w, provider } = await create(
        t,
        mode === "system" ? "system" : "document",
      );
      await call(
        t,
        "work.start",
        {
          workId: w.id,
          providerId: provider.id,
          allowSend: true,
          tokenLimit: 200000,
          ...(mode === "off" ? {} : { repairOnce: true }),
        },
        p.id,
        w.revision,
      );
      while (t.service.active.has(w.id))
        await new Promise((r) => setTimeout(r, 5));
      const count = ["fix", "fail"].includes(mode) ? 2 : 1;
      assert.equal(t.prompts.length, count);
      if (count === 2) assert.match(t.prompts[1], /缺项草稿/);
      const d = t.store.detail(w.id);
      assert.equal(d.work.state, mode === "fix" ? "paused" : "blocked");
      assert.equal(
        d.artifacts.filter(
          (a: any) => a.metadata.purpose === "document-structure",
        ).length,
        count,
      );
      assert.equal(
        d.baselines.filter((b: any) => b.valid).length,
        mode === "fix" ? 1 : 0,
      );
    } finally {
      t.close();
    }
  });
}

test("an enhancement brief receives app facts and a correction carries its draft; empty advice is blocked", async () => {
  const t = setup((n) => ({
    text:
      n === 1
        ? body + "\n草稿标识ABC，资料尚不足，请先明确范围。"
        : body + "\nP0：保留上下文。验收：输入第二句话后应看到前一稿的修改。",
    inputTokens: 40,
    outputTokens: 50,
  }));
  try {
    const { p, provider } = await create(t);
    const w = t.store.createWork(p.id, {
      name: "计划",
      kind: "document",
      goal: "当前 JoJo Plan enhancement plan",
      criteria: ["给出改进方案"],
    });
    const first = await run(t, w, p, provider);
    assert.equal(first.work.state, "blocked");
    assert.match(t.prompts[0], /本地个人 AI 桌面应用/);
    assert.doesNotMatch(t.prompts[0], /护照|审计合格/);
    await call(
      t,
      "conversation.send",
      { workId: w.id, text: "I mean this app" },
      p.id,
    );
    const second = await run(t, w, p, provider);
    assert.match(t.prompts[1], /草稿标识ABC/);
    assert.match(t.prompts[1], /I mean this app/);
    assert.equal(second.work.state, "paused");
  } finally {
    t.close();
  }
});
test("explicit same-project document reference checks approval and freezes the source", async () => {
  const t = setup();
  try {
    const { w, p, provider } = await create(t);
    const d = await run(t, w, p, provider);
    const ref = d.artifacts.find((a: any) => a.kind === "document");
    const another = (pid: string) =>
      t.store.createWork(pid, {
        name: "其他",
        goal: "独立目标",
        kind: "document",
        criteria: ["正文"],
      });
    const target = another(p.id);
    const start = (x: any) =>
      t.service.command(
        request(
          "work.start",
          {
            workId: x.id,
            providerId: provider.id,
            allowSend: true,
            tokenLimit: 200000,
            referenceVersionId: ref.id,
          },
          x.project_id,
          1,
        ),
      );
    assert.equal((await start(target)).error?.code, "STALE_BASELINE");
    await call(
      t,
      "baseline.decide",
      {
        workId: w.id,
        fingerprint: d.fingerprint,
        verdict: "approve",
        reason: "synthetic",
      },
      p.id,
      1,
    );
    assert.equal(
      (await start(another(t.store.createProject("other").id))).error?.code,
      "SCOPE_DENIED",
    );
    await run(t, another(p.id), p, provider);
    assert.doesNotMatch(t.prompts.at(-1)!, /合成单元测试/);
    const r = await start(target);
    assert.equal(r.ok, true, JSON.stringify(r));
    while (t.service.active.has(target.id))
      await new Promise((r) => setTimeout(r, 5));
    assert.match(t.prompts.at(-1)!, /合成单元测试/);
    assert.equal(
      t.store
        .detail(target.id)
        .artifacts.find((a: any) => a.kind === "source_material").metadata
        .referenceVersionId,
      ref.id,
    );
    await call(t, "conversation.send", { workId: w.id, text: "修订" }, p.id);
    assert.equal((await start(another(p.id))).error?.code, "STALE_BASELINE");
  } finally {
    t.close();
  }
});

for (const invalid of [true, false])
  test(
    "section edits are version bound and protect untouched paragraphs: " +
      invalid,
    async () => {
      const original = body + "\n## 术语\n旧正文\n\n## 其他\n完全不动";
      const t = setup((n) => ({
        text: n === 1 ? original : invalid ? "# 整篇重写" : "新正文",
        inputTokens: 100,
        outputTokens: 30,
      }));
      try {
        const { p, w, provider } = await create(t);
        const initial = await run(t, w, p, provider);
        const prior = initial.artifacts.find((a: any) => a.kind === "document");
        const submit = (id: string, index: number) =>
          t.service.command(
            request(
              "work.start",
              {
                workId: w.id,
                providerId: provider.id,
                allowSend: true,
                tokenLimit: 200000,
                sectionEdit: { versionId: id, index, instruction: "只改术语" },
              },
              p.id,
              w.revision,
            ),
          );
        assert.equal((await submit(uid(), 1)).error?.code, "STALE_BASELINE");
        assert.equal((await submit(prior.id, 85)).error?.code, "VALIDATION");
        assert.equal(
          t.store.detail(w.id).messages.length,
          initial.messages.length,
        );
        assert.equal((await submit(prior.id, 1)).ok, true);
        while (t.service.active.has(w.id))
          await new Promise((r) => setTimeout(r, 5));
        const d = t.store.detail(w.id);
        const revised = d.artifacts
          .filter((a: any) => a.kind === "document")
          .at(-1);
        assert.equal(
          revised.text,
          invalid ? original : original.replace("旧正文", "新正文"),
        );
        assert.equal(revised.metadata.sectionApplied, !invalid);
        assert.equal(revised.metadata.priorVersionId, prior.id);
        assert.equal(d.work.state, invalid ? "blocked" : "paused");
        assert.match(t.prompts[1], /旧正文/);
        assert.doesNotMatch(t.prompts[1], /完全不动/);
        assert.equal(t.store.readVersion(prior.id).text, original);
        assert.equal((await submit(prior.id, 1)).error?.code, "STALE_BASELINE");
        assert.equal(t.prompts.length, 2);
      } finally {
        t.close();
      }
    },
  );
