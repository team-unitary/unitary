/**
 * TESTNET ONLY, but it rents a REAL machine and spends real provider balance (cents).
 * Rents the cheapest available GPU of one real provider through the running backend, checks SSH, stops it and
 * checks the refund. The backend must be running on testnet with that provider enabled:
 *   (backend) npm run testnet
 *   PROVIDER=shadeform node --env-file=../contracts/.env.testnet scripts/provider-live-test.ts
 * Optional: GPU=A4000 (name filter), MINUTES=15 (prepaid), RUN_SECONDS=90 (how long to keep it after it is running).
 * Always check the provider's console afterwards that no machine is left running.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createPublicClient, createWalletClient, defineChain, formatUnits, http, parseEther, parseUnits, type Address } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { ABI } from "../src/chain.ts";

const PROVIDER = process.env.PROVIDER ?? "";
if (!PROVIDER || PROVIDER === "mock") throw new Error("Set PROVIDER=runpod or PROVIDER=shadeform");
const GPU = process.env.GPU;
const MINUTES = BigInt(process.env.MINUTES ?? "15");
const RUN_SECONDS = Number(process.env.RUN_SECONDS ?? "90");
const API = process.env.API_URL ?? "http://127.0.0.1:8787";
const rpcUrl = process.env.RH_TESTNET_RPC_URL ?? "https://rpc.testnet.chain.robinhood.com";
const chain = defineChain({ id: 46630, name: "Robinhood Chain Testnet", nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 }, rpcUrls: { default: { http: [rpcUrl] } } });
const pub = createPublicClient({ chain, transport: http(rpcUrl) });
assert.equal(await pub.getChainId(), 46630, "not testnet");
const C = JSON.parse(readFileSync(new URL("../../contracts/deployments/robinhoodTestnet.json", import.meta.url), "utf8")).contracts as Record<string, Address>;

const deployer = createWalletClient({ chain, transport: http(rpcUrl), account: privateKeyToAccount(process.env.DEPLOYER_PRIVATE_KEY as `0x${string}`) });
const user = createWalletClient({ chain, transport: http(rpcUrl), account: privateKeyToAccount(generatePrivateKey()) });
const U = user.account.address;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const step = async (name: string, fn: () => Promise<void>) => {
  const t = Date.now();
  await fn();
  console.log(`  ✔ ${name} (${((Date.now() - t) / 1000).toFixed(1)} s)`);
};
async function until<T>(what: string, fn: () => Promise<T | undefined | false>, timeoutMs: number, everyMs = 3000): Promise<T> {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    const v = await fn();
    if (v) return v;
    await sleep(everyMs);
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

// A throwaway SSH key pair, so the test can log in to the machine it rents.
const keyDir = mkdtempSync(join(tmpdir(), "unitary-live-"));
const keyFile = join(keyDir, "id_ed25519");
execFileSync("ssh-keygen", ["-t", "ed25519", "-N", "", "-q", "-C", "unitary-live-test", "-f", keyFile]);
const sshPublicKey = readFileSync(`${keyFile}.pub`, "utf8").trim();

type Listing = { listingId: string; provider: string | null; gpu: string; region: string; available: boolean; ccPerMinute: string };
type Job = { jobId: string; status: string; settledMinutes: number; closedTx: string | null; error?: string | null };

console.log(`\nUnitary live provider test: ${PROVIDER}. API ${API}, test user ${U}\n`);
let token = "";
let jobId = "";
let stopped = false;
try {
  await step("throwaway user gets gas, signs in, gets test USDG", async () => {
    const hash = await deployer.sendTransaction({ to: U, value: parseEther("0.00005"), chain, account: deployer.account });
    await pub.waitForTransactionReceipt({ hash });
    const n = await api<{ nonce: string; message: string }>("/v1/auth/nonce", { body: { address: U } });
    const signature = await user.signMessage({ account: user.account, message: n.body.message });
    const v = await api<{ token: string }>("/v1/auth/verify", { body: { nonce: n.body.nonce, signature } });
    assert.equal(v.status, 200, JSON.stringify(v.body));
    token = v.body.token;
    const f = await api("/v1/faucet", { token, body: {} });
    assert.equal(f.status, 200, JSON.stringify(f.body));
    await until("faucet USDG arrives", async () => {
      const r = await api<Array<{ symbol: string; balance: string }>>(`/v1/payments/assets?wallet=${U}`);
      const list = Array.isArray(r.body) ? r.body : ((r.body as { assets?: Array<{ symbol: string; balance: string }> }).assets ?? []);
      return Number(list.find((x) => x.symbol === "USDG")?.balance ?? 0) >= 100;
    }, 120_000);
  });

  await step("buy 10,000 CC with 100 test USDG", async () => {
    const q = await api<{ tx: { to: Address; abi: "PaymentRouter" | "CreditVault"; functionName: string; args: string[]; value: string; approve?: { token: Address; spender: Address; amount: string } } }>(
      "/v1/payments/quote",
      { body: { token: "USDG", amount: "100", recipient: U } },
    );
    assert.equal(q.status, 200, JSON.stringify(q.body));
    const t = q.body.tx;
    if (t.approve) await send(t.approve.token, ABI.ERC20, "approve", [t.approve.spender, BigInt(t.approve.amount)]);
    await send(t.to, ABI[t.abi], t.functionName, t.args.map((a) => (/^\d+$/.test(a) ? BigInt(a) : a)), BigInt(t.value));
  });

  let listing: Listing;
  await step(`pick the cheapest available ${PROVIDER} GPU${GPU ? ` matching "${GPU}"` : ""}`, async () => {
    const l = await api<Listing[]>("/v1/listings");
    const mine = l.body
      .filter((x) => x.provider === PROVIDER && x.available && (!GPU || x.gpu.toLowerCase().includes(GPU.toLowerCase())))
      .sort((a, b) => Number(a.ccPerMinute) - Number(b.ccPerMinute));
    assert.ok(mine.length, `no available ${PROVIDER} listing (is the provider enabled and has the listing sync run?)`);
    listing = mine[0]!;
    console.log(`      ${listing.gpu} in ${listing.region}: ${listing.ccPerMinute} CC/min, ${MINUTES} minutes prepaid`);
  });

  await step("openJob -> real machine is provisioned -> running", async () => {
    const spec = await api<{ specRef: string }>("/v1/specs", { token, body: { kind: "gpu", listingId: listing.listingId, sshPublicKey } });
    assert.equal(spec.status, 200, JSON.stringify(spec.body));
    await send(C.ComputeCredit, ABI.ComputeCredit, "approve", [C.JobEscrow, parseUnits("5000", 18)]);
    await send(C.JobEscrow, ABI.JobEscrow, "openJob", [listing.listingId, MINUTES, spec.body.specRef]);
    const job = await until("job running", async () => {
      const j = await api<Job[]>("/v1/jobs", { token });
      const mine = j.body[0];
      if (mine) jobId = mine.jobId;
      if (mine && ["cancelled", "closed", "failed"].includes(mine.status)) throw new Error(`job ${mine.jobId} ended as ${mine.status}: ${JSON.stringify(mine)}`);
      return mine?.status === "running" && mine;
    }, 25 * 60_000, 5000);
    jobId = job.jobId;
  });

  const ranFrom = Date.now();
  let ssh = "";
  await step("access info", async () => {
    const access = await api<{ ssh?: string; urls?: Record<string, string>; note?: string }>(`/v1/jobs/${jobId}/access`, { token });
    assert.ok(access.body.ssh?.startsWith("ssh "), JSON.stringify(access.body));
    ssh = access.body.ssh!;
    console.log(`      ${ssh}${access.body.urls ? `  urls: ${JSON.stringify(access.body.urls)}` : ""}`);
  });

  // SSH is reported, not asserted: the rental must still be stopped and refunded if the login fails.
  const m = /^ssh (\S+)@(\S+) -p (\d+)$/.exec(ssh);
  let sshOk = false;
  if (m) {
    const remote = "echo USER=$(whoami); (nvidia-smi --query-gpu=name,memory.total --format=csv,noheader 2>&1 | head -2); (docker ps --format '{{.Image}} {{.Status}}' 2>&1 | head -3)";
    for (let i = 0; i < 12 && !sshOk; i++) {
      try {
        const out = execFileSync(
          "ssh",
          ["-i", keyFile, "-p", m[3]!, "-o", "StrictHostKeyChecking=no", "-o", "UserKnownHostsFile=/dev/null", "-o", "ConnectTimeout=10", "-o", "BatchMode=yes", "-o", "LogLevel=ERROR", `${m[1]}@${m[2]}`, remote],
          { encoding: "utf8", timeout: 40_000, stdio: ["ignore", "pipe", "pipe"] },
        );
        sshOk = true;
        console.log(`  ✔ SSH login works:\n${out.trim().split("\n").map((l) => `      ${l}`).join("\n")}`);
      } catch (e) {
        const err = e as { stderr?: string; message: string };
        if (i === 11) console.log(`  ✖ SSH login FAILED: ${(err.stderr || err.message).trim().split("\n").slice(-1)[0]}`);
        else await sleep(10_000);
      }
    }
  } else console.log(`  ✖ SSH string not in the expected form: ${ssh}`);

  const left = RUN_SECONDS * 1000 - (Date.now() - ranFrom);
  if (left > 0) await sleep(left);

  await step("stop -> machine deleted at the provider -> closed onchain -> unused minutes refunded", async () => {
    const before = await ccOf();
    const s = await api(`/v1/jobs/${jobId}/stop`, { token, method: "POST", body: {} });
    assert.ok(s.status < 300, JSON.stringify(s.body));
    stopped = true;
    const j = await until("job closed", async () => {
      const r = await api<Job>(`/v1/jobs/${jobId}`, { token });
      return r.body.status === "closed" && !!r.body.closedTx && r.body;
    }, 10 * 60_000);
    const refund = (await ccOf()) - before;
    assert.ok(refund > 0n, "expected a refund of unused minutes");
    console.log(`      job ${jobId}: billed ${j.settledMinutes} min, refunded ${formatUnits(refund, 18)} CC, receipt tx ${j.closedTx}`);
  });

  console.log(`\nLive test done (${PROVIDER}). SSH ${sshOk ? "worked" : "did NOT work"}. Check the provider console: no machine may be left.`);
  if (!sshOk) process.exitCode = 2;
} catch (e) {
  console.error(`\n✖ ${(e as Error).message}`);
  process.exitCode = 1;
} finally {
  // Never leave a paid machine behind: ask the backend to stop the job if the test did not get that far.
  if (jobId && !stopped) {
    const s = await api(`/v1/jobs/${jobId}/stop`, { token, method: "POST", body: {} }).catch(() => undefined);
    console.error(`  stop requested for job ${jobId} after the failure (HTTP ${s?.status ?? "no answer"}). CHECK THE PROVIDER CONSOLE.`);
  }
  rmSync(keyDir, { recursive: true, force: true });
}
