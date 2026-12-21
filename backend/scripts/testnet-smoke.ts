/**
 * TESTNET ONLY. Smoke test of the live testnet deployment through the running backend (real blocks, real minutes):
 * a throwaway user gets gas from the deployer, signs in, uses the faucet, Reviews + deposits 2 TSLA and some ETH,
 * rents an H100 (mock provider) for a few minutes, stops it and checks the refund.
 *   (backend) npm run testnet            # in another terminal
 *   node --env-file=../contracts/.env.testnet scripts/testnet-smoke.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createPublicClient, createWalletClient, defineChain, formatUnits, http, parseEther, parseUnits, type Address } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { ABI } from "../src/chain.ts";

const API = process.env.API_URL ?? "http://127.0.0.1:8787";
const rpcUrl = process.env.RH_TESTNET_RPC_URL ?? "https://rpc.testnet.chain.robinhood.com";
const chain = defineChain({ id: 46630, name: "Robinhood Chain Testnet", nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 }, rpcUrls: { default: { http: [rpcUrl] } } });
const pub = createPublicClient({ chain, transport: http(rpcUrl) });
assert.equal(await pub.getChainId(), 46630, "not testnet");
const C = JSON.parse(readFileSync(new URL("../../contracts/deployments/robinhoodTestnet.json", import.meta.url), "utf8")).contracts as Record<string, Address>;

const deployer = createWalletClient({ chain, transport: http(rpcUrl), account: privateKeyToAccount(process.env.DEPLOYER_PRIVATE_KEY as `0x${string}`) });
const user = createWalletClient({ chain, transport: http(rpcUrl), account: privateKeyToAccount(generatePrivateKey()) });
const U = user.account.address;
const CC = (n: number) => parseUnits(String(n), 18);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

let passed = 0;
const step = async (name: string, fn: () => Promise<void>) => {
  const t = Date.now();
  await fn();
  passed++;
  console.log(`  ✔ ${name} (${((Date.now() - t) / 1000).toFixed(1)} s)`);
};
async function until<T>(what: string, fn: () => Promise<T | undefined | false>, timeoutMs = 120_000): Promise<T> {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    const v = await fn();
    if (v) return v;
    await sleep(2000);
  }
  throw new Error(`timed out waiting for: ${what}`);
}
async function api<T = Record<string, unknown>>(path: string, opts: { method?: string; body?: unknown; token?: string } = {}) {
  const res = await fetch(API + path, {
    method: opts.method ?? (opts.body ? "POST" : "GET"),
    headers: { ...(opts.body ? { "content-type": "application/json" } : {}), ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  return { status: res.status, body: (await res.json()) as T };
}
async function send(address: Address, abi: readonly unknown[], functionName: string, args: unknown[], value = 0n) {
  const hash = await user.writeContract({ address, abi: abi as never, functionName, args: args as never, value, chain, account: user.account });
  const r = await pub.waitForTransactionReceipt({ hash });
  assert.equal(r.status, "success", `${functionName} reverted (${hash})`);
  return r;
}
const ccOf = async () => (await pub.readContract({ address: C.ComputeCredit, abi: ABI.ComputeCredit, functionName: "balanceOf", args: [U] })) as bigint;

type Quote = {
  credits: string; minCredits: string; pricePerToken: string; usdValue: string; spend: Array<{ label: string; hours: number }>;
  tx: { to: Address; abi: "PaymentRouter" | "CreditVault"; functionName: string; args: string[]; value: string; approve?: { token: Address; spender: Address; amount: string } };
};
const deposit = async (token: string, amount: string) => {
  const q = await api<Quote>("/v1/payments/quote", { body: { token, amount, recipient: U } });
  assert.equal(q.status, 200, JSON.stringify(q.body));
  const t = q.body.tx;
  if (t.approve) await send(t.approve.token, ABI.ERC20, "approve", [t.approve.spender, BigInt(t.approve.amount)]);
  const before = await ccOf();
  await send(t.to, ABI[t.abi], t.functionName, t.args.map((a) => (/^\d+$/.test(a) ? BigInt(a) : a)), BigInt(t.value));
  const got = formatUnits((await ccOf()) - before, 18);
  assert.equal(got, q.body.credits, `${token}: credited ${got} but Review said ${q.body.credits}`);
  return q.body;
};

console.log(`\nUnitary testnet smoke test. API ${API}, test user ${U}\n`);
let token = "";
let listing = "";
let jobId = "";
try {
  await step("throwaway user gets 0.0015 ETH gas from the deployer", async () => {
    const hash = await deployer.sendTransaction({ to: U, value: parseEther("0.0015"), chain, account: deployer.account });
    await pub.waitForTransactionReceipt({ hash });
  });

  await step("wallet sign-in", async () => {
    const n = await api<{ nonce: string; message: string }>("/v1/auth/nonce", { body: { address: U } });
    const signature = await user.signMessage({ account: user.account, message: n.body.message });
    const v = await api<{ token: string }>("/v1/auth/verify", { body: { nonce: n.body.nonce, signature } });
    assert.equal(v.status, 200, JSON.stringify(v.body));
    token = v.body.token;
  });

  await step("faucet: 1000 USDG + 2 of each stock token", async () => {
    const f = await api("/v1/faucet", { token, body: {} });
    assert.equal(f.status, 200, JSON.stringify(f.body));
    const a = await until("faucet tokens arrive", async () => {
      const r = await api<Array<{ symbol: string; balance: string }>>(`/v1/payments/assets?wallet=${U}`);
      const list = Array.isArray(r.body) ? r.body : ((r.body as { assets?: Array<{ symbol: string; balance: string }> }).assets ?? []);
      const tsla = list.find((x) => x.symbol === "TSLA");
      return tsla && Number(tsla.balance) >= 2 && list;
    });
    assert.ok(a.length >= 9);
  });

  await step("Review + deposit 2 TSLA: credits equal the reviewed price (mainnet-mirrored)", async () => {
    const q = await deposit("TSLA", "2");
    console.log(`      2 TSLA @ $${q.pricePerToken} = $${q.usdValue} -> ${q.credits} CC (${q.spend.slice(0, 2).map((x) => `${x.label} ${x.hours}h`).join(", ")})`);
  });

  await step("Review + deposit 100 USDG and 0.001 ETH", async () => {
    const u = await deposit("USDG", "100");
    const e = await deposit("ETH", "0.001");
    console.log(`      100 USDG -> ${u.credits} CC; 0.001 ETH @ $${e.pricePerToken} -> ${e.credits} CC`);
  });

  await step("rent H100 (mock provider) for 3 minutes -> running -> access", async () => {
    const l = await api<Array<{ listingId: string; gpu: string; ccPerMinute: string }>>("/v1/listings");
    listing = l.body.find((x) => x.gpu.startsWith("H100"))!.listingId;
    const spec = await api<{ specRef: string }>("/v1/specs", { token, body: { kind: "gpu", listingId: listing, sshPublicKey: "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIE2e smoke" } });
    assert.equal(spec.status, 200, JSON.stringify(spec.body));
    await send(C.ComputeCredit, ABI.ComputeCredit, "approve", [C.JobEscrow, CC(1000)]);
    await send(C.JobEscrow, ABI.JobEscrow, "openJob", [listing, 3n, spec.body.specRef]);
    const job = await until("job running", async () => {
      const j = await api<Array<{ jobId: string; status: string }>>("/v1/jobs", { token });
      return j.body.find((x) => x.status === "running");
    });
    jobId = job.jobId;
    const access = await api<{ ssh?: string }>(`/v1/jobs/${jobId}/access`, { token });
    assert.ok(access.body.ssh?.startsWith("ssh "), JSON.stringify(access.body));
  });

  await step("stop after ~1 minute -> closed onchain -> unused minutes refunded", async () => {
    await sleep(65_000);
    const before = await ccOf();
    const s = await api(`/v1/jobs/${jobId}/stop`, { token, method: "POST", body: {} });
    assert.ok(s.status < 300, JSON.stringify(s.body));
    const j = await until("job closed", async () => {
      const r = await api<{ status: string; settledMinutes: number; closedTx: string | null }>(`/v1/jobs/${jobId}`, { token });
      // The orchestrator marks the job closed first; the indexer adds the receipt tx a moment later.
      return r.body.status === "closed" && !!r.body.closedTx && r.body;
    }, 180_000);
    const refund = (await ccOf()) - before;
    assert.ok(refund > 0n, "expected a refund of unused minutes");
    console.log(`      used ${j.settledMinutes} min, refunded ${formatUnits(refund, 18)} CC, close tx ${j.closedTx}`);
  });

  console.log(`\n${passed} testnet checks passed. Final balance ${formatUnits(await ccOf(), 18)} CC\n`);
} catch (e) {
  console.error(`\n✖ failed after ${passed} checks:`, e);
  process.exitCode = 1;
}
