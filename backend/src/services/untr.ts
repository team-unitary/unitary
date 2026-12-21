/**
 * UNTR deposits: burn UNTR, get credits plus a bonus (UntrVault).
 *
 * UNTR has a market price and its only real pool is a Uniswap v4 pool against ETH, so there is no swap here: the
 * backend values the UNTR, signs that number, and the vault burns the UNTR and mints exactly the signed credits.
 *
 * The value is the lower of two numbers, so a pushed-up price never gets through:
 *   - what this exact amount would sell for right now (pool price after its own price impact, then ETH -> USDG
 *     through the same Uniswap v3 quoter the other deposits use), and
 *   - the amount at the median pool price of the last UNTR_MEDIAN_WINDOW_MIN minutes.
 * Raising the quote takes holding the price up for more than half the window, and even then the vault's onchain
 * price ceiling and its per-deposit, daily and total caps bound what can be minted.
 */
import { randomBytes } from "node:crypto";
import { encodeAbiParameters, formatUnits, keccak256, parseAbi, toHex, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import type { Ctx } from "../context.ts";
import { kvGet, kvSet } from "../db.ts";

const PM_ABI = parseAbi(["function extsload(bytes32 slot) view returns (bytes32)"]);
const SUPPLY_ABI = parseAbi(["function totalSupply() view returns (uint256)"]);
const Q96 = 2n ** 96n;
const ONE = 10n ** 18n;
/** Storage slot of `_pools` in the v4 PoolManager. */
const POOLS_SLOT = 6n;
const SAMPLES_KEY = "untr.samples";
/** The vault's role id, same as keccak256("QUOTE_SIGNER_ROLE") in Solidity. */
const QUOTE_SIGNER_ROLE = keccak256(toHex("QUOTE_SIGNER_ROLE"));

export class UntrError extends Error {}

export type UntrLimits = { maxCreditsPerUntr: bigint; minCredits: bigint; maxCredits: bigint; dailyCap: bigint; totalCap: bigint; bonusBps: bigint };

/** UNTR is on when the deployment has the vault and the pool, and the quote signer key is set. */
export function untrConfigured(ctx: Ctx): boolean {
  const d = ctx.chain.deployment;
  return !!(d.untr && d.contracts.UNTR && d.contracts.UntrVault);
}
export function untrEnabled(ctx: Ctx): boolean {
  return untrConfigured(ctx) && !!ctx.cfg.UNTR_QUOTE_SIGNER_PRIVATE_KEY;
}

type Pool = { sqrtPriceX96: bigint; liquidity: bigint };

/** Current price and in-range liquidity of the UNTR/ETH pool, read straight from the PoolManager's storage. */
export async function readPool(ctx: Ctx): Promise<Pool> {
  const u = ctx.chain.deployment.untr!;
  const state = BigInt(keccak256(encodeAbiParameters([{ type: "bytes32" }, { type: "uint256" }], [u.poolId, POOLS_SLOT])));
  const [slot0, liq] = await Promise.all(
    [state, state + 3n].map((slot) => ctx.chain.pub.readContract({ address: u.poolManager, abi: PM_ABI, functionName: "extsload", args: [toHex(slot, { size: 32 })] })),
  );
  const sqrtPriceX96 = BigInt(slot0) & ((1n << 160n) - 1n);
  const liquidity = BigInt(liq) & ((1n << 128n) - 1n);
  if (sqrtPriceX96 === 0n || liquidity === 0n) throw new UntrError("UNTR has no pool liquidity right now.");
  return { sqrtPriceX96, liquidity };
}

// The pool is ETH (currency0) / UNTR (currency1), so its price is UNTR per ETH.
/** Wei of ETH one whole UNTR is worth at the pool's spot price. */
export const spotWeiPerUntr = (p: Pool) => (ONE * Q96 * Q96) / (p.sqrtPriceX96 * p.sqrtPriceX96);
/** Wei of ETH that selling `amount` UNTR into the pool would return, with its price impact (in-range liquidity). */
function sellOutWei(p: Pool, amount: bigint): bigint {
  const after = p.sqrtPriceX96 + (amount * Q96) / p.liquidity;
  return (p.liquidity * Q96 * (after - p.sqrtPriceX96)) / (after * p.sqrtPriceX96);
}

/** UNTR that `ethWei` of ETH would buy from the pool right now, with its price impact (in-range liquidity). */
export function buyOutUntr(p: Pool, ethWei: bigint): bigint {
  const after = (p.liquidity * Q96 * p.sqrtPriceX96) / (p.liquidity * Q96 + ethWei * p.sqrtPriceX96);
  return (p.liquidity * (p.sqrtPriceX96 - after)) / Q96;
}

type Sample = [timeMs: number, weiPerUntr: string];

async function loadSamples(ctx: Ctx): Promise<Sample[]> {
  const raw = await kvGet(ctx.db, SAMPLES_KEY);
  const cutoff = Date.now() - ctx.cfg.UNTR_MEDIAN_WINDOW_MIN * 60_000;
  return (raw ? (JSON.parse(raw) as Sample[]) : []).filter((s) => s[0] >= cutoff);
}

/** Worker: record the pool's spot price. Kept in the database, so a restart does not lose the window. */
export async function sampleUntrPrice(ctx: Ctx): Promise<void> {
  if (!untrConfigured(ctx)) return;
  const pool = await readPool(ctx);
  const samples = await loadSamples(ctx);
  samples.push([Date.now(), spotWeiPerUntr(pool).toString()]);
  await kvSet(ctx.db, SAMPLES_KEY, JSON.stringify(samples));
}

function median(values: bigint[]): bigint {
  const v = [...values].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const mid = v.length >> 1;
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2n;
}

export async function medianWeiPerUntr(ctx: Ctx): Promise<{ median: bigint; samples: number } | undefined> {
  const samples = await loadSamples(ctx);
  if (samples.length < ctx.cfg.UNTR_MIN_SAMPLES) return undefined;
  return { median: median(samples.map((s) => BigInt(s[1]))), samples: samples.length };
}

const vaultRead = <T>(ctx: Ctx, fn: string, args: unknown[] = []) => ctx.chain.read<T>("UntrVault", fn, args);

export async function untrLimits(ctx: Ctx): Promise<UntrLimits> {
  const l = await vaultRead<readonly bigint[]>(ctx, "limits");
  return { maxCreditsPerUntr: l[0], minCredits: l[1], maxCredits: l[2], dailyCap: l[3], totalCap: l[4], bonusBps: l[5] };
}

let signerChecked: Address | undefined;
/** The quote signer's account, after checking once that the vault really gave it the role. */
async function quoteSigner(ctx: Ctx) {
  const account = privateKeyToAccount(ctx.cfg.UNTR_QUOTE_SIGNER_PRIVATE_KEY as Hex);
  if (signerChecked !== account.address) {
    if (!(await vaultRead<boolean>(ctx, "hasRole", [QUOTE_SIGNER_ROLE, account.address]))) {
      ctx.log("untr", "the quote signer key does not hold QUOTE_SIGNER_ROLE on UntrVault", { signer: account.address });
      throw new UntrError("UNTR deposits are not available right now.");
    }
    signerChecked = account.address;
  }
  return account;
}

export type UntrValue = { ethWei: bigint; spotWeiPerUntr: bigint; medianWeiPerUntr: bigint; executableWei: bigint; samples: number };

/** ETH value of `amount` UNTR: the lower of what it sells for now and its value at the median price. */
export async function valueUntr(ctx: Ctx, amount: bigint): Promise<UntrValue> {
  const pool = await readPool(ctx);
  const med = await medianWeiPerUntr(ctx);
  if (!med) throw new UntrError("The UNTR price is still warming up. Try again in a few minutes.");
  const haircut = (wei: bigint) => (wei * BigInt(10_000 - ctx.cfg.UNTR_VALUE_HAIRCUT_BPS)) / 10_000n;
  const executable = haircut(sellOutWei(pool, amount));
  const atMedian = haircut((amount * med.median) / ONE);
  return { ethWei: executable < atMedian ? executable : atMedian, spotWeiPerUntr: spotWeiPerUntr(pool), medianWeiPerUntr: med.median, executableWei: executable, samples: med.samples };
}

const cc = (v: bigint) => Number(formatUnits(v, 18)).toLocaleString("en-US", { maximumFractionDigits: 2 });

export type UntrQuote = {
  usdgOut: bigint;
  /** USDG base units (6 decimals) one whole UNTR is worth in this quote, and at the pool's spot price, times 1e12 for display. */
  perTokenE12: bigint;
  marketE12: bigint;
  credits: bigint;
  bonusCredits: bigint;
  expiresAt: number;
  args: string[];
};

/**
 * Review for a UNTR deposit. `ethToUsdg` prices ETH through the Uniswap v3 quoter (the caller's bestQuote).
 * Throws UntrError with a message for the user when the deposit cannot go through, so nobody signs a tx that reverts.
 */
export async function quoteUntr(ctx: Ctx, amount: bigint, user: Address, usdgPerCredit: bigint, ethToUsdg: (wei: bigint) => Promise<bigint | undefined>): Promise<UntrQuote> {
  if (!untrEnabled(ctx)) throw new UntrError("UNTR deposits are not available right now.");
  const signer = await quoteSigner(ctx);
  if (await vaultRead<boolean>(ctx, "paused")) throw new UntrError("UNTR deposits are paused right now.");

  const v = await valueUntr(ctx, amount);
  const usdgOut = v.ethWei > 0n ? await ethToUsdg(v.ethWei) : 0n;
  if (!usdgOut) throw new UntrError("That amount of UNTR is too small to price. Try a larger amount.");
  const usdgPerEthE18 = (usdgOut * ONE) / v.ethWei; // USDG base units per whole ETH
  let credits = (usdgOut * ONE) / usdgPerCredit;

  const [l, today, total, grantCap, granted] = await Promise.all([
    untrLimits(ctx),
    vaultRead<bigint>(ctx, "remainingToday"),
    vaultRead<bigint>(ctx, "remainingTotal"),
    ctx.chain.read<bigint>("BonusLedger", "dailyGrantCap"),
    ctx.chain.read<bigint>("BonusLedger", "grantedOnDay", [BigInt(Math.floor(Date.now() / 86_400_000))]),
  ]);
  if (l.maxCreditsPerUntr === 0n) throw new UntrError("UNTR deposits are closed right now.");
  // The vault refuses a quote above its price ceiling. Price at the ceiling instead of failing: the user gets less, never more.
  const ceiling = (amount * l.maxCreditsPerUntr) / ONE;
  if (credits > ceiling) credits = ceiling;
  const bonusCredits = (credits * l.bonusBps) / 10_000n;
  const issued = credits + bonusCredits;
  if (credits < l.minCredits) throw new UntrError(`The smallest UNTR deposit is worth ${cc(l.minCredits)} CC ($${(Number(formatUnits(l.minCredits, 18)) / 100).toFixed(2)}). Enter more UNTR.`);
  if (issued > l.maxCredits) throw new UntrError(`The most one UNTR deposit can give is ${cc(l.maxCredits)} CC for now. Enter less UNTR.`);
  if (total < l.minCredits) throw new UntrError("UNTR deposits are paused: the launch limit has been reached. It will be raised soon.");
  if (issued > total) throw new UntrError(`Only ${cc(total)} CC can still come from UNTR (launch limit). Enter less UNTR.`);
  if (issued > today) throw new UntrError(today < l.minCredits ? "Today's UNTR deposit limit has been reached. It opens again at 00:00 UTC." : `Only ${cc(today)} CC can still come from UNTR today. Enter less UNTR.`);
  if (bonusCredits > (grantCap > granted ? grantCap - granted : 0n)) throw new UntrError("Today's bonus limit has been reached. UNTR deposits open again at 00:00 UTC.");

  const expiresAt = Math.floor(Date.now() / 1000) + ctx.cfg.QUOTE_TTL_SEC;
  const nonce = toHex(randomBytes(32));
  const vault = ctx.chain.addr("UntrVault");
  const signature = await signer.signTypedData({
    domain: { name: "Unitary UntrVault", version: "1", chainId: ctx.chain.deployment.chainId, verifyingContract: vault },
    types: {
      Quote: [
        { name: "user", type: "address" },
        { name: "untrAmount", type: "uint256" },
        { name: "credits", type: "uint256" },
        { name: "deadline", type: "uint256" },
        { name: "nonce", type: "bytes32" },
      ],
    },
    primaryType: "Quote",
    message: { user, untrAmount: amount, credits, deadline: BigInt(expiresAt), nonce },
  });
  ctx.log("untr", "quote signed", { user, untr: formatUnits(amount, 18), credits: formatUnits(credits, 18), samples: v.samples });
  return {
    usdgOut: (credits * usdgPerCredit) / ONE,
    perTokenE12: (credits * usdgPerCredit * 10n ** 12n) / amount,
    marketE12: (v.spotWeiPerUntr * usdgPerEthE18 * 10n ** 12n) / ONE,
    credits,
    bonusCredits,
    expiresAt,
    args: [amount.toString(), credits.toString(), String(expiresAt), nonce, signature],
  };
}

/** Public numbers for the website: UNTR burned through the vault and the token's supply now. */
export async function untrStats(ctx: Ctx): Promise<{ untrBurned: string; untrSupply: string } | undefined> {
  if (!untrConfigured(ctx)) return undefined;
  const [burned, supply] = await Promise.all([
    vaultRead<bigint>(ctx, "totalBurned"),
    ctx.chain.pub.readContract({ address: ctx.chain.deployment.contracts.UNTR, abi: SUPPLY_ABI, functionName: "totalSupply" }),
  ]);
  return { untrBurned: formatUnits(burned, 18), untrSupply: formatUnits(supply, 18) };
}

/** Operator view: how much of the caps is used, and what the price guard sees. */
export async function untrOverview(ctx: Ctx) {
  if (!untrConfigured(ctx)) return null;
  const [l, today, total, issued, burned, paused, pool, med] = await Promise.all([
    untrLimits(ctx),
    vaultRead<bigint>(ctx, "remainingToday"),
    vaultRead<bigint>(ctx, "remainingTotal"),
    vaultRead<bigint>(ctx, "totalIssued"),
    vaultRead<bigint>(ctx, "totalBurned"),
    vaultRead<boolean>(ctx, "paused"),
    readPool(ctx).catch(() => undefined),
    medianWeiPerUntr(ctx),
  ]);
  const f = (v: bigint) => formatUnits(v, 18);
  return {
    enabled: untrEnabled(ctx),
    paused,
    bonusBps: Number(l.bonusBps),
    ccIssuedToday: f(l.dailyCap > today ? l.dailyCap - today : 0n),
    dailyCapCC: f(l.dailyCap),
    ccIssuedTotal: f(issued),
    totalCapCC: f(l.totalCap),
    maxPerDepositCC: f(l.maxCredits),
    priceCeilingUsdPerUntr: formatUnits(l.maxCreditsPerUntr / 100n, 18),
    untrBurned: f(burned),
    price: { spotEthPerUntr: pool ? f(spotWeiPerUntr(pool)) : null, medianEthPerUntr: med ? f(med.median) : null, samples: med?.samples ?? 0, windowMinutes: ctx.cfg.UNTR_MEDIAN_WINDOW_MIN },
  };
}


