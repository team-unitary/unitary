/**
 * Supplier earnings paid in UNTR (UntrPayout).
 *
 * PayoutVault only pays CC or USDG and cannot be changed, so UNTR is a second step: the supplier claims USDG, hands it
 * to UntrPayout and receives UNTR from that contract's own balance (funded by the treasury). The backend prices the
 * UNTR and signs that number; the contract pays exactly the signed amount.
 *
 * The supplier gets the lower of two amounts, so a pushed-down price never drains the contract:
 *   - what this much USDG would buy from the pool right now (USDG -> ETH at the Uniswap v3 price, then the UNTR pool
 *     with its own price impact), and
 *   - the amount at the median pool price of the last UNTR_MEDIAN_WINDOW_MIN minutes.
 * Onchain, the contract's price floor and its per-payout and daily caps bound it further.
 *
 * Only USDG a wallet really earned as a supplier can be converted: what it claimed from PayoutVault, minus what it has
 * already turned into UNTR, minus quotes it is still holding.
 */
import { randomBytes } from "node:crypto";
import { formatUnits, keccak256, parseUnits, toHex, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import type { Ctx } from "../context.ts";
import { ethWeiForUsdg } from "./payments.ts";
import { buyOutUntr, medianWeiPerUntr, readPool, UntrError } from "./untr.ts";

const ONE = 10n ** 18n;
const QUOTE_SIGNER_ROLE = keccak256(toHex("QUOTE_SIGNER_ROLE"));

/** The contract is in the deployment file (with the pool UNTR is priced from). */
export function untrPayoutConfigured(ctx: Ctx): boolean {
  const d = ctx.chain.deployment;
  return !!(d.untr && d.payments && d.contracts.UNTR && d.contracts.UntrPayout);
}
/** Payouts in UNTR are on: the contract is deployed and the quote signer key is set. */
export function untrPayoutEnabled(ctx: Ctx): boolean {
  return untrPayoutConfigured(ctx) && !!ctx.cfg.UNTR_QUOTE_SIGNER_PRIVATE_KEY;
}

const read = <T>(ctx: Ctx, fn: string, args: unknown[] = []) => ctx.chain.read<T>("UntrPayout", fn, args);

type Limits = { maxUntrPerUsdgUnit: bigint; minUsdg: bigint; maxUsdg: bigint; dailyCapUsdg: bigint };
async function limits(ctx: Ctx): Promise<Limits> {
  const l = await read<readonly bigint[]>(ctx, "limits");
  return { maxUntrPerUsdgUnit: l[0], minUsdg: l[1], maxUsdg: l[2], dailyCapUsdg: l[3] };
}

let signerChecked: Address | undefined;
async function quoteSigner(ctx: Ctx) {
  const account = privateKeyToAccount(ctx.cfg.UNTR_QUOTE_SIGNER_PRIVATE_KEY as Hex);
  if (signerChecked !== account.address) {
    if (!(await read<boolean>(ctx, "hasRole", [QUOTE_SIGNER_ROLE, account.address]))) {
      ctx.log("untr-payout", "the quote signer key does not hold QUOTE_SIGNER_ROLE on UntrPayout", { signer: account.address });
      throw new UntrError("UNTR payouts are not available right now.");
    }
    signerChecked = account.address;
  }
  return account;
}

/** Quotes a wallet is still holding: they count against what it may convert, so one claim cannot be quoted twice. */
const held = new Map<string, Array<{ usdg: bigint; expiresAt: number }>>();
function heldBy(wallet: string): bigint {
  const now = Math.floor(Date.now() / 1000);
  const live = (held.get(wallet) ?? []).filter((q) => q.expiresAt >= now);
  if (live.length) held.set(wallet, live);
  else held.delete(wallet);
  return live.reduce((t, q) => t + q.usdg, 0n);
}

/** USDG (base units) this wallet claimed as a supplier and has not turned into UNTR yet, as far as the chain shows. */
async function earnedUsdgLeft(ctx: Ctx, wallet: string): Promise<bigint> {
  const w = wallet.toLowerCase();
  const [claimed, converted] = await Promise.all([
    ctx.db.one<{ t: string }>("SELECT COALESCE(SUM(paid), 0)::text AS t FROM supplier_earnings WHERE supplier = $1 AND kind = 'claimed_usdg'", [w]),
    ctx.db.one<{ t: string }>("SELECT COALESCE(SUM(usdg_amount), 0)::text AS t FROM untr_payouts WHERE wallet = $1", [w]),
  ]);
  const left = BigInt((claimed?.t ?? "0").split(".")[0]) - BigInt((converted?.t ?? "0").split(".")[0]);
  return left > 0n ? left : 0n;
}

/** UNTR (18 decimals) that `usdg` USDG base units are worth for a payout, before the contract's floor. */
async function untrFor(ctx: Ctx, usdg: bigint): Promise<bigint> {
  const [pool, med, ethWei] = await Promise.all([readPool(ctx), medianWeiPerUntr(ctx), ethWeiForUsdg(ctx, usdg)]);
  if (!med) throw new UntrError("The UNTR price is still warming up. Try again in a few minutes.");
  if (!ethWei) throw new UntrError("UNTR cannot be priced right now. Try again in a minute.");
  const atPool = buyOutUntr(pool, ethWei);
  const atMedian = (ethWei * ONE) / med.median;
  const untr = atPool < atMedian ? atPool : atMedian;
  return (untr * BigInt(10_000 - ctx.cfg.UNTR_VALUE_HAIRCUT_BPS)) / 10_000n;
}

const usd = (v: bigint) => Number(formatUnits(v, 6)).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export type UntrPayoutStatus = {
  /** The option exists on this deployment (the contract is deployed). */
  available: boolean;
  /** It can be used right now. */
  open: boolean;
  /** Claimed USDG this wallet can still turn into UNTR. */
  convertibleUsdg: string;
  minUsdg: string;
  maxUsdg: string;
  /** UNTR one dollar buys right now, for the estimate on screen. Null while the price is warming up. */
  untrPerUsd: string | null;
};

/** What the Earn tab needs to show the UNTR choice. Never throws: a chain hiccup just shows it as closed. */
export async function untrPayoutStatus(ctx: Ctx, wallet: string): Promise<UntrPayoutStatus | undefined> {
  if (!untrPayoutConfigured(ctx)) return undefined;
  const closed: UntrPayoutStatus = { available: true, open: false, convertibleUsdg: "0", minUsdg: "0", maxUsdg: "0", untrPerUsd: null };
  if (!untrPayoutEnabled(ctx)) return closed;
  try {
    const [l, paused, stock, left, perUsd] = await Promise.all([
      limits(ctx),
      read<boolean>(ctx, "paused"),
      read<bigint>(ctx, "available"),
      earnedUsdgLeft(ctx, wallet),
      untrFor(ctx, 1_000_000n).catch(() => undefined),
    ]);
    return {
      available: true,
      open: !paused && l.maxUntrPerUsdgUnit > 0n && stock > 0n,
      convertibleUsdg: formatUnits(left, 6),
      minUsdg: formatUnits(l.minUsdg, 6),
      maxUsdg: formatUnits(l.maxUsdg, 6),
      untrPerUsd: perUsd ? formatUnits(perUsd, 18) : null,
    };
  } catch (e) {
    ctx.log("untr-payout", "status failed", { error: (e as Error).message.slice(0, 200) });
    return closed;
  }
}

export type UntrPayoutQuote = {
  usdg: string;
  untr: string;
  /** USD one UNTR costs in this quote. */
  pricePerUntr: string;
  expiresAt: number;
  tx: { to: Address; functionName: "convert"; args: string[]; approve: { token: Address; spender: Address; amount: string } };
};

/**
 * Signed quote to turn `amount` USDG (a decimal string) of claimed earnings into UNTR.
 * Throws UntrError with a message for the supplier when it cannot go through, so nobody signs a tx that reverts.
 */
export async function quoteUntrPayout(ctx: Ctx, user: Address, amount: string): Promise<UntrPayoutQuote> {
  if (!untrPayoutEnabled(ctx)) throw new UntrError("UNTR payouts are not available right now.");
  if (!/^\d+(\.\d{1,6})?$/.test(amount)) throw new UntrError("Enter a valid amount.");
  const usdg = parseUnits(amount, 6);
  const signer = await quoteSigner(ctx);
  if (await read<boolean>(ctx, "paused")) throw new UntrError("UNTR payouts are paused right now.");

  const [l, today, stock, left] = await Promise.all([limits(ctx), read<bigint>(ctx, "remainingToday"), read<bigint>(ctx, "available"), earnedUsdgLeft(ctx, user)]);
  if (l.maxUntrPerUsdgUnit === 0n) throw new UntrError("UNTR payouts are closed right now.");
  if (usdg < l.minUsdg) throw new UntrError(`The smallest UNTR payout is $${usd(l.minUsdg)}.`);
  if (usdg > l.maxUsdg) throw new UntrError(`The most one UNTR payout can be is $${usd(l.maxUsdg)} for now. Claim the rest in another payout.`);
  const free = left - heldBy(user.toLowerCase());
  if (usdg > free) {
    throw new UntrError(
      free > 0n
        ? `Only $${usd(free)} of your claimed earnings can be turned into UNTR right now.`
        : "UNTR payouts are for USDG you earned by renting out a GPU. Claim your earnings as USDG first; it can take a minute to show up here.",
    );
  }
  if (usdg > today) throw new UntrError(today < l.minUsdg ? "Today's UNTR payout limit has been reached. It opens again at 00:00 UTC." : `Only $${usd(today)} can still be paid in UNTR today.`);

  let untr = await untrFor(ctx, usdg);
  // The contract refuses a quote that gives more UNTR per USDG than its floor allows. Pay at the floor instead of failing.
  const floor = usdg * l.maxUntrPerUsdgUnit;
  if (untr > floor) untr = floor;
  if (untr === 0n) throw new UntrError("That amount is too small to price. Try a larger amount.");
  if (untr > stock) throw new UntrError("The UNTR payout pool is being refilled. Try again later, or keep your USDG.");

  const expiresAt = Math.floor(Date.now() / 1000) + ctx.cfg.QUOTE_TTL_SEC;
  const nonce = toHex(randomBytes(32));
  const contract = ctx.chain.addr("UntrPayout");
  const signature = await signer.signTypedData({
    domain: { name: "Unitary UntrPayout", version: "1", chainId: ctx.chain.deployment.chainId, verifyingContract: contract },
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
    message: { user, usdgAmount: usdg, untrAmount: untr, deadline: BigInt(expiresAt), nonce },
  });
  const w = user.toLowerCase();
  held.set(w, [...(held.get(w) ?? []), { usdg, expiresAt }]);
  ctx.log("untr-payout", "quote signed", { user, usdg: formatUnits(usdg, 6), untr: formatUnits(untr, 18) });
  return {
    usdg: formatUnits(usdg, 6),
    untr: formatUnits(untr, 18),
    pricePerUntr: formatUnits((usdg * 10n ** 30n) / untr, 18),
    expiresAt,
    tx: { to: contract, functionName: "convert", args: [usdg.toString(), untr.toString(), String(expiresAt), nonce, signature], approve: { token: ctx.chain.addr("USDG"), spender: contract, amount: usdg.toString() } },
  };
}

/** Operator view: how much UNTR is left to pay out and how much of today's cap is used. */
export async function untrPayoutOverview(ctx: Ctx) {
  if (!untrPayoutConfigured(ctx)) return null;
  const [l, paused, stock, today, usdgIn, untrOut] = await Promise.all([
    limits(ctx),
    read<boolean>(ctx, "paused"),
    read<bigint>(ctx, "available"),
    read<bigint>(ctx, "remainingToday"),
    read<bigint>(ctx, "totalUsdgIn"),
    read<bigint>(ctx, "totalUntrOut"),
  ]);
  return {
    enabled: untrPayoutEnabled(ctx),
    paused,
    untrAvailable: formatUnits(stock, 18),
    usdgLeftToday: formatUnits(today, 6),
    dailyCapUsdg: formatUnits(l.dailyCapUsdg, 6),
    maxPerPayoutUsdg: formatUnits(l.maxUsdg, 6),
    totalUsdgIn: formatUnits(usdgIn, 6),
    totalUntrOut: formatUnits(untrOut, 18),
  };
}
