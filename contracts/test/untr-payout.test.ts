import assert from "node:assert/strict";
import { describe, it, beforeEach } from "node:test";
import { network } from "hardhat";
import { keccak256, parseUnits, toHex } from "viem";

const USD = (n: number | string) => parseUnits(String(n), 6);
const UNTR = (n: number | string) => parseUnits(String(n), 18);

describe("UntrPayout: supplier earnings paid in UNTR", async () => {
  const { viem, networkHelpers } = await network.create();
  const [admin, supplier, signer, treasury, outsider] = await viem.getWalletClients();
  const pc = await viem.getPublicClient();
  const tx = async (p: Promise<`0x${string}`>) => pc.waitForTransactionReceipt({ hash: await p });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let usdg: any, untr: any, payout: any;
  // Floor: one USDG buys at most 100,000 UNTR ($0.00001 per UNTR). Min $1, max $500 a payout, $1,000 a day.
  const limits = { maxUntrPerUsdgUnit: UNTR(100_000) / 10n ** 6n, minUsdg: USD(1), maxUsdg: USD(500), dailyCapUsdg: USD(1000) };
  let n = 0;

  beforeEach(async () => {
    usdg = await viem.deployContract("MockToken", ["USDG", "USDG", 6]);
    untr = await viem.deployContract("MockToken", ["Unitary", "UNTR", 18]);
    payout = await viem.deployContract("UntrPayout", [admin.account.address, usdg.address, untr.address, treasury.account.address, signer.account.address, limits]);
    await tx(untr.write.mint([payout.address, UNTR(50_000_000)]));
    await tx(usdg.write.mint([supplier.account.address, USD(2000)]));
    await tx(usdg.write.approve([payout.address, USD(2000)], { account: supplier.account }));
  });

  async function quote(user: `0x${string}`, usdgAmount: bigint, untrAmount: bigint, opts: { by?: typeof signer; ttl?: number } = {}) {
    const deadline = BigInt((await networkHelpers.time.latest()) + (opts.ttl ?? 120));
    const nonce = keccak256(toHex(`q${n++}`));
    const signature = await (opts.by ?? signer).signTypedData({
      domain: { name: "Unitary UntrPayout", version: "1", chainId: await pc.getChainId(), verifyingContract: payout.address },
      types: {
        Quote: [
          { name: "user", type: "address" },
          { name: "usdgAmount", type: "uint256" },
          { name: "untrAmount", type: "uint256" },
          { name: "deadline", type: "uint256" },
          { name: "nonce", type: "bytes32" },
        ],
      },
      primaryType: "Quote",
      message: { user, usdgAmount, untrAmount, deadline, nonce },
    });
    return [usdgAmount, untrAmount, deadline, nonce, signature] as const;
  }
  const convert = (args: readonly unknown[], who = supplier) => payout.write.convert(args, { account: who.account });

  it("pays exactly the quoted UNTR and sends the USDG to the treasury", async () => {
    const q = await quote(supplier.account.address, USD(100), UNTR(5_000_000));
    await tx(convert(q));
    assert.equal(await untr.read.balanceOf([supplier.account.address]), UNTR(5_000_000));
    assert.equal(await usdg.read.balanceOf([treasury.account.address]), USD(100));
    assert.equal(await usdg.read.balanceOf([payout.address]), 0n);
    assert.equal(await payout.read.totalUsdgIn(), USD(100));
    assert.equal(await payout.read.totalUntrOut(), UNTR(5_000_000));
    assert.equal(await payout.read.remainingToday(), USD(900));
  });

  it("a quote works once, only for its wallet, only before it expires, and only from the signer", async () => {
    const q = await quote(supplier.account.address, USD(10), UNTR(500_000));
    await tx(convert(q));
    await assert.rejects(convert(q), /QuoteUsed/);

    await tx(usdg.write.mint([outsider.account.address, USD(10)]));
    await tx(usdg.write.approve([payout.address, USD(10)], { account: outsider.account }));
    await assert.rejects(convert(await quote(supplier.account.address, USD(10), UNTR(500_000)), outsider), /BadSignature/);
    await assert.rejects(convert(await quote(supplier.account.address, USD(10), UNTR(500_000), { by: outsider })), /BadSignature/);
    await assert.rejects(convert(await quote(supplier.account.address, USD(10), UNTR(500_000), { ttl: 3600 })), /DeadlineTooFar/);

    const late = await quote(supplier.account.address, USD(10), UNTR(500_000));
    await networkHelpers.time.increase(300);
    await assert.rejects(convert(late), /QuoteExpired/);
  });

  it("a leaked signer key is bounded: price floor, per-payout cap, daily cap and the contract's own balance", async () => {
    const me = supplier.account.address;
    // More UNTR per USDG than the floor allows.
    await assert.rejects(convert(await quote(me, USD(10), UNTR(1_000_001))), /PriceBelowFloor/);
    await assert.rejects(convert(await quote(me, USD(0.5), UNTR(10))), /BelowMinimum/);
    await assert.rejects(convert(await quote(me, USD(501), UNTR(10))), /AboveMaximum/);
    await tx(convert(await quote(me, USD(500), UNTR(1))));
    await tx(convert(await quote(me, USD(500), UNTR(1))));
    await assert.rejects(convert(await quote(me, USD(1), UNTR(1))), /DailyCapReached/);
    // The cap is per UTC day.
    await networkHelpers.time.increase(86_400);
    await tx(convert(await quote(me, USD(1), UNTR(1))));
    // It can never pay more UNTR than it holds.
    await tx(payout.write.withdraw([untr.address, admin.account.address, (await payout.read.available()) - UNTR(10)]));
    await assert.rejects(convert(await quote(me, USD(1), UNTR(11))), /NotEnoughUntr/);
  });

  it("only the admin changes limits, treasury or takes UNTR out; pause stops payouts", async () => {
    const as = { account: outsider.account };
    await assert.rejects(payout.write.setLimits([limits], as), /AccessControlUnauthorizedAccount/);
    await assert.rejects(payout.write.setTreasury([outsider.account.address], as), /AccessControlUnauthorizedAccount/);
    await assert.rejects(payout.write.withdraw([untr.address, outsider.account.address, 1n], as), /AccessControlUnauthorizedAccount/);
    await assert.rejects(payout.write.pause(as), /AccessControlUnauthorizedAccount/);

    await tx(payout.write.pause());
    await assert.rejects(convert(await quote(supplier.account.address, USD(10), UNTR(1))), /EnforcedPause/);
    await tx(payout.write.unpause());

    await tx(payout.write.setLimits([{ ...limits, maxUntrPerUsdgUnit: 0n }]));
    await assert.rejects(convert(await quote(supplier.account.address, USD(10), UNTR(1))), /PayoutsClosed/);
  });
});
