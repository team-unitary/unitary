/**
 * Referrals: a wallet shares its link; when a new wallet that came through it makes a real purchase, the referrer
 * gets REFERRAL_BONUS_CC bonus credits (compute only, granted through BonusLedger like the API-key bonus).
 *
 * A wallet can be referred once, only before its first purchase, and never by itself. The reward waits for
 * REFERRAL_MIN_PURCHASE_USD of purchases by the referred wallet, so opening empty wallets earns nothing.
 */
import { keccak256, parseUnits, toHex, type Hex } from "viem";
import type { Ctx } from "../context.ts";

const REASON = keccak256(toHex("referral"));

export class ReferralError extends Error {}

export const referralsEnabled = (ctx: Ctx) => ctx.cfg.REFERRAL_BONUS_CC > 0;

/** Dollars the wallet has bought so far, in USDG base units: purchases with USDG, ETH or stock tokens, and UNTR deposits. */
async function boughtUsdg(ctx: Ctx, wallet: string): Promise<bigint> {
  const r = await ctx.db.one<{ usdg: string | null; untr: string | null }>(
    `SELECT (SELECT SUM(usdg_in)::text FROM purchases WHERE recipient = $1) AS usdg,
            (SELECT SUM(credits)::text FROM untr_deposits WHERE wallet = $1) AS untr`,
    [wallet],
  );
  const whole = (v: string | null | undefined) => BigInt(String(v ?? "0").split(".")[0] || "0");
  // UNTR deposits are recorded in credit wei; one credit (1e18) is $0.01, which is 10_000 USDG units.
  return whole(r?.usdg) + whole(r?.untr) / 10n ** 14n;
}
const minUsdg = (ctx: Ctx) => BigInt(Math.round(ctx.cfg.REFERRAL_MIN_PURCHASE_USD * 1e6));

/** Record that `wallet` was referred by `referrer`. Returns false when it does not count (already referred, not new). */
export async function acceptReferral(ctx: Ctx, wallet: string, referrer: string): Promise<{ accepted: boolean; reason?: string }> {
  if (!referralsEnabled(ctx)) throw new ReferralError("Referrals are not open right now.");
  const ref = referrer.toLowerCase();
  if (!/^0x[0-9a-f]{40}$/.test(ref)) throw new ReferralError("That referral link is not valid.");
  if (ref === wallet) return { accepted: false, reason: "You cannot refer yourself." };
  if ((await boughtUsdg(ctx, wallet)) > 0n) return { accepted: false, reason: "Referral links only count for new wallets." };
  // No chains: a wallet that referred someone cannot then be referred by that same wallet.
  if (await ctx.db.one("SELECT 1 FROM referrals WHERE referee = $1 AND referrer = $2", [ref, wallet])) return { accepted: false, reason: "You referred this wallet." };
  const row = await ctx.db.one(
    "INSERT INTO referrals (referee, referrer, amount_cc, status) VALUES ($1,$2,$3,'pending') ON CONFLICT (referee) DO NOTHING RETURNING referee",
    [wallet, ref, ctx.cfg.REFERRAL_BONUS_CC],
  );
  if (!row) return { accepted: false, reason: "This wallet already has a referrer." };
  ctx.log("referral", "accepted", { wallet, referrer: ref });
  return { accepted: true };
}

async function grant(ctx: Ctx, referee: string, referrer: string, amount: number) {
  try {
    const ref = `0x${referee.slice(2).padStart(64, "0")}` as Hex;
    const tx = await ctx.chain.write("bonusGranter", "BonusLedger", "grant", [referrer, parseUnits(String(amount), 18), REASON, ref]);
    await ctx.db.query("UPDATE referrals SET status = 'granted', tx_hash = $2, rewarded_at = now() WHERE referee = $1", [referee, tx]);
    await ctx.db.query("INSERT INTO notifications (wallet, kind, message) VALUES ($1,'bonus',$2)", [
      referrer,
      `${amount} bonus credits added: a wallet you referred (${referee.slice(0, 6)}…${referee.slice(-4)}) made its first purchase.`,
    ]);
    ctx.log("referral", "rewarded", { referee, referrer, amount, tx });
  } catch (e) {
    await ctx.db.query("UPDATE referrals SET status = 'failed' WHERE referee = $1", [referee]);
    ctx.log("referral", "reward failed", { referee, referrer, error: (e as Error).message.slice(0, 300) });
  }
}

/** Called by the indexer on every purchase: pays the referrer once the referred wallet has bought enough. */
export async function onReferralPurchase(ctx: Ctx, wallet: string) {
  if (!referralsEnabled(ctx)) return;
  const r = await ctx.db.one<{ referrer: string; amount_cc: string }>("SELECT referrer, amount_cc FROM referrals WHERE referee = $1 AND status = 'pending'", [wallet]);
  if (!r || (await boughtUsdg(ctx, wallet)) < minUsdg(ctx)) return;
  const ok = await ctx.db.one("UPDATE referrals SET status = 'granting' WHERE referee = $1 AND status = 'pending' RETURNING referee", [wallet]);
  if (ok) await grant(ctx, wallet, r.referrer, Number(r.amount_cc));
}

/** Retries rewards that failed (an RPC hiccup, or the daily bonus cap was reached). */
export async function retryFailedReferrals(ctx: Ctx) {
  if (!referralsEnabled(ctx)) return;
  for (const r of await ctx.db.query<{ referee: string; referrer: string; amount_cc: string }>("SELECT referee, referrer, amount_cc FROM referrals WHERE status = 'failed' LIMIT 20")) {
    await ctx.db.query("UPDATE referrals SET status = 'granting' WHERE referee = $1", [r.referee]);
    await grant(ctx, r.referee, r.referrer, Number(r.amount_cc));
  }
}

/** What the app shows a wallet: its code, the rules, and the wallets it referred. */
export async function referralState(ctx: Ctx, wallet: string) {
  const rows = await ctx.db.query<{ referee: string; status: string; amount_cc: string; created_at: string; tx_hash: string | null }>(
    "SELECT referee, status, amount_cc::text, created_at, tx_hash FROM referrals WHERE referrer = $1 ORDER BY created_at DESC LIMIT 100",
    [wallet],
  );
  const mine = await ctx.db.one<{ referrer: string }>("SELECT referrer FROM referrals WHERE referee = $1", [wallet]);
  const rewarded = rows.filter((r) => r.status === "granted");
  return {
    enabled: referralsEnabled(ctx),
    code: wallet,
    bonusCC: ctx.cfg.REFERRAL_BONUS_CC,
    minPurchaseUsd: ctx.cfg.REFERRAL_MIN_PURCHASE_USD,
    referredBy: mine?.referrer ?? null,
    total: rows.length,
    rewarded: rewarded.length,
    earnedCC: rewarded.reduce((n, r) => n + Number(r.amount_cc), 0),
    referrals: rows.map((r) => ({
      wallet: `${r.referee.slice(0, 6)}…${r.referee.slice(-4)}`,
      // granting and failed are both "on its way": the reward is retried until it lands.
      status: r.status === "granted" ? "rewarded" : r.status === "pending" ? "waiting" : "paying",
      bonusCC: Number(r.amount_cc),
      at: r.created_at,
      tx: r.tx_hash,
    })),
  };
}
