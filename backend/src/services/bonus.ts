import { keccak256, parseUnits, toHex, type Hex } from "viem";
import type { Ctx } from "../context.ts";

export type BonusOutcome =
  | { status: "granted"; amountCC: number; tx: string }
  | { status: "pending_purchase"; amountCC: number; minPurchaseUsd: number }
  | { status: "already_claimed" }
  | { status: "failed"; error: string };

const REASON_KEY = keccak256(toHex("api_key_connect"));

/**
 * One API-key bonus per wallet and per key fingerprint, enforced by unique constraints, so
 * re-connecting, deleting and re-adding, or moving a key to a new wallet cannot farm it.
 */
export async function claimKeyBonus(ctx: Ctx, wallet: string, keyHash: string): Promise<BonusOutcome> {
  const amount = ctx.cfg.API_KEY_BONUS_CC;
  if (amount <= 0) return { status: "already_claimed" };
  const needsPurchase = ctx.cfg.BONUS_REQUIRES_PURCHASE_USD > 0 && !(await hasQualifyingPurchase(ctx, wallet));
  const inserted = await ctx.db.one(
    `INSERT INTO bonus_claims (wallet, key_hash, amount_cc, status) VALUES ($1,$2,$3,$4)
     ON CONFLICT DO NOTHING RETURNING wallet`,
    [wallet, keyHash, amount, needsPurchase ? "pending_purchase" : "granting"],
  );
  if (!inserted) return { status: "already_claimed" };
  if (needsPurchase) return { status: "pending_purchase", amountCC: amount, minPurchaseUsd: ctx.cfg.BONUS_REQUIRES_PURCHASE_USD };
  return grant(ctx, wallet, keyHash, amount);
}

async function hasQualifyingPurchase(ctx: Ctx, wallet: string): Promise<boolean> {
  const min = BigInt(Math.round(ctx.cfg.BONUS_REQUIRES_PURCHASE_USD * 1e6));
  const r = await ctx.db.one<{ total: string | null }>("SELECT SUM(usdg_in)::text AS total FROM purchases WHERE recipient = $1", [wallet]);
  return BigInt(r?.total?.split(".")[0] ?? "0") >= min;
}

async function grant(ctx: Ctx, wallet: string, keyHash: string, amount: number): Promise<BonusOutcome> {
  try {
    const ref = `0x${keyHash.slice(0, 64)}` as Hex;
    const tx = await ctx.chain.write("bonusGranter", "BonusLedger", "grant", [wallet, parseUnits(String(amount), 18), REASON_KEY, ref]);
    await ctx.db.query("UPDATE bonus_claims SET status = 'granted', tx_hash = $2 WHERE wallet = $1", [wallet, tx]);
    await ctx.db.query("INSERT INTO notifications (wallet, kind, message) VALUES ($1,'bonus',$2)", [
      wallet,
      `${amount} bonus credits added for connecting your API key.`,
    ]);
    ctx.log("bonus", "granted", { wallet, amount, tx });
    return { status: "granted", amountCC: amount, tx };
  } catch (e) {
    const error = (e as Error).message.slice(0, 300);
    await ctx.db.query("UPDATE bonus_claims SET status = 'failed' WHERE wallet = $1", [wallet]);
    ctx.log("bonus", "grant failed", { wallet, error });
    return { status: "failed", error };
  }
}

/** Called by the indexer on every purchase: releases a bonus that was waiting for one. */
export async function onPurchase(ctx: Ctx, wallet: string) {
  const c = await ctx.db.one<{ key_hash: string; amount_cc: string }>(
    "SELECT key_hash, amount_cc FROM bonus_claims WHERE wallet = $1 AND status = 'pending_purchase'",
    [wallet],
  );
  if (!c || !(await hasQualifyingPurchase(ctx, wallet))) return;
  const ok = await ctx.db.one("UPDATE bonus_claims SET status = 'granting' WHERE wallet = $1 AND status = 'pending_purchase' RETURNING wallet", [wallet]);
  if (ok) await grant(ctx, wallet, c.key_hash, Number(c.amount_cc));
}

/** Retries grants that failed (e.g. RPC hiccup or daily cap reached). */
export async function retryFailedBonuses(ctx: Ctx) {
  const rows = await ctx.db.query<{ wallet: string; key_hash: string; amount_cc: string }>(
    "SELECT wallet, key_hash, amount_cc FROM bonus_claims WHERE status = 'failed' LIMIT 20",
  );
  for (const r of rows) {
    await ctx.db.query("UPDATE bonus_claims SET status = 'granting' WHERE wallet = $1", [r.wallet]);
    await grant(ctx, r.wallet, r.key_hash, Number(r.amount_cc));
  }
}
