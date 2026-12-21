import { randomUUID } from "node:crypto";
import type { Db } from "../db.ts";
import type { Access, InstanceStatus, LaunchSpec, Offer, ProviderAdapter } from "./types.ts";

/**
 * Community GPUs. Jobs are handed to the supplier's node agent as "assignments";
 * the agent polls for them, runs the container and reports state + access back.
 * A job only counts as running while its node keeps sending heartbeats.
 */
export class CommunityProvider implements ProviderAdapter {
  readonly id = "community";
  private db: Db;
  private offlineAfterMs: number;

  constructor(db: Db, offlineAfterMs: number) {
    this.db = db;
    this.offlineAfterMs = offlineAfterMs;
  }

  /** Community listings are created by node verification, not by an offer feed. */
  async listOffers(): Promise<Offer[]> {
    return [];
  }

  async create(spec: LaunchSpec) {
    if (!spec.nodeId) throw new Error("community job without node id");
    const id = randomUUID();
    await this.db.query(
      `INSERT INTO node_assignments (id, node_id, kind, job_id, payload, state) VALUES ($1, $2, 'job', $3, $4, 'queued')`,
      [
        id,
        spec.nodeId,
        spec.jobId,
        JSON.stringify({ image: spec.image, env: spec.env, ports: spec.ports, sshPublicKey: spec.sshPublicKey, kind: spec.kind, cmd: spec.cmd, shmGb: spec.shmGb }),
      ],
    );
    return { instanceId: id };
  }

  async status(instanceId: string): Promise<InstanceStatus> {
    const a = await this.db.one<{ state: string; access_json: string | null; result_json: string | null; last_heartbeat: Date | null }>(
      `SELECT a.state, a.access_json, a.result_json, n.last_heartbeat
         FROM node_assignments a JOIN nodes n ON n.node_id = a.node_id WHERE a.id = $1`,
      [instanceId],
    );
    if (!a) return { state: "failed", error: "assignment not found" };
    const online = a.last_heartbeat && Date.now() - new Date(a.last_heartbeat).getTime() < this.offlineAfterMs;
    if (a.state === "failed") return { state: "failed", error: a.result_json ?? "node reported failure" };
    if (a.state === "done") return { state: "stopped" };
    if (!online) return { state: "failed", error: "node offline" };
    if (a.state === "running") {
      return { state: "running", access: a.access_json ? (JSON.parse(a.access_json) as Access) : undefined };
    }
    return { state: "provisioning" };
  }

  async stop(instanceId: string) {
    const a = await this.db.one<{ node_id: string; job_id: string; state: string }>(
      "SELECT node_id, job_id, state FROM node_assignments WHERE id = $1",
      [instanceId],
    );
    if (!a || a.state === "done" || a.state === "failed") return;
    await this.db.query(
      `INSERT INTO node_assignments (id, node_id, kind, job_id, payload, state) VALUES ($1, $2, 'stop', $3, $4, 'queued')`,
      [randomUUID(), a.node_id, a.job_id, JSON.stringify({ assignmentId: instanceId })],
    );
    await this.db.query("UPDATE node_assignments SET state = 'done', updated_at = now() WHERE id = $1 AND state IN ('queued','accepted')", [instanceId]);
  }
}
