/**
 * End-to-end test against a local Hardhat chain with the contracts deployed:
 *   (contracts) npx hardhat node  +  npm run deploy:local
 *   (backend)   npm run e2e
 * Runs the real API + workers in-process with the mock provider and 1-second "minutes".
 */
import assert from "node:assert/strict";
import { createServer } from "node:http";
import {
  createPublicClient,
  createWalletClient,
  defineChain,
  encodeFunctionData,
  formatUnits,
  http,
  keccak256,
  parseAbi,
  parseUnits,
  toHex,
  type Address,
} from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { startApp } from "../src/app.ts";
import { ABI } from "../src/chain.ts";
import { connectKey } from "../src/services/byok.ts";
import { Unitary } from "../../sdk/src/index.ts";

const USER_KEY = "0x8b3a350cf5c34c9194ca85829a2df0ec3153be0318b5e2d3348e872092edffba"; // hardhat #5
const SUPPLIER_KEY = "0x92db14e403b83dfe3df233f83dfa3a0d7096f21ca9b0d6d6b8d88b2b4ec1564e"; // hardhat #6
const CC = (n: number) => parseUnits(String(n), 18);

// The dev chain under test. Everything here (snapshot, wallets, backend) must talk to the same one.
const RPC_URL = process.env.RPC_URL ?? "http://127.0.0.1:8545";
// Snapshot the dev chain so every run starts from the fresh deploy and leaves it clean.
const rpc = (method: string, params: unknown[] = []) =>
  fetch(RPC_URL, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) })
    .then((r) => r.json() as Promise<{ result: unknown }>)
    .then((r) => r.result);
// Fake AI gateway (same wire format as the real one): model catalog, chat completions, cost lookup, balance.
const gatewaySeen: Array<Record<string, unknown>> = [];
const gateway = createServer((req, res) => {
  const json = (status: number, body: unknown) => res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
  const url = new URL(req.url!, "http://x");
  if (url.pathname === "/v1/models") {
    return json(200, {
      data: [
        { id: "anthropic/claude-fable-5.2", name: "Claude Fable 5.2", type: "language", context_window: 1_000_000, max_tokens: 64_000, pricing: { input: "0.000008", output: "0.00004" } },
        { id: "spacexai/grok-4.7", name: "Grok 4.7", type: "language", context_window: 500_000, max_tokens: 30_000, pricing: { input: "0.000002", output: "0.000006" } },
        { id: "openai/gpt-6-luna", name: "No price, must not be listed", type: "language", pricing: {} },
      ],
    });
  }
  if (req.headers.authorization !== `Bearer ${process.env.AI_GATEWAY_API_KEY}`) return json(401, { error: { message: "bad key" } });
  if (url.pathname === "/v1/credits") return json(200, { balance: "42.00", total_used: "1.00", token_pass: null });
  if (url.pathname === "/v1/generation") return json(200, { data: { id: url.searchParams.get("id"), total_cost: 0.05 } }); // $0.05 -> 6 CC with margin
  if (url.pathname === "/v1/chat/completions" && req.method === "POST") {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const body = JSON.parse(raw) as Record<string, unknown>;
      gatewaySeen.push(body);
      // Agent automation: the planner call, then the agent's own tool-using calls.
      type Msg = { role: string; content: string | null };
      const msgs = (body.messages ?? []) as Msg[];
      const sys = msgs[0]?.role === "system" ? String(msgs[0].content) : "";
      const answer = (message: Record<string, unknown>) =>
        json(200, { id: "chatcmpl-auto", object: "chat.completion", model: body.model, choices: [{ index: 0, message: { role: "assistant", ...message }, finish_reason: "stop" }], usage: { prompt_tokens: 1000, completion_tokens: 500, total_tokens: 1500 } });
      if (sys.startsWith("You set up automations")) {
        const ask = String(msgs[1]?.content);
        if (/email/i.test(ask)) return answer({ content: JSON.stringify({ ok: false, reason: "The agent cannot send email." }) });
        const schedule = /FASTCASE/.test(ask) ? { kind: "interval", everyMinutes: 1 } : /QUIETCASE|RENTCASE|EXTENDCASE|BUYCASE|AGENTCASE|AGENTMORE/.test(ask) ? { kind: "now" } : /every morning/i.test(ask) ? { kind: "daily", times: ["09:00"], weekdays: [1, 2, 3, 4, 5] } : { kind: "interval", everyMinutes: 60 };
        return answer({ content: "```json\n" + JSON.stringify({ ok: true, name: "GPU watch", summary: "Checks GPU prices on a schedule.", task: `Do this: ${ask}`, schedule, stopMachines: /stop/i.test(ask), rentMachines: /AGENTCASE|AGENTMORE/.test(ask), webhook: null }) + "\n```" });
      }
      if (sys.startsWith("You are an automation agent")) {
        const results = msgs.filter((m) => m.role === "tool").map((m) => String(m.content));
        const call = (name: string, args: unknown, i = 0) => ({ id: `call_${results.length}_${i}`, type: "function", function: { name, arguments: JSON.stringify(args) } });
        if (/QUIETCASE/.test(String(msgs[1]?.content))) return answer({ content: "NOTHING_TO_REPORT" });
        const task = String(msgs[1]?.content);
        if (/RENTCASE/.test(task)) {
          if (!results.length) return answer({ content: null, tool_calls: [call("gpu_prices", {})] });
          if (results.length === 1) return answer({ content: null, tool_calls: [call("prepare_rental", { gpu: /H100[^:]*?(?= \d+ GB)/.exec(results[0]!)![0], minutes: 45, template: "jupyter", reason: "Fastest GPU for the training run." })] });
          return answer({ content: "I prepared an H100 for 45 minutes. It is waiting for your signature." });
        }
        if (/AGENTCASE/.test(task)) {
          if (!results.length) return answer({ content: null, tool_calls: [call("my_account", {})] });
          if (results.length === 1) return answer({ content: null, tool_calls: [call("prepare_rental", { gpu: "RTX 4090 24GB", minutes: 40, template: "jupyter", reason: "As asked." })] });
          return answer({ content: `LIMIT[${/Agent spending limit: ([\d.]+) CC/.exec(results[0]!)?.[1]}] ${results[1]!.slice(0, 60)}` });
        }
        if (/AGENTMORE/.test(task)) {
          if (!results.length) return answer({ content: null, tool_calls: [call("my_account", {})] });
          const id = [...results[0]!.matchAll(/job (\d+):/g)].pop()?.[1] ?? "0";
          if (results.length === 1) return answer({ content: null, tool_calls: [call("prepare_extension", { jobId: id, minutes: 15, reason: "A little more." })] });
          return answer({ content: results[1]!.slice(0, 60) });
        }
        if (/BUYCASE/.test(task)) {
          if (!results.length) return answer({ content: null, tool_calls: [call("my_account", {})] });
          if (results.length === 1) return answer({ content: null, tool_calls: [call("prepare_purchase", { credits: 2500, payWith: "TSLA", reason: "Enough for the week." }), call("prepare_purchase", { credits: 400, payWith: "DOGE", reason: "x" }, 1), call("prepare_purchase", { credits: 4000000, payWith: "NVDA", reason: "x" }, 2)] });
          return answer({ content: "2500 CC with TSLA is ready for your signature." });
        }
        if (/EXTENDCASE/.test(task)) {
          if (!results.length) return answer({ content: null, tool_calls: [call("my_account", {})] });
          const id = /job (\d+):/.exec(results[0]!)?.[1] ?? "0";
          if (results.length === 1) return answer({ content: null, tool_calls: [call("prepare_extension", { jobId: id, minutes: 20, reason: "It is about to run out." }), call("prepare_rental", { gpu: "No Such GPU", minutes: 10, reason: "x" }, 1)] });
          return answer({ content: "20 more minutes are ready for your signature." });
        }
        if (!results.length) {
          return answer({ content: null, tool_calls: [call("gpu_prices", {}, 0), call("my_account", {}, 1), call("fetch_url", { url: "http://127.0.0.1/v1/admin/overview" }, 2), call("remember", { note: "cheapest=seen" }, 3)] });
        }
        const job = /job (\d+):/.exec(results.find((r) => r.includes("Credits in the wallet")) ?? "")?.[1];
        const canStop = ((body.tools ?? []) as Array<{ function: { name: string } }>).some((t) => t.function.name === "stop_machine");
        if (job && canStop && !results.some((r) => r.includes("is stopping"))) return answer({ content: null, tool_calls: [call("stop_machine", { jobId: job })] });
        return answer({ content: `Cheapest GPU right now: ${results[0]!.split("\n")[0]}` });
      }
      if (!body.stream) {
        // Like the real gateway, the answer carries its own bookkeeping (routing, our cost). None of it may reach the caller.
        const meta = { gateway: { routing: { finalProvider: "secret-provider" }, cost: "0.0123" } };
        return json(200, { id: "chatcmpl-e2e", object: "chat.completion", model: body.model, generationId: "gen_secret", choices: [{ index: 0, message: { role: "assistant", content: "hello from the model", provider_metadata: meta }, finish_reason: "stop" }], usage: { prompt_tokens: 1000, completion_tokens: 500, total_tokens: 1500, cost: 0.0123, market_cost: 0.0123, is_byok: false } });
      }
      res.writeHead(200, { "content-type": "text/event-stream" });
      const chunk = (o: unknown) => res.write(`data: ${JSON.stringify(o)}\n\n`);
      res.write(": heartbeat\n\n");
      chunk({ id: "gen_e2e1", object: "chat.completion.chunk", choices: [{ index: 0, delta: { role: "assistant", content: "hel" } }] });
      chunk({ id: "gen_e2e1", object: "chat.completion.chunk", choices: [{ index: 0, delta: { content: "lo" }, finish_reason: "stop" }] });
      chunk({ id: "gen_e2e1", object: "chat.completion.chunk", model: "spacexai/grok-4.7", choices: [{ index: 0, delta: { provider_metadata: { gateway: { cost: "0.0123", routing: { finalProvider: "secret-provider" } } } } }], usage: { prompt_tokens: 10, completion_tokens: 2, cost: 0.0123, gateway_cost: 0.0123 } });
      res.end("data: [DONE]\n\n");
    });
    return;
  }
  json(404, { error: { message: "not found" } });
});
await new Promise<void>((r) => gateway.listen(Number(new URL(process.env.AI_GATEWAY_URL!).port), "127.0.0.1", r));

const snapshot = await rpc("evm_snapshot");
const app = await startApp();
const base = app.url.replace("0.0.0.0", "127.0.0.1");
const { deployment } = app.ctx.chain;
const C = deployment.contracts;
const chain = defineChain({
  id: deployment.chainId,
  name: "local",
  nativeCurrency: { name: "ETH", symbol: "ETH", decimals: 18 },
  rpcUrls: { default: { http: [RPC_URL] } },
});
const pub = createPublicClient({ chain, transport: http() });
const wallet = (k: `0x${string}`) => createWalletClient({ chain, transport: http(), account: privateKeyToAccount(k) });
const user = wallet(USER_KEY);
const supplier = wallet(SUPPLIER_KEY);
const U = user.account.address.toLowerCase() as Address;

let passed = 0;
const step = async (name: string, fn: () => Promise<void>) => {
  const t = Date.now();
  await fn();
  passed++;
  console.log(`  ✔ ${name} (${Date.now() - t} ms)`);
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until<T>(what: string, fn: () => Promise<T | undefined | false>, timeoutMs = 30_000): Promise<T> {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    const v = await fn();
    if (v) return v;
    await sleep(200);
  }
  throw new Error(`timed out waiting for: ${what}`);
}
async function send(w: ReturnType<typeof wallet>, address: Address, abi: readonly unknown[], functionName: string, args: unknown[]) {
  const hash = await w.writeContract({ address, abi: abi as never, functionName, args: args as never, chain, account: w.account });
  const r = await pub.waitForTransactionReceipt({ hash });
  assert.equal(r.status, "success", `${functionName} reverted`);
  return r;
}
async function api<T = Record<string, unknown>>(path: string, opts: { method?: string; body?: unknown; token?: string } = {}): Promise<{ status: number; body: T }> {
  const res = await fetch(base + path, {
    method: opts.method ?? (opts.body ? "POST" : "GET"),
    headers: { ...(opts.body ? { "content-type": "application/json" } : {}), ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  return { status: res.status, body: (await res.json()) as T };
}
const ccOf = async (a: Address) => (await pub.readContract({ address: C.ComputeCredit, abi: ABI.ComputeCredit, functionName: "balanceOf", args: [a] })) as bigint;
const bonusOf = async (a: Address) => (await pub.readContract({ address: C.BonusLedger, abi: ABI.BonusLedger, functionName: "available", args: [a] })) as bigint;

console.log(`\nUnitary e2e against chain ${deployment.chainId}, API ${base}\n`);
let token = "";
let gpuListing = "";
let keyId = "";

try {
  await step("listing sync pushes provider prices onchain", async () => {
    const listings = await until("listings", async () => {
      const r = await api<Array<{ listingId: string; gpu: string; ccPerHour: string }>>("/v1/listings");
      return r.body.length >= 4 && r.body;
    });
    const h100 = listings.find((l) => l.gpu.startsWith("H100"))!;
    assert.equal(h100.ccPerHour, "300"); // $2.50/h + 20% = $3.00/h = 300 CC
    gpuListing = h100.listingId;
  });

  await step("wallet sign-in", async () => {
    const n = await api<{ nonce: string; message: string }>("/v1/auth/nonce", { body: { address: user.account.address } });
    const signature = await user.signMessage({ account: user.account, message: n.body.message });
    const v = await api<{ token: string }>("/v1/auth/verify", { body: { nonce: n.body.nonce, signature } });
    assert.equal(v.status, 200);
    token = v.body.token;
    const replay = await api("/v1/auth/verify", { body: { nonce: n.body.nonce, signature } });
    assert.equal(replay.status, 401, "nonce must be single-use");
  });

  await step("API key connect: bonus waits for first $10 purchase", async () => {
    const fakeValidator = async () => "valid" as const;
    const r = await connectKey(app.ctx, U, "openai", "sk-test-e2e-0000000000000000abcd", fakeValidator);
    assert.equal(r.status, "valid");
    assert.equal(r.bonus?.status, "pending_purchase");
    keyId = r.id!;
    const again = await connectKey(app.ctx, U, "openai", "sk-test-e2e-0000000000000000abcd", fakeValidator);
    assert.equal(again.bonus?.status, "already_claimed");
    const keys = await api<Array<{ last4: string }>>("/v1/keys", { token });
    assert.equal(keys.body[0].last4, "abcd");
    assert.ok(!JSON.stringify(keys.body).includes("sk-test"), "API must never return the key");
  });

  await step("buy 5,000 CC with $50 USDG; pending bonus is released", async () => {
    await send(user, C.USDG, ABI.ERC20, "mint", [user.account.address, parseUnits("1000", 6)]);
    await send(user, C.USDG, ABI.ERC20, "approve", [C.CreditVault, parseUnits("50", 6)]);
    await send(user, C.CreditVault, ABI.CreditVault, "buyWithUSDG", [parseUnits("50", 6)]);
    assert.equal(await ccOf(user.account.address), CC(5000));
    await until("bonus granted", async () => (await bonusOf(user.account.address)) === CC(500));
  });

  let ccBase = 0n;
  type Quote = {
    credits: string; minCredits: string; pricePerToken: string; usdValue: string; spend: Array<{ label: string; hours: number }>;
    tx: { to: Address; abi: "PaymentRouter" | "CreditVault"; functionName: string; args: string[]; value: string; approve?: { token: Address; spender: Address; amount: string } };
  };
  const deposit = async (token: string, amount: string) => {
    const q = await api<Quote>("/v1/payments/quote", { body: { token, amount, recipient: user.account.address } });
    assert.equal(q.status, 200, JSON.stringify(q.body));
    const t = q.body.tx;
    if (t.approve) await send(user, t.approve.token, ABI.ERC20, "approve", [t.approve.spender, BigInt(t.approve.amount)]);
    const args = t.args.map((a) => (/^\d+$/.test(a) ? BigInt(a) : a));
    const hash = await user.writeContract({ address: t.to, abi: ABI[t.abi] as never, functionName: t.functionName, args: args as never, value: BigInt(t.value), chain, account: user.account });
    assert.equal((await pub.waitForTransactionReceipt({ hash })).status, "success");
    return q.body;
  };

  await step("Review + deposit 2 TSLA: credits match the reviewed price exactly", async () => {
    await send(user, C.MockTSLA, ABI.ERC20, "mint", [user.account.address, CC(2)]);
    const before = await ccOf(user.account.address);
    const q = await deposit("TSLA", "2");
    const got = (await ccOf(user.account.address)) - before;
    assert.equal(formatUnits(got, 18), q.credits, "credited amount must equal the Review quote");
    assert.ok(Number(q.credits) >= Number(q.minCredits));
    assert.ok(q.spend.length > 0 && q.spend[0].hours > 0);
    console.log(`      2 TSLA @ $${q.pricePerToken} = $${q.usdValue} -> ${q.credits} CC (${q.spend.map((x) => `${x.label} ${x.hours}h`).join(", ")})`);
  });

  await step("Review + deposit ETH and every stock token", async () => {
    for (const sym of ["AMZN", "MSFT", "NVDA", "ANT", "GOOGL", "META", "INTC"]) {
      await send(user, C[`Mock${sym}`], ABI.ERC20, "mint", [user.account.address, CC(1)]);
      const before = await ccOf(user.account.address);
      const q = await deposit(sym, "1");
      assert.equal(formatUnits((await ccOf(user.account.address)) - before, 18), q.credits, sym);
    }
    const before = await ccOf(user.account.address);
    const q = await deposit("ETH", "0.05");
    assert.equal(formatUnits((await ccOf(user.account.address)) - before, 18), q.credits, "ETH");
    const bad = await api("/v1/payments/quote", { body: { token: "DOGE", amount: "1", recipient: user.account.address } });
    assert.equal(bad.status, 400);
    ccBase = await ccOf(user.account.address);
  });

  let jobId = "";
  await step("rent H100: spec -> openJob -> provisioned -> running -> access", async () => {
    const spec = await api<{ specRef: string }>("/v1/specs", { token, body: { kind: "gpu", listingId: gpuListing, byokKeyId: keyId, sshPublicKey: "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIE2e e2e" } });
    assert.equal(spec.status, 200, JSON.stringify(spec.body));
    await send(user, C.ComputeCredit, ABI.ComputeCredit, "approve", [C.JobEscrow, CC(100000)]);
    const r = await send(user, C.JobEscrow, ABI.JobEscrow, "openJob", [gpuListing, 200n, spec.body.specRef]);
    assert.ok(r.logs.length > 0);
    // 200 min * 5 CC = 1000 CC: 500 from bonus, 500 from credits
    assert.equal(await ccOf(user.account.address), ccBase - CC(500));
    const job = await until("job running", async () => {
      const j = await api<Array<{ jobId: string; status: string }>>("/v1/jobs", { token });
      return j.body.find((x) => x.status === "running");
    });
    jobId = job.jobId;
    const access = await api<{ ssh?: string }>(`/v1/jobs/${jobId}/access`, { token });
    assert.ok(access.body.ssh?.startsWith("ssh "));
    // The public "who is renting" list shows it as running, with the wallet and the GPU but no access details.
    const live = await api<Array<Record<string, unknown>>>("/v1/rentals");
    const mine = live.body.find((x) => x.jobId === jobId);
    assert.ok(mine, "running job missing from /v1/rentals");
    assert.equal(mine.status, "running");
    assert.equal(String(mine.wallet).toLowerCase(), user.account.address.toLowerCase());
    assert.ok(mine.gpu && !("access" in mine) && !("ssh" in mine));
  });

  await step("per-minute metering + periodic onchain settlement (bonus burns first)", async () => {
    await until("settled >= 3 minutes onchain", async () => {
      const j = (await pub.readContract({ address: C.JobEscrow, abi: ABI.JobEscrow, functionName: "getJob", args: [BigInt(jobId)] })) as { settledMinutes: bigint; bonusUsed: bigint };
      return j.settledMinutes >= 3n && j;
    }, 20_000);
  });

  await step("stop -> machine stopped -> final settle -> receipt -> refund", async () => {
    const s = await api(`/v1/jobs/${jobId}/stop`, { token, method: "POST", body: {} });
    assert.equal(s.status, 200);
    const job = await until("job closed", async () => {
      const j = await api<{ status: string; settledMinutes: number; closedTx: string | null; bonusUsed: string }>(`/v1/jobs/${jobId}`, { token });
      return j.body.status === "closed" && !!j.body.closedTx ? j.body : undefined;
    });
    const used = job.settledMinutes;
    assert.ok(used >= 3 && used < 200);
    // All usage was covered by bonus (500 bonus > used*5), so credits come back in full.
    assert.equal(await ccOf(user.account.address), ccBase);
    assert.equal(await bonusOf(user.account.address), CC(500) - CC(5 * used));
    const receipts = await api<Array<{ jobId: string }>>("/v1/receipts");
    assert.ok(receipts.body.some((r) => r.jobId === jobId));
    const rentals = await api<Array<{ jobId: string; status: string; endedAt: string | null }>>("/v1/rentals");
    const ended = rentals.body.find((x) => x.jobId === jobId);
    assert.ok(ended?.status === "ended" && !!ended.endedAt, "closed job should show as ended in /v1/rentals");
  });

  await step("failed start -> cancelled onchain, nothing charged", async () => {
    const before = await ccOf(user.account.address);
    const bBefore = await bonusOf(user.account.address);
    const spec = await api<{ specRef: string }>("/v1/specs", { token, body: { kind: "gpu", listingId: gpuListing, image: "acme/will-fail:latest" } });
    await send(user, C.JobEscrow, ABI.JobEscrow, "openJob", [gpuListing, 30n, spec.body.specRef]);
    await until("job cancelled", async () => {
      const j = await api<Array<{ status: string; lastError: string | null }>>("/v1/jobs", { token });
      return j.body[0].status === "cancelled" && j.body[0];
    });
    assert.equal(await ccOf(user.account.address), before);
    assert.equal(await bonusOf(user.account.address), bBefore);
  });

  await step("escrow runs out -> job stops itself at exactly the paid minutes", async () => {
    const spec = await api<{ specRef: string }>("/v1/specs", { token, body: { kind: "agent", listingId: gpuListing } });
    await send(user, C.JobEscrow, ABI.JobEscrow, "openJob", [gpuListing, 3n, spec.body.specRef]);
    const j = await until("auto-closed", async () => {
      const r = await api<Array<{ status: string; settledMinutes: number; kind: string }>>("/v1/jobs", { token });
      return r.body[0].status === "closed" && r.body[0];
    }, 30_000);
    assert.equal(j.settledMinutes, 3);
    assert.equal(j.kind, "agent");
  });

  await step("community GPU: register -> enroll -> benchmark -> listed onchain", async () => {
    const reg = await send(supplier, C.SupplierRegistry, ABI.SupplierRegistry, "registerNode", [keccak256(toHex("RTX 4090 24GB"))]);
    assert.ok(reg);
    const sn = await api<{ nonce: string; message: string }>("/v1/auth/nonce", { body: { address: supplier.account.address } });
    const sig = await supplier.signMessage({ account: supplier.account, message: sn.body.message });
    const st = (await api<{ token: string }>("/v1/auth/verify", { body: { nonce: sn.body.nonce, signature: sig } })).body.token;
    await until("node indexed", async () => (await app.ctx.db.one("SELECT 1 AS x FROM nodes WHERE node_id = 1")) !== undefined);
    const en = await api<{ nodeToken: string }>("/v1/nodes/enroll", { token: st, body: { nodeId: "1" } });
    assert.equal(en.status, 200);
    const nodeToken = en.body.nodeToken;
    const userTry = await api("/v1/nodes/enroll", { token, body: { nodeId: "1" } });
    assert.equal(userTry.status, 403, "only the onchain owner can enroll a node");

    await api("/v1/node/heartbeat", { token: nodeToken, body: { gpuModel: "NVIDIA GeForce RTX 4090", vramGb: 24, agentVersion: "0.1.0" } });
    const bad = await api<{ ok: boolean }>("/v1/node/benchmark", { token: nodeToken, body: { gpuModel: "NVIDIA GeForce RTX 4090", vramGb: 24, tflops: 20 } });
    assert.equal(bad.body.ok, false, "a too-slow benchmark must not activate the node");
    const good = await api<{ ok: boolean; activated: boolean }>("/v1/node/benchmark", { token: nodeToken, body: { gpuModel: "NVIDIA GeForce RTX 4090", vramGb: 24, tflops: 160 } });
    assert.equal(good.body.activated, true);
    const listing = await until("community listing", async () => {
      const r = await api<Array<{ source: string; listingId: string; ccPerHour: string }>>("/v1/listings");
      return r.body.find((l) => l.source === "community");
    });
    assert.equal(listing.ccPerHour, "40");

    // Renter opens a job on the community GPU
    const spec = await api<{ specRef: string }>("/v1/specs", { token, body: { kind: "gpu", listingId: listing.listingId } });
    await send(user, C.JobEscrow, ABI.JobEscrow, "openJob", [listing.listingId, 60n, spec.body.specRef]);

    // Node agent: pick up the assignment, report running with access details
    const asg = await until("assignment", async () => {
      const r = await api<Array<{ id: string; kind: string }>>("/v1/node/assignments", { token: nodeToken });
      return r.body.find((a) => a.kind === "job");
    });
    const hb = setInterval(() => void api("/v1/node/heartbeat", { token: nodeToken, body: { gpuModel: "NVIDIA GeForce RTX 4090", vramGb: 24, agentVersion: "0.1.0" } }), 500);
    await api(`/v1/node/assignments/${asg.id}`, { token: nodeToken, body: { state: "running", access: { ssh: "ssh root@203.0.113.7 -p 40022" } } });
    const cj = await until("community job running", async () => {
      const r = await api<Array<{ jobId: string; status: string }>>("/v1/jobs", { token });
      return r.body[0].status === "running" && r.body[0];
    });
    await sleep(3500);
    await api(`/v1/jobs/${cj.jobId}/stop`, { token, method: "POST", body: {} });
    await until("community job closed", async () => (await api<{ status: string }>(`/v1/jobs/${cj.jobId}`, { token })).body.status === "closed");
    const stop = await until("stop assignment", async () => {
      const r = await api<Array<{ kind: string }>>("/v1/node/assignments", { token: nodeToken });
      return r.body.find((a) => a.kind === "stop");
    });
    assert.ok(stop);
    clearInterval(hb);

    // Supplier earned 80% of the job cost, claims as CC with +10%
    const unclaimed = (await pub.readContract({ address: C.PayoutVault, abi: ABI.PayoutVault, functionName: "unclaimed", args: [supplier.account.address] })) as bigint;
    assert.ok(unclaimed > 0n);
    await send(supplier, C.PayoutVault, ABI.PayoutVault, "claimCC", []);
    assert.equal(await ccOf(supplier.account.address), unclaimed + unclaimed / 10n);
    console.log(`      supplier earned ${formatUnits(unclaimed, 18)} CC, claimed ${formatUnits(await ccOf(supplier.account.address), 18)} CC`);

    // The app shows the payout terms from the chain, not hardcoded numbers
    const conf = await api<{ economics: { supplierShareBps: number; ccPayoutBonusBps: number; usdgHoldSeconds: number } }>("/v1/config");
    assert.deepEqual(conf.body.economics, { supplierShareBps: 8000, ccPayoutBonusBps: 1000, usdgHoldSeconds: 7 * 86_400 });

    // Owner pauses the node: it leaves the Rent list, and a heartbeat must not bring it back until it is resumed
    const beat = () => api("/v1/node/heartbeat", { token: nodeToken, body: { gpuModel: "NVIDIA GeForce RTX 4090", vramGb: 24, agentVersion: "0.1.0" } });
    const listed = async () => (await api<Array<{ source: string; available: boolean }>>("/v1/listings")).body.find((l) => l.source === "community")?.available;
    await send(supplier, C.SupplierRegistry, ABI.SupplierRegistry, "setPausedByOwner", [1n, true]);
    await until("paused node hidden", async () => (await listed()) === false);
    await beat();
    assert.equal(await listed(), false, "a paused node must stay hidden while it heartbeats");
    await send(supplier, C.SupplierRegistry, ABI.SupplierRegistry, "setPausedByOwner", [1n, false]);
    await until("resumed node listed again", async () => {
      await beat();
      return (await listed()) === true;
    });
  });

  await step("transfer credits to another wallet; they can spend them", async () => {
    await send(user, C.ComputeCredit, ABI.ComputeCredit, "transfer", [supplier.account.address, CC(100)]);
    assert.ok((await ccOf(supplier.account.address)) >= CC(100));
  });

  await step("SDK: sign in -> rent -> running -> stop -> refunded", async () => {
    const u = new Unitary({ api: base, wallet: user as never, publicClient: pub as never });
    await u.signIn();
    const gpus = await u.listings();
    const l40 = gpus.find((g) => g.gpu.startsWith("L40S"))!;
    const before = await ccOf(user.account.address);
    const { jobId } = await u.rent({ listingId: l40.listingId, minutes: 30, kind: "agent", image: "unitary/agent:latest" });
    const access = await u.waitUntilRunning(jobId, 30_000);
    assert.ok(access.urls || access.ssh);
    await sleep(1500);
    await u.stop(jobId);
    const j = await until("sdk job closed", async () => {
      const r = await u.job(jobId);
      return r.status === "closed" && r;
    });
    const spent = before - (await ccOf(user.account.address)) + 0n;
    assert.ok(j.settledMinutes >= 1 && spent >= 0n);
  });

  await step("one-click templates: listed -> LLM rented by id -> key and model come back with access -> bad fits refused", async () => {
    const u = new Unitary({ api: base, wallet: user as never, publicClient: pub as never });
    await u.signIn();
    const tpls = await u.templates();
    assert.deepEqual(tpls.map((x) => x.id), ["jupyter", "comfyui", "llm"]);
    const gpus = await u.listings();
    const l40 = gpus.find((g) => g.gpu.startsWith("L40S"))!;
    const small = gpus.find((g) => g.gpu.startsWith("RTX 4090"))!;
    // Refused before any credits are locked: a model too big for the card, and an image on top of a template.
    await assert.rejects(u.rent({ listingId: small.listingId, minutes: 30, template: "llm", templateParams: { model: "deepseek-ai/DeepSeek-R1-Distill-Qwen-14B" } }), /at least 48 GB/);
    await assert.rejects(u.rent({ listingId: l40.listingId, minutes: 30, template: "jupyter", image: "x/y:z" }), /sets the image and ports itself/);
    const { jobId } = await u.rent({ listingId: l40.listingId, minutes: 30, template: "llm", templateParams: { model: "Qwen/Qwen2.5-7B-Instruct" } });
    const access = await u.waitUntilRunning(jobId, 30_000);
    assert.equal(access.template?.id, "llm");
    const llm = access.template as { apiKey?: string; model?: string };
    assert.match(llm.apiKey ?? "", /^sk-/);
    assert.equal(llm.model, "Qwen/Qwen2.5-7B-Instruct");
    assert.equal((await u.job(jobId)).template, "llm");
    await u.stop(jobId);
    await until("template job closed", async () => (await u.job(jobId)).status === "closed");
    // Jupyter: the link signs the owner in with the token generated for this job.
    const j2 = await u.rent({ listingId: small.listingId, minutes: 30, template: "jupyter" });
    const a2 = await u.waitUntilRunning(j2.jobId, 30_000);
    assert.match((a2.template as { url?: string }).url ?? "", /\/lab\?token=[\w-]{20,}$/);
    await u.stop(j2.jobId);
    await until("jupyter job closed", async () => (await u.job(j2.jobId)).status === "closed");
  });

  await step("AI models: catalog priced at gateway cost + 20%, in CC", async () => {
    type M = { id: string; cc_per_million_input_tokens: number; cc_per_million_output_tokens: number };
    const models = await until("AI models", async () => {
      const r = await api<{ data: M[] }>("/v1/ai/models");
      return r.body.data.length > 0 && r.body.data;
    });
    assert.deepEqual(models.map((m) => m.id), ["anthropic/claude-fable-5.2", "xai/grok-4.7"], "only priced models from our list");
    const fable = models[0];
    assert.equal(fable.cc_per_million_input_tokens, 960); // $8 per 1M -> 800 CC -> +20%
    assert.equal(fable.cc_per_million_output_tokens, 4800);
    const gpus = await api<Array<{ gpu: string }>>("/v1/listings");
    assert.ok(!gpus.body.some((g) => g.gpu === "AI models"), "the AI budget is not a GPU listing");
  });

  await step("AI models: lock budget -> chat charged per token -> settled onchain -> stop refunds the rest", async () => {
    const u = new Unitary({ api: base, wallet: user as never, publicClient: pub as never });
    await u.signIn();
    const total = async () => (await ccOf(user.account.address)) + (await bonusOf(user.account.address));
    const before = await total();
    const acct = await u.ai.account();
    assert.equal(acct.enabled, true);
    const wrong = await api("/v1/specs", { token, body: { kind: "ai", listingId: gpuListing } });
    assert.equal(wrong.status, 400, "kind ai only goes with the AI listing");

    const noBudget = await api<{ error: { code: string } }>("/v1/ai/chat/completions", { token, body: { model: "anthropic/claude-fable-5.2", messages: [{ role: "user", content: "hi" }] } });
    assert.equal(noBudget.status, 402);
    assert.equal(noBudget.body.error.code, "no_budget");

    const { jobId } = await u.ai.lock(100);
    assert.equal(before - (await total()), CC(100), "100 CC locked");

    // 1. SDK, not streamed: 1000 in + 500 out on Fable = 0.96 + 2.40 = 3.36 CC
    const r = await u.ai.chat({ model: "anthropic/claude-fable-5.2", messages: [{ role: "user", content: "hi" }] });
    assert.equal(r.choices[0].message.content, "hello from the model");
    assert.ok(!/secret-provider|gen_secret|0\.0123|provider_metadata|is_byok/.test(JSON.stringify(r)), "the gateway's routing and our cost are not passed on");
    assert.deepEqual((r as unknown as { usage: unknown }).usage, { prompt_tokens: 1000, completion_tokens: 500, total_tokens: 1500 });
    assert.equal(r.model, "anthropic/claude-fable-5.2");
    const sent = gatewaySeen.at(-1)!;
    assert.ok(Number(sent.max_tokens) > 0 && Number(sent.max_tokens) <= 64_000, "output is capped to what the budget can pay");
    await until("first charge", async () => (await u.ai.account()).budgets[0]?.spent === "3.36");

    // 2. API key, streamed, on a model the gateway lists under another name. Its cost record says $0.05 -> 6 CC.
    const key = await u.ai.createKey("e2e");
    assert.ok(key.key.startsWith("uni_"), "new keys start with uni_");
    const res = await fetch(`${base}/v1/ai/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${key.key}` },
      body: JSON.stringify({ model: "xai/grok-4.7", stream: true, max_tokens: 50, messages: [{ role: "user", content: "hi" }] }),
    });
    assert.equal(res.status, 200);
    const sse = await res.text();
    assert.ok(sse.includes('"content":"hel"') && sse.trimEnd().endsWith("data: [DONE]"));
    assert.ok(sse.startsWith(": heartbeat\n\n") && sse.includes('"usage":{"prompt_tokens":10,"completion_tokens":2}'), "the stream keeps its shape and its token counts");
    assert.ok(!/secret-provider|0\.0123|provider_metadata|spacexai/.test(sse), "a stream passes on no routing, cost or upstream model name");
    assert.equal(gatewaySeen.at(-1)!.model, "spacexai/grok-4.7");
    assert.equal(gatewaySeen.at(-1)!.max_tokens, 50);
    const after = await until("gateway cost applied", async () => {
      const a = await u.ai.account();
      return a.budgets[0]?.spent === "9.36" && a;
    });
    assert.equal(after.budgets[0].remaining, "90.64");
    assert.equal(after.usage.length, 2);
    assert.ok(!JSON.stringify(after).includes(key.key), "the API never returns a key again");

    // The API keys dashboard: the key by name, when it was used and what it used. The playground call above used no key.
    type Dash = { prefix: string; budgetLeft: string; totals: { keys: number; requests30d: number; spent30d: string }; keys: Array<{ id: string; name: string | null; prefix: string; last4: string; lastUsedAt: string | null; requests30d: number; spent30d: string }> };
    const dash = await api<Dash>("/v1/api-keys", { token });
    assert.equal(dash.status, 200, JSON.stringify(dash.body));
    const mine = dash.body.keys.find((k) => k.id === key.id)!;
    assert.deepEqual([mine.name, mine.prefix, mine.last4, mine.requests30d, mine.spent30d], ["e2e", "uni", key.key.slice(-4), 1, "6"]);
    assert.ok(mine.lastUsedAt, "the key remembers it was used");
    assert.deepEqual([dash.body.prefix, dash.body.totals.requests30d, dash.body.totals.spent30d, dash.body.budgetLeft], ["uni", 1, "6", "90.64"]);
    assert.ok(!JSON.stringify(dash.body).includes(key.key), "the dashboard never returns a key");
    // A second key made in the dashboard, renamed there; a key itself cannot manage keys.
    const made = await api<{ id: string; key: string; name: string }>("/v1/api-keys", { token, body: { name: "  my bot " } });
    assert.ok(made.body.key.startsWith("uni_") && made.body.name === "my bot");
    assert.equal((await api(`/v1/api-keys/${made.body.id}`, { token, body: { name: "renamed" } })).status, 200);
    assert.equal((await api<Dash>("/v1/api-keys", { token })).body.keys.find((k) => k.id === made.body.id)?.name, "renamed");
    assert.equal((await api("/v1/api-keys", { token: made.body.key })).status, 401);
    assert.equal((await api("/v1/api-keys", { token: made.body.key, body: { name: "x" } })).status, 401);
    assert.equal((await api(`/v1/api-keys/${made.body.id}`, { token, method: "DELETE" })).status, 200);
    assert.equal((await api<Dash>("/v1/api-keys", { token })).body.totals.keys, 1);

    // Browser sign-in for the terminal: start, approve with the wallet, collect the key once, use it.
    type Login = { code: string; url: string; pollToken: string; expiresIn: number };
    const login = (await api<Login>("/v1/cli/login", { body: { client: "unitary-agent" } })).body;
    assert.match(login.url, /\/app\?cli=[A-Z0-9]{4}-[A-Z0-9]{4}$/);
    assert.equal((await api<{ status: string }>("/v1/cli/login/poll", { body: { pollToken: login.pollToken } })).body.status, "pending");
    assert.equal((await api(`/v1/cli/login/${login.code}`)).status, 401, "only a signed-in wallet sees a code");
    assert.equal((await api("/v1/cli/login/approve", { body: { code: login.code } })).status, 401, "only a signed-in wallet approves");
    assert.equal((await api("/v1/cli/login/approve", { token: made.body.key, body: { code: login.code } })).status, 401, "an API key cannot approve a sign-in");
    assert.equal((await api<{ client: string }>(`/v1/cli/login/${login.code}`, { token })).body.client, "unitary-agent");
    assert.equal((await api("/v1/cli/login/approve", { token, body: { code: "ZZZZ-ZZZZ" } })).status, 404);
    assert.equal((await api("/v1/cli/login/approve", { token, body: { code: login.code } })).status, 200);
    assert.equal((await api("/v1/cli/login/approve", { token, body: { code: login.code } })).status, 404, "a code works once");
    const got = (await api<{ status: string; apiKey: string; wallet: string }>("/v1/cli/login/poll", { body: { pollToken: login.pollToken } })).body;
    assert.equal(got.status, "approved");
    assert.match(got.apiKey, /^uni_/);
    assert.equal((await api("/v1/cli/login/poll", { body: { pollToken: login.pollToken } })).status, 410, "the key is handed over once");
    // The key is accepted (an unknown model is a 404, not a 401) and nothing is charged for this check.
    assert.equal((await api("/v1/ai/chat/completions", { token: got.apiKey, body: { model: "nope/none", messages: [{ role: "user", content: "hi" }] } })).status, 404);
    const signedIn = (await api<Dash>("/v1/api-keys", { token })).body.keys.find((k) => k.name?.startsWith("Terminal sign-in"));
    assert.ok(signedIn, "the key shows in the dashboard under a clear name");
    assert.equal((await api(`/v1/api-keys/${signedIn.id}`, { token, method: "DELETE" })).status, 200);

    // Guards: more output than the budget can pay, unknown model, bad key, deleted key.
    const tooBig = await api("/v1/ai/chat/completions", { token: key.key, body: { model: "anthropic/claude-fable-5.2", max_tokens: 60_000, messages: [{ role: "user", content: "hi" }] } });
    assert.equal(tooBig.status, 402);
    assert.equal((await api("/v1/ai/chat/completions", { token: key.key, body: { model: "acme/nope", messages: [{ role: "user", content: "hi" }] } })).status, 404);
    assert.equal((await api("/v1/ai/chat/completions", { token: "uk_wrong", body: { model: "xai/grok-4.7", messages: [{ role: "user", content: "hi" }] } })).status, 401);
    await u.ai.deleteKey(key.id);
    assert.equal((await api("/v1/ai/chat/completions", { token: key.key, body: { model: "xai/grok-4.7", messages: [{ role: "user", content: "hi" }] } })).status, 401);

    await until("AI usage settled onchain", async () => {
      const j = (await pub.readContract({ address: C.JobEscrow, abi: ABI.JobEscrow, functionName: "getJob", args: [BigInt(jobId)] })) as { settledMinutes: bigint };
      return j.settledMinutes >= 4n;
    }, 20_000);

    await u.stop(jobId);
    const closed = await until("AI budget closed", async () => {
      const j = await u.job(jobId);
      return j.status === "closed" && !!j.closedTx && j;
    });
    assert.equal(closed.kind, "ai");
    assert.equal(closed.settledMinutes, 10, "9.36 CC used -> 10 CC billed");
    assert.equal(before - (await total()), CC(10), "everything else was refunded");

    const ov = (await (await fetch(`${base}/v1/admin/overview`, { headers: { "x-admin-token": app.ctx.cfg.ADMIN_TOKEN } })).json()) as { providers: Array<{ provider: string; balanceUsd: number }> };
    assert.equal(ov.providers.find((p) => p.provider === "ai")?.balanceUsd, 42);
  });

  await step("agent automation: one prompt -> the agent plans, schedules, runs with tools, is charged to the AI budget", async () => {
    const u = new Unitary({ api: base, wallet: user as never, publicClient: pub as never });
    await u.signIn();
    assert.equal((await api<{ automations: boolean }>("/v1/config")).body.automations, true);
    const first = await u.automations.list();
    assert.deepEqual([first.enabled, first.items.length, first.defaultModel], [true, 0, "xai/grok-4.7"]);
    const noBudget = await api<{ error: string }>("/v1/automations", { token, body: { prompt: "Every hour, check GPU prices for me" } });
    assert.equal(noBudget.status, 402, "an automation needs an AI budget to pay for its thinking");

    const budget = await u.ai.lock(30);
    const machine = await u.rent({ listingId: gpuListing as `0x${string}`, minutes: 30 });
    await u.waitUntilRunning(machine.jobId);

    // One prompt. Grok costs 0.6 CC per call here: 1 planning call, then a run of 3 calls (tools, stop, result).
    const a = await u.automations.create("Every hour, check GPU prices and stop my machine", { timezone: "Asia/Kolkata" });
    assert.deepEqual(a.schedule, { kind: "interval", everyMinutes: 60 });
    assert.deepEqual([a.name, a.status, a.canStopMachines, a.timezone, a.model], ["GPU watch", "active", true, "Asia/Kolkata", "xai/grok-4.7"]);
    const done = await until("first run", async () => {
      const x = (await u.automations.list()).items.find((i) => i.id === a.id)!;
      return x.lastRun?.status === "ok" && !x.running && x;
    });
    assert.match(done.lastRun!.output!, /^Cheapest GPU right now: .+ CC\/hour \(\$\d+\.\d\d\), available$/);
    assert.deepEqual(done.lastRun!.steps.map((s) => [s.tool, s.ok]), [["gpu_prices", true], ["my_account", true], ["fetch_url", false], ["remember", true], ["stop_machine", true]]);
    assert.equal(done.lastRun!.cost, "1.8");
    assert.equal(done.runCount, 1);
    const inMin = (new Date(done.nextRunAt!).getTime() - Date.now()) / 60_000;
    assert.ok(inMin > 58 && inMin <= 60, "the next run is an hour away");
    // What the agent was shown: the owner's machine, and a refusal for a link into our own network.
    const seen = JSON.stringify(gatewaySeen.filter((b) => JSON.stringify(b).includes("You are an automation agent")).at(-1));
    assert.ok(seen.includes(`job ${machine.jobId}:`) && seen.includes("AI budget left") && seen.includes("Error: that address is not on the public internet"));
    assert.ok(!seen.includes("hotWallets"), "the agent cannot read the backend's own endpoints");
    await until("the agent stopped the machine", async () => (await u.job(machine.jobId)).status === "closed");
    assert.equal((await u.job(budget.jobId)).status, "running", "the AI budget is never something the agent can stop");
    await until("charged to the budget", async () => (await u.ai.account()).budgets[0]?.spent === "2.4");
    const notes = await api<Array<{ kind: string; message: string }>>("/v1/notifications", { token });
    assert.ok(notes.body.some((n) => n.kind === "automation" && n.message.startsWith("GPU watch: Cheapest GPU right now")));

    // Run now: the note from the first run is handed to the second, and with no machine left nothing is stopped.
    await u.automations.runNow(a.id);
    const runs = await until("second run", async () => {
      const r = await u.automations.runs(a.id);
      return r.length === 2 && r[0].status === "ok" && r;
    });
    assert.deepEqual([runs[0].startedBy, runs[0].cost, runs[0].steps.length], ["manual", "1.2", 4]);
    assert.ok(JSON.stringify(gatewaySeen.at(-1)).includes("Your note from the previous run:\\ncheapest=seen"));

    // Things the agent refuses or the platform does not allow.
    const email = await api<{ error: string }>("/v1/automations", { token, body: { prompt: "Send me an email every day with GPU prices" } });
    assert.deepEqual([email.status, email.body.error], [422, "The agent cannot send email."]);
    const fast = await api<{ error: string }>("/v1/automations", { token, body: { prompt: "FASTCASE check prices every minute" } });
    assert.equal(fast.status, 422);
    assert.match(fast.body.error, /at most every 15 minutes/);

    // A weekday schedule in the user's time zone, pause and resume.
    const daily = await u.automations.create("Every morning on weekdays tell me the GPU prices", { timezone: "Asia/Kolkata" });
    assert.deepEqual(daily.schedule, { kind: "daily", times: ["09:00"], weekdays: [1, 2, 3, 4, 5] });
    const at = new Date(daily.nextRunAt!);
    assert.equal(`${at.getUTCHours()}:${at.getUTCMinutes()}`, "3:30", "09:00 in Kolkata");
    assert.ok(at.getUTCDay() >= 1 && at.getUTCDay() <= 5 && daily.lastRun === null);
    assert.deepEqual([(await u.automations.pause(daily.id)).status, (await u.automations.pause(daily.id)).nextRunAt], ["paused", null]);
    assert.equal((await u.automations.resume(daily.id)).nextRunAt, daily.nextRunAt);
    await u.automations.delete(daily.id);

    // A one-time watch with nothing to report: it runs, stays quiet (no notification) and is finished.
    const quiet = await u.automations.create("QUIETCASE tell me only if a GPU is under 1 CC per hour");
    const q = await until("quiet run", async () => {
      const x = (await u.automations.list()).items.find((i) => i.id === quiet.id)!;
      return x.status === "done" && x;
    });
    assert.deepEqual([q.lastRun!.status, q.lastRun!.output, q.nextRunAt], ["quiet", null, null]);

    // The agent prepares a rental; the owner's wallet signature is the only step left.
    const total2 = async () => (await ccOf(user.account.address)) + (await bonusOf(user.account.address));
    const beforeRent = await total2();
    const renter = await u.automations.create("RENTCASE get me the fastest GPU for 45 minutes with Jupyter");
    const [p] = await until("rental prepared", async () => {
      const l = await u.automations.proposals();
      return l.length === 1 && l;
    });
    assert.deepEqual([p.kind, p.minutes, p.template, p.ready, p.automationName, p.reason], ["rent", 45, "jupyter", true, "GPU watch", "Fastest GPU for the training run."]);
    assert.match(p.gpu!, /^H100/);
    assert.equal(Number(p.cost), Number(((Number(p.ccPerHour) / 60) * 45).toFixed(2)));
    assert.equal(await total2(), beforeRent, "preparing a rental spends nothing");
    assert.ok((await api<Array<{ message: string }>>("/v1/notifications", { token })).body.some((n) => /^GPU watch: ready to rent H100.* for 45 minutes \(\d+(\.\d+)? CC\)\. Open Automation and sign/.test(n.message)));
    const rentRun = await until("rent run", async () => {
      const r = (await u.automations.runs(renter.id))[0];
      return r?.status === "ok" && r;
    });
    assert.deepEqual(rentRun.steps.map((s) => [s.tool, s.ok]), [["gpu_prices", true], ["prepare_rental", true]]);
    const signed = await u.automations.approve(p.id);
    assert.equal(beforeRent - (await total2()), parseUnits(p.cost!, 18), "the signature locks exactly the cost the agent showed");
    const rentedJob = await until("rented machine running", async () => {
      const j = await u.job(signed.jobId).catch(() => undefined); // not indexed yet
      return j?.status === "running" && j;
    });
    assert.deepEqual([rentedJob.maxMinutes, rentedJob.template], [45, "jupyter"]);
    assert.equal((await u.automations.proposals()).length, 0);

    // More time for that machine: prepared by the agent, signed by the owner. A GPU that does not exist is refused.
    const extender = await u.automations.create("EXTENDCASE keep my machine running");
    const [x] = await until("extension prepared", async () => {
      const l = await u.automations.proposals();
      return l.length === 1 && l;
    });
    assert.deepEqual([x.kind, x.jobId, x.minutes, x.ready], ["extend", signed.jobId, 20, true]);
    const extRun = await until("extend run", async () => {
      const r = (await u.automations.runs(extender.id))[0];
      return r?.status === "ok" && r;
    });
    assert.deepEqual(extRun.steps.map((s) => [s.tool, s.ok]), [["my_account", true], ["prepare_extension", true], ["prepare_rental", false]]);
    await u.automations.approve(x.id);
    await until("time added", async () => (await u.job(signed.jobId)).maxMinutes === 65);
    // A request can also be turned down, and another wallet's session cannot close it.
    const again = await u.automations.create("RENTCASE one more");
    const [d] = await until("second rental prepared", async () => {
      const l = await u.automations.proposals();
      return l.length === 1 && l;
    });
    assert.equal((await api(`/v1/automations/proposals/${d.id}`, { token: "not-a-session", body: { status: "signed" } })).status, 401);
    await u.automations.dismiss(d.id);
    assert.equal((await u.automations.proposals()).length, 0);
    await u.stop(signed.jobId);
    await until("rented machine closed", async () => (await u.job(signed.jobId)).status === "closed");
    // Buying credits: the agent picks the token and the amount, the owner signs, and the price is quoted at that moment.
    const tslaOf = async () => (await api<Array<{ symbol: string; balance: string }>>(`/v1/payments/assets?wallet=${user.account.address}`)).body.find((x) => x.symbol === "TSLA")!.balance;
    await send(user, C.MockTSLA, ABI.ERC20, "mint", [user.account.address, CC(1)]);
    const buyer = await u.automations.create("BUYCASE top me up by 2500 credits");
    const [b] = await until("purchase prepared", async () => {
      const l = await u.automations.proposals();
      const r = (await u.automations.runs(buyer.id))[0];
      if (!l.length && r && r.status !== "running") throw new Error(`no purchase prepared: ${JSON.stringify(r.steps)} ${r.error ?? ""}`);
      return l.length === 1 && l;
    });
    assert.deepEqual([b.kind, b.credits, b.payToken, b.ready], ["buy", "2500", "TSLA", true]);
    const buyRun = await until("buy run", async () => {
      const r = (await u.automations.runs(buyer.id))[0];
      return r?.status === "ok" && r;
    });
    assert.deepEqual(buyRun.steps.map((s) => [s.tool, s.ok]), [["my_account", true], ["prepare_purchase", true], ["prepare_purchase", false], ["prepare_purchase", false]]);
    const [ccBefore, tslaBefore] = [await ccOf(user.account.address), await tslaOf()];
    await u.automations.approve(b.id);
    const got = Number(formatUnits((await ccOf(user.account.address)) - ccBefore, 18));
    assert.ok(got >= 2500 && got < 2500 * 1.02, `bought ${got} CC for a 2500 CC request`);
    const paid = Number(tslaBefore) - Number(await tslaOf());
    assert.ok(Math.abs(paid - Number(b.payAmount)) / paid < 0.02, `paid ${paid} TSLA, the agent said about ${b.payAmount}`);
    assert.equal((await u.automations.proposals()).length, 0);
    assert.equal((await api(`/v1/automations/proposals/${b.id}/quote`, { token, body: {} })).status, 404, "a signed purchase cannot be quoted again");
    // Spending limit: the owner puts credits in AgentVault once; inside that the agent rents and extends with no signature.
    assert.equal((await u.automations.list()).agentLimit?.balance, "0");
    await u.automations.addLimit(CC(300));
    assert.equal(await u.automations.limit(), CC(300));
    // An automation whose request did not ask to rent may not touch the limit: it still only prepares.
    const noSpend = await u.automations.create("RENTCASE prices only please");
    const [held] = await until("prepared, not rented", async () => {
      const l = await u.automations.proposals();
      return l.length === 1 && l;
    });
    assert.equal(held.kind, "rent");
    assert.equal(await u.automations.limit(), CC(300), "the limit was not used");
    await u.automations.dismiss(held.id);
    await u.automations.delete(noSpend.id);
    const walletCc = await ccOf(user.account.address);
    const solo = await u.automations.create("AGENTCASE rent me a 4090 for 40 minutes and keep it going");
    const soloRun = await until("agent rented by itself", async () => {
      const r = (await u.automations.runs(solo.id))[0];
      if (r && r.status === "failed") throw new Error(`agent run failed: ${r.error} ${JSON.stringify(r.steps)}`);
      return r?.status === "ok" && r;
    });
    assert.deepEqual(soloRun.steps.map((s) => [s.tool, s.ok]), [["my_account", true], ["prepare_rental", true]], JSON.stringify(soloRun.steps));
    assert.match(soloRun.output!, /^LIMIT\[300\] DONE, no signature needed: rented .*RTX 4090/);
    assert.equal((await u.automations.proposals()).length, 0, "nothing waits for a signature");
    assert.equal(await ccOf(user.account.address), walletCc, "the wallet itself was not touched");
    const agentJob = await until("agent's machine running", async () => {
      const j = (await u.jobs()).find((x) => x.viaAgent && x.status === "running");
      return j;
    });
    assert.deepEqual([agentJob.maxMinutes, agentJob.template], [40, "jupyter"]);
    const more = await u.automations.create("AGENTMORE give my machine 15 more minutes");
    const moreRun = await until("agent extended by itself", async () => {
      const r = (await u.automations.runs(more.id))[0];
      return r && r.status !== "running" && r;
    });
    assert.deepEqual([moreRun.status, moreRun.steps.map((s) => [s.tool, s.ok])], ["ok", [["my_account", true], ["prepare_extension", true]]], JSON.stringify(moreRun));
    assert.match(moreRun.output!, /^DONE, no signature needed: added 15 minutes/);
    await until("time added by the agent", async () => (await u.job(agentJob.jobId)).maxMinutes === 55);
    assert.equal((await u.automations.proposals()).length, 0);
    const rate = parseUnits(agentJob.ccPerHour, 18) / 60n;
    assert.equal(await u.automations.limit(), CC(300) - rate * 55n, "the limit went down by exactly the rental and the extra time");
    assert.ok((await api<Array<{ message: string }>>("/v1/notifications", { token })).body.some((n) => /rented RTX 4090.* from your agent's spending limit\. Machine #\d+ is starting/.test(n.message)));
    // Stopping it returns what was not used to the limit, and the owner takes the whole limit back.
    await u.stop(agentJob.jobId);
    const closed = await until("agent's machine closed", async () => {
      const j = await u.job(agentJob.jobId);
      return j.status === "closed" && j;
    });
    const back = await until("unused credits back on the limit", async () => {
      const l = await u.automations.limit();
      return l > CC(300) - rate * 55n && l;
    });
    assert.equal(back, CC(300) - rate * BigInt(closed.settledMinutes));
    await u.automations.takeBackLimit(back);
    assert.equal(await ccOf(user.account.address), walletCc + back);
    assert.equal(await u.automations.limit(), 0n);
    // Both movements are in the credit history, named for what they are.
    const { ledgerIndexOnce, creditHistory } = await import("../src/services/ledger.ts");
    const moves = await until("limit movements in the credit history", async () => {
      await ledgerIndexOnce(app.ctx);
      const e = (await creditHistory(app.ctx, user.account.address)).entries.filter((x) => /agent's spending limit/.test(x.title));
      return e.length === 2 && e;
    });
    assert.deepEqual(moves.map((e) => [e.type, e.amount]).reverse(), [["deducted", "-300"], ["credited", formatUnits(back, 18)]]);
    for (const z of [renter, extender, again, buyer, solo, more]) await u.automations.delete(z.id);

    // Out of budget: a due run fails, the automation is paused and the owner is told why.
    await u.stop(budget.jobId);
    await until("budget closed", async () => (await u.job(budget.jobId)).status === "closed");
    assert.equal((await api(`/v1/automations/${a.id}/run`, { token, body: {} })).status, 402);
    await app.ctx.db.query("UPDATE automations SET next_run_at = now() - interval '1 minute' WHERE id = $1", [a.id]);
    const paused = await until("paused for budget", async () => {
      const x = (await u.automations.list()).items.find((i) => i.id === a.id)!;
      return x.status === "paused" && x;
    });
    assert.deepEqual([paused.pausedReason, paused.lastRun!.status], ["budget", "failed"]);
    const after = await api<Array<{ message: string }>>("/v1/notifications", { token });
    assert.ok(after.body.some((n) => /^Automation "GPU watch" is paused: your AI budget ran out/.test(n.message)));
    assert.ok(!after.body.some((n) => n.message.includes("NOTHING_TO_REPORT")));
    // Another wallet's token cannot see or touch it.
    assert.equal((await api(`/v1/automations/${a.id}/runs`, { token: "not-a-session" })).status, 401);
    await u.automations.delete(a.id);
    assert.equal((await u.automations.list()).items.filter((i) => i.id === a.id).length, 0);
    const { automationsIdle } = await import("../src/services/automations.ts");
    assert.ok(await automationsIdle());
  });

  await step("credit history: every movement is listed and adds up to the wallet's onchain balance", async () => {
    const { ledgerIndexOnce, creditHistory } = await import("../src/services/ledger.ts");
    await ledgerIndexOnce(app.ctx);
    for (const [who, name] of [[user.account.address, "user"], [supplier.account.address, "supplier"]] as const) {
      const h = await creditHistory(app.ctx, who);
      const sum = h.entries.filter((e) => !e.bonus).reduce((t, e) => t + parseUnits(e.amount, 18), 0n);
      const onchain = (await pub.readContract({ address: deployment.contracts.ComputeCredit, abi: ABI.ERC20, functionName: "balanceOf", args: [who] })) as bigint;
      assert.equal(sum, onchain, `${name}: history sums to the CC balance`);
      assert.equal(parseUnits(h.totals.credited, 18) - parseUnits(h.totals.deducted, 18) + parseUnits(h.totals.refunded, 18), onchain, `${name}: totals add up`);
    }
    const h = await creditHistory(app.ctx, user.account.address);
    const kinds = new Set(h.entries.map((e) => e.kind));
    for (const k of ["mint", "lock", "refund", "sent", "bonus"]) assert.ok(kinds.has(k), `the user's history has a ${k} entry`);
    assert.ok(h.entries.some((e) => /^Bought with (USDG|ETH|[A-Z]+)$/.test(e.title)), "purchases name the token paid with");
    assert.ok(h.entries.some((e) => e.kind === "refund" && /Job #\d+: .* CC used/.test(e.detail ?? "")), "refunds say what the job used");
    assert.ok(Number(h.totals.usedOnCompute) + Number(h.totals.bonusUsedOnCompute) > 0, "compute use is counted (bonus is spent first)");
    console.log(`      user: ${h.totals.count} entries, credited ${h.totals.credited}, deducted ${h.totals.deducted}, refunded ${h.totals.refunded}, used on compute ${h.totals.usedOnCompute} CC + ${h.totals.bonusUsedOnCompute} bonus`);
  });

  await step("tasks: done tasks pay USDG once, only to their wallet, and only after a real purchase", async () => {
    type Tasks = { open: boolean; earnedUsdg: string; tasks: Array<{ id: string; rewardUsdg: string; status: string; claimTx?: string }> };
    type Claim = { rewardUsdg: string; tx: { to: Address; functionName: string; args: string[] } };
    const usdgOf = async (a: Address) => (await pub.readContract({ address: C.USDG, abi: ABI.ERC20, functionName: "balanceOf", args: [a] })) as bigint;
    const claimArgs = (c: Claim) => [c.tx.args[0], BigInt(c.tx.args[1]), BigInt(c.tx.args[2]), c.tx.args[3]];
    const statusOf = (t: Tasks, id: string) => t.tasks.find((x) => x.id === id)?.status;

    const cfgRes = await api<{ tasks: boolean }>("/v1/config");
    assert.equal(cfgRes.body.tasks, true);
    assert.equal((await api("/v1/tasks")).status, 401);
    const list = await api<Tasks>("/v1/tasks", { token });
    assert.equal(list.status, 200, JSON.stringify(list.body));
    assert.equal(list.body.open, true);
    assert.equal(list.body.tasks.length, 11, "every task is offered");
    // Everything the user did in the steps above counts; nobody rented their own GPU from another wallet, so that one waits.
    const did = ["first-purchase", "send-credits", "connect-key", "use-ai", "create-ai-key", "buy-with-token", "first-rental", "use-template", "host-agent", "create-automation"];
    for (const id of did) assert.equal(statusOf(list.body, id), "claimable", `${id} should be claimable`);
    for (const t of list.body.tasks) assert.ok(Number(t.rewardUsdg) >= 2 && Number(t.rewardUsdg) <= 3, `${t.id} pays 2 to 3 USDG`);

    // Claim one: exactly the shown USDG arrives, and the task shows as claimed with its tx.
    const before = await usdgOf(user.account.address);
    const c = await api<Claim>("/v1/tasks/first-purchase/claim", { method: "POST", body: {}, token });
    assert.equal(c.status, 200, JSON.stringify(c.body));
    assert.equal(c.body.tx.to.toLowerCase(), C.TaskRewards.toLowerCase());
    await send(user, c.body.tx.to, ABI.TaskRewards, "claim", claimArgs(c.body));
    assert.equal((await usdgOf(user.account.address)) - before, parseUnits(c.body.rewardUsdg, 6));
    const after = await until("claim indexed", async () => {
      const t = await api<Tasks>("/v1/tasks", { token });
      return t.body.tasks.find((x) => x.id === "first-purchase")?.claimTx ? t.body : undefined;
    });
    assert.equal(statusOf(after, "first-purchase"), "claimed");
    assert.equal(after.earnedUsdg, c.body.rewardUsdg);
    const again = await api<{ error: string }>("/v1/tasks/first-purchase/claim", { method: "POST", body: {}, token });
    assert.equal(again.status, 400);
    assert.match(again.body.error, /already claimed/);
    await assert.rejects(pub.simulateContract({ address: c.body.tx.to, abi: ABI.TaskRewards, functionName: "claim", args: claimArgs(c.body) as never, account: user.account }), /AlreadyClaimed/);

    // A claim signed for one wallet is worthless to another.
    const k = await api<Claim>("/v1/tasks/connect-key/claim", { method: "POST", body: {}, token });
    assert.equal(k.status, 200, JSON.stringify(k.body));
    await assert.rejects(pub.simulateContract({ address: k.body.tx.to, abi: ABI.TaskRewards, functionName: "claim", args: claimArgs(k.body) as never, account: supplier.account }), /BadSignature/);
    await send(user, k.body.tx.to, ABI.TaskRewards, "claim", claimArgs(k.body));

    // A wallet that bought nothing gets nothing, even with a task done: free actions cannot be farmed.
    const fresh = wallet(generatePrivateKey());
    const F = fresh.account.address.toLowerCase() as Address;
    const n = await api<{ nonce: string; message: string }>("/v1/auth/nonce", { body: { address: fresh.account.address } });
    const v = await api<{ token: string }>("/v1/auth/verify", { body: { nonce: n.body.nonce, signature: await fresh.signMessage({ account: fresh.account, message: n.body.message }) } });
    assert.equal((await connectKey(app.ctx, F, "openai", "sk-test-e2e-1111111111111111efgh", async () => "valid" as const)).status, "valid");
    const theirs = await api<Tasks>("/v1/tasks", { token: v.body.token });
    assert.equal(statusOf(theirs.body, "connect-key"), "locked");
    assert.equal(statusOf(theirs.body, "first-rental"), "todo");
    for (const id of ["send-credits", "create-ai-key", "buy-with-token", "use-template", "host-agent", "create-automation"]) assert.equal(statusOf(theirs.body, id), "todo", `${id} is not done for a new wallet`);
    const locked = await api<{ error: string }>("/v1/tasks/connect-key/claim", { method: "POST", body: {}, token: v.body.token });
    assert.equal(locked.status, 400);
    assert.match(locked.body.error, /Buy at least \$10/);
    // The key the user already claimed with earns nothing on a second wallet; a different key does.
    assert.equal((await connectKey(app.ctx, F, "openai", "sk-test-e2e-0000000000000000abcd", async () => "valid" as const)).status, "valid");
    await app.ctx.db.query("DELETE FROM api_keys WHERE wallet = $1 AND last4 = 'efgh'", [F]);
    // (The rule reads the user's claim from the indexed chain, so give the indexer a moment.)
    await until("reused key no longer counts", async () => statusOf((await api<Tasks>("/v1/tasks", { token: v.body.token })).body, "connect-key") === "todo");
    const notDone = await api<{ error: string }>("/v1/tasks/first-rental/claim", { method: "POST", body: {}, token: v.body.token });
    assert.match(notDone.body.error, /not done yet/);
    assert.equal((await api("/v1/tasks/no-such-task/claim", { method: "POST", body: {}, token })).status, 400);

    const ov = (await (await fetch(`${base}/v1/admin/overview`, { headers: { "x-admin-token": app.ctx.cfg.ADMIN_TOKEN } })).json()) as { tasks: { enabled: boolean; totalPaidUsdg: string; claims: Array<{ task: string; claims: number }> } };
    assert.equal(ov.tasks.enabled, true);
    assert.equal(ov.tasks.totalPaidUsdg, "5");
    await until("both claims indexed", async () => {
      const o = (await (await fetch(`${base}/v1/admin/overview`, { headers: { "x-admin-token": app.ctx.cfg.ADMIN_TOKEN } })).json()) as typeof ov;
      return o.tasks.claims.length === 2;
    });
  });

  await step("referrals: a new wallet comes through a link, buys, and the referrer gets 100 bonus credits once", async () => {
    type Ref = { enabled: boolean; code: string; bonusCC: number; minPurchaseUsd: number; total: number; rewarded: number; earnedCC: number; referrals: Array<{ status: string }> };
    const bonusOf = async (a: Address) => (await pub.readContract({ address: C.BonusLedger, abi: ABI.BonusLedger, functionName: "available", args: [a] })) as bigint;
    const signIn = async (w: ReturnType<typeof wallet>) => {
      const n = await api<{ nonce: string; message: string }>("/v1/auth/nonce", { body: { address: w.account.address } });
      const v = await api<{ token: string }>("/v1/auth/verify", { body: { nonce: n.body.nonce, signature: await w.signMessage({ account: w.account, message: n.body.message }) } });
      return v.body.token;
    };
    assert.equal((await api<{ referrals: boolean }>("/v1/config")).body.referrals, true);
    assert.equal((await api("/v1/referrals")).status, 401);
    const mine = await api<Ref>("/v1/referrals", { token });
    assert.equal(mine.body.code, U);
    assert.equal(mine.body.bonusCC, 100);
    assert.equal(mine.body.total, 0);

    // Not yourself, and not a wallet that already bought something.
    const self = await api<{ accepted: boolean }>("/v1/referrals/accept", { body: { ref: user.account.address }, token });
    assert.equal(self.body.accepted, false);
    const friend = wallet(generatePrivateKey());
    const F = friend.account.address;
    await rpc("hardhat_setBalance", [F, "0xde0b6b3a7640000"]);
    const friendToken = await signIn(friend);
    const old = await api<{ accepted: boolean }>("/v1/referrals/accept", { body: { ref: F }, token });
    assert.equal(old.body.accepted, false, "a wallet that already bought cannot be referred");

    // The new wallet accepts the link once; a second referrer is ignored.
    const ok = await api<{ accepted: boolean }>("/v1/referrals/accept", { body: { ref: user.account.address }, token: friendToken });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.equal(ok.body.accepted, true);
    const twice = await api<{ accepted: boolean }>("/v1/referrals/accept", { body: { ref: supplier.account.address }, token: friendToken });
    assert.equal(twice.body.accepted, false);
    const waiting = await api<Ref>("/v1/referrals", { token });
    assert.equal(waiting.body.total, 1);
    assert.equal(waiting.body.referrals[0].status, "waiting");

    // Under the minimum ($5) nothing is paid; once the wallet has bought enough, the referrer gets 100 bonus credits.
    const before = await bonusOf(user.account.address);
    await send(friend, C.USDG, ABI.ERC20, "mint", [F, parseUnits("20", 6)]);
    await send(friend, C.USDG, ABI.ERC20, "approve", [C.CreditVault, parseUnits("20", 6)]);
    await send(friend, C.CreditVault, ABI.CreditVault, "buyWithUSDG", [parseUnits("2", 6)]);
    await until("the small purchase is indexed", async () => (await app.ctx.db.one("SELECT 1 FROM purchases WHERE recipient = $1", [F.toLowerCase()])) ?? false);
    assert.equal(await bonusOf(user.account.address), before);
    await send(friend, C.CreditVault, ABI.CreditVault, "buyWithUSDG", [parseUnits("4", 6)]);
    const paid = await until("the referrer is rewarded", async () => {
      const r = await api<Ref>("/v1/referrals", { token });
      return r.body.rewarded === 1 && r.body;
    });
    assert.equal(paid.earnedCC, 100);
    assert.equal(paid.referrals[0].status, "rewarded");
    assert.equal((await bonusOf(user.account.address)) - before, CC(100));
    // More purchases by the same wallet pay nothing more.
    await send(friend, C.CreditVault, ABI.CreditVault, "buyWithUSDG", [parseUnits("10", 6)]);
    await until("the third purchase is indexed", async () => {
      const r = await app.ctx.db.one<{ n: string }>("SELECT COUNT(*)::text AS n FROM purchases WHERE recipient = $1", [F.toLowerCase()]);
      return Number(r?.n) === 3;
    });
    assert.equal((await bonusOf(user.account.address)) - before, CC(100));
  });

  await step("pay later: deposit UNTR -> rent with no credits -> pay only what was used -> cashback -> unpaid balance closed from the deposit", async () => {
    type State = { enabled: boolean; stakedUntr: string; limitUsd: string; availableCredits: string; owedUsd: string; owedUsdgWei: string; runningUsd: string; dueAt: number; blocked: boolean };
    type Line = { args: [string, string, `0x${string}`] };
    type Repay = { untr: string; args: [string, string, boolean, string, `0x${string}`] };
    type Job = { jobId: string; status: string; viaPayLater?: boolean; settledMinutes: number };
    const me = user.account.address;
    const PL = C.PayLater;
    const bonusOf = async () => (await pub.readContract({ address: C.BonusLedger, abi: ABI.BonusLedger, functionName: "available", args: [me] })) as bigint;
    const untrOf = async (a: Address) => (await pub.readContract({ address: C.UNTR, abi: ABI.ERC20, functionName: "balanceOf", args: [a] })) as bigint;
    const state = async () => (await api<State>("/v1/paylater", { token })).body;
    const line = (credits: number) => api<Line & { error?: string }>("/v1/paylater/line", { method: "POST", body: { credits }, token });
    const mintAbi = parseAbi(["function mint(address to, uint256 amount)"]);
    /** Rent `mins` minutes on pay later, let it run, stop it, and wait until what it used is on the tab. */
    const rentAndStop = async (mins: number) => {
      const spec = await api<{ specRef: string }>("/v1/specs", { token, body: { kind: "gpu", listingId: gpuListing, sshPublicKey: "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIE2e e2e" } });
      assert.equal(spec.status, 200, JSON.stringify(spec.body));
      const l = await line(mins * 5);
      assert.equal(l.status, 200, JSON.stringify(l.body));
      await send(user, PL, ABI.PayLater, "rent", [gpuListing, BigInt(mins), spec.body.specRef, BigInt(l.body.args[0]), BigInt(l.body.args[1]), l.body.args[2]]);
      const job = await until("pay-later job running", async () => {
        const j = await api<Job[]>("/v1/jobs", { token });
        return j.body.find((x) => x.status === "running" && x.viaPayLater);
      });
      await sleep(2500);
      assert.equal((await api(`/v1/jobs/${job.jobId}/stop`, { token, method: "POST", body: {} })).status, 200);
      const closed = await until("pay-later job closed", async () => {
        const j = await api<Job>(`/v1/jobs/${job.jobId}`, { token });
        return j.body.status === "closed" && j.body;
      });
      await until("used minutes booked as debt", async () => (await pub.readContract({ address: PL, abi: ABI.PayLater, functionName: "collected", args: [BigInt(job.jobId)] })) as boolean);
      return closed;
    };

    assert.equal((await api<{ payLater: boolean }>("/v1/config")).body.payLater, true);
    assert.equal((await api("/v1/paylater")).status, 401);
    assert.equal((await line(100)).status, 400, "no deposit, no rental");

    // 100,000 UNTR at $0.001 is $100; a quarter of that is the limit: $25, or 2500 credits.
    await send(user, C.UNTR, mintAbi, "mint", [me, parseUnits("150000", 18)]);
    await send(user, C.USDG, mintAbi, "mint", [me, parseUnits("100", 6)]);
    await send(user, C.UNTR, ABI.ERC20, "approve", [PL, parseUnits("150000", 18)]);
    await send(user, C.USDG, ABI.ERC20, "approve", [PL, parseUnits("100", 6)]);
    await send(user, PL, ABI.PayLater, "stake", [parseUnits("100000", 18)]);
    const s1 = await state();
    assert.equal(s1.enabled, true);
    assert.equal(Number(s1.limitUsd), 25);
    assert.equal(Number(s1.availableCredits), 2500);
    const over = await line(2600);
    assert.equal(over.status, 400);
    assert.match(String(over.body.error ?? JSON.stringify(over.body)), /backs/);

    // Rent 200 minutes ($10 locked) without spending one credit of the wallet's own.
    const cc0 = await ccOf(me);
    const b0 = await bonusOf();
    const job = await rentAndStop(200);
    assert.equal(await ccOf(me), cc0, "the wallet's own credits are untouched");
    assert.equal(await bonusOf(), b0, "and so are its bonus credits");
    assert.ok(job.settledMinutes >= 2 && job.settledMinutes < 200, `billed ${job.settledMinutes} min`);
    const s2 = await state();
    assert.equal(Number(s2.runningUsd), 0);
    assert.equal(Number(s2.owedUsd), (job.settledMinutes * 5) / 100, "only the minutes used are owed");
    assert.ok(s2.dueAt > 0);

    // Pay part in USDG: 5% of it is the cashback, so the wallet pays that much less.
    const usdgOf = async () => (await pub.readContract({ address: C.USDG, abi: ABI.ERC20, functionName: "balanceOf", args: [me] })) as bigint;
    const owed = BigInt(s2.owedUsdgWei);
    const part = owed / 2n;
    const u0 = await usdgOf();
    await send(user, PL, ABI.PayLater, "repay", [me, part]);
    assert.equal(u0 - (await usdgOf()), part - (part * 500n) / 10_000n);
    // A funded pool pays the cashback of a UNTR payment in USDG.
    await send(user, C.USDG, mintAbi, "mint", [PL, parseUnits("5", 6)]);
    const u1 = await usdgOf();
    // Pay the rest in UNTR from the deposit.
    const treasury = app.ctx.chain.deployment.roles!.treasury as Address;
    const t0 = await untrOf(treasury);
    const r = await api<Repay>("/v1/paylater/repay-untr-quote", { method: "POST", body: { fromStake: true }, token });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    await send(user, PL, ABI.PayLater, "repayWithUntr", [BigInt(r.body.args[0]), BigInt(r.body.args[1]), r.body.args[2], BigInt(r.body.args[3]), r.body.args[4]]);
    assert.equal((await untrOf(treasury)) - t0, BigInt(r.body.args[1]));
    const s3 = await state();
    assert.equal(Number(s3.owedUsd), 0);
    assert.equal(s3.dueAt, 0);
    assert.equal((await usdgOf()) - u1, ((owed - part) * 500n) / 10_000n, "5% USDG cashback on the UNTR payment too");
    assert.equal(await bonusOf(), b0);

    // A second rental that is never paid. Move the chain's clock, and the worker's view of the due date, past the grace period.
    await rentAndStop(100);
    await until("the balance is followed", async () => (await app.ctx.db.one("SELECT 1 FROM paylater_accounts WHERE wallet = $1 AND debt > 0", [U])) ?? false);
    const before = await state();
    await rpc("evm_increaseTime", [18 * 86_400]);
    await rpc("evm_mine");
    await app.ctx.db.query("UPDATE paylater_accounts SET due_at = now() - interval '5 days' WHERE wallet = $1", [U]);
    await until("the unpaid balance is closed from the deposit", async () => (await state()).owedUsd === "0" || Number((await state()).owedUsd) === 0);
    const s4 = await state();
    assert.equal(s4.blocked, false);
    // Owed plus the 10% late charge, at $0.001 per UNTR (plus the 1% cushion), left the deposit.
    const taken = Number(before.stakedUntr) - Number(s4.stakedUntr);
    const want = Number(before.owedUsd) * 1.1 * 1000;
    assert.ok(taken >= want && taken <= want * 1.03 + 1, `UNTR taken ${taken}, expected about ${want}`);
    await send(user, PL, ABI.PayLater, "unstake", [parseUnits(s4.stakedUntr, 18)]);
    assert.equal(Number((await state()).stakedUntr), 0);
  });

  await step("admin overview + auth guards", async () => {
    const no = await api("/v1/admin/overview");
    assert.equal(no.status, 401);
    const res = await fetch(`${base}/v1/admin/overview`, { headers: { "x-admin-token": app.ctx.cfg.ADMIN_TOKEN } });
    assert.equal(res.status, 200);
    const me = await api("/v1/me");
    assert.equal(me.status, 401);
  });

  console.log(`\n${passed} e2e checks passed.\n`);
} catch (e) {
  console.error(`\nE2E FAILED after ${passed} passing checks:\n`, e);
  process.exitCode = 1;
} finally {
  await app.stop();
  gateway.close();
  await rpc("evm_revert", [snapshot]);
}
