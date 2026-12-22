// PayLater: deposit UNTR, rent straight against it, pay only what was used, get cashback for paying on time.
import assert from "node:assert/strict";
import { describe, it, beforeEach } from "node:test";
import { network } from "hardhat";
import { keccak256, parseUnits, toHex, zeroHash } from "viem";
import { deployAll } from "../scripts/deploy-lib.js";

const USD = (n: number | string) => parseUnits(String(n), 6);
const UNTR = (n: number | string) => parseUnits(String(n), 18);
const CC = (n: number | string) => parseUnits(String(n), 18);
const DAY = 86_400;
const LISTING = keccak256(toHex("provider:runpod:A4000"));
const RATE = CC(5); // 5 credits a minute = $0.05

describe("PayLater: rent against deposited UNTR and pay later", async () => {
  const { viem, networkHelpers } = await network.create();
  const [admin, user, settler, signer, outsider, treasury, other] = await viem.getWalletClients();
  const pc = await viem.getPublicClient();
  const tx = async (p: Promise<`0x${string}`>) => pc.waitForTransactionReceipt({ hash: await p });
  const me = user.account.address;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let c: Record<string, any>, pl: any, untr: any, usdg: any, bonus: any, escrow: any;
  // $50 a wallet, $80 over all wallets, due 14 days after the first rental, 5% cashback, 1000 UNTR per dollar.
  const limits = { maxLine: USD(50), maxOutstanding: USD(80), term: BigInt(14 * DAY), cashbackBps: 500, minUntrPerUsdg: UNTR(1000) };

  beforeEach(async () => {
    const d = await deployAll(viem, {
      admin: admin.account.address, treasury: treasury.account.address, settler: settler.account.address,
      bonusGranter: admin.account.address, oracle: admin.account.address, rateSetter: admin.account.address,
      bonusDailyCapCC: 100_000n, devMocks: true,
      payLater: { termsSigner: signer.account.address, limits: { maxLineUsd: 50n, maxOutstandingUsd: 80n, termDays: 14n, cashbackBps: 500, minUntrPerUsd: 1000n } },
    });
    c = {};
    for (const [k, addr] of Object.entries(d.contracts)) {
      const name = k === "UNTR" || k === "USDG" || (k.startsWith("Mock") && !["MockWETH", "MockUniswapV3"].includes(k)) ? "MockToken" : k;
      c[k] = await viem.getContractAt(name, addr);
    }
    pl = c.PayLater; untr = c.UNTR; usdg = c.USDG; bonus = c.BonusLedger; escrow = c.JobEscrow;
    await tx(c.PricingConfig.write.setListing([LISTING, RATE, 0n, true]));
    for (const w of [user, other]) {
      await tx(untr.write.mint([w.account.address, UNTR(1_000_000)]));
      await tx(usdg.write.mint([w.account.address, USD(1000)]));
      await tx(untr.write.approve([pl.address, 2n ** 255n], { account: w.account }));
      await tx(usdg.write.approve([pl.address, USD(1000)], { account: w.account }));
    }
  });

  const now = async () => BigInt(await networkHelpers.time.latest());
  const domain = async () => ({ name: "Unitary PayLater", version: "2", chainId: await pc.getChainId(), verifyingContract: pl.address });
  const acct = async (who: `0x${string}`) => {
    const [staked, debt, reserved, dueAt, nonce, blocked] = (await pl.read.accounts([who])) as [bigint, bigint, bigint, bigint, bigint, boolean];
    return { staked, debt, reserved, dueAt, nonce, blocked };
  };
  async function line(who: `0x${string}`, limit: bigint, o: { by?: typeof signer; ttl?: number } = {}) {
    const deadline = (await now()) + BigInt(o.ttl ?? 120);
    const signature = await (o.by ?? signer).signTypedData({
      domain: await domain(),
      types: { Line: [{ name: "user", type: "address" }, { name: "limit", type: "uint256" }, { name: "deadline", type: "uint256" }] },
      primaryType: "Line",
      message: { user: who, limit, deadline },
    });
    return [limit, deadline, signature] as const;
  }
  async function settle(who: `0x${string}`, usdgAmount: bigint, untrAmount: bigint, kind: 0 | 1, o: { by?: typeof signer } = {}) {
    const deadline = (await now()) + 120n;
    const signature = await (o.by ?? signer).signTypedData({
      domain: await domain(),
      types: { Settle: [{ name: "user", type: "address" }, { name: "nonce", type: "uint256" }, { name: "usdgAmount", type: "uint256" }, { name: "untrAmount", type: "uint256" }, { name: "kind", type: "uint8" }, { name: "deadline", type: "uint256" }] },
      primaryType: "Settle",
      message: { user: who, nonce: (await acct(who)).nonce, usdgAmount, untrAmount, kind, deadline },
    });
    return [deadline, signature] as const;
  }
  const rent = async (w: typeof user, mins: number, limit = USD(25)) =>
    tx(pl.write.rent([LISTING, BigInt(mins), zeroHash, ...(await line(w.account.address, limit))], { account: w.account }));
  /** The platform closes job `id` after `used` minutes, then anyone books it. */
  const finish = async (id: bigint, used: number) => {
    await tx(escrow.write.closeJob([id, BigInt(used)], { account: settler.account }));
    await tx(pl.write.collect([id], { account: outsider.account }));
  };

  it("deposit, rent with no credits, pay only what was used in USDG, get cashback, take the deposit back", async () => {
    await tx(pl.write.stake([UNTR(100_000)], { account: user.account }));
    assert.equal(await c.ComputeCredit.read.balanceOf([me]), 0n);
    await rent(user, 60); // 300 credits = $3 reserved
    assert.equal((await escrow.read.getJob([1n])).user.toLowerCase(), pl.address.toLowerCase());
    assert.equal((await pl.read.ownerOfJob([1n])).toLowerCase(), me.toLowerCase());
    let a = await acct(me);
    assert.equal(a.reserved, CC(300));
    assert.equal(a.debt, 0n);
    assert.ok(a.dueAt > 0n);
    await assert.rejects(pl.write.unstake([UNTR(1)], { account: user.account }), /InUse/);
    await assert.rejects(pl.write.collect([1n]), /StillOpen/);

    await finish(1n, 20); // used 20 of 60 minutes: 100 credits = $1
    a = await acct(me);
    assert.equal(a.reserved, 0n);
    assert.equal(a.debt, CC(100));
    assert.equal(await pl.read.owed([me]), USD(1));
    assert.equal(await pl.read.outstanding(), CC(100));
    await assert.rejects(pl.write.collect([1n]), /AlreadyCollected/);
    assert.equal(await bonus.read.available([pl.address]), CC(200), "unused credits wait in the contract");

    // The next rental reuses them: nothing new is granted for 40 minutes (200 credits).
    const day = (await now()) / 86_400n;
    const granted = (await bonus.read.grantedOnDay([day])) as bigint;
    await rent(user, 40);
    assert.equal(await bonus.read.grantedOnDay([day]), granted);
    await finish(2n, 40);
    assert.equal(await pl.read.owed([me]), USD(3));

    // Part now, the rest later; paying more than is owed only takes what is owed. 5% is the user's cashback in USDG.
    const t0 = (await usdg.read.balanceOf([treasury.account.address])) as bigint;
    const u0 = (await usdg.read.balanceOf([me])) as bigint;
    const o0 = (await usdg.read.balanceOf([other.account.address])) as bigint;
    await tx(pl.write.repay([me, USD(1)], { account: user.account }));
    assert.equal(u0 - ((await usdg.read.balanceOf([me])) as bigint), USD(0.95), "paying your own $1 costs $0.95");
    await tx(pl.write.repay([me, USD(100)], { account: other.account })); // anyone may pay; the cashback still goes to the user
    assert.equal(o0 - ((await usdg.read.balanceOf([other.account.address])) as bigint), USD(2));
    assert.equal(((await usdg.read.balanceOf([me])) as bigint) - u0, USD(-0.95 + 0.1));
    assert.equal(((await usdg.read.balanceOf([treasury.account.address])) as bigint) - t0, USD(2.85));
    assert.equal(await bonus.read.available([me]), 0n);
    a = await acct(me);
    assert.equal(a.debt, 0n);
    assert.equal(a.dueAt, 0n);
    assert.equal(await pl.read.outstanding(), 0n);
    await assert.rejects(pl.write.repay([me, USD(1)], { account: user.account }), /NothingOwed/);
    await tx(pl.write.unstake([UNTR(100_000)], { account: user.account }));
    assert.equal(await untr.read.balanceOf([me]), UNTR(1_000_000));
  });

  it("a cancelled rental costs nothing", async () => {
    await tx(pl.write.stake([UNTR(100_000)], { account: user.account }));
    await rent(user, 60);
    await tx(escrow.write.cancelJob([1n], { account: settler.account }));
    await tx(pl.write.collect([1n]));
    const a = await acct(me);
    assert.deepEqual([a.debt, a.reserved, a.dueAt], [0n, 0n, 0n]);
    await tx(pl.write.unstake([UNTR(100_000)], { account: user.account }));
  });

  it("pays in UNTR at the signed price, from the wallet or from the deposit", async () => {
    await tx(pl.write.stake([UNTR(100_000)], { account: user.account }));
    await rent(user, 200);
    await finish(1n, 200); // $10
    const t0 = (await untr.read.balanceOf([treasury.account.address])) as bigint;
    await tx(pl.write.repayWithUntr([USD(4), UNTR(4000), false, ...(await settle(me, USD(4), UNTR(4000), 0))], { account: user.account }));
    assert.equal(await pl.read.owed([me]), USD(6));
    // Signed terms work once, and only for the wallet and amounts they name.
    const s = await settle(me, USD(6), UNTR(6000), 0);
    await assert.rejects(pl.write.repayWithUntr([USD(6), UNTR(5000), true, ...s], { account: user.account }), /BadSignature/);
    await assert.rejects(pl.write.repayWithUntr([USD(6), UNTR(6000), true, ...(await settle(me, USD(6), UNTR(6000), 0, { by: outsider }))], { account: user.account }), /BadSignature/);
    // Even the signer cannot settle a dollar for dust.
    await assert.rejects(pl.write.repayWithUntr([USD(6), UNTR(100), true, ...(await settle(me, USD(6), UNTR(100), 0))], { account: user.account }), /BadAmount/);
    await tx(pl.write.repayWithUntr([USD(6), UNTR(6000), true, ...s], { account: user.account }));
    await assert.rejects(pl.write.repayWithUntr([USD(6), UNTR(6000), true, ...s], { account: user.account }), /NothingOwed/);
    assert.equal(((await untr.read.balanceOf([treasury.account.address])) as bigint) - t0, UNTR(10_000));
    assert.equal((await acct(me)).staked, UNTR(94_000));
    assert.equal(await usdg.read.balanceOf([me]), USD(1000), "no cashback pool yet: UNTR payments went through without it");

    // With a funded pool, paying in UNTR on time sends the cashback in USDG; the admin can take the pool back.
    await tx(usdg.write.mint([pl.address, USD(0.3)]));
    await rent(user, 200);
    await finish(2n, 200); // $10
    await tx(pl.write.repayWithUntr([USD(4), UNTR(4000), true, ...(await settle(me, USD(4), UNTR(4000), 0))], { account: user.account }));
    assert.equal(await usdg.read.balanceOf([me]), USD(1000.2));
    await tx(pl.write.repayWithUntr([USD(6), UNTR(6000), true, ...(await settle(me, USD(6), UNTR(6000), 0))], { account: user.account }));
    assert.equal(await usdg.read.balanceOf([me]), USD(1000.3), "the pool pays as far as it reaches ($0.10 of $0.30)");
    await tx(usdg.write.mint([pl.address, USD(5)]));
    await assert.rejects(pl.write.withdrawCashbackPool([outsider.account.address, USD(5)], { account: outsider.account }), /AccessControl/);
    await tx(pl.write.withdrawCashbackPool([admin.account.address, USD(5)], { account: admin.account }));
    assert.equal(await usdg.read.balanceOf([pl.address]), 0n);
  });

  it("the limits hold: signed line, cap per wallet, cap over all wallets, UNTR floor, signer and deadline", async () => {
    await tx(pl.write.stake([UNTR(30_000)], { account: user.account }));
    const r = (mins: number, l: readonly [bigint, bigint, `0x${string}`], w = user) => pl.write.rent([LISTING, BigInt(mins), zeroHash, ...l], { account: w.account });
    await assert.rejects(r(60, await line(me, USD(2))), /OverLine/); // $3 against a $2 line
    await assert.rejects(r(60, await line(me, USD(25), { by: outsider })), /BadSignature/);
    await assert.rejects(r(60, await line(other.account.address, USD(25))), /BadSignature/);
    await assert.rejects(r(60, await line(me, USD(25), { ttl: 3600 })), /Expired/);
    await assert.rejects(r(700, await line(me, USD(100))), /StakeTooSmall/); // $35 needs 35,000 UNTR
    await tx(pl.write.stake([UNTR(170_000)], { account: user.account }));
    await assert.rejects(r(1100, await line(me, USD(100))), /OverLine/); // $55 is over $50 a wallet
    await tx(r(1000, await line(me, USD(100)))); // $50
    await tx(pl.write.stake([UNTR(200_000)], { account: other.account }));
    await assert.rejects(r(700, await line(other.account.address, USD(100)), other), /OverOutstanding/); // $85 over $80
    await tx(r(600, await line(other.account.address, USD(100)), other)); // $80 in all
    // Topping up counts the same way, and only the owner may.
    await assert.rejects(pl.write.topUp([2n, 10n, ...(await line(other.account.address, USD(100)))], { account: other.account }), /OverOutstanding/);
    await assert.rejects(pl.write.topUp([2n, 10n, ...(await line(me, USD(100)))], { account: user.account }), /NotJobOwner/);
    await finish(1n, 0);
    await tx(pl.write.topUp([2n, 100n, ...(await line(other.account.address, USD(100)))], { account: other.account }));
    assert.equal((await acct(other.account.address)).reserved, CC(3500));
  });

  it("no new rental on an overdue debt; paying late gives no cashback", async () => {
    await tx(pl.write.stake([UNTR(100_000)], { account: user.account }));
    await rent(user, 100);
    await finish(1n, 100); // $5
    await networkHelpers.time.increase(15 * DAY);
    await assert.rejects(pl.write.rent([LISTING, 10n, zeroHash, ...(await line(me, USD(25)))], { account: user.account }), /Overdue/);
    const u0 = (await usdg.read.balanceOf([me])) as bigint;
    await tx(pl.write.repay([me, USD(5)], { account: user.account }));
    assert.equal(u0 - ((await usdg.read.balanceOf([me])) as bigint), USD(5), "late: the full amount, no cashback");
    await rent(user, 10); // a clean slate rents again
  });

  it("an overdue debt is closed from the deposit only after the grace period; a short deposit blocks the wallet", async () => {
    await tx(pl.write.stake([UNTR(100_000)], { account: user.account }));
    await rent(user, 400);
    await finish(1n, 400); // $20
    const take = UNTR(22_000); // $20 + 10% late charge at $0.001
    await assert.rejects(pl.write.seize([me, USD(20), take, ...(await settle(me, USD(20), take, 1))], { account: settler.account }), /NotOverdue/);
    await networkHelpers.time.increase(16 * DAY);
    await assert.rejects(pl.write.seize([me, USD(20), take, ...(await settle(me, USD(20), take, 1))], { account: settler.account }), /NotOverdue/);
    await networkHelpers.time.increase(2 * DAY);
    await assert.rejects(pl.write.seize([me, USD(10), take, ...(await settle(me, USD(10), take, 1))], { account: settler.account }), /BadAmount/);
    await assert.rejects(pl.write.seize([me, USD(20), take, ...(await settle(me, USD(20), take, 0))], { account: settler.account }), /BadSignature/);
    await tx(pl.write.seize([me, USD(20), take, ...(await settle(me, USD(20), take, 1))], { account: outsider.account }));
    let a = await acct(me);
    assert.deepEqual([a.debt, a.staked, a.blocked, a.dueAt], [0n, UNTR(78_000), false, 0n]);
    assert.equal(await untr.read.balanceOf([treasury.account.address]), take);
    await tx(pl.write.unstake([UNTR(78_000)], { account: user.account }));

    // The price fell: the deposit no longer covers the debt. All of it is taken and the wallet is blocked.
    const o = other.account.address;
    await tx(pl.write.stake([UNTR(25_000)], { account: other.account }));
    await rent(other, 400);
    await finish(2n, 400);
    await networkHelpers.time.increase(18 * DAY);
    await tx(pl.write.seize([o, USD(20), UNTR(60_000), ...(await settle(o, USD(20), UNTR(60_000), 1))], { account: settler.account }));
    a = await acct(o);
    assert.deepEqual([a.debt, a.staked, a.blocked], [0n, 0n, true]);
    await tx(pl.write.stake([UNTR(100_000)], { account: other.account }));
    await assert.rejects(pl.write.rent([LISTING, 10n, zeroHash, ...(await line(o, USD(25)))], { account: other.account }), /Blocked/);
    await assert.rejects(pl.write.clearBlock([o], { account: outsider.account }), /AccessControl/);
    await tx(pl.write.clearBlock([o], { account: admin.account }));
    await rent(other, 10);
  });

  it("paused: no new deposit or rental, but paying back, unstaking and the owner's forced exit still work", async () => {
    await tx(pl.write.stake([UNTR(100_000)], { account: user.account }));
    await rent(user, 100);
    await rent(user, 100);
    await finish(1n, 100);
    await tx(pl.write.pause({ account: admin.account }));
    await assert.rejects(pl.write.stake([UNTR(1)], { account: user.account }), /EnforcedPause/);
    await assert.rejects(pl.write.rent([LISTING, 10n, zeroHash, ...(await line(me, USD(25)))], { account: user.account }), /EnforcedPause/);
    await assert.rejects(pl.write.requestClose([2n], { account: other.account }), /NotJobOwner/);
    await tx(pl.write.requestClose([2n], { account: user.account }));
    await networkHelpers.time.increase(31 * 60);
    await tx(pl.write.forceClose([2n], { account: user.account }));
    await tx(pl.write.repay([me, USD(100)], { account: user.account }));
    const a = await acct(me);
    assert.deepEqual([a.debt, a.reserved], [0n, 0n]);
    await tx(pl.write.unstake([UNTR(100_000)], { account: user.account }));
  });

  it("without the granter role nothing can be rented", async () => {
    await tx(pl.write.stake([UNTR(100_000)], { account: user.account }));
    await tx(bonus.write.revokeRole([keccak256(toHex("GRANTER_ROLE")), pl.address], { account: admin.account }));
    await assert.rejects(pl.write.rent([LISTING, 200n, zeroHash, ...(await line(me, USD(25)))], { account: user.account }), /AccessControl/);
  });
});
