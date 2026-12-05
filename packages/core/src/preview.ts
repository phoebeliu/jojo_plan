import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { randomUUID } from "node:crypto";
import { dockerCommand, environment } from "./container.js";

// Generated code stays on an internal network. Only this fixed TCP relay has a
// published port; it forwards to one application port and accepts no destination.
export async function startPreview(
  root: string,
  files: { path: string; content: string }[],
  signal: AbortSignal,
) {
  const name = "jojo-preview-" + randomUUID();
  const relay = name + "-relay";
  const python = files.some((file) => file.path === "server.py");
  const runtime = python ? "python" : "node";
  const image = python ? "python:3.13-alpine" : "node:24-alpine";
  const dir = join(root, "sandboxes", name);
  const cleanup = async () => {
    await dockerCommand(["rm", "-f", relay, name], undefined, undefined, 10000);
    await dockerCommand(["network", "rm", name], undefined, undefined, 10000);
    await dockerCommand(["image", "rm", name], undefined, undefined, 10000);
  };
  const command = async (args: string[]) => {
    if (signal.aborted) throw Error("预览已停止");
    const result = await dockerCommand(args, signal, undefined, 90000);
    if (result.code !== 0) {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, "preview-diagnostics.txt"), result.log);
      throw Error("无法启动预览，请检查 Docker 与项目启动入口。");
    }
    return result.log.trim();
  };
  signal.addEventListener("abort", () => void cleanup(), { once: true });
  try {
    const env = await environment(runtime);
    if (!env.dockerReady) throw Error(env.message);
    if (!env.imageReady) await command(["pull", image]);
    const digest = await command([
      "image",
      "inspect",
      image,
      "--format",
      "{{index .RepoDigests 0}}",
    ]);
    if (!new RegExp(`^${runtime}@sha256:[a-f0-9]{64}$`).test(digest))
      throw Error("基础镜像摘要不可用");
    mkdirSync(dir, { recursive: true });
    for (const file of files) {
      const path = join(dir, file.path);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, file.content);
    }
    writeFileSync(
      join(dir, "Dockerfile"),
      `FROM ${digest}\nWORKDIR /app\nCOPY --chown=1000:1000 . /app\nUSER 1000:1000\n`,
    );
    await command([
      "build",
      "--network",
      "none",
      "--pull=false",
      "-t",
      name,
      dir,
    ]);
    await command(["network", "create", "--internal", name]);
    await command([
      "run",
      "-d",
      "--name",
      name,
      "--network",
      name,
      "--network-alias",
      "preview-app",
      "--read-only",
      "--cap-drop",
      "ALL",
      "--security-opt",
      "no-new-privileges",
      "--memory",
      "256m",
      "--cpus",
      "1",
      "--pids-limit",
      "64",
      "--user",
      "1000:1000",
      "--tmpfs",
      "/tmp:rw,noexec,nosuid,size=32m",
      "-e",
      "HOST=0.0.0.0",
      "-e",
      "PORT=8000",
      name,
      ...(python ? ["python", "server.py"] : ["node", "server.mjs"]),
    ]);
    const relayCode = python
      ? `import socket,socketserver,select\nclass Relay(socketserver.BaseRequestHandler):\n def handle(self):\n  with socket.create_connection(("preview-app",8000),timeout=5) as target:\n   pair=[self.request,target]\n   while True:\n    readable,_,_=select.select(pair,[],[],30)\n    if not readable:return\n    for source in readable:\n     data=source.recv(65536)\n     if not data:return\n     (target if source is self.request else self.request).sendall(data)\nclass Server(socketserver.ThreadingTCPServer):\n allow_reuse_address=True\n daemon_threads=True\nServer(("0.0.0.0",8000),Relay).serve_forever()\n`
      : `const net=require('net');net.createServer(client=>{const target=net.connect(8000,'preview-app');client.setTimeout(30000,()=>client.destroy());target.setTimeout(30000,()=>target.destroy());client.on('error',()=>target.destroy());target.on('error',()=>client.destroy());client.on('close',()=>target.destroy());target.on('close',()=>client.destroy());client.pipe(target).pipe(client)}).listen(8000,'0.0.0.0')`;
    await command([
      "create",
      "--name",
      relay,
      "--network",
      "bridge",
      "--read-only",
      "--cap-drop",
      "ALL",
      "--security-opt",
      "no-new-privileges",
      "--memory",
      "64m",
      "--cpus",
      "0.25",
      "--pids-limit",
      "32",
      "--user",
      "1000:1000",
      "-p",
      "127.0.0.1::8000",
      digest,
      ...(python ? ["python", "-c", relayCode] : ["node", "-e", relayCode]),
    ]);
    await command(["network", "connect", name, relay]);
    await command(["start", relay]);
    const binding = await command(["port", relay, "8000/tcp"]);
    if (!/^127\.0\.0\.1:\d+$/.test(binding)) throw Error("预览端口不可用");
    const url = `http://${binding}/`;
    for (let attempt = 0; attempt < 20; attempt++) {
      if (signal.aborted) throw Error("预览已停止");
      try {
        const response = await fetch(url, {
          redirect: "error",
          signal: AbortSignal.any([signal, AbortSignal.timeout(1000)]),
        });
        await response.body?.cancel();
        if (response.ok) return { url, cleanup };
      } catch {}
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    throw Error("项目未提供可访问的首页，请检查 HOST、PORT 及启动入口。");
  } catch (error) {
    await cleanup();
    throw error;
  }
}
