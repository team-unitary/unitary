/**
 * Cloudflare Worker in front of the Unitary backend container.
 * - Every request is forwarded to ONE container instance ("main"): the backend runs background workers
 *   (indexer, per-minute metering, settlement), which must never run twice.
 * - A cron trigger pings it every minute, so it never goes idle and is restarted if it ever stopped.
 * - Secrets/vars set with `wrangler secret` are passed to the container as environment variables.
 */
import { DurableObject } from "cloudflare:workers";

const PORT = 8080;
const IDLE_TIMEOUT_MS = 6 * 60 * 60 * 1000; // max allowed; the cron keeps it busy anyway
const READY_TIMEOUT_MS = 90_000;

// Every backend setting that may be passed through (see backend/src/config.ts). Unset ones are skipped.
const PASS_THROUGH = [
  "REFERRAL_BONUS_CC", "REFERRAL_MIN_PURCHASE_USD", "PAYLATER_LTV_BPS", "PAYLATER_LATE_BPS", "PAYLATER_INTERVAL_MS",
  "NODE_ENV", "PUBLIC_ORIGIN", "DATABASE_URL", "RPC_URL", "PUBLIC_RPC_URL", "LOGS_RPC_URL", "CHAIN_NAME", "EXPLORER_URL", "UNISWAP_URL",
  "DEPOSIT_SLIPPAGE_BPS", "QUOTE_TTL_SEC", "PRICE_MIRROR_RPC_URL", "PRICE_MIRROR_INTERVAL_MS", "FAUCET_ENABLED",
  "PROVIDER_LOW_HOURS", "PROVIDER_CRITICAL_HOURS", "PROVIDER_MIN_BALANCE_USD", "ALERT_WEBHOOK_URL",
  "DEPLOYMENT_FILE", "CONFIRMATIONS", "INDEXER_BATCH_BLOCKS",
  "SETTLER_PRIVATE_KEY", "BONUS_GRANTER_PRIVATE_KEY", "ORACLE_PRIVATE_KEY", "RATE_SETTER_PRIVATE_KEY",
  "SESSION_SECRET", "KEY_ENCRYPTION_KEY", "KEY_HASH_PEPPER", "ADMIN_TOKEN",
  "PROVIDERS", "REAL_PROVIDER_WALLETS", "COMMUNITY_ENABLED", "MAX_LISTINGS_PER_PROVIDER", "PROVIDER_MAX_VRAM_GB", "RUNPOD_API_KEY", "SHADEFORM_API_KEY", "PUBLIC_KEY", "SSH_PUBLIC_KEY", "DEFAULT_GPU_IMAGE", "DEFAULT_AGENT_IMAGE",
  "MARGIN_BPS", "RATE_CHANGE_THRESHOLD_BPS", "API_KEY_BONUS_CC", "BONUS_REQUIRES_PURCHASE_USD",
  "SETTLE_EVERY_MINUTES", "LISTING_SYNC_INTERVAL_MS", "NODE_OFFLINE_AFTER_MS",
  "LOW_BALANCE_AGENT_MINUTES", "LOW_BALANCE_GPU_MINUTES", "RENEW_BLOCK_MINUTES",
  "AI_GATEWAY_API_KEY", "AI_GATEWAY_URL", "AI_ALLOWED_WALLETS", "AI_LOW_BALANCE_CC", "AI_RENEW_CC", "AI_MODEL_SYNC_INTERVAL_MS",
  "AUTOMATION_MAX_PER_WALLET", "AUTOMATION_MIN_INTERVAL_MIN", "AUTOMATION_MAX_CC_PER_RUN", "AUTOMATION_TICK_MS",
  "UNTR_QUOTE_SIGNER_PRIVATE_KEY", "UNTR_MEDIAN_WINDOW_MIN", "UNTR_MIN_SAMPLES", "UNTR_SAMPLE_INTERVAL_MS", "UNTR_VALUE_HAIRCUT_BPS",
  "TASK_SIGNER_PRIVATE_KEY", "TASK_REWARDS_USDG", "TASK_MIN_PURCHASE_USD", "TASK_RENTAL_MIN_MINUTES",
] as const;

interface Env {
  BACKEND: DurableObjectNamespace<Backend>;
  /** Id of the deployed Worker version: changes on every deploy, so new backend code is picked up. */
  CF_VERSION_METADATA?: { id: string };
  [key: string]: unknown;
}

export class Backend extends DurableObject<Env> {
  private ready: Promise<void> | undefined;

  async fetch(request: Request): Promise<Response> {
    try {
      await this.ensureRunning();
    } catch (e) {
      this.ready = undefined;
      console.error("backend container failed to start", e);
      return Response.json({ error: "Backend is starting, try again in a moment." }, { status: 503, headers: { "retry-after": "5" } });
    }
    const url = new URL(request.url);
    url.protocol = "http:";
    url.host = "container";
    const fwd = new Request(url, request);
    fwd.headers.delete("host");
    // The backend rate-limits by client IP (trustProxy): pass the real one, never a client-supplied value.
    fwd.headers.set("x-forwarded-for", request.headers.get("cf-connecting-ip") ?? "0.0.0.0");
    return this.port().fetch(fwd);
  }

  private port() {
    return this.ctx.container!.getTcpPort(PORT);
  }

  private ensureRunning(): Promise<void> {
    const c = this.ctx.container!;
    if (!c.running) this.ready = undefined;
    this.ready ??= this.start();
    return this.ready;
  }

  private async start(): Promise<void> {
    const c = this.ctx.container!;
    const env: Record<string, string> = { PORT: String(PORT), HOST: "0.0.0.0" };
    for (const k of PASS_THROUGH) {
      const v = this.env[k];
      if (typeof v === "string" && v !== "") env[k] = v;
    }
    // A container keeps the image and the settings it was started with. After a deploy, restart it once so the
    // new backend code and any changed setting apply (this object is recreated on every deploy, so the check
    // runs then). The backend resumes its jobs from the database.
    const version = this.env.CF_VERSION_METADATA?.id ?? "";
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify([version, env])));
    const envHash = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
    if (c.running && (await this.ctx.storage.get<string>("envHash")) !== envHash) {
      console.log("new deploy or changed settings: restarting the backend container");
      await c.destroy();
    }
    if (!c.running) {
      await this.ctx.storage.put("envHash", envHash);
      c.start({ image: c.images.base, instance: "basic", enableInternet: true, env });
      c.monitor()
        .then(() => console.log("backend container exited"))
        .catch((e) => console.error("backend container crashed", e))
        .finally(() => (this.ready = undefined));
    }
    await c.setInactivityTimeout(IDLE_TIMEOUT_MS);
    const deadline = Date.now() + READY_TIMEOUT_MS;
    for (;;) {
      try {
        const r = await this.port().fetch("http://container/health");
        if (r.ok) return;
      } catch {
        // not listening yet
      }
      if (Date.now() > deadline) throw new Error("backend did not become healthy in time");
      await scheduler.wait(500);
    }
  }
}

const backend = (env: Env) => env.BACKEND.getByName("main");

export default {
  fetch(request, env) {
    return backend(env).fetch(request);
  },
  async scheduled(_event, env) {
    const r = await backend(env).fetch("https://internal/health");
    if (!r.ok) console.error("health ping failed", r.status, await r.text());
  },
} satisfies ExportedHandler<Env>;
