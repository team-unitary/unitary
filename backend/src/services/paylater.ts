/**
 * Pay later: rent against deposited UNTR and pay afterwards (PayLater contract).
 *
 * A wallet deposits UNTR in the contract and rents GPUs straight from it, with no credits of its own: the contract
 * opens the job in JobEscrow and pays with bonus credit it grants itself. When a rental ends, what it used becomes
 * the wallet's debt. The wallet pays in USDG, or in UNTR at a signed price, and gets a cashback in USDG when it pays
 * before the due date (a UNTR payment's cashback comes from the contract's USDG pool). A debt still open three days after its due date is closed by taking UNTR from the
 * deposit, with a late charge.
 *
 * How much a deposit backs is a share (PAYLATER_LTV_BPS) of what it is worth, valued the careful way UNTR deposits
 * are: the lower of what it would sell for now and its value at the median pool price. The backend signs that limit;
 * the contract bounds it (see PayLater.sol), so a wrong price here cannot go past the contract's caps.
 */
import { formatUnits, parseEventLogs, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { ABI } from "../chain.ts";
import type { Ctx } from "../context.ts";
import { kvGet, kvSet } from "../db.ts";
import { ethToUsdg } from "./payments.ts";
import { valueUntr, UntrError } from "./untr.ts";

const ONE = 10n ** 18n;
const CREDIT_PER_USDG_UNIT = 10n ** 14n; // credit wei per USDG base unit: 1 credit = $0.01
const GRACE_SEC = 3 * 86_400;
const CURSOR_KEY = "paylater.cursor";

export class PayLaterError extends Error {}

type Limits = { maxLine: bigint; maxOutstanding: bigint; term: bigint; cashbackBps: number; minUntrPerUsdg: bigint };
type Account = { staked: bigint; debt: bigint; reserved: bigint; dueAt: bigint; nonce: bigint; blocked: boolean };

export function payLaterConfigured(ctx: Ctx): boolean {
  const c = ctx.chain.deployment.contracts;
  return !!(c.PayLater && c.UNTR);
}
/** Renting on credit is on when the contract is deployed, UNTR can be priced, and the terms signer key is set. */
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
  const l = await read<readonly [bigint, bigint, bigint, number, bigint] | Limits>(ctx, "limits");
  if (Array.isArray(l)) return { maxLine: l[0], maxOutstanding: l[1], term: l[2], cashbackBps: Number(l[3]), minUntrPerUsdg: l[4] };
  const o = l as Limits;
  return { ...o, cashbackBps: Number(o.cashbackBps) };
}
async function account(ctx: Ctx, wallet: Address): Promise<Account> {
  const a = await read<readonly [bigint, bigint, bigint, bigint, bigint, boolean] | Account>(ctx, "accounts", [wallet]);
  if (Array.isArray(a)) return { staked: a[0], debt: a[1], reserved: a[2], dueAt: BigInt(a[3]), nonce: BigInt(a[4]), blocked: a[5] };
  const o = a as Account;
  return { ...o, dueAt: BigInt(o.dueAt), nonce: BigInt(o.nonce) };
}

const usd = (v: bigint) => formatUnits(v, 6);
/** USDG held by the contract: the pool that pays the cashback of payments made in UNTR. */
const cashbackPool = (ctx: Ctx) =>
  ctx.chain.pub.readContract({ address: ctx.chain.deployment.contracts.USDG as Address, abi: ABI.ERC20, functionName: "balanceOf", args: [ctx.chain.addr("PayLater")] }) as Promise<bigint>;
/** Credits (wei) as USDG base units, rounded up like the contract does. */
const toUsdg = (credits: bigint) => (credits + CREDIT_PER_USDG_UNIT - 1n) / CREDIT_PER_USDG_UNIT;
const DOMAIN = (ctx: Ctx) => ({ name: "Unitary PayLater", version: "2", chainId: ctx.chain.deployment.chainId, verifyingContract: ctx.chain.addr("PayLater") });

/** The most `wallet` may owe right now (USDG units), from its deposit's value and every cap. */
async function lineOf(ctx: Ctx, a: Account, l: Limits) {
  let stakeValue = 0n;
  let priceNote: string | undefined;
  try {
    stakeValue = await untrValueUsdg(ctx, a.staked);
  } catch (e) {
    if (!(e instanceof PayLaterError)) throw e;
    priceNote = e.message;
  }
  const byValue = (stakeValue * BigInt(ctx.cfg.PAYLATER_LTV_BPS)) / 10_000n;
  const byFloor = (a.staked * 1_000_000n) / l.minUntrPerUsdg;
  const line = [byValue, byFloor, l.maxLine].reduce((x, y) => (y < x ? y : x));
  return { stakeValue, line, priceNote };
}

export type PayLaterState = Awaited<ReturnType<typeof payLaterState>>;

/** Everything the app shows for one wallet: its deposit, its limit, what it owes, and the rules. */
export async function payLaterState(ctx: Ctx, wallet: Address) {
  const [a, l, outstanding, paused, now, pool] = await Promise.all([
    account(ctx, wallet),
    limits(ctx),
    read<bigint>(ctx, "outstanding"),
    read<boolean>(ctx, "paused"),
    chainNow(ctx),
    cashbackPool(ctx),
  ]);
  const { stakeValue, line, priceNote } = await lineOf(ctx, a, l);
  const used = toUsdg(a.debt + a.reserved);
  const room = l.maxOutstanding > toUsdg(outstanding) ? l.maxOutstanding - toUsdg(outstanding) : 0n;
  const overdue = a.debt > 0n && a.dueAt > 0n && now > Number(a.dueAt);
  let available = line > used ? line - used : 0n;
  if (available > room) available = room;
  if (a.blocked || overdue || paused || !payLaterEnabled(ctx)) available = 0n;
  return {
    enabled: payLaterEnabled(ctx) && !paused,
    contract: ctx.chain.addr("PayLater"),
    untr: ctx.chain.deployment.contracts.UNTR as Address,
    stakedUntr: formatUnits(a.staked, 18),
    stakeValueUsd: usd(stakeValue),
    limitUsd: usd(line),
    availableUsd: usd(available),
    availableCredits: formatUnits(available * CREDIT_PER_USDG_UNIT, 18),
    owedUsd: usd(toUsdg(a.debt)),
    owedUsdgWei: toUsdg(a.debt).toString(),
    runningUsd: usd(toUsdg(a.reserved)),
    dueAt: Number(a.dueAt),
    seizableAt: a.dueAt > 0n ? Number(a.dueAt) + GRACE_SEC : 0,
    overdue,
    blocked: a.blocked,
    priceNote,
    /** USDG the contract holds to pay the cashback of payments made in UNTR. */
    cashbackPoolUsd: usd(pool),
    rules: { ltvBps: ctx.cfg.PAYLATER_LTV_BPS, cashbackBps: l.cashbackBps, lateBps: ctx.cfg.PAYLATER_LATE_BPS, graceDays: GRACE_SEC / 86_400, termDays: Number(l.term) / 86_400, maxUsd: usd(l.maxLine) },
  };
}

/**
 * The signed limit a wallet sends with PayLater.rent or PayLater.topUp. `credits` is what the rental will lock
 * (whole credits); it is refused here, with a reason, when it does not fit.
 */
export async function quoteLine(ctx: Ctx, wallet: Address, credits: number) {
  if (!payLaterEnabled(ctx)) throw new PayLaterError("Pay later is not available right now.");
  const s = await payLaterState(ctx, wallet);
  if (!s.enabled) throw new PayLaterError("Pay later is paused right now.");
  if (s.blocked) throw new PayLaterError("This wallet has an unpaid debt on record and cannot rent on pay later.");
  if (s.overdue) throw new PayLaterError("Your pay-later balance is past its due date. Pay it first, then rent again.");
  if (s.priceNote && Number(s.limitUsd) === 0) throw new PayLaterError(s.priceNote);
  if (Number(s.stakedUntr) === 0) throw new PayLaterError("Deposit UNTR first: it backs what you rent on pay later.");
  if (credits > Number(s.availableCredits)) {
    throw new PayLaterError(`This rental locks $${(credits / 100).toFixed(2)} and your deposit backs $${Number(s.availableUsd).toFixed(2)} more right now. Rent fewer minutes, deposit more UNTR, or pay what you owe.`);
  }
  const signer = await termsSigner(ctx);
  const [a, l] = await Promise.all([account(ctx, wallet), limits(ctx)]);
  const { line } = await lineOf(ctx, a, l);
  const deadline = (await chainNow(ctx)) + ctx.cfg.QUOTE_TTL_SEC;
  const signature = await signer.signTypedData({
    domain: DOMAIN(ctx),
    types: { Line: [{ name: "user", type: "address" }, { name: "limit", type: "uint256" }, { name: "deadline", type: "uint256" }] },
    primaryType: "Line",
    message: { user: wallet, limit: line, deadline: BigInt(deadline) },
  });
  ctx.log("paylater", "limit signed", { wallet, limit: usd(line), credits });
  return { limitUsd: usd(line), expiresAt: deadline, args: [line.toString(), String(deadline), signature] };
}

async function signSettle(ctx: Ctx, wallet: Address, nonce: bigint, usdgAmount: bigint, untrAmount: bigint, kind: 0 | 1) {
  const signer = await termsSigner(ctx);
  const deadline = (await chainNow(ctx)) + ctx.cfg.QUOTE_TTL_SEC;
  const signature = await signer.signTypedData({
    domain: DOMAIN(ctx),
    types: {
      Settle: [
        { name: "user", type: "address" },
        { name: "nonce", type: "uint256" },
        { name: "usdgAmount", type: "uint256" },
        { name: "untrAmount", type: "uint256" },
        { name: "kind", type: "uint8" },
        { name: "deadline", type: "uint256" },
      ],
    },
    primaryType: "Settle",
    message: { user: wallet, nonce, usdgAmount, untrAmount, kind, deadline: BigInt(deadline) },
  });
  return { deadline, signature };
}

/** Signed terms to pay everything the wallet owes in UNTR. The wallet sends `args` to PayLater.repayWithUntr. */
export async function quoteRepayUntr(ctx: Ctx, wallet: Address, fromStake: boolean) {
  if (!payLaterEnabled(ctx)) throw new PayLaterError("Paying in UNTR is not available right now. You can pay in USDG.");
  const a = await account(ctx, wallet);
  const owed = toUsdg(a.debt);
  if (owed === 0n) throw new PayLaterError("You owe nothing right now.");
  const untrAmount = await untrForUsdg(ctx, owed, a.staked);
  if (fromStake && untrAmount > a.staked) throw new PayLaterError("Your deposit is worth less than what you owe right now. Pay in USDG, or with UNTR from your wallet.");
  const { deadline, signature } = await signSettle(ctx, wallet, a.nonce, owed, untrAmount, 0);
  ctx.log("paylater", "repay terms signed", { wallet, owed: usd(owed), untr: formatUnits(untrAmount, 18), fromStake });
  return { owedUsd: usd(owed), untr: formatUnits(untrAmount, 18), untrWei: untrAmount.toString(), fromStake, expiresAt: deadline, args: [owed.toString(), untrAmount.toString(), fromStake, String(deadline), signature] };
}

// ---------------------------------------------------------------- worker

type Decoded = { eventName: string; args: Record<string, unknown>; blockNumber: bigint };

/** Copy one wallet's onchain account into `paylater_accounts`, the worker's list of who owes what and when. */
async function refresh(ctx: Ctx, wallet: string) {
  const a = await account(ctx, wallet as Address);
  await ctx.db.query(
    `INSERT INTO paylater_accounts (wallet, staked, debt, reserved, due_at, blocked, updated_at)
     VALUES ($1,$2,$3,$4,CASE WHEN $5::bigint = 0 THEN NULL ELSE to_timestamp($5::bigint) END,$6,now())
     ON CONFLICT (wallet) DO UPDATE SET staked = EXCLUDED.staked, debt = EXCLUDED.debt, reserved = EXCLUDED.reserved,
       reminded = paylater_accounts.reminded AND EXCLUDED.due_at IS NOT DISTINCT FROM paylater_accounts.due_at,
       due_at = EXCLUDED.due_at, blocked = EXCLUDED.blocked, updated_at = now()`,
    [wallet, a.staked.toString(), a.debt.toString(), a.reserved.toString(), a.dueAt.toString(), a.blocked],
  );
}

/** Follow PayLater's events: every wallet that did something gets its row refreshed, and is told what happened. */
async function follow(ctx: Ctx) {
  const d = ctx.chain.deployment as unknown as { payLater?: { block?: string }; startBlock: number | string };
  const head = (await ctx.chain.logs.getBlockNumber()) - BigInt(ctx.cfg.CONFIRMATIONS);
  const key = `${CURSOR_KEY}.${ctx.chain.addr("PayLater").toLowerCase()}`;
  const raw = await kvGet(ctx.db, key);
  let from = raw ? BigInt(raw) + 1n : BigInt(d.payLater?.block ?? d.startBlock);
  while (from <= head) {
    const step = BigInt(ctx.cfg.INDEXER_BATCH_BLOCKS);
    const to = from + step - 1n < head ? from + step - 1n : head;
    const logs = await ctx.chain.logs.getLogs({ address: ctx.chain.addr("PayLater"), fromBlock: from, toBlock: to });
    const touched = new Set<string>();
    for (const ev of parseEventLogs({ abi: ABI.PayLater, logs }) as unknown as Decoded[]) {
      const a = ev.args;
      const wallet = String(a.user ?? "").toLowerCase();
      if (!wallet) continue;
      touched.add(wallet);
      const note = (message: string) => ctx.db.query("INSERT INTO notifications (wallet, kind, message) VALUES ($1,'paylater',$2)", [wallet, message]);
      if (ev.eventName === "Repaid" && BigInt(String(a.cashback)) > 0n) {
        await note(`Pay later: payment received. Your cashback was $${Number(usd(BigInt(String(a.cashback)))).toFixed(2)} in USDG.`);
      } else if (ev.eventName === "Seized") {
        await note(
          a.blocked
            ? "Your pay-later balance was not paid. Your whole UNTR deposit was taken and it did not cover the debt, so this wallet cannot rent on pay later again."
            : "Your pay-later balance was not paid, so UNTR was taken from your deposit to close it. The rest of your deposit is yours to take back.",
        );
      }
    }
    for (const w of touched) await refresh(ctx, w);
    await kvSet(ctx.db, key, to.toString());
    from = to + 1n;
  }
}

/**
 * One round: follow events, book ended rentals as debt, remind wallets whose balance is due within a day, stop the
 * machines of wallets that are overdue, and close debts past their grace period.
 */
export async function payLaterOnce(ctx: Ctx, stopJob?: (wallet: string, jobId: string) => Promise<unknown>) {
  if (!payLaterConfigured(ctx)) return;
  await follow(ctx);

  // What an ended rental used becomes its owner's debt only when someone calls collect. Do it for them.
  for (const j of await ctx.db.query<{ job_id: string }>("SELECT job_id FROM jobs WHERE via_paylater AND NOT paylater_collected AND status IN ('closed','cancelled') ORDER BY job_id LIMIT 10")) {
    try {
      if (!(await read<boolean>(ctx, "collected", [BigInt(j.job_id)]))) await ctx.chain.write("settler", "PayLater", "collect", [BigInt(j.job_id)]);
      await ctx.db.query("UPDATE jobs SET paylater_collected = true WHERE job_id = $1", [j.job_id]);
    } catch (e) {
      ctx.log("paylater", "could not book an ended rental", { jobId: j.job_id, error: (e as Error).message.slice(0, 300) });
    }
  }

  for (const r of await ctx.db.query<{ wallet: string }>("SELECT wallet FROM paylater_accounts WHERE debt > 0 AND reminded = false AND due_at < now() + interval '1 day'")) {
    await ctx.db.query("UPDATE paylater_accounts SET reminded = true WHERE wallet = $1", [r.wallet]);
    await ctx.db.query("INSERT INTO notifications (wallet, kind, message) VALUES ($1,'paylater',$2)", [
      r.wallet,
      "Your pay-later balance is due within a day. Pay it in USDG or UNTR to get your USDG cashback and keep your deposit. After the due date there are 3 more days before UNTR is taken from your deposit.",
    ]);
  }

  // Past the due date nothing more runs on credit: stop that wallet's pay-later machines.
  if (stopJob) {
    const running = await ctx.db.query<{ wallet: string; job_id: string }>(
      `SELECT j.wallet, j.job_id FROM jobs j JOIN paylater_accounts p ON p.wallet = j.wallet
       WHERE j.via_paylater AND j.status IN ('opened','provisioning','running') AND p.due_at < now() AND NOT j.stop_requested`,
    );
    for (const j of running) {
      ctx.log("paylater", "stopping a rental: its owner's pay-later balance is overdue", { wallet: j.wallet, jobId: j.job_id });
      await stopJob(j.wallet, j.job_id).catch((e: Error) => ctx.log("paylater", "could not stop an overdue rental", { jobId: j.job_id, error: e.message }));
    }
  }

  if (!payLaterEnabled(ctx)) return;
  const late = await ctx.db.query<{ wallet: string }>(`SELECT wallet FROM paylater_accounts WHERE debt > 0 AND due_at < now() - make_interval(secs => $1) ORDER BY due_at LIMIT 10`, [GRACE_SEC + 300]);
  for (const r of late) {
    try {
      const wallet = r.wallet as Address;
      const a = await account(ctx, wallet);
      const owed = toUsdg(a.debt);
      if (owed === 0n) {
        await refresh(ctx, wallet);
        continue;
      }
      const withCharge = (owed * BigInt(10_000 + ctx.cfg.PAYLATER_LATE_BPS)) / 10_000n;
      // Asking for more than the deposit holds takes all of it and blocks the wallet (see PayLater.seize).
      const need = await untrForUsdg(ctx, withCharge, a.staked, a.staked + 1n);
      const { deadline, signature } = await signSettle(ctx, wallet, a.nonce, owed, need, 1);
      const tx = await ctx.chain.write("settler", "PayLater", "seize", [wallet, owed, need, BigInt(deadline), signature]);
      ctx.log("paylater", "unpaid balance closed from the deposit", { wallet, owedUsd: usd(owed), untr: formatUnits(need, 18), staked: formatUnits(a.staked, 18), tx });
    } catch (e) {
      ctx.log("paylater", "could not close an unpaid balance", { wallet: r.wallet, error: (e as Error).message.slice(0, 300) });
    }
  }
}

/** Operator view. */
export async function payLaterOverview(ctx: Ctx) {
  if (!payLaterConfigured(ctx)) return null;
  const [outstanding, totalStaked, l, paused, pool] = await Promise.all([
    read<bigint>(ctx, "outstanding"),
    read<bigint>(ctx, "totalStaked"),
    limits(ctx),
    read<boolean>(ctx, "paused"),
    cashbackPool(ctx),
  ]);
  const t = await ctx.db.one<{ owing: string; overdue: string; debt: string | null }>(
    "SELECT COUNT(*) FILTER (WHERE debt > 0)::text AS owing, COUNT(*) FILTER (WHERE debt > 0 AND due_at < now())::text AS overdue, SUM(debt)::text AS debt FROM paylater_accounts",
  );
  return {
    enabled: payLaterEnabled(ctx),
    paused,
    outstandingUsd: usd(toUsdg(outstanding)),
    maxOutstandingUsd: usd(l.maxOutstanding),
    totalStakedUntr: formatUnits(totalStaked, 18),
    cashbackPoolUsd: usd(pool),
    walletsOwing: Number(t?.owing ?? 0),
    walletsOverdue: Number(t?.overdue ?? 0),
    owedUsd: usd(toUsdg(BigInt(String(t?.debt ?? "0").split(".")[0]))),
  };
}
