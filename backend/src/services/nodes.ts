import { randomUUID } from "node:crypto";
import type { Ctx } from "../context.ts";
import { hmacHex, randomToken } from "../crypto.ts";
import { ccPerMinute, communityListingId, communityUsdPerHour } from "./listings.ts";

/** Expected FP16 matmul TFLOPS from the node agent's benchmark, per GPU family. Tunable. */
export const EXPECTED_TFLOPS: Array<[RegExp, number]> = [
  [/H100/i, 600],
  [/A100/i, 250],
  [/L40S/i, 300],
  [/5090/i, 200],
  [/4090/i, 150],
  [/4080/i, 95],
  [/3090/i, 70],
];

export function expectedTflops(model: string): number | undefined {
  return EXPECTED_TFLOPS.find(([re]) => re.test(model))?.[1];
}

/** Accept a benchmark within 0.5x..1.6x of the expected score for that GPU family. */
export function benchmarkPasses(model: string, tflops: number): boolean {
  const e = expectedTflops(model);
  return !!e && tflops >= e * 0.5 && tflops <= e * 1.6;
}

const SPOT_CHECK_EVERY_MS = 6 * 3600_000;
const MAX_SPOT_FAILURES = 3;

/** Supplier enrolls an onchain-registered node and gets a one-time token for the node agent. */
export async function enrollNode(ctx: Ctx, wallet: string, nodeId: string): Promise<{ token: string } | { error: string }> {
  if (!ctx.cfg.COMMUNITY_ENABLED) return { error: "Listing your own GPU is not open yet." };
  const owner = (await ctx.chain.read<string>("SupplierRegistry", "ownerOf", [BigInt(nodeId)])).toLowerCase();
  if (owner !== wallet) return { error: "this wallet does not own that node" };
  const token = `utn_${randomToken(24)}`;
  await ctx.db.query(
    `INSERT INTO nodes (node_id, owner, token_hash) VALUES ($1,$2,$3)
     ON CONFLICT (node_id) DO UPDATE SET token_hash = EXCLUDED.token_hash, owner = EXCLUDED.owner`,
    [nodeId, wallet, hmacHex(ctx.cfg.SESSION_SECRET, token)],
  );
  return { token };
}

export async function nodeFromToken(ctx: Ctx, token: string): Promise<{ node_id: string; owner: string } | undefined> {
  return ctx.db.one("SELECT node_id, owner FROM nodes WHERE token_hash = $1", [hmacHex(ctx.cfg.SESSION_SECRET, token)]);
}

export async function heartbeat(
  ctx: Ctx,
  nodeId: string,
  body: { gpuModel: string; vramGb: number; agentVersion: string; publicHost?: string },
) {
  await ctx.db.query(
    `UPDATE nodes SET last_heartbeat = now(), gpu_model = $2, vram_gb = $3, agent_version = $4, public_host = $5 WHERE node_id = $1`,
    [nodeId, body.gpuModel, body.vramGb, body.agentVersion, body.publicHost ?? null],
  );
  // Mark the node's listing available again if it was hidden for being offline. A node that is not Active
  // onchain (paused by its owner or after failed spot checks) stays hidden: renting it would revert.
  await ctx.db.query(
    "UPDATE listings SET available = true WHERE node_id = $1 AND active = true AND EXISTS (SELECT 1 FROM nodes n WHERE n.node_id = $1 AND n.onchain_status = 2)",
    [nodeId],
  );
}

/**
 * Benchmark result from the node agent. The first passing run activates the node onchain and
 * lists it; later runs (spot checks) feed reputation, and repeated failures pause the node.
 */
export async function reportBenchmark(ctx: Ctx, nodeId: string, assignmentId: string | null, r: { gpuModel: string; vramGb: number; tflops: number }) {
  const n = await ctx.db.one<{ onchain_status: number; owner: string; reputation: number; spot_failures: number }>(
    "SELECT onchain_status, owner, reputation, spot_failures FROM nodes WHERE node_id = $1",
    [nodeId],
  );
  if (!n) return { ok: false, reason: "unknown node" };
  const pass = benchmarkPasses(r.gpuModel, r.tflops);
  if (assignmentId) {
    await ctx.db.query("UPDATE node_assignments SET state = 'done', result_json = $2, updated_at = now() WHERE id = $1 AND node_id = $3", [
      assignmentId,
      JSON.stringify({ ...r, pass }),
      nodeId,
    ]);
  }
  await ctx.db.query("UPDATE nodes SET benchmark_score = $2, gpu_model = $3, vram_gb = $4, last_spot_check = now() WHERE node_id = $1", [
    nodeId,
    r.tflops,
    r.gpuModel,
    r.vramGb,
  ]);

  const usdPerHour = communityUsdPerHour(r.gpuModel);
  if (n.onchain_status === 1 /* Pending */) {
    if (!ctx.cfg.COMMUNITY_ENABLED) return { ok: false, reason: "community GPUs are not open yet" };
    if (!pass || !usdPerHour) return { ok: false, reason: pass ? "GPU model not supported yet" : "benchmark outside expected range" };
    await ctx.chain.write("oracle", "SupplierRegistry", "setStatus", [BigInt(nodeId), 2]);
    const usdgPerCredit = await ctx.chain.read<bigint>("PricingConfig", "usdgPerCredit");
    const rate = ccPerMinute(usdPerHour, 0, usdgPerCredit);
    const listingId = communityListingId(nodeId);
    await ctx.chain.write("rateSetter", "PricingConfig", "setListing", [listingId, rate, BigInt(nodeId), true]);
    await ctx.db.query(
      `INSERT INTO listings (listing_id, source, provider, provider_ref, gpu_name, vram_gb, region, cc_per_minute, onchain_cc_per_minute, node_id, available, active)
       VALUES ($1,'community','community',$2,$3,$4,'global',$5,$5,$6,true,true)
       ON CONFLICT (listing_id) DO UPDATE SET gpu_name = EXCLUDED.gpu_name, cc_per_minute = EXCLUDED.cc_per_minute, available = true, active = true`,
      [listingId, `node-${nodeId}`, r.gpuModel, r.vramGb, rate.toString(), nodeId],
    );
    await ctx.db.query("UPDATE nodes SET onchain_status = 2, reputation = 6000 WHERE node_id = $1", [nodeId]);
    ctx.log("nodes", "node activated + listed", { nodeId, gpu: r.gpuModel, tflops: r.tflops });
    return { ok: true, activated: true };
  }

  // Spot check on an active node
  const failures = pass ? 0 : n.spot_failures + 1;
  const rep = Math.max(0, Math.min(10_000, n.reputation + (pass ? 250 : -1500)));
  await ctx.db.query("UPDATE nodes SET spot_failures = $2, reputation = $3 WHERE node_id = $1", [nodeId, failures, rep]);
  await ctx.chain.write("oracle", "SupplierRegistry", "setReputation", [BigInt(nodeId), rep]);
  if (failures >= MAX_SPOT_FAILURES) {
    await ctx.chain.write("oracle", "SupplierRegistry", "setStatus", [BigInt(nodeId), 3 /* Paused */]);
    await ctx.db.query("UPDATE listings SET available = false WHERE node_id = $1", [nodeId]);
    await ctx.db.query("INSERT INTO notifications (wallet, kind, message) VALUES ($1,'node_paused',$2)", [
      n.owner,
      `Node #${nodeId} was paused after ${failures} failed spot checks. Fix the machine and contact support to reactivate.`,
    ]);
  }
  return { ok: pass };
}

/** Assignments waiting for a node agent. Marks them accepted. */
export async function pullAssignments(ctx: Ctx, nodeId: string) {
  return ctx.db.query<{ id: string; kind: string; job_id: string | null; payload: string }>(
    `UPDATE node_assignments SET state = 'accepted', updated_at = now()
      WHERE node_id = $1 AND state = 'queued' RETURNING id, kind, job_id, payload`,
    [nodeId],
  );
}

export async function reportAssignment(
  ctx: Ctx,
  nodeId: string,
  id: string,
  body: { state: "running" | "done" | "failed"; access?: unknown; error?: string },
) {
  const rows = await ctx.db.query(
    `UPDATE node_assignments SET state = $3, access_json = COALESCE($4, access_json), result_json = COALESCE($5, result_json), updated_at = now()
      WHERE id = $1 AND node_id = $2 RETURNING id`,
    [id, nodeId, body.state, body.access ? JSON.stringify(body.access) : null, body.error ?? null],
  );
  return rows.length > 0;
}

/** Periodic: hide offline nodes, and queue random benchmark spot checks on idle active nodes. */
export async function nodeMaintenance(ctx: Ctx) {
  await ctx.db.query(
    `UPDATE listings SET available = false
      WHERE source = 'community' AND node_id IN (
        SELECT node_id FROM nodes WHERE last_heartbeat IS NULL OR last_heartbeat < now() - ($1::int * interval '1 millisecond'))`,
    [ctx.cfg.NODE_OFFLINE_AFTER_MS],
  );
  const due = await ctx.db.query<{ node_id: string }>(
    `SELECT n.node_id FROM nodes n
      WHERE n.onchain_status = 2
        AND n.last_heartbeat > now() - ($1::int * interval '1 millisecond')
        AND (n.last_spot_check IS NULL OR n.last_spot_check < now() - ($2::int * interval '1 millisecond'))
        AND NOT EXISTS (SELECT 1 FROM node_assignments a WHERE a.node_id = n.node_id AND a.state IN ('queued','accepted','running'))
      ORDER BY random() LIMIT 5`,
    [ctx.cfg.NODE_OFFLINE_AFTER_MS, SPOT_CHECK_EVERY_MS],
  );
  for (const d of due) {
    await ctx.db.query(`INSERT INTO node_assignments (id, node_id, kind, payload, state) VALUES ($1,$2,'benchmark','{}','queued')`, [
      randomUUID(),
      d.node_id,
    ]);
    await ctx.db.query("UPDATE nodes SET last_spot_check = now() WHERE node_id = $1", [d.node_id]);
  }
}
