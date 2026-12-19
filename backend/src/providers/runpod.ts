import { ProviderError, type InstanceStatus, type LaunchSpec, type Offer, type ProviderAdapter } from "./types.ts";

/**
 * Runpod adapter (Secure Cloud, on-demand only; never interruptible/spot).
 * - Offers: REST v2 catalog `GET https://api.runpod.io/v2/catalog/gpus` (list price per GPU-hour + stock level),
 *   falling back to the GraphQL `gpuTypes` query if the catalog call fails for a non-auth reason.
 * - Pods: REST v1 `https://rest.runpod.io/v1/pods` (create / get / delete).
 * Auth everywhere: `Authorization: Bearer <api key>`.
 * Billing runs from the Runpod account's prepaid balance; keep it topped up (see admin balance check).
 * Docs: https://docs.runpod.io/api-reference/openapi.json (v1), https://docs.runpod.io/api-reference-v2/openapi.json (v2).
 */

type RunPodPod = {
  id?: string;
  desiredStatus?: string; // RUNNING | EXITED | TERMINATED
  publicIp?: string | null;
  portMappings?: Record<string, number> | null;
  ports?: string[] | null;
  lastStartedAt?: string | null;
  lastStatusChange?: string | null;
};

const NO_CAPACITY_RE = /no (longer any )?(instances|machines|gpus?) (are )?available|not enough (free )?(gpus?|capacity)|insufficient capacity|no capacity|out of stock|could not (be )?placed/i;

export class RunPodProvider implements ProviderAdapter {
  readonly id = "runpod";
  private key: string;
  private rest = "https://rest.runpod.io/v1";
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
    // 400 on create covers both "request breaks a rule" and "no capacity" (Runpod docs); neither is fixed by retrying the same request.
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

  /** Account credit left: GraphQL `myself { clientBalance }`. Not yet confirmed against a live key. */
  async balanceUsd(): Promise<number | undefined> {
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

  /** https://docs.runpod.io/api-reference/pods/POST/pods (schema PodCreateInput) */
  async create(spec: LaunchSpec) {
    const env: Record<string, string> = { ...spec.env };
    const ports = normalizePorts(spec.ports);
    if (spec.sshPublicKey) {
      // PUBLIC_KEY: read by Runpod images' start scripts for full SSH over the public IP.
      // SSH_PUBLIC_KEY: overrides the account keys for Runpod's proxied "basic SSH".
      // https://docs.runpod.io/pods/configuration/use-ssh
      env.PUBLIC_KEY = spec.sshPublicKey;
      env.SSH_PUBLIC_KEY = spec.sshPublicKey;
      if (!ports.some((p) => p.startsWith("22/"))) ports.push("22/tcp");
    }
    const isCpu = spec.providerRef === "cpu";
    const body: Record<string, unknown> = {
      name: `unitary-job-${spec.jobId}`,
      imageName: spec.image,
      cloudType: "SECURE",
      interruptible: false,
      computeType: isCpu ? "CPU" : "GPU",
      containerDiskInGb: 40,
      volumeInGb: spec.kind === "agent" ? 20 : 50,
      volumeMountPath: "/workspace",
      ports,
      env,
    };
    if (!isCpu) {
      body.gpuTypeIds = [spec.providerRef];
      body.gpuCount = 1;
    }
    const { body: pod } = await this.call(`${this.rest}/pods`, { method: "POST", body: JSON.stringify(body), op: "create pod" });
    const id = (pod as RunPodPod | null)?.id;
    if (!id) throw new ProviderError("runpod create pod: no pod id returned (likely no capacity for this GPU type)", false);
    return { instanceId: id };
  }

  /** https://docs.runpod.io/api-reference/pods/GET/pods/podId (schema Pod) */
  async status(instanceId: string): Promise<InstanceStatus> {
    let pod: RunPodPod | null;
    try {
      pod = (await this.call(`${this.rest}/pods/${encodeURIComponent(instanceId)}`, { method: "GET", op: "get pod" })).body as RunPodPod | null;
    } catch (e) {
      if (e instanceof ProviderError && / -> 404/.test(e.message)) return { state: "stopped" };
      throw e;
    }
    if (!pod || typeof pod !== "object" || !pod.id) return { state: "stopped" };
    const s = (pod.desiredStatus ?? "").toUpperCase();
    if (s === "TERMINATED") return { state: "stopped" };
    if (s === "EXITED") return { state: "failed", error: `pod exited${pod.lastStatusChange ? `: ${pod.lastStatusChange}` : ""}` };
    if (s !== "RUNNING") return { state: "provisioning" };

    const mappings = pod.portMappings ?? {};
    const podPorts = pod.ports ?? [];
    const wantsSsh = podPorts.some((p) => p.startsWith("22/"));
    const sshPort = mappings["22"];
    // publicIp and portMappings are empty while the pod is still initializing.
    if (wantsSsh && !(pod.publicIp && sshPort)) return { state: "provisioning" };
    if (!wantsSsh && !pod.publicIp && Object.keys(mappings).length === 0) return { state: "provisioning" };

    const urls: Record<string, string> = {};
    for (const p of podPorts) {
      const [num, proto] = p.split("/");
      if ((proto ?? "").toLowerCase() === "http") urls[portLabel(num)] = `https://${pod.id}-${num}.proxy.runpod.net`;
    }
    return {
      state: "running",
      access: {
        ssh: pod.publicIp && sshPort ? `ssh root@${pod.publicIp} -p ${sshPort}` : undefined,
        urls: Object.keys(urls).length ? urls : undefined,
      },
    };
  }

  /** DELETE terminates the pod (stops billing). https://docs.runpod.io/api-reference/pods/DELETE/pods/podId */
  async stop(instanceId: string) {
    try {
      await this.call(`${this.rest}/pods/${encodeURIComponent(instanceId)}`, { method: "DELETE", op: "delete pod" });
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
