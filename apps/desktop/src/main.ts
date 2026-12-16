import { wordDocument } from "../../../packages/core/src/word.js";
import {
  app,
  BrowserWindow,
  ipcMain,
  utilityProcess,
  safeStorage,
  dialog,
  shell,
} from "electron";
import { join } from "node:path";
import {
  existsSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
  renameSync,
  statSync,
} from "node:fs";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
let win: BrowserWindow;
let worker: ReturnType<typeof utilityProcess.fork>;
let quitting = false;
let finishQuit: (() => void) | undefined;
const pending = new Map<
  string,
  { resolve: (v: any) => void; reject: (e: any) => void }
>();
const keys = new Map<string, string>();
const root = process.env.JOJO_DATA_DIR || app.getPath("userData");
let codex = process.env.JOJO_CODEX_PATH || "";
function send(request: any) {
  return new Promise<any>((resolve, reject) => {
    const callId = randomUUID();
    pending.set(callId, { resolve, reject });
    worker.postMessage({ callId, request });
    const timer = setTimeout(() => {
      if (pending.delete(callId)) reject(Error("服务响应超时"));
    }, 10000);
    timer.unref();
  });
}
mkdirSync(root, { recursive: true, mode: 0o700 });
app.setPath("userData", root);
const ownsInstance = app.requestSingleInstanceLock();
if (!ownsInstance) app.quit();
app.on("second-instance", () => {
  if (win) {
    if (win.isMinimized()) win.restore();
    win.focus();
  }
});
if (ownsInstance)
  app.whenReady().then(() => {
    mkdirSync(root, { recursive: true, mode: 0o700 });
    const keyFile = join(root, "credentials.json");
    if (existsSync(keyFile)) {
      const data = JSON.parse(readFileSync(keyFile, "utf8"));
      for (const [id, value] of Object.entries(data))
        try {
          if (safeStorage.isEncryptionAvailable())
            keys.set(
              id,
              safeStorage.decryptString(Buffer.from(value as string, "base64")),
            );
        } catch {}
    }
    if (!codex) {
      const known =
        "/Applications/Codex.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex";
      if (existsSync(known)) codex = known;
      else
        try {
          codex = execFileSync("/usr/bin/which", ["codex"], {
            encoding: "utf8",
          }).trim();
        } catch {}
    }
    worker = utilityProcess.fork(
      join(__dirname, "worker.js"),
      [
        root,
        app.isPackaged
          ? join(process.resourcesPath, "migrations")
          : join(app.getAppPath(), "packages/storage/migrations"),
        codex,
        app.isPackaged
          ? join(process.resourcesPath, "jojo-vision")
          : join(app.getAppPath(), "dist/jojo-vision"),
      ],
      { serviceName: "Jojo Domain Service" },
    );
    worker.on("message", (message: any) => {
      if (message.stopped) {
        finishQuit?.();
        return;
      }
      if (message.callId) {
        const p = pending.get(message.callId);
        if (p) {
          pending.delete(message.callId);
          p.resolve(message.response);
        }
      } else if (message.ready)
        worker.postMessage({ keys: Object.fromEntries(keys) });
      else if (win && !win.isDestroyed())
        win.webContents.send("jojo:event", message);
    });
    worker.on("exit", () => {
      finishQuit?.();
      for (const p of pending.values())
        p.reject(Error("后台服务已退出，重开应用后可恢复工作"));
      pending.clear();
    });
    win = new BrowserWindow({
      width: 1440,
      height: 960,
      minWidth: 860,
      minHeight: 650,
      title: "Jojo Plan",
      backgroundColor: "#faf9f6",
      webPreferences: {
        preload: join(__dirname, "preload.cjs"),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
      },
    });
    win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    win.webContents.on("will-navigate", (e) => e.preventDefault());
    const trusted = (event: any) => {
      if (
        event.sender !== win.webContents ||
        event.senderFrame !== win.webContents.mainFrame
      )
        throw Error("非法调用来源");
    };
    ipcMain.handle("jojo:command", async (event, request) => {
      trusted(event);
      return send(request);
    });
    ipcMain.handle("jojo:preview", async (event, { workId, projectId }) => {
      trusted(event);
      const response = await send({
        schemaVersion: 2,
        requestId: randomUUID(),
        projectId,
        expectedRevision: null,
        method: "preview.open",
        payload: { workId },
      });
      if (!response.ok) return response;
      if (!/^http:\/\/127\.0\.0\.1:\d+\/$/.test(response.result.url))
        throw Error("预览地址无效");
      await shell.openExternal(response.result.url);
      return { ok: true };
    });
    ipcMain.handle(
      "jojo:import",
      async (
        event,
        {
          workId,
          projectId,
          firstPage = 1,
          lastPage = 20,
          origin = "本机文件 · 用户选择",
        },
      ) => {
        trusted(event);
        const chosen = await dialog.showOpenDialog(win, {
          properties: ["openFile", "multiSelections"],
          filters: [
            {
              name: "文本、PDF与图片",
              extensions: [
                "md",
                "txt",
                "csv",
                "json",
                "pdf",
                "png",
                "jpg",
                "jpeg",
              ],
            },
          ],
        });
        if (chosen.canceled) return { imported: 0 };
        if (chosen.filePaths.length > 10) throw Error("一次最多导入10个文件");
        const materials = chosen.filePaths.map((file) => {
          const binary = /\.(pdf|png|jpe?g)$/i.test(file);
          if (statSync(file).size > (binary ? 8 * 1024 * 1024 : 200000))
            throw Error("文本上限200KB，PDF/图片上限8MB");
          const bytes = readFileSync(file);
          const text = binary
            ? bytes.toString("base64")
            : new TextDecoder("utf-8", { fatal: true }).decode(bytes);
          return { file, text, binary };
        });
        if (materials.reduce((n, m) => n + m.text.length, 0) > 32 * 1024 * 1024)
          throw Error("本次导入超过32MB，请拆分");
        let imported = 0;
        for (const { file, text, binary } of materials) {
          const response = await send({
            schemaVersion: 2,
            requestId: randomUUID(),
            projectId,
            expectedRevision: null,
            method: binary ? "material.ingest" : "material.import",
            payload: {
              workId,
              name: file.split("/").at(-1),
              ...(binary ? { base64: text, firstPage, lastPage } : { text }),
              origin,
            },
          });
          if (!response.ok) throw Error(response.error.message);
          imported++;
          if (binary && imported < materials.length) {
            const deadline = Date.now() + 70000;
            while (true) {
              const snapshot = await send({
                schemaVersion: 2,
                requestId: randomUUID(),
                projectId: null,
                expectedRevision: null,
                method: "app.snapshot",
                payload: {},
              });
              const job = snapshot.result?.details
                .find((d: any) => d.work.id === workId)
                ?.jobs.find((j: any) => j.id === response.result.operationId);
              if (job && job.state !== "running") break;
              if (Date.now() > deadline)
                throw Error("已导入的文件正在解析，请待完成后继续下一批");
              await new Promise((r) => setTimeout(r, 250));
            }
          }
        }
        return { imported };
      },
    );
    ipcMain.handle("jojo:key", async (event, { providerId, key }) => {
      trusted(event);
      if (
        typeof providerId !== "string" ||
        typeof key !== "string" ||
        key.length > 10000
      )
        throw Error("无效凭据");
      if (!safeStorage.isEncryptionAvailable())
        throw Error("本机安全存储不可用，未保存明文密钥");
      keys.set(providerId, key);
      writeFileSync(
        keyFile + ".tmp",
        JSON.stringify(
          Object.fromEntries(
            [...keys].map(([id, v]) => [
              id,
              safeStorage.encryptString(v).toString("base64"),
            ]),
          ),
        ),
        { mode: 0o600 },
      );
      renameSync(keyFile + ".tmp", keyFile);
      worker.postMessage({ keys: Object.fromEntries(keys) });
      return true;
    });
    ipcMain.handle(
      "jojo:markdown",
      async (event, { workId, projectId, versionId, format }) => {
        trusted(event);
        const snapshot = await send({
          schemaVersion: 2,
          requestId: randomUUID(),
          projectId: null,
          expectedRevision: null,
          method: "app.snapshot",
          payload: {},
        });
        const detail = snapshot.result?.details.find(
          (d: any) =>
            d.work.id === workId &&
            d.work.project_id === projectId &&
            d.work.kind === "document",
        );
        const version = detail?.artifacts.find(
          (a: any) => a.id === versionId && a.kind === "document",
        );
        if (!version) throw Error("文档版本不可用");
        const name = detail.work.name
          .replace(/[\\/:*?"<>|\x00-\x1f]/g, "-")
          .replace(/^\.+/, "")
          .slice(0, 48);
        const word = format === "docx",
          ext = word ? "docx" : "md";
        const r = await dialog.showSaveDialog(win, {
          defaultPath: (name || "文档") + "." + ext,
          filters: [
            { name: word ? "Word 文档" : "Markdown", extensions: [ext] },
          ],
        });
        if (r.canceled || !r.filePath) return false;
        if (!r.filePath.toLowerCase().endsWith("." + ext))
          throw Error("扩展名不匹配");
        writeFileSync(
          r.filePath,
          word ? wordDocument(version.text) : version.text,
        );
        return true;
      },
    );
    ipcMain.handle("jojo:export", async (event, data) => {
      trusted(event);
      const request = data.request;
      if (request?.method !== "data.export") throw Error("仅允许导出交接包");
      const response = await send(request);
      if (!response.ok) return response;
      const r = await dialog.showSaveDialog(win, {
        defaultPath: response.result.name,
        filters: [{ name: "交接包", extensions: ["zip"] }],
      });
      if (!r.canceled && r.filePath)
        writeFileSync(r.filePath, Buffer.from(response.result.bytes));
      return { saved: !r.canceled };
    });
    win.loadFile(join(__dirname, "index.html"));
  });
app.on("window-all-closed", () => app.quit());
app.on("before-quit", (event) => {
  if (quitting || !worker) return;
  event.preventDefault();
  if (finishQuit) return;
  const timer = setTimeout(() => finishQuit?.(), 15000);
  finishQuit = () => {
    if (quitting) return;
    quitting = true;
    clearTimeout(timer);
    worker.kill();
    app.quit();
  };
  worker.postMessage({ stop: true });
});
