// AgentVault: the owner's deposit is the agent's spending limit. The agent can rent for that owner and nothing else.
import assert from "node:assert/strict";
import { describe, it, beforeEach } from "node:test";
import { network } from "hardhat";
import { keccak256, parseUnits, toHex, zeroHash } from "viem";
import { deployAll } from "../scripts/deploy-lib.js";

const CC = (n: number | string) => parseUnits(String(n), 18);
const USD = (n: number | string) => parseUnits(String(n), 6);
const LISTING = keccak256(toHex("provider:runpod:H100"));
const RATE = CC(5);

describe("AgentVault", async () => {
  const { viem, networkHelpers } = await network.create();
  const [admin, user, settler, agent, other, attacker] = await viem.getWalletClients();
  const pc = await viem.getPublicClient();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let c: Record<string, any>;
  const as = (contract: { address: `0x${string}` }, name: string, wallet: { account: unknown }) => viem.getContractAt(name, contract.address, { client: { wallet } });
  const tx = async (p: Promise<`0x${string}`>) => pc.waitForTransactionReceipt({ hash: await p });
  const cc = (who: `0x${string}`) => c.ComputeCredit.read.balanceOf([who]) as Promise<bigint>;
  const limit = (who: { account: { address: `0x${string}` } }) => c.AgentVault.read.balanceOf([who.account.address]) as Promise<bigint>;

  const fund = async (who: typeof user, usd: number, deposit: number) => {
    await tx(c.USDG.write.mint([who.account.address, USD(usd)]));
    await tx((await as(c.USDG, "MockToken", who)).write.approve([c.CreditVault.address, USD(usd)]));
    await tx((await as(c.CreditVault, "CreditVault", who)).write.buyWithUSDG([USD(usd)]));
    await tx((await as(c.ComputeCredit, "ComputeCredit", who)).write.approve([c.AgentVault.address, CC(deposit)]));
    await tx((await as(c.AgentVault, "AgentVault", who)).write.deposit([CC(deposit)]));
  };

  beforeEach(async () => {
    const d = await deployAll(viem, {
      admin: admin.account.address,
      treasury: admin.account.address,
      settler: settler.account.address,
      bonusGranter: admin.account.address,
      oracle: admin.account.address,
      rateSetter: admin.account.address,
      agent: agent.account.address,
      bonusDailyCapCC: 100_000n,
      devMocks: true,
    });
    c = {};
    for (const [k, addr] of Object.entries(d.contracts)) {
      const name = k === "MockUSDG" || k === "USDG" || (k.startsWith("Mock") && !["MockWETH", "MockUniswapV3"].includes(k)) ? "MockToken" : k;
      c[k] = await viem.getContractAt(name, addr);
    }
    await tx(c.PricingConfig.write.setListing([LISTING, RATE, 0n, true]));
    await fund(user, 20, 1000); // 2000 CC bought, 1000 CC is the agent's limit
  });

  it("the agent rents and extends inside the limit; unused credits return to the owner, who can withdraw", async () => {
    const v = await as(c.AgentVault, "AgentVault", agent);
    await tx(v.write.rentFor([user.account.address, LISTING, 60, zeroHash])); // 300 CC
    assert.equal(await limit(user), CC(700));
    assert.equal(await c.AgentVault.read.ownerOfJob([1n]), (await import("viem")).getAddress(user.account.address));
    assert.equal((await c.JobEscrow.read.getJob([1n])).user.toLowerCase(), c.AgentVault.address.toLowerCase());
    assert.equal(await c.ComputeCredit.read.allowance([c.AgentVault.address, c.JobEscrow.address]), 0n, "no standing allowance is left for the escrow");

    await tx(v.write.topUp([1n, 20])); // +100 CC
    assert.equal(await limit(user), CC(600));
    await assert.rejects(v.write.collect([1n]), /StillOpen/);

    await tx((await as(c.JobEscrow, "JobEscrow", settler)).write.closeJob([1n, 30])); // used 150 CC
    await tx((await as(c.AgentVault, "AgentVault", other)).write.collect([1n])); // anyone may account it back
    assert.equal(await limit(user), CC(850));
    await assert.rejects(v.write.collect([1n]), /AlreadyCollected/);

    const before = await cc(user.account.address);
    await tx((await as(c.AgentVault, "AgentVault", user)).write.withdraw([CC(850)]));
    assert.equal((await cc(user.account.address)) - before, CC(850));
    assert.equal(await cc(c.AgentVault.address), 0n, "the vault holds nothing it does not owe");
  });

  it("the agent cannot spend past the limit, and one owner's limit never pays for another owner", async () => {
    await fund(other, 20, 2000);
    const v = await as(c.AgentVault, "AgentVault", agent);
    await assert.rejects(v.write.rentFor([user.account.address, LISTING, 201, zeroHash])); // 1005 CC > 1000
    assert.equal(await limit(user), CC(1000));
    await tx(v.write.rentFor([user.account.address, LISTING, 200, zeroHash])); // exactly the limit
    assert.equal(await limit(user), 0n);
    await assert.rejects(v.write.topUp([1n, 1])); // nothing left, although the vault still holds the other owner's 2000 CC
    assert.equal(await limit(other), CC(2000));
    assert.equal(await cc(c.AgentVault.address), CC(2000));
  });

  it("nobody but the agent can rent, and the agent cannot take credits out", async () => {
    const bad = await as(c.AgentVault, "AgentVault", attacker);
    await assert.rejects(bad.write.rentFor([user.account.address, LISTING, 10, zeroHash]), /AccessControl/);
    await tx((await as(c.AgentVault, "AgentVault", agent)).write.rentFor([user.account.address, LISTING, 10, zeroHash]));
    await assert.rejects(bad.write.topUp([1n, 10]), /NotJobOwner/);
    await assert.rejects(bad.write.requestClose([1n]), /NotJobOwner/);
    await assert.rejects(bad.write.forceClose([1n]), /NotJobOwner/);
    await assert.rejects(bad.write.withdraw([CC(1)])); // no balance
    await assert.rejects((await as(c.AgentVault, "AgentVault", agent)).write.withdraw([CC(1)])); // the agent has no balance of its own
    // The admin has no way to move a balance either: the only functions that send credits are withdraw (own balance) and the escrow calls.
    await assert.rejects((await as(c.AgentVault, "AgentVault", admin)).write.rentFor([user.account.address, LISTING, 10, zeroHash]), /AccessControl/);
    // The settler's auto-renew path on the escrow cannot pull from the vault: it has no allowance outside a call.
    await assert.rejects((await as(c.JobEscrow, "JobEscrow", settler)).write.topUp([1n, 10]));
  });

  it("the owner can extend their own agent job and force-close it when the platform is silent", async () => {
    await tx((await as(c.AgentVault, "AgentVault", agent)).write.rentFor([user.account.address, LISTING, 60, zeroHash])); // 300
    const mine = await as(c.AgentVault, "AgentVault", user);
    await tx(mine.write.topUp([1n, 20])); // 100 more, from the owner's limit
    assert.equal(await limit(user), CC(600));
    await tx(mine.write.requestClose([1n]));
    await assert.rejects(mine.write.forceClose([1n]), /TooEarly/);
    await networkHelpers.time.increase(31 * 60);
    await tx(mine.write.forceClose([1n])); // nothing was settled: everything comes back
    assert.equal(await limit(user), CC(1000));
    await tx(mine.write.withdraw([CC(1000)]));
    assert.equal(await cc(c.AgentVault.address), 0n);
  });

  it("a cancelled job returns everything", async () => {
    await tx((await as(c.AgentVault, "AgentVault", agent)).write.rentFor([user.account.address, LISTING, 60, zeroHash]));
    await tx((await as(c.JobEscrow, "JobEscrow", settler)).write.cancelJob([1n]));
    await tx(c.AgentVault.write.collect([1n]));
    assert.equal(await limit(user), CC(1000));
  });
});
