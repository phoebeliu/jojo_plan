import { test } from "node:test";
import assert from "node:assert/strict";
import { processOutcome } from "../../apps/desktop/src/execution.js";

test("transient model error is recovered only with completed turn and successful exit", () => {
  const logs = [
    { text: '{"type":"error"}' },
    { text: '{"type":"turn.completed"}' },
  ];
  assert.match(
    processOutcome({ state: "exited", exit_code: 0, logs }),
    /后续模型已返回结果/,
  );
  assert.equal(
    processOutcome({ state: "uncertain", exit_code: null, logs }),
    "结果待核对",
  );
  assert.equal(
    processOutcome({ state: "failed", exit_code: 1, logs }),
    "执行失败",
  );
  assert.equal(
    processOutcome({ state: "running", exit_code: null, logs }),
    "执行中",
  );
  assert.doesNotMatch(
    processOutcome({ state: "exited", exit_code: 0, logs: [logs[0]] }),
    /后续模型已返回结果/,
  );
});
