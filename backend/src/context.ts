import type { Config } from "./config.ts";
import type { Db } from "./db.ts";
import type { Chain } from "./chain.ts";
import type { SecretBox } from "./crypto.ts";
import type { ProviderAdapter } from "./providers/types.ts";
import { MockProvider } from "./providers/mock.ts";
import { RunPodProvider } from "./providers/runpod.ts";
import { ShadeformProvider } from "./providers/shadeform.ts";
import { CommunityProvider } from "./providers/community.ts";
import { AiProvider } from "./providers/ai.ts";

export type Ctx = {
  cfg: Config;
  db: Db;
  chain: Chain;
  box: SecretBox;
  providers: Map<string, ProviderAdapter>;
  log: (scope: string, msg: string, extra?: Record<string, unknown>) => void;
};

export function buildProviders(cfg: Config, db: Db): Map<string, ProviderAdapter> {
  const out = new Map<string, ProviderAdapter>();
  for (const p of cfg.PROVIDERS.split(",").map((s) => s.trim()).filter(Boolean)) {
    if (p === "mock") out.set(p, new MockProvider(Math.min(2_000, cfg.MINUTE_MS)));
    else if (p === "runpod") {
      if (!cfg.RUNPOD_API_KEY) throw new Error("PROVIDERS includes runpod but RUNPOD_API_KEY is not set");
      out.set(p, new RunPodProvider(cfg.RUNPOD_API_KEY));
    } else if (p === "shadeform") {
      if (!cfg.SHADEFORM_API_KEY) throw new Error("PROVIDERS includes shadeform but SHADEFORM_API_KEY is not set");
      out.set(p, new ShadeformProvider(cfg.SHADEFORM_API_KEY));
    } else if (p === "community") out.set(p, new CommunityProvider(db, cfg.NODE_OFFLINE_AFTER_MS));
    else throw new Error(`Unknown provider "${p}"`);
  }
  // AI models are on whenever the gateway key is set; they are not part of PROVIDERS (no machines, no GPU listings).
  if (cfg.AI_GATEWAY_API_KEY) out.set("ai", new AiProvider(cfg.AI_GATEWAY_URL, cfg.AI_GATEWAY_API_KEY));
  if (!out.has("community")) out.set("community", new CommunityProvider(db, cfg.NODE_OFFLINE_AFTER_MS));
  return out;
}

export function makeLogger() {
  return (scope: string, msg: string, extra?: Record<string, unknown>) => {
    const line = { t: new Date().toISOString(), scope, msg, ...extra };
    console.log(JSON.stringify(line, (_k, v) => (typeof v === "bigint" ? v.toString() : v)));
  };
}

/** Run `fn` every `ms`, never overlapping, logging errors instead of crashing. */
export function every(ctx: Ctx, name: string, ms: number, fn: () => Promise<void>): () => void {
  let stopped = false;
  let timer: NodeJS.Timeout | undefined;
  const tick = async () => {
    if (stopped) return;
    try {
      await fn();
    } catch (e) {
      ctx.log(name, "error", { error: e instanceof Error ? e.message : String(e) });
    }
    if (!stopped) timer = setTimeout(tick, ms);
  };
  timer = setTimeout(tick, 0);
  return () => {
    stopped = true;
    if (timer) clearTimeout(timer);
  };
}
