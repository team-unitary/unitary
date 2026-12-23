import Fastify, { type FastifyReply, type FastifyRequest } from "fastify";
import cors from "@fastify/cors";
import { keccak256, toHex, isAddress, formatUnits } from "viem";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Ctx } from "../context.ts";
import { ABI } from "../chain.ts";
import { randomToken, safeEqual, signSession, verifySession } from "../crypto.ts";
import { connectKey, deleteKey, LLM_PROVIDERS, type LlmProvider } from "../services/byok.ts";
import { requestStop } from "../services/jobs.ts";
import { enrollNode, heartbeat, nodeFromToken, pullAssignments, reportAssignment, reportBenchmark } from "../services/nodes.ts";
import { COMMUNITY_GPUS, syncListings } from "../services/listings.ts";
import { providerFunding } from "../services/treasury.ts";
import { createCliLogins } from "../services/cli-login.ts";
import { AI_LISTING_ID, AiError, aiAccount, aiChat, aiEnabled, aiSyncState, apiKeysDashboard, createAiKey, isApiKey, listAiKeys, listAiModels, renameAiKey, revokeAiKey, walletForAiKey } from "../services/ai.ts";
import { AutomationError, automationRuns, closeProposal, proposalPurchaseQuote, automationsEnabled, automationsOverview, createAutomation, deleteAutomation, listAutomations, runAutomationNow, setAutomationStatus } from "../services/automations.ts";
import { UntrError, untrOverview, untrStats } from "../services/untr.ts";
import { creditHistory } from "../services/ledger.ts";
import { ReferralError, acceptReferral, referralState, referralsEnabled } from "../services/referrals.ts";
import { PayLaterError, payLaterConfigured, payLaterEnabled, payLaterOverview, payLaterState, quoteLine, quoteRepayUntr } from "../services/paylater.ts";
import { quoteUntrPayout, untrPayoutConfigured, untrPayoutOverview, untrPayoutStatus } from "../services/untr-payout.ts";
import { TaskError, claimTask, listTasks, tasksEnabled, tasksOverview } from "../services/tasks.ts";
import { publicJobError, publicNotification } from "../services/public-errors.ts";
import { TemplateError, publicTemplates, resolveTemplate, templateAccess, templateById } from "../services/templates.ts";
import { rpcFailed, assetBalances, faucet, paymentAssets, QuoteError, quoteDeposit } from "../services/payments.ts";

declare module "fastify" {
  interface FastifyRequest {
    wallet?: string;
    nodeId?: string;
    /** Set when the request came in with a Unitary API key instead of the app's session. */
    apiKeyId?: string;
  }
}

class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function parse<T extends z.ZodType>(schema: T, data: unknown): z.infer<T> {
  const r = schema.safeParse(data);
  if (!r.success) throw new HttpError(400, r.error.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; "));
  return r.data;
}

/** Tiny fixed-window rate limiter, per IP + route group. Put a real one (or the CDN's) in front in production. */
function limiter(max: number, windowMs: number) {
  const hits = new Map<string, { n: number; reset: number }>();
  return (key: string) => {
    const now = Date.now();
    const h = hits.get(key);
    if (!h || h.reset < now) {
      hits.set(key, { n: 1, reset: now + windowMs });
      if (hits.size > 50_000) hits.clear();
      return;
    }
    if (++h.n > max) throw new HttpError(429, "too many requests, slow down");
  };
}

const ccFmt = (v: string | bigint | null | undefined) => (v == null ? null : formatUnits(BigInt(String(v).split(".")[0]), 18));
const SESSION_MS = 7 * 24 * 3600_000;

export async function buildServer(ctx: Ctx) {
  const { db, chain, cfg } = ctx;
  const app = Fastify({ logger: false, bodyLimit: 256 * 1024, trustProxy: true });
  await app.register(cors, { origin: cfg.PUBLIC_ORIGIN.split(","), credentials: false });

  const authLimit = limiter(30, 60_000);
  const keyLimit = limiter(10, 60_000);
  const taskLimit = limiter(20, 60_000);
  const pollLimit = limiter(120, 60_000);
  // Browser sign-in for terminal apps. A key that was approved but never collected is revoked when its login expires.
  const cliLogins = createCliLogins({ revoke: (wallet, keyId) => revokeAiKey(ctx, wallet, keyId) });

  app.setErrorHandler((err: Error & { statusCode?: number }, _req, reply) => {
    const status = err instanceof HttpError ? err.status : (err.statusCode ?? 500);
    if (status >= 500) ctx.log("api", "error", { error: err.message });
    reply.status(status).send({ error: status >= 500 ? "internal error" : err.message });
  });

  const requireUser = async (req: FastifyRequest) => {
    const h = req.headers.authorization;
    const p = h?.startsWith("Bearer ") ? verifySession(cfg.SESSION_SECRET, h.slice(7)) : null;
    if (!p) throw new HttpError(401, "sign in with your wallet first");
    req.wallet = p.w;
  };
  const requireNode = async (req: FastifyRequest) => {
    const h = req.headers.authorization;
    const n = h?.startsWith("Bearer utn_") ? await nodeFromToken(ctx, h.slice(7)) : undefined;
    if (!n) throw new HttpError(401, "invalid node token");
    req.nodeId = String(n.node_id);
  };
  const requireAdmin = async (req: FastifyRequest) => {
    const t = String(req.headers["x-admin-token"] ?? "");
    if (!t || !safeEqual(t, cfg.ADMIN_TOKEN)) throw new HttpError(401, "admin only");
  };

  // ------------------------------------------------------------------ public

  app.get("/health", async () => {
    const block = await chain.pub.getBlockNumber();
    return { ok: true, block: block.toString(), chainId: chain.deployment.chainId };
  });

  app.get("/v1/config", async () => {
    // Supplier economics live onchain (PricingConfig.setEconomics); the app shows them instead of hardcoding.
    const [usdgPerCredit, supplierShareBps, ccPayoutBonusBps, usdgHoldPeriod] = await Promise.all([
      chain.read<bigint>("PricingConfig", "usdgPerCredit"),
      chain.read<number>("PricingConfig", "supplierShareBps"),
      chain.read<number>("PricingConfig", "ccPayoutBonusBps"),
      chain.read<bigint>("PricingConfig", "usdgHoldPeriod"),
    ]);
    return {
    chainId: chain.deployment.chainId,
    network: chain.deployment.network,
    chain: {
      id: chain.deployment.chainId,
      name: cfg.CHAIN_NAME,
      rpcUrl: cfg.PUBLIC_RPC_URL ?? cfg.RPC_URL,
      explorer: cfg.EXPLORER_URL,
      swapUrl: cfg.UNISWAP_URL,
    },
    faucet: cfg.FAUCET_ENABLED && !!chain.deployment.payments?.mock,
    communityEnabled: cfg.COMMUNITY_ENABLED,
    communityGpus: COMMUNITY_GPUS.map((g) => ({ name: g.name, vramGb: g.vramGb, usdPerHour: g.usdPerHour })),
    contracts: chain.deployment.contracts,
    usdgPerCredit: usdgPerCredit.toString(),
    economics: { supplierShareBps: Number(supplierShareBps), ccPayoutBonusBps: Number(ccPayoutBonusBps), usdgHoldSeconds: Number(usdgHoldPeriod) },
    creditDecimals: 18,
    usdgDecimals: 6,
    aiModels: aiEnabled(ctx) && listAiModels().length > 0,
    automations: automationsEnabled(ctx),
    untrPayout: untrPayoutConfigured(ctx),
    // Pay later: borrow compute credits against staked UNTR.
    payLater: payLaterEnabled(ctx),
    referrals: referralsEnabled(ctx),
    tasks: tasksEnabled(ctx),
    llmProviders: Object.entries(LLM_PROVIDERS).map(([id, p]) => ({ id, label: p.label })),
    };
  });

  /** One-click templates a GPU rental can start from (pass the id as `template` to POST /v1/specs). */
  app.get("/v1/templates", async () => publicTemplates(cfg.DEFAULT_GPU_IMAGE));

  app.get("/v1/listings", async () => {
    const rows = await db.query<Record<string, string | number | boolean | null>>(
      `SELECT listing_id, source, provider, gpu_name, vram_gb, region, onchain_cc_per_minute, node_id, available
         FROM listings WHERE active = true AND source <> 'ai' AND onchain_cc_per_minute IS NOT NULL ORDER BY onchain_cc_per_minute DESC`,
    );
    return rows.map((r) => {
      const perMin = BigInt(String(r.onchain_cc_per_minute).split(".")[0]);
      return {
        listingId: r.listing_id,
        source: r.source,
        // The upstream cloud is an operator detail: users rent from Unitary.
        provider: r.source === "community" ? "community" : "unitary",
        gpu: r.gpu_name,
        vramGb: r.vram_gb,
        region: r.region,
        nodeId: String(r.node_id),
        available: r.available,
        ccPerMinute: formatUnits(perMin, 18),
        // integer division leaves dust (e.g. 39.99999999999999996); show a clean number
        ccPerHour: String(Number(Number(formatUnits(perMin * 60n, 18)).toFixed(6))),
      };
    });
  });

  app.post("/v1/quote", async (req) => {
    const b = parse(z.object({ listingId: z.string().regex(/^0x[0-9a-fA-F]{64}$/), minutes: z.number().int().min(1).max(43_200), wallet: z.string().optional() }), req.body);
    const l = await chain.read<{ ccPerMinute: bigint; active: boolean }>("PricingConfig", "getListing", [b.listingId]);
    if (!l.active) throw new HttpError(404, "listing not active");
    const cost = l.ccPerMinute * BigInt(b.minutes);
    let fromBonus = 0n;
    if (b.wallet && isAddress(b.wallet)) {
      const avail = await chain.read<bigint>("BonusLedger", "available", [b.wallet]);
      fromBonus = avail < cost ? avail : cost;
    }
    return { cost: formatUnits(cost, 18), costWei: cost.toString(), fromBonus: formatUnits(fromBonus, 18), fromCredits: formatUnits(cost - fromBonus, 18) };
  });

  app.get("/v1/stats", async () => {
    const s = await db.one<Record<string, string>>(
      `SELECT COUNT(*)::text AS jobs, COALESCE(SUM(settled_minutes),0)::text AS minutes,
              COUNT(*) FILTER (WHERE status = 'running')::text AS running
         FROM jobs WHERE provider IS DISTINCT FROM 'ai'`,
    );
    const n = await db.one<{ nodes: string }>("SELECT COUNT(*)::text AS nodes FROM nodes WHERE onchain_status = 2");
    // UNTR burned comes from the vault itself, so the number on the website is the onchain one.
    const untr = await untrStats(ctx).catch(() => undefined);
    return { jobs: Number(s?.jobs ?? 0), verifiedMinutes: Number(s?.minutes ?? 0), runningJobs: Number(s?.running ?? 0), activeCommunityNodes: Number(n?.nodes ?? 0), ...(untr ?? {}) };
  });

  app.get("/v1/receipts", async (req) => {
    const q = parse(z.object({ limit: z.coerce.number().int().min(1).max(100).default(20) }), req.query);
    const rows = await db.query<Record<string, string>>(
      `SELECT j.job_id, j.settled_minutes, j.cc_burned, j.bonus_used, j.closed_tx, j.closed_at, l.gpu_name, l.source
         FROM jobs j LEFT JOIN listings l ON l.listing_id = j.listing_id
        WHERE j.status = 'closed' ORDER BY j.closed_at DESC NULLS LAST LIMIT $1`,
      [q.limit],
    );
    return rows.map((r) => ({
      jobId: String(r.job_id),
      gpu: r.gpu_name,
      source: r.source,
      minutes: r.settled_minutes,
      ccBurned: ccFmt(r.cc_burned),
      bonusUsed: ccFmt(r.bonus_used),
      tx: r.closed_tx,
      closedAt: r.closed_at,
    }));
  });

  // Who is renting: GPU rentals that are live now, then the ones that ended most recently. Everything here is already
  // public onchain (JobOpened carries the wallet and the listing), so no access details or specs are included.
  app.get("/v1/rentals", async (req) => {
    const q = parse(z.object({ limit: z.coerce.number().int().min(1).max(50).default(12) }), req.query);
    const rows = await db.query<Record<string, string | number | null>>(
      `SELECT j.job_id, j.wallet, j.status, j.used_minutes, j.opened_at, j.running_since, j.closed_at, j.opened_tx,
              l.gpu_name, l.vram_gb, l.source
         FROM jobs j LEFT JOIN listings l ON l.listing_id = j.listing_id
        WHERE j.provider IS DISTINCT FROM 'ai' AND l.source IS DISTINCT FROM 'ai'
          AND (j.status IN ('opened', 'provisioning', 'running', 'stopping') OR (j.status = 'closed' AND j.used_minutes > 0))
        ORDER BY (j.status <> 'closed') DESC, COALESCE(j.closed_at, j.opened_at) DESC LIMIT $1`,
      [q.limit],
    );
    return rows.map((r) => ({
      jobId: String(r.job_id),
      wallet: r.wallet,
      gpu: r.gpu_name,
      vramGb: r.vram_gb,
      source: r.source,
      status: r.status === "closed" ? "ended" : r.status === "running" || r.status === "stopping" ? "running" : "starting",
      minutes: Number(r.used_minutes ?? 0),
      since: r.running_since ?? r.opened_at,
      endedAt: r.closed_at,
      tx: r.opened_tx,
    }));
  });

  // ------------------------------------------------------------------ auth (sign-in with wallet)

  app.post("/v1/auth/nonce", async (req) => {
    authLimit(`nonce:${req.ip}`);
    const b = parse(z.object({ address: z.string().refine(isAddress, "invalid address") }), req.body);
    const nonce = randomToken(16);
    const message = [
      `${new URL(cfg.PUBLIC_ORIGIN.split(",")[0]).host} wants you to sign in to Unitary with your wallet.`,
      "",
      `Wallet: ${b.address}`,
      `Chain ID: ${chain.deployment.chainId}`,
      `Nonce: ${nonce}`,
      `Issued At: ${new Date().toISOString()}`,
    ].join("\n");
    await db.query("INSERT INTO auth_nonces (nonce, wallet, message, expires_at) VALUES ($1,$2,$3, now() + interval '10 minutes')", [
      nonce,
      b.address.toLowerCase(),
      message,
    ]);
    return { nonce, message };
  });

  app.post("/v1/auth/verify", async (req) => {
    authLimit(`verify:${req.ip}`);
    const b = parse(z.object({ nonce: z.string(), signature: z.string().regex(/^0x[0-9a-fA-F]+$/) }), req.body);
    const n = await db.one<{ wallet: string; message: string }>(
      "DELETE FROM auth_nonces WHERE nonce = $1 AND expires_at > now() RETURNING wallet, message",
      [b.nonce],
    );
    if (!n) throw new HttpError(401, "nonce expired, request a new one");
    // publicClient.verifyMessage also supports smart-contract wallets (ERC-1271 / ERC-6492).
    const ok = await chain.pub.verifyMessage({ address: n.wallet as `0x${string}`, message: n.message, signature: b.signature as `0x${string}` });
    if (!ok) throw new HttpError(401, "signature does not match wallet");
    return { token: signSession(cfg.SESSION_SECRET, { w: n.wallet, exp: Date.now() + SESSION_MS }), wallet: n.wallet, expiresInMs: SESSION_MS };
  });

  // ------------------------------------------------------------------ user

  app.get("/v1/me", { preHandler: requireUser }, async (req) => {
    const w = req.wallet as `0x${string}`;
    const [cc, bonusAvail, bonusLocked, allowance] = await Promise.all([
      chain.read<bigint>("ComputeCredit", "balanceOf", [w]),
      chain.read<bigint>("BonusLedger", "available", [w]),
      chain.read<bigint>("BonusLedger", "locked", [w]),
      chain.read<bigint>("ComputeCredit", "allowance", [w, chain.addr("JobEscrow")]),
    ]);
    const unread = await db.one<{ n: string }>("SELECT COUNT(*)::text AS n FROM notifications WHERE wallet = $1 AND read = false", [req.wallet]);
    return {
      wallet: req.wallet,
      credits: formatUnits(cc, 18),
      bonusAvailable: formatUnits(bonusAvail, 18),
      bonusLocked: formatUnits(bonusLocked, 18),
      escrowAllowance: formatUnits(allowance, 18),
      unreadNotifications: Number(unread?.n ?? 0),
    };
  });

  app.get("/v1/notifications", { preHandler: requireUser }, async (req) => {
    const rows = await db.query("SELECT id, kind, message, job_id, read, created_at FROM notifications WHERE wallet = $1 ORDER BY id DESC LIMIT 50", [req.wallet]);
    await db.query("UPDATE notifications SET read = true WHERE wallet = $1 AND read = false", [req.wallet]);
    return rows.map((n) => ({ ...n, message: publicNotification(String((n as { message: unknown }).message)) }));
  });

  /** Register a job spec before opening the job onchain. Pass the returned specRef to JobEscrow.openJob. */
  app.post("/v1/specs", { preHandler: requireUser }, async (req) => {
    const b = parse(
      z.object({
        kind: z.enum(["gpu", "agent", "ai"]),
        listingId: z.string().regex(/^0x[0-9a-fA-F]{64}$/),
        image: z.string().min(3).max(300).regex(/^[\w./:@-]+$/, "invalid image name").optional(),
        template: z.string().max(64).optional(),
        templateParams: z.object({ model: z.string().max(200).optional(), hfToken: z.string().max(200).optional() }).optional(),
        env: z.record(z.string().regex(/^[A-Z_][A-Z0-9_]{0,63}$/), z.string().max(4096)).optional(),
        byokKeyId: z.string().uuid().optional(),
        sshPublicKey: z.string().max(2000).regex(/^(ssh-ed25519|ssh-rsa|ecdsa-sha2-nistp256) /, "invalid ssh public key").optional(),
        ports: z.array(z.string().regex(/^\d{2,5}\/(tcp|http)$/)).max(8).optional(),
        autoRenew: z.boolean().optional(),
      }),
      req.body,
    );
    if ((b.kind === "ai") !== (b.listingId.toLowerCase() === AI_LISTING_ID)) throw new HttpError(400, "kind \"ai\" goes with the AI models listing, and only with it");
    if (b.byokKeyId) {
      const k = await db.one("SELECT id FROM api_keys WHERE id = $1 AND wallet = $2 AND status = 'valid'", [b.byokKeyId, req.wallet]);
      if (!k) throw new HttpError(400, "API key not found or not valid");
    }
    // A one-click template fills in the image, the ports and its own secrets; the renter's env is kept alongside.
    let image = b.image ?? null;
    let ports = b.ports;
    let env = b.env;
    if (b.template) {
      const tpl = templateById(b.template);
      if (!tpl) throw new HttpError(400, "unknown template");
      if (b.kind !== "gpu") throw new HttpError(400, "templates are for GPU machines");
      if (b.image || b.ports) throw new HttpError(400, "a template sets the image and ports itself: leave them out");
      const listing = await db.one<{ source: string; gpu_name: string | null; vram_gb: number | null }>("SELECT source, gpu_name, vram_gb FROM listings WHERE listing_id = $1", [
        b.listingId.toLowerCase(),
      ]);
      if (!listing) throw new HttpError(404, "listing not found");
      try {
        const r = resolveTemplate(tpl, listing, b.templateParams);
        image = r.image;
        ports = r.ports;
        env = { ...b.env, ...r.env };
      } catch (e) {
        if (e instanceof TemplateError) throw new HttpError(400, e.message);
        throw e;
      }
    } else if (b.templateParams) {
      throw new HttpError(400, "templateParams needs a template");
    }
    const specRef = keccak256(toHex(`${req.wallet}:${randomUUID()}`));
    await db.query(
      `INSERT INTO job_specs (spec_ref, wallet, kind, listing_id, image, template, env_ciphertext, byok_key_id, ssh_public_key, ports, auto_renew)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [
        specRef,
        req.wallet,
        b.kind,
        b.listingId.toLowerCase(),
        image,
        b.template ?? null,
        env ? ctx.box.encrypt(JSON.stringify(env)) : null,
        b.byokKeyId ?? null,
        b.sshPublicKey ?? null,
        ports ? JSON.stringify(ports) : null,
        b.autoRenew ?? false,
      ],
    );
    return { specRef, escrow: chain.addr("JobEscrow") };
  });

  const jobView = (r: Record<string, unknown>) => ({
    jobId: String(r.job_id),
    status: r.status,
    listingId: r.listing_id,
    gpu: r.gpu_name ?? null,
    kind: r.provider === "ai" || r.listing_id === AI_LISTING_ID ? "ai" : (r.kind ?? "gpu"),
    maxMinutes: r.max_minutes,
    usedMinutes: r.used_minutes,
    settledMinutes: r.settled_minutes,
    ccPerHour: ccFmt((BigInt(String(r.rate_cc_per_minute).split(".")[0]) * 60n).toString()),
    autoRenew: Boolean(r.auto_renew),
    /** Rented by the owner's agent from the spending limit: more time goes through AgentVault. */
    viaAgent: Boolean(r.via_agent),
    /** Rented on pay later against a UNTR deposit: more time and the forced exit go through PayLater. */
    viaPayLater: Boolean(r.via_paylater),
    template: templateById(r.template as string | null)?.id ?? null,
    stopRequested: r.stop_requested,
    lastError: publicJobError(r.last_error, r.status),
    ccBurned: ccFmt(r.cc_burned as string),
    bonusUsed: ccFmt(r.bonus_used as string),
    ccRefunded: ccFmt(r.cc_refunded as string),
    openedTx: r.opened_tx,
    closedTx: r.closed_tx ?? null,
    openedAt: r.opened_at,
    closedAt: r.closed_at ?? null,
  });
  const JOB_SELECT = `SELECT j.*, l.gpu_name, s.kind, s.auto_renew, s.template FROM jobs j
    LEFT JOIN listings l ON l.listing_id = j.listing_id
    LEFT JOIN job_specs s ON s.spec_ref = j.spec_ref AND s.wallet = j.wallet`;

  app.get("/v1/jobs", { preHandler: requireUser }, async (req) =>
    (await db.query(`${JOB_SELECT} WHERE j.wallet = $1 ORDER BY j.job_id DESC LIMIT 100`, [req.wallet])).map(jobView),
  );

  app.get("/v1/jobs/:id", { preHandler: requireUser }, async (req) => {
    const { id } = parse(z.object({ id: z.string().regex(/^\d+$/) }), req.params);
    const r = await db.one(`${JOB_SELECT} WHERE j.job_id = $1 AND j.wallet = $2`, [id, req.wallet]);
    if (!r) throw new HttpError(404, "job not found");
    return jobView(r);
  });

  app.get("/v1/jobs/:id/access", { preHandler: requireUser }, async (req) => {
    const { id } = parse(z.object({ id: z.string().regex(/^\d+$/) }), req.params);
    const r = await db.one<{ status: string; access_json: string | null; template: string | null; env_ciphertext: string | null }>(
      `SELECT j.status, j.access_json, s.template, s.env_ciphertext FROM jobs j
         LEFT JOIN job_specs s ON s.spec_ref = j.spec_ref AND s.wallet = j.wallet WHERE j.job_id = $1 AND j.wallet = $2`,
      [id, req.wallet],
    );
    if (!r) throw new HttpError(404, "job not found");
    if (r.status !== "running") throw new HttpError(409, `job is ${r.status}`);
    const access = r.access_json ? JSON.parse(r.access_json) : {};
    // A template job also gets its ready-made links and the secrets generated for it (owner only).
    const template = templateById(r.template) ? templateAccess(r.template, r.env_ciphertext ? JSON.parse(ctx.box.decrypt(r.env_ciphertext)) : {}, access) : undefined;
    // Some providers report the host's SSH address even when the template's image takes no key: nobody could log in.
    if (template && !templateById(r.template)!.ssh) delete access.ssh;
    return template ? { ...access, template } : access;
  });

  app.post("/v1/jobs/:id/stop", { preHandler: requireUser }, async (req) => {
    const { id } = parse(z.object({ id: z.string().regex(/^\d+$/) }), req.params);
    if (!(await requestStop(ctx, req.wallet!, id))) throw new HttpError(409, "job is not running");
    return { ok: true, note: "Stopping. Unused credits are refunded when the receipt is written." };
  });

  app.post("/v1/jobs/:id/auto-renew", { preHandler: requireUser }, async (req) => {
    const { id } = parse(z.object({ id: z.string().regex(/^\d+$/) }), req.params);
    const { enabled } = parse(z.object({ enabled: z.boolean() }), req.body);
    const rows = await db.query(
      `UPDATE job_specs SET auto_renew = $3 WHERE wallet = $2 AND spec_ref = (SELECT spec_ref FROM jobs WHERE job_id = $1 AND wallet = $2) RETURNING spec_ref`,
      [id, req.wallet, enabled],
    );
    if (!rows.length) throw new HttpError(404, "job not found (jobs opened without a spec cannot auto-renew)");
    return { ok: true, autoRenew: enabled };
  });

  // ------------------------------------------------------------------ deposits (USDG, ETH, stock tokens)

  app.get("/v1/payments/assets", async (req) => {
    const q = parse(z.object({ wallet: z.string().refine(isAddress).optional() }), req.query);
    if (q.wallet) return assetBalances(ctx, q.wallet as `0x${string}`);
    return paymentAssets(ctx).map(({ symbol, name, address, decimals, kind }) => ({ symbol, name, address, decimals, kind }));
  });

  /** Review step: live executable price, credits, guaranteed minimum, what it buys, and the tx to sign. */
  app.post("/v1/payments/quote", async (req) => {
    const b = parse(
      z.object({ token: z.string().min(2).max(64), amount: z.string().max(40), recipient: z.string().refine(isAddress, "invalid recipient") }),
      req.body,
    );
    for (let attempt = 0; ; attempt++) {
      try {
        return await quoteDeposit(ctx, b.token, b.amount, b.recipient as `0x${string}`);
      } catch (e) {
        if (e instanceof QuoteError) throw new HttpError(400, e.message);
        if (!rpcFailed(e)) throw e;
        if (attempt < 1) continue;
        ctx.log("api", "quote failed: chain node not answering", { error: (e as Error).message.slice(0, 200) });
        throw new HttpError(429, "The chain is busy right now. Try again in a few seconds.");
      }
    }
  });

  app.post("/v1/faucet", { preHandler: requireUser }, async (req) => {
    keyLimit(`faucet:${req.ip}`);
    try {
      return await faucet(ctx, req.wallet as `0x${string}`);
    } catch (e) {
      if (e instanceof QuoteError) throw new HttpError(400, e.message);
      throw e;
    }
  });

  // ------------------------------------------------------------------ LLM API keys (BYOK)

  app.get("/v1/keys", { preHandler: requireUser }, async (req) =>
    db.query("SELECT id, provider, last4, status, validated_at, created_at FROM api_keys WHERE wallet = $1 AND status <> 'deleted' ORDER BY created_at DESC", [
      req.wallet,
    ]),
  );

  app.post("/v1/keys", { preHandler: requireUser }, async (req, reply: FastifyReply) => {
    keyLimit(`keys:${req.wallet}`);
    const b = parse(z.object({ provider: z.enum(Object.keys(LLM_PROVIDERS) as [LlmProvider, ...LlmProvider[]]), key: z.string().min(16).max(512) }), req.body);
    const r = await connectKey(ctx, req.wallet!, b.provider, b.key);
    if (r.status === "invalid") return reply.status(422).send({ error: "That key was rejected by the provider.", last4: r.last4 });
    if (r.status === "unreachable") return reply.status(503).send({ error: "Could not reach the provider to check the key. Try again shortly." });
    return r;
  });

  app.delete("/v1/keys/:id", { preHandler: requireUser }, async (req) => {
    const { id } = parse(z.object({ id: z.string().uuid() }), req.params);
    if (!(await deleteKey(ctx, req.wallet!, id))) throw new HttpError(404, "key not found");
    return { ok: true };
  });

  // ------------------------------------------------------------------ AI models (OpenAI-compatible, paid from a locked budget)

  const aiLimit = limiter(240, 60_000);
  const aiFail = (reply: FastifyReply, e: unknown) => {
    if (e instanceof AiError) return reply.status(e.status).send({ error: { message: e.message, type: e.status === 402 ? "insufficient_quota" : "invalid_request_error", code: e.code } });
    if (e instanceof HttpError) return reply.status(e.status).send({ error: { message: e.message, type: "invalid_request_error", code: "error" } });
    throw e;
  };
  /** A Unitary API key (uni_..., or an older uk_...) for programs, or the wallet session for the web app. */
  const requireAiUser = async (req: FastifyRequest) => {
    const h = req.headers.authorization;
    const token = h?.startsWith("Bearer ") ? h.slice(7) : "";
    if (isApiKey(token)) {
      const k = await walletForAiKey(ctx, token);
      if (!k) throw new AiError(401, "invalid_api_key", "Invalid or deleted API key.");
      req.wallet = k.wallet;
      req.apiKeyId = k.id;
      return;
    }
    const p = token ? verifySession(cfg.SESSION_SECRET, token) : null;
    if (!p) throw new AiError(401, "invalid_api_key", "Send your Unitary API key as `Authorization: Bearer uni_...`.");
    req.wallet = p.w;
  };

  /** OpenAI-style model list, with what each model costs in credits per 1M tokens (margin included). */
  app.get("/v1/ai/models", async () => ({
    object: "list",
    // Only when the list is empty: whether AI models are switched on here and why the catalog did not load.
    ...(listAiModels().length ? {} : { status: aiEnabled(ctx) ? { enabled: true, catalog: aiSyncState().error ?? "loading" } : { enabled: false } }),
    data: listAiModels().map((m) => ({
      id: m.id,
      object: "model",
      owned_by: m.provider,
      name: m.name,
      context_window: m.contextWindow,
      max_output_tokens: m.maxOutputTokens,
      cc_per_million_input_tokens: Number(m.inMicro.toFixed(4)),
      cc_per_million_output_tokens: Number(m.outMicro.toFixed(4)),
    })),
  }));

  app.get("/v1/ai/account", { preHandler: requireUser }, async (req) => ({ ...(await aiAccount(ctx, req.wallet!)), keys: await listAiKeys(ctx, req.wallet!) }));

  app.post("/v1/ai/keys", { preHandler: requireUser }, async (req, reply: FastifyReply) => {
    keyLimit(`aikeys:${req.wallet}`);
    const b = parse(z.object({ label: z.string().max(60).optional() }), req.body ?? {});
    try {
      return { ...(await createAiKey(ctx, req.wallet!, b.label)), note: "Shown once. Store it now." };
    } catch (e) {
      if (e instanceof AiError) return reply.status(e.status).send({ error: e.message });
      throw e;
    }
  });

  // Browser sign-in for terminal apps (services/cli-login.ts). The terminal starts a login and polls; the signed-in
  // wallet approves the code in the web app, which makes an API key for the terminal. Only the wallet can approve.
  app.post("/v1/cli/login", async (req) => {
    authLimit(`clilogin:${req.ip}`);
    const b = parse(z.object({ client: z.string().trim().max(40).regex(/^[\w .-]*$/).optional() }), req.body ?? {});
    const started = cliLogins.start(b.client ?? "terminal");
    if (!started) throw new HttpError(503, "too many sign-ins are waiting, try again in a minute");
    const origin = cfg.PUBLIC_ORIGIN.split(",")[0]!.trim().replace(/\/+$/, "");
    return { ...started, url: `${origin}/app?cli=${started.code}` };
  });
  app.post("/v1/cli/login/poll", async (req) => {
    pollLimit(`clipoll:${req.ip}`);
    const b = parse(z.object({ pollToken: z.string().min(20).max(200) }), req.body);
    const r = cliLogins.poll(b.pollToken);
    if (r === "gone") throw new HttpError(410, "this sign-in expired or was already used");
    return r === "pending" ? { status: "pending" } : { status: "approved", ...r };
  });
  app.get("/v1/cli/login/:code", { preHandler: requireUser }, async (req) => {
    authLimit(`cliinfo:${req.wallet}`);
    const { code } = parse(z.object({ code: z.string().max(20) }), req.params);
    const info = cliLogins.info(code);
    if (!info) throw new HttpError(404, "this sign-in code expired or was already used");
    return info;
  });
  app.post("/v1/cli/login/approve", { preHandler: requireUser }, async (req, reply: FastifyReply) => {
    keyLimit(`cliapprove:${req.wallet}`);
    const b = parse(z.object({ code: z.string().max(20) }), req.body);
    try {
      const ok = await cliLogins.approve(b.code, req.wallet!, () => createAiKey(ctx, req.wallet!, `Terminal sign-in ${new Date().toISOString().slice(0, 10)}`));
      if (!ok) throw new HttpError(404, "this sign-in code expired or was already used");
      return { ok: true };
    } catch (e) {
      if (e instanceof AiError) return reply.status(e.status).send({ error: e.message });
      throw e;
    }
  });

  // The API keys dashboard. Same keys as /v1/ai/keys, with names and usage. Only the signed-in wallet manages keys:
  // a key cannot create, rename or delete keys.
  app.get("/v1/api-keys", { preHandler: requireUser }, async (req) => apiKeysDashboard(ctx, req.wallet!));
  app.post("/v1/api-keys", { preHandler: requireUser }, async (req, reply: FastifyReply) => {
    keyLimit(`aikeys:${req.wallet}`);
    const b = parse(z.object({ name: z.string().trim().max(60).optional() }), req.body ?? {});
    try {
      const k = await createAiKey(ctx, req.wallet!, b.name);
      return { id: k.id, key: k.key, prefix: k.prefix, last4: k.last4, name: k.label, note: "Shown once. Store it now." };
    } catch (e) {
      if (e instanceof AiError) return reply.status(e.status).send({ error: e.message });
      throw e;
    }
  });
  app.post("/v1/api-keys/:id", { preHandler: requireUser }, async (req) => {
    const { id } = parse(z.object({ id: z.string().uuid() }), req.params);
    const b = parse(z.object({ name: z.string().trim().max(60) }), req.body);
    if (!(await renameAiKey(ctx, req.wallet!, id, b.name))) throw new HttpError(404, "key not found");
    return { ok: true };
  });
  app.delete("/v1/api-keys/:id", { preHandler: requireUser }, async (req) => {
    const { id } = parse(z.object({ id: z.string().uuid() }), req.params);
    if (!(await revokeAiKey(ctx, req.wallet!, id))) throw new HttpError(404, "key not found");
    return { ok: true };
  });

  app.delete("/v1/ai/keys/:id", { preHandler: requireUser }, async (req) => {
    const { id } = parse(z.object({ id: z.string().uuid() }), req.params);
    if (!(await revokeAiKey(ctx, req.wallet!, id))) throw new HttpError(404, "key not found");
    return { ok: true };
  });

  app.post("/v1/ai/chat/completions", { bodyLimit: 8 * 1024 * 1024 }, async (req, reply: FastifyReply) => {
    try {
      await requireAiUser(req);
      aiLimit(`ai:${req.wallet}`);
      return await aiChat(ctx, req.wallet!, req.body as Record<string, unknown>, reply, req.apiKeyId);
    } catch (e) {
      return aiFail(reply, e);
    }
  });

  // ------------------------------------------------------------------ agent automation (one prompt -> scheduled agent runs)

  const autoLimit = limiter(20, 60_000);
  const auto = async <T>(fn: () => Promise<T>): Promise<T> => {
    try {
      return await fn();
    } catch (e) {
      if (e instanceof AutomationError) throw new HttpError(e.status, e.message);
      throw e;
    }
  };
  const autoId = (req: FastifyRequest) => parse(z.object({ id: z.string().uuid() }), req.params).id;

  app.get("/v1/automations", { preHandler: requireUser }, async (req) => listAutomations(ctx, req.wallet!));

  /** The whole setup is this one call: the agent reads the prompt and decides the name, the schedule and its own instructions. */
  app.post("/v1/automations", { preHandler: requireUser }, async (req) => {
    autoLimit(`auto:${req.wallet}`);
    const b = parse(z.object({ prompt: z.string().trim().min(8, "say a little more about what you want done").max(2000), timezone: z.string().max(64).optional(), model: z.string().max(80).optional() }), req.body);
    return auto(() => createAutomation(ctx, req.wallet!, b));
  });

  app.get("/v1/automations/:id/runs", { preHandler: requireUser }, async (req) => auto(() => automationRuns(ctx, req.wallet!, autoId(req))));

  app.post("/v1/automations/:id/run", { preHandler: requireUser }, async (req) => {
    autoLimit(`auto:${req.wallet}`);
    return auto(() => runAutomationNow(ctx, req.wallet!, autoId(req)));
  });

  app.post("/v1/automations/:id/status", { preHandler: requireUser }, async (req) => {
    const { status } = parse(z.object({ status: z.enum(["active", "paused"]) }), req.body);
    return auto(() => setAutomationStatus(ctx, req.wallet!, autoId(req), status));
  });

  /** A rental or extension the agent prepared: the app calls this after the wallet signed it, or when the owner says no. */
  app.post("/v1/automations/proposals/:id", { preHandler: requireUser }, async (req) => {
    const b = parse(z.object({ status: z.enum(["signed", "dismissed"]), jobId: z.string().regex(/^\d+$/).optional() }), req.body);
    if (!(await closeProposal(ctx, req.wallet!, autoId(req), b.status, b.jobId))) throw new HttpError(404, "request not found, or it is already closed");
    return { ok: true };
  });

  /** A purchase of credits the agent prepared, priced now: the transaction for the owner's wallet to sign. */
  app.post("/v1/automations/proposals/:id/quote", { preHandler: requireUser }, async (req) => auto(() => proposalPurchaseQuote(ctx, req.wallet!, autoId(req))));

  app.delete("/v1/automations/:id", { preHandler: requireUser }, async (req) => {
    if (!(await deleteAutomation(ctx, req.wallet!, autoId(req)))) throw new HttpError(404, "automation not found");
    return { ok: true };
  });

  // ------------------------------------------------------------------ suppliers

  app.post("/v1/nodes/enroll", { preHandler: requireUser }, async (req) => {
    const b = parse(z.object({ nodeId: z.string().regex(/^\d+$/) }), req.body);
    const r = await enrollNode(ctx, req.wallet!, b.nodeId);
    if ("error" in r) throw new HttpError(403, r.error);
    return { nodeToken: r.token, note: "Shown once. Put it in the node agent's config." };
  });

  app.get("/v1/nodes", { preHandler: requireUser }, async (req) => {
    const nodes = await db.query(
      "SELECT node_id, gpu_model, vram_gb, onchain_status, reputation, benchmark_score, spot_failures, last_heartbeat FROM nodes WHERE owner = $1 ORDER BY node_id",
      [req.wallet],
    );
    const w = req.wallet as `0x${string}`;
    const [unclaimed, matured] = await Promise.all([
      chain.read<bigint>("PayoutVault", "unclaimed", [w]),
      chain.read<bigint>("PayoutVault", "maturedOf", [w]),
    ]);
    return { nodes, earnings: { unclaimedCC: formatUnits(unclaimed, 18), claimableAsUsdgCC: formatUnits(matured, 18), untr: await untrPayoutStatus(ctx, w) } };
  });

  // Credit history of the signed-in wallet: every credit added, locked, refunded, sent or received.
  app.get("/v1/credits/history", { preHandler: requireUser }, async (req) => creditHistory(ctx, req.wallet!));

  // Referrals: a wallet's link and who came through it; a new wallet records its referrer once.
  app.get("/v1/referrals", { preHandler: requireUser }, async (req) => referralState(ctx, req.wallet!));
  app.post("/v1/referrals/accept", { preHandler: requireUser }, async (req) => {
    const b = parse(z.object({ ref: z.string().regex(/^0x[0-9a-fA-F]{40}$/) }), req.body);
    try {
      return await acceptReferral(ctx, req.wallet!, b.ref);
    } catch (e) {
      if (e instanceof ReferralError) throw new HttpError(400, e.message);
      throw e;
    }
  });

  // Pay later: deposit UNTR, rent against it, pay what was used in USDG or UNTR.
  const payLater = async <T>(run: () => Promise<T>): Promise<T> => {
    if (!payLaterConfigured(ctx)) throw new HttpError(404, "Pay later is not available on this network.");
    try {
      return await run();
    } catch (e) {
      if (e instanceof PayLaterError) throw new HttpError(400, e.message);
      if (rpcFailed(e)) throw new HttpError(503, "The chain is busy. Try again in a moment.");
      throw e;
    }
  };
  app.get("/v1/paylater", { preHandler: requireUser }, async (req) => payLater(() => payLaterState(ctx, req.wallet as `0x${string}`)));
  app.post("/v1/paylater/line", { preHandler: requireUser }, async (req) => {
    const b = parse(z.object({ credits: z.number().int().min(1).max(10_000_000) }), req.body);
    return payLater(() => quoteLine(ctx, req.wallet as `0x${string}`, b.credits));
  });
  app.post("/v1/paylater/repay-untr-quote", { preHandler: requireUser }, async (req) => {
    const b = parse(z.object({ fromStake: z.boolean().default(false) }), req.body ?? {});
    return payLater(() => quoteRepayUntr(ctx, req.wallet as `0x${string}`, b.fromStake));
  });

  // Earnings paid in UNTR: a signed quote to turn USDG the supplier claimed into UNTR (UntrPayout.convert).
  app.post("/v1/payouts/untr/quote", { preHandler: requireUser }, async (req) => {
    const { usdg } = parse(z.object({ usdg: z.string().max(24) }), req.body);
    try {
      return await quoteUntrPayout(ctx, req.wallet as `0x${string}`, usdg);
    } catch (e) {
      if (e instanceof UntrError) throw new HttpError(400, e.message);
      if (rpcFailed(e)) throw new HttpError(503, "The chain is busy. Try again in a moment.");
      throw e;
    }
  });

  // Tasks: what the signed-in wallet can do for a USDG reward, and how far it is.
  app.get("/v1/tasks", { preHandler: requireUser }, async (req) => {
    try {
      return await listTasks(ctx, req.wallet!);
    } catch (e) {
      if (e instanceof TaskError) throw new HttpError(400, e.message);
      throw e;
    }
  });

  // A signed claim for a finished task. The wallet sends it to TaskRewards.claim and receives the USDG.
  app.post("/v1/tasks/:id/claim", { preHandler: requireUser }, async (req) => {
    taskLimit(`${req.ip}:${req.wallet}`);
    const { id } = parse(z.object({ id: z.string().max(40) }), req.params);
    try {
      return await claimTask(ctx, req.wallet as `0x${string}`, id);
    } catch (e) {
      if (e instanceof TaskError) throw new HttpError(400, e.message);
      if (rpcFailed(e)) throw new HttpError(503, "The chain is busy. Try again in a moment.");
      throw e;
    }
  });

  // ------------------------------------------------------------------ node agent

  app.post("/v1/node/heartbeat", { preHandler: requireNode }, async (req) => {
    const b = parse(
      z.object({ gpuModel: z.string().max(80), vramGb: z.number().int().min(0).max(4096), agentVersion: z.string().max(32), publicHost: z.string().max(255).optional() }),
      req.body,
    );
    await heartbeat(ctx, req.nodeId!, b);
    return { ok: true };
  });

  app.post("/v1/node/benchmark", { preHandler: requireNode }, async (req) => {
    const b = parse(
      z.object({ gpuModel: z.string().max(80), vramGb: z.number().int().min(1).max(4096), tflops: z.number().positive().max(10_000), assignmentId: z.string().uuid().optional() }),
      req.body,
    );
    return reportBenchmark(ctx, req.nodeId!, b.assignmentId ?? null, b);
  });

  app.get("/v1/node/assignments", { preHandler: requireNode }, async (req) =>
    (await pullAssignments(ctx, req.nodeId!)).map((a) => ({ ...a, job_id: a.job_id ? String(a.job_id) : null, payload: JSON.parse(a.payload) })),
  );

  app.post("/v1/node/assignments/:id", { preHandler: requireNode }, async (req) => {
    const { id } = parse(z.object({ id: z.string().uuid() }), req.params);
    const b = parse(
      z.object({
        state: z.enum(["running", "done", "failed"]),
        access: z.object({ ssh: z.string().max(300).optional(), urls: z.record(z.string(), z.string().max(500)).optional() }).optional(),
        error: z.string().max(1000).optional(),
      }),
      req.body,
    );
    if (!(await reportAssignment(ctx, req.nodeId!, id, b))) throw new HttpError(404, "assignment not found");
    return { ok: true };
  });

  // ------------------------------------------------------------------ admin

  app.post("/v1/admin/listings/sync", { preHandler: requireAdmin }, async () => syncListings(ctx));

  app.get("/v1/admin/overview", { preHandler: requireAdmin }, async () => {
    const jobs = await db.query("SELECT status, COUNT(*)::int AS n FROM jobs GROUP BY status");
    const stuck = await db.query(
      `SELECT job_id, status, last_error, opened_at FROM jobs
        WHERE (status IN ('opened','provisioning') AND opened_at < now() - interval '20 minutes')
           OR (status = 'stopping' AND closed_at IS NULL) LIMIT 50`,
    );
    // Rentals that never started, newest first, with the provider's own reason. Operators only: users see a generic one.
    const failedStarts = await db.query(
      `SELECT j.job_id, j.provider, l.gpu_name AS gpu, l.region, j.provision_attempts AS attempts, j.start_error, j.last_error, j.opened_at, j.closed_at
         FROM jobs j LEFT JOIN listings l ON l.listing_id = j.listing_id
        WHERE j.status = 'cancelled' AND COALESCE(j.last_error, '') <> 'stopped before start'
        ORDER BY j.job_id DESC LIMIT 20`,
    );
    const burned = await db.one<{ total: string | null }>("SELECT SUM(cc_burned)::text AS total FROM settlements");
    const bonusClaims = await db.query("SELECT status, COUNT(*)::int AS n FROM bonus_claims GROUP BY status");
    const hot = await Promise.all(
      (["settler", "bonusGranter", "oracle", "rateSetter"] as const).map(async (s) => {
        const a = chain.signerAddress(s);
        return { role: s, address: a, eth: formatUnits(await chain.pub.getBalance({ address: a }), 18) };
      }),
    );
    const treasury = chain.deployment.roles?.treasury;
    const treasuryUsdg = treasury
      ? formatUnits((await chain.pub.readContract({ address: chain.addr("USDG"), abi: ABI.ERC20, functionName: "balanceOf", args: [treasury] })) as bigint, 6)
      : null;
    return { jobs, stuck, failedStarts, ccBurnedTotal: ccFmt(burned?.total ?? "0"), bonusClaims, hotWallets: hot, providers: await providerFunding(ctx), treasury, treasuryUsdg, payLater: await payLaterOverview(ctx).catch(() => null), untr: await untrOverview(ctx).catch((e) => ({ error: (e as Error).message.slice(0, 200) })), untrPayout: await untrPayoutOverview(ctx).catch((e) => ({ error: (e as Error).message.slice(0, 200) })), tasks: await tasksOverview(ctx).catch((e) => ({ error: (e as Error).message.slice(0, 200) })), automations: await automationsOverview(ctx).catch((e) => ({ error: (e as Error).message.slice(0, 200) })) };
  });

  app.addHook("onSend", async (_req, reply) => {
    reply.header("Cache-Control", "no-store");
    reply.header("X-Content-Type-Options", "nosniff");
  });

  return app;
}
