/**
 * Credit history: every movement of credits in or out of a wallet, read from the chain.
 *
 * The source is the CC token's own Transfer events plus bonus grants, so the history is exactly what happened to the
 * balance: credits minted to the wallet, locked into a job, refunded from a job, sent to or received from another
 * wallet. It runs as its own small indexer with its own cursor, starting at the deployment block, so it also fills in
 * everything that happened before this feature existed.
 */
import { parseEventLogs, zeroAddress, type Address, type Log } from "viem";
import type { Ctx } from "../context.ts";
import { ABI } from "../chain.ts";
import { kvGet, kvSet } from "../db.ts";

type Decoded = Log & { eventName: string; args: Record<string, unknown> };
const CURSOR = "ledger.cursor";
const lc = (a: unknown) => String(a).toLowerCase();

export async function ledgerIndexOnce(ctx: Ctx): Promise<number> {
  const { chain, db, cfg } = ctx;
  const head = await chain.logs.getBlockNumber();
  const safeHead = head - BigInt(cfg.CONFIRMATIONS);
  const cursorRaw = await kvGet(db, CURSOR);
  let from = cursorRaw ? BigInt(cursorRaw) + 1n : BigInt(chain.deployment.startBlock);
  if (from > safeHead) return 0;

  const credit = chain.addr("ComputeCredit").toLowerCase();
  const bonus = chain.addr("BonusLedger").toLowerCase();
  const escrow = chain.addr("JobEscrow").toLowerCase();
  const times = new Map<bigint, Date>();
  const timeOf = async (block: bigint) => {
    let t = times.get(block);
    if (!t) times.set(block, (t = new Date(Number((await chain.logs.getBlock({ blockNumber: block })).timestamp) * 1000)));
    return t;
  };
  const add = (ev: Decoded, wallet: string, kind: string, amount: bigint, counterparty: string | null, at: Date) =>
    db.query(
      `INSERT INTO credit_ledger (tx_hash, log_index, wallet, kind, amount, counterparty, block_number, at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT DO NOTHING`,
      [ev.transactionHash, ev.logIndex, wallet, kind, amount.toString(), counterparty, ev.blockNumber!.toString(), at.toISOString()],
    );

  let handled = 0;
  while (from <= safeHead) {
    const to = from + BigInt(cfg.INDEXER_BATCH_BLOCKS) - 1n < safeHead ? from + BigInt(cfg.INDEXER_BATCH_BLOCKS) - 1n : safeHead;
    const logs = await chain.logs.getLogs({ address: [credit, bonus] as Address[], fromBlock: from, toBlock: to });
    for (const raw of logs) {
      const isCredit = raw.address.toLowerCase() === credit;
      const [ev] = parseEventLogs({ abi: isCredit ? ABI.ComputeCredit : ABI.BonusLedger, logs: [raw] }) as unknown as Decoded[];
      if (!ev) continue;
      const a = ev.args;
      if (!isCredit && ev.eventName === "BonusGranted") {
        await add(ev, lc(a.user), "bonus", a.amount as bigint, null, await timeOf(ev.blockNumber!));
        handled++;
      } else if (isCredit && ev.eventName === "Transfer") {
        const [src, dst, value] = [lc(a.from), lc(a.to), a.value as bigint];
        if (value === 0n) continue;
        const at = await timeOf(ev.blockNumber!);
        // Burns come out of the escrow (credits already locked), so they are not a movement of any wallet.
        if (src === zeroAddress) await add(ev, dst, "mint", value, null, at);
        else if (dst === escrow) await add(ev, src, "lock", -value, null, at);
        else if (src === escrow && dst !== zeroAddress) await add(ev, dst, "refund", value, null, at);
        else if (src !== escrow && dst !== zeroAddress) {
          await add(ev, src, "sent", -value, dst, at);
          await add(ev, dst, "received", value, src, at);
        } else if (src !== escrow) await add(ev, src, "burn", -value, null, at);
        handled++;
      }
    }
    await kvSet(db, CURSOR, to.toString());
    from = to + 1n;
  }
  return handled;
}

export type LedgerEntry = {
  id: string;
  /** credited | deducted | refunded */
  type: "credited" | "deducted" | "refunded";
  kind: string;
  title: string;
  detail: string | null;
  /** Signed CC amount, as a decimal string. */
  amount: string;
  /** Bonus credits: compute-only, kept apart from the CC balance. */
  bonus: boolean;
  at: string;
  tx: string;
  jobId: string | null;
};

const fmt = (v: bigint) => {
  const neg = v < 0n;
  const a = neg ? -v : v;
  const whole = a / 10n ** 18n;
  const frac = (a % 10n ** 18n).toString().padStart(18, "0").replace(/0+$/, "");
  return `${neg ? "-" : ""}${whole}${frac ? `.${frac}` : ""}`;
};
const big = (v: unknown) => BigInt(String(v ?? "0").split(".")[0]);
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

/** The wallet's credit history, newest first, with totals over its whole history. */
export async function creditHistory(ctx: Ctx, wallet: string, limit = 200) {
  const w = wallet.toLowerCase();
  const { db } = ctx;
  const rows = await db.query<Record<string, string | null>>(
    `SELECT l.tx_hash, l.log_index, l.kind, l.amount::text AS amount, l.counterparty, l.at,
            p.payment_asset, p.usdg_in::text AS usdg_in,
            u.untr_amount::text AS untr_amount,
            e.amount::text AS earned,
            jo.job_id::text AS open_job, lo.gpu_name AS open_gpu, jo.provider AS open_provider, jc.provider AS close_provider,
            jc.job_id::text AS close_job, lc.gpu_name AS close_gpu, jc.status AS close_status, jc.cc_burned::text AS cc_burned, jc.bonus_used::text AS bonus_used, jc.settled_minutes::text AS minutes
       FROM credit_ledger l
       LEFT JOIN purchases p ON l.kind = 'mint' AND p.tx_hash = l.tx_hash AND p.recipient = l.wallet
       LEFT JOIN untr_deposits u ON l.kind IN ('mint','bonus') AND u.tx_hash = l.tx_hash AND u.wallet = l.wallet
       LEFT JOIN supplier_earnings e ON l.kind = 'mint' AND e.tx_hash = l.tx_hash AND e.supplier = l.wallet AND e.kind = 'claimed_cc'
       LEFT JOIN jobs jo ON l.kind = 'lock' AND jo.opened_tx = l.tx_hash AND jo.wallet = l.wallet
       LEFT JOIN listings lo ON lo.listing_id = jo.listing_id
       LEFT JOIN jobs jc ON l.kind = 'refund' AND jc.closed_tx = l.tx_hash AND jc.wallet = l.wallet
       LEFT JOIN listings lc ON lc.listing_id = jc.listing_id
      WHERE l.wallet = $1
      ORDER BY l.block_number DESC, l.log_index DESC LIMIT $2`,
    [w, limit],
  );
  const symbols = new Map<string, string>([[ctx.chain.addr("USDG").toLowerCase(), "USDG"]]);
  const p = ctx.chain.deployment.payments;
  if (p) {
    symbols.set(p.weth.toLowerCase(), "ETH");
    for (const t of p.tokens) symbols.set(t.address.toLowerCase(), t.symbol);
  }
  const usd = (base: string | null) => (Number(base ?? 0) / 1e6).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const whole = (v: string | null) => Number(fmt(big(v))).toLocaleString("en-US", { maximumFractionDigits: 2 });

  const vault = ctx.chain.deployment.contracts.AgentVault?.toLowerCase();
  const entries: LedgerEntry[] = rows.map((r) => {
    const base = { id: `${r.tx_hash}:${r.log_index}:${r.kind}`, kind: r.kind!, amount: fmt(big(r.amount)), bonus: r.kind === "bonus", at: new Date(r.at as string).toISOString(), tx: r.tx_hash!, jobId: r.open_job ?? r.close_job ?? null };
    switch (r.kind) {
      case "mint":
        if (r.untr_amount) return { ...base, type: "credited", title: "Bought with UNTR", detail: `${whole(r.untr_amount)} UNTR burned` };
        if (r.earned) return { ...base, type: "credited", title: "GPU earnings claimed", detail: `${whole(r.earned)} CC earned, plus the payout bonus` };
        if (r.payment_asset) return { ...base, type: "credited", title: `Bought with ${symbols.get(r.payment_asset) ?? "a token"}`, detail: `$${usd(r.usdg_in)} paid` };
        return { ...base, type: "credited", title: "Credits added", detail: null };
      case "bonus":
        return { ...base, type: "credited", title: r.untr_amount ? "Bonus for paying with UNTR" : "Bonus credits", detail: "Compute-only: used before your CC, cannot be sent" };
      case "lock":
        if (r.open_provider === "ai") return { ...base, type: "deducted", title: "AI model budget locked", detail: `Budget #${r.open_job}: the unused part comes back when you close it` };
        return r.open_job
          ? { ...base, type: "deducted", title: `Rented ${r.open_gpu ?? "a machine"}`, detail: `Job #${r.open_job}: prepaid time locked, the unused part comes back` }
          : { ...base, type: "deducted", title: "Added time to a running job", detail: "Top-up or auto-renew" };
      case "refund": {
        if (!r.close_job) return { ...base, type: "refunded", title: "Refund", detail: null };
        if (r.close_provider === "ai") return { ...base, type: "refunded", title: "Unused AI budget back", detail: `Budget #${r.close_job}: ${whole(r.cc_burned)} CC used on AI models` };
        if (r.close_status === "cancelled") return { ...base, type: "refunded", title: `Full refund: ${r.close_gpu ?? "machine"} never started`, detail: `Job #${r.close_job}` };
        const used = `${whole(r.cc_burned)} CC used${big(r.bonus_used) > 0n ? ` and ${whole(r.bonus_used)} bonus` : ""} for ${r.minutes ?? 0} min`;
        return { ...base, type: "refunded", title: `Unused time back from ${r.close_gpu ?? "a job"}`, detail: `Job #${r.close_job}: ${used}` };
      }
      case "sent":
        if (vault && r.counterparty === vault) return { ...base, type: "deducted", title: "Added to your agent's spending limit", detail: "Your agent can rent with it; take it back at any time in Automation" };
        return { ...base, type: "deducted", title: `Sent to ${short(r.counterparty ?? "")}`, detail: r.counterparty };
      case "received":
        if (vault && r.counterparty === vault) return { ...base, type: "credited", title: "Taken back from your agent's spending limit", detail: null };
        return { ...base, type: "credited", title: `Received from ${short(r.counterparty ?? "")}`, detail: r.counterparty };
      default:
        return { ...base, type: "deducted", title: "Credits burned", detail: null };
    }
  });

  const [t, used] = await Promise.all([
    db.one<Record<string, string>>(
      `SELECT COALESCE(SUM(amount) FILTER (WHERE kind IN ('mint','received')), 0)::text AS credited,
              COALESCE(SUM(amount) FILTER (WHERE kind = 'bonus'), 0)::text AS bonus,
              COALESCE(-SUM(amount) FILTER (WHERE kind IN ('lock','sent','burn')), 0)::text AS deducted,
              COALESCE(SUM(amount) FILTER (WHERE kind = 'refund'), 0)::text AS refunded,
              COUNT(*)::text AS n
         FROM credit_ledger WHERE wallet = $1`,
      [w],
    ),
    // What compute really cost: credits burned by settled usage, from the job receipts and settlements.
    db.one<Record<string, string>>(
      `SELECT COALESCE(SUM(COALESCE(j.cc_burned, s.burned, 0)), 0)::text AS cc, COALESCE(SUM(COALESCE(j.bonus_used, s.bonus, 0)), 0)::text AS bonus
         FROM jobs j LEFT JOIN (SELECT job_id, SUM(cc_burned) AS burned, SUM(bonus_used) AS bonus FROM settlements GROUP BY job_id) s ON s.job_id = j.job_id
        WHERE j.wallet = $1`,
      [w],
    ),
  ]);
  const cursor = await kvGet(db, CURSOR);
  return {
    entries,
    totals: {
      credited: fmt(big(t?.credited)),
      bonusGranted: fmt(big(t?.bonus)),
      deducted: fmt(big(t?.deducted)),
      refunded: fmt(big(t?.refunded)),
      usedOnCompute: fmt(big(used?.cc)),
      bonusUsedOnCompute: fmt(big(used?.bonus)),
      count: Number(t?.n ?? 0),
    },
    /** The chain block this history is complete up to. */
    syncedBlock: cursor ?? null,
  };
}
