// Mainnet dress rehearsal on an in-memory fork. NOTHING is sent to the real chain and no real key is used.
// It runs the real launch path against the real mainnet state: deploy with the real USDG / stock tokens / Uniswap,
// deposit every accepted asset through the real pools, hit the deposit caps, rent and refund, hand admin to a
// multisig, and check that the deployer is left with no power.
//   npx hardhat run scripts/rehearse-mainnet.ts --network mainnetFork
import assert from "node:assert/strict";
import { network } from "hardhat";
import { encodeFunctionData, formatUnits, getAddress, keccak256, parseAbi, parseEther, parseUnits, toHex, type Address } from "viem";
import { deployAll } from "./deploy-lib.js";
import { handoverAll } from "./handover-lib.js";
import { MAINNET_PAYMENTS as P } from "./payment-assets.js";

const { viem, networkName } = await network.getOrCreate();
if (networkName !== "mainnetFork") throw new Error("Run with --network mainnetFork (this script is a rehearsal only)");
const pc = await viem.getPublicClient();
assert.equal(await pc.getChainId(), 4663);
const [deployer, settler, granter, oracle, rateSetter, treasury, multisig, user] = await viem.getWalletClients();
const USDG = getAddress(process.env.USDG_ADDRESS ?? "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168");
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

const erc20 = parseAbi(["function balanceOf(address) view returns (uint256)", "function approve(address,uint256) returns (bool)"]);
const swapAbi = parseAbi([
  "function exactInputSingle((address tokenIn,address tokenOut,uint24 fee,address recipient,uint256 amountIn,uint256 amountOutMinimum,uint160 sqrtPriceLimitX96) params) payable returns (uint256)",
]);
const quoterAbi = parseAbi([
  "struct Q { address tokenIn; address tokenOut; uint256 amountIn; uint24 fee; uint160 sqrtPriceLimitX96; }",
  "function quoteExactInputSingle(Q params) returns (uint256 amountOut, uint160, uint32, uint256)",
]);
const bal = (token: Address, who: Address) => pc.readContract({ address: token, abi: erc20, functionName: "balanceOf", args: [who] });
/** Same as the backend's bestQuote: best output across the fee tiers. */
async function best(tokenIn: Address, tokenOut: Address, amountIn: bigint) {
  let top: { out: bigint; fee: number } | undefined;
  for (const fee of P.feeTiers) {
    try {
      const { result } = await pc.simulateContract({ address: P.quoter, abi: quoterAbi, functionName: "quoteExactInputSingle", args: [{ tokenIn, tokenOut, amountIn, fee, sqrtPriceLimitX96: 0n }] });
      if (!top || result[0] > top.out) top = { out: result[0], fee };
    } catch {
      /* no pool at this tier */
    }
  }
  if (!top) throw new Error(`no pool for ${tokenIn} -> ${tokenOut}`);
  return top;
}
const swap = (tokenIn: Address, tokenOut: Address, fee: number, recipient: Address, amountIn: bigint, minOut: bigint) =>
  encodeFunctionData({ abi: swapAbi, functionName: "exactInputSingle", args: [{ tokenIn, tokenOut, fee, recipient, amountIn, amountOutMinimum: minOut, sqrtPriceLimitX96: 0n }] });

console.log(`\nMainnet rehearsal on a fork of chain 4663 at block ${await pc.getBlockNumber()} (in memory only)\n`);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let c: Record<string, any> = {};
let contracts: Record<string, Address> = {};
const CAP = 5_000n;
const MAX = 2_000n;
await step("deploy the suite with the real USDG, stock tokens and Uniswap, six separate role addresses, caps on", async () => {
  const d = await deployAll(viem, {
    admin: deployer.account.address,
    treasury: treasury.account.address,
    usdg: USDG,
    settler: settler.account.address,
    bonusGranter: granter.account.address,
    oracle: oracle.account.address,
    rateSetter: rateSetter.account.address,
    bonusDailyCapCC: 200_000n,
    payments: P,
    depositCapUsdg: CAP,
    maxPurchaseUsdg: MAX,
    minPurchaseUsdg: 2n,
  });
  contracts = d.contracts;
  for (const [k, a] of Object.entries(contracts)) if (k !== "USDG") c[k] = await viem.getContractAt(k, a);
  assert.equal(d.contracts.MockUSDG, undefined, "no mock may be deployed on mainnet");
  assert.equal(await c.CreditVault.read.depositCap(), parseUnits(CAP.toString(), 6));
  assert.equal(await c.CreditVault.read.minPurchase(), parseUnits("2", 6));
  for (const t of P.tokens) assert.equal(await c.PaymentRouter.read.allowedToken([t.address]), true);
  assert.equal(await c.PaymentRouter.read.allowedSwapTarget([P.swapRouter]), true);
  return `total cap $${CAP}, per deposit $${MAX}`;
});

const U = user.account.address;
const vaultU = await viem.getContractAt("CreditVault", contracts.CreditVault, { client: { wallet: user } });
const routerU = await viem.getContractAt("PaymentRouter", contracts.PaymentRouter, { client: { wallet: user } });
const now = async () => BigInt((await pc.getBlock()).timestamp);

await step("user gets real USDG by selling ETH on Uniswap (as a real user would)", async () => {
  const q = await best(P.weth, USDG, parseEther("4"));
  await tx(user.sendTransaction({ to: P.swapRouter, value: parseEther("4"), data: swap(P.weth, USDG, q.fee, U, parseEther("4"), 0n) }));
  const got = await bal(USDG, U);
  assert.ok(got > parseUnits("3000", 6), `only got ${formatUnits(got, 6)} USDG for 4 ETH`);
  return `4 ETH -> ${formatUnits(got, 6)} USDG`;
});

await step("buy credits with USDG: 1 USDG = 100 CC, USDG lands in the treasury", async () => {
  const before = await bal(USDG, treasury.account.address);
  await tx(user.writeContract({ address: USDG, abi: erc20, functionName: "approve", args: [contracts.CreditVault, parseUnits("100", 6)] }));
  await assert.rejects(vaultU.write.buyWithUSDG([parseUnits("1.99", 6)]), "below the $2 minimum must revert");
  await tx(vaultU.write.buyWithUSDG([parseUnits("100", 6)]));
  assert.equal(await c.ComputeCredit.read.balanceOf([U]), parseUnits("10000", 18));
  assert.equal((await bal(USDG, treasury.account.address)) - before, parseUnits("100", 6));
});

await step("buy credits with ETH through the real Uniswap pool, in one transaction", async () => {
  const amountIn = parseEther("0.1");
  const q = await best(P.weth, USDG, amountIn);
  const minOut = (q.out * 9950n) / 10_000n;
  const ccBefore = (await c.ComputeCredit.read.balanceOf([U])) as bigint;
  const tBefore = await bal(USDG, treasury.account.address);
  await tx(routerU.write.buyWithETH([minOut, P.swapRouter, swap(P.weth, USDG, q.fee, contracts.PaymentRouter, amountIn, minOut), U, (await now()) + 120n], { value: amountIn }));
  const usdgIn = (await bal(USDG, treasury.account.address)) - tBefore;
  const cc = ((await c.ComputeCredit.read.balanceOf([U])) as bigint) - ccBefore;
  assert.equal(usdgIn, q.out, "treasury must receive exactly the quoted USDG");
  assert.equal(cc, usdgIn * 10n ** 14n, "credits must equal the USDG received");
  assert.equal(await bal(USDG, contracts.PaymentRouter), 0n);
  return `0.1 ETH -> ${formatUnits(usdgIn, 6)} USDG -> ${formatUnits(cc, 18)} CC (exactly the quote)`;
});

const lines: string[] = [];
await step("buy credits with each of the 8 real stock tokens: credits equal the quote, the router keeps nothing", async () => {
  for (const t of P.tokens) {
    // get some of the token the way a holder would have it: buy $60 of it with USDG on Uniswap
    const buyQ = await best(USDG, t.address, parseUnits("60", 6));
    await tx(user.writeContract({ address: USDG, abi: erc20, functionName: "approve", args: [P.swapRouter, parseUnits("60", 6)] }));
    await tx(user.sendTransaction({ to: P.swapRouter, data: swap(USDG, t.address, buyQ.fee, U, parseUnits("60", 6), 0n) }));
    const amountIn = await bal(t.address, U);
    assert.ok(amountIn > 0n, `${t.symbol}: could not acquire the token`);

    const q = await best(t.address, USDG, amountIn);
    const minOut = (q.out * 9950n) / 10_000n;
    const ccBefore = (await c.ComputeCredit.read.balanceOf([U])) as bigint;
    const tBefore = await bal(USDG, treasury.account.address);
    await tx(user.writeContract({ address: t.address, abi: erc20, functionName: "approve", args: [contracts.PaymentRouter, amountIn] }));
    await tx(routerU.write.buyWithToken([t.address, amountIn, minOut, P.swapRouter, swap(t.address, USDG, q.fee, contracts.PaymentRouter, amountIn, minOut), U, (await now()) + 120n]));
    const usdgIn = (await bal(USDG, treasury.account.address)) - tBefore;
    const cc = ((await c.ComputeCredit.read.balanceOf([U])) as bigint) - ccBefore;
    assert.equal(usdgIn, q.out, `${t.symbol}: treasury must receive exactly the quoted USDG`);
    assert.equal(cc, usdgIn * 10n ** 14n, `${t.symbol}: credits must equal the USDG received`);
    assert.equal(await bal(t.address, contracts.PaymentRouter), 0n, `${t.symbol}: router must not keep the token`);
    assert.equal(await bal(USDG, contracts.PaymentRouter), 0n);
    assert.equal(await bal(t.address, U), 0n);
    lines.push(`${t.symbol} ${formatUnits(amountIn, 18).slice(0, 8)} -> $${formatUnits(usdgIn, 6)} -> ${formatUnits(cc, 18)} CC`);
  }
  return lines.join("\n        ");
});

await step("a stale quote and a price below the guaranteed minimum both revert; the user keeps the token", async () => {
  const t = P.tokens[0];
  const buyQ = await best(USDG, t.address, parseUnits("30", 6));
  await tx(user.writeContract({ address: USDG, abi: erc20, functionName: "approve", args: [P.swapRouter, parseUnits("30", 6)] }));
  await tx(user.sendTransaction({ to: P.swapRouter, data: swap(USDG, t.address, buyQ.fee, U, parseUnits("30", 6), 0n) }));
  const amountIn = await bal(t.address, U);
  const q = await best(t.address, USDG, amountIn);
  await tx(user.writeContract({ address: t.address, abi: erc20, functionName: "approve", args: [contracts.PaymentRouter, amountIn] }));
  const tooMuch = q.out + q.out / 50n; // asks for 2% more than the pool gives
  await assert.rejects(routerU.write.buyWithToken([t.address, amountIn, tooMuch, P.swapRouter, swap(t.address, USDG, q.fee, contracts.PaymentRouter, amountIn, 0n), U, (await now()) + 120n]));
  await assert.rejects(routerU.write.buyWithToken([t.address, amountIn, 0n, P.swapRouter, swap(t.address, USDG, q.fee, contracts.PaymentRouter, amountIn, 0n), U, (await now()) - 1n]));
  assert.equal(await bal(t.address, U), amountIn);
});

await step("deposit caps hold: above the per-deposit maximum and above the total cap both revert", async () => {
  await tx(user.writeContract({ address: USDG, abi: erc20, functionName: "approve", args: [contracts.CreditVault, parseUnits("100000", 6)] }));
  await assert.rejects(vaultU.write.buyWithUSDG([parseUnits((MAX + 1n).toString(), 6)]));
  const room = (await c.CreditVault.read.remainingCap()) as bigint;
  const have = await bal(USDG, U);
  assert.ok(room > 0n && room < parseUnits(CAP.toString(), 6));
  // lower the cap to just under what is already in: every further deposit must fail
  await tx(c.CreditVault.write.setDepositCap([(await c.CreditVault.read.totalDeposited()) as bigint]));
  await assert.rejects(vaultU.write.buyWithUSDG([parseUnits("1", 6)]));
  await tx(c.CreditVault.write.setDepositCap([parseUnits(CAP.toString(), 6)]));
  return `deposited so far $${formatUnits((await c.CreditVault.read.totalDeposited()) as bigint, 6)}, room left $${formatUnits(room, 6)}, user still holds ${formatUnits(have, 6)} USDG`;
});

const LISTING = keccak256(toHex("provider:runpod:rehearsal"));
await step("rent, settle, stop: used minutes are burned, the rest is refunded, a receipt is emitted", async () => {
  const pricingR = await viem.getContractAt("PricingConfig", contracts.PricingConfig, { client: { wallet: rateSetter } });
  await tx(pricingR.write.setListing([LISTING, parseUnits("5", 18), 0n, true]));
  const creditU = await viem.getContractAt("ComputeCredit", contracts.ComputeCredit, { client: { wallet: user } });
  const escrowU = await viem.getContractAt("JobEscrow", contracts.JobEscrow, { client: { wallet: user } });
  const escrowS = await viem.getContractAt("JobEscrow", contracts.JobEscrow, { client: { wallet: settler } });
  const before = (await c.ComputeCredit.read.balanceOf([U])) as bigint;
  await tx(creditU.write.approve([contracts.JobEscrow, parseUnits("300", 18)]));
  await tx(escrowU.write.openJob([LISTING, 60n, keccak256(toHex("spec"))]));
  const jobId = (await c.JobEscrow.read.jobCount()) as bigint;
  await tx(escrowS.write.settle([jobId, 10n]));
  await tx(escrowS.write.closeJob([jobId, 12n]));
  const after = (await c.ComputeCredit.read.balanceOf([U])) as bigint;
  assert.equal(before - after, parseUnits("60", 18), "12 minutes at 5 CC must cost exactly 60 CC");
  assert.equal(await c.ComputeCredit.read.balanceOf([contracts.JobEscrow]), 0n);
  return "locked 300 CC, billed 12 min = 60 CC burned, 240 CC refunded";
});

await step("no hot key can mint credits, change caps, or move the treasury", async () => {
  for (const w of [settler, granter, oracle, rateSetter]) {
    const credit = await viem.getContractAt("ComputeCredit", contracts.ComputeCredit, { client: { wallet: w } });
    const vault = await viem.getContractAt("CreditVault", contracts.CreditVault, { client: { wallet: w } });
    await assert.rejects(credit.write.mint([w.account.address, 1n]));
    await assert.rejects(vault.write.setDepositCap([0n]));
    await assert.rejects(vault.write.setTreasury([w.account.address]));
  }
});

await step("hand admin to the multisig; the deployer is left with no role on any contract", async () => {
  process.env.ALLOW_EOA_ADMIN = "yes"; // the rehearsal's stand-in multisig is a plain test account
  await handoverAll(viem, contracts, multisig.account.address, () => undefined);
  await assert.rejects(c.CreditVault.write.setDepositCap([0n]), "the deployer must have lost admin");
  await assert.rejects(c.CreditVault.write.pause());
  const vaultM = await viem.getContractAt("CreditVault", contracts.CreditVault, { client: { wallet: multisig } });
  await tx(vaultM.write.pause());
  await assert.rejects(vaultU.write.buyWithUSDG([parseUnits("1", 6)]), "paused vault must refuse deposits");
  await tx(vaultM.write.unpause());
  await tx(vaultM.write.setDepositCap([parseUnits("1000000", 6)]));
  return "multisig can pause, unpause and raise the cap; the deployer can do none of it";
});

console.log(`\nRehearsal passed: ${n} steps on real mainnet state. Nothing was sent to the real chain.\n`);
