import assert from "node:assert/strict";
import { describe, it, beforeEach } from "node:test";
import { network } from "hardhat";
import { keccak256, parseUnits, toHex } from "viem";

const USD = (n: number | string) => parseUnits(String(n), 6);
const UNTR = (n: number | string) => parseUnits(String(n), 18);
const CC = (n: number | string) => parseUnits(String(n), 18);
const DAY = 86_400;

describe("PayLater: borrow compute credits against staked UNTR", async () => {
  const { viem, networkHelpers } = await network.create();
  const [admin, user, signer, outsider, treasury, other] = await viem.getWalletClients();
  const pc = await viem.getPublicClient();
  const tx = async (p: Promise<`0x${string}`>) => pc.waitForTransactionReceipt({ hash: await p });
  const me = user.account.address;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let untr: any, usdg: any, bonus: any, pl: any;
  // $5 to $50 a loan, $80 lent at once, fee at most 5%, 30 days, and at least 1000 UNTR staked per dollar.
  const limits = { minPrincipal: USD(5), maxPrincipal: USD(50), maxOutstanding: USD(80), maxFeeBps: 500, maxTerm: BigInt(30 * DAY), minUntrPerUsdg: UNTR(1000) };

  beforeEach(async () => {
    untr = await viem.deployContract("MockToken", ["Unitary", "UNTR", 18]);
    usdg = await viem.deployContract("MockToken", ["USDG", "USDG", 6]);
    bonus = await viem.deployContract("BonusLedger", [admin.account.address, CC(1_000_000)]);
    pl = await viem.deployContract("PayLater", [admin.account.address, untr.address, usdg.address, bonus.address, treasury.account.address, signer.account.address, limits]);
    await tx(bonus.write.grantRole([keccak256(toHex("GRANTER_ROLE")), pl.address]));
    for (const w of [user, other]) {
      await tx(untr.write.mint([w.account.address, UNTR(1_000_000)]));
      await tx(usdg.write.mint([w.account.address, USD(1000)]));
      await tx(untr.write.approve([pl.address, 2n ** 255n], { account: w.account }));
      await tx(usdg.write.approve([pl.address, USD(1000)], { account: w.account }));
    }
  });

  const now = async () => BigInt(await networkHelpers.time.latest());
  const domain = async () => ({ name: "Unitary PayLater", version: "1", chainId: await pc.getChainId(), verifyingContract: pl.address });

  async function borrowArgs(who: `0x${string}`, principal: bigint, o: { fee?: bigint; minStake?: bigint; days?: number; by?: typeof signer; ttl?: number; nonce?: bigint } = {}) {
    const fee = o.fee ?? principal / 100n;
    const minStake = o.minStake ?? (principal * UNTR(4000)) / 1_000_000n;
    const dueAt = (await now()) + BigInt((o.days ?? 14) * DAY);
    const deadline = (await now()) + BigInt(o.ttl ?? 120);
    const nonce = o.nonce ?? ((await pl.read.nonces([who])) as bigint);
    const signature = await (o.by ?? signer).signTypedData({
      domain: await domain(),
      types: {
        Borrow: [
          { name: "user", type: "address" },
          { name: "nonce", type: "uint256" },
          { name: "principal", type: "uint256" },
          { name: "fee", type: "uint256" },
          { name: "minStake", type: "uint256" },
          { name: "dueAt", type: "uint64" },
          { name: "deadline", type: "uint256" },
        ],
      },
      primaryType: "Borrow",
      message: { user: who, nonce, principal, fee, minStake, dueAt, deadline },
    });
    return [principal, fee, minStake, dueAt, deadline, signature] as const;
  }
  async function settleSig(who: `0x${string}`, untrAmount: bigint, kind: 0 | 1, o: { by?: typeof signer; ttl?: number } = {}) {
    const deadline = (await now()) + BigInt(o.ttl ?? 120);
    const nonce = ((await pl.read.nonces([who])) as bigint) - 1n;
    const signature = await (o.by ?? signer).signTypedData({
      domain: await domain(),
      types: {
        Settle: [
          { name: "user", type: "address" },
          { name: "nonce", type: "uint256" },
          { name: "untrAmount", type: "uint256" },
          { name: "kind", type: "uint8" },
          { name: "deadline", type: "uint256" },
        ],
      },
      primaryType: "Settle",
      message: { user: who, nonce, untrAmount, kind, deadline },
    });
    return { deadline, signature };
  }
  const borrow = (args: readonly unknown[], who = user) => pl.write.borrow(args, { account: who.account });
  const stake = (n: bigint, who = user) => tx(pl.write.stake([n], { account: who.account }));

  it("stake, borrow credits, repay in USDG, unstake: nothing is kept", async () => {
    await stake(UNTR(100_000));
    assert.equal(await pl.read.staked([me]), UNTR(100_000));
    await tx(borrow(await borrowArgs(me, USD(20))));

    // $20 is 2000 credits, and they are bonus credits (compute only): no CC token moved.
    assert.equal(await bonus.read.available([me]), CC(2000));
    assert.equal(await pl.read.owed([me]), USD(20.2));
    assert.equal(await pl.read.outstanding(), USD(20));
    // The stake is held while the loan is open.
    await assert.rejects(pl.write.unstake([UNTR(1)], { account: user.account }), /LoanOpen/);

    await tx(pl.write.repay([me], { account: user.account }));
    assert.equal(await usdg.read.balanceOf([treasury.account.address]), USD(20.2));
    assert.equal(await pl.read.owed([me]), 0n);
    assert.equal(await pl.read.outstanding(), 0n);
    await tx(pl.write.unstake([UNTR(100_000)], { account: user.account }));
    assert.equal(await untr.read.balanceOf([me]), UNTR(1_000_000));
    assert.equal(await untr.read.balanceOf([pl.address]), 0n);
  });

  it("someone else can pay a loan, and a paid loan cannot be paid again", async () => {
    await stake(UNTR(100_000));
    await tx(borrow(await borrowArgs(me, USD(10))));
    await tx(pl.write.repay([me], { account: other.account }));
    assert.equal(await usdg.read.balanceOf([other.account.address]), USD(1000) - USD(10.1));
    await assert.rejects(pl.write.repay([me], { account: other.account }), /NoLoan/);
  });

  it("repay in UNTR from the wallet or from the stake, only at the signed amount", async () => {
    await stake(UNTR(100_000));
    await tx(borrow(await borrowArgs(me, USD(10))));
    const a = await settleSig(me, UNTR(12_000), 0);
    // A different amount, another wallet, or a signature meant for seizing does not work.
    await assert.rejects(pl.write.repayWithUntr([UNTR(1), false, a.deadline, a.signature], { account: user.account }), /BadSignature/);
    const s = await settleSig(me, UNTR(12_000), 1);
    await assert.rejects(pl.write.repayWithUntr([UNTR(12_000), false, s.deadline, s.signature], { account: user.account }), /BadSignature/);
    await tx(pl.write.repayWithUntr([UNTR(12_000), false, a.deadline, a.signature], { account: user.account }));
    assert.equal(await untr.read.balanceOf([treasury.account.address]), UNTR(12_000));
    assert.equal(await pl.read.staked([me]), UNTR(100_000));
    assert.equal(await pl.read.owed([me]), 0n);
    // The same signature cannot close the next loan: the loan number is part of it.
    await tx(borrow(await borrowArgs(me, USD(10))));
    await assert.rejects(pl.write.repayWithUntr([UNTR(12_000), false, a.deadline, a.signature], { account: user.account }), /BadSignature/);

    const b = await settleSig(me, UNTR(12_500), 0);
    await tx(pl.write.repayWithUntr([UNTR(12_500), true, b.deadline, b.signature], { account: user.account }));
    assert.equal(await pl.read.staked([me]), UNTR(87_500));
    assert.equal(await untr.read.balanceOf([treasury.account.address]), UNTR(24_500));
    assert.equal(await pl.read.totalStaked(), UNTR(87_500));
  });

  it("terms are bound to the wallet, the loan number, the signer and a short deadline", async () => {
    await stake(UNTR(100_000));
    await stake(UNTR(100_000), other);
    const args = await borrowArgs(me, USD(10));
    await assert.rejects(borrow(args, other), /BadSignature/);
    await assert.rejects(borrow(await borrowArgs(me, USD(10), { by: outsider })), /BadSignature/);
    await assert.rejects(borrow(await borrowArgs(me, USD(10), { ttl: 3600 })), /DeadlineTooFar/);
    const old = await borrowArgs(me, USD(10), { ttl: 60 });
    await networkHelpers.time.increase(120);
    await assert.rejects(borrow(old), /TermsExpired/);

    const first = await borrowArgs(me, USD(10));
    await tx(borrow(first));
    // One loan at a time, and the same terms never work twice.
    await assert.rejects(borrow(await borrowArgs(me, USD(10))), /LoanOpen/);
    await tx(pl.write.repay([me], { account: user.account }));
    await assert.rejects(borrow(first), /BadSignature/);
  });

  it("the onchain limits hold even when the signer signs something else", async () => {
    await stake(UNTR(1_000_000));
    await assert.rejects(borrow(await borrowArgs(me, USD(4))), /BelowMinimum/);
    await assert.rejects(borrow(await borrowArgs(me, USD(51))), /AboveMaximum/);
    await assert.rejects(borrow(await borrowArgs(me, USD(10), { fee: USD(0.51) })), /FeeTooHigh/);
    await assert.rejects(borrow(await borrowArgs(me, USD(10), { days: 31 })), /BadDueDate/);
    await assert.rejects(borrow(await borrowArgs(me, USD(10), { days: -1 })), /BadDueDate/);
    // The signer asks for no stake at all: the admin's floor of 1000 UNTR per dollar still applies.
    await tx(pl.write.unstake([UNTR(1_000_000)], { account: user.account }));
    await stake(UNTR(9_999));
    await assert.rejects(borrow(await borrowArgs(me, USD(10), { minStake: 0n })), /StakeTooSmall/);
    await stake(UNTR(1));
    // And the signed requirement applies when it is the larger one.
    await assert.rejects(borrow(await borrowArgs(me, USD(10))), /StakeTooSmall/);
    await tx(borrow(await borrowArgs(me, USD(10), { minStake: 0n })));

    // Everything lent at once is capped: $10 is out, the cap is $80, so $50 fits and then $50 more does not.
    await stake(UNTR(500_000), other);
    await tx(borrow(await borrowArgs(other.account.address, USD(50)), other));
    await tx(pl.write.repay([me], { account: user.account }));
    await stake(UNTR(500_000));
    await assert.rejects(borrow(await borrowArgs(me, USD(50))), /OutstandingCapReached/);
    await tx(borrow(await borrowArgs(me, USD(30))));

    await tx(pl.write.setLimits([{ ...limits, maxPrincipal: 0n }], { account: admin.account }));
    await tx(pl.write.repay([me], { account: user.account }));
    await assert.rejects(borrow(await borrowArgs(me, USD(10))), /LendingClosed/);
    await assert.rejects(pl.write.setLimits([limits], { account: outsider.account }), /AccessControl/);
  });

  it("an unpaid loan: the stake can be taken only after the due date and the grace period", async () => {
    await stake(UNTR(100_000));
    await tx(borrow(await borrowArgs(me, USD(10), { days: 7 })));
    const seize = async (amount: bigint) => {
      const s = await settleSig(me, amount, 1);
      return pl.write.seize([me, amount, s.deadline, s.signature], { account: outsider.account });
    };
    await assert.rejects(seize(UNTR(13_000)), /NotOverdue/);
    await networkHelpers.time.increase(7 * DAY + 60);
    // Due, but inside the three days of grace: still not takeable, and still payable.
    await assert.rejects(seize(UNTR(13_000)), /NotOverdue/);
    await networkHelpers.time.increase(3 * DAY);
    // A repay signature cannot be used to seize.
    const r = await settleSig(me, UNTR(13_000), 0);
    await assert.rejects(pl.write.seize([me, UNTR(13_000), r.deadline, r.signature], { account: outsider.account }), /BadSignature/);

    await tx(seize(UNTR(13_000)));
    assert.equal(await untr.read.balanceOf([treasury.account.address]), UNTR(13_000));
    assert.equal(await pl.read.staked([me]), UNTR(87_000));
    assert.equal(await pl.read.owed([me]), 0n);
    assert.equal(await pl.read.outstanding(), 0n);
    assert.equal(await pl.read.blocked([me]), false);
    // The rest of the stake is the wallet's again, and it may borrow again.
    await tx(pl.write.unstake([UNTR(87_000)], { account: user.account }));
    await assert.rejects(seize(UNTR(1)), /NoLoan/);
  });

  it("a stake that does not cover the debt is taken whole and the wallet is blocked until the admin clears it", async () => {
    await stake(UNTR(10_000));
    await tx(borrow(await borrowArgs(me, USD(10), { minStake: 0n, days: 1 })));
    await networkHelpers.time.increase(4 * DAY + 60);
    const s = await settleSig(me, UNTR(50_000), 1);
    await tx(pl.write.seize([me, UNTR(50_000), s.deadline, s.signature], { account: outsider.account }));
    assert.equal(await untr.read.balanceOf([treasury.account.address]), UNTR(10_000));
    assert.equal(await pl.read.staked([me]), 0n);
    assert.equal(await pl.read.blocked([me]), true);
    await stake(UNTR(100_000));
    await assert.rejects(borrow(await borrowArgs(me, USD(10))), /Blocked/);
    await assert.rejects(pl.write.clearBlock([me], { account: outsider.account }), /AccessControl/);
    await tx(pl.write.clearBlock([me], { account: admin.account }));
    await tx(borrow(await borrowArgs(me, USD(10))));
  });

  it("paused: no new stake or loan, but paying back and unstaking still work", async () => {
    await stake(UNTR(100_000));
    await tx(borrow(await borrowArgs(me, USD(10))));
    await tx(pl.write.pause({ account: admin.account }));
    await assert.rejects(pl.write.stake([UNTR(1)], { account: user.account }), /EnforcedPause/);
    await stake(UNTR(100_000), other).then(
      () => assert.fail("stake while paused"),
      () => undefined,
    );
    await tx(pl.write.repay([me], { account: user.account }));
    await tx(pl.write.unstake([UNTR(100_000)], { account: user.account }));
    await assert.rejects(borrow(await borrowArgs(me, USD(10))), /EnforcedPause/);
  });

  it("without the granter role on BonusLedger nothing can be borrowed", async () => {
    await tx(bonus.write.revokeRole([keccak256(toHex("GRANTER_ROLE")), pl.address]));
    await stake(UNTR(100_000));
    await assert.rejects(borrow(await borrowArgs(me, USD(10))), /AccessControl/);
    assert.equal(await pl.read.owed([me]), 0n);
  });
});
