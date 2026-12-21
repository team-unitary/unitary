// Adversarial tests: every case here is someone trying to take funds or break an exit. All must fail to do so.
import assert from "node:assert/strict";
import { describe, it, beforeEach } from "node:test";
import { network } from "hardhat";
import { encodeFunctionData, keccak256, parseAbi, parseUnits, toHex, zeroHash } from "viem";
import { deployAll } from "../scripts/deploy-lib.js";

const CC = (n: number | string) => parseUnits(String(n), 18);
const USD = (n: number | string) => parseUnits(String(n), 6);
const LISTING = keccak256(toHex("provider:runpod:H100"));
const LISTING_NODE = keccak256(toHex("community:node:1"));
const RATE = CC(5);

describe("Unitary contracts under attack", async () => {
  const { viem, networkHelpers } = await network.create();
  const [admin, user, settler, granter, oracle, supplier, attacker] = await viem.getWalletClients();
  const pc = await viem.getPublicClient();

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let c: Record<string, any>;
  const as = (contract: { address: `0x${string}` }, name: string, wallet: { account: unknown }) =>
    viem.getContractAt(name, contract.address, { client: { wallet } });
  const tx = async (p: Promise<`0x${string}`>) => pc.waitForTransactionReceipt({ hash: await p });
  const bal = (who: { account: { address: `0x${string}` } }) => c.ComputeCredit.read.balanceOf([who.account.address]) as Promise<bigint>;
  const later = async () => (await pc.getBlock()).timestamp + 120n;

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
    await tx(c.PricingConfig.write.setListing([LISTING, RATE, 0n, true]));
    await tx(c.USDG.write.mint([user.account.address, USD(1000)]));
  });

  /** The victim buys $10 of credits and opens a 60-minute job (300 CC locked). */
  async function victimOpensJob(listing = LISTING, minutes = 60) {
    await tx((await as(c.USDG, "MockToken", user)).write.approve([c.CreditVault.address, USD(10)]));
    await tx((await as(c.CreditVault, "CreditVault", user)).write.buyWithUSDG([USD(10)]));
    await tx((await as(c.ComputeCredit, "ComputeCredit", user)).write.approve([c.JobEscrow.address, CC(1000)]));
    await tx((await as(c.JobEscrow, "JobEscrow", user)).write.openJob([listing, minutes, zeroHash]));
  }

  async function communityNode() {
    await tx((await as(c.SupplierRegistry, "SupplierRegistry", supplier)).write.registerNode([keccak256(toHex("RTX 4090 24GB"))]));
    await tx((await as(c.SupplierRegistry, "SupplierRegistry", oracle)).write.setStatus([1n, 2]));
    await tx(c.PricingConfig.write.setListing([LISTING_NODE, CC(1), 1n, true]));
  }

  it("an outsider holds no power: every privileged call is refused", async () => {
    await victimOpensJob();
    const a = attacker.account.address;
    const cc = await as(c.ComputeCredit, "ComputeCredit", attacker);
    const escrow = await as(c.JobEscrow, "JobEscrow", attacker);
    const bonus = await as(c.BonusLedger, "BonusLedger", attacker);
    const payouts = await as(c.PayoutVault, "PayoutVault", attacker);
    const pricing = await as(c.PricingConfig, "PricingConfig", attacker);
    const vault = await as(c.CreditVault, "CreditVault", attacker);
    const router = await as(c.PaymentRouter, "PaymentRouter", attacker);
    const registry = await as(c.SupplierRegistry, "SupplierRegistry", attacker);
    const minter = keccak256(toHex("MINTER_ROLE"));

    await assert.rejects(cc.write.mint([a, CC(1_000_000)]), "mint credits");
    await assert.rejects(cc.write.grantRole([minter, a]), "make itself a minter");
    await assert.rejects(cc.write.transferFrom([user.account.address, a, CC(1)]), "pull the victim's credits");
    await assert.rejects(cc.write.transferFrom([c.JobEscrow.address, a, CC(1)]), "pull escrowed credits");
    await assert.rejects(escrow.write.settle([1n, 60]), "settle");
    await assert.rejects(escrow.write.closeJob([1n, 0]), "close");
    await assert.rejects(escrow.write.cancelJob([1n]), "cancel");
    await assert.rejects(escrow.write.topUp([1n, 10]), "top up someone else's job");
    await assert.rejects(escrow.write.requestClose([1n]), "request close of someone else's job");
    await assert.rejects(escrow.write.forceClose([1n]), "force close someone else's job");
    await assert.rejects(escrow.write.setCloseTimeout([0n]), "change the timeout");
    await assert.rejects(escrow.write.pause(), "pause the escrow");
    await assert.rejects(bonus.write.grant([a, CC(500), zeroHash, zeroHash]), "grant itself bonus");
    await assert.rejects(bonus.write.unlock([a, CC(1)]), "unlock bonus");
    await assert.rejects(bonus.write.consumeLocked([user.account.address, CC(1)]), "burn the victim's bonus");
    await assert.rejects(bonus.write.setDailyGrantCap([CC(1e9)]), "raise the bonus cap");
    await assert.rejects(payouts.write.accrue([a, 1n, zeroHash, CC(1000)]), "invent earnings");
    await assert.rejects(payouts.write.withdrawUSDG([a, 1n]), "withdraw vault USDG");
    await assert.rejects(pricing.write.setListing([LISTING, 1n, 0n, true]), "reprice a listing");
    await assert.rejects(pricing.write.setEconomics([1n, 10_000, 5_000, 0n]), "change the economics");
    await assert.rejects(vault.write.setTreasury([a]), "redirect the treasury");
    await assert.rejects(vault.write.setDepositCap([0n]), "change the cap");
    await assert.rejects(router.write.setSwapTarget([a, true]), "allow its own swap target");
    await assert.rejects(router.write.setToken([a, true]), "allow its own token");
    await assert.rejects(registry.write.setStatus([1n, 2]), "activate a node");

    assert.equal(await bal(attacker), 0n);
    assert.equal(await c.ComputeCredit.read.balanceOf([c.JobEscrow.address]), CC(300), "the escrow still holds the victim's lock");
  });

  it("a job can be paid out only once: no double refund, no replay after closing", async () => {
    await victimOpensJob();
    const escrowU = await as(c.JobEscrow, "JobEscrow", user);
    const escrowS = await as(c.JobEscrow, "JobEscrow", settler);
    await tx(escrowS.write.closeJob([1n, 20])); // 100 CC burned, 200 back
    assert.equal(await bal(user), CC(900));

    await assert.rejects(escrowS.write.closeJob([1n, 20]));
    await assert.rejects(escrowS.write.cancelJob([1n]));
    await assert.rejects(escrowS.write.settle([1n, 60]));
    await assert.rejects(escrowU.write.requestClose([1n]));
    await assert.rejects(escrowU.write.forceClose([1n]));
    await assert.rejects(escrowU.write.topUp([1n, 10]));
    assert.equal(await bal(user), CC(900));
    assert.equal(await c.ComputeCredit.read.balanceOf([c.JobEscrow.address]), 0n);
  });

  it("the user cannot dodge the bill: no early force-close, no cancel after usage was settled", async () => {
    await victimOpensJob();
    const escrowU = await as(c.JobEscrow, "JobEscrow", user);
    const escrowS = await as(c.JobEscrow, "JobEscrow", settler);
    await assert.rejects(escrowU.write.forceClose([1n]), "no request yet");
    await tx(escrowU.write.requestClose([1n]));
    await assert.rejects(escrowU.write.forceClose([1n]), "timeout not over");
    await networkHelpers.time.increase(29 * 60);
    await assert.rejects(escrowU.write.forceClose([1n]), "still inside the 30 minutes");
    // the settler bills the real usage inside the window, as the backend does
    await tx(escrowS.write.settle([1n, 40]));
    await assert.rejects(escrowS.write.cancelJob([1n]), "a settled job cannot be cancelled into a full refund");
    await networkHelpers.time.increase(2 * 60);
    await tx(escrowU.write.forceClose([1n]));
    assert.equal(await bal(user), CC(800), "40 minutes were paid for; only the unused 100 CC came back");
    await assert.rejects(escrowU.write.forceClose([1n]));
  });

  it("a stolen settler key can bill, but can never send a credit to itself", async () => {
    await victimOpensJob();
    const supplyBefore = (await c.ComputeCredit.read.totalSupply()) as bigint;
    const escrowS = await as(c.JobEscrow, "JobEscrow", settler);
    await assert.rejects(escrowS.write.settle([1n, 61]), "cannot bill past what is locked");
    await tx(escrowS.write.closeJob([1n, 60]));
    assert.equal(await bal(settler), 0n);
    assert.equal(await bal(attacker), 0n);
    assert.equal(supplyBefore - ((await c.ComputeCredit.read.totalSupply()) as bigint), CC(300), "billed credits are burned, not moved");
  });

  it("the settler's auto-renew stops at the user's allowance", async () => {
    await victimOpensJob(LISTING, 10); // 50 CC locked, allowance left: 950
    await tx((await as(c.ComputeCredit, "ComputeCredit", user)).write.approve([c.JobEscrow.address, CC(100)]));
    const escrowS = await as(c.JobEscrow, "JobEscrow", settler);
    await assert.rejects(escrowS.write.topUp([1n, 21]), "105 CC is more than the 100 CC allowance");
    await tx(escrowS.write.topUp([1n, 20]));
    await assert.rejects(escrowS.write.topUp([1n, 1]), "allowance is used up");
    // once the user asks to close, no more top-ups
    await tx((await as(c.JobEscrow, "JobEscrow", user)).write.requestClose([1n]));
    await tx((await as(c.ComputeCredit, "ComputeCredit", user)).write.approve([c.JobEscrow.address, CC(1000)]));
    await assert.rejects(escrowS.write.topUp([1n, 1]));
  });

  it("the exit cannot be switched off: pause does not block it and the timeout has a ceiling", async () => {
    await victimOpensJob();
    await assert.rejects(c.JobEscrow.write.setCloseTimeout([7n * 24n * 3600n + 1n]), "admin cannot set an endless wait");
    await tx(c.JobEscrow.write.setCloseTimeout([7n * 24n * 3600n]));
    await tx(c.JobEscrow.write.pause());
    const escrowU = await as(c.JobEscrow, "JobEscrow", user);
    await assert.rejects(escrowU.write.openJob([LISTING, 1, zeroHash]), "new jobs are paused");
    await tx(escrowU.write.requestClose([1n]));
    await networkHelpers.time.increase(7 * 24 * 3600 + 1);
    await tx(escrowU.write.forceClose([1n]));
    assert.equal(await bal(user), CC(1000), "everything came back");
  });

  const SWAP_ABI = parseAbi([
    "function exactInputSingle((address tokenIn,address tokenOut,uint24 fee,address recipient,uint256 amountIn,uint256 amountOutMinimum,uint160 sqrtPriceLimitX96) params) payable returns (uint256)",
  ]);
  const swapTo = (recipient: `0x${string}`, amountIn: bigint) =>
    encodeFunctionData({
      abi: SWAP_ABI,
      functionName: "exactInputSingle",
      args: [{ tokenIn: c.MockTSLA.address, tokenOut: c.USDG.address, fee: 500, recipient, amountIn, amountOutMinimum: 0n, sqrtPriceLimitX96: 0n }],
    });

  it("the payment router cannot be used to take someone else's tokens or mint unpaid credits", async () => {
    // the victim has approved the router, as every depositor does
    await tx(c.MockTSLA.write.mint([user.account.address, CC(5)]));
    await tx((await as(c.MockTSLA, "MockToken", user)).write.approve([c.PaymentRouter.address, CC(5)]));
    const router = await as(c.PaymentRouter, "PaymentRouter", attacker);
    const a = attacker.account.address;

    // 1. spend the victim's approval: the router only ever pulls from the caller
    await assert.rejects(router.write.buyWithToken([c.MockTSLA.address, CC(5), 0n, c.MockUniswapV3.address, swapTo(c.PaymentRouter.address, CC(5)), a, await later()]));
    assert.equal(await c.MockTSLA.read.balanceOf([user.account.address]), CC(5));

    // 2. pay with its own token but send the swap output to itself, hoping for credits as well
    await tx(c.MockTSLA.write.mint([a, CC(1)]));
    await tx((await as(c.MockTSLA, "MockToken", attacker)).write.approve([c.PaymentRouter.address, CC(1)]));
    await assert.rejects(router.write.buyWithToken([c.MockTSLA.address, CC(1), 0n, c.MockUniswapV3.address, swapTo(a, CC(1)), a, await later()]));
    assert.equal(await bal(attacker), 0n);
    assert.equal(await c.MockTSLA.read.balanceOf([a]), CC(1), "the failed attempt cost nothing");

    // 3. point the router at a contract that is not an allowlisted swap target (the token itself, the vault)
    const steal = encodeFunctionData({ abi: parseAbi(["function transferFrom(address,address,uint256) returns (bool)"]), functionName: "transferFrom", args: [user.account.address, a, CC(5)] });
    await assert.rejects(router.write.buyWithToken([c.MockTSLA.address, CC(1), 0n, c.MockTSLA.address, steal, a, await later()]));
    await assert.rejects(router.write.buyWithToken([c.MockTSLA.address, CC(1), 0n, c.CreditVault.address, "0x", a, await later()]));
    assert.equal(await c.MockTSLA.read.balanceOf([user.account.address]), CC(5));

    // 4. plain ETH sent to the router is refused, so nothing can be stranded there
    await assert.rejects(attacker.sendTransaction({ to: c.PaymentRouter.address, value: 1n }));
    assert.equal(await c.USDG.read.balanceOf([c.PaymentRouter.address]), 0n);
    assert.equal(await c.MockTSLA.read.balanceOf([c.PaymentRouter.address]), 0n);
  });

  it("credits are only ever minted against USDG that reached the treasury", async () => {
    const vault = await as(c.CreditVault, "CreditVault", attacker);
    await assert.rejects(vault.write.buyWithUSDG([USD(100)]), "no USDG, no credits");
    await assert.rejects(vault.write.buyFor([attacker.account.address, USD(100)]));
    await assert.rejects(vault.write.buyForWithAsset([attacker.account.address, USD(100), c.MockTSLA.address]));
    // and it cannot make the victim pay for it
    await tx((await as(c.USDG, "MockToken", user)).write.approve([c.CreditVault.address, USD(1000)]));
    await assert.rejects(vault.write.buyFor([attacker.account.address, USD(100)]), "the payer is always the caller");
    assert.equal(await c.USDG.read.balanceOf([user.account.address]), USD(1000));
    assert.equal(await c.ComputeCredit.read.totalSupply(), 0n);

    const treasuryBefore = (await c.USDG.read.balanceOf([admin.account.address])) as bigint;
    await tx((await as(c.CreditVault, "CreditVault", user)).write.buyWithUSDG([USD(25)]));
    assert.equal(((await c.USDG.read.balanceOf([admin.account.address])) as bigint) - treasuryBefore, USD(25));
    assert.equal(await c.ComputeCredit.read.totalSupply(), CC(2500));
  });

  it("a supplier is paid once: no double claim, no early USDG, nothing for other suppliers' work", async () => {
    await communityNode();
    await victimOpensJob(LISTING_NODE, 100);
    await tx((await as(c.JobEscrow, "JobEscrow", settler)).write.closeJob([1n, 100])); // 100 CC cost, 80 CC to the supplier
    await tx(c.USDG.write.mint([c.PayoutVault.address, USD(100)]));
    const pv = await as(c.PayoutVault, "PayoutVault", supplier);
    const thief = await as(c.PayoutVault, "PayoutVault", attacker);

    await assert.rejects(thief.write.claimCC(), "no earnings, nothing to claim");
    await assert.rejects(thief.write.claimUSDG([0n]));
    await assert.rejects(pv.write.claimUSDG([0n]), "hold period not over");
    await networkHelpers.time.increase(7 * 24 * 3600 + 1);
    await tx(pv.write.claimUSDG([0n]));
    assert.equal(await c.USDG.read.balanceOf([supplier.account.address]), USD(0.8));
    await assert.rejects(pv.write.claimUSDG([0n]), "already paid");
    await assert.rejects(pv.write.claimCC(), "cannot take the same earnings again as credits");
    assert.equal(await bal(supplier), 0n);
    assert.equal(await c.USDG.read.balanceOf([c.PayoutVault.address]), USD(99.2));
  });

  it("a node the oracle paused stays paused: the owner can only undo their own pause", async () => {
    await communityNode();
    const own = await as(c.SupplierRegistry, "SupplierRegistry", supplier);
    const orc = await as(c.SupplierRegistry, "SupplierRegistry", oracle);
    // the owner's own pause is theirs to lift
    await tx(own.write.setPausedByOwner([1n, true]));
    await tx(own.write.setPausedByOwner([1n, false]));
    assert.equal(await c.SupplierRegistry.read.isActive([1n]), true);
    // a pause set by the oracle (failed health check) is not
    await tx(orc.write.setStatus([1n, 3]));
    await assert.rejects(own.write.setPausedByOwner([1n, false]));
    assert.equal(await c.SupplierRegistry.read.isActive([1n]), false);
    await victimOpensJob(LISTING, 1);
    await assert.rejects((await as(c.JobEscrow, "JobEscrow", user)).write.openJob([LISTING_NODE, 10, zeroHash]), "no jobs on a suspended node");
    // strangers cannot touch the node at all, and only the oracle brings it back
    await assert.rejects((await as(c.SupplierRegistry, "SupplierRegistry", attacker)).write.setPausedByOwner([1n, false]));
    await tx(orc.write.setStatus([1n, 2]));
    assert.equal(await c.SupplierRegistry.read.isActive([1n]), true);
    // banned is final for the owner
    await tx(orc.write.setStatus([1n, 4]));
    await assert.rejects(own.write.setPausedByOwner([1n, false]));
  });

  it("supply is conserved across a job: what is burned plus what is refunded equals what was locked", async () => {
    await communityNode();
    await tx((await as(c.BonusLedger, "BonusLedger", granter)).write.grant([user.account.address, CC(30), zeroHash, zeroHash]));
    await victimOpensJob(LISTING_NODE, 100); // 100 CC cost: 30 bonus + 70 CC
    const supply0 = (await c.ComputeCredit.read.totalSupply()) as bigint;
    const escrowS = await as(c.JobEscrow, "JobEscrow", settler);
    await tx(escrowS.write.settle([1n, 10]));
    await tx(escrowS.write.settle([1n, 10])); // same total again: nothing is billed twice
    await tx(escrowS.write.settle([1n, 45]));
    await assert.rejects(escrowS.write.settle([1n, 44]), "minutes never go backwards");
    await tx(escrowS.write.closeJob([1n, 45]));

    const job = await c.JobEscrow.read.getJob([1n]);
    assert.equal(job.bonusUsed, CC(30));
    assert.equal(job.ccBurned, CC(15));
    assert.equal(job.lockedCC + job.lockedBonus, 0n);
    assert.equal(supply0 - ((await c.ComputeCredit.read.totalSupply()) as bigint), CC(15));
    assert.equal(await bal(user), CC(985));
    assert.equal(await c.ComputeCredit.read.balanceOf([c.JobEscrow.address]), 0n);
    assert.equal(await c.BonusLedger.read.locked([user.account.address]), 0n);
    assert.equal(await c.BonusLedger.read.available([user.account.address]), 0n);
    assert.equal(await c.PayoutVault.read.unclaimed([supplier.account.address]), CC(36), "80% of the 45 CC of work");
  });

  it("economics cannot be set to values that freeze payouts or over-pay", async () => {
    await assert.rejects(c.PricingConfig.write.setEconomics([10_000n, 8_000, 1_000, 366n * 24n * 3600n]), "hold longer than a year");
    await assert.rejects(c.PricingConfig.write.setEconomics([0n, 8_000, 1_000, 0n]), "free credits");
    await assert.rejects(c.PricingConfig.write.setEconomics([10_000n, 10_001, 1_000, 0n]), "supplier share over 100%");
    await assert.rejects(c.PricingConfig.write.setEconomics([10_000n, 8_000, 5_001, 0n]), "payout bonus over 50%");
    await assert.rejects(c.PricingConfig.write.setListing([LISTING, 0n, 0n, true]), "an active listing with a zero price");
  });
});
