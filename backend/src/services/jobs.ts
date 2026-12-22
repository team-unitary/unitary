import { zeroHash } from "viem";
import { publicJobError } from "./public-errors.ts";
import type { Ctx } from "../context.ts";
import { ProviderError, type LaunchSpec } from "../providers/types.ts";
import { keyEnvFor } from "./byok.ts";
import { aiAllowed, aiFinalUnits, meterAiJob } from "./ai.ts";
import { launchExtras, templateById } from "./templates.ts";

type JobRow = {
  job_id: string;
  wallet: string;
  listing_id: string;
  spec_ref: string;
  node_id: string;
  rate_cc_per_minute: string;
  max_minutes: number;
  used_minutes: number;
  settled_minutes: number;
  status: string;
  provider: string | null;
  instance_id: string | null;
  stop_requested: boolean;
  stop_reason: string | null;
  low_balance_notified: boolean;
  provision_attempts: number;
  running_since: Date | null;
};

const MAX_PROVISION_ATTEMPTS = 3;
const PROVISION_TIMEOUT_MS = 15 * 60_000;

async function notify(ctx: Ctx, wallet: string, kind: string, message: string, jobId?: string) {
  await ctx.db.query("INSERT INTO notifications (wallet, kind, message, job_id) VALUES ($1,$2,$3,$4)", [wallet, kind, message, jobId ?? null]);
}

async function cancelOnchain(ctx: Ctx, j: JobRow, reason: string) {
  try {
    await ctx.chain.write("settler", "JobEscrow", "cancelJob", [BigInt(j.job_id)]);
  } catch (e) {
    ctx.log("orchestrator", "cancel failed", { jobId: j.job_id, error: (e as Error).message });
    return;
  }
  // start_error keeps the first real cause (the provider's own words, saved when the start failed); last_error is
  // overwritten here by the reason for the cancel, which is often a generic one.
  await ctx.db.query("UPDATE jobs SET status = 'cancelled', last_error = $2, start_error = COALESCE(start_error, $2), closed_at = now() WHERE job_id = $1", [j.job_id, reason]);
  // `reason` can be the upstream cloud's own words: it goes to last_error and the log, never to the user.
  await notify(ctx, j.wallet, "job_cancelled", `Job #${j.job_id} could not start. ${publicJobError(reason, "cancelled")}`, j.job_id);
  ctx.log("orchestrator", "job cancelled + refunded", { jobId: j.job_id, reason });
}

/**
 * Delete the job's machine at the provider. Returns false if the provider did not confirm it, so the caller leaves
 * the job as it is and the next tick tries again. A job must never be closed or cancelled while its machine may
 * still exist: the user would be refunded and the provider would keep billing us.
 */
async function stopMachine(ctx: Ctx, j: JobRow): Promise<boolean> {
  try {
    await ctx.providers.get(j.provider!)!.stop(j.instance_id!);
    return true;
  } catch (e) {
    ctx.log("orchestrator", "machine stop failed, will retry", { jobId: j.job_id, provider: j.provider, instanceId: j.instance_id, error: (e as Error).message });
    return false;
  }
}

/** Name of a job's machine at the provider: unique across chains and escrow deployments that share one provider account. */
function machineName(ctx: Ctx, jobId: string | number): string {
  const d = ctx.chain.deployment;
  return `unitary-${d.chainId}-${d.contracts.JobEscrow!.slice(2, 8).toLowerCase()}-job-${jobId}`;
}

/**
 * Delete every machine the provider still holds under this job's name. Used before a job is cancelled after a
 * failed start: a create that answered with an error (or not at all) may still have started a machine.
 * Returns false if the provider could not confirm, so the caller keeps the job and tries again next tick.
 */
async function sweepMachines(ctx: Ctx, provider: string, j: JobRow): Promise<boolean> {
  const adapter = ctx.providers.get(provider)!;
  if (!adapter.findByName) return true;
  try {
    for (const id of await adapter.findByName(machineName(ctx, j.job_id))) {
      await adapter.stop(id);
      ctx.log("orchestrator", "deleted a stray machine", { jobId: j.job_id, provider, instanceId: id });
    }
    return true;
  } catch (e) {
    ctx.log("orchestrator", "stray machine check failed, will retry", { jobId: j.job_id, provider, error: (e as Error).message });
    return false;
  }
}

async function buildLaunch(ctx: Ctx, j: JobRow): Promise<{ provider: string; launch: LaunchSpec } | { error: string }> {
  const listing = await ctx.db.one<{ provider: string; provider_ref: string; region: string; available: boolean; source: string; cc_per_minute: string }>(
    "SELECT provider, provider_ref, region, available, source, cc_per_minute FROM listings WHERE listing_id = $1",
    [j.listing_id],
  );
  if (!listing) return { error: "unknown listing" };
  if (!listing.available) return { error: "no capacity for this GPU right now" };
  if (!ctx.providers.has(listing.provider)) return { error: `provider ${listing.provider} not enabled` };
  if (listing.provider === "ai") {
    if (!aiAllowed(ctx, j.wallet)) return { error: "AI models are limited to approved testers for now" };
  } else if (listing.provider !== "mock" && listing.provider !== "community") {
    const allowed = ctx.cfg.REAL_PROVIDER_WALLETS.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
    if (allowed.length && !allowed.includes(j.wallet.toLowerCase())) return { error: "this GPU is limited to approved testers for now" };
  }

  // Never start a machine we pay real money for at a price below what it costs us. The price a job locks is the
  // onchain listing price, which a leaked rate-setter key (or a bug) could set far too low. Community GPUs are
  // exempt: the supplier is paid a share of the job's own price, so a low price costs the platform nothing.
  if (listing.source === "provider") {
    const ours = BigInt(String(listing.cc_per_minute).split(".")[0]); // provider cost + margin
    const costFloor = (ours * 10_000n * 9n) / (BigInt(10_000 + ctx.cfg.MARGIN_BPS) * 10n); // 90% of provider cost
    const locked = BigInt(String(j.rate_cc_per_minute).split(".")[0]);
    if (locked < costFloor) {
      ctx.log("orchestrator", "ALERT job price below provider cost, not starting", { jobId: j.job_id, listingId: j.listing_id, locked: locked.toString(), costFloor: costFloor.toString() });
      return { error: "this GPU's price is being updated, please try again in a few minutes" };
    }
  }

  const spec =
    j.spec_ref !== zeroHash
      ? await ctx.db.one<{
          kind: "gpu" | "agent" | "ai";
          image: string | null;
          template: string | null;
          env_ciphertext: string | null;
          byok_key_id: string | null;
          ssh_public_key: string | null;
          ports: string | null;
        }>("SELECT kind, image, template, env_ciphertext, byok_key_id, ssh_public_key, ports FROM job_specs WHERE spec_ref = $1 AND wallet = $2", [
          j.spec_ref,
          j.wallet,
        ])
      : undefined;
  if (j.spec_ref !== zeroHash && !spec) return { error: "job spec not found for this wallet" };

  const kind = spec?.kind ?? "gpu";
  const env: Record<string, string> = spec?.env_ciphertext ? JSON.parse(ctx.box.decrypt(spec.env_ciphertext)) : {};
  if (spec?.byok_key_id) Object.assign(env, await keyEnvFor(ctx, j.wallet, spec.byok_key_id));
  // job_id comes back from Postgres as a number; providers reject non-string env values (Shadeform: 400 Bad Request).
  env.UNITARY_JOB_ID = String(j.job_id);
  const template = templateById(spec?.template);

  return {
    provider: listing.provider,
    launch: {
      jobId: String(j.job_id),
      name: machineName(ctx, j.job_id),
      kind,
      image: spec?.image ?? (kind === "agent" ? ctx.cfg.DEFAULT_AGENT_IMAGE : ctx.cfg.DEFAULT_GPU_IMAGE),
      env,
      ports: spec?.ports ? JSON.parse(spec.ports) : kind === "agent" ? ["8080/http"] : ["22/tcp", "8888/http"],
      // A template whose image has no SSH server must not ask the provider to wait for one.
      sshPublicKey: template && !template.ssh ? undefined : (spec?.ssh_public_key ?? undefined),
      ...launchExtras(spec?.template, env),
      providerRef: listing.provider_ref,
      region: listing.region,
      nodeId: j.node_id !== "0" ? j.node_id : undefined,
    },
  };
}

/** Provision new jobs, watch booting ones, and shut down jobs that were asked to stop. */
export async function orchestrateOnce(ctx: Ctx) {
  const { db } = ctx;

  // 1. New jobs -> provision
  for (const j of await db.query<JobRow>("SELECT * FROM jobs WHERE status = 'opened' ORDER BY job_id LIMIT 20")) {
    if (j.stop_requested) {
      await cancelOnchain(ctx, j, "stopped before start");
      continue;
    }
    const plan = await buildLaunch(ctx, j);
    if ("error" in plan) {
      await cancelOnchain(ctx, j, plan.error);
      continue;
    }
    const adapter = ctx.providers.get(plan.provider)!;
    if (j.provision_attempts >= MAX_PROVISION_ATTEMPTS) {
      // Out of attempts, but the last tick could not confirm that no machine was left behind.
      if (await sweepMachines(ctx, plan.provider, j)) await cancelOnchain(ctx, j, "the machine could not be started");
      continue;
    }
    try {
      // An earlier create may have started a machine without us learning its id (lost answer, crash before the
      // row was saved). Take that machine over instead of starting, and paying for, a second one.
      const [adopted, ...extra] = (await adapter.findByName?.(plan.launch.name)) ?? [];
      for (const id of extra) await adapter.stop(id);
      if (adopted) ctx.log("orchestrator", "adopting existing machine", { jobId: j.job_id, provider: plan.provider, instanceId: adopted });
      const instanceId = adopted ?? (await adapter.create(plan.launch)).instanceId;
      await db.query(
        "UPDATE jobs SET status = 'provisioning', provider = $2, instance_id = $3, provision_attempts = provision_attempts + 1 WHERE job_id = $1",
        [j.job_id, plan.provider, instanceId],
      );
      ctx.log("orchestrator", "provisioning", { jobId: j.job_id, provider: plan.provider, instanceId });
    } catch (e) {
      const retryable = e instanceof ProviderError && e.retryable;
      const attempts = j.provision_attempts + 1;
      await db.query("UPDATE jobs SET provision_attempts = $2, last_error = $3, start_error = $3 WHERE job_id = $1", [j.job_id, attempts, (e as Error).message]);
      // The user only sees a generic reason; the provider's own words must be in the log to debug a failed start.
      ctx.log("orchestrator", "provision failed", { jobId: j.job_id, provider: plan.provider, attempt: attempts, retryable, error: (e as Error).message });
      if (!retryable || attempts >= MAX_PROVISION_ATTEMPTS) {
        // Not retryable still has to end in a cancel: park the job at the attempt limit until the sweep confirms.
        if (await sweepMachines(ctx, plan.provider, j)) await cancelOnchain(ctx, j, "the machine could not be started");
        else await db.query("UPDATE jobs SET provision_attempts = $2 WHERE job_id = $1", [j.job_id, MAX_PROVISION_ATTEMPTS]);
      }
    }
  }

  // 2. Booting jobs -> running / failed
  for (const j of await db.query<JobRow & { opened_at: Date }>("SELECT * FROM jobs WHERE status = 'provisioning' LIMIT 50")) {
    const adapter = ctx.providers.get(j.provider!)!;
    const st = await adapter.status(j.instance_id!);
    if (st.state === "running") {
      await db.query("UPDATE jobs SET status = 'running', running_since = now(), access_json = $2 WHERE job_id = $1", [
        j.job_id,
        JSON.stringify(st.access ?? {}),
      ]);
      await notify(ctx, j.wallet, "job_running", `Job #${j.job_id} is running.`, j.job_id);
      ctx.log("orchestrator", "running", { jobId: j.job_id });
    } else if (st.state === "failed" || st.state === "stopped" || Date.now() - new Date(j.opened_at).getTime() > PROVISION_TIMEOUT_MS) {
      if (!(await stopMachine(ctx, j))) continue;
      await cancelOnchain(ctx, j, st.error ?? "machine did not start in time");
    } else if (j.stop_requested) {
      if (!(await stopMachine(ctx, j))) continue;
      await cancelOnchain(ctx, j, "stopped before start");
    }
  }

  // 3. Stop requests on running jobs -> stop machine, final settle, receipt
  for (const j of await db.query<JobRow>("SELECT * FROM jobs WHERE status IN ('running','stopping') AND stop_requested = true LIMIT 20")) {
    await finalize(ctx, j);
  }
}

async function finalize(ctx: Ctx, j: JobRow) {
  if (j.status === "running") await ctx.db.query("UPDATE jobs SET status = 'stopping' WHERE job_id = $1", [j.job_id]);
  // Also for a job already 'stopping': an earlier stop may have failed (stop is safe to repeat; "not found" counts as stopped).
  if (!(await stopMachine(ctx, j))) return;
  let minutes = Math.min(j.used_minutes, j.max_minutes);
  const isAi = j.provider === "ai";
  if (isAi) {
    // An AI budget is billed by what its requests cost. Wait for the ones still in flight, then bill the final total.
    const units = await aiFinalUnits(ctx, j.job_id, j.max_minutes);
    if (units === null) return;
    minutes = Math.max(units, j.settled_minutes);
  }
  const onchain = await ctx.chain.read<{ status: number }>("JobEscrow", "getJob", [BigInt(j.job_id)]);
  if (onchain.status !== 1) {
    // Already closed onchain (e.g. the user force-closed). The indexer records the receipt.
    await ctx.db.query("UPDATE jobs SET status = 'closed', closed_at = COALESCE(closed_at, now()) WHERE job_id = $1", [j.job_id]);
    return;
  }
  await ctx.chain.write("settler", "JobEscrow", "closeJob", [BigInt(j.job_id), BigInt(minutes)]);
  // The indexer marks it closed from the JobReceipt event; set it here too so the API is instant.
  await ctx.db.query("UPDATE jobs SET status = 'closed', settled_minutes = $2, closed_at = now() WHERE job_id = $1", [j.job_id, minutes]);
  const reason =
    j.stop_reason === "escrow_exhausted"
      ? "ran out of locked credits"
      : j.stop_reason === "instance_ended"
        ? "the machine stopped"
        : "you stopped it";
  const what = isAi ? `AI budget #${j.job_id} closed after using ${minutes} CC` : `Job #${j.job_id} closed after ${minutes} min`;
  await notify(ctx, j.wallet, "job_closed", `${what} (${reason}). Unused credits were refunded.`, j.job_id);
  ctx.log("orchestrator", "closed", { jobId: j.job_id, minutes, reason: j.stop_reason });
}

/**
 * Per-minute metering for running jobs. A minute is billed when it starts, and only while the
 * provider reports the machine as running. Usage is settled onchain every SETTLE_EVERY_MINUTES.
 */
export async function meterOnce(ctx: Ctx) {
  const { db, cfg } = ctx;
  for (const j of await db.query<JobRow & { auto_renew: boolean | null; kind: string | null }>(
    `SELECT j.*, s.auto_renew, s.kind FROM jobs j LEFT JOIN job_specs s ON s.spec_ref = j.spec_ref AND s.wallet = j.wallet
      WHERE j.status = 'running' AND j.stop_requested = false LIMIT 200`,
  )) {
    if (j.provider === "ai") {
      await meterAiJob(ctx, j, (units) => tryRenew(ctx, j, units));
      continue;
    }
    const adapter = ctx.providers.get(j.provider!)!;
    let st;
    try {
      st = await adapter.status(j.instance_id!);
    } catch (e) {
      ctx.log("meter", "status check failed; not billing this round", { jobId: j.job_id, error: (e as Error).message });
      continue;
    }
    if (st.state !== "running") {
      await db.query("UPDATE jobs SET stop_requested = true, stop_reason = 'instance_ended', last_error = $2 WHERE job_id = $1", [
        j.job_id,
        st.error ?? null,
      ]);
      continue;
    }

    const elapsed = Date.now() - new Date(j.running_since!).getTime();
    const started = Math.floor(elapsed / cfg.MINUTE_MS) + 1;
    const used = Math.min(started, j.max_minutes);
    if (used > j.used_minutes) {
      await db.query(
        `INSERT INTO job_usage (job_id, minute_index, state)
         SELECT $1, g, 'running' FROM generate_series($2::int, $3::int) g ON CONFLICT DO NOTHING`,
        [j.job_id, j.used_minutes, used - 1],
      );
      await db.query("UPDATE jobs SET used_minutes = $2, last_metered_at = now() WHERE job_id = $1", [j.job_id, used]);
      j.used_minutes = used;
    }

    const remaining = j.max_minutes - j.used_minutes;
    const lowAt = j.kind === "agent" ? cfg.LOW_BALANCE_AGENT_MINUTES : cfg.LOW_BALANCE_GPU_MINUTES;

    // Auto-renew before the lock runs out.
    if (j.auto_renew && remaining <= Math.max(lowAt, 1)) {
      const renewed = await tryRenew(ctx, j);
      if (renewed) continue;
    }
    if (remaining <= lowAt && !j.low_balance_notified) {
      await db.query("UPDATE jobs SET low_balance_notified = true WHERE job_id = $1", [j.job_id]);
      await notify(ctx, j.wallet, "low_balance", `Job #${j.job_id} has about ${remaining} min of credits left.`, j.job_id);
    }

    // Out of locked minutes: the current minute is the last paid one.
    if (elapsed >= j.max_minutes * cfg.MINUTE_MS) {
      await db.query("UPDATE jobs SET stop_requested = true, stop_reason = 'escrow_exhausted' WHERE job_id = $1", [j.job_id]);
      continue;
    }

    if (j.used_minutes - j.settled_minutes >= cfg.SETTLE_EVERY_MINUTES) {
      await ctx.chain.write("settler", "JobEscrow", "settle", [BigInt(j.job_id), BigInt(j.used_minutes)]);
      await db.query("UPDATE jobs SET settled_minutes = GREATEST(settled_minutes, $2) WHERE job_id = $1", [j.job_id, j.used_minutes]);
    }
  }
}

async function tryRenew(ctx: Ctx, j: JobRow, units?: number): Promise<boolean> {
  const mins = BigInt(units ?? ctx.cfg.RENEW_BLOCK_MINUTES);
  const need = BigInt(j.rate_cc_per_minute) * mins;
  // Rented on pay later: more time needs the owner's own signed limit, so it is never renewed for them.
  if ((j as JobRow & { via_paylater?: boolean }).via_paylater) return false;
  if ((j as JobRow & { via_agent?: boolean }).via_agent) {
    // Rented by the owner's agent: more time comes from the same spending limit, through AgentVault.
    const limit = await ctx.chain.read<bigint>("AgentVault", "balanceOf", [j.wallet]);
    if (limit < need) return false;
    try {
      await ctx.chain.write("settler", "AgentVault", "topUp", [BigInt(j.job_id), mins]);
      await notify(ctx, j.wallet, "renewed", `Job #${j.job_id} auto-renewed for ${mins} more minutes from your agent's spending limit.`, j.job_id);
      return true;
    } catch (e) {
      ctx.log("meter", "renew failed", { jobId: j.job_id, error: (e as Error).message });
      return false;
    }
  }
  const wallet = j.wallet as `0x${string}`;
  const [bal, allowance, bonus] = await Promise.all([
    ctx.chain.read<bigint>("ComputeCredit", "balanceOf", [wallet]),
    ctx.chain.read<bigint>("ComputeCredit", "allowance", [wallet, ctx.chain.addr("JobEscrow")]),
    ctx.chain.read<bigint>("BonusLedger", "available", [wallet]),
  ]);
  const fromCC = need > bonus ? need - bonus : 0n;
  if (bal < fromCC || allowance < fromCC) return false;
  try {
    await ctx.chain.write("settler", "JobEscrow", "topUp", [BigInt(j.job_id), mins]);
    await notify(ctx, j.wallet, "renewed", units ? `AI budget #${j.job_id} was topped up with ${mins} CC.` : `Job #${j.job_id} auto-renewed for ${mins} more minutes.`, j.job_id);
    return true;
  } catch (e) {
    ctx.log("meter", "renew failed", { jobId: j.job_id, error: (e as Error).message });
    return false;
  }
}

/** Ask a running job to stop (API path). The orchestrator finishes it on its next round. */
export async function requestStop(ctx: Ctx, wallet: string, jobId: string): Promise<boolean> {
  const rows = await ctx.db.query(
    `UPDATE jobs SET stop_requested = true, stop_reason = COALESCE(stop_reason, 'user')
      WHERE job_id = $1 AND wallet = $2 AND status IN ('opened','provisioning','running') RETURNING job_id`,
    [jobId, wallet],
  );
  return rows.length > 0;
}
