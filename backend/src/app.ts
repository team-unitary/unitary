import { loadConfig, type Config } from "./config.ts";
import { kvGet, kvSet, openDb } from "./db.ts";
import { connectChain } from "./chain.ts";
import { SecretBox } from "./crypto.ts";
import { buildProviders, every, makeLogger, type Ctx } from "./context.ts";
import { buildServer } from "./api/server.ts";
import { indexOnce } from "./services/indexer.ts";
import { meterOnce, orchestrateOnce, requestStop } from "./services/jobs.ts";
import { syncListings } from "./services/listings.ts";
import { retryFailedBonuses } from "./services/bonus.ts";
import { retryFailedReferrals } from "./services/referrals.ts";
import { payLaterOnce } from "./services/paylater.ts";
import { revalidateKeys } from "./services/byok.ts";
import { nodeMaintenance } from "./services/nodes.ts";
import { mirrorMainnetPrices } from "./services/payments.ts";
import { ledgerIndexOnce } from "./services/ledger.ts";
import { sampleUntrPrice, untrConfigured, untrEnabled } from "./services/untr.ts";
import { checkProviderFunding } from "./services/treasury.ts";
import { aiAllowed, aiEnabled, ensureAiListing, startAiModelSync } from "./services/ai.ts";
import { automationsTick, recoverAutomations } from "./services/automations.ts";
import { parseRewards, tasksConfigured, tasksEnabled } from "./services/tasks.ts";
import { MAINNET_CHAIN_ID, productionChecks } from "./preflight.ts";

/**
 * The database mirrors one set of contracts. When the backend is pointed at a new deployment (a redeploy), what it
 * remembers about the chain is no longer true: the new PricingConfig has no listings and its events start at a
 * different block. Forget both, so prices are pushed again and indexing starts from the new deployment.
 */
async function adoptDeployment(ctx: Ctx): Promise<void> {
  const { db, chain, log } = ctx;
  const now = chain.addr("JobEscrow").toLowerCase();
  const before = await kvGet(db, "deployment.escrow");
  if (before === now) return;
  const indexed = await kvGet(db, "indexer.cursor");
  if (before || indexed) {
    await db.query("DELETE FROM kv WHERE k = 'indexer.cursor'");
    await db.query("UPDATE listings SET onchain_cc_per_minute = NULL");
    log("app", "new contract deployment: index and listing prices reset", { from: before ?? "unknown", to: now });
  }
  await kvSet(db, "deployment.escrow", now);
}

export type App = { ctx: Ctx; url: string; stop: () => Promise<void> };

/** Boots API + all background workers. `workers: false` runs the API alone (e.g. for horizontal scaling). */
export async function startApp(opts: { cfg?: Config; workers?: boolean } = {}): Promise<App> {
  const cfg = opts.cfg ?? loadConfig();
  const log = makeLogger();
  const db = await openDb(cfg);
  const chain = connectChain(cfg);
  if (chain.deployment.chainId === MAINNET_CHAIN_ID) {
    const { errors, warnings } = productionChecks(cfg, chain.deployment);
    for (const w of warnings) log("preflight", "warning", { warning: w });
    const rpcChain = await chain.pub.getChainId();
    if (rpcChain !== MAINNET_CHAIN_ID) errors.push(`RPC_URL answers for chain ${rpcChain}, not mainnet (${MAINNET_CHAIN_ID})`);
    if (errors.length) throw new Error(`Refusing to start on mainnet:\n${errors.map((e) => `  - ${e}`).join("\n")}`);
  }
  parseRewards(cfg.TASK_REWARDS_USDG); // a typo here must stop the start, not hide a task
  const ctx: Ctx = { cfg, db, chain, box: new SecretBox(cfg.KEY_ENCRYPTION_KEY), providers: buildProviders(cfg, db), log };
  await adoptDeployment(ctx);

  // Listen first: on a fresh database the first index can take minutes, and hosts (Cloudflare Containers)
  // treat a server that doesn't answer /health in time as failed. Workers still start only after it.
  const server = await buildServer(ctx);
  const url = await server.listen({ port: cfg.PORT, host: cfg.HOST });
  log("app", "listening", { url, chainId: chain.deployment.chainId, providers: [...ctx.providers.keys()] });
  if (cfg.FAUCET_ENABLED && !cfg.REAL_PROVIDER_WALLETS.trim() && [...ctx.providers.keys()].some((p) => p !== "mock" && p !== "community")) {
    log("app", "WARNING: the faucet is on and paid providers are open to every wallet: anyone can rent real GPUs with free test tokens. Set REAL_PROVIDER_WALLETS, or do not expose this backend publicly.");
  }

  if (aiEnabled(ctx) && !aiAllowed(ctx, "*") && !cfg.AI_ALLOWED_WALLETS.trim()) {
    log("app", "AI models: the gateway key is set but the faucet is on and AI_ALLOWED_WALLETS is empty, so no wallet may use them. List tester wallets in AI_ALLOWED_WALLETS.");
  }

  if (tasksConfigured(ctx) && !tasksEnabled(ctx)) log("tasks", "TaskRewards is deployed but TASK_SIGNER_PRIVATE_KEY is not set: tasks are off");

  const stops: Array<() => void> = [];
  if (opts.workers !== false) {
    // Catch up with the chain before metering/orchestrating so no worker acts on stale state.
    await indexOnce(ctx).catch((e) => log("indexer", "initial index failed", { error: (e as Error).message }));
    stops.push(every(ctx, "indexer", cfg.INDEXER_INTERVAL_MS, async () => void (await indexOnce(ctx))));
    stops.push(every(ctx, "ledger", cfg.INDEXER_INTERVAL_MS * 3, async () => void (await ledgerIndexOnce(ctx))));
    stops.push(every(ctx, "listings", cfg.LISTING_SYNC_INTERVAL_MS, async () => void (await syncListings(ctx))));
    stops.push(every(ctx, "orchestrator", cfg.ORCHESTRATOR_INTERVAL_MS, () => orchestrateOnce(ctx)));
    stops.push(every(ctx, "meter", cfg.METER_INTERVAL_MS, () => meterOnce(ctx)));
    stops.push(every(ctx, "bonus-retry", 5 * 60_000, () => retryFailedBonuses(ctx)));
    stops.push(every(ctx, "referral-retry", 5 * 60_000, () => retryFailedReferrals(ctx)));
    stops.push(every(ctx, "paylater", cfg.PAYLATER_INTERVAL_MS, () => payLaterOnce(ctx, (wallet, jobId) => requestStop(ctx, wallet, jobId))));
    stops.push(every(ctx, "key-revalidate", 3600_000, () => revalidateKeys(ctx)));
    stops.push(every(ctx, "nodes", 60_000, () => nodeMaintenance(ctx)));
    if (aiEnabled(ctx)) {
      await ensureAiListing(ctx).catch((e) => log("ai", "could not set the AI listing", { error: (e as Error).message }));
      stops.push(startAiModelSync(ctx));
      await recoverAutomations(ctx).catch((e) => log("automations", "recover failed", { error: (e as Error).message }));
      stops.push(every(ctx, "automations", cfg.AUTOMATION_TICK_MS, () => automationsTick(ctx)));
    }
    if (untrConfigured(ctx)) {
      if (!untrEnabled(ctx)) log("untr", "UntrVault is deployed but UNTR_QUOTE_SIGNER_PRIVATE_KEY is not set: UNTR deposits are off");
      stops.push(every(ctx, "untr-price", cfg.UNTR_SAMPLE_INTERVAL_MS, () => sampleUntrPrice(ctx)));
    }
    stops.push(every(ctx, "provider-funding", 10 * 60_000, () => checkProviderFunding(ctx)));
    if (chain.deployment.payments?.mock && cfg.PRICE_MIRROR_RPC_URL) {
      stops.push(every(ctx, "price-mirror", cfg.PRICE_MIRROR_INTERVAL_MS, () => mirrorMainnetPrices(ctx)));
    }
  }


  return {
    ctx,
    url,
    stop: async () => {
      stops.forEach((s) => s());
      await server.close();
      await db.close();
    },
  };
}
