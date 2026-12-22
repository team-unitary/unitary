/**
 * Pay later: borrow compute credits against staked UNTR (PayLater contract).
 *
 * A wallet stakes UNTR in the contract. Its credit line is a share (PAYLATER_LTV_BPS) of what the stake is worth,
 * valued the careful way UNTR deposits are: the lower of what it would sell for now and its value at the median pool
 * price. The backend signs the terms of a loan; the wallet sends them to the contract, which grants bonus credits
 * (compute only) and records the debt. The loan is paid back in USDG, or in UNTR at a signed price. A loan that is
 * still open three days after its due date is closed by taking UNTR from the stake, with a late charge.
 *
 * Signed terms are bounded onchain (see PayLater.sol), so a wrong price here cannot lend past the contract's caps.
 */
import { formatUnits, parseEventLogs, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { ABI } from "../chain.ts";
import type { Ctx } from "../context.ts";
import { kvGet, kvSet } from "../db.ts";
import { ethToUsdg } from "./payments.ts";
import { valueUntr, UntrError } from "./untr.ts";

const ONE = 10n ** 18n;
const USDG_PER_CREDIT = 10_000n; // base units per whole credit: 1 credit = $0.01
const GRACE_SEC = 3 * 86_400;
const CURSOR_KEY = "paylater.cursor";

export class PayLaterError extends Error {}

type Limits = { minPrincipal: bigint; maxPrincipal: bigint; maxOutstanding: bigint; maxFeeBps: number; maxTerm: bigint; minUntrPerUsdg: bigint };
type Loan = { principal: bigint; fee: bigint; borrowedAt: bigint; dueAt: bigint };

export function payLaterConfigured(ctx: Ctx): boolean {
  const c = ctx.chain.deployment.contracts;
  return !!(c.PayLater && c.UNTR);
}
/** Lending is on when the contract is deployed, UNTR can be priced, and the terms signer key is set. */
export function payLaterEnabled(ctx: Ctx): boolean {
  return payLaterConfigured(ctx) && !!ctx.cfg.UNTR_QUOTE_SIGNER_PRIVATE_KEY && (!!ctx.chain.deployment.untr || ctx.cfg.PAYLATER_DEV_USD_PER_UNTR > 0);
}

const read = <T>(ctx: Ctx, fn: string, args: unknown[] = []) => ctx.chain.read<T>("PayLater", fn, args);
/** The chain's own clock, in seconds: it is what the contract compares deadlines and due dates with. */
const chainNow = async (ctx: Ctx) => Number((await ctx.chain.pub.getBlock()).timestamp);

let signerChecked: Address | undefined;
/** The terms signer's account, after checking once that the contract really gave it the role. */
async function termsSigner(ctx: Ctx) {
  const account = privateKeyToAccount(ctx.cfg.UNTR_QUOTE_SIGNER_PRIVATE_KEY as Hex);
  if (signerChecked !== account.address) {
    const role = await read<Hex>(ctx, "TERMS_SIGNER_ROLE");
    if (!(await read<boolean>(ctx, "hasRole", [role, account.address]))) {
      ctx.log("paylater", "the signer key does not hold TERMS_SIGNER_ROLE on PayLater", { signer: account.address });
      throw new PayLaterError("Pay later is not available right now.");
    }
    signerChecked = account.address;
  }
  return account;
}

/** USDG base units that `amount` UNTR is worth, valued carefully. 0 when it is too small to price. */
export async function untrValueUsdg(ctx: Ctx, amount: bigint): Promise<bigint> {
  if (amount <= 0n) return 0n;
  if (!ctx.chain.deployment.untr) {
    if (!(ctx.cfg.PAYLATER_DEV_USD_PER_UNTR > 0)) throw new PayLaterError("UNTR cannot be priced on this network.");
    return (amount * BigInt(Math.round(ctx.cfg.PAYLATER_DEV_USD_PER_UNTR * 1e12))) / 10n ** 24n;
  }
  try {
    const v = await valueUntr(ctx, amount);
    return v.ethWei > 0n ? ((await ethToUsdg(ctx, v.ethWei)) ?? 0n) : 0n;
  } catch (e) {
    if (e instanceof UntrError) throw new PayLaterError(e.message);
    throw e;
  }
}

/**
 * UNTR whose careful value is at least `usdg`. Selling more moves the price, so the amount is grown until its value
 * covers the target. Capped at `max` (a stake, a balance): the result can be the cap with less value than asked.
 */
export async function untrForUsdg(ctx: Ctx, usdg: bigint, probe: bigint, max?: bigint): Promise<bigint> {
  if (usdg <= 0n) return 0n;
  let amount = probe > 0n ? probe : ONE * 1_000_000n;
  for (let i = 0; i < 8; i++) {
    const worth = await untrValueUsdg(ctx, amount);
    if (worth <= 0n) {
      amount *= 10n;
      continue;
    }
    if (i > 0 && worth >= usdg && worth <= (usdg * 102n) / 100n) break;
    // Aim one percent over the target, so rounding and a little price movement do not leave it short.
    amount = (amount * usdg * 101n) / (worth * 100n) + 1n;
    if (max !== undefined && amount >= max) return max;
  }
  return amount;
}

async function limits(ctx: Ctx): Promise<Limits> {
  const l = await read<readonly [bigint, bigint, bigint, number, bigint, bigint] | Limits>(ctx, "limits");
  if (Array.isArray(l)) return { minPrincipal: l[0], maxPrincipal: l[1], maxOutstanding: l[2], maxFeeBps: Number(l[3]), maxTerm: l[4], minUntrPerUsdg: l[5] };
  const o = l as Limits;
  return { ...o, maxFeeBps: Number(o.maxFeeBps) };
}

const usd = (v: bigint) => formatUnits(v, 6);
const fee = (ctx: Ctx, principal: bigint, days: number) => (principal * BigInt(ctx.cfg.PAYLATER_FEE_BPS_PER_30D) * BigInt(days) + 299_999n) / 300_000n;

export type PayLaterState = Awaited<ReturnType<typeof payLaterState>>;

/** Everything the app shows for one wallet: its stake, its line, its open loan, and the rules. */
export async function payLaterState(ctx: Ctx, wallet: Address) {
  const [staked, loan, blocked, l, outstanding, paused, grantCap, granted] = await Promise.all([
    read<bigint>(ctx, "staked", [wallet]),
    read<Loan>(ctx, "loanOf", [wallet]),
    read<boolean>(ctx, "blocked", [wallet]),
    limits(ctx),
    read<bigint>(ctx, "outstanding"),
    read<boolean>(ctx, "paused"),
    ctx.chain.read<bigint>("BonusLedger", "dailyGrantCap"),
    ctx.chain.read<bigint>("BonusLedger", "grantedOnDay", [BigInt(Math.floor(Date.now() / 86_400_000))]),
  ]);
  let stakeValue = 0n;
  let priceNote: string | undefined;
  try {
    stakeValue = await untrValueUsdg(ctx, staked);
  } catch (e) {
    if (!(e instanceof PayLaterError)) throw e;
    priceNote = e.message;
  }
  const line = (stakeValue * BigInt(ctx.cfg.PAYLATER_LTV_BPS)) / 10_000n;
  const open = loan.principal > 0n;
  const room = l.maxOutstanding > outstanding ? l.maxOutstanding - outstanding : 0n;
  const byFloor = l.minUntrPerUsdg > 0n ? (staked * 1_000_000n) / l.minUntrPerUsdg : line;
  const grantRoom = ((grantCap > granted ? grantCap - granted : 0n) * USDG_PER_CREDIT) / ONE;
  let available = [line, l.maxPrincipal, room, byFloor, grantRoom].reduce((a, b) => (b < a ? b : a));
  if (open || blocked || paused || !payLaterEnabled(ctx) || available < l.minPrincipal) available = 0n;
  const now = await chainNow(ctx);
  return {
    enabled: payLaterEnabled(ctx) && !paused && l.maxPrincipal > 0n,
    contract: ctx.chain.addr("PayLater"),
    untr: ctx.chain.deployment.contracts.UNTR,
    stakedUntr: formatUnits(staked, 18),
    stakeValueUsd: usd(stakeValue),
    lineUsd: usd(line),
    availableUsd: usd(available),
    availableCredits: String(available / USDG_PER_CREDIT),
    blocked,
    priceNote,
    loan: open
      ? {
          principalUsd: usd(loan.principal),
          feeUsd: usd(loan.fee),
          owedUsd: usd(loan.principal + loan.fee),
          owedUsdgWei: (loan.principal + loan.fee).toString(),
          credits: String(loan.principal / USDG_PER_CREDIT),
          borrowedAt: Number(loan.borrowedAt),
          dueAt: Number(loan.dueAt),
          seizableAt: Number(loan.dueAt) + GRACE_SEC,
          overdue: now > Number(loan.dueAt),
        }
      : null,
    rules: {
      ltvBps: ctx.cfg.PAYLATER_LTV_BPS,
      feeBpsPer30Days: ctx.cfg.PAYLATER_FEE_BPS_PER_30D,
      lateBps: ctx.cfg.PAYLATER_LATE_BPS,
      graceDays: GRACE_SEC / 86_400,
      minUsd: usd(l.minPrincipal),
      maxUsd: usd(l.maxPrincipal),
      maxDays: Number(l.maxTerm / 86_400n),
    },
  };
}

/** Signed terms for a loan of `credits` whole credits over `days` days. The wallet sends `args` to PayLater.borrow. */
export async function quoteBorrow(ctx: Ctx, wallet: Address, credits: number, days: number) {
  if (!payLaterEnabled(ctx)) throw new PayLaterError("Pay later is not available right now.");
  const signer = await termsSigner(ctx);
  const [staked, loan, blocked, l, outstanding, paused, nonce] = await Promise.all([
    read<bigint>(ctx, "staked", [wallet]),
    read<Loan>(ctx, "loanOf", [wallet]),
    read<boolean>(ctx, "blocked", [wallet]),
    limits(ctx),
    read<bigint>(ctx, "outstanding"),
    read<boolean>(ctx, "paused"),
    read<bigint>(ctx, "nonces", [wallet]),
  ]);
  if (paused || l.maxPrincipal === 0n) throw new PayLaterError("Pay later is paused right now.");
  if (blocked) throw new PayLaterError("This wallet has an unpaid loan on record and cannot borrow. Contact support to clear it.");
  if (loan.principal > 0n) throw new PayLaterError("You already have a loan open. Pay it back before borrowing again.");
  if (staked === 0n) throw new PayLaterError("Stake UNTR first: your credit line comes from your stake.");
  const principal = BigInt(Math.floor(credits)) * USDG_PER_CREDIT;
  const maxDays = Number(l.maxTerm / 86_400n);
  if (!(days >= 1) || days > maxDays) throw new PayLaterError(`Pick a term from 1 to ${maxDays} days.`);
  if (principal < l.minPrincipal) throw new PayLaterError(`The smallest loan is $${usd(l.minPrincipal)} (${l.minPrincipal / USDG_PER_CREDIT} CC).`);
  if (principal > l.maxPrincipal) throw new PayLaterError(`The largest loan is $${usd(l.maxPrincipal)} (${l.maxPrincipal / USDG_PER_CREDIT} CC) for now.`);
  const room = l.maxOutstanding > outstanding ? l.maxOutstanding - outstanding : 0n;
  if (principal > room) throw new PayLaterError(room < l.minPrincipal ? "The lending limit has been reached for now. Try again after some loans are paid back." : `Only $${usd(room)} can be lent right now. Borrow less.`);

  const stakeValue = await untrValueUsdg(ctx, staked);
  const line = (stakeValue * BigInt(ctx.cfg.PAYLATER_LTV_BPS)) / 10_000n;
  if (principal > line) throw new PayLaterError(`Your stake backs up to $${usd(line)} (${line / USDG_PER_CREDIT} CC). Stake more UNTR or borrow less.`);
  const floor = (principal * l.minUntrPerUsdg) / 1_000_000n;
  if (staked < floor) throw new PayLaterError(`This loan needs at least ${Number(formatUnits(floor, 18)).toLocaleString("en-US", { maximumFractionDigits: 0 })} UNTR staked. Stake more UNTR or borrow less.`);
  // The share of the stake this loan needs at today's price. The contract checks the stake is at least this.
  let minStake = (staked * principal) / line;
  if (minStake > staked) minStake = staked;

  const f = fee(ctx, principal, days);
  if (f * 10_000n > principal * BigInt(l.maxFeeBps)) throw new PayLaterError("The fee for this term is above the limit. Pick a shorter term.");
  const now = await chainNow(ctx);
  const dueAt = now + Math.floor(days) * 86_400;
  const deadline = now + ctx.cfg.QUOTE_TTL_SEC;
  const signature = await signer.signTypedData({
    domain: { name: "Unitary PayLater", version: "1", chainId: ctx.chain.deployment.chainId, verifyingContract: ctx.chain.addr("PayLater") },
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
    message: { user: wallet, nonce, principal, fee: f, minStake, dueAt: BigInt(dueAt), deadline: BigInt(deadline) },
  });
  ctx.log("paylater", "borrow terms signed", { wallet, principal: usd(principal), fee: usd(f), days });
  return {
    credits: String(principal / USDG_PER_CREDIT),
    principalUsd: usd(principal),
    feeUsd: usd(f),
    owedUsd: usd(principal + f),
    dueAt,
    expiresAt: deadline,
    args: [principal.toString(), f.toString(), minStake.toString(), String(dueAt), String(deadline), signature],
  };
}

async function signSettle(ctx: Ctx, wallet: Address, untrAmount: bigint, kind: 0 | 1) {
  const signer = await termsSigner(ctx);
  const nonce = (await read<bigint>(ctx, "nonces", [wallet])) - 1n;
  const deadline = (await chainNow(ctx)) + ctx.cfg.QUOTE_TTL_SEC;
  const signature = await signer.signTypedData({
    domain: { name: "Unitary PayLater", version: "1", chainId: ctx.chain.deployment.chainId, verifyingContract: ctx.chain.addr("PayLater") },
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
    message: { user: wallet, nonce, untrAmount, kind, deadline: BigInt(deadline) },
  });
  return { deadline, signature };
}

/** Signed terms to pay the wallet's loan in UNTR. The wallet sends `args` to PayLater.repayWithUntr. */
export async function quoteRepayUntr(ctx: Ctx, wallet: Address, fromStake: boolean) {
  if (!payLaterEnabled(ctx)) throw new PayLaterError("Paying in UNTR is not available right now. You can pay in USDG.");
  const [loan, staked] = await Promise.all([read<Loan>(ctx, "loanOf", [wallet]), read<bigint>(ctx, "staked", [wallet])]);
  if (loan.principal === 0n) throw new PayLaterError("You have no loan to pay.");
  const owed = loan.principal + loan.fee;
  const untrAmount = await untrForUsdg(ctx, owed, staked);
  if (fromStake && untrAmount > staked) throw new PayLaterError("Your stake is worth less than what you owe right now. Pay in USDG, or with UNTR from your wallet.");
  const { deadline, signature } = await signSettle(ctx, wallet, untrAmount, 0);
  ctx.log("paylater", "repay terms signed", { wallet, owed: usd(owed), untr: formatUnits(untrAmount, 18), fromStake });
  return { owedUsd: usd(owed), untr: formatUnits(untrAmount, 18), untrWei: untrAmount.toString(), fromStake, expiresAt: deadline, args: [untrAmount.toString(), fromStake, String(deadline), signature] };
}

// ---------------------------------------------------------------- worker

type Decoded = { eventName: string; args: Record<string, unknown>; blockNumber: bigint };

/** Follow PayLater's events into `paylater_loans`, so the worker knows which loans are open without scanning wallets. */
async function follow(ctx: Ctx) {
  const d = ctx.chain.deployment as unknown as { payLater?: { block?: string }; startBlock: number | string };
  const head = (await ctx.chain.logs.getBlockNumber()) - BigInt(ctx.cfg.CONFIRMATIONS);
  const raw = await kvGet(ctx.db, CURSOR_KEY);
  let from = raw ? BigInt(raw) + 1n : BigInt(d.payLater?.block ?? d.startBlock);
  while (from <= head) {
    const step = BigInt(ctx.cfg.INDEXER_BATCH_BLOCKS);
    const to = from + step - 1n < head ? from + step - 1n : head;
    const logs = await ctx.chain.logs.getLogs({ address: ctx.chain.addr("PayLater"), fromBlock: from, toBlock: to });
    for (const ev of parseEventLogs({ abi: ABI.PayLater, logs }) as unknown as Decoded[]) {
      const a = ev.args;
      const wallet = String(a.user ?? "").toLowerCase();
      if (ev.eventName === "Borrowed") {
        await ctx.db.query(
          `INSERT INTO paylater_loans (wallet, nonce, principal, fee, due_at, status) VALUES ($1,$2,$3,$4,to_timestamp($5),'open')
           ON CONFLICT (wallet, nonce) DO NOTHING`,
          [wallet, String(a.nonce), String(a.principal), String(a.fee), Number(a.dueAt)],
        );
      } else if (ev.eventName === "Repaid" || ev.eventName === "Seized") {
        await ctx.db.query("UPDATE paylater_loans SET status = $3, closed_at = now() WHERE wallet = $1 AND nonce = $2", [wallet, String(a.nonce), ev.eventName === "Repaid" ? "repaid" : "seized"]);
        if (ev.eventName === "Seized") {
          await ctx.db.query("INSERT INTO notifications (wallet, kind, message) VALUES ($1,'paylater',$2)", [
            wallet,
            a.blocked
              ? "Your pay-later loan was not paid. Your whole stake was taken and it did not cover the debt, so this wallet cannot borrow again."
              : "Your pay-later loan was not paid, so UNTR was taken from your stake to close it. The rest of your stake is yours to unstake.",
          ]);
        }
      }
    }
    await kvSet(ctx.db, CURSOR_KEY, to.toString());
    from = to + 1n;
  }
}

/** One round: follow events, remind wallets whose loan is due within a day, and close loans past their grace period. */
export async function payLaterOnce(ctx: Ctx) {
  if (!payLaterConfigured(ctx)) return;
  await follow(ctx);
  const due = await ctx.db.query<{ wallet: string; nonce: string }>(
    "SELECT wallet, nonce FROM paylater_loans WHERE status = 'open' AND reminded = false AND due_at < now() + interval '1 day'",
  );
  for (const r of due) {
    await ctx.db.query("UPDATE paylater_loans SET reminded = true WHERE wallet = $1 AND nonce = $2", [r.wallet, r.nonce]);
    await ctx.db.query("INSERT INTO notifications (wallet, kind, message) VALUES ($1,'paylater',$2)", [
      r.wallet,
      "Your pay-later loan is due within a day. Pay it in USDG or UNTR to keep your stake. After the due date there are 3 more days before UNTR is taken from your stake.",
    ]);
  }
  if (!payLaterEnabled(ctx)) return;
  const late = await ctx.db.query<{ wallet: string; nonce: string }>(
    `SELECT wallet, nonce FROM paylater_loans WHERE status = 'open' AND due_at < now() - make_interval(secs => $1) ORDER BY due_at LIMIT 10`,
    [GRACE_SEC + 300],
  );
  for (const r of late) {
    try {
      const wallet = r.wallet as Address;
      const [loan, staked] = await Promise.all([read<Loan>(ctx, "loanOf", [wallet]), read<bigint>(ctx, "staked", [wallet])]);
      if (loan.principal === 0n) continue; // closed already; the event will be followed next round
      const owed = ((loan.principal + loan.fee) * BigInt(10_000 + ctx.cfg.PAYLATER_LATE_BPS)) / 10_000n;
      // Asking for more than the stake holds takes the whole stake and blocks the wallet (see PayLater.seize).
      const need = await untrForUsdg(ctx, owed, staked, staked + 1n);
      const { deadline, signature } = await signSettle(ctx, wallet, need, 1);
      const tx = await ctx.chain.write("settler", "PayLater", "seize", [wallet, need, BigInt(deadline), signature]);
      ctx.log("paylater", "unpaid loan closed from the stake", { wallet, owedUsd: usd(owed), untr: formatUnits(need, 18), staked: formatUnits(staked, 18), tx });
    } catch (e) {
      ctx.log("paylater", "could not close an unpaid loan", { wallet: r.wallet, error: (e as Error).message.slice(0, 300) });
    }
  }
}

/** Operator view. */
export async function payLaterOverview(ctx: Ctx) {
  if (!payLaterConfigured(ctx)) return null;
  const [outstanding, totalStaked, l, paused] = await Promise.all([read<bigint>(ctx, "outstanding"), read<bigint>(ctx, "totalStaked"), limits(ctx), read<boolean>(ctx, "paused")]);
  const rows = await ctx.db.query<{ status: string; n: string; principal: string | null }>("SELECT status, COUNT(*)::text AS n, SUM(principal)::text AS principal FROM paylater_loans GROUP BY status");
  const overdue = await ctx.db.one<{ n: string }>("SELECT COUNT(*)::text AS n FROM paylater_loans WHERE status = 'open' AND due_at < now()");
  return {
    enabled: payLaterEnabled(ctx),
    paused,
    outstandingUsd: usd(outstanding),
    maxOutstandingUsd: usd(l.maxOutstanding),
    totalStakedUntr: formatUnits(totalStaked, 18),
    loans: Object.fromEntries(rows.map((r) => [r.status, { count: Number(r.n), principalUsd: usd(BigInt(String(r.principal ?? "0").split(".")[0])) }])),
    overdue: Number(overdue?.n ?? 0),
  };
}
