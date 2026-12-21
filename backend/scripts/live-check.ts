/**
 * Read-only check that production is live and consistent: web pages, API, deposit quotes and the contracts.
 * Sends no transactions and needs no keys.
 *   node backend/scripts/live-check.ts [deployment file] [api url] [web url]
 */
import { readFileSync } from "node:fs";
import { createPublicClient, formatEther, formatUnits, http, parseAbi, type Abi, type Address } from "viem";

const API = (process.argv[3] ?? "https://api.unitary.cloud").replace(/\/$/, "");
const WEB = (process.argv[4] ?? "https://unitary.cloud").replace(/\/$/, "");
const dep = JSON.parse(readFileSync(process.argv[2] ?? new URL("../../contracts/deployments/robinhoodMainnet.json", import.meta.url), "utf8")) as {
  chainId: number;
  network: string;
  contracts: Record<string, Address>;
  roles?: Record<string, unknown>;
};

let pass = 0;
let fail = 0;
const ok = (name: string, cond: boolean, info = "") => {
  if (cond) pass++;
  else fail++;
  console.log(`${cond ? "PASS" : "FAIL"}  ${name}${info ? `  [${info}]` : ""}`);
};
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;
const j = async (p: string, o?: RequestInit): Promise<{ s: number; b: Json }> => {
  const r = await fetch(API + p, o);
  return { s: r.status, b: await r.json().catch(() => ({})) };
};
const post = (p: string, body: unknown) => j(p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

// ------------------------------------------------------------------ web
const PAGES = ["/", "/app", "/docs", "/docs/quickstart", "/docs/cc", "/docs/buy", "/docs/send", "/docs/rent", "/docs/agents", "/docs/keys", "/docs/earn", "/docs/safety", "/docs/contracts", "/docs/api", "/docs/sdk", "/docs/faq"];
for (const p of PAGES) {
  const r = await fetch(WEB + p);
  ok(`web ${p}`, r.status === 200, String(r.status));
}
ok("web: unknown docs page is 404", (await fetch(`${WEB}/docs/nope`)).status === 404);
const buyPage = await (await fetch(`${WEB}/docs/buy`)).text();
ok("web: token logos are live", buyPage.includes("Tesla logo") && buyPage.includes("NVIDIA logo"));

// ------------------------------------------------------------------ api
const h1 = await j("/health");
await new Promise((r) => setTimeout(r, 6000));
const h2 = await j("/health");
ok("api: health", h1.b.ok === true && h1.b.chainId === dep.chainId, `block ${h2.b.block}`);
ok("api: sees new blocks", BigInt(h2.b.block ?? 0) > BigInt(h1.b.block ?? 0), `+${BigInt(h2.b.block ?? 0) - BigInt(h1.b.block ?? 0)} in 6 s`);

const cfg = (await j("/v1/config")).b;
ok("api: config is this network", cfg.chainId === dep.chainId && cfg.network === dep.network, cfg.network);
ok("api: faucet is off", cfg.faucet === false);
ok("api: payout terms come from the chain", !!cfg.economics, JSON.stringify(cfg.economics));
ok("api: contract addresses match the deployment file", Object.entries(dep.contracts).every(([k, v]) => String(cfg.contracts?.[k]).toLowerCase() === v.toLowerCase()));

type L = { listingId: `0x${string}`; gpu: string; provider: string; available: boolean; ccPerMinute: string; ccPerHour: string };
const listings = (await j("/v1/listings")).b as L[];
const avail = listings.filter((l) => l.available).sort((a, b) => Number(a.ccPerHour) - Number(b.ccPerHour));
ok("api: GPUs listed", listings.length > 0, `${listings.length} listed, ${avail.length} available now`);
ok("api: every listing has a price", listings.every((l) => Number(l.ccPerMinute) > 0));
const sample = avail[0];
if (sample) {
  const q = await post("/v1/quote", { listingId: sample.listingId, minutes: 60 });
  ok("api: job quote", q.s === 200 && Math.abs(Number(q.b.cost) - Number(sample.ccPerHour)) < 0.01, `${sample.gpu}, 60 min = ${q.b.cost} CC`);
}

const assets = (await j("/v1/payments/assets")).b as Array<{ symbol: string }>;
ok("api: payment tokens", assets.length > 0, assets.map((a) => a.symbol).join(", "));
const nobody = "0x000000000000000000000000000000000000dEaD";
const AMOUNT: Record<string, string> = { USDG: "10", ETH: "0.005", TSLA: "0.05", AMZN: "0.05", MSFT: "0.03", NVDA: "0.08", ANT: "0.05", GOOGL: "0.05", META: "0.02", INTC: "0.3" };
for (const a of assets) {
  const amount = AMOUNT[a.symbol] ?? "0.05";
  const r = await post("/v1/payments/quote", { token: a.symbol, amount, recipient: nobody });
  const good = r.s === 200 && Number(r.b.credits) > 0 && Number(r.b.minCredits) <= Number(r.b.credits);
  if (a.symbol === "USDG") ok("api: a USDG deposit has no price impact", r.s === 200 && Number(r.b.priceImpactPct) === 0 && Number(r.b.marketPrice) === 1, `impact ${r.b.priceImpactPct}%, market ${r.b.marketPrice}`);
  ok(`api: deposit quote ${a.symbol}`, good, r.s === 200 ? `${amount} ${a.symbol} = $${Number(r.b.usdValue).toFixed(2)} -> ${Number(r.b.credits).toFixed(0)} CC, impact ${r.b.priceImpactPct}%` : `${r.s} ${JSON.stringify(r.b).slice(0, 140)}`);
}

const stats = await j("/v1/stats");
ok("api: stats", stats.s === 200, JSON.stringify(stats.b));
ok("api: receipts", (await j("/v1/receipts?limit=5")).s === 200);
const n = await post("/v1/auth/nonce", { address: nobody });
ok("api: sign-in message issued", n.s === 200 && String(n.b.message).includes(`Chain ID: ${dep.chainId}`), String(n.b.message).split("\n")[0]);
ok("api: a bad signature is rejected", (await post("/v1/auth/verify", { nonce: n.b.nonce, signature: `0x${"11".repeat(65)}` })).s >= 400);
for (const p of ["/v1/me", "/v1/jobs", "/v1/keys", "/v1/nodes"]) ok(`api: ${p} needs sign-in`, (await j(p)).s === 401);
ok("api: admin overview needs the admin token", [401, 403].includes((await j("/v1/admin/overview")).s));
ok("api: faucet is closed", (await post("/v1/faucet", {})).s >= 400);
const cors = await fetch(`${API}/v1/config`, { headers: { origin: WEB } });
ok("api: CORS allows the web origin", cors.headers.get("access-control-allow-origin") === WEB, String(cors.headers.get("access-control-allow-origin")));
const cors2 = await fetch(`${API}/v1/config`, { headers: { origin: "https://not-unitary.example" } });
ok("api: CORS refuses other origins", cors2.headers.get("access-control-allow-origin") !== "https://not-unitary.example");

// ------------------------------------------------------------------ chain
const pub = createPublicClient({ transport: http(cfg.chain?.rpcUrl) });
const rd = <T>(address: Address, abi: Abi, functionName: string, args: unknown[] = []) => pub.readContract({ address, abi, functionName, args }) as Promise<T>;
ok("chain: RPC is this chain", (await pub.getChainId()) === dep.chainId);
const C = dep.contracts;
for (const [k, a] of Object.entries(C)) ok(`chain: ${k} has code`, ((await pub.getCode({ address: a })) ?? "0x").length > 2, a);

const erc = parseAbi(["function totalSupply() view returns (uint256)", "function decimals() view returns (uint8)", "function symbol() view returns (string)"]);
const supply = await rd<bigint>(C.ComputeCredit, erc, "totalSupply");
ok("chain: CC token", (await rd<string>(C.ComputeCredit, erc, "symbol")) === "CC" && (await rd<number>(C.ComputeCredit, erc, "decimals")) === 18, `total supply ${formatUnits(supply, 18)} CC`);

const pricing = parseAbi(["function usdgPerCredit() view returns (uint256)", "function getListing(bytes32) view returns ((uint256 ccPerMinute, uint256 nodeId, bool active))"]);
ok("chain: 1 CC = $0.01", (await rd<bigint>(C.PricingConfig, pricing, "usdgPerCredit")) === 10_000n);
if (sample) {
  try {
    const l = await rd<{ ccPerMinute: bigint; active: boolean }>(C.PricingConfig, pricing, "getListing", [sample.listingId]);
    ok("chain: listing price matches the API", l.active && Math.abs(Number(formatUnits(l.ccPerMinute, 18)) - Number(sample.ccPerMinute)) < 1e-6, `${sample.gpu}: ${formatUnits(l.ccPerMinute, 18)} CC/min`);
  } catch (e) {
    ok("chain: listing price matches the API", false, (e as Error).message.slice(0, 120));
  }
}

const pausable = parseAbi(["function paused() view returns (bool)"]);
for (const k of ["CreditVault", "PaymentRouter", "JobEscrow", "PayoutVault"]) {
  const p = await rd<boolean>(C[k], pausable, "paused").catch(() => undefined);
  ok(`chain: ${k} is not paused`, p === false, p === undefined ? "no paused() on this contract" : "");
}

const vault = parseAbi(["function minPurchase() view returns (uint256)", "function depositCap() view returns (uint256)", "function remainingCap() view returns (uint256)", "function totalDeposited() view returns (uint256)"]);
const [minP, cap, left, used] = await Promise.all([
  rd<bigint>(C.CreditVault, vault, "minPurchase"),
  rd<bigint>(C.CreditVault, vault, "depositCap"),
  rd<bigint>(C.CreditVault, vault, "remainingCap"),
  rd<bigint>(C.CreditVault, vault, "totalDeposited"),
]);
ok("chain: deposits have room under the cap", left > 0n, `min $${formatUnits(minP, 6)}, cap $${formatUnits(cap, 6)}, used $${formatUnits(used, 6)}, left $${formatUnits(left, 6)}`);

// Hot wallets need gas to settle jobs, grant bonuses and push prices.
for (const [role, addr] of Object.entries(dep.roles ?? {})) {
  if (typeof addr !== "string" || !addr.startsWith("0x")) continue;
  const bal = await pub.getBalance({ address: addr as Address });
  if (["settler", "bonusGranter", "oracle", "rateSetter"].includes(role)) ok(`chain: gas in the ${role} wallet`, bal > 200_000_000_000_000n, `${formatEther(bal)} ETH`);
  else console.log(`info  ${role}: ${formatEther(bal)} ETH`);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
