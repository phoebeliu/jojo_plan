/* Native UI regression with a local synthetic model endpoint. */
const { _electron } = require("playwright");
const { createServer } = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const root = path.resolve(__dirname, "..");
const out = path.join(root, "output/acceptance/simple-ui");
fs.mkdirSync(out, { recursive: true });
const data = fs.mkdtempSync(path.join(out, "data-"));
let app;
let calls = 0;
const prompts = [];
const server = createServer(async (req, res) => {
  let body = "";
  for await (const chunk of req) body += chunk;
  prompts.push(JSON.parse(body));
  calls++;
  const skill =
    "---\nname: brief-helper\ndescription: 用于整理简报\n---\n# 简报助手\n## 输入\n接收主题\n## 步骤\n提取要点\n## 输出\n一段简报\n## 正反例\n有主题时整理，无主题时询问\n## 验收与边界\n局限：本次为合成传输。\n" +
    "只使用所提供材料。".repeat(15);
  const text =
    calls === 9
      ? "用户选中一份已批准研究后，Jojo 将版本加入本次材料。验收：选择文档后应显示来源名称。"
      : calls === 6
        ? "# 合成体验研究\n已批准的合成研究标记。" +
          "这是本地回归使用的样例。".repeat(18) +
          "\n## 局限\n没有真实访谈。"
        : calls === 7
          ? "# 应用改进\n空洞初稿标记。" +
            "请先给出范围和目标，再提供足够的材料。".repeat(12) +
            "\n## 局限\n待确认。"
          : calls === 8
            ? "# 让修改意见直接作用于文档\n先解决用户需要重复描述上下文的问题。以下内容是合成回归示例。\n## P0 · 保留上版\n在用户补一句修改意见时，将同一工作上版作为参考，保持原稿可读。\n**验收**：输入修改意见后应看到新文档，原稿可从历史打开。\n## P1 · 选用依据\n明确显示同项目可引用的研究，只有选中才发送。\n## 局限\n本次仅验证界面和数据传输，没有真实用户耗时数据。"
            : calls === 4
              ? "缺少结构的合成草稿"
              : calls === 2
                ? skill
                : "# 合成方案\n" +
                  "仅验证原生交互、保存与模型传输。".repeat(20) +
                  "\n## 假设与局限\n合成响应。";
  res.writeHead(200, { "Content-Type": "text/event-stream" });
  for (const message of [
    {
      id: "fixture",
      object: "chat.completion.chunk",
      created: 1,
      model: "fixture",
      choices: [
        {
          index: 0,
          delta: { role: "assistant", content: text },
          finish_reason: null,
        },
      ],
    },
    {
      id: "fixture",
      object: "chat.completion.chunk",
      created: 1,
      model: "fixture",
      choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
      usage: { prompt_tokens: 20, completion_tokens: 40, total_tokens: 60 },
    },
  ])
    res.write("data: " + JSON.stringify(message) + "\n\n");
  res.end("data: [DONE]\n\n");
});
(async () => {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  app = await _electron.launch({
    executablePath:
      process.env.JOJO_PACKAGED_APP ||
      path.join(
        root,
        "node_modules/electron/dist/Electron.app/Contents/MacOS/Electron",
      ),
    args: process.env.JOJO_PACKAGED_APP ? [] : [root],
    env: { ...process.env, JOJO_DATA_DIR: data },
    timeout: 60000,
  });
  const page = await app.firstWindow();
  page.setDefaultTimeout(12000);
  await page.getByText("后台服务已连接").waitFor();
  await page.evaluate(async (base) => {
    const r = await window.jojo.command({
      schemaVersion: 2,
      requestId: crypto.randomUUID(),
      projectId: null,
      expectedRevision: null,
      method: "provider.save",
      payload: {
        name: "合成接口",
        protocol: "openai-completions",
        baseUrl: base,
        modelId: "fixture",
      },
    });
    await window.jojo.saveKey(r.result.id, "synthetic-key");
  }, `http://127.0.0.1:${server.address().port}/v1`);
  async function create(goal, kind) {
    if (calls) await page.getByRole("button", { name: "＋ 新工作" }).click();
    await page.getByLabel("需求", { exact: true }).fill(goal);
    await page
      .locator(".destination")
      .filter({ hasText: "合成接口" })
      .waitFor();
    assert.equal(await page.getByLabel("使用模型").isVisible(), false);
    assert.match(
      await page.locator(".destination").innerText(),
      kind === "skill" ? /Skill/ : /文档/,
    );
    if (!calls) {
      await page.screenshot({ path: path.join(out, "home.png") });
      await page.getByText("＋ 添加材料").click();
      const file = page.locator("#text-file");
      await file.setInputFiles({
        name: "notes.md",
        mimeType: "text/plain",
        buffer: Buffer.from("合成文件标记"),
      });
      await page.waitForFunction(() =>
        document
          .querySelector('[aria-label="粘贴材料"]')
          .value.includes("合成文件标记"),
      );
      await file.setInputFiles({
        name: "broken.txt",
        mimeType: "text/plain",
        buffer: Buffer.from([255]),
      });
      await page.getByRole("alert").waitFor();
      assert.match(
        await page.getByLabel("粘贴材料", { exact: true }).inputValue(),
        /合成文件标记/,
      );
      await page.getByText("清空材料").click();
      await page.getByLabel("需求", { exact: true }).press("Enter");
      assert.equal(calls, 0);
      await page
        .getByLabel("粘贴材料", { exact: true })
        .fill("合成参考标记123");
    }
    if (!calls)
      await page.getByLabel("需求", { exact: true }).press("Meta+Enter");
    else
      await page
        .getByRole("button", { name: "允许发送并开始 ↑", exact: true })
        .click();
    await page
      .getByRole("button", { name: "审阅当前成果", exact: true })
      .waitFor();
  }
  await create("把合成资料整理为可审阅方案", "document");
  await page.getByRole("button", { name: "专注阅读", exact: true }).click();
  await page
    .locator(".reading-mode .paper")
    .getByRole("heading", { name: "合成方案", exact: true })
    .waitFor();
  const destination = path.join(data, "export.md");
  await app.evaluate(({ dialog }, file) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: file });
  }, destination);
  await page.getByLabel("导出当前所读版本").selectOption("md");
  await page.waitForFunction(() =>
    document
      .querySelector(".paper header select")
      .selectedOptions[0].textContent.includes("已保存"),
  );
  assert.equal(
    fs.readFileSync(destination, "utf8"),
    "# 合成方案\n" +
      "仅验证原生交互、保存与模型传输。".repeat(20) +
      "\n## 假设与局限\n合成响应。",
  );
  await page.keyboard.press("Escape");
  await page.locator(".thread").waitFor();
  assert.equal(calls, 1);
  assert.match(JSON.stringify(prompts[0]), /合成参考标记123/);
  assert.doesNotMatch(JSON.stringify(prompts[0]), /合成文件标记/);
  await page.screenshot({ path: path.join(out, "document.png") });
  console.log("PASS describe, start, open document without advanced controls");
  await create("制作一个整理简报的Skill", "skill");
  await page.getByRole("button", { name: "审阅当前成果", exact: true }).click();
  await page.getByRole("button", { name: "确认当前版本满足约定" }).click();
  await page.getByLabel("关闭详情").click();
  await page
    .getByRole("button", { name: "加载并查看效果", exact: true })
    .click();
  await page
    .getByLabel("样例输入", { exact: true })
    .fill("整理一个关于发布计划的简报");
  await page.getByLabel("允许将样例与 Skill 发送给选定模型").check();
  await page.getByRole("button", { name: "运行样例", exact: true }).click();
  await page
    .getByRole("dialog")
    .getByRole("heading", { name: "合成方案", exact: true })
    .waitFor();
  assert.equal(calls, 3);
  assert.doesNotMatch(JSON.stringify(prompts[1]), /合成参考标记123/);
  assert.match(JSON.stringify(prompts.at(-1)), /brief-helper/);
  assert.match(JSON.stringify(prompts.at(-1)), /整理一个关于发布计划/);
  await page.screenshot({ path: path.join(out, "skill-trial.png") });
  console.log(
    "PASS approved Skill executes with sample and renders actual returned result",
  );
  await page.getByLabel("关闭详情").click();
  await page.getByRole("button", { name: "＋ 新工作" }).click();
  await page.getByLabel("需求", { exact: true }).fill("写一份合成修正报告");
  await page.locator(".new-options summary").click();
  await page.getByLabel(/结构检查失败时/).check();
  await page.locator(".new-options summary").click();
  await page.getByRole("button", { name: "允许发送并开始 ↑" }).click();
  await page.getByRole("button", { name: "审阅当前成果" }).waitFor();
  assert.equal(calls, 5);
  assert.match(JSON.stringify(prompts[4]), /缺少结构的合成草稿/);
  console.log(
    "PASS one authorized repair includes the failed draft, stops for review",
  );
  await create("Jojo Plan 合成体验研究", "document");
  await page.getByRole("button", { name: "审阅当前成果" }).click();
  await page.getByRole("button", { name: "确认当前版本满足约定" }).click();
  await page.getByLabel("关闭详情").click();
  await page.getByRole("button", { name: "＋ 新工作" }).click();
  await page
    .getByLabel("需求", { exact: true })
    .fill("给 JoJo Plan 一份 enhancement plan");
  await page.getByRole("button", { name: /引用已批准文档/ }).waitFor();
  await page.getByRole("button", { name: "允许发送并开始 ↑" }).click();
  await page.locator(".gap").waitFor();
  assert.equal(
    await page.getByRole("button", { name: "审阅当前成果" }).count(),
    0,
  );
  assert.match(JSON.stringify(prompts[6]), /本地个人 AI 桌面应用/);
  assert.doesNotMatch(JSON.stringify(prompts[6]), /已批准的合成研究标记/);
  await page.getByLabel("补充要求").fill("I mean this app. Make it concrete.");
  await page.getByRole("button", { name: /引用已批准文档/ }).click();
  await page.getByRole("button", { name: "允许发送并生成新版 ↑" }).click();
  await page.locator(".paper").getByText("让修改意见直接作用于文档").waitFor();
  assert.equal(calls, 8);
  for (const phrase of [
    "已批准的合成研究标记",
    "空洞初稿标记",
    "Make it concrete",
  ])
    assert.ok(JSON.stringify(prompts[7]).includes(phrase));
  await page.getByRole("button", { name: "查看上一稿" }).click();
  await page
    .locator(".paper")
    .getByText(/空洞初稿标记/)
    .waitFor();
  const docx = path.join(data, "previous.docx");
  await app.evaluate(({ dialog }, file) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: file });
  }, docx);
  await page.getByLabel("导出当前所读版本").selectOption("docx");
  await page.waitForFunction(() =>
    document
      .querySelector(".paper header select")
      .selectedOptions[0].textContent.includes("已保存"),
  );
  const { unzipSync, strFromU8 } = require("fflate");
  const oldXml = strFromU8(
    unzipSync(fs.readFileSync(docx))["word/document.xml"],
  );
  assert.match(oldXml, /空洞初稿标记/);
  assert.doesNotMatch(oldXml, /让修改意见直接作用于文档/);
  await page.getByRole("button", { name: "返回当前版本" }).click();
  await page.screenshot({ path: path.join(out, "revision.png") });
  const paperText = await page.locator(".paper-body").innerText();
  await page.getByRole("button", { name: "专注阅读" }).click();
  await page.screenshot({ path: path.join(out, "focus.png") });
  await page.getByLabel("修改范围").selectOption("1");
  await page.waitForFunction(() =>
    document.activeElement.matches(".composer textarea"),
  );
  await page.getByLabel("补充要求").fill("加上可测试的场景");
  await page.getByRole("button", { name: "允许发送并修改本节 ↑" }).click();
  await page.getByText(/已修改「P1/).waitFor();
  assert.equal(calls, 9);
  assert.equal(
    await page.locator(".paper-body").innerText(),
    paperText.replace(
      "明确显示同项目可引用的研究，只有选中才发送。",
      "用户选中一份已批准研究后，Jojo 将版本加入本次材料。验收：选择文档后应显示来源名称。",
    ),
  );
  await page.getByRole("button", { name: "看改动", exact: true }).click();
  assert.match(await page.locator(".compare").innerText(), /只有选中才发送/);
  assert.match(await page.locator(".compare").innerText(), /应显示来源名称/);
  await page.screenshot({ path: path.join(out, "changes.png") });
  await page.getByRole("button", { name: "返回正文" }).click();
  console.log(
    "PASS scoped revision preserves every unrelated section and shows changes",
  );
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].setSize(860, 650),
  );
  await page.waitForFunction(() => innerWidth <= 860);
  assert.ok(
    await page.evaluate(() =>
      [".paper", ".composer", ".timeline", "main"].every((sel) => {
        const el = document.querySelector(sel);
        return (
          el.scrollWidth <= el.clientWidth + 1 &&
          el.getBoundingClientRect().bottom <= innerHeight + 1
        );
      }),
    ),
  );
  await page.screenshot({ path: path.join(out, "narrow.png") });
  console.log(
    "PASS plan gap, explicit reference, two-turn revision and compact side-by-side reading",
  );
  fs.writeFileSync(
    path.join(out, "results.json"),
    JSON.stringify(
      {
        synthetic: true,
        modelCalls: calls,
        documentFlow: true,
        skillTrial: true,
      },
      null,
      2,
    ),
  );
})()
  .catch(async (e) => {
    if (app) {
      const p = await app.firstWindow();
      await p.screenshot({ path: path.join(out, "failure.png") });
      console.error(
        await p
          .locator(".panel")
          .innerText()
          .catch(() => "no panel"),
      );
    }
    console.error(e);
    process.exitCode = 1;
  })
  .finally(async () => {
    if (app) await app.close();
    server.close();
  });
