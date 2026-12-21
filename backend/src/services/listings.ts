import { keccak256, toHex } from "viem";
import type { Ctx } from "../context.ts";
import type { Offer } from "../providers/types.ts";

export const listingIdFor = (provider: string, ref: string) => keccak256(toHex(`provider:${provider}:${ref}`));
export const communityListingId = (nodeId: bigint | string) => keccak256(toHex(`community:node:${nodeId}`));

/** Price a community GPU is listed at (USD/hour, what the renter pays). Tunable. */
export const COMMUNITY_USD_PER_HOUR: Array<[RegExp, number]> = [
  [/H100/i, 2.0],
  [/A100/i, 1.2],
  [/L40S/i, 0.75],
  [/5090/i, 0.6],
  [/4090/i, 0.4],
  [/3090/i, 0.22],
  [/4080/i, 0.3],
];

export function communityUsdPerHour(gpuModel: string): number | undefined {
  return COMMUNITY_USD_PER_HOUR.find(([re]) => re.test(gpuModel))?.[1];
}

/** CC (18-dec integer) per minute for a USD/hour price, with margin, at `usdgPerCredit` (6-dec units per CC). */
export function ccPerMinute(usdPerHour: number, marginBps: number, usdgPerCredit: bigint): bigint {
  const microUsdPerHour = BigInt(Math.round(usdPerHour * 1e6));
  return (microUsdPerHour * BigInt(10_000 + marginBps) * 10n ** 18n) / (10_000n * 60n * usdgPerCredit);
}

function movedEnough(a: bigint, b: bigint | null, thresholdBps: number): boolean {
  if (b === null || b === 0n) return true;
  const diff = a > b ? a - b : b - a;
  return diff * 10_000n > b * BigInt(thresholdBps);
}

/**
 * One listing per GPU model per provider: the cheapest offer that is available now, at most `max` of them.
 * Every listing costs an onchain price write, and marketplaces return one offer per cloud, machine type and region
 * (hundreds), so the raw list must never go onchain as is. Ties go to the lower providerRef so the pick is stable.
 */
export function pickOffers(offers: Offer[], max: number): Offer[] {
  const best = new Map<string, Offer>();
  for (const o of offers) {
    if (!o.available || !(o.costUsdPerHour > 0)) continue;
    const key = o.gpuName.trim().toLowerCase();
    const cur = best.get(key);
    if (!cur || o.costUsdPerHour < cur.costUsdPerHour || (o.costUsdPerHour === cur.costUsdPerHour && o.providerRef < cur.providerRef)) best.set(key, o);
  }
  return [...best.values()].sort((a, b) => a.costUsdPerHour - b.costUsdPerHour || a.providerRef.localeCompare(b.providerRef)).slice(0, Math.max(0, max));
}

/** Pull offers from every provider, store them, and push changed prices onchain. */
export async function syncListings(ctx: Ctx): Promise<{ updated: number; seen: number }> {
  const usdgPerCredit = await ctx.chain.read<bigint>("PricingConfig", "usdgPerCredit");
  let updated = 0;
  let seen = 0;
  for (const [pid, adapter] of ctx.providers) {
    if (pid === "community") continue;
    let offers;
    try {
      const all = await adapter.listOffers();
      offers = pickOffers(all, ctx.cfg.MAX_LISTINGS_PER_PROVIDER);
      if (offers.length < all.length) ctx.log("listings", "offers filtered", { provider: pid, offered: all.length, listed: offers.length });
    } catch (e) {
      ctx.log("listings", "offer fetch failed", { provider: pid, error: (e as Error).message });
      continue;
    }
    const seenIds: string[] = [];
    for (const o of offers) {
      seen++;
      const id = listingIdFor(pid, o.providerRef);
      seenIds.push(id);
      const rate = ccPerMinute(o.costUsdPerHour, ctx.cfg.MARGIN_BPS, usdgPerCredit);
      const prev = await ctx.db.one<{ onchain_cc_per_minute: string | null }>(
        "SELECT onchain_cc_per_minute FROM listings WHERE listing_id = $1",
        [id],
      );
      await ctx.db.query(
        `INSERT INTO listings (listing_id, source, provider, provider_ref, gpu_name, vram_gb, region, cost_usd_per_hour, cc_per_minute, available, active, updated_at)
         VALUES ($1,'provider',$2,$3,$4,$5,$6,$7,$8,$9,true,now())
         ON CONFLICT (listing_id) DO UPDATE SET gpu_name=EXCLUDED.gpu_name, vram_gb=EXCLUDED.vram_gb, region=EXCLUDED.region,
           cost_usd_per_hour=EXCLUDED.cost_usd_per_hour, cc_per_minute=EXCLUDED.cc_per_minute, available=EXCLUDED.available, updated_at=now()`,
        [id, pid, o.providerRef, o.gpuName, o.vramGb, o.region, o.costUsdPerHour, rate.toString(), o.available],
      );
      const onchain = prev?.onchain_cc_per_minute ? BigInt(prev.onchain_cc_per_minute) : null;
      if (movedEnough(rate, onchain, ctx.cfg.RATE_CHANGE_THRESHOLD_BPS)) {
        await ctx.chain.write("rateSetter", "PricingConfig", "setListing", [id, rate, 0n, true]);
        await ctx.db.query("UPDATE listings SET onchain_cc_per_minute = $2 WHERE listing_id = $1", [id, rate.toString()]);
        updated++;
      }
    }
    // Offers that disappeared: hide them (no onchain change; openJob on them gets cancelled + refunded).
    if (seenIds.length) {
      await ctx.db.query(
        `UPDATE listings SET available = false WHERE provider = $1 AND NOT (listing_id = ANY($2::text[]))`,
        [pid, seenIds],
      );
    }
  }
  ctx.log("listings", "sync done", { updated, seen });
  return { updated, seen };
}
