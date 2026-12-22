// Working on a rented machine from the user's own computer: run a command or send a file over SSH.
// Nothing here goes through Unitary: it is the user's ssh, with the user's key, to a machine the user rented.
import { spawn } from "node:child_process";
import { createReadStream, existsSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join, resolve, sep } from "node:path";
import { ToolError, type Tool } from "@unitary/agent-kit";
import { home } from "./store.ts";

/**
 * This computer's SSH key: the public half goes onto rented machines, and the same key logs in later.
 * The usual names come first. Failing those, any other key pair in ~/.ssh is used, and then `identity` is its
 * private file, because ssh does not try a key with an unusual name unless it is told to.
 */
export function findSshKey(dir = join(homedir(), ".ssh")): { publicKey: string; identity?: string } | undefined {
  const read = (file: string) => {
    try {
      const key = readFileSync(join(dir, file), "utf8").trim().split("\n")[0] ?? "";
      return /^(ssh-ed25519|ssh-rsa|ecdsa-sha2-nistp(256|384|521)) [A-Za-z0-9+/=]+( .*)?$/.test(key) ? key : undefined;
    } catch {
      return undefined;
    }
  };
  for (const f of ["id_ed25519.pub", "id_ecdsa.pub", "id_rsa.pub"]) {
    const key = read(f);
    if (key) return { publicKey: key };
  }
  let names: string[] = [];
  try {
    names = readdirSync(dir).filter((f) => f.endsWith(".pub")).sort();
  } catch {
    return undefined;
  }
  for (const f of names) {
    const key = read(f);
    const identity = join(dir, f.slice(0, -4));
    if (key && existsSync(identity)) return { publicKey: key, identity };
  }
  return undefined;
}

/** The most output handed back to the model from one command. The tail is kept: that is where errors are. */
export const MAX_OUTPUT = 6000;
export const MAX_UPLOAD_BYTES = 200 * 1024 * 1024;

/** Turns the API's "ssh root@host -p 22017" into arguments for ssh. Anything unusual is refused, not passed on. */
export function sshArgs(command: string): string[] {
  const parts = command.trim().split(/\s+/);
  if (parts[0] !== "ssh" || parts.length < 2 || parts.slice(1).some((p) => !/^[\w.@:\-/[\]]+$/.test(p))) throw new ToolError(`unexpected SSH command from the API: ${command}`);
  return parts.slice(1);
}

/** One argument for a POSIX shell. */
export const shq = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;

export function clip(text: string, max = MAX_OUTPUT): { text: string; truncated: boolean } {
  if (text.length <= max) return { text, truncated: false };
  return { text: `[… ${text.length - max} earlier characters left out …]\n${text.slice(-max)}`, truncated: true };
}

export type RunResult = { exit_code: number | null; output: string; truncated: boolean; timed_out: boolean };
export type Runner = (args: string[], opts: { timeoutMs: number; stdinFile?: string }) => Promise<RunResult>;

const SSH_OPTIONS = ["-o", "BatchMode=yes", "-o", "StrictHostKeyChecking=accept-new", "-o", "ConnectTimeout=20", "-o", "LogLevel=ERROR"];

/** Runs ssh and collects what it prints. Never asks for a password: with no working key it fails at once. */
export const runSsh: Runner = (args, opts) =>
  new Promise((done) => {
    const child = spawn("ssh", [...SSH_OPTIONS, ...args], { stdio: [opts.stdinFile ? "pipe" : "ignore", "pipe", "pipe"] });
    let text = "";
    let timedOut = false;
    const add = (b: Buffer) => {
      text += b.toString("utf8");
      if (text.length > MAX_OUTPUT * 4) text = text.slice(-MAX_OUTPUT * 2);
    };
    child.stdout!.on("data", add);
    child.stderr!.on("data", add);
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, opts.timeoutMs);
    if (opts.stdinFile) {
      child.stdin!.on("error", () => {});
      createReadStream(opts.stdinFile).on("error", () => child.kill()).pipe(child.stdin!);
    }
    const finish = (code: number | null, extra = "") => {
      clearTimeout(timer);
      const c = clip((text + extra).trim());
      done({ exit_code: timedOut ? null : code, output: c.text, truncated: c.truncated, timed_out: timedOut });
    };
    child.on("error", (e) => finish(null, `\ncould not start ssh: ${e.message}`));
    child.on("close", (code) => finish(code));
  });

/** A file the agent may send: a real file, not too big, and not one of the places keys are kept. */
export function uploadable(path: string): string {
  const full = isAbsolute(path) ? path : resolve(process.cwd(), path.replace(/^~(?=$|\/)/, homedir()));
  if (!existsSync(full)) throw new ToolError(`no file at ${full}`);
  const real = realpathSync(full);
  const st = statSync(real);
  if (!st.isFile()) throw new ToolError(`${real} is not a file (send a folder as a .tar.gz)`);
  if (st.size > MAX_UPLOAD_BYTES) throw new ToolError(`${real} is ${(st.size / 1e6).toFixed(0)} MB; the limit is 200 MB`);
  const inside = (dir: string) => real === dir || real.startsWith(dir + sep);
  const secretDirs = [home(), join(homedir(), ".ssh"), join(homedir(), ".aws"), join(homedir(), ".gnupg")].map((d) => (existsSync(d) ? realpathSync(d) : d));
  if (secretDirs.some(inside) || /(^|\/)\.env(\.|$)/.test(real)) throw new ToolError(`${real} is in a place where keys are kept, so the agent will not send it`);
  return real;
}

export type MachineRequest = { action: "run"; jobId: string; command: string } | { action: "upload"; jobId: string; localPath: string; remotePath: string; bytes: number };

/** The fixed command behind /logs: the GPU's state, then the end of the newest log files on the machine. */
export const LOGS_COMMAND =
  "nvidia-smi --query-gpu=name,utilization.gpu,memory.used,memory.total --format=csv,noheader 2>/dev/null; " +
  'found=0; for f in $(ls -t /workspace/*.log /workspace/logs/*.log /root/*.log /var/log/*.log /tmp/*.log 2>/dev/null | head -n 3); do found=1; echo; echo "== $f"; tail -n 40 "$f"; done; ' +
  '[ "$found" = 1 ] || echo "(no log files found in /workspace, /root, /var/log or /tmp)"';

/**
 * Two tools for a running rental: run a command, send a file. Each call is shown to the user first, and nothing runs
 * without their yes. `access` gives the machine's SSH command; `run` is ssh itself, replaceable in tests.
 */
export function machineTools(o: { access: (jobId: string) => Promise<{ ssh?: string | null }>; approve: (r: MachineRequest) => Promise<boolean>; run?: Runner; identity?: string }): Tool[] {
  const base = o.run ?? runSsh;
  const run: Runner = (args, opts) => base(o.identity ? ["-i", o.identity, ...args] : args, opts);
  const job = (a: Record<string, unknown>) => {
    const id = String(a.job_id ?? "").trim();
    if (!/^\d+$/.test(id)) throw new ToolError("job_id must be the job's number");
    return id;
  };
  const target = async (jobId: string) => {
    const a = await o.access(jobId);
    if (!a.ssh) throw new ToolError(`job ${jobId} has no SSH access (it may still be starting, or it was rented without an SSH key)`);
    return sshArgs(a.ssh);
  };
  const explain = (r: RunResult) =>
    r.exit_code === 255 && /permission denied|publickey/i.test(r.output)
      ? { ...r, note: "SSH refused the login: this computer's SSH key is not on the machine. It must be there when the machine is rented." }
      : r;
  return [
    {
      name: "unitary_run_command",
      description:
        "Run one shell command on a running rental over SSH, from the user's computer, and get its output and exit code. Use it to set the machine up, start a job or check on it. " +
        "The user approves every command. It is not interactive: no prompts, no editors. For long work, start it in the background with nohup and write to a log file, then check the log with another call.",
      readOnly: false,
      parameters: {
        type: "object",
        properties: {
          job_id: { type: "string", description: "The job's number." },
          command: { type: "string", description: "The shell command, as you would type it on the machine." },
          timeout_seconds: { type: "number", description: "How long to wait for it. Default 120, at most 900." },
        },
        required: ["job_id", "command"],
        additionalProperties: false,
      },
      execute: async (a) => {
        const jobId = job(a);
        const command = String(a.command ?? "").trim();
        if (!command) throw new ToolError("command is empty");
        if (command.length > 4000) throw new ToolError("command is too long; put it in a file and send that with unitary_upload_file");
        const t = Number(a.timeout_seconds ?? 120);
        const timeoutMs = Math.min(900, Math.max(5, Number.isFinite(t) ? t : 120)) * 1000;
        const args = await target(jobId);
        if (!(await o.approve({ action: "run", jobId, command }))) throw new ToolError("the user did not approve this command");
        return explain(await run([...args, "--", command], { timeoutMs }));
      },
    },
    {
      name: "unitary_upload_file",
      description: "Send one file from the user's computer to a running rental over SSH. The user approves every file. For a folder, ask the user to make a .tar.gz first.",
      readOnly: false,
      parameters: {
        type: "object",
        properties: {
          job_id: { type: "string", description: "The job's number." },
          local_path: { type: "string", description: "The file on the user's computer." },
          remote_path: { type: "string", description: "Where to put it on the machine, including the file name, for example /workspace/train.py." },
        },
        required: ["job_id", "local_path", "remote_path"],
        additionalProperties: false,
      },
      execute: async (a) => {
        const jobId = job(a);
        const localPath = uploadable(String(a.local_path ?? ""));
        const remotePath = String(a.remote_path ?? "").trim();
        if (!remotePath.startsWith("/") || /[\0\n]/.test(remotePath) || remotePath.endsWith("/")) throw new ToolError("remote_path must be a full path on the machine that ends with the file name");
        const bytes = statSync(localPath).size;
        const args = await target(jobId);
        if (!(await o.approve({ action: "upload", jobId, localPath, remotePath, bytes }))) throw new ToolError("the user did not approve sending this file");
        const dir = remotePath.slice(0, remotePath.lastIndexOf("/")) || "/";
        const r = explain(await run([...args, "--", `mkdir -p ${shq(dir)} && cat > ${shq(remotePath)}`], { timeoutMs: 900_000, stdinFile: localPath }));
        if (r.exit_code !== 0) return r;
        return { sent: localPath, to: remotePath, bytes };
      },
    },
  ];
}
