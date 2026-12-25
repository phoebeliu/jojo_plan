/* Packaged preview UI/IPC, real containers and HTTP; synthetic source, no model. */
const { _electron } = require("playwright");
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const out = path.resolve("output/acceptance/preview");
const fixture = JSON.parse(
  fs.readFileSync(path.join(out, "results.json"), "utf8"),
);
let app;
const pause = () => new Promise((resolve) => setTimeout(resolve, 200));
async function openedUrl() {
  for (let i = 0; i < 25; i++) {
    const url = await app.evaluate(() => global.previewOpened);
    if (url) return url;
    await pause();
  }
  assert.fail("Trusted external-open IPC did not complete");
}
async function unreachable(url) {
  for (let i = 0; i < 40; i++) {
    try {
      await fetch(url, { signal: AbortSignal.timeout(500) });
    } catch {
      return;
    }
    await pause();
  }
  assert.fail("Preview still responds after cleanup");
}
(async () => {
  app = await _electron.launch({
    executablePath:
      process.env.JOJO_PACKAGED_APP ||
      path.resolve(
        "node_modules/electron/dist/Electron.app/Contents/MacOS/Electron",
      ),
    args: process.env.JOJO_PACKAGED_APP ? [] : [path.resolve(".")],
    env: { ...process.env, JOJO_DATA_DIR: fixture.dataRoot },
    timeout: 60000,
  });
  const page = await app.firstWindow();
  page.setDefaultTimeout(15000);
  await page.getByText("后台服务已连接").waitFor();
  await page.locator(".resume").click();
  console.log("Preview UI connected");
  await page.screenshot({ path: path.join(out, "native-preview-before.png") });
  await app.evaluate(({ shell }) => {
    global.previewOpened = "";
    shell.openExternal = async (url) => {
      global.previewOpened = url;
    };
  });
  await page.getByLabel("允许 Docker 运行及首次下载官方基础镜像").check();
  await page.getByRole("button", { name: "启动项目预览", exact: true }).click();
  const view = page.getByRole("button", { name: "查看项目", exact: true });
  await view.waitFor({ timeout: 180000 });
  console.log("Preview ready");
  await page
    .locator(".execution")
    .getByRole("button", { name: /1 个后台 Job/ })
    .click();
  await page
    .getByRole("heading", { name: "本机项目预览", exact: true })
    .waitFor();
  await page.getByLabel("关闭详情").click();
  await page.getByRole("button", { name: "＋ 新工作" }).click();
  await page.getByRole("button", { name: /其他工作.*1 个后台 Job/ }).click();
  await page.getByRole("button", { name: /查看执行详情/ }).click();
  await page
    .getByRole("heading", { name: "本机项目预览", exact: true })
    .waitFor();
  await page.getByLabel("关闭详情").click();
  await view.click();
  const url = await openedUrl();
  assert.match(url, /^http:\/\/127\.0\.0\.1:\d+\/$/);
  const response = await fetch(url);
  assert.equal(response.status, 200);
  assert.match(await response.text(), /Preview fixture/);
  await page.screenshot({ path: path.join(out, "native-project-preview.png") });
  await page.getByRole("button", { name: "停止预览", exact: true }).click();
  await unreachable(url);
  await page.getByLabel("允许 Docker 运行及首次下载官方基础镜像").check();
  await page.getByRole("button", { name: "启动项目预览", exact: true }).click();
  await view.waitFor({ timeout: 180000 });
  await app.evaluate(() => {
    global.previewOpened = "";
  });
  await view.click();
  const secondUrl = await openedUrl();
  await app.close();
  app = null;
  await unreachable(secondUrl);
  fs.writeFileSync(
    path.join(out, "native-results.json"),
    JSON.stringify(
      {
        syntheticSource: true,
        modelCalls: 0,
        previewUi: true,
        loopbackHttp: true,
        stopCleanup: true,
        quitCleanup: true,
        backgroundJobVisible: true,
        note: "External browser launch intercepted; actual IPC-selected URL fetched over HTTP.",
      },
      null,
      2,
    ),
  );
  console.log(
    "PASS packaged preview button, trusted IPC, actual HTTP, stop and app-quit cleanup",
  );
})()
  .catch(async (e) => {
    if (app) {
      const page = await app.firstWindow();
      await page.screenshot({
        path: path.join(out, "native-preview-failure.png"),
      });
      console.error(await page.locator("main").innerText());
    }
    console.error(e);
    process.exitCode = 1;
  })
  .finally(async () => {
    if (app) await app.close();
  });
