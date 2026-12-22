/**
 * AI models: LLM inference paid with credits.
 *
 * A user locks a budget in JobEscrow by opening a job on the AI listing (1 unit = 1 CC, so "minutes" onchain are
 * CC of budget). Requests go through our OpenAI-compatible endpoint to the AI gateway. Each request is charged
 * gateway cost + MARGIN_BPS against the budget, offchain in micro-CC; the settler burns the used whole CC onchain on
 * the same schedule as GPU jobs, and closing the job refunds the rest. Nothing here can spend more than the user locked.
 */
import { randomUUID } from "node:crypto";
import type { FastifyReply } from "fastify";
import { keccak256, toHex } from "viem";
import type { Ctx } from "../context.ts";
import { hmacHex, randomToken } from "../crypto.ts";
import { kvGet, kvSet } from "../db.ts";

export const AI_LISTING_ID = keccak256(toHex("ai:inference:v1"));
/** Onchain price of the AI listing: 1 CC per unit. */
export const AI_UNIT_WEI = 10n ** 18n;
const MICRO = 1_000_000; // micro-CC per CC

/** Models on offer, by our public id. xAI is listed by the gateway under "spacexai/". */
const MODEL_IDS: string[] = [
  "openai/gpt-6.3-astra", "openai/gpt-6.2-astra", "openai/gpt-6-astra", "openai/gpt-6.2-sol", "openai/gpt-6.1-sol",
  "openai/gpt-6.1-terra", "openai/gpt-6-luna", "openai/gpt-5.6-sol", "openai/gpt-5.6-terra", "openai/gpt-5.6-luna",
  "anthropic/claude-fable-5.2", "anthropic/claude-fable-5.1", "anthropic/claude-opus-5.5", "anthropic/claude-opus-5",
  "anthropic/claude-opus-4.8", "anthropic/claude-sonnet-5.5", "anthropic/claude-sonnet-5", "anthropic/claude-sonnet-4.6",
  "anthropic/claude-haiku-5.5", "anthropic/claude-haiku-4.5",
  "google/gemini-4-carbon", "google/gemini-4-argon", "google/gemini-4-neon", "google/gemini-4-hydrogen", "google/gemini-helium",
  "google/gemini-3.8-flash", "google/gemini-3.7-flash", "google/gemini-3.6-flash", "google/gemini-3.5-flash-lite",
  "google/gemini-3.1-pro-preview",
  "xai/grok-4.7", "xai/grok-4.6", "xai/grok-4.5", "xai/grok-4.3", "xai/grok-4.20-reasoning", "xai/grok-4.20-non-reasoning",
  "xai/grok-4.20-multi-agent",
];
const gatewayId = (id: string) => (id.startsWith("xai/") ? `spacexai/${id.slice(4)}` : id);

export type AiModel = {
  id: string;
  gatewayId: string;
  provider: string;
  name: string;
  contextWindow: number;
  maxOutputTokens: number;
  /** What the user pays per token, micro-CC, margin included. Numerically also CC per 1M tokens. */
  inMicro: number;
  outMicro: number;
};

export class AiError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

// One backend instance serves a deployment (its workers must never run twice), so this state can live in memory.
let models = new Map<string, AiModel>();
let pricing = { microPerUsd: 100 * MICRO, mult: 1.2 };
const reserved = new Map<string, number>(); // jobId -> micro-CC held by requests in flight
const inflight = new Map<string, number>(); // jobId -> requests not yet charged

export const aiEnabled = (ctx: Ctx) => ctx.providers.has("ai");

export function aiAllowed(ctx: Ctx, wallet: string): boolean {
  const list = ctx.cfg.AI_ALLOWED_WALLETS.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (list.includes("*")) return true;
  if (!list.length) return !ctx.cfg.FAUCET_ENABLED;
  return list.includes(wallet.toLowerCase());
}

export function listAiModels(): AiModel[] {
  return MODEL_IDS.map((id) => models.get(id)).filter((m): m is AiModel => !!m);
}

/** Pull names, limits and prices from the gateway catalog and apply our margin. Keeps the last good list on failure. */
export async function syncAiModels(ctx: Ctx): Promise<number> {
  if (!aiEnabled(ctx)) return 0;
  const usdgPerCredit = await ctx.chain.read<bigint>("PricingConfig", "usdgPerCredit");
  pricing = { microPerUsd: (1e6 / Number(usdgPerCredit)) * MICRO, mult: 1 + ctx.cfg.MARGIN_BPS / 10_000 };
  type Raw = { id: string; name?: string; type?: string; context_window?: number; max_tokens?: number; pricing?: { input?: string; output?: string } };
  let raw: Raw[];
  try {
    const res = await fetch(`${ctx.cfg.AI_GATEWAY_URL}/models`, { signal: AbortSignal.timeout(20_000) });
    if (!res.ok) throw new Error(`catalog -> ${res.status}`);
    raw = ((await res.json()) as { data: Raw[] }).data;
    await kvSet(ctx.db, "ai.catalog", JSON.stringify(raw.filter((r) => MODEL_IDS.some((id) => gatewayId(id) === r.id))));
  } catch (e) {
    syncState.error = (e as Error).message.slice(0, 120);
    ctx.log("ai", "model catalog fetch failed, keeping the last one", { error: (e as Error).message });
    if (models.size) return models.size;
    const saved = await kvGet(ctx.db, "ai.catalog");
    if (!saved) return 0;
    raw = JSON.parse(saved) as Raw[];
  }
  const next = new Map<string, AiModel>();
  for (const id of MODEL_IDS) {
    const r = raw.find((x) => x.id === gatewayId(id));
    const inUsd = Number(r?.pricing?.input);
    const outUsd = Number(r?.pricing?.output);
    // No price, no sale: a model we cannot price would be given away.
    if (!r || !(inUsd > 0) || !(outUsd > 0) || (r.type && r.type !== "language")) continue;
    next.set(id, {
      id,
      gatewayId: r.id,
      provider: id.split("/")[0]!,
      name: r.name ?? id,
      contextWindow: r.context_window ?? 0,
      maxOutputTokens: r.max_tokens && r.max_tokens > 0 ? r.max_tokens : 8192,
      inMicro: inUsd * pricing.microPerUsd * pricing.mult,
      outMicro: outUsd * pricing.microPerUsd * pricing.mult,
    });
  }
  models = next;
  syncState.at = Date.now();
  if (next.size) syncState.error = undefined;
  ctx.log("ai", "models synced", { models: next.size, of: MODEL_IDS.length });
  return next.size;
}

/** When the catalog was last loaded and, if it is empty, why. Shown by the models endpoint so an outage is visible. */
const syncState: { at?: number; error?: string } = {};
export const aiSyncState = () => ({ ...syncState });

/**
 * Keep the catalog fresh. With no models yet (a failed first load), try again every 30 seconds instead of
 * waiting a whole interval: otherwise one bad request at startup leaves AI models off for an hour.
 */
export function startAiModelSync(ctx: Ctx): () => void {
  let stopped = false;
  let timer: NodeJS.Timeout | undefined;
  const tick = async () => {
    if (stopped) return;
    let n = 0;
    try {
      n = await syncAiModels(ctx);
    } catch (e) {
      syncState.error = (e as Error).message.slice(0, 120);
      ctx.log("ai-models", "error", { error: (e as Error).message });
    }
    if (!stopped) timer = setTimeout(tick, n > 0 ? ctx.cfg.AI_MODEL_SYNC_INTERVAL_MS : Math.min(30_000, ctx.cfg.AI_MODEL_SYNC_INTERVAL_MS));
  };
  timer = setTimeout(tick, 0);
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}

/** Make sure the AI listing exists in the database and onchain at 1 CC per unit. */
export async function ensureAiListing(ctx: Ctx) {
  if (!aiEnabled(ctx)) return;
  await ctx.db.query(
    `INSERT INTO listings (listing_id, source, provider, provider_ref, gpu_name, vram_gb, region, cc_per_minute, available, active)
     VALUES ($1,'ai','ai','inference','AI models',0,'global',$2,true,true)
     ON CONFLICT (listing_id) DO UPDATE SET cc_per_minute = EXCLUDED.cc_per_minute, available = true`,
    [AI_LISTING_ID, AI_UNIT_WEI.toString()],
  );
  const l = await ctx.chain.read<{ ccPerMinute: bigint; active: boolean }>("PricingConfig", "getListing", [AI_LISTING_ID]);
  if (!l.active || l.ccPerMinute !== AI_UNIT_WEI) {
    await ctx.chain.write("rateSetter", "PricingConfig", "setListing", [AI_LISTING_ID, AI_UNIT_WEI, 0n, true]);
    ctx.log("ai", "AI listing set onchain", { listingId: AI_LISTING_ID });
  }
  await ctx.db.query("UPDATE listings SET onchain_cc_per_minute = $2, active = true WHERE listing_id = $1", [AI_LISTING_ID, AI_UNIT_WEI.toString()]);
}

// ---------------------------------------------------------------- API keys

/** New keys read uni_...; older ones read uk_... Both are looked up by their hash, never stored. */
export const API_KEY_PREFIX = "uni";
export const isApiKey = (token: string) => token.startsWith("uni_") || token.startsWith("uk_");
const MAX_API_KEYS = 10;
const keyHash = (ctx: Ctx, key: string) => hmacHex(ctx.cfg.KEY_HASH_PEPPER, `ai-key:${key}`);

export async function createAiKey(ctx: Ctx, wallet: string, label?: string) {
  const n = await ctx.db.one<{ n: string }>("SELECT COUNT(*)::text AS n FROM ai_keys WHERE wallet = $1 AND revoked_at IS NULL", [wallet]);
  if (Number(n?.n ?? 0) >= MAX_API_KEYS) throw new AiError(400, "too_many_keys", "You already have 10 API keys. Delete one first.");
  const key = `${API_KEY_PREFIX}_${randomToken(32)}`;
  const id = randomUUID();
  await ctx.db.query("INSERT INTO ai_keys (id, wallet, key_hash, last4, label, prefix) VALUES ($1,$2,$3,$4,$5,$6)", [id, wallet, keyHash(ctx, key), key.slice(-4), label?.trim() || null, API_KEY_PREFIX]);
  return { id, key, prefix: API_KEY_PREFIX, last4: key.slice(-4), label: label?.trim() || null };
}

/** Keys made before 2026-12-22 start with "uk"; they keep working. */
export const listAiKeys = (ctx: Ctx, wallet: string) =>
  ctx.db.query("SELECT id, COALESCE(prefix, 'uk') AS prefix, last4, label, created_at FROM ai_keys WHERE wallet = $1 AND revoked_at IS NULL ORDER BY created_at DESC", [wallet]);

/** The API keys dashboard: every live key with when it was last used and what it used in the last 30 days. */
export async function apiKeysDashboard(ctx: Ctx, wallet: string) {
  const rows = await ctx.db.query<{ id: string; prefix: string; last4: string; label: string | null; created_at: Date; last_used_at: Date | null; n: string; micro: string | null }>(
    `SELECT k.id, COALESCE(k.prefix, 'uk') AS prefix, k.last4, k.label, k.created_at, k.last_used_at,
            COUNT(u.id)::text AS n, SUM(u.cost_micro)::text AS micro
       FROM ai_keys k LEFT JOIN ai_usage u ON u.key_id = k.id AND u.created_at > now() - interval '30 days'
      WHERE k.wallet = $1 AND k.revoked_at IS NULL
      GROUP BY k.id ORDER BY k.created_at DESC`,
    [wallet],
  );
  const cc = (micro: number) => String(Number((micro / MICRO).toFixed(4)));
  const budgets = await activeBudgets(ctx, wallet);
  return {
    enabled: aiEnabled(ctx) && models.size > 0,
    prefix: API_KEY_PREFIX,
    maxKeys: MAX_API_KEYS,
    budgetLeft: cc(budgets.reduce((s, b) => s + Math.max(0, b.budgetMicro - b.spentMicro), 0)),
    totals: { keys: rows.length, requests30d: rows.reduce((s, r) => s + Number(r.n), 0), spent30d: cc(rows.reduce((s, r) => s + Number(r.micro ?? 0), 0)) },
    keys: rows.map((r) => ({ id: r.id, name: r.label, prefix: r.prefix, last4: r.last4, createdAt: r.created_at, lastUsedAt: r.last_used_at, requests30d: Number(r.n), spent30d: cc(Number(r.micro ?? 0)) })),
  };
}

export async function renameAiKey(ctx: Ctx, wallet: string, id: string, name: string): Promise<boolean> {
  const rows = await ctx.db.query("UPDATE ai_keys SET label = $3 WHERE id = $1 AND wallet = $2 AND revoked_at IS NULL RETURNING id", [id, wallet, name.trim() || null]);
  return rows.length > 0;
}

export async function revokeAiKey(ctx: Ctx, wallet: string, id: string): Promise<boolean> {
  const rows = await ctx.db.query("UPDATE ai_keys SET revoked_at = now() WHERE id = $1 AND wallet = $2 AND revoked_at IS NULL RETURNING id", [id, wallet]);
  return rows.length > 0;
}

/** The wallet a live key belongs to. Also notes that the key was just used. */
export async function walletForAiKey(ctx: Ctx, key: string): Promise<{ wallet: string; id: string } | undefined> {
  return (await ctx.db.query<{ wallet: string; id: string }>("UPDATE ai_keys SET last_used_at = now() WHERE key_hash = $1 AND revoked_at IS NULL RETURNING wallet, id", [keyHash(ctx, key)]))[0];
}

// ---------------------------------------------------------------- budgets

type Budget = { jobId: string; budgetMicro: number; spentMicro: number; maxUnits: number; autoRenew: boolean };

async function activeBudgets(ctx: Ctx, wallet: string): Promise<Budget[]> {
  const rows = await ctx.db.query<{ job_id: string; max_minutes: number; rate_cc_per_minute: string; spent: string; auto_renew: boolean | null }>(
    `SELECT j.job_id, j.max_minutes, j.rate_cc_per_minute, COALESCE(b.spent_micro, 0)::text AS spent, s.auto_renew
       FROM jobs j LEFT JOIN ai_budgets b ON b.job_id = j.job_id
       LEFT JOIN job_specs s ON s.spec_ref = j.spec_ref AND s.wallet = j.wallet
      WHERE j.wallet = $1 AND j.provider = 'ai' AND j.status = 'running' AND j.stop_requested = false ORDER BY j.job_id`,
    [wallet],
  );
  return rows.map((r) => ({
    jobId: String(r.job_id),
    maxUnits: r.max_minutes,
    budgetMicro: Number((BigInt(String(r.rate_cc_per_minute).split(".")[0]!) * BigInt(r.max_minutes)) / 10n ** 12n),
    spentMicro: Number(r.spent),
    autoRenew: Boolean(r.auto_renew),
  }));
}

const freeMicro = (b: Budget) => Math.max(0, b.budgetMicro - b.spentMicro - (reserved.get(b.jobId) ?? 0));
const bump = (m: Map<string, number>, k: string, d: number) => {
  const v = (m.get(k) ?? 0) + d;
  if (v > 0) m.set(k, v);
  else m.delete(k);
};

async function addSpent(ctx: Ctx, jobId: string, deltaMicro: number) {
  await ctx.db.query(
    `INSERT INTO ai_budgets (job_id, spent_micro) VALUES ($1, GREATEST($2::numeric, 0))
     ON CONFLICT (job_id) DO UPDATE SET spent_micro = GREATEST(ai_budgets.spent_micro + $2::numeric, 0)`,
    [jobId, deltaMicro],
  );
}

/** What the wallet sees in the AI models tab. */
export async function aiAccount(ctx: Ctx, wallet: string) {
  const budgets = await activeBudgets(ctx, wallet);
  const usage = await ctx.db.query<{ model: string; input_tokens: number; output_tokens: number; cost_micro: string; created_at: Date; job_id: string }>(
    "SELECT job_id, model, input_tokens, output_tokens, cost_micro::text, created_at FROM ai_usage WHERE wallet = $1 ORDER BY created_at DESC LIMIT 50",
    [wallet],
  );
  const total = await ctx.db.one<{ n: string; micro: string | null }>("SELECT COUNT(*)::text AS n, SUM(cost_micro)::text AS micro FROM ai_usage WHERE wallet = $1", [wallet]);
  const cc = (micro: number) => String(Number((micro / MICRO).toFixed(6)));
  return {
    enabled: aiEnabled(ctx) && models.size > 0,
    allowed: aiAllowed(ctx, wallet),
    listingId: AI_LISTING_ID,
    autoRenewCC: ctx.cfg.AI_RENEW_CC,
    budgets: budgets.map((b) => ({
      jobId: b.jobId,
      budget: cc(b.budgetMicro),
      spent: cc(Math.min(b.spentMicro, b.budgetMicro)),
      remaining: cc(Math.max(0, b.budgetMicro - b.spentMicro)),
      autoRenew: b.autoRenew,
    })),
    totals: { requests: Number(total?.n ?? 0), spent: cc(Number(total?.micro ?? 0)) },
    usage: usage.map((u) => ({ jobId: String(u.job_id), model: u.model, inputTokens: u.input_tokens, outputTokens: u.output_tokens, cost: cc(Number(u.cost_micro)), at: u.created_at })),
  };
}

// ---------------------------------------------------------------- metering and settlement (called by the job workers)

type AiJob = { job_id: string; wallet: string; max_minutes: number; used_minutes: number; settled_minutes: number; low_balance_notified: boolean; auto_renew: boolean | null };

/** Whole CC used by a budget, never more than was locked. null while requests are still in flight. */
export async function aiFinalUnits(ctx: Ctx, jobId: string, maxUnits: number): Promise<number | null> {
  if (inflight.get(String(jobId))) return null;
  const b = await ctx.db.one<{ spent: string }>("SELECT spent_micro::text AS spent FROM ai_budgets WHERE job_id = $1", [jobId]);
  return Math.min(Math.ceil(Number(b?.spent ?? 0) / MICRO), maxUnits);
}

/** One metering round for an open AI budget: record used CC, top up or warn when low, close when spent, settle on schedule. */
export async function meterAiJob(ctx: Ctx, j: AiJob, renew: (units: number) => Promise<boolean>) {
  const { db, cfg } = ctx;
  const b = await db.one<{ spent: string; settled_at: Date | null }>("SELECT spent_micro::text AS spent, settled_at FROM ai_budgets WHERE job_id = $1", [j.job_id]);
  const used = Math.min(Math.ceil(Number(b?.spent ?? 0) / MICRO), j.max_minutes);
  if (used > j.used_minutes) {
    await db.query("UPDATE jobs SET used_minutes = $2, last_metered_at = now() WHERE job_id = $1", [j.job_id, used]);
    j.used_minutes = used;
  }
  const remaining = j.max_minutes - j.used_minutes;
  const lowAt = Math.min(cfg.AI_LOW_BALANCE_CC, Math.max(1, Math.floor(j.max_minutes / 5)));

  if (j.auto_renew && remaining <= lowAt && (await renew(cfg.AI_RENEW_CC))) return;
  if (remaining <= lowAt && !j.low_balance_notified) {
    await db.query("UPDATE jobs SET low_balance_notified = true WHERE job_id = $1", [j.job_id]);
    await db.query("INSERT INTO notifications (wallet, kind, message, job_id) VALUES ($1,'low_balance',$2,$3)", [
      j.wallet,
      `AI budget #${j.job_id} has about ${remaining} CC left.`,
      j.job_id,
    ]);
  }
  if (remaining <= 0 && !inflight.get(String(j.job_id))) {
    await db.query("UPDATE jobs SET stop_requested = true, stop_reason = 'escrow_exhausted' WHERE job_id = $1", [j.job_id]);
    return;
  }
  const due = !b?.settled_at || Date.now() - new Date(b.settled_at).getTime() >= cfg.SETTLE_EVERY_MINUTES * cfg.MINUTE_MS;
  if (j.used_minutes > j.settled_minutes && due) {
    await ctx.chain.write("settler", "JobEscrow", "settle", [BigInt(j.job_id), BigInt(j.used_minutes)]);
    await db.query("UPDATE jobs SET settled_minutes = GREATEST(settled_minutes, $2) WHERE job_id = $1", [j.job_id, j.used_minutes]);
    await db.query("UPDATE ai_budgets SET settled_at = now() WHERE job_id = $1", [j.job_id]);
  }
}

// ---------------------------------------------------------------- the proxy

type Usage = { prompt_tokens?: number; completion_tokens?: number };
type ChatBody = Record<string, unknown> & { model?: unknown; messages?: unknown; stream?: unknown; n?: unknown; max_tokens?: unknown; max_completion_tokens?: unknown };

const PASS_THROUGH = new Set([400, 404, 408, 413, 422, 429]);

/**
 * Serve one chat completion and charge it. Before calling the gateway, the worst case (estimated input + the
 * output-token limit) is reserved against the budget, so concurrent requests can never spend more than was locked.
 */
/**
 * What a caller gets back from an answer or a stream chunk: the gateway's own bookkeeping is left out. That is its
 * routing and provider attempts, request ids of the provider, and what the request cost us. The caller's cost is in
 * credits, in GET /v1/ai/account. Returns a copy: the original still carries the usage we bill from.
 */
function publicAnswer<T extends Record<string, unknown>>(json: T, modelId: string): T {
  const strip = (o: unknown, keys: string[]) => {
    if (!o || typeof o !== "object" || Array.isArray(o)) return o;
    const c = { ...(o as Record<string, unknown>) };
    for (const k of keys) delete c[k];
    return c;
  };
  const out = strip(json, ["generationId", "provider_metadata", "providerMetadata"]) as Record<string, unknown>;
  if (typeof out.model === "string" || out.object === "chat.completion") out.model = modelId;
  if (out.usage) out.usage = strip(out.usage, ["cost", "is_byok", "cost_details", "market_cost", "gateway_cost"]);
  if (Array.isArray(out.choices))
    out.choices = out.choices.map((c) => {
      const choice = strip(c, ["provider_metadata", "providerMetadata"]) as Record<string, unknown>;
      for (const part of ["message", "delta"]) if (choice && choice[part]) choice[part] = strip(choice[part], ["provider_metadata", "providerMetadata"]);
      return choice;
    });
  return out as T;
}

export async function aiChat(ctx: Ctx, wallet: string, body: ChatBody, reply: FastifyReply, keyId?: string): Promise<unknown> {
  if (!aiEnabled(ctx)) throw new AiError(503, "ai_disabled", "AI models are not enabled on this deployment.");
  if (!aiAllowed(ctx, wallet)) throw new AiError(403, "not_allowed", "AI models are limited to approved testers for now.");
  if (!body || typeof body !== "object" || typeof body.model !== "string" || !Array.isArray(body.messages) || !body.messages.length) {
    throw new AiError(400, "invalid_request_error", "Send a JSON body with `model` and a non-empty `messages` array.");
  }
  if (body.n !== undefined && body.n !== 1) throw new AiError(400, "invalid_request_error", "`n` must be 1.");
  const model = models.get(body.model);
  if (!model) throw new AiError(404, "model_not_found", `Unknown model "${body.model}". See GET /v1/ai/models.`);

  const text = JSON.stringify(body);
  const inTokens = Math.ceil(Buffer.byteLength(text) / 3) + (text.match(/"image_url"/g)?.length ?? 0) * 1500;
  const inCost = inTokens * model.inMicro;

  const budgets = await activeBudgets(ctx, wallet);
  if (!budgets.length) throw new AiError(402, "no_budget", "No active AI budget. Lock credits for AI models first (AI models tab, or sdk.ai.lock).");
  const b = budgets.find((x) => freeMicro(x) - inCost >= model.outMicro) ?? budgets[0]!;
  const affordable = Math.floor((freeMicro(b) - inCost) / model.outMicro);
  if (affordable < 1) throw new AiError(402, "insufficient_budget", "Your AI budget is too low for this request. Top it up or lock a new one.");

  const asked = body.max_completion_tokens ?? body.max_tokens;
  let maxOut: number;
  if (asked === undefined || asked === null) maxOut = Math.min(model.maxOutputTokens, affordable);
  else if (typeof asked !== "number" || !Number.isInteger(asked) || asked < 1) throw new AiError(400, "invalid_request_error", "`max_tokens` must be a positive integer.");
  else if (asked > affordable) throw new AiError(402, "insufficient_budget", `Your AI budget covers about ${affordable} output tokens on this model, less than max_tokens (${asked}). Top up or lower max_tokens.`);
  else maxOut = asked;

  const stream = body.stream === true;
  const out: Record<string, unknown> = { ...body, model: model.gatewayId, max_tokens: maxOut };
  delete out.max_completion_tokens;
  // Fields that would let a request be served by another model, provider account or speed tier than the one priced here.
  for (const k of ["models", "provider", "providerOptions", "provider_options", "service_tier", "speed"]) delete out[k];
  if (stream) out.stream_options = { ...(typeof body.stream_options === "object" ? body.stream_options : {}), include_usage: true };

  const reserve = Math.ceil(inCost + maxOut * model.outMicro);
  bump(reserved, b.jobId, reserve);
  bump(inflight, b.jobId, 1);
  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    bump(reserved, b.jobId, -reserve);
  };
  const done = () => {
    release();
    bump(inflight, b.jobId, -1);
  };

  let up: Response;
  try {
    up = await fetch(`${ctx.cfg.AI_GATEWAY_URL}/chat/completions`, {
      method: "POST",
      headers: { authorization: `Bearer ${ctx.cfg.AI_GATEWAY_API_KEY}`, "content-type": "application/json" },
      body: JSON.stringify(out),
      signal: AbortSignal.timeout(15 * 60_000),
    });
  } catch (e) {
    done();
    ctx.log("ai", "gateway unreachable", { error: (e as Error).message });
    throw new AiError(502, "upstream_error", "The model provider could not be reached. You were not charged.");
  }

  if (!up.ok) {
    const errText = await up.text().catch(() => "");
    done();
    if (PASS_THROUGH.has(up.status)) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(errText);
      } catch {
        parsed = { error: { message: errText.slice(0, 500) || "request rejected", type: "invalid_request_error" } };
      }
      return reply.status(up.status).send(parsed);
    }
    // 401/402/403 are about our gateway account (bad key, no balance), 5xx about the gateway: never the user's fault.
    ctx.log("ai", "ALERT gateway refused a request", { status: up.status, body: errText.slice(0, 300) });
    throw new AiError(up.status >= 500 ? 502 : 503, "upstream_error", "AI models are temporarily unavailable. You were not charged.");
  }

  const settle = async (usage: Usage | undefined, outChars: number, genId: string | undefined) => {
    try {
      await charge(ctx, b.jobId, wallet, model, usage, inTokens, outChars, genId, release, undefined, keyId);
    } catch (e) {
      ctx.log("ai", "ALERT could not record usage", { jobId: b.jobId, model: model.id, error: (e as Error).message });
    } finally {
      done();
    }
  };

  if (!stream) {
    let json: { id?: string; usage?: Usage; choices?: Array<{ message?: { content?: unknown } }> };
    try {
      json = (await up.json()) as typeof json;
    } catch (e) {
      done();
      throw new AiError(502, "upstream_error", "The model provider sent an unreadable answer. You were not charged.");
    }
    const content = json.choices?.[0]?.message?.content;
    void settle(json.usage, typeof content === "string" ? content.length : 0, json.id);
    return reply.status(200).send(publicAnswer({ ...json, model: model.id }, model.id));
  }

  // Streaming: hand the gateway's SSE through as it arrives, and read usage from it on the way.
  reply.hijack();
  const raw = reply.raw;
  const headers: Record<string, string> = { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-store", "x-accel-buffering": "no" };
  for (const [k, v] of Object.entries(reply.getHeaders())) if (k.startsWith("access-control") || k === "vary") headers[k] = String(v);
  raw.writeHead(200, headers);
  let clientGone = false;
  raw.on("close", () => (clientGone = true));

  let usage: Usage | undefined;
  let genId: string | undefined;
  let outChars = 0;
  let buf = "";
  const dec = new TextDecoder();
  /** Reads usage from one SSE line and returns the line as the caller should see it. */
  const scan = (line: string): string => {
    if (!line.startsWith("data:")) return line;
    const data = line.slice(5).trim();
    if (!data || data === "[DONE]") return line;
    try {
      const j = JSON.parse(data) as { id?: string; usage?: Usage | null; choices?: Array<{ delta?: { content?: unknown; reasoning_content?: unknown } }> };
      if (j.usage) usage = j.usage;
      if (!genId && j.id) genId = j.id;
      for (const c of j.choices ?? []) {
        if (typeof c.delta?.content === "string") outChars += c.delta.content.length;
        if (typeof c.delta?.reasoning_content === "string") outChars += c.delta.reasoning_content.length;
      }
      return `data: ${JSON.stringify(publicAnswer(j as Record<string, unknown>, model.id))}${line.endsWith("\r") ? "\r" : ""}`;
    } catch {
      return line; // not JSON: a comment or a partial line
    }
  };
  try {
    const reader = up.body!.getReader();
    for (;;) {
      const { done: end, value } = await reader.read();
      if (end) break;
      // If the client went away we still read to the end: the provider bills the full answer, and so must we.
      // Lines go out whole, each as soon as it is complete, so nothing of the gateway's bookkeeping is passed on.
      buf += dec.decode(value, { stream: true });
      let i: number;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = scan(buf.slice(0, i));
        if (!clientGone) raw.write(line + "\n");
        buf = buf.slice(i + 1);
      }
    }
    const last = scan(buf);
    if (last && !clientGone) raw.write(last);
  } catch (e) {
    ctx.log("ai", "stream broke", { jobId: b.jobId, model: model.id, error: (e as Error).message });
  } finally {
    raw.end();
  }
  void settle(usage, outChars, genId);
  return undefined;
}

// ---------------------------------------------------------------- calls made by the platform for a wallet (automations)

export type ToolCall = { id: string; type: "function"; function: { name: string; arguments: string } };
export type AiMessage = { role: "system" | "user" | "assistant" | "tool"; content: string | null; tool_calls?: ToolCall[]; tool_call_id?: string };
export type AiCompletion = { message: AiMessage; costMicro: number };

/** CC a wallet still has locked for AI models, across its open budgets. */
export async function aiBudgetLeft(ctx: Ctx, wallet: string): Promise<number> {
  return (await activeBudgets(ctx, wallet)).reduce((n, b) => n + freeMicro(b), 0) / MICRO;
}

/**
 * One chat completion made by the backend itself on a wallet's behalf (an automation run), not streamed. It is
 * reserved and charged against the wallet's locked AI budget exactly like a request through the public endpoint.
 * `runId` tags the usage rows so a run's cost can be added up later. Returns once the charge is recorded.
 */
export async function aiComplete(
  ctx: Ctx,
  wallet: string,
  req: { model: string; messages: AiMessage[]; tools?: unknown[]; maxTokens: number; json?: boolean; runId?: string },
): Promise<AiCompletion> {
  if (!aiEnabled(ctx)) throw new AiError(503, "ai_disabled", "AI models are not enabled on this deployment.");
  if (!aiAllowed(ctx, wallet)) throw new AiError(403, "not_allowed", "AI models are limited to approved testers for now.");
  const model = models.get(req.model);
  if (!model) throw new AiError(404, "model_not_found", `Unknown model "${req.model}". See GET /v1/ai/models.`);

  const out: Record<string, unknown> = { model: model.gatewayId, messages: req.messages };
  if (req.tools?.length) out.tools = req.tools;
  if (req.json) out.response_format = { type: "json_object" };
  const inTokens = Math.ceil(Buffer.byteLength(JSON.stringify(out)) / 3);
  const inCost = inTokens * model.inMicro;

  const budgets = await activeBudgets(ctx, wallet);
  if (!budgets.length) throw new AiError(402, "no_budget", "No active AI budget. Lock credits for AI models first (AI models tab, or sdk.ai.lock).");
  const b = budgets.find((x) => freeMicro(x) - inCost >= model.outMicro * req.maxTokens) ?? budgets.find((x) => freeMicro(x) - inCost >= model.outMicro) ?? budgets[0]!;
  const affordable = Math.floor((freeMicro(b) - inCost) / model.outMicro);
  if (affordable < 1) throw new AiError(402, "insufficient_budget", "Your AI budget is too low for this request. Top it up or lock a new one.");
  const maxOut = Math.max(1, Math.min(req.maxTokens, model.maxOutputTokens, affordable));
  out.max_tokens = maxOut;

  const reserve = Math.ceil(inCost + maxOut * model.outMicro);
  bump(reserved, b.jobId, reserve);
  bump(inflight, b.jobId, 1);
  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    bump(reserved, b.jobId, -reserve);
  };
  const done = () => {
    release();
    bump(inflight, b.jobId, -1);
  };

  let json: { id?: string; usage?: Usage; choices?: Array<{ message?: AiMessage }> };
  try {
    const up = await fetch(`${ctx.cfg.AI_GATEWAY_URL}/chat/completions`, {
      method: "POST",
      headers: { authorization: `Bearer ${ctx.cfg.AI_GATEWAY_API_KEY}`, "content-type": "application/json" },
      body: JSON.stringify(out),
      signal: AbortSignal.timeout(5 * 60_000),
    });
    if (!up.ok) {
      const errText = await up.text().catch(() => "");
      ctx.log("ai", PASS_THROUGH.has(up.status) ? "gateway rejected a platform request" : "ALERT gateway refused a request", { status: up.status, body: errText.slice(0, 300) });
      throw new AiError(up.status === 429 ? 429 : 502, "upstream_error", "The model could not answer right now. You were not charged.");
    }
    json = (await up.json()) as typeof json;
  } catch (e) {
    done();
    if (e instanceof AiError) throw e;
    ctx.log("ai", "gateway unreachable", { error: (e as Error).message });
    throw new AiError(502, "upstream_error", "The model provider could not be reached. You were not charged.");
  }

  const message = json.choices?.[0]?.message ?? { role: "assistant" as const, content: "" };
  const outChars = (typeof message.content === "string" ? message.content.length : 0) + (message.tool_calls ? JSON.stringify(message.tool_calls).length : 0);
  const inT = Number(json.usage?.prompt_tokens);
  const outT = Number(json.usage?.completion_tokens);
  const known = Number.isFinite(inT) && Number.isFinite(outT);
  const costMicro = Math.max(1, Math.ceil((known ? inT : inTokens) * model.inMicro + (known ? outT : Math.ceil(outChars / 3)) * model.outMicro));

  // The reservation is let go as soon as the usage row is written; the gateway's exact cost is applied after that.
  await new Promise<void>((recorded) => {
    void charge(ctx, b.jobId, wallet, model, json.usage, inTokens, outChars, json.id, () => (release(), recorded()), req.runId)
      .catch((e) => ctx.log("ai", "ALERT could not record usage", { jobId: b.jobId, model: model.id, error: (e as Error).message }))
      .finally(() => (done(), recorded()));
  });
  return { message: { role: "assistant", content: typeof message.content === "string" ? message.content : null, ...(message.tool_calls?.length ? { tool_calls: message.tool_calls } : {}) }, costMicro };
}

async function charge(
  ctx: Ctx,
  jobId: string,
  wallet: string,
  model: AiModel,
  usage: Usage | undefined,
  inEstimate: number,
  outChars: number,
  genId: string | undefined,
  release: () => void,
  runId?: string,
  keyId?: string,
) {
  let inT = Number(usage?.prompt_tokens);
  let outT = Number(usage?.completion_tokens);
  let basis = "usage";
  if (!Number.isFinite(inT) || !Number.isFinite(outT)) {
    // No usage in the answer (some streams): bill our own estimate for now; the gateway's record corrects it below.
    inT = inEstimate;
    outT = Math.ceil(outChars / 3);
    basis = "estimate";
  }
  let cost = Math.max(1, Math.ceil(inT * model.inMicro + outT * model.outMicro));
  const id = randomUUID();
  await ctx.db.query(
    "INSERT INTO ai_usage (id, job_id, wallet, model, input_tokens, output_tokens, cost_micro, basis, generation_id, run_id, key_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)",
    [id, jobId, wallet, model.id, Math.round(inT), Math.round(outT), cost, basis, genId ?? null, runId ?? null, keyId ?? null],
  );
  await addSpent(ctx, jobId, cost);
  release();

  // The gateway's own record is what we are billed (cache discounts, tool calls, exact tokens). When it is
  // available, the user's charge becomes exactly that cost + margin.
  if (!genId?.startsWith("gen_")) return;
  for (let attempt = 0; attempt < 4; attempt++) {
    await new Promise((r) => setTimeout(r, 2_500));
    try {
      const res = await fetch(`${ctx.cfg.AI_GATEWAY_URL}/generation?id=${encodeURIComponent(genId)}`, {
        headers: { authorization: `Bearer ${ctx.cfg.AI_GATEWAY_API_KEY}` },
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) continue;
      const g = ((await res.json()) as { data?: { total_cost?: number; native_tokens_prompt?: number; native_tokens_completion?: number } }).data;
      if (!g || !(Number(g.total_cost) > 0)) return;
      const exact = Math.max(1, Math.ceil(Number(g.total_cost) * pricing.microPerUsd * pricing.mult));
      if (exact !== cost) {
        await addSpent(ctx, jobId, exact - cost);
        await ctx.db.query("UPDATE ai_usage SET cost_micro = $2, basis = 'gateway' WHERE id = $1", [id, exact]);
        cost = exact;
      }
      return;
    } catch {
      /* try again */
    }
  }
}
