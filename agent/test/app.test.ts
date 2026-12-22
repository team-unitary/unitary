// Runs the real program in one-shot mode against a small fake of the Unitary API and a scripted model.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";

const APP = fileURLToPath(new URL("../src/main.ts", import.meta.url));
const KEY = "uni_" + "k".repeat(43);
const LISTINGS = [
  { listingId: `0x${"11".repeat(32)}`, source: "provider", provider: "unitary", gpu: "RTX 4090 24GB", vramGb: 24, region: "global", nodeId: "0", available: true, ccPerMinute: "1", ccPerHour: "60" },
  { listingId: `0x${"22".repeat(32)}`, source: "provider", provider: "unitary", gpu: "A4000 16GB", vramGb: 16, region: "global", nodeId: "0", available: true, ccPerMinute: "0.3", ccPerHour: "18" },
];

let server: Server;
let api = "";
const chats: Array<{ auth?: string; body: { model: string; messages: Array<{ role: string; content: string }>; tools: unknown[]; stream: boolean } }> = [];

before(async () => {
  server = createServer((req, res) => {
    let raw = "";
    req.on("data", (d) => (raw += d));
    req.on("end", () => {
      const send = (code: number, v: unknown) => res.writeHead(code, { "content-type": "application/json" }).end(JSON.stringify(v));
      if (req.url === "/v1/listings") return send(200, LISTINGS);
      if (req.url === "/v1/ai/models") return send(200, { data: [{ id: "acme/one", owned_by: "acme", name: "One", context_window: 1000, max_output_tokens: 100, cc_per_million_input_tokens: 100, cc_per_million_output_tokens: 300 }] });
      if (req.url === "/v1/ai/chat/completions") {
        if (req.headers.authorization !== `Bearer ${KEY}`) return send(401, { error: { message: "invalid API key" } });
        const body = JSON.parse(raw);
        chats.push({ auth: req.headers.authorization, body });
        const tools = body.messages.filter((m: { role: string }) => m.role === "tool");
        const message = tools.length
          ? { role: "assistant", content: `Top pick: ${JSON.parse(tools[0].content).gpus[0].gpu}.` }
          : { role: "assistant", content: null, tool_calls: [{ id: "c1", type: "function", function: { name: "unitary_best_gpu_for_budget", arguments: '{"budget_usd":0.5,"minutes":30}' } }] };
        return send(200, { choices: [{ index: 0, message, finish_reason: "stop" }] });
      }
      send(404, { error: "not found" });
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  api = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
after(() => server.close());

function run(args: string[], env: Record<string, string> = {}) {
  return new Promise<{ code: number; stdout: string; stderr: string }>((resolve) => {
    const child = execFile(
      process.execPath,
      [APP, ...args],
      { env: { ...process.env, UNITARY_API: api, UNITARY_HOME: mkdtempSync(join(tmpdir(), "unitary-agent-")), UNITARY_API_KEY: "", UNITARY_PRIVATE_KEY: "", ...env } },
      (err, stdout, stderr) => resolve({ code: err ? ((err as { code?: number }).code ?? 1) : 0, stdout, stderr }),
    );
    child.stdin?.end();
  });
}

test("help and version", async () => {
  const h = await run(["--help"]);
  assert.equal(h.code, 0);
  assert.match(h.stdout, /unitary-agent -p "<task>" --yes/);
  assert.match(h.stdout, /scout, notebook, studio, llm, host, chat/);
});

test("one-shot with an API key and no wallet: the answer on stdout, the steps on stderr", async () => {
  const r = await run(["-p", "what is the best gpu for 50 cents", "--read-only"], { UNITARY_API_KEY: KEY });
  assert.equal(r.code, 0, r.stderr);
  assert.equal(r.stdout.trim(), "Top pick: RTX 4090 24GB.");
  assert.match(r.stderr, /Find the best GPU for \$0\.5, 30 min/);
  assert.match(r.stderr, /2 options; top: RTX 4090 24GB/);
  const first = chats[0].body;
  assert.equal(first.model, "acme/one");
  assert.equal(first.stream, false);
  assert.equal(first.tools.length, 5); // no wallet: only the tools that read
  assert.match(first.messages[0].content, /No wallet is connected/);
  assert.ok(!JSON.stringify(chats).includes("0x0000")); // nothing wallet-like in what the model sees
});

test("the chosen agent shapes the instructions", async () => {
  chats.length = 0;
  await run(["-p", "hi", "--read-only", "--agent", "studio"], { UNITARY_API_KEY: KEY });
  assert.match(chats[0].body.messages[0].content, /start ComfyUI/);
});

test("mistakes are explained and exit 2; a rejected key exits 1", async () => {
  const noTerminal = await run([]);
  assert.equal(noTerminal.code, 2);
  assert.match(noTerminal.stdout, /needs a terminal/);
  const nothing = await run(["-p", "hi"]);
  assert.equal(nothing.code, 2);
  assert.match(nothing.stdout, /needs a Unitary API key \(UNITARY_API_KEY\) or a wallet/);
  assert.match((await run(["-p", "hi", "--read-only", "--agent", "nope"], { UNITARY_API_KEY: KEY })).stdout, /No agent "nope"/);
  assert.match((await run(["-p", "hi", "--read-only", "--model", "x/y"], { UNITARY_API_KEY: KEY })).stdout, /No model "x\/y"/);
  assert.match((await run(["-p", "hi", "--read-only", "--budget", "lots"], { UNITARY_API_KEY: KEY })).stdout, /budget is a dollar amount/);
  assert.match((await run(["-p", "hi"], { UNITARY_API_KEY: "sk-wrong" })).stdout, /does not look like a Unitary API key/);
  assert.equal((await run(["--frob"])).code, 2);
  const bad = await run(["-p", "hi", "--read-only"], { UNITARY_API_KEY: "uk_" + "z".repeat(43) });
  assert.equal(bad.code, 1);
  assert.match(bad.stdout, /API key was rejected/);
});
