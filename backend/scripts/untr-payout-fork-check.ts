// Earnings paid in UNTR, end to end, with the real backend code on a local fork of mainnet. Nothing reaches the real chain.
// Real state: the live Unitary contracts, the real UNTR token and its real Uniswap v4 pool, the real ETH/USDG pool.
// Local only: UntrPayout (deployed on the fork), the UNTR and USDG handed out on the fork (moved out of the pool
// manager), the supplier's claimed-USDG record, and the price moves in step 6 (written into the fork's storage).
//
//   Terminal 1: cd contracts && npx hardhat node --fork https://rpc.mainnet.chain.robinhood.com --chain-id 4663 --port 8546
//   Terminal 2: cd backend && node --env-file=.env.e2e scripts/untr-payout-fork-check.ts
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
import { sampleUntrPrice, UntrError } from "../src/services/untr.ts";
import { quoteUntrPayout, untrPayoutOverview, untrPayoutStatus } from "../src/services/untr-payout.ts";

const here = dirname(fileURLToPath(import.meta.url));
const FORK = process.env.FORK_RPC_URL ?? "http://127.0.0.1:8546";
const UNTR = "0x638d22df6f049a1c56abe9ab0e72a561a14a8680" as Address;
const PM = "0x8366a39cc670b4001a1121b8f6a443a643e40951" as Address;
const POOL_ID = "0x3e3f2c3eca89d3a1f14c7566f7f1a8055433d7a23eef7792af79fc4e0f92bf3d" as Hex;
// Hardhat's public dev accounts (funded on the fork only).
const DEPLOYER = privateKeyToAccount("0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80");
const USER = privateKeyToAccount("0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6");
const OTHER = privateKeyToAccount("0x47e179ec197488593b187f80a00eb0da91f1b9d0b13f8733639f19c30a34926a");

const chain = { id: 4663, name: "mainnet fork", nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 }, rpcUrls: { default: { http: [FORK] } } };
const pc = createPublicClient({ chain, transport: http(FORK, { timeout: 60_000 }) });
const test = createTestClient({ chain, mode: "hardhat", transport: http(FORK, { timeout: 60_000 }) });
const wallet = (account: ReturnType<typeof privateKeyToAccount> | Address) => createWalletClient({ chain, account, transport: http(FORK, { timeout: 60_000 }) });

assert.equal(await pc.getChainId(), 4663, "the fork must report chain 4663");
// A real node does not know hardhat_metadata: this is what guarantees we are on a local fork.
await pc.request({ method: "hardhat_metadata" } as never).catch(() => {
  throw new Error(`${FORK} is not a Hardhat fork. This script only runs against a local fork.`);
});
await test.mine({ blocks: 1 });

const stop: Array<() => Promise<void>> = [];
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
const erc20 = parseAbi(["function balanceOf(address) view returns (uint256)", "function approve(address,uint256) returns (bool)", "function transfer(address,uint256) returns (bool)"]);
const acl = parseAbi(["function hasRole(bytes32,address) view returns (bool)"]);
const read = <T>(address: Address, functionName: string, args: unknown[] = [], abi: unknown = erc20) => pc.readContract({ address, abi, functionName, args } as never) as Promise<T>;
async function as(who: Address, fn: (w: ReturnType<typeof wallet>) => Promise<Hex>) {
  await test.impersonateAccount({ address: who });
  await test.setBalance({ address: who, value: parseEther("1") });
  await mined(await fn(wallet(who)));
  await test.stopImpersonatingAccount({ address: who });
}
const rejects = (p: Promise<unknown>, re: RegExp) => assert.rejects(p, (e: Error) => e instanceof UntrError && re.test(e.message));

const live = JSON.parse(readFileSync(join(here, "../../contracts/deployments/robinhoodMainnet.json"), "utf8"));
const C = live.contracts as Record<string, Address>;
const treasury = getAddress(live.roles.treasury);
const signerKey = generatePrivateKey();
const signer = privateKeyToAccount(signerKey);
const usd = (v: string) => parseUnits(v, 6);
// The floor a real deploy would use, from the environment, so this run rehearses the real settings.
const FLOOR = process.env.UNTR_PAYOUT_MIN_USD_PER_UNTR ?? "0.000001";
const MAX = process.env.UNTR_PAYOUT_MAX_USDG ?? "100";
const DAILY = process.env.UNTR_PAYOUT_DAILY_CAP_USDG ?? "500";
let payout: Address;
let ctx: Ctx;

console.log(`\nUNTR payout check on a local fork of mainnet at block ${await pc.getBlockNumber()}\n`);

await step("deploy UntrPayout on the fork and fund it with UNTR", async () => {
  let admin: Address | undefined;
  for (const a of new Set(Object.values(live.roles as Record<string, Address>).map((x) => getAddress(x)))) if (await read<boolean>(C.ComputeCredit, "hasRole", [zeroHash, a], acl)) admin = a;
  assert.ok(admin, "found the live admin of ComputeCredit");
  const art = JSON.parse(readFileSync(join(here, "../../contracts/artifacts/contracts/UntrPayout.sol/UntrPayout.json"), "utf8"));
  const limits = { maxUntrPerUsdgUnit: 10n ** 30n / parseUnits(FLOOR, 18), minUsdg: usd("1"), maxUsdg: usd(MAX), dailyCapUsdg: usd(DAILY) };
  payout = (await mined(await wallet(DEPLOYER).deployContract({ abi: art.abi, bytecode: art.bytecode, args: [admin, C.USDG, UNTR, treasury, signer.address, limits] }))).contractAddress as Address;
  await as(PM, (w) => w.writeContract({ address: UNTR, abi: erc20, functionName: "transfer", args: [payout, parseUnits("100000000", 18)] }));
  for (const who of [USER.address, OTHER.address]) await as(PM, (w) => w.writeContract({ address: C.USDG, abi: erc20, functionName: "transfer", args: [who, usd("1000")] }));
  return `UntrPayout ${payout}, floor $${FLOOR} per UNTR, $${MAX} a payout, $${DAILY} a day`;
});

await step("start the backend services against the fork (real contracts, real pools)", async () => {
  const file = join(mkdtempSync(join(tmpdir(), "untr-payout-fork-")), "deployment.json");
  const head = await pc.getBlockNumber();
  writeFileSync(file, JSON.stringify({ ...live, startBlock: head.toString(), contracts: { ...C, UNTR, UntrPayout: payout }, untr: { poolManager: PM, poolId: POOL_ID }, roles: { ...live.roles, quoteSigner: signer.address } }));
  const cfg = loadConfig({ ...process.env, RPC_URL: FORK, DEPLOYMENT_FILE: file, DATA_DIR: "memory", UNTR_QUOTE_SIGNER_PRIVATE_KEY: signerKey, UNTR_MIN_SAMPLES: "3", INDEXER_BATCH_BLOCKS: "500" });
  const db = await openDb(cfg);
  stop.push(() => db.close());
  ctx = { cfg, db, chain: connectChain(cfg), box: new SecretBox(cfg.KEY_ENCRYPTION_KEY), providers: new Map(), log: process.env.VERBOSE ? makeLogger() : () => undefined };
  for (let i = 0; i < 3; i++) await sampleUntrPrice(ctx);
  const st = await untrPayoutStatus(ctx, USER.address);
  assert.ok(st?.available && st.open, "the payout is open");
  assert.equal(st.convertibleUsdg, "0");
  return `open, $1 buys about ${Number(st.untrPerUsd).toLocaleString("en-US", { maximumFractionDigits: 0 })} UNTR`;
});

await step("a wallet that earned nothing gets no quote, even if it holds USDG", async () => {
  await rejects(quoteUntrPayout(ctx, OTHER.address, "50"), /earned by renting out a GPU/);
});

// The supplier's USDG claim, as the indexer records PayoutVault.ClaimedUSDG.
const claim = (wallet: Address, usdg: string, id: number) =>
  ctx.db.query("INSERT INTO supplier_earnings (tx_hash, log_index, supplier, kind, amount, paid) VALUES ($1, 0, $2, 'claimed_usdg', $3, $4)", [`0xclaim${id}`, wallet.toLowerCase(), (usd(usdg) * 10n ** 14n).toString(), usd(usdg).toString()]);

let q: Awaited<ReturnType<typeof quoteUntrPayout>>;
await step("a supplier who claimed $60 of USDG is quoted UNTR for $50 at the real pool price", async () => {
  await claim(USER.address, "60", 1);
  assert.equal((await untrPayoutStatus(ctx, USER.address))?.convertibleUsdg, "60");
  q = await quoteUntrPayout(ctx, USER.address, "50");
  // A second quote counts the first one as held, so one claim cannot be quoted twice over.
  await rejects(quoteUntrPayout(ctx, USER.address, "50"), /Only \$10\.00 of your claimed earnings/);
  return `$${q.usdg} -> ${Number(q.untr).toLocaleString("en-US", { maximumFractionDigits: 0 })} UNTR at $${Number(q.pricePerUntr).toFixed(9)} per UNTR`;
});

await step("the supplier signs: the USDG reaches the treasury and exactly the quoted UNTR arrives", async () => {
  const [tBefore, uBefore] = [await read<bigint>(C.USDG, "balanceOf", [treasury]), await read<bigint>(UNTR, "balanceOf", [USER.address])];
  const a = q.tx.args;
  const convert = () => wallet(USER).writeContract({ address: q.tx.to, abi: ABI.UntrPayout, functionName: "convert", args: [BigInt(a[0]), BigInt(a[1]), BigInt(a[2]), a[3], a[4]] });
  await mined(await wallet(USER).writeContract({ address: q.tx.approve.token, abi: erc20, functionName: "approve", args: [q.tx.approve.spender, BigInt(q.tx.approve.amount)] }));
  await mined(await convert());
  assert.equal((await read<bigint>(C.USDG, "balanceOf", [treasury])) - tBefore, usd("50"), "the treasury received the USDG");
  assert.equal((await read<bigint>(UNTR, "balanceOf", [USER.address])) - uBefore, parseUnits(q.untr, 18), "the supplier received exactly the quoted UNTR");
  await assert.rejects(convert(), /QuoteUsed|revert/, "a quote cannot be used twice");
  // Another wallet cannot use a quote signed for the supplier.
  await mined(await wallet(OTHER).writeContract({ address: C.USDG, abi: erc20, functionName: "approve", args: [payout, usd("50")] }));
  const q2 = await quoteUntrPayout(ctx, USER.address, "5");
  const b = q2.tx.args;
  await assert.rejects(wallet(OTHER).writeContract({ address: payout, abi: ABI.UntrPayout, functionName: "convert", args: [BigInt(b[0]), BigInt(b[1]), BigInt(b[2]), b[3], b[4]] }), /BadSignature|revert/);

  await test.mine({ blocks: ctx.cfg.CONFIRMATIONS + 1 });
  await indexOnce(ctx);
  const row = await ctx.db.one<{ usdg_amount: string }>("SELECT usdg_amount::text FROM untr_payouts WHERE wallet = $1", [USER.address.toLowerCase()]);
  assert.equal(BigInt(row!.usdg_amount.split(".")[0]), usd("50"), "the indexer recorded the payout");
  const o = await untrPayoutOverview(ctx);
  assert.equal(o?.totalUsdgIn, "50");
  return `paid ${o?.totalUntrOut} UNTR for $${o?.totalUsdgIn}; ${o?.untrAvailable} UNTR left in the contract`;
});

await step("a dumped pool price does not raise the UNTR paid; a pumped price lowers it", async () => {
  await claim(USER.address, "400", 2);
  const amount = async () => Number((await quoteUntrPayout(ctx, USER.address, "20")).untr);
  const before = await amount();
  const slot = toHex(BigInt(keccak256(encodeAbiParameters([{ type: "bytes32" }, { type: "uint256" }], [POOL_ID, 6n]))), { size: 32 });
  const slot0 = BigInt(await pc.readContract({ address: PM, abi: parseAbi(["function extsload(bytes32) view returns (bytes32)"]), functionName: "extsload", args: [slot] }));
  const mask = (1n << 160n) - 1n;
  const sqrt = slot0 & mask;
  const setSqrt = (v: bigint) => test.setStorageAt({ address: PM, index: slot, value: toHex((slot0 & ~mask) | v, { size: 32 }) });
  // The pool price is UNTR per ETH: a higher sqrt price means UNTR is cheaper. Doubling it is a 4x dump.
  await setSqrt(sqrt * 2n);
  const dumped = await amount().finally(() => setSqrt(sqrt));
  assert.ok(dumped <= before * 1.03, `after a dump the payout ${dumped} must stay at the median, near ${before}`);
  await setSqrt(sqrt / 2n); // 4x pump: UNTR costs more, so the same USDG buys less
  const pumped = await amount().finally(() => setSqrt(sqrt));
  assert.ok(pumped < before * 0.3, `after a pump the payout ${pumped} follows the higher price`);
  await setSqrt(sqrt);
  const f = (v: number) => v.toLocaleString("en-US", { maximumFractionDigits: 0 });
  return `$20 pays ${f(before)} UNTR normally, ${f(dumped)} after a 4x dump, ${f(pumped)} after a 4x pump`;
});

await step("limits are explained to the supplier before anything is signed", async () => {
  await rejects(quoteUntrPayout(ctx, USER.address, "0.5"), /smallest UNTR payout/);
  await rejects(quoteUntrPayout(ctx, USER.address, String(Number(MAX) + 1)), /most one UNTR payout/);
  await rejects(quoteUntrPayout(ctx, USER.address, "abc"), /valid amount/);
});

await cleanup();
console.log(`\nAll ${n} steps passed on the fork. Nothing was sent to mainnet.\n`);
process.exit(0);
