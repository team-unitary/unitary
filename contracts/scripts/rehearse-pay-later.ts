// Pay-later rehearsal on an in-memory fork of mainnet. NOTHING is sent to the real chain and no real key is used.
// It runs the whole flow against the live contracts as they are today: the deployed PayLater, the real JobEscrow,
// BonusLedger, PricingConfig, UNTR and USDG, and a real listing. Only the terms signer is a dev key, given its role
// by the (impersonated) admin on the fork, because the real signer key never leaves the backend.
//   LISTING_ID=0x... npx hardhat run scripts/rehearse-pay-later.ts --network mainnetFork
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { network } from "hardhat";
import { formatUnits, getAddress, keccak256, parseAbi, parseEther, parseUnits, toHex, zeroHash, type Address } from "viem";
import { UNTR } from "./payment-assets.js";

const { viem, networkName, networkHelpers } = await network.getOrCreate();
if (networkName !== "mainnetFork") throw new Error("Run with --network mainnetFork (this script is a rehearsal only)");
const pc = await viem.getPublicClient();
assert.equal(await pc.getChainId(), 4663);
// Reads at the fork block itself fail (the fork has no hardfork history for it); one local block later they work.
await networkHelpers.mine();
const live = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../deployments/robinhoodMainnet.json"), "utf8"));
const C = live.contracts as Record<string, Address>;
const LISTING = process.env.LISTING_ID as `0x${string}`;
if (!LISTING) throw new Error("Set LISTING_ID to a live listing id");
const [, signer, user] = await viem.getWalletClients();
const U = user.account.address;
const tx = async (p: Promise<`0x${string}`>) => {
  const r = await pc.waitForTransactionReceipt({ hash: await p });
  assert.equal(r.status, "success");
  return r;
};
const as = async (who: Address) => {
  await networkHelpers.impersonateAccount(who);
  await networkHelpers.setBalance(who, parseEther("1"));
  return { account: who };
};
const erc20 = parseAbi(["function balanceOf(address) view returns (uint256)", "function transfer(address,uint256) returns (bool)", "function approve(address,uint256) returns (bool)"]);
const bal = (token: Address, who: Address) => pc.readContract({ address: token, abi: erc20, functionName: "balanceOf", args: [who] });
const send = (from: { account: Address }, to: Address, abi: readonly unknown[], functionName: string, args: unknown[]) =>
  tx(user.writeContract({ address: to, abi: abi as never, functionName, args: args as never, account: from.account, chain: null } as never));

const pl = await viem.getContractAt("PayLater", C.PayLater);
const escrow = await viem.getContractAt("JobEscrow", C.JobEscrow);
const bonus = await viem.getContractAt("BonusLedger", C.BonusLedger);
const pricing = await viem.getContractAt("PricingConfig", C.PricingConfig);
const ADMIN = getAddress(live.roles.treasury);

console.log(`PayLater ${C.PayLater}`);
assert.equal(await bonus.read.hasRole([keccak256(toHex("GRANTER_ROLE")), C.PayLater]), true, "PayLater holds the granter role on the live BonusLedger");
assert.equal(await pl.read.paused(), false);
assert.equal(await escrow.read.paused(), false, "JobEscrow is not paused");
const l = await pricing.read.getListing([LISTING]);
assert.equal(l.active, true, "the listing is active onchain");
console.log(`listing rate ${formatUnits(l.ccPerMinute, 18)} CC/min`);

// Fork-only: a dev key signs the terms.
await send(await as(ADMIN), C.PayLater, pl.abi, "grantRole", [await pl.read.TERMS_SIGNER_ROLE(), signer.account.address]);
// Real UNTR and USDG, taken on the fork from where they sit today.
const PM = UNTR.poolManager as Address;
await send(await as(PM), C.UNTR, erc20, "transfer", [U, parseUnits("3000000", 18)]);
let usdgFrom: Address | undefined;
for (const h of [C.TaskRewards, ADMIN, C.CreditVault, PM]) {
  if (h && (await bal(C.USDG, h)) >= parseUnits("3", 6)) {
    usdgFrom = h;
    break;
  }
}
if (!usdgFrom) throw new Error("no USDG holder found for the rehearsal");
await send(await as(usdgFrom), C.USDG, erc20, "transfer", [U, parseUnits("2", 6)]);
await send(await as(usdgFrom), C.USDG, erc20, "transfer", [C.PayLater, parseUnits("1", 6)]); // the cashback pool

const me = { account: U };
await networkHelpers.setBalance(U, parseEther("1"));
const now = async () => BigInt(await networkHelpers.time.latest());
const domain = { name: "Unitary PayLater", version: "2", chainId: 4663, verifyingContract: C.PayLater };
const line = async (limit: bigint) => {
  const deadline = (await now()) + 120n;
  const signature = await signer.signTypedData({
    domain,
    types: { Line: [{ name: "user", type: "address" }, { name: "limit", type: "uint256" }, { name: "deadline", type: "uint256" }] },
    primaryType: "Line",
    message: { user: U, limit, deadline },
  });
  return [limit, deadline, signature] as const;
};

// 1. Deposit real UNTR.
await send(me, C.UNTR, erc20, "approve", [C.PayLater, parseUnits("3000000", 18)]);
await send(me, C.PayLater, pl.abi, "stake", [parseUnits("3000000", 18)]);
console.log("✔ deposited 3,000,000 UNTR");

// 2. Rent a real listing with no credits at all.
const MINS = 600n;
const cost = l.ccPerMinute * MINS;
const before = (await escrow.read.jobCount()) as bigint;
await send(me, C.PayLater, pl.abi, "rent", [LISTING, MINS, zeroHash, ...(await line(parseUnits("25", 6)))]);
const jobId = (await escrow.read.jobCount()) as bigint;
assert.equal(jobId, before + 1n);
const j = await escrow.read.getJob([jobId]);
assert.equal(j.user.toLowerCase(), C.PayLater.toLowerCase());
assert.equal(j.lockedBonus, cost);
assert.equal(j.lockedCC, 0n);
assert.equal(((await pl.read.ownerOfJob([jobId])) as string).toLowerCase(), U.toLowerCase());
console.log(`✔ job #${jobId} opened in the live JobEscrow for ${MINS} min, ${formatUnits(cost, 18)} CC reserved, 0 paid`);

// 3. The platform meters and closes it after 200 minutes (the live settler, impersonated).
const settler = await as(getAddress(live.roles.settler));
await send(settler, C.JobEscrow, escrow.abi, "settle", [jobId, 100n]);
await send(settler, C.JobEscrow, escrow.abi, "closeJob", [jobId, 200n]);
await send(settler, C.PayLater, pl.abi, "collect", [jobId]);
const owed = (await pl.read.owed([U])) as bigint;
assert.equal(owed, (l.ccPerMinute * 200n + 10n ** 14n - 1n) / 10n ** 14n);
console.log(`✔ stopped after 200 of 600 min: owes $${formatUnits(owed, 6)} (only what was used)`);

// 4. Pay half in USDG: 5% cashback comes off the payment.
const half = owed / 2n;
await send(me, C.USDG, erc20, "approve", [C.PayLater, owed]);
const u0 = await bal(C.USDG, U);
const t0 = await bal(C.USDG, ADMIN);
await send(me, C.PayLater, pl.abi, "repay", [U, half]);
assert.equal(u0 - (await bal(C.USDG, U)), half - (half * 500n) / 10_000n);
assert.equal((await bal(C.USDG, ADMIN)) - t0, half - (half * 500n) / 10_000n, "the treasury received the payment");
console.log(`✔ paid $${formatUnits(half, 6)} in USDG for $${formatUnits(half - (half * 500n) / 10_000n, 6)} (5% cashback)`);

// 5. Pay the rest in UNTR from the deposit: the cashback arrives in USDG from the pool.
const rest = (await pl.read.owed([U])) as bigint;
const untrAmount = (rest * parseUnits("150000", 18)) / 1_000_000n; // a made-up price for the rehearsal: 150,000 UNTR per dollar
const acct = (await pl.read.accounts([U])) as readonly [bigint, bigint, bigint, bigint, bigint, boolean];
const deadline = (await now()) + 120n;
const sig = await signer.signTypedData({
  domain,
  types: {
    Settle: [
      { name: "user", type: "address" },
      { name: "nonce", type: "uint256" },
      { name: "usdgAmount", type: "uint256" },
      { name: "untrAmount", type: "uint256" },
      { name: "kind", type: "uint8" },
      { name: "deadline", type: "uint256" },
    ],
  },
  primaryType: "Settle",
  message: { user: U, nonce: BigInt(acct[4]), usdgAmount: rest, untrAmount, kind: 0, deadline },
});
const u1 = await bal(C.USDG, U);
const tu = await bal(C.UNTR, ADMIN);
await send(me, C.PayLater, pl.abi, "repayWithUntr", [rest, untrAmount, true, deadline, sig]);
assert.equal((await bal(C.UNTR, ADMIN)) - tu, untrAmount, "the treasury received the UNTR");
assert.equal((await bal(C.USDG, U)) - u1, (rest * 500n) / 10_000n);
assert.equal(await pl.read.owed([U]), 0n);
console.log(`✔ paid the rest with ${formatUnits(untrAmount, 18)} UNTR from the deposit; $${formatUnits((rest * 500n) / 10_000n, 6)} USDG cashback received`);

// 6. Nothing owed: the rest of the deposit comes back.
const left = ((await pl.read.accounts([U])) as readonly [bigint])[0];
await send(me, C.PayLater, pl.abi, "unstake", [left]);
assert.equal(await bal(C.UNTR, U), parseUnits("3000000", 18) - untrAmount);
assert.equal(await pl.read.outstanding(), 0n);
console.log("✔ deposit taken back; nothing outstanding\n\nPay later works end to end against the live contracts (fork only, nothing was sent).");
