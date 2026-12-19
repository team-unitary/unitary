/**
 * Provider funding. Users pay us in CC/USDG onchain; GPU providers bill our prepaid USD account.
 * This watches each provider's balance against what running jobs burn per hour, and warns the
 * team (admin overview + log + optional webhook) before an account can run dry and kill jobs.
 */
import type { Ctx } from "../context.ts";

export type ProviderFunding = {
  provider: string;
  balanceUsd: number | null;
  burnUsdPerHour: number;
  runningJobs: number;
  runwayHours: number | null;
  status: "ok" | "low" | "critical" | "unknown";
};

export async function providerFunding(ctx: Ctx): Promise<ProviderFunding[]> {
  const burn = await ctx.db.query<{ provider: string; usd: string | null; n: string }>(
    `SELECT j.provider, SUM(l.cost_usd_per_hour)::text AS usd, COUNT(*)::text AS n
       FROM jobs j JOIN listings l ON l.listing_id = j.listing_id
      WHERE j.status IN ('provisioning','running') AND j.provider IS NOT NULL AND j.provider NOT IN ('community','mock')
      GROUP BY j.provider`,
  );
  const out: ProviderFunding[] = [];
  for (const [id, adapter] of ctx.providers) {
    if (id === "community" || id === "mock") continue;
    const b = burn.find((x) => x.provider === id);
    const burnUsd = Number(b?.usd ?? 0);
    const bal = (await adapter.balanceUsd?.()) ?? null;
    const runway = bal === null ? null : burnUsd > 0 ? bal / burnUsd : null;
    let status: ProviderFunding["status"] = "ok";
    if (bal === null) status = "unknown";
    else if (runway !== null && runway < ctx.cfg.PROVIDER_CRITICAL_HOURS) status = "critical";
    else if ((runway !== null && runway < ctx.cfg.PROVIDER_LOW_HOURS) || bal < ctx.cfg.PROVIDER_MIN_BALANCE_USD) status = "low";
    out.push({ provider: id, balanceUsd: bal, burnUsdPerHour: burnUsd, runningJobs: Number(b?.n ?? 0), runwayHours: runway, status });
  }
  return out;
}

/** Periodic check; alerts at most once per hour per provider. */
const lastAlert = new Map<string, number>();
export async function checkProviderFunding(ctx: Ctx) {
  for (const f of await providerFunding(ctx)) {
    if (f.status !== "low" && f.status !== "critical") continue;
    if (Date.now() - (lastAlert.get(f.provider) ?? 0) < 3600_000) continue;
    lastAlert.set(f.provider, Date.now());
    const left = f.runwayHours === null ? "no jobs running" : `${f.runwayHours.toFixed(1)} h left`;
    const text = `Unitary: ${f.provider} balance $${f.balanceUsd?.toFixed(2)}, burning $${f.burnUsdPerHour.toFixed(2)}/h (${left}). Top up the ${f.provider} account.`;
    ctx.log("treasury", "provider balance low", { ...f });
    if (ctx.cfg.ALERT_WEBHOOK_URL) {
      await fetch(ctx.cfg.ALERT_WEBHOOK_URL, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text, content: text }),
      }).catch(() => undefined);
    }
  }
}
