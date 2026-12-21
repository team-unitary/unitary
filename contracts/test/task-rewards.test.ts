import assert from "node:assert/strict";
import { describe, it, beforeEach } from "node:test";
import { network } from "hardhat";
import { keccak256, parseUnits, toHex } from "viem";

const USD = (n: number | string) => parseUnits(String(n), 6);
const TASK = (id: string) => keccak256(toHex(id));

describe("TaskRewards: USDG rewards for completed tasks", async () => {
  const { viem, networkHelpers } = await network.create();
  const [admin, user, signer, outsider] = await viem.getWalletClients();
  const pc = await viem.getPublicClient();
  const tx = async (p: Promise<`0x${string}`>) => pc.waitForTransactionReceipt({ hash: await p });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let usdg: any, rewards: any;
  // At most $5 a claim, $12 a day and $20 in total.
  const limits = { maxPerClaim: USD(5), dailyCap: USD(12), totalCap: USD(20) };

  beforeEach(async () => {
    usdg = await viem.deployContract("MockToken", ["USDG", "USDG", 6]);
    rewards = await viem.deployContract("TaskRewards", [admin.account.address, usdg.address, signer.account.address, limits]);
    await tx(usdg.write.mint([rewards.address, USD(100)]));
  });

  async function signed(who: `0x${string}`, task: string, amount: bigint, opts: { by?: typeof signer; ttl?: number } = {}) {
    const deadline = BigInt((await networkHelpers.time.latest()) + (opts.ttl ?? 120));
    const taskId = TASK(task);
    const signature = await (opts.by ?? signer).signTypedData({
      domain: { name: "Unitary TaskRewards", version: "1", chainId: await pc.getChainId(), verifyingContract: rewards.address },
      types: {
        Claim: [
          { name: "user", type: "address" },
          { name: "taskId", type: "bytes32" },
          { name: "amount", type: "uint256" },
          { name: "deadline", type: "uint256" },
        ],
      },
      primaryType: "Claim",
      message: { user: who, taskId, amount, deadline },
    });
    return [taskId, amount, deadline, signature] as const;
  }
  const claim = (args: readonly unknown[], who = user) => rewards.write.claim(args, { account: who.account });

  it("pays exactly the signed USDG to the wallet that completed the task", async () => {
    const me = user.account.address;
    await tx(claim(await signed(me, "first-purchase", USD(2))));
    assert.equal(await usdg.read.balanceOf([me]), USD(2));
    assert.equal(await rewards.read.totalPaid(), USD(2));
    assert.equal(await rewards.read.remainingToday(), USD(10));
    assert.equal(await rewards.read.remainingTotal(), USD(18));
    assert.equal(await rewards.read.claimed([me, TASK("first-purchase")]), true);
    assert.equal(await rewards.read.claimed([me, TASK("first-rental")]), false);
  });

  it("a task pays once per wallet, only to its wallet, only before it expires, and only from the signer", async () => {
    const me = user.account.address;
    await tx(claim(await signed(me, "first-purchase", USD(2))));
    // A fresh signature for the same task does not help.
    await assert.rejects(claim(await signed(me, "first-purchase", USD(2))), /AlreadyClaimed/);
    // Another task is still open for this wallet, and the same task is open for another wallet.
    await tx(claim(await signed(me, "first-rental", USD(1))));
    await tx(claim(await signed(outsider.account.address, "first-purchase", USD(2)), outsider));

    // Someone else cannot use a claim signed for this wallet.
    await assert.rejects(claim(await signed(me, "connect-key", USD(1)), outsider), /BadSignature/);
    await assert.rejects(claim(await signed(me, "connect-key", USD(1), { by: outsider })), /BadSignature/);
    await assert.rejects(claim(await signed(me, "connect-key", USD(1), { ttl: 3600 })), /DeadlineTooFar/);

    // A changed amount no longer matches the signature.
    const [taskId, , deadline, signature] = await signed(me, "connect-key", USD(1));
    await assert.rejects(claim([taskId, USD(5), deadline, signature]), /BadSignature/);

    const late = await signed(me, "connect-key", USD(1));
    await networkHelpers.time.increase(300);
    await assert.rejects(claim(late), /ClaimExpired/);
  });

  it("a leaked signer key is bounded: per-claim cap, daily cap, total cap and the contract's own balance", async () => {
    const me = user.account.address;
    await assert.rejects(claim(await signed(me, "a", USD(5.01))), /AboveMaximum/);
    await assert.rejects(claim(await signed(me, "a", 0n)), /ZeroAmount/);
    await tx(claim(await signed(me, "a", USD(5))));
    await tx(claim(await signed(me, "b", USD(5))));
    await assert.rejects(claim(await signed(me, "c", USD(3))), /DailyCapReached/);
    await tx(claim(await signed(me, "c", USD(2))));
    // The daily cap is per UTC day; the total cap is forever.
    await networkHelpers.time.increase(86_400);
    await tx(claim(await signed(me, "d", USD(5))));
    await assert.rejects(claim(await signed(me, "e", USD(4))), /TotalCapReached/);
    await tx(claim(await signed(me, "e", USD(3))));
    assert.equal(await rewards.read.totalPaid(), USD(20));
    await networkHelpers.time.increase(86_400);
    await assert.rejects(claim(await signed(me, "f", USD(1))), /TotalCapReached/);

    // It can never pay more USDG than it holds.
    await tx(rewards.write.setLimits([{ maxPerClaim: USD(5), dailyCap: USD(1000), totalCap: USD(1000) }]));
    await tx(rewards.write.withdraw([usdg.address, admin.account.address, (await rewards.read.available()) - USD(1)]));
    await assert.rejects(claim(await signed(me, "f", USD(2))), /NotEnoughUsdg/);
    await tx(claim(await signed(me, "f", USD(1))));
  });

  it("only the admin changes limits or takes USDG out; pause and a zero cap stop claims", async () => {
    const as = { account: outsider.account };
    await assert.rejects(rewards.write.setLimits([limits], as), /AccessControlUnauthorizedAccount/);
    await assert.rejects(rewards.write.withdraw([usdg.address, outsider.account.address, 1n], as), /AccessControlUnauthorizedAccount/);
    await assert.rejects(rewards.write.pause(as), /AccessControlUnauthorizedAccount/);

    const me = user.account.address;
    await tx(rewards.write.pause());
    await assert.rejects(claim(await signed(me, "a", USD(1))), /EnforcedPause/);
    await tx(rewards.write.unpause());

    await tx(rewards.write.setLimits([{ ...limits, maxPerClaim: 0n }]));
    await assert.rejects(claim(await signed(me, "a", USD(1))), /RewardsClosed/);
  });
});
