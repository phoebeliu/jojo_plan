// Actual isolated preview and HTTP smoke test using synthetic source, no model.
import { Store, uid, now } from "../packages/core/src/store.js";
import { Service } from "../packages/core/src/service.js";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { resolve, join } from "node:path";
import assert from "node:assert/strict";
const out = resolve("output/acceptance/preview");
mkdirSync(out, { recursive: true });
const root = mkdtempSync(join(out, "data-"));
const store = new Store(root, resolve("packages/storage/migrations"));
const service = new Service(store, {
  run: async () => {
    throw Error("No model requested");
  },
});
const project = store.createProject("Synthetic preview");
const work = store.createWork(project.id, {
  name: "Preview fixture",
  kind: "system",
  runtime: "python",
  goal: "Verify preview",
  criteria: ["HTTP homepage"],
});
const body =
  'from http.server import HTTPServer,BaseHTTPRequestHandler\nimport os\nclass H(BaseHTTPRequestHandler):\n def do_GET(self):\n  self.send_response(200);self.end_headers();self.wfile.write(b"<h1>Preview fixture</h1>")\nHTTPServer((os.environ["HOST"],int(os.environ["PORT"])),H).serve_forever()\n';
const source = store.artifact(
  work.id,
  "document",
  "Synthetic code",
  "```json\n" +
    JSON.stringify({
      runtime: "python",
      files: [
        { path: "server.py", content: body },
        { path: "tests/test_api.py", content: "# fixture" },
      ],
    }) +
    "\n```",
  {
    stage: "implementation",
    inputFingerprint: store.inputFingerprint(work.id),
  },
);
const run = uid(),
  stage = uid(),
  baseline = uid();
store.run(
  "INSERT INTO workflow_run VALUES(?,?,?,?,?,?,?)",
  run,
  work.id,
  "system@1.0.0",
  "waiting_approval",
  "{}",
  1,
  now(),
);
store.run(
  "INSERT INTO stage_run VALUES(?,?,?,?,?,?)",
  stage,
  run,
  "implementation",
  "awaiting_review",
  1,
  1,
);
store.run(
  "INSERT INTO baseline VALUES(?,?,?,?,?,?,?,?)",
  baseline,
  stage,
  store.fingerprint(work.id),
  "draft",
  1,
  1,
  null,
  now(),
);
store.run(
  "INSERT INTO baseline_member VALUES(?,?,?)",
  baseline,
  source,
  "output",
);
store.run("UPDATE baseline SET sealed_at=? WHERE id=?", now(), baseline);
const request = (method: string, payload: any) => ({
  schemaVersion: 2,
  requestId: uid(),
  projectId: project.id,
  expectedRevision: null,
  method,
  payload,
});
try {
  const start = await service.command(
    request("preview.start", { workId: work.id, allowContainer: true }),
  );
  assert.equal(start.ok, true, JSON.stringify(start));
  const deadline = Date.now() + 180000;
  while (
    service.previews.get(work.id)?.state === "starting" &&
    Date.now() < deadline
  )
    await new Promise((r) => setTimeout(r, 500));
  console.log(
    service.snapshot().details.find((d) => d.work.id === work.id)?.preview,
  );
  const openedRequest = request("preview.open", { workId: work.id });
  const opened = await service.command(openedRequest);
  assert.equal(opened.ok, true, JSON.stringify(opened));
  const response = await fetch(opened.result.url);
  assert.equal(response.status, 200);
  assert.match(await response.text(), /Preview fixture/);
  assert.match(opened.result.url, /^http:\/\/127\.0\.0\.1:\d+\/$/);
  await service.command(request("preview.stop", { workId: work.id }));
  const stale = await service.command(openedRequest);
  assert.equal(stale.ok, false);
  writeFileSync(
    join(out, "results.json"),
    JSON.stringify(
      {
        synthetic: true,
        passed: true,
        dataRoot: root,
        loopbackUrl: opened.result.url,
        stoppedUrlRejected: true,
        modelCalls: 0,
      },
      null,
      2,
    ),
  );
  console.log(
    "PASS trusted preview API launches container, serves actual HTTP and rejects stopped links",
  );
} finally {
  await service.stop();
  store.close();
}
