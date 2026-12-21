// UNTR deposits, end to end, with the real backend code on a local fork of mainnet. Nothing reaches the real chain.
// Real state: the live Unitary contracts, the real UNTR token and its real Uniswap v4 pool, the real ETH/USDG pool.
// Local only: UntrVault (deployed on the fork), the admin's two role grants (the admin is impersonated), the UNTR in
// the test wallet (moved out of the pool on the fork), and the price pump in step 7 (written into the fork's storage).
//
//   Terminal 1: cd contracts && npx hardhat node --fork https://rpc.mainnet.chain.robinhood.com --chain-id 4663 --port 8546
//   Terminal 2: cd backend && node --env-file=.env.e2e scripts/untr-fork-check.ts
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createPublicClient, createTestClient, createWalletClient, encodeAbiParameters, formatUnits, getAddress, http, keccak256, parseAbi, parseEther, parseUnits, toHex, zeroHash, type Address, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { loadConfig } from "../src/config.ts";
import { ABI, connectChain } from "../src/chain.ts";
import { openDb } from "../src/db.ts";
import { makeLogger, type Ctx } from "../src/context.ts";
import { SecretBox } from "../src/crypto.ts";
import { indexOnce } from "../src/services/indexer.ts";
import { paymentAssets, quoteDeposit, QuoteError } from "../src/services/payments.ts";
import { sampleUntrPrice, untrOverview, untrStats } from "../src/services/untr.ts";

const here = dirname(fileURLToPath(import.meta.url));
const FORK = process.env.FORK_RPC_URL ?? "http://127.0.0.1:8546";
const UNTR = "0x638d22df6f049a1c56abe9ab0e72a561a14a8680" as Address;
const PM = "0x8366a39cc670b4001a1121b8f6a443a643e40951" as Address;
const POOL_ID = "0x3e3f2c3eca89d3a1f14c7566f7f1a8055433d7a23eef7792af79fc4e0f92bf3d" as Hex;
// Hardhat's public dev accounts (funded on the fork only).
const DEPLOYER = privateKeyToAccount("0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80");
const USER = privateKeyToAccount("0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6");

const chain = { id: 4663, name: "mainnet fork", nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 }, rpcUrls: { default: { http: [FORK] } } };
const pc = createPublicClient({ chain, transport: http(FORK, { timeout: 60_000 }) });
const test = createTestClient({ chain, mode: "hardhat", transport: http(FORK, { timeout: 60_000 }) });
const wallet = (account: ReturnType<typeof privateKeyToAccount> | Address) => createWalletClient({ chain, account, transport: http(FORK, { timeout: 60_000 }) });

assert.equal(await pc.getChainId(), 4663, "the fork must report chain 4663");
// A real node does not know hardhat_metadata: this is what guarantees we are on a local fork.
await pc.request({ method: "hardhat_metadata" } as never).catch(() => {
  throw new Error(`${FORK} is not a Hardhat fork. This script only runs against a local fork.`);
});

// Reads at the fork block itself fail (the fork has no hardfork history for it); one local block later they work.
await test.mine({ blocks: 1 });

const stop: Array<() => Promise<void>> = [];
// Everything below is undone at the end, pass or fail, so the fork can be reused for another run.
const snapshot = await test.snapshot();
const cleanup = async () => {
  for (const s of stop) await s().catch(() => undefined);
  await test.revert({ id: snapshot }).catch(() => undefined);
};
process.on("uncaughtException", async (e) => {
  console.error(e);
  await cleanup();
  process.exit(1);
});

let n = 0;
const step = async (name: string, fn: () => Promise<string | void>) => {
  const note = await fn();
  console.log(`  ✔ ${++n}. ${name}${note ? `\n        ${note}` : ""}`);
};
const mined = async (hash: Hex) => {
  const r = await pc.waitForTransactionReceipt({ hash });
  assert.equal(r.status, "success");
  return r;
};
const erc20 = parseAbi(["function balanceOf(address) view returns (uint256)", "function totalSupply() view returns (uint256)", "function approve(address,uint256) returns (bool)", "function transfer(address,uint256) returns (bool)"]);
const acl = parseAbi(["function hasRole(bytes32,address) view returns (bool)", "function grantRole(bytes32,address)"]);
const read = <T>(address: Address, functionName: string, args: unknown[] = [], abi: unknown = erc20) => pc.readContract({ address, abi, functionName, args } as never) as Promise<T>;
async function as(who: Address, fn: (w: ReturnType<typeof wallet>) => Promise<Hex>) {
  await test.impersonateAccount({ address: who });
  await test.setBalance({ address: who, value: parseEther("1") });
  await mined(await fn(wallet(who)));
  await test.stopImpersonatingAccount({ address: who });
}

const live = JSON.parse(readFileSync(join(here, "../../contracts/deployments/robinhoodMainnet.json"), "utf8"));
const C = live.contracts as Record<string, Address>;
const signerKey = generatePrivateKey();
const signer = privateKeyToAccount(signerKey);
let vault: Address;
let ctx: Ctx;

console.log(`\nUNTR backend check on a local fork of mainnet at block ${await pc.getBlockNumber()}\n`);

await step("deploy UntrVault on the fork and have the live admin grant its two roles", async () => {
  let admin: Address | undefined;
  for (const a of new Set(Object.values(live.roles as Record<string, Address>).map((x) => getAddress(x)))) if (await read<boolean>(C.ComputeCredit, "hasRole", [zeroHash, a], acl)) admin = a;
  assert.ok(admin, "found the live admin of ComputeCredit");
  const art = JSON.parse(readFileSync(join(here, "../../contracts/artifacts/contracts/UntrVault.sol/UntrVault.json"), "utf8"));
  const cc = (v: string) => parseUnits(v, 18);
  // $0.00002 per UNTR ceiling, min 100 CC, max 11,000 per deposit, 20,000 a day, 50,000 in total, +10% bonus.
  const limits = { maxCreditsPerUntr: parseUnits("0.00002", 18) * 100n, minCredits: cc("100"), maxCredits: cc("11000"), dailyCap: cc("20000"), totalCap: cc("50000"), bonusBps: 1000n };
  const hash = await wallet(DEPLOYER).deployContract({ abi: art.abi, bytecode: art.bytecode, args: [admin, UNTR, C.ComputeCredit, C.BonusLedger, signer.address, limits] });
  vault = (await mined(hash)).contractAddress as Address;
  await as(admin!, (w) => w.writeContract({ address: C.ComputeCredit, abi: acl, functionName: "grantRole", args: [keccak256(toHex("MINTER_ROLE")), vault] }));
  await as(admin!, (w) => w.writeContract({ address: C.BonusLedger, abi: acl, functionName: "grantRole", args: [keccak256(toHex("GRANTER_ROLE")), vault] }));
  return `vault ${vault}, admin ${admin}`;
});

await step("start the backend services against the fork (real contracts, real pools)", async () => {
  const dir = mkdtempSync(join(tmpdir(), "untr-fork-"));
  const file = join(dir, "deployment.json");
  const head = await pc.getBlockNumber();
  writeFileSync(file, JSON.stringify({ ...live, startBlock: head.toString(), contracts: { ...C, UNTR, UntrVault: vault }, untr: { poolManager: PM, poolId: POOL_ID }, roles: { ...live.roles, quoteSigner: signer.address } }));
  const cfg = loadConfig({ ...process.env, RPC_URL: FORK, DEPLOYMENT_FILE: file, DATA_DIR: "memory", UNTR_QUOTE_SIGNER_PRIVATE_KEY: signerKey, UNTR_MIN_SAMPLES: "3", INDEXER_BATCH_BLOCKS: "500" });
  const db = await openDb(cfg);
  stop.push(() => db.close());
  ctx = { cfg, db, chain: connectChain(cfg), box: new SecretBox(cfg.KEY_ENCRYPTION_KEY), providers: new Map(), log: process.env.VERBOSE ? makeLogger() : () => undefined };
  assert.ok(paymentAssets(ctx).some((a) => a.symbol === "UNTR" && a.kind === "untr"), "UNTR is offered as a payment asset");
});

await step("no quote until the price window has enough samples", async () => {
  await assert.rejects(quoteDeposit(ctx, "UNTR", "5000000", USER.address), (e: Error) => e instanceof QuoteError && /warming up/.test(e.message));
  for (let i = 0; i < 3; i++) await sampleUntrPrice(ctx);
});

let q: Awaited<ReturnType<typeof quoteDeposit>>;
await step("Review 5,000,000 UNTR at the real pool price", async () => {
  await as(PM, (w) => w.writeContract({ address: UNTR, abi: erc20, functionName: "transfer", args: [USER.address, parseUnits("100000000", 18)] }));
  q = await quoteDeposit(ctx, "UNTR", "5000000", USER.address);
  assert.equal(q.tx.abi, "UntrVault");
  assert.equal(q.minCredits, q.credits, "credits are exact, there is no slippage");
  assert.equal(Number(q.bonusCredits), Number(q.credits) / 10);
  assert.ok(Number(q.usdValue) > 1 && Number(q.usdValue) < 200, `value looks like a real price: $${q.usdValue}`);
  if (process.env.VERBOSE) console.log(q);
  assert.ok(Number(q.pricePerToken) < Number(q.marketPrice) && Number(q.priceImpactPct) > 0.5 && Number(q.priceImpactPct) < 10, "the quote is below spot by the fee haircut and this size's price impact");
  return `$${q.usdValue} at $${q.pricePerToken} per UNTR (pool spot $${q.marketPrice}, impact ${q.priceImpactPct}%) -> ${q.credits} CC + ${q.bonusCredits} bonus`;
});

await step("the user signs: UNTR is burned and exactly the reviewed credits and bonus arrive", async () => {
  const [supply, ccBefore, bonusBefore] = [await read<bigint>(UNTR, "totalSupply"), await read<bigint>(C.ComputeCredit, "balanceOf", [USER.address]), await read<bigint>(C.BonusLedger, "available", [USER.address], ABI.BonusLedger)];
  await mined(await wallet(USER).writeContract({ address: UNTR, abi: erc20, functionName: "approve", args: [q.tx.approve!.spender, BigInt(q.tx.approve!.amount)] }));
  const a = q.tx.args;
  await mined(await wallet(USER).writeContract({ address: q.tx.to, abi: ABI.UntrVault, functionName: "deposit", args: [BigInt(a[0]), BigInt(a[1]), BigInt(a[2]), a[3], a[4]] }));
  assert.equal(supply - (await read<bigint>(UNTR, "totalSupply")), parseUnits("5000000", 18), "supply fell by the deposit");
  assert.equal(formatUnits((await read<bigint>(C.ComputeCredit, "balanceOf", [USER.address])) - ccBefore, 18), q.credits, "credited = reviewed");
  assert.equal(formatUnits((await read<bigint>(C.BonusLedger, "available", [USER.address], ABI.BonusLedger)) - bonusBefore, 18), q.bonusCredits);
  await assert.rejects(wallet(USER).writeContract({ address: q.tx.to, abi: ABI.UntrVault, functionName: "deposit", args: [BigInt(a[0]), BigInt(a[1]), BigInt(a[2]), a[3], a[4]] }), /QuoteUsed/);
});

await step("the indexer records the deposit, and stats and the admin overview show the burn", async () => {
  await indexOnce(ctx);
  const row = await ctx.db.one<{ wallet: string; untr_amount: string; credits: string }>("SELECT wallet, untr_amount::text, credits::text FROM untr_deposits");
  assert.equal(row?.wallet, USER.address.toLowerCase());
  assert.equal(BigInt(row!.untr_amount.split(".")[0]), parseUnits("5000000", 18));
  const s = await untrStats(ctx);
  assert.equal(s?.untrBurned, "5000000");
  const o = await untrOverview(ctx);
  assert.equal(o?.enabled, true);
  assert.equal(o?.untrBurned, "5000000");
  return `burned ${s?.untrBurned} UNTR, supply ${s?.untrSupply}; issued today ${o?.ccIssuedToday} of ${o?.dailyCapCC} CC`;
});

await step("a pumped pool price does not raise the quote; a dumped price lowers it", async () => {
  const before = await quoteDeposit(ctx, "UNTR", "5000000", USER.address);
  const slot = toHex(BigInt(keccak256(encodeAbiParameters([{ type: "bytes32" }, { type: "uint256" }], [POOL_ID, 6n]))), { size: 32 });
  const slot0 = BigInt(await pc.readContract({ address: PM, abi: parseAbi(["function extsload(bytes32) view returns (bytes32)"]), functionName: "extsload", args: [slot] }));
  const mask = (1n << 160n) - 1n;
  const sqrt = slot0 & mask;
  const setSqrt = (v: bigint) => test.setStorageAt({ address: PM, index: slot, value: toHex((slot0 & ~mask) | v, { size: 32 }) });
  // The pool price is UNTR per ETH, so a lower sqrt price means UNTR is worth more. Halving it is a 4x pump.
  await setSqrt(sqrt / 2n);
  const pumped = await quoteDeposit(ctx, "UNTR", "5000000", USER.address).finally(() => setSqrt(sqrt));
  // Pumped, the quote is capped at the median price. That is the normal quote without its own price impact, so it
  // may sit a little above it (the impact of this size), never anywhere near 4x.
  assert.ok(Number(pumped.credits) <= Number(before.credits) * 1.03, `pumped quote ${pumped.credits} must stay at the median, near ${before.credits}`);
  await setSqrt(sqrt * 2n); // 4x dump
  const dumped = await quoteDeposit(ctx, "UNTR", "5000000", USER.address).finally(() => setSqrt(sqrt));
  assert.ok(Number(dumped.credits) < Number(before.credits) * 0.3, `dumped quote ${dumped.credits} follows the lower price`);
  await setSqrt(sqrt);
  return `normal ${before.credits} CC, after a 4x pump ${pumped.credits} CC, after a 4x dump ${dumped.credits} CC`;
});

await step("limits are explained to the user before anything is signed", async () => {
  await assert.rejects(quoteDeposit(ctx, "UNTR", "1000", USER.address), (e: Error) => e instanceof QuoteError && /smallest UNTR deposit/.test(e.message));
  await assert.rejects(quoteDeposit(ctx, "UNTR", "90000000", USER.address), (e: Error) => e instanceof QuoteError && /most one UNTR deposit/.test(e.message));
});

await cleanup();
console.log(`\nAll ${n} steps passed on the fork. Nothing was sent to mainnet.\n`);
process.exit(0);
