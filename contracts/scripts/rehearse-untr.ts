// UNTR deposit rehearsal on an in-memory fork of mainnet. NOTHING is sent to the real chain and no real key is used.
// It runs against the real state: the live Unitary contracts, the real UNTR token and the real admin wallet
// (impersonated on the fork). It deploys UntrVault, has the admin grant its two roles, does a real deposit and
// checks that the UNTR supply fell and the credits and bonus arrived, then tries every way to cheat it.
//   npx hardhat run scripts/rehearse-untr.ts --network mainnetFork
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { network } from "hardhat";
import { formatUnits, getAddress, keccak256, parseAbi, parseEther, parseUnits, toHex, type Address } from "viem";
import { deployUntr, untrLimitsArg, ROLES, type UntrLimits } from "./deploy-lib.js";
import { UNTR } from "./payment-assets.js";

const { viem, networkName, networkHelpers } = await network.getOrCreate();
if (networkName !== "mainnetFork") throw new Error("Run with --network mainnetFork (this script is a rehearsal only)");
const pc = await viem.getPublicClient();
assert.equal(await pc.getChainId(), 4663);
// Reads at the fork block itself fail (the fork has no hardfork history for it); one local block later they work.
await networkHelpers.mine();
const live = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../deployments/robinhoodMainnet.json"), "utf8"));
const contracts = live.contracts as Record<string, Address>;
// The admin is whoever holds DEFAULT_ADMIN_ROLE on the live CC token today. The deployment file records the deployer,
// which handed its rights over after launch, so ask the chain instead of trusting the file.
let ADMIN = getAddress(live.roles.admin);
{
  const cc = await viem.getContractAt("ComputeCredit", contracts.ComputeCredit);
  const holders: Address[] = [];
  for (const a of new Set(Object.values(live.roles as Record<string, Address>).map((x) => getAddress(x)))) if (await cc.read.hasRole([`0x${"00".repeat(32)}`, a])) holders.push(a);
  if (holders.length !== 1) throw new Error(`Expected exactly one known admin of ComputeCredit, found ${holders.length}: ${holders.join(", ")}`);
  ADMIN = holders[0];
  console.log(`Live admin of ComputeCredit: ${ADMIN}`);
}
const [deployer, signer, user, other, rogue] = await viem.getWalletClients();
const U = user.account.address;

const tx = async (p: Promise<`0x${string}`>) => {
  const r = await pc.waitForTransactionReceipt({ hash: await p });
  assert.equal(r.status, "success");
  return r;
};
let n = 0;
const step = async (name: string, fn: () => Promise<string | void>) => {
  const note = await fn();
  console.log(`  ✔ ${++n}. ${name}${note ? `\n        ${note}` : ""}`);
};
const fails = async (p: Promise<unknown>, error: string) =>
  assert.rejects(p, (e: Error) => {
    assert.ok(e.message.includes(error), `expected ${error}, got: ${e.message.slice(0, 300)}`);
    return true;
  });

const untrAbi = parseAbi([
  "function balanceOf(address) view returns (uint256)",
  "function totalSupply() view returns (uint256)",
  "function approve(address,uint256) returns (bool)",
  "function transfer(address,uint256) returns (bool)",
  "function symbol() view returns (string)",
]);
const untr = (fn: "balanceOf" | "totalSupply", args: Address[] = []) => pc.readContract({ address: UNTR.address, abi: untrAbi, functionName: fn, args } as never) as Promise<bigint>;
const T = (n: number | string) => parseUnits(String(n), 18);

console.log(`\nUNTR deposit rehearsal on a fork of chain 4663 at block ${await pc.getBlockNumber()} (in memory only)\n`);

// A price a little above today's market, so the numbers look like the real thing: 1 UNTR = $0.000007.
const PRICE_USD = "0.000007";
const LIMITS: UntrLimits = { maxUsdPerUntr: "0.00002", minCredits: 100n, maxCredits: 11_000n, dailyCapCredits: 20_000n, totalCapCredits: 30_000n, bonusBps: 1000 };
/** Credits (18 decimals) for an amount of UNTR at PRICE_USD: usd * 100. */
const creditsFor = (untrAmount: bigint, usd = PRICE_USD) => (untrAmount * parseUnits(usd, 18) * 100n) / 10n ** 18n;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let vault: any, vaultU: any, cc: any, bonus: any;
let vaultAddr: Address;

await step("the real UNTR token is what the doc says", async () => {
  assert.equal(await pc.readContract({ address: UNTR.address, abi: untrAbi, functionName: "symbol" }), "UNTR");
  const supply = await untr("totalSupply");
  assert.ok(supply <= T(1_000_000_000));
  return `total supply ${formatUnits(supply, 18)} UNTR`;
});

await step("deploy UntrVault from a wallet that is not the admin: it gets no rights and cannot mint yet", async () => {
  const d = await deployUntr(viem, contracts, ADMIN, { token: UNTR.address, quoteSigner: signer.account.address, limits: LIMITS });
  vaultAddr = d.contracts.UntrVault;
  vault = await viem.getContractAt("UntrVault", vaultAddr);
  vaultU = await viem.getContractAt("UntrVault", vaultAddr, { client: { wallet: user } });
  cc = await viem.getContractAt("ComputeCredit", contracts.ComputeCredit);
  bonus = await viem.getContractAt("BonusLedger", contracts.BonusLedger);
  assert.equal(d.pendingGrants.length, 2, "the deployer is not the admin, so both grants are left for the admin");
  assert.equal(await vault.read.hasRole([`0x${"00".repeat(32)}`, deployer.account.address]), false);
  assert.equal(await vault.read.hasRole([`0x${"00".repeat(32)}`, ADMIN]), true);
  assert.equal(await cc.read.hasRole([ROLES.MINTER, vaultAddr]), false);
  return `vault ${vaultAddr}`;
});

await step("give the test user real UNTR (taken from the pool on the fork)", async () => {
  const PM = "0x8366a39cc670b4001a1121b8f6a443a643e40951" as Address;
  await networkHelpers.impersonateAccount(PM);
  await networkHelpers.setBalance(PM, parseEther("1"));
  const pm = await viem.getWalletClient(PM);
  await tx(pm.writeContract({ address: UNTR.address, abi: untrAbi, functionName: "transfer", args: [U, T(200_000_000)] }));
  await tx(pm.writeContract({ address: UNTR.address, abi: untrAbi, functionName: "transfer", args: [other.account.address, T(50_000_000)] }));
  await networkHelpers.stopImpersonatingAccount(PM);
  await tx(user.writeContract({ address: UNTR.address, abi: untrAbi, functionName: "approve", args: [vaultAddr, T(200_000_000)] }));
  await tx(other.writeContract({ address: UNTR.address, abi: untrAbi, functionName: "approve", args: [vaultAddr, T(50_000_000)] }));
});

let nonceN = 0;
/** What the backend does: sign the quote for this user. */
async function quote(o: { who?: Address; untrAmount: bigint; credits?: bigint; deadline?: bigint; by?: typeof signer; nonce?: `0x${string}` }) {
  const now = (await pc.getBlock()).timestamp;
  const q = {
    user: o.who ?? U,
    untrAmount: o.untrAmount,
    credits: o.credits ?? creditsFor(o.untrAmount),
    deadline: o.deadline ?? now + 120n,
    nonce: o.nonce ?? keccak256(toHex(`rehearsal-${++nonceN}`)),
  };
  const signature = await (o.by ?? signer).signTypedData({
    domain: { name: "Unitary UntrVault", version: "1", chainId: 4663, verifyingContract: vaultAddr },
    types: { Quote: [{ name: "user", type: "address" }, { name: "untrAmount", type: "uint256" }, { name: "credits", type: "uint256" }, { name: "deadline", type: "uint256" }, { name: "nonce", type: "bytes32" }] },
    primaryType: "Quote",
    message: q,
  });
  return { ...q, signature, args: [q.untrAmount, q.credits, q.deadline, q.nonce, signature] as const };
}

await step("before the admin grants the roles, a deposit fails and burns nothing", async () => {
  const supply = await untr("totalSupply");
  const q = await quote({ untrAmount: T(1_000_000) });
  await assert.rejects(vaultU.write.deposit(q.args));
  assert.equal(await untr("totalSupply"), supply);
});

await step("the real admin grants MINTER_ROLE on CC and GRANTER_ROLE on BonusLedger to the vault", async () => {
  await networkHelpers.impersonateAccount(ADMIN);
  await networkHelpers.setBalance(ADMIN, parseEther("1"));
  const a = await viem.getWalletClient(ADMIN);
  const ccA = await viem.getContractAt("ComputeCredit", contracts.ComputeCredit, { client: { wallet: a } });
  const bonusA = await viem.getContractAt("BonusLedger", contracts.BonusLedger, { client: { wallet: a } });
  await tx(ccA.write.grantRole([ROLES.MINTER, vaultAddr]));
  await tx(bonusA.write.grantRole([ROLES.GRANTER, vaultAddr]));
  return `live BonusLedger daily cap: ${formatUnits(await bonus.read.dailyGrantCap(), 18)} CC`;
});

await step("deposit 10,000,000 UNTR: burned from the wallet, supply falls, credits and +10% bonus arrive", async () => {
  const amount = T(10_000_000);
  const [supply, bal, ccBal, bonusBal] = [await untr("totalSupply"), await untr("balanceOf", [U]), await cc.read.balanceOf([U]), await bonus.read.available([U])];
  const q = await quote({ untrAmount: amount });
  await tx(vaultU.write.deposit(q.args));
  assert.equal(supply - (await untr("totalSupply")), amount, "total supply fell by exactly the deposit");
  assert.equal(bal - (await untr("balanceOf", [U])), amount);
  assert.equal(await untr("balanceOf", [vaultAddr]), 0n, "the vault never holds UNTR");
  assert.equal((await cc.read.balanceOf([U])) - ccBal, q.credits, "credits equal the reviewed number exactly");
  assert.equal((await bonus.read.available([U])) - bonusBal, q.credits / 10n);
  assert.equal(await vault.read.totalBurned(), amount);
  assert.equal(await vault.read.totalIssued(), q.credits + q.credits / 10n);
  return `${formatUnits(q.credits, 18)} CC + ${formatUnits(q.credits / 10n, 18)} bonus for $${Number(PRICE_USD) * 1e7}`;
});

await step("the credits open a job on a live listing: bonus is spent first, then CC", async () => {
  const pricing = await viem.getContractAt("PricingConfig", contracts.PricingConfig);
  const escrowU = await viem.getContractAt("JobEscrow", contracts.JobEscrow, { client: { wallet: user } });
  const ccU = await viem.getContractAt("ComputeCredit", contracts.ComputeCredit, { client: { wallet: user } });
  // The AI listing is the one listing with a fixed, known id (1 CC per unit); GPU listing ids depend on live prices.
  const id = keccak256(toHex("ai:inference:v1"));
  const l = await pricing.read.getListing([id]);
  if (!l.active) return "skipped: the AI listing is not active on mainnet";
  const chosen = { id, rate: l.ccPerMinute as bigint };
  const bonusBefore = await bonus.read.available([U]);
  await tx(ccU.write.approve([contracts.JobEscrow, chosen.rate * 10n]));
  await tx(escrowU.write.openJob([chosen.id, 10n, keccak256(toHex("rehearsal"))]));
  const spentBonus = bonusBefore - (await bonus.read.available([U]));
  assert.ok(spentBonus > 0n, "bonus credits were locked for the job");
  return `10 units at ${formatUnits(chosen.rate, 18)} CC each, ${formatUnits(spentBonus, 18)} CC of it from the bonus`;
});

await step("a quote cannot be reused, used by another wallet, or changed", async () => {
  const q = await quote({ untrAmount: T(1_000_000) });
  await tx(vaultU.write.deposit(q.args));
  await fails(vaultU.write.deposit(q.args), "QuoteUsed");
  const mine = await quote({ untrAmount: T(1_000_000) });
  const vaultO = await viem.getContractAt("UntrVault", vaultAddr, { client: { wallet: other } });
  await fails(vaultO.write.deposit(mine.args), "BadSignature");
  await fails(vaultU.write.deposit([mine.untrAmount, mine.credits * 2n, mine.deadline, mine.nonce, mine.signature]), "BadSignature");
  await fails(vaultU.write.deposit([mine.untrAmount / 2n, mine.credits, mine.deadline, mine.nonce, mine.signature]), "BadSignature");
});

await step("a quote signed by anyone but the quote signer is refused", async () => {
  const q = await quote({ untrAmount: T(1_000_000), by: rogue });
  await fails(vaultU.write.deposit(q.args), "BadSignature");
});

await step("expired quotes and quotes dated far ahead are refused", async () => {
  const now = (await pc.getBlock()).timestamp;
  await fails(vaultU.write.deposit((await quote({ untrAmount: T(1_000_000), deadline: now + 3600n })).args), "DeadlineTooFar");
  const q = await quote({ untrAmount: T(1_000_000) });
  await networkHelpers.time.increase(121);
  await fails(vaultU.write.deposit(q.args), "QuoteExpired");
});

await step("even a correctly signed quote cannot value UNTR above the admin's price ceiling", async () => {
  const amount = T(1_000_000);
  const q = await quote({ untrAmount: amount, credits: creditsFor(amount, "0.000021") });
  await fails(vaultU.write.deposit(q.args), "PriceAboveCeiling");
  const ok = await quote({ untrAmount: amount, credits: creditsFor(amount, "0.00002") });
  await tx(vaultU.write.deposit(ok.args));
});

await step("minimum and per-deposit maximum hold", async () => {
  await fails(vaultU.write.deposit((await quote({ untrAmount: T(100_000) })).args), "BelowMinimum"); // $0.70
  await fails(vaultU.write.deposit((await quote({ untrAmount: T(15_000_000) })).args), "AboveMaximum"); // 10,500 + 1,050 bonus
});

await step("the daily cap stops deposits, and opens again the next day", async () => {
  const used = await vault.read.issuedOnDay([(await pc.getBlock()).timestamp / 86_400n]);
  const big = await quote({ untrAmount: T(14_000_000) }); // 9,800 + 980
  if (used + 10_780n * 10n ** 18n <= 20_000n * 10n ** 18n) await tx(vaultU.write.deposit(big.args));
  await fails(vaultU.write.deposit((await quote({ untrAmount: T(14_000_000) })).args), "DailyCapReached");
  await networkHelpers.time.increase(86_400);
  await tx(vaultU.write.deposit((await quote({ untrAmount: T(1_000_000) })).args));
  return `remaining today ${formatUnits(await vault.read.remainingToday(), 18)} CC`;
});

await step("the total cap is the most the vault can ever issue", async () => {
  for (let i = 0; i < 6; i++) {
    const room = await vault.read.remainingTotal();
    if (room < 10_780n * 10n ** 18n) break;
    if ((await vault.read.remainingToday()) < 10_780n * 10n ** 18n) await networkHelpers.time.increase(86_400);
    await tx(vaultU.write.deposit((await quote({ untrAmount: T(14_000_000) })).args));
  }
  await networkHelpers.time.increase(86_400);
  await fails(vaultU.write.deposit((await quote({ untrAmount: T(14_000_000) })).args), "TotalCapReached");
  assert.ok((await vault.read.totalIssued()) <= 30_000n * 10n ** 18n);
  return `issued ${formatUnits(await vault.read.totalIssued(), 18)} of 30000 CC, burned ${formatUnits(await vault.read.totalBurned(), 18)} UNTR`;
});

await step("only the admin can change limits or pause; pausing stops deposits; the bonus has a hard ceiling", async () => {
  await assert.rejects(vaultU.write.setLimits([untrLimitsArg(LIMITS)]));
  await assert.rejects(vaultU.write.pause());
  const a = await viem.getWalletClient(ADMIN);
  const vaultA = await viem.getContractAt("UntrVault", vaultAddr, { client: { wallet: a } });
  await fails(vaultA.write.setLimits([untrLimitsArg({ ...LIMITS, bonusBps: 3001 })]), "BonusTooHigh");
  await tx(vaultA.write.setLimits([untrLimitsArg({ ...LIMITS, totalCapCredits: 1_000_000n })]));
  await tx(vaultA.write.pause());
  await fails(vaultU.write.deposit((await quote({ untrAmount: T(1_000_000) })).args), "EnforcedPause");
  await tx(vaultA.write.unpause());
  await tx(vaultA.write.setLimits([untrLimitsArg({ ...LIMITS, maxUsdPerUntr: "0" })]));
  await fails(vaultU.write.deposit((await quote({ untrAmount: T(1_000_000) })).args), "DepositsClosed");
});

await step("supply check: everything deposited is gone from the total supply", async () => {
  const supply = await untr("totalSupply");
  assert.equal(T(1_000_000_000) - supply >= (await vault.read.totalBurned()), true);
  return `total supply now ${formatUnits(supply, 18)} UNTR`;
});

console.log(`\nAll ${n} steps passed on the fork. Nothing was sent to mainnet.\n`);
