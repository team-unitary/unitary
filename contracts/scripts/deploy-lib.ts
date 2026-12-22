import { STOCKS, DEV_ETH_PRICE_USD, type PaymentAsset, type PaymentsConfig } from "./payment-assets.js";
import { keccak256, parseUnits, toHex, type Address } from "viem";

/** Role ids, identical to the Solidity constants. */
export const ROLES = {
  MINTER: keccak256(toHex("MINTER_ROLE")),
  GRANTER: keccak256(toHex("GRANTER_ROLE")),
  ESCROW: keccak256(toHex("ESCROW_ROLE")),
  SETTLER: keccak256(toHex("SETTLER_ROLE")),
  ORACLE: keccak256(toHex("ORACLE_ROLE")),
  RATE_SETTER: keccak256(toHex("RATE_SETTER_ROLE")),
} as const;

export type DeployParams = {
  admin: Address;
  treasury: Address;
  /** Existing USDG token. Leave empty on dev chains to deploy a mock. */
  usdg?: Address;
  settler: Address;
  /** Holds AGENT_ROLE on AgentVault: may rent for an owner out of that owner's deposit. Defaults to the settler. */
  agent?: Address;
  bonusGranter: Address;
  oracle: Address;
  rateSetter: Address;
  /** Max bonus CC grantable per day, whole credits. */
  bonusDailyCapCC: bigint;
  /** Local/testnet: deploy mock stock tokens, WETH and a Uniswap-compatible mock DEX. */
  devMocks?: boolean;
  /** Mainnet: real Uniswap + stock token addresses to allowlist. */
  payments?: PaymentsConfig;
  /** Launch safety: most USDG the vault takes in total, and per purchase (whole dollars). Unset = no cap. */
  depositCapUsdg?: bigint;
  maxPurchaseUsdg?: bigint;
  /** Smallest deposit in whole USDG. Unset = the contract default ($1). */
  minPurchaseUsdg?: bigint;
  /** Deploy TaskRewards (USDG rewards for completed tasks) with the suite. */
  taskRewards?: TaskRewardsParams;
  /** Dev chains only: deploy PayLater (rent against deposited UNTR, pay later) with a mock UNTR token. */
  payLater?: { termsSigner: Address; limits: PayLaterLimits };
};

/** Whole dollars, whole days, and whole UNTR per dollar. */
export type PayLaterLimits = { maxLineUsd: bigint; maxOutstandingUsd: bigint; termDays: bigint; cashbackBps: number; minUntrPerUsd: bigint };

/** PayLater.Limits as the contract takes it. */
export function payLaterLimitsArg(l: PayLaterLimits) {
  if (l.maxLineUsd < 1n || l.maxLineUsd > l.maxOutstandingUsd) throw new Error("PayLater limits must satisfy: 1 <= most per wallet <= total outstanding");
  if (l.cashbackBps < 0 || l.cashbackBps > 2000) throw new Error("PayLater cashbackBps must be between 0 and 2000");
  if (l.termDays < 1n || l.termDays > 365n) throw new Error("PayLater termDays must be between 1 and 365");
  if (l.minUntrPerUsd < 1n) throw new Error("PayLater minUntrPerUsd must be at least 1");
  return {
    maxLine: parseUnits(l.maxLineUsd.toString(), 6),
    maxOutstanding: parseUnits(l.maxOutstandingUsd.toString(), 6),
    term: l.termDays * 86_400n,
    cashbackBps: l.cashbackBps,
    minUntrPerUsdg: parseUnits(l.minUntrPerUsd.toString(), 18),
  };
}

export type TaskRewardsParams = {
  /** Backend key that signs claims. It holds no funds and sends no transactions. */
  claimSigner: Address;
  limits: TaskRewardsLimits;
  /** Dev chains only: mint this much mock USDG (whole dollars) into the contract so claims can be paid. */
  devFundUsdg?: bigint;
};

/** Whole USDG. */
export type TaskRewardsLimits = { maxPerClaimUsdg: bigint; dailyCapUsdg: bigint; totalCapUsdg: bigint };

/** TaskRewards.Limits as the contract takes it. */
export function taskRewardsLimitsArg(l: TaskRewardsLimits) {
  const usd = (n: bigint) => parseUnits(n.toString(), 6);
  if (l.maxPerClaimUsdg > l.dailyCapUsdg || l.dailyCapUsdg > l.totalCapUsdg) throw new Error("TaskRewards limits must satisfy: per claim <= daily <= total");
  return { maxPerClaim: usd(l.maxPerClaimUsdg), dailyCap: usd(l.dailyCapUsdg), totalCap: usd(l.totalCapUsdg) };
}

export type UntrParams = {
  /** The UNTR token. Always the real one: there is no mock, so this only runs on mainnet or a fork of it. */
  token: Address;
  /** Backend key that signs deposit quotes. It holds no funds and sends no transactions. */
  quoteSigner: Address;
  limits: UntrLimits;
};

/** Human units: credits are whole CC, the ceiling is USD per UNTR. */
export type UntrLimits = {
  /** Price ceiling: a quote valuing UNTR above this is refused onchain. "0" = deposits closed. */
  maxUsdPerUntr: string;
  minCredits: bigint;
  maxCredits: bigint;
  dailyCapCredits: bigint;
  totalCapCredits: bigint;
  bonusBps: number;
};

/** UntrVault.Limits as the contract takes it. 1 CC = $0.01, so credits per UNTR = USD per UNTR * 100. */
export function untrLimitsArg(l: UntrLimits) {
  const cc = (n: bigint) => parseUnits(n.toString(), 18);
  return {
    maxCreditsPerUntr: parseUnits(l.maxUsdPerUntr, 18) * 100n,
    minCredits: cc(l.minCredits),
    maxCredits: cc(l.maxCredits),
    dailyCap: cc(l.dailyCapCredits),
    totalCap: cc(l.totalCapCredits),
    bonusBps: BigInt(l.bonusBps),
  };
}

/**
 * Deploys UntrVault next to an existing suite. If the caller is the admin
 * of ComputeCredit and BonusLedger it also grants the two roles the vault needs; otherwise it returns them as
 * `pendingGrants` for the admin to send.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function deployUntr(viem: any, contracts: Record<string, Address>, admin: Address, u: UntrParams) {
  const pc = await viem.getPublicClient();
  const wait = async (hash: `0x${string}`) => pc.waitForTransactionReceipt({ hash });
  const me = ((await viem.getWalletClients())[0].account.address as Address).toLowerCase();
  const out: Record<string, Address> = {};
  const token = u.token;
  const vault = await viem.deployContract("UntrVault", [admin, token, contracts.ComputeCredit, contracts.BonusLedger, u.quoteSigner, untrLimitsArg(u.limits)]);
  out.UNTR = token;
  out.UntrVault = vault.address as Address;
  const credit = await viem.getContractAt("ComputeCredit", contracts.ComputeCredit);
  const bonus = await viem.getContractAt("BonusLedger", contracts.BonusLedger);
  const pendingGrants: Array<{ contract: string; address: Address; role: string; roleId: `0x${string}`; to: Address }> = [];
  for (const [name, c, role, roleId] of [["ComputeCredit", credit, "MINTER_ROLE", ROLES.MINTER], ["BonusLedger", bonus, "GRANTER_ROLE", ROLES.GRANTER]] as const) {
    if (admin.toLowerCase() === me) await wait(await c.write.grantRole([roleId, vault.address]));
    else pendingGrants.push({ contract: name, address: c.address as Address, role, roleId, to: vault.address as Address });
  }
  return { contracts: out, pendingGrants };
}

export type Deployment = {
  chainId: number;
  deployedAt: string;
  startBlock: string;
  contracts: Record<string, Address>;
  payments?: PaymentsConfig;
  roles: Record<string, Address>;
  caps?: { depositCapUsdg: string | null; maxPurchaseUsdg: string | null; minPurchaseUsdg?: string | null };
  taskRewards?: { deployedAt: string; limits: Record<string, string> };
};

/**
 * Deploys and wires the full Unitary contract suite.
 * `viem` is the Hardhat network connection's viem helper.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function deployAll(viem: any, p: DeployParams): Promise<Deployment> {
  const pc = await viem.getPublicClient();
  const startBlock = await pc.getBlockNumber();
  const wait = async (hash: `0x${string}`) => pc.waitForTransactionReceipt({ hash });

  let usdgAddr = p.usdg;
  const contracts: Record<string, Address> = {};

  if (!usdgAddr) {
    const usdg = await viem.deployContract("MockToken", ["USDG (mock)", "USDG", 6]);
    usdgAddr = usdg.address as Address;
    contracts.MockUSDG = usdgAddr;
  }

  const credit = await viem.deployContract("ComputeCredit", [p.admin]);
  const pricing = await viem.deployContract("PricingConfig", [p.admin]);
  const bonus = await viem.deployContract("BonusLedger", [p.admin, parseUnits(p.bonusDailyCapCC.toString(), 18)]);
  const registry = await viem.deployContract("SupplierRegistry", [p.admin]);
  const vault = await viem.deployContract("CreditVault", [p.admin, usdgAddr, credit.address, pricing.address, p.treasury]);
  const router = await viem.deployContract("PaymentRouter", [p.admin, usdgAddr, vault.address]);
  const payouts = await viem.deployContract("PayoutVault", [p.admin, usdgAddr, credit.address, pricing.address]);
  const escrow = await viem.deployContract("JobEscrow", [
    p.admin,
    credit.address,
    bonus.address,
    pricing.address,
    registry.address,
    payouts.address,
  ]);

  // The agent's spending limit: needs no role on any other contract, so it can also be added to a live deployment.
  const agentVault = await viem.deployContract("AgentVault", [p.admin, credit.address, escrow.address, p.agent ?? p.settler]);
  contracts.AgentVault = agentVault.address;

  Object.assign(contracts, {
    USDG: usdgAddr,
    ComputeCredit: credit.address,
    PricingConfig: pricing.address,
    BonusLedger: bonus.address,
    SupplierRegistry: registry.address,
    CreditVault: vault.address,
    PaymentRouter: router.address,
    PayoutVault: payouts.address,
    JobEscrow: escrow.address,
  });

  // Wiring. Admin must be the deployer account for these calls.
  await wait(await credit.write.grantRole([ROLES.MINTER, vault.address]));
  await wait(await credit.write.grantRole([ROLES.MINTER, payouts.address]));
  await wait(await bonus.write.grantRole([ROLES.ESCROW, escrow.address]));
  await wait(await bonus.write.grantRole([ROLES.GRANTER, p.bonusGranter]));
  await wait(await payouts.write.grantRole([ROLES.ESCROW, escrow.address]));
  await wait(await escrow.write.grantRole([ROLES.SETTLER, p.settler]));
  await wait(await registry.write.grantRole([ROLES.ORACLE, p.oracle]));
  if (p.rateSetter.toLowerCase() !== p.admin.toLowerCase()) {
    await wait(await pricing.write.grantRole([ROLES.RATE_SETTER, p.rateSetter]));
  }

  // Caps go on before any token is allowlisted, so there is no uncapped moment.
  if (p.depositCapUsdg !== undefined) await wait(await vault.write.setDepositCap([parseUnits(p.depositCapUsdg.toString(), 6)]));
  if (p.maxPurchaseUsdg !== undefined) await wait(await vault.write.setMaxPurchase([parseUnits(p.maxPurchaseUsdg.toString(), 6)]));
  if (p.minPurchaseUsdg !== undefined) await wait(await vault.write.setMinPurchase([parseUnits(p.minPurchaseUsdg.toString(), 6)]));

  let payments: PaymentsConfig | undefined = p.payments;
  if (p.devMocks) {
    const usdg = await viem.getContractAt("MockToken", usdgAddr);
    const weth = await viem.deployContract("MockWETH", []);
    const deployerAddr = (await viem.getWalletClients())[0].account.address as Address;
    const dex = await viem.deployContract("MockUniswapV3", [usdgAddr, weth.address, deployerAddr]);
    await wait(await usdg.write.mint([dex.address, parseUnits("100000000", 6)]));
    const usd = (n: number) => parseUnits(n.toFixed(6), 6);
    await wait(await dex.write.setPrice([weth.address, usd(DEV_ETH_PRICE_USD)]));
    const tokens: PaymentAsset[] = [];
    for (const st of STOCKS) {
      const t = await viem.deployContract("MockToken", [`${st.name} (test)`, st.symbol, 18]);
      await wait(await dex.write.setPrice([t.address, usd(st.devPriceUsd)]));
      tokens.push({ symbol: st.symbol, name: st.name, address: t.address as Address, decimals: 18 });
      contracts[`Mock${st.symbol}`] = t.address as Address;
    }
    // The backend's rate setter mirrors live mainnet prices into the mock from here on.
    await wait(await dex.write.setPriceSetter([p.rateSetter]));
    contracts.MockWETH = weth.address as Address;
    contracts.MockUniswapV3 = dex.address as Address;
    payments = { swapRouter: dex.address as Address, quoter: dex.address as Address, weth: weth.address as Address, feeTiers: [500, 3000, 10000], tokens, mock: true };
  }
  if (payments) {
    await wait(await router.write.setToken(["0x0000000000000000000000000000000000000000", true])); // native ETH
    for (const t of payments.tokens) await wait(await router.write.setToken([t.address, true]));
    await wait(await router.write.setSwapTarget([payments.swapRouter, true]));
  }

  let taskRewards: Deployment["taskRewards"];
  if (p.taskRewards) {
    const limits = taskRewardsLimitsArg(p.taskRewards.limits);
    const rewards = await viem.deployContract("TaskRewards", [p.admin, usdgAddr, p.taskRewards.claimSigner, limits]);
    contracts.TaskRewards = rewards.address as Address;
    if (p.taskRewards.devFundUsdg) {
      if (!contracts.MockUSDG) throw new Error("devFundUsdg needs the mock USDG: real USDG cannot be minted");
      const usdg = await viem.getContractAt("MockToken", usdgAddr);
      await wait(await usdg.write.mint([rewards.address, parseUnits(p.taskRewards.devFundUsdg.toString(), 6)]));
    }
    taskRewards = { deployedAt: new Date().toISOString(), limits: Object.fromEntries(Object.entries(limits).map(([k, v]) => [k, v.toString()])) };
  }

  if (p.payLater) {
    if (!p.devMocks) throw new Error("payLater in the main deploy is for dev chains (mock UNTR). On mainnet use scripts/deploy-pay-later.ts");
    const untr = await viem.deployContract("MockToken", ["Unitary", "UNTR", 18]);
    const pl = await viem.deployContract("PayLater", [p.admin, untr.address, usdgAddr, escrow.address, p.treasury, p.payLater.termsSigner, payLaterLimitsArg(p.payLater.limits)]);
    await wait(await bonus.write.grantRole([ROLES.GRANTER, pl.address]));
    contracts.UNTR = untr.address as Address;
    contracts.PayLater = pl.address as Address;
  }

  return {
    chainId: await pc.getChainId(),
    deployedAt: new Date().toISOString(),
    startBlock: startBlock.toString(),
    contracts,
    payments,
    taskRewards,
    caps: { depositCapUsdg: p.depositCapUsdg?.toString() ?? null, maxPurchaseUsdg: p.maxPurchaseUsdg?.toString() ?? null, minPurchaseUsdg: p.minPurchaseUsdg?.toString() ?? null },
    roles: {
      admin: p.admin,
      treasury: p.treasury,
      settler: p.settler,
      bonusGranter: p.bonusGranter,
      oracle: p.oracle,
      rateSetter: p.rateSetter,
      ...(p.taskRewards ? { taskSigner: p.taskRewards.claimSigner } : {}),
      ...(p.payLater ? { payLaterSigner: p.payLater.termsSigner } : {}),
    },
  };
}
