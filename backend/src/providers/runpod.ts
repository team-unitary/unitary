import { ProviderError, type InstanceStatus, type LaunchSpec, type Offer, type ProviderAdapter } from "./types.ts";

/**
 * Runpod adapter (Secure Cloud, on-demand only; never interruptible/spot).
 * - Offers: REST v2 catalog `GET https://api.runpod.io/v2/catalog/gpus` (list price per GPU-hour + stock level),
 *   falling back to the GraphQL `gpuTypes` query if the catalog call fails for a non-auth reason.
 * - Pods: REST v2 `https://api.runpod.io/v2/pods` (create / get / delete). The old v1 host rest.runpod.io no longer exists.
 * Auth everywhere: `Authorization: Bearer <api key>`.
 * Billing runs from the Runpod account's prepaid balance; keep it topped up (see admin balance check).
 * Docs: https://docs.runpod.io/api-reference-v2/openapi.json
 */

type RunPodSshEndpoint = { host?: string; port?: number; username?: string; command?: string };
type RunPodPod = {
  id?: string;
  status?: string; // PROVISIONING | STARTING | RUNNING | EXITED | ERROR | TERMINATED
  ports?: string[] | null;
  ssh?: { proxy?: RunPodSshEndpoint | null; direct?: RunPodSshEndpoint | null } | null;
};

const NO_CAPACITY_RE = /no (longer any )?(instances|machines|gpus?) (are )?available|not enough (free )?(gpus?|capacity)|insufficient capacity|no capacity|out of stock|could not (be )?placed/i;

export class RunPodProvider implements ProviderAdapter {
  readonly id = "runpod";
  private key: string;
  private api = "https://api.runpod.io";
  private gql = "https://api.runpod.io/graphql";

  constructor(apiKey: string) {
    this.key = apiKey;
  }

  private headers() {
    return { Authorization: `Bearer ${this.key}`, "Content-Type": "application/json", Accept: "application/json" };
  }

  /** fetch + Runpod-specific error mapping. Returns parsed JSON (or null for empty bodies). */
  private async call(url: string, init: RequestInit & { op: string }): Promise<{ status: number; body: unknown }> {
    let res: Response;
    try {
      res = await fetch(url, { ...init, headers: this.headers(), signal: AbortSignal.timeout(20_000) });
    } catch (e) {
      throw new ProviderError(`runpod ${init.op}: network error: ${(e as Error).message}`, true);
    }
    const text = await res.text();
    let body: unknown = null;
    if (text) {
      try {
        body = JSON.parse(text);
      } catch {
        body = text;
      }
    }
    if (res.ok) return { status: res.status, body };
    const detail = typeof body === "string" ? body : JSON.stringify(body ?? "");
    const msg = `runpod ${init.op} -> ${res.status}: ${detail.slice(0, 300)}`;
    if (res.status === 401 || res.status === 403) {
      throw new ProviderError(`runpod ${init.op}: API key rejected (${res.status}). Check RUNPOD_API_KEY and its permissions.`, false);
    }
    if (res.status === 402) throw new ProviderError(`runpod ${init.op}: insufficient Runpod account balance (402)`, false);
    if (res.status === 404) throw new ProviderError(msg, false);
    if (NO_CAPACITY_RE.test(detail)) throw new ProviderError(`runpod ${init.op}: no capacity: ${detail.slice(0, 200)}`, false);
    if (res.status === 429 || res.status >= 500) throw new ProviderError(msg, true);
    // 400 on create covers both "request breaks a rule" and "no capacity" (Runpod docs); 422 is a contract violation.
    // Neither is fixed by retrying the same request.
    throw new ProviderError(msg, false);
  }

  async listOffers(): Promise<Offer[]> {
    try {
      return await this.listOffersCatalog();
    } catch (e) {
      if (e instanceof ProviderError && /API key rejected/.test(e.message)) throw e;
      return await this.listOffersGraphql();
    }
  }

  /** https://docs.runpod.io/api-reference-v2/catalog/list-gpu-types */
  private async listOffersCatalog(): Promise<Offer[]> {
    const qs = new URLSearchParams({ include: "AVAILABILITY", product: "POD", cloud: "SECURE", count: "1" });
    const { body } = await this.call(`${this.api}/v2/catalog/gpus?${qs}`, { method: "GET", op: "list gpu types" });
    const gpus = (body as { gpus?: Array<{ id: string; name?: string; memory?: number; secure?: boolean; price?: { secure?: number }; availability?: string }> })?.gpus;
    if (!Array.isArray(gpus)) throw new ProviderError("runpod list gpu types: unexpected response shape", true);
    return gpus
      .filter((g) => g.secure && Number(g.price?.secure) > 0)
      .map((g) => ({
        providerRef: g.id,
        gpuName: `${g.name ?? g.id} ${g.memory ?? 0}GB`,
        vramGb: g.memory ?? 0,
        region: "global",
        costUsdPerHour: Number(g.price!.secure),
        available: (g.availability ?? "NONE").toUpperCase() !== "NONE",
      }));
  }

  /**
   * Prepaid credit left: REST v2 `GET /v2/billing/balance` -> { balanceAmount }, falling back to GraphQL
   * `myself { clientBalance }`. Both confirmed against a live key (2026-12-21).
   */
  async balanceUsd(): Promise<number | undefined> {
    try {
      const { body } = await this.call(`${this.api}/v2/billing/balance`, { method: "GET", op: "get balance" });
      const v = (body as { balanceAmount?: number } | null)?.balanceAmount;
      if (typeof v === "number") return v;
    } catch {
      // fall through to GraphQL
    }
    try {
      const { body } = await this.call(this.gql, { method: "POST", body: JSON.stringify({ query: "query { myself { clientBalance } }" }), op: "graphql balance" });
      const v = (body as { data?: { myself?: { clientBalance?: number } } }).data?.myself?.clientBalance;
      return typeof v === "number" ? v : undefined;
    } catch {
      return undefined;
    }
  }

  /** Fallback: https://docs.runpod.io/sdks/graphql/manage-pods (List GPU types). Only documented fields are queried. */
  private async listOffersGraphql(): Promise<Offer[]> {
    const query = `query { gpuTypes { id displayName memoryInGb secureCloud lowestPrice(input: { gpuCount: 1 }) { uninterruptablePrice } } }`;
    const { body } = await this.call(this.gql, { method: "POST", body: JSON.stringify({ query }), op: "graphql gpuTypes" });
    const data = body as {
      errors?: Array<{ message?: string }>;
      data?: { gpuTypes?: Array<{ id: string; displayName: string; memoryInGb: number; secureCloud: boolean; lowestPrice?: { uninterruptablePrice?: number | null } }> };
    };
    if (data?.errors?.length) {
      const m = data.errors[0]?.message ?? "graphql error";
      throw new ProviderError(`runpod graphql gpuTypes: ${m}`, !/unauthori[sz]ed|forbidden|api key/i.test(m));
    }
    return (data?.data?.gpuTypes ?? [])
      .filter((g) => g.secureCloud && Number(g.lowestPrice?.uninterruptablePrice) > 0)
      .map((g) => ({
        providerRef: g.id,
        gpuName: `${g.displayName} ${g.memoryInGb}GB`,
        vramGb: g.memoryInGb,
        region: "global",
        costUsdPerHour: Number(g.lowestPrice!.uninterruptablePrice),
        available: true,
      }));
  }

  /** POST /v2/pods (schema CreatePodRequest): https://docs.runpod.io/api-reference-v2/openapi.json */
  async create(spec: LaunchSpec) {
    if (spec.providerRef === "cpu") throw new ProviderError("runpod: CPU pods are not offered through this adapter", false);
    const env: Record<string, string> = Object.fromEntries(Object.entries(spec.env).map(([k, v]) => [k, String(v)]));
    const ports = normalizePorts(spec.ports);
    if (spec.sshPublicKey) {
      // Runpod's official images start sshd from PUBLIC_KEY. We set it ourselves (the renter's key) and never use
      // `startSsh`, which would inject the account's registered keys instead.
      // SSH_PUBLIC_KEY: overrides the account keys for Runpod's proxied "basic SSH".
      env.PUBLIC_KEY = spec.sshPublicKey;
      env.SSH_PUBLIC_KEY = spec.sshPublicKey;
      if (!ports.some((p) => p.startsWith("22/"))) ports.push("22/tcp");
    }
    const body = {
      name: spec.name,
      image: spec.image,
      // Passed to the image's entrypoint. Runpod gives containers the host's shared memory, so shmGb needs nothing.
      ...(spec.cmd?.length ? { cmd: spec.cmd } : {}),
      cloud: "SECURE", // on-demand, Runpod-owned hardware
      gpu: { id: spec.providerRef, count: 1 },
      disk: 40,
      mounts: { persistent: { size: spec.kind === "agent" ? 20 : 50, path: "/workspace" } },
      ports,
      env,
    };
    const { body: pod } = await this.call(`${this.api}/v2/pods`, { method: "POST", body: JSON.stringify(body), op: "create pod" });
    const id = (pod as RunPodPod | null)?.id;
    if (!id) throw new ProviderError("runpod create pod: no pod id returned (likely no capacity for this GPU type)", false);
    return { instanceId: id };
  }

  /** GET /v2/pods/{id} (schema Pod). Status: PROVISIONING | STARTING | RUNNING | EXITED | ERROR | TERMINATED. */
  async status(instanceId: string): Promise<InstanceStatus> {
    let pod: RunPodPod | null;
    try {
      pod = (await this.call(`${this.api}/v2/pods/${encodeURIComponent(instanceId)}`, { method: "GET", op: "get pod" })).body as RunPodPod | null;
    } catch (e) {
      if (e instanceof ProviderError && / -> 404/.test(e.message)) return { state: "stopped" };
      throw e;
    }
    if (!pod || typeof pod !== "object" || !pod.id) return { state: "stopped" };
    const s = (pod.status ?? "").toUpperCase();
    if (s === "TERMINATED") return { state: "stopped" };
    if (s === "EXITED") return { state: "failed", error: "pod exited" };
    if (s === "ERROR") return { state: "failed", error: "pod is in an error state" };
    if (s !== "RUNNING") return { state: "provisioning" };

    const podPorts = pod.ports ?? [];
    const wantsSsh = podPorts.some((p) => p.startsWith("22/"));
    // ssh.direct (public IP + mapped port for 22/tcp) appears a little after the pod turns RUNNING.
    const direct = pod.ssh?.direct;
    if (wantsSsh && !(direct?.host && direct.port)) return { state: "provisioning" };

    const urls: Record<string, string> = {};
    for (const p of podPorts) {
      const [num, proto] = p.split("/");
      if ((proto ?? "").toLowerCase() === "http") urls[portLabel(num)] = `https://${pod.id}-${num}.proxy.runpod.net`;
    }
    return {
      state: "running",
      access: {
        ssh: direct?.host && direct.port ? `ssh ${direct.username || "root"}@${direct.host} -p ${direct.port}` : undefined,
        urls: Object.keys(urls).length ? urls : undefined,
      },
    };
  }

  /** GET /v2/pods (cursor pages of up to 1000): pods with this exact name that are not terminated. */
  async findByName(name: string): Promise<string[]> {
    const ids: string[] = [];
    let cursor: string | null | undefined;
    for (let page = 0; page < 20; page++) {
      const qs = cursor ? `?cursor=${encodeURIComponent(cursor)}` : "";
      const { body } = await this.call(`${this.api}/v2/pods${qs}`, { method: "GET", op: "list pods" });
      const data = body as { pods?: Array<RunPodPod & { name?: string }> | null; pagination?: { hasNextPage?: boolean; nextCursor?: string | null } } | null;
      if (!Array.isArray(data?.pods)) throw new ProviderError("runpod list pods: unexpected response shape", true);
      for (const p of data.pods) if (p.id && p.name === name && (p.status ?? "").toUpperCase() !== "TERMINATED") ids.push(p.id);
      cursor = data.pagination?.hasNextPage ? data.pagination.nextCursor : undefined;
      if (!cursor) return ids;
    }
    throw new ProviderError("runpod list pods: too many pages", true);
  }

  /** DELETE /v2/pods/{id} terminates the pod for good (stops billing). */
  async stop(instanceId: string) {
    try {
      await this.call(`${this.api}/v2/pods/${encodeURIComponent(instanceId)}`, { method: "DELETE", op: "delete pod" });
    } catch (e) {
      if (!(e instanceof ProviderError && / -> 404/.test(e.message))) throw e;
    }
  }
}

/** Runpod expects "<port>/<http|tcp>". Bare numbers become tcp, except common web ports. */
function normalizePorts(ports: string[]): string[] {
  const out: string[] = [];
  for (const raw of ports) {
    const [num, proto] = raw.trim().toLowerCase().split("/");
    if (!/^\d+$/.test(num ?? "")) continue;
    const p = proto === "http" || proto === "tcp" ? proto : num === "22" ? "tcp" : "http";
    const v = `${num}/${p}`;
    if (!out.includes(v)) out.push(v);
  }
  return out;
}

function portLabel(port: string | undefined): string {
  if (port === "8888") return "jupyter";
  return `http-${port}`;
}
