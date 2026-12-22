import assert from "node:assert/strict";
import { test } from "node:test";
import { createUnitaryTools, runAgent, runAnthropicToolUses, runOpenAIToolCalls, toAiSdk, toAnthropic, toOpenAI, toOpenAIResponses, type Chat, type JobView, type Listing, type SpendRequest, type UnitaryClient } from "../src/index.ts";

const L = (gpu: string, vramGb: number, ccPerMinute: number, o: Partial<Listing> = {}): Listing => ({
  listingId: `0x${Buffer.from(gpu + (o.source ?? "")).toString("hex").padEnd(64, "0").slice(0, 64)}` as `0x${string}`,
  source: "provider", provider: "unitary", gpu, vramGb, region: "global", available: true, ccPerMinute: String(ccPerMinute), ccPerHour: String(ccPerMinute * 60), ...o,
});
const LISTINGS = [L("RTX 4090 24GB", 24, 2), L("RTX 4090 24GB", 24, 1, { source: "community" }), L("H100 80GB", 80, 5), L("A4000 16GB", 16, 0.3), L("RTX 3090 24GB", 24, 0.5, { available: false })];
const TEMPLATES = [
  { id: "jupyter", minVramGb: 0, sources: ["provider", "community"], excludeGpu: null, ssh: true, models: null },
  { id: "llm", minVramGb: 16, sources: ["provider"], excludeGpu: null, ssh: false, models: [{ id: "Qwen/Qwen2.5-7B-Instruct", label: "Qwen", minVramGb: 16, gated: false }] },
];

/** A stand-in for the public API. */
const fakeFetch = (async (url: string | URL | Request, init?: RequestInit) => {
  const path = new URL(String(url)).pathname;
  const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { "content-type": "application/json" } });
  if (path === "/v1/listings") return json(LISTINGS);
  if (path === "/v1/templates") return json(TEMPLATES);
  if (path === "/v1/ai/models") return json({ data: [{ id: "acme/small", name: "Small", context_window: 8000, cc_per_million_input_tokens: 100, cc_per_million_output_tokens: 300 }] });
  if (path === "/v1/quote") {
    const b = JSON.parse(String(init?.body));
    const l = LISTINGS.find((x) => x.listingId === b.listingId)!;
    return json({ cost: String(Number(l.ccPerMinute) * b.minutes) });
  }
  return json({ error: "not found" }, 404);
}) as typeof fetch;

/** A stand-in for the SDK client that records what it was asked to do. */
function fakeClient(o: { neverStarts?: boolean; rentFails?: boolean } = {}) {
  const calls: Array<{ fn: string; args: unknown[] }> = [];
  const jobs = new Map<string, JobView>();
  const rec = (fn: string, ...args: unknown[]) => void calls.push({ fn, args });
  const client: UnitaryClient = {
    api: "https://api.test",
    address: "0x00000000000000000000000000000000000000aa",
    listings: async () => LISTINGS,
    quote: async (id, minutes) => {
      const cost = String(Number(LISTINGS.find((l) => l.listingId === id)!.ccPerMinute) * minutes);
      return { cost, fromBonus: "0", fromCredits: cost };
    },
    me: async () => ({ credits: "5000", bonusAvailable: "500", bonusLocked: "0" }),
    jobs: async () => [...jobs.values()].reverse(),
    job: async (id) => {
      const j = jobs.get(id);
      if (!j) throw new Error("job not found");
      return j;
    },
    access: async (id) => (rec("access", id), { ssh: "ssh root@10.0.0.1 -p 2201" }),
    rent: async (spec) => {
      rec("rent", spec);
      if (o.rentFails) throw new Error("openJob reverted");
      const id = String(jobs.size + 1);
      const l = LISTINGS.find((x) => x.listingId === spec.listingId)!;
      jobs.set(id, { jobId: id, status: o.neverStarts ? "provisioning" : "running", kind: spec.kind ?? "gpu", gpu: l.gpu, maxMinutes: spec.minutes, usedMinutes: 0, ccPerHour: l.ccPerHour, autoRenew: !!spec.autoRenew, lastError: null, ccBurned: null, ccRefunded: null });
      return { jobId: id, txHash: "0xabc" };
    },
    waitUntilRunning: async (id) => {
      rec("wait", id);
      if (o.neverStarts) throw new Error(`job ${id} did not start in time`);
      return { ssh: "ssh root@10.0.0.1 -p 2201" };
    },
    stop: async (id) => {
      rec("stop", id);
      jobs.get(id)!.status = "stopping";
      return { ok: true };
    },
    topUp: async (id, minutes) => void rec("topUp", id, minutes),
  };
  return { client, calls, jobs };
}

type R = Record<string, any>;
const names = (kit: { tools: Array<{ name: string }> }) => kit.tools.map((t) => t.name);

test("without a wallet the kit only reads", async () => {
  const kit = createUnitaryTools({ fetch: fakeFetch });
  assert.deepEqual(names(kit), ["unitary_list_gpus", "unitary_best_gpu_for_budget", "unitary_quote", "unitary_list_templates", "unitary_list_ai_models"]);
  assert.ok(kit.tools.every((t) => t.readOnly));
  assert.deepEqual(await kit.call("unitary_rent_gpu", { minutes: 10 }), { error: 'unknown tool "unitary_rent_gpu"' });
});

test("list_gpus: cheapest first, filters, limit", async () => {
  const kit = createUnitaryTools({ fetch: fakeFetch });
  const all = (await kit.call("unitary_list_gpus")) as R;
  assert.equal(all.count, 4);
  assert.deepEqual(all.gpus[0], { gpu: "A4000 16GB", listing_id: LISTINGS[3].listingId, vram_gb: 16, usd_per_hour: 0.18, cc_per_hour: 18, source: "provider", available: true });
  const f = (await kit.call("unitary_list_gpus", { search: "4090", max_usd_per_hour: 0.7, limit: 1 })) as R;
  assert.deepEqual(f.gpus.map((g: R) => g.source), ["community"]);
  assert.equal(((await kit.call("unitary_list_gpus", { include_busy: true })) as R).count, 5);
});

test("best_gpu_for_budget: everything the budget covers, most memory first, one row per GPU", async () => {
  const kit = createUnitaryTools({ fetch: fakeFetch });
  // 60 minutes: A4000 18 CC, 4090 60 CC (community; the 120 CC provider one is a duplicate name), H100 300 CC
  const r = (await kit.call("unitary_best_gpu_for_budget", { budget_usd: 1, minutes: 60 })) as R;
  assert.deepEqual(r.gpus.map((g: R) => [g.gpu, g.source, g.cost_cc, g.cost_usd]), [["RTX 4090 24GB", "community", 60, 0.6], ["A4000 16GB", "provider", 18, 0.18]]);
  const big = (await kit.call("unitary_best_gpu_for_budget", { budget_usd: 3, minutes: 60 })) as R;
  assert.equal(big.gpus[0].gpu, "H100 80GB");
  const llm = (await kit.call("unitary_best_gpu_for_budget", { budget_usd: 1, minutes: 60, template: "llm" })) as R;
  assert.deepEqual(llm.gpus.map((g: R) => g.gpu), ["A4000 16GB"]); // llm runs on provider machines only, and that 4090 costs $1.20
  const none = (await kit.call("unitary_best_gpu_for_budget", { budget_usd: 0.01, minutes: 60 })) as R;
  assert.equal(none.count, 0);
  assert.match(none.note, /nothing free fits/);
  assert.deepEqual(await kit.call("unitary_best_gpu_for_budget", { minutes: 60 }), { error: "budget_usd is required" });
});

test("quote, templates and models", async () => {
  const kit = createUnitaryTools({ fetch: fakeFetch });
  const q = (await kit.call("unitary_quote", { gpu: "h100", minutes: 30 })) as R;
  assert.equal(q.cost_cc, 150);
  assert.equal(q.cost_usd, 1.5);
  assert.deepEqual(((await kit.call("unitary_list_templates")) as R[])[1].models, [{ id: "Qwen/Qwen2.5-7B-Instruct", min_vram_gb: 16, needs_hf_token: false }]);
  assert.deepEqual(((await kit.call("unitary_list_ai_models")) as R[])[0], { id: "acme/small", name: "Small", context_window: 8000, usd_per_million_input_tokens: 1, usd_per_million_output_tokens: 3 });
});

test("bad arguments come back as an error the model can read, never as a throw", async () => {
  const kit = createUnitaryTools({ fetch: fakeFetch });
  assert.deepEqual(await kit.call("unitary_quote", { gpu: "4090" }), { error: "minutes is required" });
  assert.deepEqual(await kit.call("unitary_quote", { gpu: "4090", minutes: 1.5 }), { error: "minutes must be a whole number, 1 or more" });
  assert.deepEqual(await kit.call("unitary_quote", "{not json"), { error: "arguments are not valid JSON" });
  assert.deepEqual(await kit.call("unitary_quote", { minutes: 5, hours: 2 }), { error: "unknown argument: hours" });
  assert.match(((await kit.call("unitary_quote", { gpu: "b300", minutes: 5 })) as R).error, /no free GPU matches/);
  assert.deepEqual(await kit.call("nope"), { error: 'unknown tool "nope"' });
});

test("rent: picks the cheapest match, locks credits, waits, and counts the spend", async () => {
  const { client, calls } = fakeClient();
  const kit = createUnitaryTools({ unitary: client, fetch: fakeFetch, sshPublicKey: "ssh-ed25519 AAAA test" });
  const r = (await kit.call("unitary_rent_gpu", JSON.stringify({ gpu: "4090", minutes: 30 }))) as R;
  assert.deepEqual(r, { job_id: "1", gpu: "RTX 4090 24GB", minutes: 30, cost_cc: 30, cost_usd: 0.3, tx: "0xabc", status: "running", access: { ssh: "ssh root@10.0.0.1 -p 2201" } });
  const spec = calls.find((c) => c.fn === "rent")!.args[0] as R;
  assert.equal(spec.listingId, LISTINGS[1].listingId);
  assert.equal(spec.sshPublicKey, "ssh-ed25519 AAAA test");
  assert.equal(spec.autoRenew, false);
  assert.equal(kit.spentCC, 30);
  assert.equal(((await kit.call("unitary_balance")) as R).limit_left_cc, 970);
});

test("rent with a template follows the template's rules", async () => {
  const { client, calls } = fakeClient();
  const kit = createUnitaryTools({ unitary: client, fetch: fakeFetch, sshPublicKey: "ssh-ed25519 AAAA test" });
  const r = (await kit.call("unitary_rent_gpu", { gpu: "4090", minutes: 10, template: "llm", model: "Qwen/Qwen2.5-7B-Instruct" })) as R;
  assert.equal(r.cost_cc, 20); // community 4090 is cheaper, but the llm template runs on provider machines only
  const spec = calls.find((c) => c.fn === "rent")!.args[0] as R;
  assert.deepEqual([spec.template, spec.templateParams, spec.sshPublicKey], ["llm", { model: "Qwen/Qwen2.5-7B-Instruct" }, undefined]);
  assert.match(((await kit.call("unitary_rent_gpu", { minutes: 10, template: "jupyter", image: "x/y" })) as R).error, /leave them out/);
  assert.match(((await kit.call("unitary_rent_gpu", { minutes: 10, template: "nope" })) as R).error, /no template/);
  assert.match(((await kit.call("unitary_rent_gpu", { minutes: 10, model: "m" })) as R).error, /llm template/);
});

test("spending limit: total cap and per-rental minutes, and a failed rent is not counted", async () => {
  const { client, calls } = fakeClient();
  const kit = createUnitaryTools({ unitary: client, fetch: fakeFetch, maxSpendCC: 100, maxMinutes: 60 });
  assert.match(((await kit.call("unitary_rent_gpu", { gpu: "h100", minutes: 61 })) as R).error, /limit of 60 per rental/);
  assert.match(((await kit.call("unitary_rent_gpu", { gpu: "h100", minutes: 30 })) as R).error, /would lock 150 CC, and only 100 CC of this agent's 100 CC limit is left/);
  assert.equal(calls.filter((c) => c.fn === "rent").length, 0);
  assert.equal(((await kit.call("unitary_rent_gpu", { gpu: "h100", minutes: 12 })) as R).cost_cc, 60);
  assert.match(((await kit.call("unitary_rent_gpu", { gpu: "h100", minutes: 12 })) as R).error, /only 40 CC/);
  assert.equal(kit.spentCC, 60);

  const failing = fakeClient({ rentFails: true });
  const kit2 = createUnitaryTools({ unitary: failing.client, fetch: fakeFetch });
  assert.deepEqual(await kit2.call("unitary_rent_gpu", { gpu: "a4000", minutes: 10 }), { error: "openJob reverted" });
  assert.equal(kit2.spentCC, 0);
});

test("two rents at the same moment cannot both slip under the limit", async () => {
  const { client, calls } = fakeClient();
  const kit = createUnitaryTools({ unitary: client, fetch: fakeFetch, maxSpendCC: 100 });
  const both = (await Promise.all([kit.call("unitary_rent_gpu", { gpu: "h100", minutes: 12 }), kit.call("unitary_rent_gpu", { gpu: "h100", minutes: 12 })])) as R[];
  assert.equal(both.filter((r) => r.error).length, 1);
  assert.equal(calls.filter((c) => c.fn === "rent").length, 1);
});

test("approve: sees the price first and can refuse", async () => {
  const { client, calls } = fakeClient();
  const asked: SpendRequest[] = [];
  const kit = createUnitaryTools({ unitary: client, fetch: fakeFetch, approve: (r) => (asked.push(r), r.costCC <= 10) });
  assert.deepEqual(await kit.call("unitary_rent_gpu", { gpu: "h100", minutes: 10 }), { error: "the spend was not approved" });
  assert.equal(calls.filter((c) => c.fn === "rent").length, 0);
  assert.equal(kit.spentCC, 0);
  assert.equal(((await kit.call("unitary_rent_gpu", { gpu: "a4000", minutes: 10 })) as R).status, "running");
  assert.deepEqual(asked.map((r) => [r.action, r.gpu, r.minutes, r.costCC, r.costUsd]), [["rent", "H100 80GB", 10, 50, 0.5], ["rent", "A4000 16GB", 10, 3, 0.03]]);
});

test("a machine that is slow to start still reports the job id and that credits are locked", async () => {
  const { client } = fakeClient({ neverStarts: true });
  const kit = createUnitaryTools({ unitary: client, fetch: fakeFetch });
  const r = (await kit.call("unitary_rent_gpu", { gpu: "a4000", minutes: 10 })) as R;
  assert.equal(r.job_id, "1");
  assert.equal(r.status, "not_running_yet");
  assert.match(r.next, /refunded in full/);
  assert.equal(kit.spentCC, 3);
  const noWait = (await kit.call("unitary_rent_gpu", { gpu: "a4000", minutes: 10, wait: false })) as R;
  assert.equal(noWait.status, "starting");
});

test("host_agent, job status, extend, stop", async () => {
  const { client, calls } = fakeClient();
  const kit = createUnitaryTools({ unitary: client, fetch: fakeFetch, maxSpendCC: 2000 });
  const h = (await kit.call("unitary_host_agent", { image: "ghcr.io/me/bot:1", minutes: 1440, gpu: "a4000", env: { MODE: "prod" }, ports: ["8080"] })) as R;
  assert.equal(h.cost_cc, 432);
  const spec = calls.find((c) => c.fn === "rent")!.args[0] as R;
  assert.deepEqual([spec.kind, spec.image, spec.env, spec.ports, spec.autoRenew], ["agent", "ghcr.io/me/bot:1", { MODE: "prod" }, ["8080/http"], true]);
  assert.match(((await kit.call("unitary_host_agent", { image: "bad image!", minutes: 10 })) as R).error, /not a container image/);
  assert.match(((await kit.call("unitary_host_agent", { image: "a/b", minutes: 10, env: { lower: "x" } })) as R).error, /capitals/);

  const s = (await kit.call("unitary_job_status", { job_id: "1" })) as R;
  assert.deepEqual([s.status, s.kind, s.access.ssh], ["running", "agent", "ssh root@10.0.0.1 -p 2201"]);
  assert.deepEqual(await kit.call("unitary_job_status", { job_id: "x" }), { error: 'job_id is the job\'s number, for example "12"' });

  const e = (await kit.call("unitary_extend_job", { job_id: 1, minutes: 60 })) as R;
  assert.deepEqual(e, { job_id: "1", added_minutes: 60, cost_cc: 18, cost_usd: 0.18 });
  assert.equal(kit.spentCC, 450);

  assert.equal(((await kit.call("unitary_stop_job", { job_id: "1" })) as R).status, "stopping");
  assert.match(((await kit.call("unitary_extend_job", { job_id: "1", minutes: 5 })) as R).error, /is stopping, so it cannot be extended/);
  assert.deepEqual(await kit.call("unitary_list_jobs", { only_running: true }), []);
  assert.equal(((await kit.call("unitary_list_jobs")) as R[]).length, 1);
});

test("allow narrows the tools, and a typo in it is caught at once", () => {
  const { client } = fakeClient();
  const kit = createUnitaryTools({ unitary: client, allow: ["unitary_list_gpus", "unitary_stop_job"] });
  assert.deepEqual(names(kit), ["unitary_list_gpus", "unitary_stop_job"]);
  assert.throws(() => createUnitaryTools({ allow: ["unitary_rent"] }), /no such tool in allow: unitary_rent/);
});

test("adapters: OpenAI, Responses, Anthropic and AI SDK shapes", async () => {
  const { client } = fakeClient();
  const kit = createUnitaryTools({ unitary: client, fetch: fakeFetch });
  const o = toOpenAI(kit);
  assert.equal(o.length, 12);
  assert.deepEqual(Object.keys(o[0]), ["type", "function"]);
  assert.equal(o[6].function.name, "unitary_rent_gpu");
  assert.deepEqual(o[6].function.parameters.required, ["minutes"]);
  assert.deepEqual(Object.keys(toOpenAIResponses(kit)[0]), ["type", "name", "description", "parameters"]);
  assert.deepEqual(Object.keys(toAnthropic(kit)[0]), ["name", "description", "input_schema"]);
  for (const t of kit.tools) {
    assert.match(t.name, /^[a-zA-Z0-9_-]{1,64}$/);
    assert.equal(t.parameters.type, "object");
    assert.equal(t.parameters.additionalProperties, false);
    for (const r of t.parameters.required ?? []) assert.ok(r in t.parameters.properties, `${t.name}: ${r}`);
  }
  const ai = toAiSdk(kit, { tool: (d: R) => d, jsonSchema: (s: R) => ({ jsonSchema: s }) } as never) as R;
  assert.equal(ai.unitary_quote.inputSchema.jsonSchema.required[0], "minutes");
  assert.equal((await ai.unitary_quote.execute({ gpu: "h100", minutes: 2 })).cost_cc, 10);

  const toolMsgs = await runOpenAIToolCalls(kit, [{ id: "c1", function: { name: "unitary_quote", arguments: '{"gpu":"h100","minutes":2}' } }]);
  assert.deepEqual([toolMsgs[0].role, toolMsgs[0].tool_call_id, JSON.parse(toolMsgs[0].content).cost_cc], ["tool", "c1", 10]);
  const blocks = await runAnthropicToolUses(kit, [{ type: "text" }, { type: "tool_use", id: "t1", name: "unitary_quote", input: { gpu: "h100" } }]);
  assert.deepEqual(blocks, [{ type: "tool_result", tool_use_id: "t1", content: '{"error":"minutes is required"}', is_error: true }]);
});

test("runAgent: calls tools until the model answers", async () => {
  const { client, calls } = fakeClient();
  const kit = createUnitaryTools({ unitary: client, fetch: fakeFetch });
  const script = [
    { content: null, tool_calls: [{ id: "a", function: { name: "unitary_list_gpus", arguments: '{"search":"a4000"}' } }] },
    { content: null, tool_calls: [{ id: "b", function: { name: "unitary_rent_gpu", arguments: '{"gpu":"a4000","minutes":10}' } }] },
    { content: null, tool_calls: [{ id: "c", function: { name: "unitary_stop_job", arguments: '{"job_id":"1"}' } }] },
    { content: "Rented an A4000 for 10 minutes (job 1) and stopped it." },
  ];
  const seen: Array<{ n: number; tools: number }> = [];
  const chat: Chat = async (req) => {
    seen.push({ n: req.messages.length, tools: req.tools.length });
    return { choices: [{ message: { role: "assistant", ...script[seen.length - 1] } }] };
  };
  const log: string[] = [];
  const r = await runAgent({ kit, chat, model: "acme/small", prompt: "test a cheap GPU", onStep: (s) => log.push(s.tool) });
  assert.equal(r.finished, true);
  assert.equal(r.text, "Rented an A4000 for 10 minutes (job 1) and stopped it.");
  assert.deepEqual(log, ["unitary_list_gpus", "unitary_rent_gpu", "unitary_stop_job"]);
  assert.deepEqual(seen.map((s) => s.n), [2, 4, 6, 8]);
  assert.equal(seen[0].tools, 12);
  assert.deepEqual(calls.filter((c) => c.fn === "rent" || c.fn === "stop").map((c) => c.fn), ["rent", "stop"]);
  assert.equal((r.steps[1].result as R).job_id, "1");
  assert.deepEqual(r.messages.map((m) => m.role), ["system", "user", "assistant", "tool", "assistant", "tool", "assistant", "tool", "assistant"]);
});

test("runAgent: stops at maxSteps and leaves a valid conversation", async () => {
  const kit = createUnitaryTools({ fetch: fakeFetch });
  let n = 0;
  const chat: Chat = async () => ({ choices: [{ message: { role: "assistant", content: null, tool_calls: [{ id: `c${++n}`, function: { name: "unitary_list_gpus", arguments: "{}" } }] } }] });
  const r = await runAgent({ kit, chat, model: "m", prompt: "loop", maxSteps: 2 });
  assert.equal(r.finished, false);
  assert.equal(r.steps.length, 2);
  const last = r.messages.at(-1)!;
  assert.deepEqual([last.role, last.tool_call_id], ["tool", "c3"]);
  assert.match(String(last.content), /step limit reached/);
});

test("spending limit: a rental that never started and was refunded gives its room back, once", async () => {
  const { client, jobs } = fakeClient({ neverStarts: true });
  const kit = createUnitaryTools({ unitary: client, fetch: fakeFetch, maxSpendCC: 100, maxMinutes: 60 });
  const first = (await kit.call("unitary_rent_gpu", { gpu: "h100", minutes: 12 })) as R;
  assert.equal(first.status, "not_running_yet");
  assert.equal(kit.spentCC, 60, "locked credits count while the rental may still start");
  // The platform cancels it and refunds everything.
  jobs.get(first.job_id)!.status = "cancelled";
  const seen = (await kit.call("unitary_job_status", { job_id: first.job_id })) as R;
  assert.equal(seen.limit_left_cc, 100);
  assert.equal(kit.spentCC, 0);
  await kit.call("unitary_job_status", { job_id: first.job_id });
  assert.equal(kit.spentCC, 0, "given back only once");

  // Cancelled before the wait even ended: the rent call itself reports it and gives the room back.
  client.waitUntilRunning = async (id) => {
    jobs.get(id)!.status = "cancelled";
    throw new Error(`job ${id} did not start in time`);
  };
  const second = (await kit.call("unitary_rent_gpu", { gpu: "h100", minutes: 12 })) as R;
  assert.deepEqual([second.status, second.limit_left_cc, kit.spentCC], ["cancelled", 100, 0]);
  // A rental that ran and was stopped keeps counting: only a full refund gives room back.
  client.waitUntilRunning = async () => ({ ssh: "x" });
  const third = (await kit.call("unitary_rent_gpu", { gpu: "h100", minutes: 12 })) as R;
  jobs.get(third.job_id)!.status = "closed";
  await kit.call("unitary_job_status", { job_id: third.job_id });
  assert.equal(kit.spentCC, 60);
});

test("a machine that cannot start: the next GPU with the same memory is tried, each one approved and counted on its own", async () => {
  const { client, jobs, calls } = fakeClient();
  const asked: string[] = [];
  let failFirst = 1;
  client.waitUntilRunning = async (id) => {
    if (failFirst-- > 0) {
      jobs.get(id)!.status = "cancelled";
      throw new Error(`job ${id} is cancelled`);
    }
    return { ssh: "ssh root@10.0.0.1 -p 2201" };
  };
  const kit = createUnitaryTools({ unitary: client, fetch: fakeFetch, maxSpendCC: 1000, approve: (r) => (asked.push(String(r.gpu)), true) });
  const free = ((await kit.call("unitary_list_gpus", { min_vram_gb: 24 })) as R).gpus as R[];
  const r = (await kit.call("unitary_rent_gpu", { listing_id: free[0].listing_id, minutes: 10 })) as R;
  assert.equal(r.status, "running");
  assert.equal(r.tried_first.length, 1);
  assert.equal(r.tried_first[0].gpu, free[0].gpu);
  assert.equal(asked.length, 2, "the second GPU was approved separately");
  assert.equal(kit.spentCC, r.cost_cc, "only the rental that runs counts against the limit");
  const rented = calls.filter((c) => c.fn === "rent").map((c) => (c.args[0] as R).listingId);
  assert.equal(new Set(rented).size, 2);

  // Turned off: one try, and the model is told to pick another.
  failFirst = 1;
  const once = (await kit.call("unitary_rent_gpu", { listing_id: free[0].listing_id, minutes: 10, retry_other_gpus: false })) as R;
  assert.deepEqual([once.status, once.tried_first], ["cancelled", undefined]);

  // The user says no to the second GPU: the answer says so, and nothing else is rented.
  failFirst = 1;
  let n = 0;
  const picky = createUnitaryTools({ unitary: client, fetch: fakeFetch, maxSpendCC: 1000, approve: () => ++n === 1 });
  const no = (await picky.call("unitary_rent_gpu", { listing_id: free[0].listing_id, minutes: 10 })) as R;
  assert.equal(no.status, "cancelled");
  assert.match(no.retry_stopped, /was not rented/);
  assert.equal(picky.spentCC, 0);
});

