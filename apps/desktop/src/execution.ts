export const executionLabels: Record<string, string> = {
  starting: "正在启动",
  running: "执行中",
  succeeded: "已完成",
  exited: "已结束",
  failed: "执行失败",
  uncertain: "结果待核对",
  paused: "已暂停",
  cancelled: "已取消",
  stale: "依据已变化",
};

export function processOutcome(process: {
  state: string;
  exit_code: number | null;
  logs: { text: string }[];
}) {
  let errorSeen = false;
  let completed = false;
  for (const log of process.logs) {
    try {
      const event = JSON.parse(log.text);
      if (event.type === "error" || event.itemType === "error")
        errorSeen = true;
      if (event.type === "turn.completed") completed = true;
    } catch {
      // Older process logs may contain ordinary text.
    }
  }
  if (process.state === "exited" && process.exit_code === 0) {
    return completed && errorSeen
      ? "已完成。调用期间出现过错误事件，后续模型已返回结果。"
      : "进程已正常完成。";
  }
  return executionLabels[process.state] || process.state;
}
