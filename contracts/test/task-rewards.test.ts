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

  it("attacks: a claim cannot be replayed on another deployment, bent, reused for another task, or signed after the signer is removed", async () => {
    const me = user.account.address;
    // Same signer, same token, another TaskRewards: the signature names the contract it is for.
    const other = await viem.deployContract("TaskRewards", [admin.account.address, usdg.address, signer.account.address, limits]);
    await tx(usdg.write.mint([other.address, USD(100)]));
    const c = await signed(me, "first-purchase", USD(2));
    await assert.rejects(other.write.claim(c, { account: user.account }), /BadSignature/);

    // The same signature with the task swapped, or with the deadline moved.
    const [taskId, amount, deadline, signature] = c;
    await assert.rejects(claim([TASK("first-rental"), amount, deadline, signature]), /BadSignature/);
    await assert.rejects(claim([taskId, amount, deadline + 60n, signature]), /BadSignature/);

    // The mirrored (high-s) form of a valid signature, and a cut-off one, are refused outright.
    const N = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;
    const r = signature.slice(2, 66), sv = BigInt("0x" + signature.slice(66, 130)), v = parseInt(signature.slice(130, 132), 16);
    const flipped = `0x${r}${(N - sv).toString(16).padStart(64, "0")}${(v === 27 ? 28 : 27).toString(16)}`;
    await assert.rejects(claim([taskId, amount, deadline, flipped]), /ECDSAInvalidSignatureS/);
    await assert.rejects(claim([taskId, amount, deadline, signature.slice(0, 100)]), /ECDSAInvalidSignatureLength/);

    // The untouched claim still works, once.
    await tx(claim(c));
    await assert.rejects(claim(c), /AlreadyClaimed/);

    // A leaked key is shut out the moment the admin removes it; its old signatures die with it.
    const role = await rewards.read.CLAIM_SIGNER_ROLE();
    const pending = await signed(me, "connect-key", USD(1));
    await assert.rejects(rewards.write.revokeRole([role, signer.account.address], { account: outsider.account }), /AccessControlUnauthorizedAccount/);
    await tx(rewards.write.revokeRole([role, signer.account.address]));
    await assert.rejects(claim(pending), /BadSignature/);
    // The signer itself has no other power: it cannot take funds, change limits or pause.
    const as = { account: signer.account };
    await assert.rejects(rewards.write.withdraw([usdg.address, signer.account.address, 1n], as), /AccessControlUnauthorizedAccount/);
    await assert.rejects(rewards.write.setLimits([limits], as), /AccessControlUnauthorizedAccount/);
    await assert.rejects(rewards.write.pause(as), /AccessControlUnauthorizedAccount/);
  });

  it("attacks: the caps hold across many wallets, lowering a cap closes claims, and funds can always be taken back", async () => {
    // A leaked key signing for fresh wallets and made-up tasks still stops at the daily cap.
    const wallets = await viem.getWalletClients();
    let paid = 0n;
    for (let i = 4; i < 8; i++) {
      const w = wallets[i];
      const c = await signed(w.account.address, `made-up-${i}`, USD(5));
      if (paid + USD(5) <= limits.dailyCap) {
        await tx(claim(c, w));
        paid += USD(5);
      } else await assert.rejects(claim(c, w), /DailyCapReached/);
    }
    assert.equal(await rewards.read.totalPaid(), USD(10));
    assert.equal(await rewards.read.remainingToday(), USD(2));

    // Lowering the total cap below what was paid closes claims, with no underflow.
    await tx(rewards.write.setLimits([{ maxPerClaim: USD(5), dailyCap: USD(1000), totalCap: USD(5) }]));
    assert.equal(await rewards.read.remainingTotal(), 0n);
    await assert.rejects(claim(await signed(user.account.address, "a", USD(1))), /TotalCapReached/);

    // While paused, nobody can claim, and the admin can still take everything back.
    await tx(rewards.write.pause());
    const left = await rewards.read.available();
    await tx(rewards.write.withdraw([usdg.address, admin.account.address, left]));
    assert.equal(await rewards.read.available(), 0n);
    assert.equal(await usdg.read.balanceOf([admin.account.address]), left);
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
