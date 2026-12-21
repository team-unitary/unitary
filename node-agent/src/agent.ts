/**
 * Unitary node agent: runs on a supplier's GPU machine.
 *  - sends heartbeats with the GPU model
 *  - runs a benchmark on first start and whenever the platform asks (spot checks)
 *  - pulls job assignments, runs each one in an isolated Docker container, reports access + state
 *
 * Config (env):
 *   UNITARY_API      e.g. https://api.unitary.example
 *   NODE_TOKEN       utn_... from "Enroll node" in the dashboard
 *   PUBLIC_HOST      public IP / hostname renters connect to
 *   DOCKER_RUNTIME   optional, e.g. "runsc" (gVisor) for stronger isolation
 *   DRY_RUN=1        simulate GPU + Docker (for trying the agent without a GPU)
 */
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);
const VERSION = "0.1.1";
const API = (process.env.UNITARY_API ?? "http://127.0.0.1:8787").replace(/\/$/, "");
const TOKEN = process.env.NODE_TOKEN ?? "";
const PUBLIC_HOST = process.env.PUBLIC_HOST ?? "127.0.0.1";
const DRY = process.env.DRY_RUN === "1";
const RUNTIME = process.env.DOCKER_RUNTIME;
const BENCH_IMAGE = process.env.BENCH_IMAGE ?? "pytorch/pytorch:2.4.0-cuda12.4-cudnn9-runtime";
const HEARTBEAT_MS = 30_000;
const POLL_MS = 5_000;

if (!TOKEN.startsWith("utn_")) {
  console.error("Set NODE_TOKEN (utn_...) from the Unitary dashboard.");
  process.exit(1);
}

const log = (msg: string, extra: Record<string, unknown> = {}) => console.log(JSON.stringify({ t: new Date().toISOString(), msg, ...extra }));

async function api<T = unknown>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(API + path, {
    method: body ? "POST" : "GET",
    headers: { authorization: `Bearer ${TOKEN}`, ...(body ? { "content-type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20_000),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${path} -> ${res.status} ${text.slice(0, 200)}`);
  return (text ? JSON.parse(text) : {}) as T;
}

// ------------------------------------------------------------------ GPU info + benchmark

type Gpu = { model: string; vramGb: number };

async function detectGpu(): Promise<Gpu> {
  if (DRY) return { model: "NVIDIA GeForce RTX 4090", vramGb: 24 };
  const { stdout } = await run("nvidia-smi", ["--query-gpu=name,memory.total", "--format=csv,noheader,nounits"]);
  const [name, memMb] = stdout.trim().split("\n")[0].split(",").map((s) => s.trim());
  return { model: name, vramGb: Math.round(Number(memMb) / 1024) };
}

/** FP16 matmul throughput in TFLOPS, measured inside a CUDA container. */
async function benchmark(): Promise<number> {
  if (DRY) return 150 + Math.random() * 10;
  const py = [
    "import torch,time",
    // Smaller matrices on small cards, so three of them fit with room to spare.
    "n=8192 if torch.cuda.get_device_properties(0).total_memory>6e9 else 4096",
    "a=torch.randn(n,n,device='cuda',dtype=torch.float16); b=torch.randn(n,n,device='cuda',dtype=torch.float16)",
    "a@b; torch.cuda.synchronize(); t=time.time(); it=0",
    // Up to 20 rounds, but never longer than 60 seconds: old cards are slow at half precision and must still finish.
    "while it<20 and time.time()-t<60:\n a@b; torch.cuda.synchronize(); it+=1",
    "dt=time.time()-t",
    "print(2*n**3*it/dt/1e12)",
  ].join("\n");
  const { stdout } = await run("docker", ["run", "--rm", "--gpus", "all", BENCH_IMAGE, "python", "-c", py], { timeout: 600_000 });
  return Number(stdout.trim().split("\n").pop());
}

// ------------------------------------------------------------------ containers

type Assignment = { id: string; kind: "job" | "benchmark" | "stop"; job_id: string | null; payload: Record<string, unknown> };
const running = new Map<string, { container: string; jobId: string }>(); // assignmentId -> container

function containerName(assignmentId: string) {
  return `unitary-${assignmentId.slice(0, 12)}`;
}

async function startJob(a: Assignment) {
  const p = a.payload as { image: string; env: Record<string, string>; ports: string[]; sshPublicKey?: string; cmd?: string[]; shmGb?: number };
  const name = containerName(a.id);
  const env = { ...p.env, ...(p.sshPublicKey ? { PUBLIC_KEY: p.sshPublicKey } : {}) };
  const args = [
    "run",
    "-d",
    "--name",
    name,
    "--gpus",
    "all",
    "--restart",
    "no",
    "--security-opt",
    "no-new-privileges",
    "--pids-limit",
    "4096",
    "--label",
    `unitary.job=${a.job_id}`,
  ];
  if (RUNTIME) args.push("--runtime", RUNTIME);
  for (const [k, v] of Object.entries(env)) args.push("-e", `${k}=${v}`);
  for (const port of p.ports ?? []) args.push("-p", `0:${Number.parseInt(port, 10)}`); // random host port
  if (p.shmGb) args.push("--shm-size", `${Math.floor(p.shmGb)}g`);
  args.push(p.image);
  // Arguments for the image's entrypoint. Passed as an argv list, never through a shell.
  if (Array.isArray(p.cmd)) args.push(...p.cmd.map(String));

  if (DRY) {
    running.set(a.id, { container: name, jobId: String(a.job_id) });
    await api(`/v1/node/assignments/${a.id}`, { state: "running", access: { ssh: `ssh root@${PUBLIC_HOST} -p 40022` } });
    log("job started (dry run)", { jobId: a.job_id });
    return;
  }
  try {
    await run("docker", ["pull", p.image], { timeout: 1_800_000 });
    await run("docker", args);
    const { stdout } = await run("docker", ["port", name]);
    const access: { ssh?: string; urls: Record<string, string> } = { urls: {} };
    for (const line of stdout.trim().split("\n")) {
      const m = line.match(/^(\d+)\/tcp -> [^:]+:(\d+)$/);
      if (!m) continue;
      if (m[1] === "22") access.ssh = `ssh root@${PUBLIC_HOST} -p ${m[2]}`;
      else access.urls[m[1]] = `http://${PUBLIC_HOST}:${m[2]}`;
    }
    running.set(a.id, { container: name, jobId: String(a.job_id) });
    await api(`/v1/node/assignments/${a.id}`, { state: "running", access });
    log("job started", { jobId: a.job_id, container: name });
  } catch (e) {
    await run("docker", ["rm", "-f", name]).catch(() => undefined);
    await api(`/v1/node/assignments/${a.id}`, { state: "failed", error: (e as Error).message.slice(0, 900) });
    log("job failed to start", { jobId: a.job_id, error: (e as Error).message });
  }
}

async function stopJob(assignmentId: string) {
  const r = running.get(assignmentId);
  if (!r) return;
  if (!DRY) await run("docker", ["rm", "-f", r.container]).catch(() => undefined);
  running.delete(assignmentId);
  await api(`/v1/node/assignments/${assignmentId}`, { state: "done" }).catch(() => undefined);
  log("job stopped", { jobId: r.jobId });
}

/** Detect containers that died on their own and tell the platform (billing stops there). */
async function watchContainers() {
  if (DRY) return;
  for (const [id, r] of running) {
    const { stdout } = await run("docker", ["inspect", "-f", "{{.State.Running}}", r.container]).catch(() => ({ stdout: "false" }));
    if (stdout.trim() !== "true") {
      running.delete(id);
      await api(`/v1/node/assignments/${id}`, { state: "failed", error: "container exited" }).catch(() => undefined);
      log("container exited", { jobId: r.jobId });
    }
  }
}

// ------------------------------------------------------------------ main loops

async function main() {
  const gpu = await detectGpu();
  log("node agent starting", { api: API, gpu, version: VERSION, dryRun: DRY });
  const beat = () => api("/v1/node/heartbeat", { gpuModel: gpu.model, vramGb: gpu.vramGb, agentVersion: VERSION, publicHost: PUBLIC_HOST });
  await beat();
  setInterval(() => beat().catch((e) => log("heartbeat failed", { error: (e as Error).message })), HEARTBEAT_MS);

  const tflops = await benchmark();
  const r = await api<{ ok: boolean; activated?: boolean; reason?: string }>("/v1/node/benchmark", { gpuModel: gpu.model, vramGb: gpu.vramGb, tflops });
  log("benchmark", { tflops: Math.round(tflops), ...r });

  for (;;) {
    try {
      const list = await api<Assignment[]>("/v1/node/assignments");
      for (const a of list) {
        if (a.kind === "job") await startJob(a);
        else if (a.kind === "stop") {
          await stopJob(String(a.payload.assignmentId));
          await api(`/v1/node/assignments/${a.id}`, { state: "done" }).catch(() => undefined);
        } else if (a.kind === "benchmark") {
          const t = await benchmark();
          await api("/v1/node/benchmark", { gpuModel: gpu.model, vramGb: gpu.vramGb, tflops: t, assignmentId: a.id });
        }
      }
      await watchContainers();
    } catch (e) {
      log("poll failed", { error: (e as Error).message });
    }
    await new Promise((res) => setTimeout(res, POLL_MS));
  }
}

process.on("SIGTERM", async () => {
  log("shutting down: stopping all jobs");
  for (const id of [...running.keys()]) await stopJob(id);
  process.exit(0);
});

await main();
