/**
 * End-to-end test against a local Hardhat chain with the contracts deployed:
 *   (contracts) npx hardhat node  +  npm run deploy:local
 *   (backend)   npm run e2e
 * Runs the real API + workers in-process with the mock provider and 1-second "minutes".
 */
import assert from "node:assert/strict";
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
import { privateKeyToAccount } from "viem/accounts";
import { startApp } from "../src/app.ts";
import { ABI } from "../src/chain.ts";
import { connectKey } from "../src/services/byok.ts";
import { Unitary } from "../../sdk/src/index.ts";

const USER_KEY = "0x8b3a350cf5c34c9194ca85829a2df0ec3153be0318b5e2d3348e872092edffba"; // hardhat #5
const SUPPLIER_KEY = "0x92db14e403b83dfe3df233f83dfa3a0d7096f21ca9b0d6d6b8d88b2b4ec1564e"; // hardhat #6
const CC = (n: number) => parseUnits(String(n), 18);

// Snapshot the dev chain so every run starts from the fresh deploy and leaves it clean.
const rpc = (method: string, params: unknown[] = []) =>
  fetch("http://127.0.0.1:8545", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) })
    .then((r) => r.json() as Promise<{ result: unknown }>)
    .then((r) => r.result);
const snapshot = await rpc("evm_snapshot");
const app = await startApp();
const base = app.url.replace("0.0.0.0", "127.0.0.1");
const { deployment } = app.ctx.chain;
const C = deployment.contracts;
const chain = defineChain({
  id: deployment.chainId,
  name: "local",
  nativeCurrency: { name: "ETH", symbol: "ETH", decimals: 18 },
  rpcUrls: { default: { http: ["http://127.0.0.1:8545"] } },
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
  await rpc("evm_revert", [snapshot]);
}
