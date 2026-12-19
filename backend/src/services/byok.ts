import { randomUUID } from "node:crypto";
import type { Ctx } from "../context.ts";
import { hmacHex } from "../crypto.ts";
import { claimKeyBonus, type BonusOutcome } from "./bonus.ts";

export const LLM_PROVIDERS = {
  openai: { env: "OPENAI_API_KEY", label: "OpenAI" },
  anthropic: { env: "ANTHROPIC_API_KEY", label: "Anthropic" },
  openrouter: { env: "OPENROUTER_API_KEY", label: "OpenRouter" },
  google: { env: "GEMINI_API_KEY", label: "Google Gemini" },
  groq: { env: "GROQ_API_KEY", label: "Groq" },
} as const;
export type LlmProvider = keyof typeof LLM_PROVIDERS;

export type Validation = "valid" | "invalid" | "unreachable";

/**
 * Checks a key with a free, read-only call (model list / key info). No inference, no cost to the user.
 * The key is sent only in headers, never in a URL.
 */
export async function validateKey(provider: LlmProvider, key: string, fetchImpl: typeof fetch = fetch): Promise<Validation> {
  const req: Record<LlmProvider, [string, Record<string, string>]> = {
    openai: ["https://api.openai.com/v1/models", { Authorization: `Bearer ${key}` }],
    anthropic: ["https://api.anthropic.com/v1/models", { "x-api-key": key, "anthropic-version": "2023-06-01" }],
    openrouter: ["https://openrouter.ai/api/v1/key", { Authorization: `Bearer ${key}` }],
    google: ["https://generativelanguage.googleapis.com/v1beta/models", { "x-goog-api-key": key }],
    groq: ["https://api.groq.com/openai/v1/models", { Authorization: `Bearer ${key}` }],
  };
  const [url, headers] = req[provider];
  try {
    const res = await fetchImpl(url, { headers, signal: AbortSignal.timeout(10_000) });
    if (res.ok) return "valid";
    if (res.status === 401 || res.status === 403 || res.status === 400) return "invalid";
    return "unreachable";
  } catch {
    return "unreachable";
  }
}

export function keyFingerprint(ctx: Ctx, provider: string, key: string): string {
  return hmacHex(ctx.cfg.KEY_HASH_PEPPER, `${provider}:${key.trim()}`);
}

export type ConnectResult = {
  id?: string;
  status: Validation;
  last4: string;
  bonus?: BonusOutcome;
};

export async function connectKey(
  ctx: Ctx,
  wallet: string,
  provider: LlmProvider,
  rawKey: string,
  validator: typeof validateKey = validateKey,
): Promise<ConnectResult> {
  const key = rawKey.trim();
  const last4 = key.slice(-4);
  if (key.length < 16 || key.length > 512) return { status: "invalid", last4 };

  const status = await validator(provider, key);
  if (status !== "valid") return { status, last4 };

  const hash = keyFingerprint(ctx, provider, key);
  const existing = await ctx.db.one<{ id: string }>(
    "SELECT id FROM api_keys WHERE wallet = $1 AND key_hash = $2 AND status <> 'deleted'",
    [wallet, hash],
  );
  let id = existing?.id;
  if (id) {
    await ctx.db.query("UPDATE api_keys SET status = 'valid', validated_at = now() WHERE id = $1", [id]);
  } else {
    id = randomUUID();
    await ctx.db.query(
      `INSERT INTO api_keys (id, wallet, provider, key_hash, ciphertext, last4, status, validated_at)
       VALUES ($1,$2,$3,$4,$5,$6,'valid',now())`,
      [id, wallet, provider, hash, ctx.box.encrypt(key), last4],
    );
  }
  const bonus = await claimKeyBonus(ctx, wallet, hash);
  return { id, status, last4, bonus };
}

export async function deleteKey(ctx: Ctx, wallet: string, id: string): Promise<boolean> {
  const rows = await ctx.db.query(
    "UPDATE api_keys SET ciphertext = NULL, status = 'deleted' WHERE id = $1 AND wallet = $2 AND status <> 'deleted' RETURNING id",
    [id, wallet],
  );
  return rows.length > 0;
}

/** Decrypted env vars for the user's own job. Only called when building that user's container. */
export async function keyEnvFor(ctx: Ctx, wallet: string, keyId: string): Promise<Record<string, string>> {
  const k = await ctx.db.one<{ provider: LlmProvider; ciphertext: string | null; status: string }>(
    "SELECT provider, ciphertext, status FROM api_keys WHERE id = $1 AND wallet = $2",
    [keyId, wallet],
  );
  if (!k || !k.ciphertext || k.status !== "valid") return {};
  return { [LLM_PROVIDERS[k.provider].env]: ctx.box.decrypt(k.ciphertext) };
}

/** Daily re-check: revoked keys are marked invalid and the owner is told. */
export async function revalidateKeys(ctx: Ctx, validator: typeof validateKey = validateKey) {
  const keys = await ctx.db.query<{ id: string; wallet: string; provider: LlmProvider; ciphertext: string }>(
    "SELECT id, wallet, provider, ciphertext FROM api_keys WHERE status = 'valid' AND ciphertext IS NOT NULL AND validated_at < now() - interval '1 day' LIMIT 200",
  );
  for (const k of keys) {
    const st = await validator(k.provider, ctx.box.decrypt(k.ciphertext));
    if (st === "valid") await ctx.db.query("UPDATE api_keys SET validated_at = now() WHERE id = $1", [k.id]);
    else if (st === "invalid") {
      await ctx.db.query("UPDATE api_keys SET status = 'invalid' WHERE id = $1", [k.id]);
      await ctx.db.query("INSERT INTO notifications (wallet, kind, message) VALUES ($1,'key_invalid',$2)", [
        k.wallet,
        `Your ${LLM_PROVIDERS[k.provider].label} key no longer works. Agents using it will fail LLM calls until you reconnect it.`,
      ]);
    }
  }
}
