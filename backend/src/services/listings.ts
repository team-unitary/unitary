import { keccak256, toHex } from "viem";
import type { Ctx } from "../context.ts";
import type { Offer } from "../providers/types.ts";

export const listingIdFor = (provider: string, ref: string) => keccak256(toHex(`provider:${provider}:${ref}`));
export const communityListingId = (nodeId: bigint | string) => keccak256(toHex(`community:node:${nodeId}`));

/**
 * Community GPU families we accept, from the largest to the smallest. Tunable.
 *  - `re` is matched against the name the node agent reports (what nvidia-smi prints). Order matters: a more
 *    specific name comes before the one it contains ("4070 Ti" before "4070", "L40S" before "L40").
 *  - `usdPerHour` is what the renter pays; the supplier's share comes out of it.
 *  - `tflops` is the expected score of the agent's FP16 matmul benchmark. Only the first seven families have
 *    been set from known scores; the rest are estimates from relative GPU speed and want tuning on real nodes.
 *  - `tflopsRange` replaces the usual 0.5x..1.6x window where the real score is not known yet.
 */
export const COMMUNITY_GPUS: Array<{ name: string; re: RegExp; vramGb: number; usdPerHour: number; tflops: number; tflopsRange?: [number, number] }> = [
  { name: "H200 141GB", re: /H200/i, vramGb: 141, usdPerHour: 2.6, tflops: 640 },
  { name: "H100 80GB", re: /H100/i, vramGb: 80, usdPerHour: 2.0, tflops: 600 },
  { name: "A100 80GB", re: /A100/i, vramGb: 80, usdPerHour: 1.2, tflops: 250 },
  { name: "L40S 48GB", re: /L40S/i, vramGb: 48, usdPerHour: 0.75, tflops: 300 },
  { name: "L40 48GB", re: /L40(?!S)/i, vramGb: 48, usdPerHour: 0.65, tflops: 270 },
  { name: "RTX 6000 Ada 48GB", re: /6000 Ada/i, vramGb: 48, usdPerHour: 0.6, tflops: 150 },
  { name: "RTX 5090 32GB", re: /5090/i, vramGb: 32, usdPerHour: 0.6, tflops: 200 },
  { name: "RTX 4090 24GB", re: /4090/i, vramGb: 24, usdPerHour: 0.4, tflops: 150 },
  { name: "RTX A6000 48GB", re: /A6000/i, vramGb: 48, usdPerHour: 0.4, tflops: 75 },
  { name: "A40 48GB", re: /\bA40\b/i, vramGb: 48, usdPerHour: 0.35, tflops: 72 },
  { name: "RTX 5080 16GB", re: /5080/i, vramGb: 16, usdPerHour: 0.32, tflops: 110 },
  { name: "RTX 5000 Ada 32GB", re: /5000 Ada/i, vramGb: 32, usdPerHour: 0.3, tflops: 105 },
  { name: "RTX 4080 16GB", re: /4080/i, vramGb: 16, usdPerHour: 0.3, tflops: 95 },
  { name: "RTX 3090 24GB", re: /3090/i, vramGb: 24, usdPerHour: 0.22, tflops: 70 },
  { name: "RTX 5070 Ti 16GB", re: /5070 Ti/i, vramGb: 16, usdPerHour: 0.22, tflops: 85 },
  { name: "RTX A5000 24GB", re: /A5000/i, vramGb: 24, usdPerHour: 0.2, tflops: 55 },
  { name: "A10 24GB", re: /\bA10G?\b/i, vramGb: 24, usdPerHour: 0.2, tflops: 60 },
  { name: "RTX 4070 Ti 12GB", re: /4070 Ti/i, vramGb: 12, usdPerHour: 0.18, tflops: 75 },
  { name: "RTX 5070 12GB", re: /5070/i, vramGb: 12, usdPerHour: 0.16, tflops: 65 },
  { name: "L4 24GB", re: /\bL4\b/i, vramGb: 24, usdPerHour: 0.15, tflops: 40 },
  { name: "RTX 3080 10GB", re: /3080/i, vramGb: 10, usdPerHour: 0.14, tflops: 60 },
  { name: "RTX 4000 Ada 20GB", re: /4000 (SFF )?Ada/i, vramGb: 20, usdPerHour: 0.14, tflops: 55 },
  { name: "RTX 4070 12GB", re: /4070/i, vramGb: 12, usdPerHour: 0.13, tflops: 55 },
  { name: "V100 16GB", re: /V100/i, vramGb: 16, usdPerHour: 0.12, tflops: 55 },
  { name: "RTX A4000 16GB", re: /A4000/i, vramGb: 16, usdPerHour: 0.1, tflops: 38 },
  { name: "RTX 4060 Ti 16GB", re: /4060 Ti/i, vramGb: 16, usdPerHour: 0.09, tflops: 38 },
  { name: "RTX 3070 8GB", re: /3070/i, vramGb: 8, usdPerHour: 0.08, tflops: 40 },
  { name: "RTX 2080 Ti 11GB", re: /2080 Ti/i, vramGb: 11, usdPerHour: 0.08, tflops: 45 },
  { name: "T4 16GB", re: /\bT4\b/i, vramGb: 16, usdPerHour: 0.08, tflops: 24 },
  { name: "RTX 3060 Ti 8GB", re: /3060 Ti/i, vramGb: 8, usdPerHour: 0.07, tflops: 33 },
  { name: "RTX 4060 8GB", re: /4060/i, vramGb: 8, usdPerHour: 0.06, tflops: 30 },
  { name: "RTX 3060 12GB", re: /3060/i, vramGb: 12, usdPerHour: 0.06, tflops: 25 },
  // Entry-level card, accepted on the founder's request (2026-12-21). Its FP16 score is not known: this generation
  // has no fast half-precision path, so anything from a crawl up to its FP32 speed is taken until a real node reports.
  { name: "GTX 1050 Ti 4GB", re: /1050 Ti/i, vramGb: 4, usdPerHour: 0.02, tflops: 1, tflopsRange: [0.005, 4] },
];

/** The family a reported GPU name belongs to. The most specific match wins: "4070 Ti" is not a "4070". */
export function communityGpu(gpuModel: string) {
  const hits = COMMUNITY_GPUS.filter((g) => g.re.test(gpuModel));
  return hits.sort((x, y) => y.re.source.length - x.re.source.length)[0];
}

export function communityUsdPerHour(gpuModel: string): number | undefined {
  return communityGpu(gpuModel)?.usdPerHour;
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

/**
 * Keep the cloud providers to small machines: an offer with more GPU memory than `maxVramGb` is not listed.
 * 0 means no limit. The test provider ("mock") is left alone; community GPUs never pass through here.
 */
export function withinSizeLimit(provider: string, offers: Offer[], maxVramGb: number): Offer[] {
  if (!(maxVramGb > 0) || provider === "mock") return offers;
  return offers.filter((o) => o.vramGb <= maxVramGb);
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
      offers = pickOffers(withinSizeLimit(pid, all, ctx.cfg.PROVIDER_MAX_VRAM_GB), ctx.cfg.MAX_LISTINGS_PER_PROVIDER);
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
    // Offers that disappeared, or are now over the size limit: hide them (no onchain change; openJob on them gets
    // cancelled + refunded).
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
