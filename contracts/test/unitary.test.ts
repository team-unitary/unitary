import assert from "node:assert/strict";
import { describe, it, beforeEach } from "node:test";
import { network } from "hardhat";
import { encodeFunctionData, keccak256, parseAbi, parseUnits, toHex, zeroHash } from "viem";
import { deployAll } from "../scripts/deploy-lib.js";

const CC = (n: number | string) => parseUnits(String(n), 18);
const USD = (n: number | string) => parseUnits(String(n), 6);
const LISTING_H100 = keccak256(toHex("provider:runpod:H100"));
const LISTING_NODE = keccak256(toHex("community:node:1"));
const RATE_H100 = CC(5); // 300 CC/h
const RATE_NODE = CC(1); // 60 CC/h

describe("Unitary contracts", async () => {
  const { viem, networkHelpers } = await network.create();
  const [admin, user, settler, granter, oracle, supplier, friend] = await viem.getWalletClients();
  const pc = await viem.getPublicClient();

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let c: Record<string, any>;
  const as = (contract: { address: `0x${string}` }, name: string, wallet: { account: unknown }) =>
    viem.getContractAt(name, contract.address, { client: { wallet } });
  const tx = async (p: Promise<`0x${string}`>) => pc.waitForTransactionReceipt({ hash: await p });

  beforeEach(async () => {
    const d = await deployAll(viem, {
      admin: admin.account.address,
      treasury: admin.account.address,
      settler: settler.account.address,
      bonusGranter: granter.account.address,
      oracle: oracle.account.address,
      rateSetter: admin.account.address,
      bonusDailyCapCC: 100_000n,
      devMocks: true,
    });
    c = {};
    for (const [k, addr] of Object.entries(d.contracts)) {
      const name = k === "MockUSDG" || k === "USDG" || (k.startsWith("Mock") && !["MockWETH", "MockUniswapV3"].includes(k)) ? "MockToken" : k;
      c[k] = await viem.getContractAt(name, addr);
    }
    await tx(c.PricingConfig.write.setListing([LISTING_H100, RATE_H100, 0n, true]));
    await tx(c.USDG.write.mint([user.account.address, USD(1000)]));
  });

  async function buy(usd: number) {
    const usdg = await as(c.USDG, "MockToken", user);
    const vault = await as(c.CreditVault, "CreditVault", user);
    await tx(usdg.write.approve([c.CreditVault.address, USD(usd)]));
    await tx(vault.write.buyWithUSDG([USD(usd)]));
  }

  it("sells credits at $0.01 and sends USDG to treasury", async () => {
    const before = await c.USDG.read.balanceOf([admin.account.address]);
    await buy(50);
    assert.equal(await c.ComputeCredit.read.balanceOf([user.account.address]), CC(5000));
    assert.equal((await c.USDG.read.balanceOf([admin.account.address])) - before, USD(50));
  });

  it("rejects purchases below the minimum", async () => {
    const usdg = await as(c.USDG, "MockToken", user);
    const vault = await as(c.CreditVault, "CreditVault", user);
    await tx(usdg.write.approve([c.CreditVault.address, USD(0.5)]));
    await assert.rejects(vault.write.buyWithUSDG([USD(0.5)]));
  });

  it("deposit caps: total cap and per-purchase maximum, set by admin only", async () => {
    const usdg = await as(c.USDG, "MockToken", user);
    const vault = await as(c.CreditVault, "CreditVault", user);
    await tx(usdg.write.approve([c.CreditVault.address, USD(1000)]));
    // only the admin can set caps
    await assert.rejects(vault.write.setDepositCap([USD(1)]));
    await assert.rejects(vault.write.setMaxPurchase([USD(1)]));

    await tx(c.CreditVault.write.setDepositCap([USD(100)]));
    await tx(c.CreditVault.write.setMaxPurchase([USD(60)]));
    await assert.rejects(vault.write.buyWithUSDG([USD(61)])); // above the per-purchase maximum
    await tx(vault.write.buyWithUSDG([USD(60)]));
    assert.equal(await c.CreditVault.read.totalDeposited(), USD(60));
    assert.equal(await c.CreditVault.read.remainingCap(), USD(40));
    await assert.rejects(vault.write.buyWithUSDG([USD(41)])); // would pass the total cap
    await tx(vault.write.buyWithUSDG([USD(40)])); // exactly fills it
    assert.equal(await c.CreditVault.read.remainingCap(), 0n);
    await assert.rejects(vault.write.buyWithUSDG([USD(1)]));
    assert.equal(await c.ComputeCredit.read.balanceOf([user.account.address]), CC(10_000));

    // stock-token deposits go through the same vault, so the cap covers them too
    const tsla = await as(c.MockTSLA, "MockToken", user);
    await tx(c.MockTSLA.write.mint([user.account.address, CC(1)]));
    await tx(tsla.write.approve([c.PaymentRouter.address, CC(1)]));
    const router = await as(c.PaymentRouter, "PaymentRouter", user);
    const deadline = BigInt((await pc.getBlock()).timestamp) + 120n;
    const data = encodeFunctionData({
      abi: parseAbi(["function exactInputSingle((address tokenIn,address tokenOut,uint24 fee,address recipient,uint256 amountIn,uint256 amountOutMinimum,uint160 sqrtPriceLimitX96) params) payable returns (uint256)"]),
      functionName: "exactInputSingle",
      args: [{ tokenIn: c.MockTSLA.address, tokenOut: c.USDG.address, fee: 500, recipient: c.PaymentRouter.address, amountIn: CC(1), amountOutMinimum: 0n, sqrtPriceLimitX96: 0n }],
    });
    await assert.rejects(router.write.buyWithToken([c.MockTSLA.address, CC(1), 0n, c.MockUniswapV3.address, data, user.account.address, deadline]));
    assert.equal(await c.MockTSLA.read.balanceOf([user.account.address]), CC(1)); // the user keeps the token

    // raising the cap reopens deposits
    await tx(c.CreditVault.write.setDepositCap([USD(1_000_000)]));
    await tx(c.CreditVault.write.setMaxPurchase([USD(1_000_000)]));
    await tx(router.write.buyWithToken([c.MockTSLA.address, CC(1), 0n, c.MockUniswapV3.address, data, user.account.address, deadline]));
    assert.ok((await c.CreditVault.read.totalDeposited()) > USD(100));
  });

  const SWAP_ABI = parseAbi([
    "function exactInputSingle((address tokenIn,address tokenOut,uint24 fee,address recipient,uint256 amountIn,uint256 amountOutMinimum,uint160 sqrtPriceLimitX96) params) payable returns (uint256)",
  ]);
  const swapCall = (tokenIn: `0x${string}`, amountIn: bigint, minOut = 0n) =>
    encodeFunctionData({
      abi: SWAP_ABI,
      functionName: "exactInputSingle",
      args: [{ tokenIn, tokenOut: c.USDG.address, fee: 500, recipient: c.PaymentRouter.address, amountIn, amountOutMinimum: minOut, sqrtPriceLimitX96: 0n }],
    });
  const quote = async (tokenIn: `0x${string}`, amountIn: bigint) =>
    (await c.MockUniswapV3.read.quoteExactInputSingle([{ tokenIn, tokenOut: c.USDG.address, amountIn, fee: 500, sqrtPriceLimitX96: 0n }]))[0] as bigint;
  const later = async () => (await pc.getBlock()).timestamp + 120n;

  it("buys credits with a stock token at the reviewed price, in one transaction", async () => {
    await tx(c.MockTSLA.write.mint([user.account.address, CC(2)]));
    const stock = await as(c.MockTSLA, "MockToken", user);
    const router = await as(c.PaymentRouter, "PaymentRouter", user);
    await tx(stock.write.approve([c.PaymentRouter.address, CC(2)]));
    const out = await quote(c.MockTSLA.address, CC(2)); // what the Review screen shows
    await tx(
      router.write.buyWithToken([c.MockTSLA.address, CC(2), out, c.MockUniswapV3.address, swapCall(c.MockTSLA.address, CC(2)), user.account.address, await later()]),
    );
    // 2 TSLA @ $392.70, 0.05% pool fee = $785.01 -> 78,501 CC (1 CC = $0.01)
    assert.equal(out, USD("785.0073"));
    assert.equal(await c.ComputeCredit.read.balanceOf([user.account.address]), (out * 10n ** 18n) / 10_000n);
    assert.equal(await c.MockTSLA.read.balanceOf([c.PaymentRouter.address]), 0n);
    assert.equal(await c.USDG.read.balanceOf([c.PaymentRouter.address]), 0n);
  });

  it("buys credits with native ETH", async () => {
    const router = await as(c.PaymentRouter, "PaymentRouter", user);
    const amt = parseUnits("0.1", 18);
    const weth = c.MockWETH.address;
    const out = await quote(weth, amt);
    await tx(router.write.buyWithETH([out, c.MockUniswapV3.address, swapCall(weth, amt), user.account.address, await later()], { value: amt }));
    assert.equal(await c.ComputeCredit.read.balanceOf([user.account.address]), (out * 10n ** 18n) / 10_000n);
    assert.equal(await pc.getBalance({ address: c.PaymentRouter.address }), 0n);
  });

  it("reverts when the price moved below the reviewed minimum, or the quote expired", async () => {
    await tx(c.MockTSLA.write.mint([user.account.address, CC(1)]));
    const stock = await as(c.MockTSLA, "MockToken", user);
    const router = await as(c.PaymentRouter, "PaymentRouter", user);
    await tx(stock.write.approve([c.PaymentRouter.address, CC(1)]));
    const out = await quote(c.MockTSLA.address, CC(1));
    await assert.rejects(
      router.write.buyWithToken([c.MockTSLA.address, CC(1), out + 1n, c.MockUniswapV3.address, swapCall(c.MockTSLA.address, CC(1)), user.account.address, await later()]),
    );
    const past = (await pc.getBlock()).timestamp - 1n;
    await assert.rejects(
      router.write.buyWithToken([c.MockTSLA.address, CC(1), out, c.MockUniswapV3.address, swapCall(c.MockTSLA.address, CC(1)), user.account.address, past]),
    );
    assert.equal(await c.MockTSLA.read.balanceOf([user.account.address]), CC(1), "user keeps the token when it reverts");
  });

  it("rejects tokens and swap targets that are not allowlisted", async () => {
    const junk = await viem.deployContract("MockToken", ["Junk", "JUNK", 18]);
    await tx(junk.write.mint([user.account.address, CC(1)]));
    const router = await as(c.PaymentRouter, "PaymentRouter", user);
    await assert.rejects(
      router.write.buyWithToken([junk.address, CC(1), 0n, c.MockUniswapV3.address, swapCall(junk.address, CC(1)), user.account.address, await later()]),
    );
    await assert.rejects(
      router.write.buyWithToken([c.MockTSLA.address, CC(1), 0n, c.USDG.address, "0x", user.account.address, await later()]),
    );
  });

  it("credits are transferable", async () => {
    await buy(10);
    const cc = await as(c.ComputeCredit, "ComputeCredit", user);
    await tx(cc.write.transfer([friend.account.address, CC(250)]));
    assert.equal(await c.ComputeCredit.read.balanceOf([friend.account.address]), CC(250));
  });

  it("full job lifecycle: bonus first, settle, burn, refund, receipt", async () => {
    await buy(10); // 1000 CC
    const g = await as(c.BonusLedger, "BonusLedger", granter);
    await tx(g.write.grant([user.account.address, CC(100), keccak256(toHex("api_key_connect")), zeroHash]));

    const cc = await as(c.ComputeCredit, "ComputeCredit", user);
    const escrowU = await as(c.JobEscrow, "JobEscrow", user);
    await tx(cc.write.approve([c.JobEscrow.address, CC(100000)]));
    await tx(escrowU.write.openJob([LISTING_H100, 60, zeroHash])); // 300 CC: 100 bonus + 200 CC

    let job = await c.JobEscrow.read.getJob([1n]);
    assert.equal(job.lockedBonus, CC(100));
    assert.equal(job.lockedCC, CC(200));
    assert.equal(await c.ComputeCredit.read.balanceOf([user.account.address]), CC(800));

    const escrowS = await as(c.JobEscrow, "JobEscrow", settler);
    await tx(escrowS.write.settle([1n, 30])); // 150 CC cost: 100 bonus + 50 CC burned
    job = await c.JobEscrow.read.getJob([1n]);
    assert.equal(job.bonusUsed, CC(100));
    assert.equal(job.ccBurned, CC(50));

    const supplyBefore = await c.ComputeCredit.read.totalSupply();
    await tx(escrowS.write.closeJob([1n, 40])); // +50 CC burned, refund 100 CC
    assert.equal(supplyBefore - (await c.ComputeCredit.read.totalSupply()), CC(50) + CC(100) - CC(100));
    assert.equal(await c.ComputeCredit.read.balanceOf([user.account.address]), CC(900));
    job = await c.JobEscrow.read.getJob([1n]);
    assert.equal(job.status, 2); // Closed
    assert.equal(job.settledMinutes, 40n);

    const logs = await c.JobEscrow.getEvents.JobReceipt({}, { fromBlock: 0n });
    assert.equal(logs.length, 1);
    assert.equal(logs[0].args.billedMinutes, 40n);
    assert.equal(logs[0].args.ccRefunded, CC(100));
  });

  it("settler cannot bill more than locked or go backwards", async () => {
    await buy(10);
    const cc = await as(c.ComputeCredit, "ComputeCredit", user);
    const escrowU = await as(c.JobEscrow, "JobEscrow", user);
    await tx(cc.write.approve([c.JobEscrow.address, CC(100000)]));
    await tx(escrowU.write.openJob([LISTING_H100, 10, zeroHash]));
    const escrowS = await as(c.JobEscrow, "JobEscrow", settler);
    await assert.rejects(escrowS.write.settle([1n, 11]));
    await tx(escrowS.write.settle([1n, 5]));
    await assert.rejects(escrowS.write.settle([1n, 4]));
    // random wallets cannot settle
    await assert.rejects(escrowU.write.settle([1n, 6]));
  });

  it("cancel refunds everything when provisioning fails", async () => {
    await buy(10);
    const cc = await as(c.ComputeCredit, "ComputeCredit", user);
    const escrowU = await as(c.JobEscrow, "JobEscrow", user);
    await tx(cc.write.approve([c.JobEscrow.address, CC(100000)]));
    await tx(escrowU.write.openJob([LISTING_H100, 60, zeroHash]));
    const escrowS = await as(c.JobEscrow, "JobEscrow", settler);
    await tx(escrowS.write.cancelJob([1n]));
    assert.equal(await c.ComputeCredit.read.balanceOf([user.account.address]), CC(1000));
  });

  it("user can force-close after the timeout, even while paused", async () => {
    await buy(10);
    const cc = await as(c.ComputeCredit, "ComputeCredit", user);
    const escrowU = await as(c.JobEscrow, "JobEscrow", user);
    await tx(cc.write.approve([c.JobEscrow.address, CC(100000)]));
    await tx(escrowU.write.openJob([LISTING_H100, 60, zeroHash]));
    await tx((await as(c.JobEscrow, "JobEscrow", settler)).write.settle([1n, 10]));
    await tx(escrowU.write.requestClose([1n]));
    await assert.rejects(escrowU.write.forceClose([1n]));
    await tx(c.JobEscrow.write.pause());
    await networkHelpers.time.increase(31 * 60);
    await tx(escrowU.write.forceClose([1n]));
    assert.equal(await c.ComputeCredit.read.balanceOf([user.account.address]), CC(1000) - CC(50));
  });

  it("settler auto-renew top-up pulls from the user's allowance", async () => {
    await buy(10);
    const cc = await as(c.ComputeCredit, "ComputeCredit", user);
    const escrowU = await as(c.JobEscrow, "JobEscrow", user);
    await tx(cc.write.approve([c.JobEscrow.address, CC(100000)]));
    await tx(escrowU.write.openJob([LISTING_H100, 10, zeroHash]));
    await tx((await as(c.JobEscrow, "JobEscrow", settler)).write.topUp([1n, 20]));
    const job = await c.JobEscrow.read.getJob([1n]);
    assert.equal(job.maxMinutes, 30n);
    assert.equal(job.lockedCC, CC(150));
    // strangers cannot top up someone else's job
    await assert.rejects((await as(c.JobEscrow, "JobEscrow", friend)).write.topUp([1n, 5]));
  });

  it("community job pays the supplier; CC claim adds bonus, USDG claim waits for the hold", async () => {
    const reg = await as(c.SupplierRegistry, "SupplierRegistry", supplier);
    await tx(reg.write.registerNode([keccak256(toHex("RTX 4090 24GB"))]));
    await tx((await as(c.SupplierRegistry, "SupplierRegistry", oracle)).write.setStatus([1n, 2]));
    await tx(c.PricingConfig.write.setListing([LISTING_NODE, RATE_NODE, 1n, true]));

    await buy(10);
    const cc = await as(c.ComputeCredit, "ComputeCredit", user);
    const escrowU = await as(c.JobEscrow, "JobEscrow", user);
    await tx(cc.write.approve([c.JobEscrow.address, CC(100000)]));
    await tx(escrowU.write.openJob([LISTING_NODE, 100, zeroHash]));
    await tx((await as(c.JobEscrow, "JobEscrow", settler)).write.closeJob([1n, 100])); // cost 100 CC

    assert.equal(await c.PayoutVault.read.unclaimed([supplier.account.address]), CC(80)); // 80% share
    const pv = await as(c.PayoutVault, "PayoutVault", supplier);
    await assert.rejects(pv.write.claimUSDG([0n])); // hold not over

    await tx(pv.write.claimCC());
    assert.equal(await c.ComputeCredit.read.balanceOf([supplier.account.address]), CC(88)); // +10%
  });

  it("supplier USDG claim after hold, funded by treasury", async () => {
    const reg = await as(c.SupplierRegistry, "SupplierRegistry", supplier);
    await tx(reg.write.registerNode([keccak256(toHex("RTX 4090 24GB"))]));
    await tx((await as(c.SupplierRegistry, "SupplierRegistry", oracle)).write.setStatus([1n, 2]));
    await tx(c.PricingConfig.write.setListing([LISTING_NODE, RATE_NODE, 1n, true]));
    await buy(10);
    const cc = await as(c.ComputeCredit, "ComputeCredit", user);
    await tx(cc.write.approve([c.JobEscrow.address, CC(100000)]));
    await tx((await as(c.JobEscrow, "JobEscrow", user)).write.openJob([LISTING_NODE, 100, zeroHash]));
    await tx((await as(c.JobEscrow, "JobEscrow", settler)).write.closeJob([1n, 100]));

    await tx(c.USDG.write.mint([c.PayoutVault.address, USD(100)]));
    await networkHelpers.time.increase(7 * 24 * 3600 + 1);
    await tx((await as(c.PayoutVault, "PayoutVault", supplier)).write.claimUSDG([0n]));
    assert.equal(await c.USDG.read.balanceOf([supplier.account.address]), USD(0.8)); // 80 CC = $0.80
  });

  it("bonus is not transferable and respects the daily cap", async () => {
    const g = await as(c.BonusLedger, "BonusLedger", granter);
    await assert.rejects(g.write.grant([user.account.address, CC(100001), zeroHash, zeroHash]));
    await tx(g.write.grant([user.account.address, CC(500), zeroHash, zeroHash]));
    assert.equal(await c.BonusLedger.read.available([user.account.address]), CC(500));
    // a user cannot move bonus: there is no transfer function, and lock is escrow-only
    await assert.rejects((await as(c.BonusLedger, "BonusLedger", user)).write.lock([user.account.address, CC(1)]));
  });

  it("inactive nodes cannot take jobs", async () => {
    const reg = await as(c.SupplierRegistry, "SupplierRegistry", supplier);
    await tx(reg.write.registerNode([keccak256(toHex("RTX 4090"))])); // pending
    await tx(c.PricingConfig.write.setListing([LISTING_NODE, RATE_NODE, 1n, true]));
    await buy(10);
    const cc = await as(c.ComputeCredit, "ComputeCredit", user);
    await tx(cc.write.approve([c.JobEscrow.address, CC(100000)]));
    await assert.rejects((await as(c.JobEscrow, "JobEscrow", user)).write.openJob([LISTING_NODE, 10, zeroHash]));
  });
});
