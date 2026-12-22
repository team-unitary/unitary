// The parts added in 0.1.4: work on a rented machine, usage, saved conversations and browser sign-in.
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const HOME = mkdtempSync(join(tmpdir(), "unitary-agent-extras-"));
process.env.UNITARY_HOME = join(HOME, ".unitary");

const { machineTools, sshArgs, shq, clip, uploadable, findSshKey, LOGS_COMMAND } = await import("../src/machine.ts");
const { metered, usageLines, costCC } = await import("../src/usage.ts");
const { saveHistory, listHistory, newSessionId, titleOf, ago } = await import("../src/history.ts");
const { waitForLogin } = await import("../src/login.ts");
const { toolTitle, toolSummary } = await import("../src/engine.ts");

type R = Record<string, any>;

test("ssh command from the API: only the plain form is accepted", () => {
  assert.deepEqual(sshArgs("ssh root@10.0.0.1 -p 2201"), ["root@10.0.0.1", "-p", "2201"]);
  for (const bad of ["ssh root@h -o ProxyCommand=evil", "ssh root@h; rm -rf ~", "curl x | sh", "ssh", "ssh root@h $(id)"]) assert.throws(() => sshArgs(bad), /unexpected SSH command/, bad);
  assert.equal(shq("it's"), `'it'\\''s'`);
  const c = clip("x".repeat(7000), 6000);
  assert.ok(c.truncated && c.text.endsWith("x".repeat(100)) && c.text.startsWith("[… 1000 earlier"));
  assert.match(LOGS_COMMAND, /nvidia-smi/);
});

test("run a command: asked first, sent as one ssh argument, refusals reach the model as errors", async () => {
  const sent: Array<{ args: string[]; opts: R }> = [];
  const asked: R[] = [];
  let yes = true;
  const tools = machineTools({
    access: async (id) => (id === "9" ? {} : { ssh: "ssh root@10.0.0.1 -p 2201" }),
    approve: async (r) => (asked.push(r), yes),
    run: async (args, opts) => (sent.push({ args, opts }), { exit_code: 0, output: "ok", truncated: false, timed_out: false }),
  });
  const run = tools.find((t) => t.name === "unitary_run_command")!;
  assert.equal(run.readOnly, false);
  const r = (await run.execute({ job_id: "3", command: "nvidia-smi; echo 'a b'", timeout_seconds: 5000 })) as R;
  assert.equal(r.output, "ok");
  assert.deepEqual(sent[0].args, ["root@10.0.0.1", "-p", "2201", "--", "nvidia-smi; echo 'a b'"]);
  assert.equal(sent[0].opts.timeoutMs, 900_000, "the wait is capped at 15 minutes");
  assert.deepEqual(asked[0], { action: "run", jobId: "3", command: "nvidia-smi; echo 'a b'" });

  yes = false;
  await assert.rejects(run.execute({ job_id: "3", command: "rm -rf /" }), /did not approve/);
  assert.equal(sent.length, 1, "nothing ran without a yes");
  await assert.rejects(run.execute({ job_id: "9", command: "ls" }), /no SSH access/);
  await assert.rejects(run.execute({ job_id: "3; ls", command: "ls" }), /job's number/);
  await assert.rejects(run.execute({ job_id: "3", command: "  " }), /empty/);
});

test("a login that SSH refuses is explained", async () => {
  const tools = machineTools({ access: async () => ({ ssh: "ssh root@h -p 22" }), approve: async () => true, run: async () => ({ exit_code: 255, output: "root@h: Permission denied (publickey).", truncated: false, timed_out: false }) });
  const r = (await tools[0].execute({ job_id: "1", command: "ls" })) as R;
  assert.match(r.note, /SSH key is not on the machine/);
});

test("send a file: real files only, never from where keys are kept, written through ssh", async () => {
  const work = join(HOME, "work");
  mkdirSync(work, { recursive: true });
  const file = join(work, "train.py");
  writeFileSync(file, "print(1)\n");
  mkdirSync(process.env.UNITARY_HOME!, { recursive: true });
  writeFileSync(join(process.env.UNITARY_HOME!, "wallet.json"), "{}");
  writeFileSync(join(work, ".env"), "SECRET=1");

  assert.match(uploadable(file), /train\.py$/);
  assert.throws(() => uploadable(join(process.env.UNITARY_HOME!, "wallet.json")), /keys are kept/);
  assert.throws(() => uploadable(join(work, ".env")), /keys are kept/);
  assert.throws(() => uploadable(work), /not a file/);
  assert.throws(() => uploadable(join(work, "missing.py")), /no file at/);

  const sent: Array<{ args: string[]; opts: R }> = [];
  const asked: R[] = [];
  const tools = machineTools({ access: async () => ({ ssh: "ssh root@h -p 22" }), approve: async (r) => (asked.push(r), true), run: async (args, opts) => (sent.push({ args, opts }), { exit_code: 0, output: "", truncated: false, timed_out: false }) });
  const up = tools.find((t) => t.name === "unitary_upload_file")!;
  const r = (await up.execute({ job_id: "4", local_path: file, remote_path: "/workspace/my dir/train.py" })) as R;
  assert.equal(r.bytes, 9);
  assert.equal(sent[0].args.at(-1), "mkdir -p '/workspace/my dir' && cat > '/workspace/my dir/train.py'");
  assert.match(String(sent[0].opts.stdinFile), /train\.py$/);
  assert.equal(asked[0].action, "upload");
  await assert.rejects(up.execute({ job_id: "4", local_path: file, remote_path: "workspace/x" }), /full path/);
  await assert.rejects(up.execute({ job_id: "4", local_path: join(process.env.UNITARY_HOME!, "wallet.json"), remote_path: "/x/w.json" }), /keys are kept/);
  assert.equal(sent.length, 1);
});

test("the step lines for the machine tools", () => {
  assert.equal(toolTitle("unitary_run_command", { job_id: "3", command: "pip install torch" }), "Run on job 3: pip install torch");
  assert.equal(toolTitle("unitary_upload_file", { job_id: "3", local_path: "/a/b/train.py" }), "Send train.py to job 3");
  assert.equal(toolSummary("unitary_run_command", { exit_code: 0, output: "a\nDone." }), "exit 0 · Done.");
  assert.equal(toolSummary("unitary_run_command", { exit_code: null, timed_out: true, output: "" }), "timed out");
  assert.equal(toolSummary("unitary_upload_file", { to: "/w/x.py", bytes: 9 }), "9 bytes at /w/x.py");
});

test("usage: tokens are counted per model and priced from the model list", async () => {
  const usage: R = {};
  const chat = metered(async (req) => ({ choices: [{ message: { role: "assistant", content: "hi" } }], usage: { prompt_tokens: 1000, completion_tokens: req.model === "acme/big" ? 500 : 100 } }) as never, usage);
  await chat({ model: "acme/small", messages: [], tools: [] });
  await chat({ model: "acme/small", messages: [], tools: [] });
  await chat({ model: "acme/big", messages: [], tools: [] });
  assert.deepEqual(usage["acme/small"], { requests: 2, input: 2000, output: 200 });
  const prices = [{ id: "acme/small", cc_per_million_input_tokens: 100, cc_per_million_output_tokens: 300 }];
  assert.equal(costCC(usage["acme/small"], prices[0]), 0.26);
  const lines = usageLines(usage, prices);
  assert.equal(lines.length, 3);
  assert.match(lines.find((l) => l.startsWith("acme/small"))!, /2 requests .*about 0\.26 CC/);
  assert.match(lines.find((l) => l.startsWith("acme/big"))!, /price not listed/);
  assert.match(lines.at(-1)!, /Total: about 0\.26 CC .*not counting/);
  assert.deepEqual(usageLines({}, prices), []);
});

test("saved conversations: private file, newest first, the last 20 kept, empty ones skipped", () => {
  const base = { api: "https://api.test", agent: "scout", model: "acme/small", budgetUsd: 5, started: ["3"], usage: {} };
  saveHistory({ ...base, id: newSessionId(), at: 1, title: "", messages: [] });
  assert.equal(listHistory().length, 0, "nothing said, nothing saved");
  for (let i = 1; i <= 23; i++) {
    const messages = [{ role: "user" as const, content: `task ${i}` }, { role: "assistant" as const, content: "ok" }];
    saveHistory({ ...base, id: `s-${String(i).padStart(4, "0")}`, at: i * 1000, title: titleOf(messages), messages });
  }
  const all = listHistory();
  assert.equal(all.length, 20);
  assert.equal(all[0].title, "task 23");
  assert.equal(all.at(-1)!.title, "task 4");
  const path = join(process.env.UNITARY_HOME!, "sessions", "s-0023.json");
  assert.equal(statSync(path).mode & 0o777, 0o600);
  assert.equal(JSON.parse(readFileSync(path, "utf8")).started[0], "3");
  assert.equal(titleOf([{ role: "user", content: "x".repeat(100) }]).length, 70);
  assert.equal(ago(0, 30 * 60_000), "30 min ago");
  assert.equal(ago(0, 5 * 3600_000), "5 h ago");
});

test("browser sign-in: waits while pending, returns the key once approved, and says when the code expired", async () => {
  const realFetch = globalThis.fetch;
  const start = { code: "ABCD-EFGH", url: "https://unitary.cloud/app/cli?code=ABCD-EFGH", pollToken: "t".repeat(40), expiresIn: 600, interval: 1 };
  const answers: Array<[number, unknown]> = [[200, { status: "pending" }], [503, { error: "busy" }], [200, { status: "approved", apiKey: "uni_" + "a".repeat(43), wallet: "0x00000000000000000000000000000000000000aa" }]];
  const bodies: string[] = [];
  globalThis.fetch = (async (_url: string, init?: RequestInit) => {
    bodies.push(String(init?.body));
    const [status, body] = answers.shift() ?? [410, { error: "expired" }];
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  try {
    const r = await waitForLogin("https://api.test", start, { sleep: async () => {} });
    assert.equal(r.wallet, "0x00000000000000000000000000000000000000aa");
    assert.match(r.apiKey, /^uni_/);
    assert.equal(bodies.length, 3);
    assert.deepEqual(JSON.parse(bodies[0]), { pollToken: start.pollToken });
    await assert.rejects(waitForLogin("https://api.test", start, { sleep: async () => {} }), /expired or was already used/);
    answers.push([200, { status: "approved", apiKey: "not-a-key", wallet: "0x1" }]);
    await assert.rejects(waitForLogin("https://api.test", start, { sleep: async () => {} }), /not an API key/);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("the SSH key: the usual names first, then any other pair, which ssh must be pointed at", async () => {
  const dir = join(HOME, "ssh-a");
  mkdirSync(dir, { recursive: true });
  assert.equal(findSshKey(dir), undefined);
  assert.equal(findSshKey(join(HOME, "no-such-dir")), undefined);
  writeFileSync(join(dir, "work_ed25519.pub"), "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIwork me@laptop\n");
  assert.equal(findSshKey(dir), undefined, "a public key without its private half cannot log in");
  writeFileSync(join(dir, "work_ed25519"), "private");
  writeFileSync(join(dir, "notes.pub"), "this is not a key\n");
  assert.deepEqual(findSshKey(dir), { publicKey: "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIwork me@laptop", identity: join(dir, "work_ed25519") });
  writeFileSync(join(dir, "id_ed25519.pub"), "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIdefault me@laptop\n");
  assert.deepEqual(findSshKey(dir), { publicKey: "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIdefault me@laptop" }, "a usual name needs no pointing");

  const sent: string[][] = [];
  const tools = machineTools({ access: async () => ({ ssh: "ssh root@h -p 22" }), approve: async () => true, identity: "/k/work_ed25519", run: async (args) => (sent.push(args), { exit_code: 0, output: "", truncated: false, timed_out: false }) });
  await tools[0].execute({ job_id: "1", command: "ls" });
  assert.deepEqual(sent[0], ["-i", "/k/work_ed25519", "root@h", "-p", "22", "--", "ls"]);
});

