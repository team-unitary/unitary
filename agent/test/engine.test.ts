import assert from "node:assert/strict";
import { mkdtempSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createUnitaryTools, type Chat, type Message } from "@unitary/agent-kit";
import { agentById, AGENTS, systemPrompt } from "../src/agents.ts";
import { accessLines, chatWithKey, ChatError, toolSummary, toolTitle, turn } from "../src/engine.ts";

const LISTINGS = [
  { listingId: `0x${"11".repeat(32)}`, source: "provider", provider: "unitary", gpu: "RTX 4090 24GB", vramGb: 24, region: "global", available: true, ccPerMinute: "1", ccPerHour: "60" },
  { listingId: `0x${"22".repeat(32)}`, source: "provider", provider: "unitary", gpu: "A4000 16GB", vramGb: 16, region: "global", available: true, ccPerMinute: "0.3", ccPerHour: "18" },
];
const fakeFetch = (async (url: string | URL | Request) =>
  new Response(JSON.stringify(new URL(String(url)).pathname === "/v1/listings" ? LISTINGS : { error: "not found" }), { headers: { "content-type": "application/json" } })) as typeof fetch;

const quiet = { thinking: () => () => {}, tool: () => () => {} };

test("agents: six to choose from, each with its own brief, and the prompt carries the session's real limits", () => {
  assert.deepEqual(AGENTS.map((a) => a.id), ["scout", "notebook", "studio", "llm", "host", "chat"]);
  assert.equal(agentById("studio")?.name, "Image Studio");
  assert.equal(agentById("nope"), undefined);
  const p = systemPrompt(agentById("scout")!, { budgetUsd: 3, wallet: "0xabc", creditsCC: 1200, hasSshKey: true });
  assert.match(p, /unitary_best_gpu_for_budget/);
  assert.match(p, /wallet is 0xabc and holds 1200 CC \(\$12\.00\)/);
  assert.match(p, /budget for this session is \$3 \(300 CC\)/);
  assert.match(p, /Never ask for a private key/);
  assert.doesNotMatch(p, /no SSH key/);
  const ro = systemPrompt(agentById("chat")!, { budgetUsd: 3, hasSshKey: false });
  assert.match(ro, /No wallet is connected/);
  assert.match(ro, /no SSH key on this computer/);
});

test("tool titles and summaries read like sentences", () => {
  assert.equal(toolTitle("unitary_best_gpu_for_budget", { budget_usd: 2, minutes: 120, template: "jupyter" }), "Find the best GPU for $2, 2 h, jupyter");
  assert.equal(toolTitle("unitary_rent_gpu", { gpu: "4090", minutes: 45 }), "Rent 4090 for 45 min");
  assert.equal(toolTitle("unitary_list_gpus", { search: "a100", max_usd_per_hour: 2 }), 'List GPUs matching "a100" up to $2/h');
  assert.equal(toolTitle("unitary_stop_job", { job_id: "7" }), "Stop job 7");
  assert.equal(toolSummary("unitary_best_gpu_for_budget", { count: 2, gpus: [{ gpu: "A100 80GB", vram_gb: 80, usd_per_hour: 1.68, cost_usd: 0.84 }] }), "2 options; top: A100 80GB 80 GB at $1.68/h ($0.84 total)");
  assert.equal(toolSummary("unitary_rent_gpu", { job_id: "3", status: "not_running_yet", gpu: "A4000 16GB", cost_cc: 9, cost_usd: 0.09 }), "job 3 not running yet on A4000 16GB, 9 CC ($0.09) locked");
  assert.equal(toolSummary("unitary_rent_gpu", { error: "the spend was not approved" }), "the spend was not approved");
  assert.equal(toolSummary("unitary_list_gpus", { count: 0, gpus: [] }), "nothing matches");
});

test("accessLines: SSH, template links and secrets of the llm template", () => {
  assert.deepEqual(accessLines({ access: { ssh: "ssh root@1.2.3.4 -p 22", template: { id: "jupyter", url: "https://j" } } }), ["SSH      ssh root@1.2.3.4 -p 22", "Jupyter  https://j"]);
  assert.deepEqual(accessLines({ access: { template: { id: "llm", baseUrl: "https://x/v1", model: "Qwen", apiKey: "sk-1" } } }), ["LLM API  https://x/v1", "Model    Qwen", "API key  sk-1"]);
  assert.deepEqual(accessLines({ access: { urls: { web: "https://w" } } }), ["web      https://w"]);
  assert.deepEqual(accessLines({}), []);
});

test("turn: runs the tools the model calls, shows each step, and keeps the conversation valid", async () => {
  const kit = createUnitaryTools({ fetch: fakeFetch });
  const script = [
    { content: null, tool_calls: [{ id: "a", function: { name: "unitary_best_gpu_for_budget", arguments: '{"budget_usd":0.5,"minutes":30}' } }] },
    { content: "The 4090 fits: $0.30 for 30 minutes." },
  ];
  let n = 0;
  const chat: Chat = async (req) => {
    assert.equal(req.tools.length, 5);
    return { choices: [{ message: { role: "assistant", ...script[n++] } }] };
  };
  const messages: Message[] = [{ role: "system", content: "s" }, { role: "user", content: "best gpu for 50 cents" }];
  const shown: string[] = [];
  let thinking = 0;
  const r = await turn({ kit, chat, model: "m", messages, hooks: { thinking: () => (thinking++, () => {}), tool: (name, args) => (result) => void shown.push(`${toolTitle(name, args)} -> ${toolSummary(name, result as never)}`) } });
  assert.deepEqual(r, { text: "The 4090 fits: $0.30 for 30 minutes.", finished: true });
  assert.equal(thinking, 2);
  assert.deepEqual(shown, ["Find the best GPU for $0.5, 30 min -> 2 options; top: RTX 4090 24GB 24 GB at $0.60/h ($0.30 total)"]);
  assert.deepEqual(messages.map((m) => m.role), ["system", "user", "assistant", "tool", "assistant"]);
});

test("turn: a model that never stops calling tools is cut off, with every call answered", async () => {
  const kit = createUnitaryTools({ fetch: fakeFetch });
  let n = 0;
  const chat: Chat = async () => ({ choices: [{ message: { role: "assistant", content: null, tool_calls: [{ id: `c${++n}`, function: { name: "unitary_list_gpus", arguments: "{}" } }] } }] });
  const messages: Message[] = [{ role: "user", content: "loop" }];
  const r = await turn({ kit, chat, model: "m", messages, hooks: quiet, maxSteps: 2 });
  assert.equal(r.finished, false);
  assert.match(String(messages.at(-1)!.content), /step limit reached/);
  assert.equal(messages.filter((m) => m.role === "tool").length, messages.filter((m) => m.role === "assistant").length);
});

test("chatWithKey: sends the key as a bearer token, never streams, and turns API errors into ChatError", async () => {
  const seen: Array<{ url: string; auth: string | null; body: Record<string, unknown> }> = [];
  const ok = (async (url: string | URL | Request, init?: RequestInit) => {
    seen.push({ url: String(url), auth: new Headers(init?.headers).get("authorization"), body: JSON.parse(String(init?.body)) });
    return new Response(JSON.stringify({ choices: [{ message: { role: "assistant", content: "hi" } }] }));
  }) as typeof fetch;
  const r = await chatWithKey("https://api.test", "uk_secret", ok)({ model: "m", messages: [], tools: [] });
  assert.equal(r.choices[0].message.content, "hi");
  assert.deepEqual([seen[0].url, seen[0].auth, seen[0].body.stream], ["https://api.test/v1/ai/chat/completions", "Bearer uk_secret", false]);
  const denied = (async () => new Response(JSON.stringify({ error: { message: "invalid API key" } }), { status: 401 })) as typeof fetch;
  await assert.rejects(chatWithKey("https://api.test", "uk_bad", denied)({ model: "m", messages: [], tools: [] }), (e: ChatError) => e.status === 401 && e.message === "invalid API key");
  const down = (async () => Promise.reject(new Error("connect refused"))) as typeof fetch;
  await assert.rejects(chatWithKey("https://api.test", "uk_x", down)({ model: "m", messages: [], tools: [] }), /Could not reach https:\/\/api\.test/);
});

test("settings: the API key is saved for the owner only, and its shape is checked", async () => {
  process.env.UNITARY_HOME = mkdtempSync(join(tmpdir(), "unitary-agent-"));
  const { isApiKey, loadSettings, saveSettings } = await import("../src/store.ts");
  assert.ok(isApiKey("uni_" + "a".repeat(43)), "keys from the API keys tab");
  assert.ok(isApiKey("uk_" + "a".repeat(43)), "older keys still pass");
  assert.ok(!isApiKey("unix_" + "a".repeat(43)) && !isApiKey("uni_short"));
  assert.ok(!isApiKey("sk-abc") && !isApiKey("uk_short") && !isApiKey(`0x${"a".repeat(64)}`));
  saveSettings({ apiKey: "uk_" + "b".repeat(43) });
  saveSettings({ agent: "scout", budgetUsd: 3 });
  assert.deepEqual(loadSettings(), { apiKey: "uk_" + "b".repeat(43), agent: "scout", budgetUsd: 3 });
  assert.equal(statSync(join(process.env.UNITARY_HOME, "agent.json")).mode & 0o777, 0o600);
});

test("slash menu: narrows as you type, and Enter runs the highlighted command unless a full one was typed", async () => {
  const { matchCommands, completeCommand } = await import("../src/ui.ts");
  const cmds = [{ name: "balance", hint: "" }, { name: "budget", args: "[usd]", hint: "" }, { name: "buy", args: "<usd>", hint: "" }, { name: "gpus", hint: "" }];
  assert.deepEqual(matchCommands("/", cmds).map((x) => x.name), ["balance", "budget", "buy", "gpus"]);
  assert.deepEqual(matchCommands("/bu", cmds).map((x) => x.name), ["budget", "buy"]);
  assert.deepEqual(matchCommands("/BU", cmds).map((x) => x.name), ["budget", "buy"]);
  assert.deepEqual(matchCommands("/buy 5", cmds), [], "the list closes once the arguments start");
  assert.deepEqual(matchCommands("hello /b", cmds), [], "only a line that starts with / is a command");
  assert.equal(completeCommand("/bu", cmds[2], cmds), "/buy", "the highlighted command runs");
  assert.equal(completeCommand("/buy", cmds[1], cmds), "/buy", "a command typed in full wins over the highlight");
  assert.equal(completeCommand("/budget 10", cmds[0], cmds), "/budget 10");
  assert.equal(completeCommand("rent me a GPU", cmds[0], cmds), "rent me a GPU");
  assert.equal(completeCommand("/zzz", undefined, cmds), "/zzz");
});
