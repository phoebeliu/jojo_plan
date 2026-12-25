import { sections, changedRange } from "../../../packages/core/src/sections.js";
import { planGaps, refersToHost } from "../../../packages/core/src/brief.js";
import { plans, suggestKind } from "./intake.js";
import React, { useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import { executionLabels, processOutcome } from "./execution.js";
declare const JOJO_VERSION: string;
declare global {
  interface Window {
    jojo: {
      command: (r: any) => Promise<any>;
      openPreview: (workId: string, projectId: string) => Promise<any>;
      importFiles: (
        workId: string,
        projectId: string,
        options?: any,
      ) => Promise<any>;
      saveKey: (id: string, key: string) => Promise<any>;
      saveMarkdown: (
        workId: string,
        projectId: string,
        versionId: string,
        format?: "md" | "docx",
      ) => Promise<boolean>;
      export: (r: any) => Promise<any>;
      onEvent: (f: () => void) => () => void;
    };
  }
}
function inline(text: string) {
  return text
    .split(/(\*\*[^*]+\*\*|`[^`]+`)/g)
    .map((part, i) =>
      part.startsWith("**") && part.endsWith("**") ? (
        <strong key={i}>{part.slice(2, -2)}</strong>
      ) : part.startsWith("`") && part.endsWith("`") ? (
        <code key={i}>{part.slice(1, -1)}</code>
      ) : (
        part
      ),
    );
}
function RunningTime({ since }: { since: string }) {
  const [clock, setClock] = useState(Date.now);
  useEffect(() => {
    const t = setInterval(() => setClock(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const seconds = Math.max(0, Math.floor((clock - Date.parse(since)) / 1000));
  return (
    <div className="elapsed">
      <i />
      正在等待模型返回 · {Math.floor(seconds / 60)}:
      {String(seconds % 60).padStart(2, "0")}
      {seconds >= 45 && (
        <p>可以先处理其他工作。暂停会中止本次调用，用量可能需要核对。</p>
      )}
    </div>
  );
}
function Markdown({ text }: { text: string }) {
  const blocks = text.split(/(```[\s\S]*?```)/g);
  const cells = (value: string) =>
    value
      .trim()
      .replace(/^\||\|$/g, "")
      .split("|")
      .map((cell) => cell.trim());
  const tableLine = (value?: string) => value?.trim().startsWith("|");
  const divider = (value?: string) =>
    !!value &&
    tableLine(value) &&
    cells(value).every((cell) => /^:?-{3,}:?$/.test(cell));
  return (
    <div className="markdown">
      {blocks.map((block, i) => {
        if (block.startsWith("```"))
          return (
            <pre key={i}>
              <code>
                {block.replace(/^```[^\n]*\n?/, "").replace(/```$/, "")}
              </code>
            </pre>
          );
        let tableEnd = -1;
        return block.split("\n").map((line, j, lines) => {
          if (j <= tableEnd) return null;
          if (tableLine(line) && divider(lines[j + 1])) {
            const header = cells(line);
            const rows = [];
            for (let k = j + 2; tableLine(lines[k]); k++)
              rows.push(cells(lines[k]));
            tableEnd = j + 1 + rows.length;
            return (
              <div
                className="table-scroll"
                key={j}
                tabIndex={0}
                aria-label="表格"
              >
                <table>
                  <thead>
                    <tr>
                      {header.map((cell, k) => (
                        <th key={k} scope="col">
                          {inline(cell)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row, k) => (
                      <tr key={k}>
                        {header.map((_, n) => (
                          <td key={n}>{inline(row[n] ?? "")}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          }
          if (/^---\s*$/.test(line)) return <hr key={j} />;
          if (/^>/.test(line))
            return line.trim() === ">" ? null : (
              <blockquote key={j}>
                {inline(line.replace(/^>\s?/, ""))}
              </blockquote>
            );
          const h = /^(#{1,4})\s+(.+)/.exec(line);
          if (h)
            return React.createElement(
              `h${Math.min(h[1].length + 1, 5)}`,
              { key: `${i}-${j}` },
              inline(h[2]),
            );
          if (/^[-*]\s+/.test(line))
            return (
              <p className="list-line" key={`${i}-${j}`}>
                • {inline(line.slice(2))}
              </p>
            );
          return line.trim() ? <p key={`${i}-${j}`}>{inline(line)}</p> : null;
        });
      })}
    </div>
  );
}
const outcomeLabels: Record<string, string> = {
  passed: "通过",
  failed: "失败",
  inconclusive: "证据不足",
};
function AcceptanceForm({
  target,
  records,
  busy,
  save,
}: {
  target: any;
  records: any[];
  busy: boolean;
  save: (draft: any) => Promise<any>;
}) {
  const [submitting, setSubmitting] = useState(false);
  return (
    <article>
      <h3>研发验收记录</h3>
      <p className="note">
        关联源码成果 {target.id} · SHA-256 {target.object_hash}
      </p>
      {records.map((entry) => (
        <section key={entry.id}>
          <h4>
            {entry.metadata.criterion} · {outcomeLabels[entry.metadata.verdict]}
          </h4>
          <p>
            {entry.metadata.reviewer} · {entry.metadata.environment}
          </p>
          <Markdown text={entry.text} />
        </section>
      ))}
      <p>登记的结果供终审核对。新增记录会更新终审依据，保留研发及前序审阅。</p>
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          if (submitting || busy) return;
          const form = event.currentTarget;
          const fields = Object.fromEntries(new FormData(form));
          setSubmitting(true);
          try {
            if (
              await save({
                ...fields,
                targetVersionId: target.id,
                targetSha256: target.object_hash,
              })
            )
              form.reset();
          } finally {
            setSubmitting(false);
          }
        }}
      >
        <fieldset disabled={busy || submitting}>
          <label>
            验收项
            <input
              name="criterion"
              required
              maxLength={120}
              placeholder="例如 AC-21"
            />
          </label>
          <label>
            实测结果
            <select name="verdict" defaultValue="inconclusive">
              {Object.entries(outcomeLabels).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            环境
            <input name="environment" required maxLength={500} />
          </label>
          <label>
            记录人
            <input name="reviewer" required maxLength={120} />
          </label>
          <label>
            实测记录与证据位置
            <textarea name="notes" required maxLength={4000} />
          </label>
          <button type="submit">登记验收记录</button>
        </fieldset>
      </form>
    </article>
  );
}
const request = (
  method: string,
  payload: any,
  projectId: string | null = null,
  expectedRevision: number | null = null,
) => ({
  schemaVersion: 2,
  requestId: crypto.randomUUID(),
  method,
  payload,
  projectId,
  expectedRevision,
});
function App() {
  const [data, setData] = useState<any>({
      projects: [],
      works: [],
      details: [],
      providers: [],
    }),
    [current, setCurrent] = useState(""),
    [panel, setPanel] = useState(""),
    [error, setError] = useState(""),
    [ready, setReady] = useState(false),
    [drafts, setDrafts] = useState<Record<string, string>>({}),
    [selection, setSelection] = useState<{ id: string; index: number } | null>(
      null,
    ),
    [showDiff, setShowDiff] = useState(""),
    [readingPrior, setReadingPrior] = useState(""),
    [refId, setRefId] = useState(""),
    [saved, setSaved] = useState(""),
    [sending, setSending] = useState(false),
    [newGoal, setNewGoal] = useState(""),
    [newName, setNewName] = useState(""),
    [criteria, setCriteria] = useState(""),
    [project, setProject] = useState(""),
    [override, setOverride] = useState(""),
    [initialMaterial, setInitialMaterial] = useState(""),
    [repairOnce, setRepairOnce] = useState(false),
    [attach, setAttach] = useState(false),
    [runtime, setRuntime] = useState("python"),
    [allow, setAllow] = useState(false),
    [allowContainer, setAllowContainer] = useState(false),
    [materialName, setMaterialName] = useState("参考材料"),
    [firstPage, setFirstPage] = useState(1),
    [lastPage, setLastPage] = useState(20),
    [materialOrigin, setMaterialOrigin] = useState("用户提供"),
    [materialText, setMaterialText] = useState(""),
    [reviewReason, setReviewReason] = useState(""),
    [sourceUrl, setSourceUrl] = useState(""),
    [reworkStage, setReworkStage] = useState("implementation"),
    [allowFetch, setAllowFetch] = useState(false),
    [limit, setLimit] = useState(200000),
    [provider, setProvider] = useState(""),
    [providerName, setProviderName] = useState("本机 Codex"),
    [protocol, setProtocol] = useState("codex-local"),
    [baseUrl, setBaseUrl] = useState(""),
    [model, setModel] = useState(""),
    [key, setKey] = useState(""),
    [memory, setMemory] = useState(""),
    [memories, setMemories] = useState<any[]>([]),
    [preview, setPreview] = useState<any>(null),
    [changeGoal, setChangeGoal] = useState(""),
    [changeCriteria, setChangeCriteria] = useState(""),
    [selectedArtifact, setSelectedArtifact] = useState(""),
    [skillInput, setSkillInput] = useState(""),
    [skillTrial, setSkillTrial] = useState(""),
    [creating, setCreating] = useState(false);
  const optionsRef = useRef<HTMLDetailsElement>(null);
  const [loadingText, setLoadingText] = useState(false);
  const [fileProblem, setFileProblem] = useState("");
  async function readTextFile(file: File) {
    setFileProblem("");
    setLoadingText(true);
    try {
      if (!/\.(txt|md|csv|json|log)$/i.test(file.name) || file.size > 800000)
        throw Error("请选用 800 KB 以内的 UTF-8 文本文件。");
      const value = new TextDecoder("utf-8", { fatal: true }).decode(
        await file.arrayBuffer(),
      );
      if (!value.trim() || value.includes("\0"))
        throw Error("文件没有可用的文本。");
      const next = [initialMaterial, "【" + file.name + "】\n" + value]
        .filter(Boolean)
        .join("\n\n");
      if (next.length > 200000)
        throw Error("材料合计超过 20 万字，请先缩短内容。");
      setInitialMaterial(next);
      setAttach(true);
    } catch (e) {
      setFileProblem(
        e instanceof Error && !(e instanceof TypeError)
          ? e.message
          : "读取失败，请使用 UTF-8 编码或直接粘贴文字。",
      );
    } finally {
      setLoadingText(false);
    }
  }
  const input = drafts[current] || "";
  const setInput = (value: string) =>
    setDrafts((prev) => ({ ...prev, [current]: value }));
  const kind = (override || suggestKind(newGoal)) as keyof typeof plans;
  const timer = useRef<any>(null),
    panelClose = useRef<HTMLButtonElement>(null),
    opener = useRef<HTMLElement | null>(null);
  const shownViews = useRef<Record<string, any>>({});
  const busyRef = useRef(false);
  busyRef.current = !!panel || !!input.trim();
  const d = data.details.find((x: any) => x.work.id === current),
    w = d?.work,
    pid = w?.project_id || null;
  const activity = data.details.map((item: any) => ({
    work: item.work,
    running: item.tasks.filter(
      (t: any) => t.state === "running" && t.role !== "source-tool",
    ).length,
    jobs:
      item.jobs.filter((j: any) => j.state === "running").length +
      Number(["starting", "ready"].includes(item.preview?.state)),
  }));
  const { running, jobs } = activity.find(
    (a: any) => a.work.id === current,
  ) ?? { running: 0, jobs: 0 };
  const background = activity.filter(
    (a: any) => a.work.id !== current && (a.running || a.jobs),
  );
  const active = w?.state === "active";
  async function refresh() {
    try {
      const r = await window.jojo.command(request("app.snapshot", {}));
      if (!r.ok) throw Error(r.error.message);
      for (const item of r.result.details)
        if (!shownViews.current[item.work.id] || !busyRef.current)
          shownViews.current[item.work.id] = item.view;
      setData(r.result);
      setReady(true);
    } catch (e: any) {
      setError(e.message);
    }
  }
  useEffect(() => {
    void refresh();
    const off = window.jojo.onEvent(() => {
      clearTimeout(timer.current);
      timer.current = setTimeout(() => void refresh(), 120);
    });
    return () => {
      off();
      clearTimeout(timer.current);
    };
  }, []);
  useEffect(() => {
    if (!project && data.projects.length) setProject(data.projects[0].id);
  }, [data]);
  useEffect(() => {
    if (!data.providers.length) return;
    setProvider(
      data.providers.find((p: any) => p.id === d?.preferredProviderId)?.id ||
        data.providers[0].id,
    );
    setLimit(d?.budget?.token_limit ?? 200000);
  }, [current, data.providers.length]);
  useEffect(() => {
    setAllow(false);
    setRefId("");
    setAllowContainer(false);
  }, [current, provider]);
  useEffect(() => {
    setSkillInput("");
    setSkillTrial("");
  }, [current]);
  useEffect(() => setReviewReason(""), [current, d?.fingerprint]);
  useEffect(() => {
    for (const el of document.querySelectorAll<HTMLElement>("main,.sidebar"))
      el.inert = !!panel;
    if (panel) panelClose.current?.focus();
    else opener.current?.focus();
    return () => {
      for (const el of document.querySelectorAll<HTMLElement>("main,.sidebar"))
        el.inert = false;
    };
  }, [panel]);
  async function call(
    method: string,
    payload: any,
    revision: number | null = null,
    scope: string | null = pid,
  ) {
    setError("");
    try {
      const r = await window.jojo.command(
        request(method, payload, scope, revision),
      );
      if (!r.ok) {
        setError(r.error.message);
        return null;
      }
      await refresh();
      return r.result;
    } catch (error) {
      setError(error instanceof Error ? error.message : "操作未完成，请重试");
      return null;
    }
  }
  function open(name: string) {
    opener.current = document.activeElement as HTMLElement;
    setPanel(name);
    if (name === "change") {
      setChangeGoal(w.goal);
      setChangeCriteria(
        d.contract.metadata.deliveryContract.criteria
          .map((c: any) => c.statement)
          .join("\n"),
      );
      setPreview(null);
    }
    if (name === "personal" && w) {
      setMemories([]);
      void loadMemories();
    }
  }
  async function loadMemories() {
    const r = await window.jojo.command(
      request("memory.list", { workId: current }, pid),
    );
    if (r.ok) setMemories(r.result.items);
  }
  async function create(launch = false) {
    if (creating || loadingText || !newGoal.trim()) return;
    if (launch && !provider) {
      setError("请选择模型，并允许发送这项需求。");
      return;
    }
    setCreating(true);
    try {
      let projectId = project;
      if (!projectId) {
        const personal = await call(
          "project.create",
          { name: "个人项目" },
          null,
          null,
        );
        if (!personal) return;
        projectId = personal.id;
        setProject(projectId);
      }
      const c = criteria
        .split("\n")
        .map((x) => x.trim())
        .filter(Boolean);
      const result = await call(
        "work.create",
        {
          name: newName.trim() || newGoal.trim().slice(0, 60),
          goal: newGoal.trim(),
          ...(initialMaterial.trim() ? { initialMaterial } : {}),
          kind,
          criteria: c.length ? c : plans[kind],
          ...(kind === "system" ? { runtime } : {}),
        },
        null,
        projectId,
      );
      if (result) {
        setCurrent(result.id);
        setPanel("");
        setRepairOnce(false);
        setNewGoal("");
        setInitialMaterial("");
        setFileProblem("");
        setAttach(false);
        setOverride("");
        setRuntime("python");
        setNewName("");
        setCriteria("");
        setAllow(false);
        if (launch)
          await call(
            "work.start",
            {
              workId: result.id,
              providerId: provider,
              allowSend: true,
              tokenLimit: limit,
              ...(reference ? { referenceVersionId: reference.id } : {}),
              ...(repairOnce && kind !== "system" ? { repairOnce: true } : {}),
            },
            result.revision,
            projectId,
          );
      }
    } finally {
      setCreating(false);
    }
  }
  async function sendBrief(launch: boolean) {
    if (sending || (launch && (!provider || active))) return;
    if (selected && (!input.trim() || input.length > 4000 || !launch)) return;
    setSending(true);
    try {
      if (selected && selection && paper) {
        const r = await call(
          "work.start",
          {
            workId: current,
            providerId: provider,
            allowSend: true,
            tokenLimit: limit,
            sectionEdit: {
              versionId: paper.id,
              index: selection.index,
              instruction: input.trim(),
            },
          },
          w.revision,
          pid,
        );
        if (r) {
          setInput("");
          setSelection(null);
        }
        return;
      }
      if (input.trim()) {
        if (
          !(await call("conversation.send", { workId: current, text: input }))
        )
          return;
        setInput("");
      }
      if (launch)
        await call(
          "work.start",
          {
            workId: current,
            providerId: provider,
            allowSend: true,
            tokenLimit: limit,
            ...(reference ? { referenceVersionId: reference.id } : {}),
            ...(allowContainer ? { allowContainer: true } : {}),
          },
          w.revision,
          pid,
        );
    } finally {
      setSending(false);
    }
  }
  async function exportHandoff() {
    setError("");
    try {
      const result = await window.jojo.export(
        request("data.export", { workId: current }, pid),
      );
      if (result.ok === false) setError(result.error.message);
    } catch {
      setError("交接包未能保存，请检查目标位置后重试。");
    }
  }
  const latestResult = d?.artifacts
    .filter(
      (a: any) =>
        ["document", "skill"].includes(a.kind) &&
        a.metadata.inputFingerprint === d.inputFingerprint,
    )
    .at(-1);
  const check =
    latestResult &&
    d.artifacts.find(
      (a: any) =>
        a.metadata.purpose === "document-structure" &&
        a.metadata.targetVersionId === latestResult.id,
    );
  const failedChecks =
    check?.metadata.passed === false
      ? (() => {
          try {
            return JSON.parse(check.text)
              .checks.filter((c: any) => !c.pass)
              .map(
                (c: any) =>
                  (
                    ({
                      "format-title": "缺少一级标题",
                      "not-empty": "正文不足 150 字符",
                      limitations: "缺少假设或局限说明",
                      "invalid-fragment":
                        "局部修订没有得到可用正文，未改动原文",
                      "plan-actions": "计划还缺少优先顺序或验收场景",
                      "skill-contract": "Skill 格式不完整",
                      "container-tests": "容器测试未通过",
                    }) as Record<string, string>
                  )[c.id] || c.id,
              )
              .join("、");
          } catch {
            return "";
          }
        })()
      : "";
  const codeResult = d?.implementation;
  const trial = data.details.find(
    (detail: any) => detail.work.id === skillTrial,
  );
  async function trySkill() {
    if (!skillInput.trim() || !latestResult || !provider || !allow) {
      setError("请输入样例，并允许发送给选定模型。");
      return;
    }
    if (creating) return;
    setCreating(true);
    try {
      let target = trial;
      if (!target) {
        const work = await call(
          "work.create",
          {
            name: w.name + " · 效果试用",
            kind: "document",
            goal: skillInput,
            criteria: ["按选用 Skill 处理输入并说明局限"],
          },
          null,
          pid,
        );
        if (!work) return;
        if (
          !(await call(
            "skill.attach",
            { workId: work.id, versionId: latestResult.id },
            null,
            pid,
          ))
        )
          return;
        setSkillTrial(work.id);
        target = { work };
      } else if (
        !(await call(
          "conversation.send",
          { workId: target.work.id, text: skillInput },
          null,
          pid,
        ))
      )
        return;
      const snapshot = await window.jojo.command(request("app.snapshot", {}));
      if (!snapshot.ok) throw Error(snapshot.error.message);
      const revision = snapshot.result.details.find(
        (item: any) => item.work.id === target.work.id,
      ).work.revision;
      await call(
        "work.start",
        {
          workId: target.work.id,
          providerId: provider,
          allowSend: true,
          tokenLimit: limit,
        },
        revision,
        pid,
      );
    } catch (error) {
      setError(error instanceof Error ? error.message : "Skill 试用未完成");
    } finally {
      setCreating(false);
    }
  }
  const intent = w
    ? [
        w.goal,
        ...d.messages
          .filter((m: any) => m.sender === "user" && m.purpose === "supplement")
          .map((m: any) => m.text),
      ].join("\n")
    : newGoal;
  const paper =
    w?.kind === "document"
      ? latestResult ||
        (active
          ? d.artifacts
              .filter((a: any) => a.kind === "document" && !a.metadata.stale)
              .at(-1)
          : null)
      : null;
  const [focusedPaper, setFocusedPaper] = useState("");
  const focused = !!paper && focusedPaper === paper.id;
  useEffect(() => {
    if (!focused || panel) return;
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.isComposing) setFocusedPaper("");
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [focused, panel]);
  useEffect(() => setFocusedPaper(""), [current]);
  const earlier =
    paper &&
    d.artifacts
      .filter(
        (a: any) =>
          a.kind === "document" && !a.metadata.stale && a.id !== paper.id,
      )
      .at(-1);
  const comparing = !!earlier && readingPrior === paper.id;
  const reading = comparing ? earlier : paper;
  const parts = React.useMemo(
    () =>
      paper && !paper.metadata.isSimulation && !paper.metadata.stale
        ? sections(paper.text)
        : [],
    [paper?.id],
  );
  const selected =
    selection && selection.id === paper?.id && !active
      ? parts[selection.index]
      : null;
  const delta = React.useMemo(
    () => (earlier && paper ? changedRange(earlier.text, paper.text) : null),
    [earlier?.id, paper?.id],
  );
  const differences = !!delta && paper.id === showDiff && !comparing;
  const outline = React.useMemo(
    () =>
      reading
        ? Array.from(
            (reading.text as string)
              .replace(/```[\s\S]*?```/g, "")
              .matchAll(/^##\s+(.+)$/gm),
            (m) => m[1],
          )
        : [],
    [reading?.id],
  );
  const gaps =
    w?.kind === "document" && latestResult && w.state !== "delivered"
      ? planGaps(intent, latestResult.text)
      : [];
  const related =
    (w?.kind ?? kind) === "document" &&
    !selected &&
    !active &&
    (w?.state !== "delivered" || input.trim())
      ? data.details
          .flatMap((item: any) => {
            if (
              item.work.id === current ||
              item.work.project_id !== (w ? pid : project) ||
              item.work.kind !== "document" ||
              item.work.state !== "delivered"
            )
              return [];
            const doc = item.artifacts
              .filter(
                (a: any) =>
                  a.kind === "document" &&
                  a.metadata.inputFingerprint === item.inputFingerprint,
              )
              .at(-1);
            if (
              !doc ||
              d?.artifacts.some(
                (a: any) => a.metadata.referenceVersionId === doc.id,
              )
            )
              return [];
            const title = item.work.name;
            const words =
              title.toLowerCase().match(/[a-z0-9]{3,}|[一-龥]{2,}/g) ?? [];
            const score =
              words.filter((word: string) =>
                intent.toLowerCase().includes(word),
              ).length +
              Number(refersToHost(intent) && refersToHost(title)) * 3;
            return score ? [{ title, id: doc.id, score }] : [];
          })
          .sort((a: any, b: any) => b.score - a.score)
      : [];
  const reference = related.slice(0, 3).find((r: any) => r.id === refId);
  const contextLine =
    (w?.kind ?? kind) === "document" &&
    (refersToHost(intent) ||
      related.length > 0 ||
      d?.artifacts.some((a: any) => a.metadata.referenceVersionId)) &&
    !active &&
    (w?.state !== "delivered" || input.trim()) ? (
      <div className="context-line">
        {refersToHost(intent) && <span>✓ 已识别为当前应用 Jojo Plan</span>}
        {d?.artifacts
          .filter((a: any) => a.metadata.referenceVersionId)
          .map((a: any) => (
            <span key={a.id}>已引用 · {a.title}</span>
          ))}
        {related.slice(0, 3).map((r: any) => (
          <button
            key={r.id}
            aria-pressed={r.id === refId}
            onClick={() => setRefId(r.id === refId ? "" : r.id)}
          >
            {r.id === refId ? "✓ 将随任务发送 · " : "＋ 引用已批准文档 · "}
            {r.title}
          </button>
        ))}
      </div>
    ) : null;
  const currentBaseline = gaps.length
    ? null
    : d?.baselines
        .filter(
          (b: any) =>
            b.valid &&
            b.status === "draft" &&
            b.fingerprint === d.fingerprint &&
            b.sealed_at,
        )
        .at(-1);
  const approvedStage =
    w?.kind === "system" &&
    d.baselines.some(
      (b: any) =>
        b.valid && b.status === "approved" && b.fingerprint === d.fingerprint,
    );
  useEffect(() => {
    const timeline = document.querySelector<HTMLElement>(".timeline");
    const latest = timeline?.querySelector<HTMLElement>(
      ".dialogue > :nth-last-child(2)",
    );
    if (!timeline) return;
    const updatePosition = () => {
      timeline.scrollTop =
        latest && d?.messages.length > 2
          ? Math.max(
              0,
              latest.getBoundingClientRect().top -
                timeline.getBoundingClientRect().top +
                timeline.scrollTop -
                18,
            )
          : 0;
    };
    updatePosition();
    const observer = new ResizeObserver(updatePosition);
    observer.observe(timeline);
    return () => observer.disconnect();
  }, [current, d?.messages.length]);
  const panelTitles: any = {
    background: "其他正在运行的工作",
    settings: "模型与环境",
    execution: "真实执行记录",
    delivery: "交付约定与审阅",
    change: "变更预演",
    personal: "个人工作准则",
    view: "情境推荐依据",
    artifact: "成果阅读",
    materials: "工作材料与来源",
    "skill-trial": "Skill 效果试用",
  };
  function viewText() {
    return (
      (
        {
          evidence: "依据核查",
          scope: "范围澄清",
          method: "方法验证",
          sources: "来源核查",
          change: "变更复核",
          handoff: "交接清单",
        } as any
      )[(shownViews.current[current] || d?.view)?.component] || "明确目标"
    );
  }
  return (
    <div className={focused ? "app reading-mode" : "app"}>
      <aside className="sidebar">
        <div className="brand">
          <img className="mark" src="brand.svg" alt="" />
          <div>
            jojo <span>plan</span>
            <small>替身计划</small>
          </div>
        </div>
        <button
          className="primary new-button"
          onClick={() => {
            if (w) {
              if (!newGoal && !initialMaterial && !criteria && !newName)
                setProject(pid);
              setCurrent("new");
              setAllow(false);
            }
            document
              .querySelector<HTMLTextAreaElement>(".intake textarea")
              ?.focus();
          }}
        >
          ＋ 新工作
        </button>
        {data.projects.map((p: any) => (
          <section key={p.id} className="project">
            <h3>{p.name}</h3>
            {data.works
              .filter((x: any) => x.project_id === p.id)
              .map((x: any) => (
                <button
                  key={x.id}
                  data-work-id={x.id}
                  className={x.id === current ? "nav active" : "nav"}
                  onClick={() => {
                    setCurrent(x.id);
                    setAllow(false);
                    setPanel("");
                  }}
                >
                  <strong>{x.name}</strong>
                  <small>
                    {
                      (
                        {
                          draft: "待开始",
                          active: "工作中",
                          paused: "待审阅 / 已暂停",
                          blocked: "待处理",
                          delivered: "已交付",
                          cancelled: "已取消",
                        } as any
                      )[x.state]
                    }
                  </small>
                </button>
              ))}
          </section>
        ))}
        <div className="sidebar-foot">
          <button onClick={() => open("settings")}>模型与设置</button>

          <small>本机版 / {JOJO_VERSION}</small>
        </div>
      </aside>
      <main>
        <header className="topbar">
          <span>
            个人工作区{" "}
            {w && " / " + data.projects.find((p: any) => p.id === pid)?.name}
          </span>
          {!!background.length && (
            <button className="background" onClick={() => open("background")}>
              其他工作 ·{" "}
              {background.reduce((n: number, a: any) => n + a.running, 0)}{" "}
              个智能体 /{" "}
              {background.reduce((n: number, a: any) => n + a.jobs, 0)} 个后台
              Job
            </button>
          )}
          <span className="live">
            ● {ready ? "后台服务已连接" : "正在启动"}
          </span>
        </header>
        {error && (
          <div className="error" role="alert">
            {error}
            <button onClick={() => setError("")}>关闭</button>
          </div>
        )}
        {!w ? (
          <div className="intake-scroll">
            <div className="panel-content intake">
              <span className="eyebrow">JOJO PLAN　/　替身计划</span>
              <h1>今天想完成什么？</h1>
              <div className="brief">
                <textarea
                  autoFocus
                  aria-label="需求"
                  maxLength={20000}
                  value={newGoal}
                  disabled={creating}
                  onKeyDown={(e) => {
                    if (
                      e.key === "Enter" &&
                      e.metaKey &&
                      !e.nativeEvent.isComposing &&
                      !e.repeat &&
                      provider &&
                      !panel
                    ) {
                      e.preventDefault();
                      void create(true);
                    }
                  }}
                  onChange={(e) => setNewGoal(e.target.value)}
                  placeholder="描述你想要的成果，Jojo 会帮你安排接下来的工作…"
                />
                {attach && (
                  <>
                    <div className="file-row">
                      <button
                        disabled={loadingText || creating}
                        onClick={() =>
                          document.getElementById("text-file")?.click()
                        }
                      >
                        {loadingText ? "正在读取…" : "选择文本文件"}
                      </button>
                      <input
                        hidden
                        type="file"
                        id="text-file"
                        accept=".txt,.md,.csv,.json,.log"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          e.target.value = "";
                          if (file) void readTextFile(file);
                        }}
                      />
                      <span>TXT、Markdown、CSV、JSON、LOG</span>
                      {initialMaterial && (
                        <button
                          disabled={loadingText || creating}
                          onClick={() => {
                            setInitialMaterial("");
                            setFileProblem("");
                          }}
                        >
                          清空材料
                        </button>
                      )}
                    </div>
                    {fileProblem && <p role="alert">{fileProblem}</p>}
                    <textarea
                      disabled={loadingText || creating}
                      aria-label="粘贴材料"
                      maxLength={200000}
                      value={initialMaterial}
                      onChange={(e) => setInitialMaterial(e.target.value)}
                      placeholder="也可直接粘贴文字。PDF 和图片请先保存工作，再添加材料。"
                    />
                  </>
                )}
                <div className="brief-row">
                  <button
                    aria-expanded={attach}
                    onClick={() => setAttach(!attach)}
                  >
                    {initialMaterial.trim()
                      ? "材料 · " + initialMaterial.length + " 字"
                      : attach
                        ? "收起材料"
                        : "＋ 添加材料"}
                  </button>
                  <button
                    className="destination"
                    onClick={() => {
                      const options = optionsRef.current;
                      if (options) {
                        options.open = true;
                        options.querySelector("select")?.focus();
                      }
                    }}
                  >
                    {{ document: "文档", skill: "Skill", system: "程序" }[kind]}
                    {provider &&
                      " · " +
                        (data.providers.find((p: any) => p.id === provider)
                          ?.name ?? "")}{" "}
                    ﹀
                  </button>
                  {data.providers.length ? (
                    <button
                      className="primary"
                      disabled={
                        creating || loadingText || !newGoal.trim() || !provider
                      }
                      onClick={() => void create(true)}
                    >
                      允许发送并开始 ↑
                    </button>
                  ) : (
                    <button
                      className="primary"
                      onClick={() => open("settings")}
                    >
                      配置模型
                    </button>
                  )}
                </div>
              </div>
              {contextLine}
              <p className="scope">
                {data.projects.find((p: any) => p.id === project)?.name ||
                  "个人项目"}{" "}
                ·{" "}
                {data.providers.length
                  ? "发送需求、材料和适用准则 · ⌘ Enter 开始"
                  : "可先保存到本机，配置模型后再开始"}
              </p>
              {repairOnce && kind !== "system" && (
                <p>已允许一次自动修正，最多调用两次模型。</p>
              )}
              {!newGoal && !attach && !data.works.length && (
                <div className="ideas">
                  {[
                    "写一份给新人的 CI/CD 分享",
                    "制作一个整理简报的 Skill",
                    "开发销售穿行系统",
                  ].map((example) => (
                    <button
                      key={example}
                      onClick={() => {
                        setNewGoal(example);
                        document
                          .querySelector<HTMLTextAreaElement>(
                            ".intake textarea",
                          )
                          ?.focus();
                      }}
                    >
                      {example}
                    </button>
                  ))}
                </div>
              )}
              <div className="intake-foot">
                <button
                  disabled={creating || loadingText || !newGoal.trim()}
                  onClick={() => void create()}
                >
                  先保存到本机
                </button>
                <details className="new-options" ref={optionsRef}>
                  <summary>更多选项</summary>
                  <div className="inline">
                    {" "}
                    <select
                      aria-label="成果类型"
                      value={override}
                      onChange={(e) => setOverride(e.target.value)}
                    >
                      <option value="">
                        自动 ·{" "}
                        {
                          {
                            document: "文档",
                            skill: "Skill",
                            system: "程序 / 系统",
                          }[suggestKind(newGoal)]
                        }
                      </option>
                      <option value="document">文档</option>
                      <option value="skill">Skill</option>
                      <option value="system">程序 / 系统</option>
                    </select>
                    {data.providers.length > 0 && (
                      <select
                        aria-label="使用模型"
                        value={provider}
                        onChange={(e) => setProvider(e.target.value)}
                      >
                        {data.providers.map((p: any) => (
                          <option key={p.id} value={p.id}>
                            {p.name} · {p.model_id || p.protocol}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                  {kind !== "system" && (
                    <label>
                      <input
                        type="checkbox"
                        checked={repairOnce}
                        onChange={(e) => setRepairOnce(e.target.checked)}
                      />
                      结构检查失败时，允许在预算内再发送一次草稿和检查结果以修正
                    </label>
                  )}
                  <label>
                    项目
                    <select
                      value={project}
                      onChange={(e) => setProject(e.target.value)}
                    >
                      {data.projects.map((p: any) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <div className="inline">
                    <input
                      aria-label="新项目名称"
                      placeholder="新项目名称"
                      id="project-name"
                    />
                    <button
                      onClick={async () => {
                        const name = (
                          document.getElementById(
                            "project-name",
                          ) as HTMLInputElement
                        ).value;
                        const p = await call(
                          "project.create",
                          { name },
                          null,
                          null,
                        );
                        if (p) setProject(p.id);
                      }}
                    >
                      创建项目
                    </button>
                  </div>
                  {kind === "system" && (
                    <label>
                      执行栈
                      <select
                        value={runtime}
                        onChange={(e) => setRuntime(e.target.value)}
                      >
                        <option value="python">Python 标准库 Web/API</option>
                        <option value="node">Node Web/API</option>
                      </select>
                    </label>
                  )}
                  <label>
                    工作名称
                    <input
                      value={newName}
                      onChange={(e) => setNewName(e.target.value)}
                    />
                  </label>
                  <label>
                    验收标准（每行一条，最终需要你审阅）
                    <textarea
                      placeholder={plans[kind].join("\n")}
                      value={criteria}
                      onChange={(e) => setCriteria(e.target.value)}
                    />
                  </label>
                </details>
              </div>
              {!newGoal && !attach && !!data.works.length && (
                <button
                  className="resume"
                  onClick={() => setCurrent(data.works[0].id)}
                >
                  <span>继续上次工作</span>
                  <strong>{data.works[0].name}</strong>
                  <span>→</span>
                </button>
              )}
            </div>
          </div>
        ) : (
          <>
            <div className={"desk" + (paper ? " has-paper" : "")}>
              <div className="thread">
                <div className="heading">
                  <div>
                    <span className="eyebrow">
                      {
                        {
                          system: "系统研发",
                          skill: "Skill",
                          document: "文档",
                        }[w.kind as keyof typeof plans]
                      }{" "}
                      · 当前要求 v{w.revision}
                    </span>
                    <h1>{w.name}</h1>
                    {w.kind === "system" && <p>当前阶段 · {d.stage.title}</p>}
                  </div>
                  <button onClick={() => open("personal")}>✦ 按你的方式</button>
                </div>
                {w.kind === "system" && (
                  <details className="workflow-details">
                    <summary>研发阶段 · {d.stage.title}</summary>
                    <div className="stage-strip" aria-label="研发阶段">
                      {d.stages.map((s: any, i: number) => (
                        <span
                          key={s.id}
                          className={
                            w.state === "delivered" ||
                            i <
                              d.stages.findIndex(
                                (x: any) => x.id === d.stage.id,
                              )
                              ? "passed"
                              : s.id === d.stage.id
                                ? "selected"
                                : ""
                          }
                        >
                          {w.state === "delivered" ||
                          i <
                            d.stages.findIndex((x: any) => x.id === d.stage.id)
                            ? "✓"
                            : i + 1}{" "}
                          {s.title}
                        </span>
                      ))}
                    </div>
                  </details>
                )}
                <div className="outcome">
                  <div>
                    <strong>
                      {w.state === "delivered"
                        ? "当前版本已审阅通过"
                        : active
                          ? `正在执行${d.stage.title}`
                          : w.state === "cancelled"
                            ? "当前工作已取消"
                            : w.state === "blocked" && d.latestRunError
                              ? (
                                  {
                                    PROVIDER_TIMEOUT: "模型调用超时",
                                    PROVIDER_FAILED:
                                      "模型运行失败，请查看执行记录",
                                    PROCESS_INTERRUPTED:
                                      "上次运行中断，请核对用量后继续",
                                  } as Record<string, string>
                                )[d.latestRunError] ||
                                "运行未完成，请查看执行记录"
                              : gaps.length
                                ? "这份草稿没有回答完整"
                                : check?.metadata.passed === false
                                  ? "检查未通过，请查看下方修改建议"
                                  : approvedStage && !currentBaseline
                                    ? `前序阶段已批准，可以开始${d.stage.title}`
                                    : currentBaseline
                                      ? "结构检查完成，请核对内容和来源"
                                      : d.baselines.some((b: any) => !b.valid)
                                        ? "要求已变化，旧依据需重新验证"
                                        : "准备就绪，开始后会在这里显示进度"}
                    </strong>
                  </div>
                  <button onClick={() => open("delivery")}>查看约定 →</button>
                </div>
                <div className="execution">
                  <button onClick={() => open("execution")}>
                    <b>{running}</b> 个智能体工作中
                  </button>
                  <button onClick={() => open("execution")}>
                    <b>{jobs}</b> 个后台 Job
                  </button>
                  <span>
                    {data.providers.find((p: any) => p.id === provider)?.name ||
                      "尚未选择模型"}
                  </span>
                </div>
                <div className="timeline" key={current}>
                  <section className="dialogue" aria-label="工作对话">
                    {d.messages
                      .filter(
                        (m: any) =>
                          (m.sender === "user" &&
                            m.purpose !== "memory-source") ||
                          m.sender === "agent",
                      )
                      .slice(-6)
                      .map((m: any) =>
                        m.sender === "user" ? (
                          <div className="utterance" key={m.id}>
                            {m.text}
                          </div>
                        ) : (
                          <div key={m.id} className="reply">
                            <b>Jojo</b>　
                            {m.text.match(/^#\s+(.+)$/m)?.[1]?.slice(0, 65) ||
                              "已生成一份草稿"}
                            {w.kind === "document" && (
                              <p>
                                {inline(
                                  m.text
                                    .split("\n")
                                    .find(
                                      (line: string) =>
                                        line.trim().length > 12 &&
                                        !/^\s*[#|`]/.test(line),
                                    )
                                    ?.slice(0, 110) || "",
                                )}
                              </p>
                            )}
                          </div>
                        ),
                      )}
                  </section>
                  <section className="result-hero" aria-label="当前成果">
                    {active &&
                      d.tasks.some(
                        (t: any) =>
                          t.state === "running" && t.role !== "source-tool",
                      ) && (
                        <RunningTime
                          since={
                            d.tasks.find(
                              (t: any) =>
                                t.state === "running" &&
                                t.role !== "source-tool",
                            ).created_at
                          }
                        />
                      )}
                    {w.kind === "document" &&
                      !active &&
                      latestResult &&
                      check?.metadata.passed === false &&
                      !gaps.length && (
                        <p role="status">
                          {failedChecks || "检查未通过"}
                          。可以带上检查结果重新生成。
                        </p>
                      )}
                    {!!gaps.length && !active && (
                      <div className="gap" role="status">
                        <strong>还缺少{gaps.join("和")}。</strong>
                        <p>
                          可以直接重新生成。我会结合已有对话与上版内容，给出具体改法和验证步骤。
                        </p>
                      </div>
                    )}
                    <div className="result-copy">
                      <span className="eyebrow">
                        {w.kind === "document"
                          ? "文档"
                          : w.kind === "skill"
                            ? "Skill"
                            : "项目"}
                      </span>
                      <h2>
                        {active
                          ? "正在进行 · " + d.stage.title
                          : check?.metadata.passed === false
                            ? "草稿需要修正"
                            : latestResult
                              ? w.kind === "system" && !codeResult
                                ? "阶段成果已可查看"
                                : w.kind === "document"
                                  ? latestResult.text
                                      .match(/^#\s+(.+)$/m)?.[1]
                                      ?.slice(0, 90) || "文档已可查看"
                                  : w.kind === "skill"
                                    ? "Skill 已可查看"
                                    : "程序与阶段成果"
                              : "描述清楚，开始交付"}
                      </h2>
                      {latestResult && w.kind === "document" && (
                        <div className="excerpt">
                          {latestResult.text
                            .replace(/^#\s+.+$/m, "")
                            .replace(/[#*_`>|]/g, "")
                            .trim()
                            .slice(0, 240)}
                        </div>
                      )}
                      <p>
                        {active
                          ? latestResult
                            ? "正在生成新版本，可先查看上一版。"
                            : "完成后会在这里显示成果，暂时无需操作。"
                          : d.budget?.unknown_usage
                            ? "本次用量未知，请在「模型与设置」中核对后继续。"
                            : check?.metadata.passed === false
                              ? (failedChecks || "当前检查未通过") +
                                "。重新开始时会带上检查结果。"
                              : approvedStage &&
                                  !currentBaseline &&
                                  w.state !== "delivered"
                                ? "上一阶段已批准，可继续" + d.stage.title
                                : w.state === "delivered"
                                  ? "已审阅交付"
                                  : currentBaseline
                                    ? "当前版本待审阅"
                                    : latestResult
                                      ? "可查看已有版本，尚无有效审阅依据"
                                      : "发送需求后，成果会显示在这里。"}
                      </p>
                    </div>
                    {!!d.budget?.unknown_usage && (
                      <button onClick={() => open("settings")}>核对用量</button>
                    )}
                    {latestResult && !paper && (
                      <button
                        className="primary"
                        onClick={() => {
                          setSaved("");
                          setSelectedArtifact(latestResult.id);
                          open("artifact");
                        }}
                      >
                        {w.kind === "document"
                          ? "查看文档"
                          : w.kind === "skill"
                            ? "查看 Skill"
                            : "查看阶段成果"}
                      </button>
                    )}
                    {w.kind === "skill" && latestResult && (
                      <button onClick={() => open("skill-trial")}>
                        加载并查看效果
                      </button>
                    )}
                    {codeResult && (
                      <div className="project-preview">
                        <h3>运行项目</h3>
                        <p>
                          隔离预览使用当前源码。外部模型和联网能力需另行配置。
                        </p>
                        <label>
                          <input
                            type="checkbox"
                            checked={allowContainer}
                            onChange={(e) =>
                              setAllowContainer(e.target.checked)
                            }
                          />
                          允许 Docker 运行及首次下载官方基础镜像
                        </label>
                        {d.preview?.state === "starting" ? (
                          <p role="status">正在启动项目…</p>
                        ) : d.preview?.state === "ready" &&
                          d.preview.current ? (
                          <button
                            className="primary"
                            onClick={async () => {
                              try {
                                const result = await window.jojo.openPreview(
                                  current,
                                  pid,
                                );
                                if (result.ok === false)
                                  setError(result.error.message);
                              } catch (error) {
                                setError(
                                  error instanceof Error
                                    ? error.message
                                    : "项目未打开",
                                );
                              }
                            }}
                          >
                            查看项目
                          </button>
                        ) : (
                          <button
                            disabled={!allowContainer}
                            onClick={() =>
                              call("preview.start", {
                                workId: current,
                                allowContainer: true,
                              })
                            }
                          >
                            启动项目预览
                          </button>
                        )}
                        {d.preview?.state === "ready" && d.preview.current && (
                          <p>
                            首页已响应，可打开预览。业务和模型功能请在页面中验证。
                          </p>
                        )}
                        {d.preview?.error && (
                          <p role="alert">{d.preview.error}</p>
                        )}
                        {d.preview && (
                          <button
                            onClick={() =>
                              call("preview.stop", { workId: current })
                            }
                          >
                            停止预览
                          </button>
                        )}
                      </div>
                    )}
                    {currentBaseline && !active && !comparing && (
                      <button onClick={() => open("delivery")}>
                        审阅当前成果
                      </button>
                    )}
                  </section>
                  <details className="history-details">
                    <summary>
                      对话与历史成果 · {d.messages.length} 条记录
                    </summary>
                    {d.messages.map((m: any) => (
                      <article key={m.id} className="message">
                        <div
                          className={
                            m.sender === "user" ? "avatar" : "avatar jojo"
                          }
                        >
                          {m.sender === "user" ? "你" : "J"}
                        </div>
                        <div>
                          <small>
                            {m.sender === "user"
                              ? "你的要求"
                              : m.sender === "agent"
                                ? "交付 Agent · 模型输出"
                                : "系统记录"}
                          </small>
                          <Markdown text={m.text} />
                        </div>
                      </article>
                    ))}
                    <div className="artifact-grid">
                      {d.artifacts
                        .filter((a: any) => a.kind !== "prd")
                        .map((a: any) => (
                          <button
                            key={a.id}
                            onClick={() => {
                              setSelectedArtifact(a.id);
                              open("artifact");
                            }}
                          >
                            <span>
                              {a.kind === "test_evidence"
                                ? "VERIFY"
                                : "ARTIFACT"}
                            </span>
                            <strong>
                              {a.title} · v{a.version}
                            </strong>
                            <small>打开当前不可变版本 →</small>
                          </button>
                        ))}
                    </div>
                  </details>
                  <details className="checkpoint">
                    <summary>工作详情与管理</summary>
                    <div>
                      <span className="eyebrow">下一步 / 可解释情境推荐</span>
                      <button onClick={() => open("view")}>
                        {(shownViews.current[current] || d.view).pinned
                          ? "已固定"
                          : "情境推荐"}{" "}
                        · {viewText()} ›
                      </button>
                    </div>
                    {shownViews.current[current]?.targetFingerprint !==
                      d.view.targetFingerprint && (
                      <button
                        onClick={() => {
                          shownViews.current[current] = d.view;
                          setData({ ...data });
                        }}
                      >
                        有新的检查点，查看更新
                      </button>
                    )}
                    <h2>
                      {w.state === "delivered"
                        ? "当前版本已审阅通过，可以导出交接包"
                        : (shownViews.current[current] || d.view).component ===
                            "change"
                          ? "先核对受影响成果，再重新运行"
                          : approvedStage
                            ? `已批准输入就绪，下一步：${d.stage.title}`
                            : currentBaseline
                              ? "阅读成果与检查依据，决定是否满足要求"
                              : "先明确输出与验收标准，再组织执行"}
                    </h2>
                    <p>
                      生成文件不等于交付完成。结构检查和用户语义审阅分别保存，均绑定当前要求。
                    </p>
                    <div>
                      <button onClick={() => open("delivery")}>
                        查看约定与依据
                      </button>
                      <button onClick={() => open("materials")}>
                        材料与来源 ·{" "}
                        {
                          d.artifacts.filter(
                            (a: any) => a.kind === "source_material",
                          ).length
                        }
                      </button>
                      <button onClick={() => open("change")}>
                        修改要求 / 预演影响
                      </button>
                      <button onClick={exportHandoff}>导出交接包</button>
                    </div>
                  </details>
                </div>
                <div className="composer">
                  {selected ? (
                    <div className="edit-label">
                      只改「{selected.title}」
                      <button
                        aria-label="取消局部修改"
                        onClick={() => setSelection(null)}
                      >
                        ×
                      </button>
                    </div>
                  ) : (
                    contextLine
                  )}
                  <textarea
                    aria-label="补充要求"
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    disabled={sending}
                    maxLength={selected ? 4000 : 20000}
                    placeholder={
                      selected
                        ? "这一节要怎么改？其他章节将保持原样。"
                        : active
                          ? "补充会暂停当前运行，核对用量后再继续"
                          : "告诉 Jojo 你想补充什么，或希望怎样修改…"
                    }
                  />
                  <div>
                    <button onClick={() => open("materials")}>添加材料</button>
                    {data.providers.length ? (
                      <select
                        aria-label="选定模型"
                        value={provider}
                        onChange={(e) => setProvider(e.target.value)}
                      >
                        <option value="">选择模型</option>
                        {data.providers.map((p: any) => (
                          <option key={p.id} value={p.id}>
                            {p.name} · {p.model_id || p.protocol}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <button onClick={() => open("settings")}>配置模型</button>
                    )}
                    <span className="send-scope">
                      {input.trim() &&
                      (w.state === "delivered" || approvedStage)
                        ? "补充会使原审批失效。"
                        : ""}
                      {provider && !active
                        ? "发送目标、材料、前稿与适用准则"
                        : ""}
                    </span>
                    {input.trim() && !selected && (
                      <button
                        disabled={sending}
                        onClick={() => void sendBrief(false)}
                      >
                        {active ? "暂停并保存补充" : "保存补充"}
                      </button>
                    )}
                    {w.kind === "system" && d.stage.id === "implementation" && (
                      <label>
                        <input
                          type="checkbox"
                          checked={allowContainer}
                          onChange={(e) => setAllowContainer(e.target.checked)}
                        />
                        允许隔离测试与首次下载官方基础镜像
                      </label>
                    )}
                    {active ? (
                      <button
                        onClick={() =>
                          call(
                            "work.control",
                            { workId: current, action: "pause" },
                            w.revision,
                          )
                        }
                      >
                        暂停
                      </button>
                    ) : provider &&
                      (input.trim() ||
                        reference ||
                        (!currentBaseline &&
                          w.state !== "delivered" &&
                          w.state !== "cancelled")) ? (
                      <button
                        className="primary"
                        disabled={
                          sending ||
                          (selected &&
                            (!input.trim() || input.length > 4000)) ||
                          !!d.budget?.unknown_usage ||
                          (w.kind === "system" &&
                            d.stage.id === "implementation" &&
                            !allowContainer &&
                            !input.trim())
                        }
                        onClick={() => void sendBrief(true)}
                      >
                        {selected
                          ? "允许发送并修改本节 ↑"
                          : input.trim()
                            ? "允许发送并生成新版 ↑"
                            : gaps.length || reference
                              ? "允许发送并重写 ↑"
                              : w.kind === "system"
                                ? "允许发送并开始" + d.stage.title + " →"
                                : failedChecks
                                  ? "允许发送并修正 ↑"
                                  : "允许发送并开始 ↑"}
                      </button>
                    ) : null}
                  </div>
                </div>
              </div>
              {paper && (
                <section className="paper" aria-label="文档正文" key={paper.id}>
                  <header>
                    <span>
                      {comparing
                        ? "历史草稿"
                        : w.state === "delivered"
                          ? "已交付"
                          : active
                            ? "上一稿"
                            : gaps.length || check?.metadata.passed === false
                              ? "需要修改"
                              : "当前草稿"}
                      　·　文档
                    </span>
                    {earlier && !active && !comparing && !selected && (
                      <button
                        aria-pressed={differences}
                        onClick={() => setShowDiff(differences ? "" : paper.id)}
                      >
                        {differences ? "返回正文" : "看改动"}
                      </button>
                    )}
                    {earlier && !active && !differences && !selected && (
                      <button
                        aria-pressed={comparing}
                        onClick={() =>
                          setReadingPrior(comparing ? "" : paper.id)
                        }
                      >
                        {comparing ? "返回当前版本" : "查看上一稿"}
                      </button>
                    )}
                    <button
                      aria-pressed={focused}
                      onClick={() => setFocusedPaper(focused ? "" : paper.id)}
                    >
                      {focused ? "返回对话" : "专注阅读"}
                    </button>
                    {!differences && (
                      <select
                        aria-label="导出当前所读版本"
                        value=""
                        onChange={async (e) => {
                          const format = e.target.value;
                          if (format !== "docx" && format !== "md") return;
                          setSaved("");
                          try {
                            if (
                              await window.jojo.saveMarkdown(
                                current,
                                pid,
                                reading.id,
                                format,
                              )
                            )
                              setSaved(reading.id + "-" + format);
                          } catch {
                            setError(
                              "文档未保存，请检查目标位置和文件扩展名。",
                            );
                          }
                        }}
                      >
                        <option value="" disabled>
                          {saved === reading.id + "-docx"
                            ? "Word 已保存"
                            : saved === reading.id + "-md"
                              ? "Markdown 已保存"
                              : comparing
                                ? "导出上一稿"
                                : "导出"}
                        </option>
                        <option value="docx">Word (.docx)</option>
                        <option value="md">Markdown (.md)</option>
                      </select>
                    )}
                  </header>
                  {!active && !comparing && !differences && !!parts.length && (
                    <div className="revision-toolbar">
                      {outline.length >= 3 && (
                        <select
                          aria-label="文档目录"
                          value=""
                          onChange={(e) =>
                            document
                              .querySelectorAll(".paper-body h3")
                              [Number(e.target.value)]?.scrollIntoView({
                                block: "start",
                              })
                          }
                        >
                          <option value="" disabled>
                            跳转章节
                          </option>
                          {outline.map((title, i) => (
                            <option key={i} value={i}>
                              {title}
                            </option>
                          ))}
                        </select>
                      )}
                      <select
                        aria-label="修改范围"
                        disabled={sending}
                        value={selected ? String(selection?.index) : ""}
                        onChange={(e) => {
                          setFocusedPaper("");
                          setRefId("");
                          setSelection(
                            e.target.value === ""
                              ? null
                              : { id: paper.id, index: Number(e.target.value) },
                          );
                          requestAnimationFrame(() =>
                            document
                              .querySelector<HTMLTextAreaElement>(
                                ".composer textarea",
                              )
                              ?.focus(),
                          );
                        }}
                      >
                        <option value="">修改全文</option>
                        {parts.map((part, i) => (
                          <option key={part.start} value={i}>
                            只改第 {i + 1} 节 · {part.title}
                          </option>
                        ))}
                      </select>
                      {paper.metadata.sectionApplied && (
                        <span>
                          已修改「{paper.metadata.sectionTitle}」，其余原文保留
                        </span>
                      )}
                    </div>
                  )}
                  <div
                    key={reading.id + String(differences)}
                    className="paper-body"
                    tabIndex={0}
                  >
                    {differences && delta ? (
                      <div className="markdown compare">
                        <h3>
                          {paper.metadata.sectionApplied
                            ? "本次只改了「" +
                              paper.metadata.sectionTitle +
                              "」"
                            : "与上一稿对比"}
                        </h3>
                        {!delta.before && !delta.after ? (
                          <p>两稿正文相同。</p>
                        ) : (
                          <>
                            <p>
                              从第 {delta.start}{" "}
                              行开始，省略了相同的开头与结尾。
                            </p>
                            <h4>修改前</h4>
                            <pre>{delta.before || "（空）"}</pre>
                            <h4>修改后</h4>
                            <pre>{delta.after || "（空）"}</pre>
                          </>
                        )}
                      </div>
                    ) : (
                      <Markdown text={reading.text} />
                    )}
                  </div>
                </section>
              )}
            </div>
          </>
        )}
      </main>
      {panel && (
        <div className="scrim" onClick={() => setPanel("")}>
          <section
            className="panel"
            role="dialog"
            aria-modal="true"
            aria-labelledby="panel-title"
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
              if (e.key === "Escape") setPanel("");
              if (e.key === "Tab") {
                const els = [
                  ...e.currentTarget.querySelectorAll<HTMLElement>(
                    "button:not(:disabled),input,textarea,select,summary",
                  ),
                ].filter((element) => element.getClientRects().length > 0);
                const first = els[0],
                  last = els.at(-1);
                if (e.shiftKey && document.activeElement === first) {
                  e.preventDefault();
                  last?.focus();
                } else if (!e.shiftKey && document.activeElement === last) {
                  e.preventDefault();
                  first?.focus();
                }
              }
            }}
          >
            <header>
              <h2 id="panel-title">{panelTitles[panel]}</h2>
              <button
                ref={panelClose}
                aria-label="关闭详情"
                onClick={() => setPanel("")}
              >
                ×
              </button>
            </header>
            <div className="panel-content">
              {error && (
                <p className="error" role="alert">
                  {error}
                </p>
              )}
              {panel === "background" && (
                <>
                  {!background.length && <p>其他工作已停止运行。</p>}
                  {background.map((a: any) => (
                    <article key={a.work.id}>
                      <h3>{a.work.name}</h3>
                      <button
                        onClick={() => {
                          setCurrent(a.work.id);
                          setPanel("execution");
                        }}
                      >
                        查看执行详情 · {a.running} 个智能体 / {a.jobs} 个后台
                        Job
                      </button>
                    </article>
                  ))}
                </>
              )}
              {panel === "skill-trial" && (
                <>
                  <h2>用一个样例查看 Skill 效果</h2>
                  <p>
                    {w.state === "delivered"
                      ? "使用当前已批准版本，结果会保存在独立试用工作中。"
                      : "请先查看并审阅 Skill，批准后即可加载试用。"}
                  </p>
                  <label>
                    样例输入
                    <textarea
                      value={skillInput}
                      onChange={(e) => setSkillInput(e.target.value)}
                    />
                  </label>
                  <label>
                    试用模型
                    <select
                      value={provider}
                      onChange={(e) => setProvider(e.target.value)}
                    >
                      <option value="">选择模型</option>
                      {data.providers.map((item: any) => (
                        <option key={item.id} value={item.id}>
                          {item.name} · {item.model_id || item.protocol}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    <input
                      type="checkbox"
                      checked={allow}
                      onChange={(e) => setAllow(e.target.checked)}
                    />
                    允许将样例与 Skill 发送给选定模型
                  </label>
                  <button
                    disabled={
                      creating ||
                      w.state !== "delivered" ||
                      !allow ||
                      !provider ||
                      !skillInput.trim() ||
                      trial?.work.state === "active"
                    }
                    onClick={trySkill}
                  >
                    运行样例
                  </button>
                  {trial?.work.state === "active" && (
                    <p role="status">Skill 正在处理样例…</p>
                  )}
                  {trial?.artifacts
                    .filter((a: any) => a.kind === "document")
                    .map((a: any) => (
                      <Markdown key={a.id} text={a.text} />
                    ))}
                  {trial?.work.state === "blocked" && (
                    <p role="alert">
                      试用未完成，请打开试用工作的执行详情核对。
                    </p>
                  )}
                </>
              )}
              {panel === "settings" && (
                <>
                  <h2>配置你的模型服务</h2>
                  <p>
                    已有登录的本机Codex可用于模型生成；自带接口密钥通过本机安全存储保管。
                  </p>
                  <label>
                    名称
                    <input
                      value={providerName}
                      onChange={(e) => setProviderName(e.target.value)}
                    />
                  </label>
                  <label>
                    协议
                    <select
                      value={protocol}
                      onChange={(e) => setProtocol(e.target.value)}
                    >
                      <option value="codex-local">本机已登录 Codex</option>
                      <option value="openai-completions">
                        OpenAI-compatible
                      </option>
                      <option value="anthropic-messages">
                        Anthropic messages
                      </option>
                    </select>
                  </label>
                  {protocol !== "codex-local" && (
                    <>
                      <label>
                        接口地址
                        <input
                          value={baseUrl}
                          onChange={(e) => setBaseUrl(e.target.value)}
                        />
                      </label>
                      <label>
                        API密钥
                        <input
                          type="password"
                          value={key}
                          onChange={(e) => setKey(e.target.value)}
                          autoComplete="off"
                        />
                      </label>
                    </>
                  )}
                  <label>
                    模型名（本机Codex可留空使用已有默认）
                    <input
                      value={model}
                      onChange={(e) => setModel(e.target.value)}
                    />
                  </label>
                  <button
                    className="primary"
                    onClick={async () => {
                      const p = await call(
                        "provider.save",
                        {
                          name: providerName,
                          protocol,
                          baseUrl,
                          modelId: model,
                        },
                        null,
                        null,
                      );
                      if (p) {
                        if (key) await window.jojo.saveKey(p.id, key);
                        setKey("");
                        setProvider(p.id);
                        setPanel("");
                      }
                    }}
                  >
                    保存模型配置
                  </button>
                  <label>
                    本次工作token上限
                    <input
                      type="number"
                      min="12000"
                      value={limit}
                      onChange={(e) => setLimit(Number(e.target.value))}
                    />
                  </label>
                  <button
                    onClick={() =>
                      call(
                        "memory.configureGlobal",
                        { enabled: !data.globalPersonalEnabled },
                        null,
                        null,
                      )
                    }
                  >
                    {data.globalPersonalEnabled
                      ? "暂停全局个人准则"
                      : "恢复全局个人准则"}
                  </button>
                  <button onClick={() => call("data.backup", {}, null, null)}>
                    创建本地备份
                  </button>
                  {data.backups?.map((b: any) => (
                    <article key={b.id}>
                      <small>{b.createdAt}</small>
                      <button
                        onClick={async () => {
                          if (
                            confirm(
                              "恢复会替换本机工作记录；遗忘保护继续生效，不自动重跑任务。",
                            )
                          ) {
                            await call(
                              "data.restore",
                              { backupId: b.id },
                              null,
                              null,
                            );
                            setCurrent("");
                            setPanel("");
                          }
                        }}
                      >
                        恢复此备份
                      </button>
                    </article>
                  ))}
                  {w && d.budget?.unknown_usage === 1 && (
                    <button
                      onClick={() =>
                        call(
                          "budget.reconcile",
                          {
                            workId: current,
                            acceptConservativeCharge: true,
                            reason: "用户接受按全部预留额度保守计入已用",
                          },
                          w.revision,
                        )
                      }
                    >
                      按保守预留额度核对未知用量
                    </button>
                  )}
                  <p>
                    Docker隔离测试已接入，系统当前支持无外部依赖的 Node.js 和
                    Python
                    Web/API。本机图片OCR与PDF选页提取已接入；自动搜索、扫描PDF
                    OCR、DOCX/PPT与生产发布另列后续。当前仅本机使用。
                  </p>
                </>
              )}
              {panel === "artifact" && (
                <>
                  {d?.artifacts
                    .filter((a: any) => a.id === selectedArtifact)
                    .map((a: any) => (
                      <article key={a.id}>
                        <span className="eyebrow">
                          {a.kind} / v{a.version}
                        </span>
                        <h2>{a.title}</h2>
                        {w.kind === "document" && a.kind === "document" && (
                          <button
                            className="primary"
                            onClick={async () => {
                              setError("");
                              setSaved("");
                              try {
                                if (
                                  await window.jojo.saveMarkdown(
                                    current,
                                    pid,
                                    a.id,
                                  )
                                )
                                  setSaved(a.id);
                              } catch {
                                setError(
                                  "未能保存文档，请检查位置和 .md 扩展名。",
                                );
                              }
                            }}
                          >
                            {saved === a.id
                              ? "已保存 · 再次另存"
                              : "另存为 Markdown"}
                          </button>
                        )}
                        <details>
                          <summary>版本校验</summary>
                          <p>SHA-256：{a.object_hash}</p>
                        </details>
                        {a.previewUrl && (
                          <img
                            className="source-image"
                            src={a.previewUrl}
                            alt={a.title + " · 原始示例图片"}
                          />
                        )}
                        <Markdown text={a.text} />
                        {a.sourceSpans?.length > 0 && (
                          <details>
                            <summary>查看来源定位与置信度</summary>
                            <table>
                              <thead>
                                <tr>
                                  <th>序号</th>
                                  <th>定位</th>
                                  <th>识别置信度</th>
                                </tr>
                              </thead>
                              <tbody>
                                {a.sourceSpans
                                  .slice(0, 100)
                                  .map((span: any, i: number) => (
                                    <tr key={i}>
                                      <td>{i + 1}</td>
                                      <td>
                                        {JSON.stringify(
                                          JSON.parse(span.locator_json),
                                        )}
                                      </td>
                                      <td>
                                        {span.confidence === null
                                          ? "文本提取，不是OCR评分"
                                          : span.confidence.toFixed(3)}
                                      </td>
                                    </tr>
                                  ))}
                              </tbody>
                            </table>
                          </details>
                        )}

                        {a.sourceSpans?.length > 0 && (
                          <p>
                            来源定位 {a.sourceSpans.length} 处 ·{" "}
                            {a.metadata.ocrApplied
                              ? "OCR包含置信度与原图坐标，不能替代人工核对"
                              : `PDF ${a.metadata.firstPage}–${a.metadata.lastPage} 页 / 共 ${a.metadata.totalPages} 页`}
                          </p>
                        )}
                      </article>
                    ))}
                </>
              )}
              {panel === "materials" && (
                <>
                  <p>
                    导入文本、PDF、PNG或JPEG。文本上限200KB，原文件上限8MB。PDF保留选页与页码；图片在本机OCR。模型接收提取文字，原图不自动上传。添加材料会使旧审批失效。
                  </p>
                  <label>
                    PDF起始页
                    <input
                      type="number"
                      min="1"
                      max="500"
                      value={firstPage}
                      onChange={(e) => setFirstPage(Number(e.target.value))}
                    />
                  </label>
                  <label>
                    PDF结束页
                    <input
                      type="number"
                      min="1"
                      max="500"
                      value={lastPage}
                      onChange={(e) => setLastPage(Number(e.target.value))}
                    />
                  </label>
                  <button
                    disabled={!!running || !!jobs}
                    onClick={async () => {
                      try {
                        await window.jojo.importFiles(current, pid!, {
                          firstPage,
                          lastPage,
                          origin: materialOrigin,
                        });
                        await refresh();
                      } catch (e: any) {
                        setError(e.message);
                      }
                    }}
                  >
                    选择本机文件
                  </button>
                  <label>
                    材料名称
                    <input
                      value={materialName}
                      onChange={(e) => setMaterialName(e.target.value)}
                    />
                  </label>
                  <label>
                    来源 / 原始链接
                    <input
                      value={materialOrigin}
                      onChange={(e) => setMaterialOrigin(e.target.value)}
                    />
                  </label>
                  <label>
                    粘贴材料正文
                    <textarea
                      value={materialText}
                      onChange={(e) => setMaterialText(e.target.value)}
                    />
                  </label>
                  <button
                    disabled={
                      !!running ||
                      !materialText.trim() ||
                      !materialName.trim() ||
                      !materialOrigin.trim()
                    }
                    onClick={async () => {
                      if (
                        await call("material.import", {
                          workId: current,
                          name: materialName,
                          text: materialText,
                          origin: materialOrigin,
                        })
                      )
                        setMaterialText("");
                    }}
                  >
                    保存来源材料
                  </button>
                  <h3>读取网上资料</h3>
                  <label>
                    公共正文链接
                    <input
                      value={sourceUrl}
                      onChange={(e) => setSourceUrl(e.target.value)}
                      placeholder="https://…"
                    />
                  </label>
                  <label>
                    <input
                      type="checkbox"
                      checked={allowFetch}
                      onChange={(e) => setAllowFetch(e.target.checked)}
                    />
                    允许请求此公共网站，读取其静态正文
                  </label>
                  <button
                    disabled={
                      !allowFetch || !sourceUrl.trim() || !!running || !!jobs
                    }
                    onClick={() =>
                      call("material.fetch", {
                        workId: current,
                        url: sourceUrl,
                        allowFetch: true,
                      })
                    }
                  >
                    读取并保存来源
                  </button>
                  <p>
                    不会发送项目材料，不携带浏览器登录信息。动态网页或付费内容请自行提供可用材料；搜索发现与正文事实核查仍需你审阅。
                  </p>
                  <h3>复用项目中已批准的 Skill</h3>
                  {data.details
                    .filter(
                      (x: any) =>
                        x.work.project_id === pid &&
                        x.work.kind === "skill" &&
                        x.work.state === "delivered",
                    )
                    .map((x: any) => {
                      const skill = x.artifacts
                        .filter((a: any) => a.kind === "skill")
                        .at(-1);
                      return (
                        skill && (
                          <button
                            key={skill.id}
                            disabled={!!running}
                            onClick={() =>
                              call("skill.attach", {
                                workId: current,
                                versionId: skill.id,
                              })
                            }
                          >
                            选用 {x.work.name} · v{skill.version}
                          </button>
                        )
                      );
                    })}
                  {d.artifacts
                    .filter((a: any) => a.kind === "source_material")
                    .map((a: any) => (
                      <article key={a.id}>
                        <h3>{a.title}</h3>
                        <p>{a.metadata.origin}</p>
                        <small>
                          版本 {a.id} · SHA-256 {a.object_hash}
                        </small>
                        <Markdown text={a.text} />
                      </article>
                    ))}
                </>
              )}
              {panel === "execution" && (
                <>
                  <h2>来自后台服务的执行记录</h2>
                  {currentBaseline && !active && (
                    <p role="status">成果已生成，等待审阅。</p>
                  )}
                  <p>
                    Token：已用 {d.budget?.used_tokens ?? 0}，预留{" "}
                    {d.budget?.reserved_tokens ?? 0}；
                    {d.budget?.unknown_usage
                      ? "存在未知用量，需核对"
                      : "已记录当前用量"}
                    。未配置单价时不估算费用。
                  </p>
                  {d.tasks.map((t: any) => (
                    <article key={t.id}>
                      <h3>{t.title}</h3>
                      <p>
                        {t.role} / {executionLabels[t.state] || t.state} / 第{" "}
                        {t.attempt_count} 次尝试
                      </p>
                      <small>{t.id}</small>
                    </article>
                  ))}
                  {d.jobs.map((j: any) => (
                    <article key={j.id}>
                      <h3>{j.tool}</h3>
                      <p>
                        {j.execution_mode === "background"
                          ? "后台任务"
                          : "前台任务"}{" "}
                        / {executionLabels[j.state] || j.state}
                      </p>
                      <small>{j.id}</small>
                    </article>
                  ))}
                  {d.preview && (
                    <article>
                      <h3>本机项目预览</h3>
                      <p>
                        后台任务 /{" "}
                        {d.preview.state === "starting"
                          ? "启动中"
                          : d.preview.state === "ready"
                            ? "运行中"
                            : "启动失败"}
                      </p>
                      <small>源码版本 {d.preview.sourceId}</small>
                      {!d.preview.current && (
                        <p>需求或源码已更新，当前预览对应旧版。</p>
                      )}
                      {d.preview.error && <p role="alert">{d.preview.error}</p>}
                      <button
                        onClick={() =>
                          call("preview.stop", { workId: current })
                        }
                      >
                        停止预览
                      </button>
                    </article>
                  )}
                  {d.processes?.map((p: any) => (
                    <article key={p.id}>
                      <h3>{p.executor_ref}</h3>
                      <p>{processOutcome(p)}</p>
                      <small>PID {p.pid ?? "API任务不适用"}</small>
                      <details>
                        <summary>原始事件日志</summary>
                        <pre>
                          {p.logs
                            .slice()
                            .sort((a: any, b: any) => a.seq - b.seq)
                            .map(
                              (l: any) => l.seq + " " + l.stream + " " + l.text,
                            )
                            .join("\n")}
                        </pre>
                      </details>
                    </article>
                  ))}
                  {!d.tasks.length && !d.jobs.length && !d.preview && (
                    <p>当前没有执行；不会显示虚构的代理或Job。</p>
                  )}
                </>
              )}
              {panel === "delivery" && (
                <>
                  <h2>当前约定与版本依据</h2>
                  <p>{w.goal}</p>
                  {d.contract.metadata.deliveryContract.criteria.map(
                    (c: any) => (
                      <article key={c.id}>
                        <small>{c.id}</small>
                        <h3>{c.statement}</h3>
                        <p>结构检查覆盖格式；此条是否满足仍由你审阅正文。</p>
                      </article>
                    ),
                  )}
                  <p className="note">当前指纹：{d.fingerprint}</p>
                  {d.implementation && (
                    <AcceptanceForm
                      key={d.implementation.id}
                      target={d.implementation}
                      records={d.artifacts.filter(
                        (a: any) =>
                          a.metadata.purpose === "acceptance-observation" &&
                          a.metadata.targetVersionId === d.implementation.id,
                      )}
                      busy={active}
                      save={(draft) =>
                        call(
                          "evidence.record",
                          { ...draft, workId: current },
                          w.revision,
                        )
                      }
                    />
                  )}
                  {w.kind === "system" && (
                    <article>
                      <h3>组织团队返工</h3>
                      <p>
                        保留已批准的前序成果，选定阶段与后续成果需重新生成、检查和审阅。实际需求变更请使用变更预演。
                      </p>
                      <select
                        aria-label="返工阶段"
                        value={reworkStage}
                        onChange={(e) => setReworkStage(e.target.value)}
                      >
                        {d.stages.map((s: any) => (
                          <option key={s.id} value={s.id}>
                            {s.title}
                          </option>
                        ))}
                      </select>
                      <button
                        disabled={!!running || !reviewReason.trim()}
                        onClick={() =>
                          call(
                            "system.rework",
                            {
                              workId: current,
                              stage: reworkStage,
                              reason: reviewReason,
                            },
                            w.revision,
                          )
                        }
                      >
                        按审阅意见交回团队
                      </button>
                    </article>
                  )}

                  {(currentBaseline || w.kind === "system") && !active && (
                    <label>
                      {w.state === "delivered"
                        ? "返工意见"
                        : "审阅意见（要求修改时必填）"}
                      <textarea
                        value={reviewReason}
                        onChange={(e) => setReviewReason(e.target.value)}
                        placeholder="具体缺陷、修改方向与验收期待"
                      />
                    </label>
                  )}
                  {w.state === "delivered" ? (
                    <>
                      <p role="status">审批已保存，当前版本已交付。</p>
                      <button className="primary" onClick={exportHandoff}>
                        导出交接包
                      </button>
                    </>
                  ) : active ? (
                    <p role="status">正在执行，完成检查后可审阅。</p>
                  ) : currentBaseline ? (
                    <>
                      <p>
                        已形成当前版本结构依据。请阅读全部成果，确认语义、来源与局限后选择：
                      </p>
                      <button
                        className="primary"
                        onClick={() =>
                          call(
                            "baseline.decide",
                            {
                              workId: current,
                              fingerprint: d.fingerprint,
                              verdict: "approve",
                              reason:
                                reviewReason ||
                                "用户阅读正文与依据后确认当前阶段约定满足",
                            },
                            w.revision,
                          )
                        }
                      >
                        确认当前版本满足约定
                      </button>
                      <button
                        disabled={!reviewReason.trim()}
                        onClick={() =>
                          call(
                            "baseline.decide",
                            {
                              workId: current,
                              fingerprint: d.fingerprint,
                              verdict: "request_changes",
                              reason: reviewReason,
                            },
                            w.revision,
                          )
                        }
                      >
                        需要修改
                      </button>
                    </>
                  ) : approvedStage ? (
                    <p role="status">
                      审批已保存。关闭详情后即可开始{d.stage.title}。
                    </p>
                  ) : (
                    <p className="note">
                      当前版本没有有效检查基线，审批不可用。
                    </p>
                  )}
                </>
              )}
              {panel === "change" && (
                <>
                  <h2>先看影响，再修改要求</h2>
                  <label>
                    新的目标
                    <textarea
                      value={changeGoal}
                      onChange={(e) => {
                        setChangeGoal(e.target.value);
                        setPreview(null);
                      }}
                    />
                  </label>
                  <label>
                    新的验收标准
                    <textarea
                      value={changeCriteria}
                      onChange={(e) => {
                        setChangeCriteria(e.target.value);
                        setPreview(null);
                      }}
                    />
                  </label>
                  <button
                    onClick={async () =>
                      setPreview(
                        await call("change.preview", {
                          workId: current,
                          goal: changeGoal,
                          criteria: changeCriteria
                            .split("\n")
                            .filter((x) => x.trim()),
                        }),
                      )
                    }
                  >
                    预演影响
                  </button>
                  {preview && (
                    <>
                      <p>
                        受影响成果 {preview.affected.length}{" "}
                        项；旧基线将失效，历史保留。
                      </p>
                      {preview.affected.map((a: any) => (
                        <p key={a.id}>{a.title}</p>
                      ))}
                      <p>{preview.coverage}</p>
                      <button
                        className="primary"
                        onClick={async () => {
                          if (
                            await call(
                              "change.apply",
                              {
                                workId: current,
                                goal: changeGoal,
                                criteria: changeCriteria
                                  .split("\n")
                                  .filter((x) => x.trim()),
                                previewFingerprint: preview.previewFingerprint,
                              },
                              w.revision,
                            )
                          ) {
                            setPanel("");
                            setAllow(false);
                          }
                        }}
                      >
                        应用变更，重新验证
                      </button>
                    </>
                  )}
                </>
              )}
              {panel === "personal" && (
                <>
                  <h2>有来源的方法，由你确认。</h2>
                  <button
                    onClick={async () => {
                      await call(
                        "context.configure",
                        { workId: current, enabled: !d.view.personalEnabled },
                        d.view.revision,
                      );
                    }}
                  >
                    {d.view.personalEnabled
                      ? "本次暂停个人准则"
                      : "本次恢复个人准则"}
                  </button>
                  <label>
                    提议一条个人工作准则
                    <textarea
                      value={memory}
                      onChange={(e) => setMemory(e.target.value)}
                    />
                  </label>
                  <button
                    disabled={!memory.trim() || !d.messages.length}
                    onClick={async () => {
                      const source = await call("conversation.send", {
                        workId: current,
                        text: "提议个人工作准则：" + memory,
                        purpose: "memory-source",
                      });
                      if (!source) return;
                      if (
                        await call("memory.propose", {
                          kind: "preference",
                          scope: "personal",
                          workId: null,
                          statement: memory,
                          sourceRefs: [{ type: "message", id: source.id }],
                          sensitivity: "internal",
                          expiresAt: null,
                          appliesTo: [w.kind],
                        })
                      ) {
                        setMemory("");
                        await loadMemories();
                      }
                    }}
                  >
                    保存为待确认候选
                  </button>
                  {memories.map((m: any) => (
                    <article key={m.id}>
                      <h3>{m.statement}</h3>
                      <p>
                        {m.scope} / {m.status} / v{m.revision}
                      </p>
                      <small>来源：{m.source_refs_json}</small>
                      <div>
                        {m.status === "proposed" && (
                          <button
                            onClick={async () => {
                              await call(
                                "memory.confirm",
                                { memoryId: m.id },
                                m.revision,
                              );
                              await loadMemories();
                            }}
                          >
                            确认准则
                          </button>
                        )}
                        <button
                          onClick={async () => {
                            await call(
                              "memory.disable",
                              {
                                memoryId: m.id,
                                disabled: m.status !== "disabled",
                              },
                              m.revision,
                            );
                            await loadMemories();
                          }}
                        >
                          {m.status === "disabled" ? "重新作为候选" : "禁用"}
                        </button>
                        <button
                          onClick={async () => {
                            const statement = prompt(
                              "纠正准则：修改后回到待确认，不会静默覆盖运行上下文。",
                              m.statement,
                            );
                            if (statement && statement !== m.statement) {
                              const source = await call("conversation.send", {
                                workId: current,
                                text: "纠正工作准则：" + statement,
                                purpose: "memory-source",
                              });
                              if (source) {
                                await call(
                                  "memory.correct",
                                  {
                                    memoryId: m.id,
                                    statement,
                                    sourceRefs: [
                                      { type: "message", id: source.id },
                                    ],
                                  },
                                  m.revision,
                                );
                                await loadMemories();
                              }
                            }
                          }}
                        >
                          纠正
                        </button>
                        <button
                          onClick={async () => {
                            if (
                              confirm(
                                "遗忘将移除所有准则正文；已发送给模型的历史上下文无法撤回。",
                              )
                            ) {
                              await call(
                                "memory.forget",
                                { memoryId: m.id },
                                m.revision,
                              );
                              await loadMemories();
                            }
                          }}
                        >
                          忘记
                        </button>
                      </div>
                    </article>
                  ))}
                </>
              )}
              {panel === "view" && (
                <>
                  <h2>为什么显示{viewText()}？</h2>
                  <p>
                    当前工作：{w.state} / 要求 v{w.revision}
                  </p>
                  <p>目标指纹：{d.view.targetFingerprint}</p>
                  <p>
                    个人准则：{d.view.personalEnabled ? "启用" : "本次暂停"}
                    ；实际适用准则 {d.view.memoryRevisionRefs.length} 条。
                  </p>
                  <p>
                    按当前范围、来源、方法或变更状态选择受控组件。固定显示不会冻结交付风险。
                  </p>
                  <button
                    onClick={() =>
                      call(
                        d.view.pinned ? "viewIntent.unpin" : "viewIntent.pin",
                        d.view.pinned
                          ? { workId: current }
                          : { workId: current, componentId: d.view.component },
                        d.view.revision,
                      )
                    }
                  >
                    {d.view.pinned ? "恢复情境推荐" : "固定当前检查点"}
                  </button>
                </>
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
