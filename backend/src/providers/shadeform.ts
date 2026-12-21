import { ProviderError, type InstanceStatus, type LaunchSpec, type Offer, type ProviderAdapter } from "./types.ts";

/**
 * Shadeform adapter: one API over many GPU clouds, billed to one Shadeform account (Shade Cloud).
 * Used as backup supply when the primary provider has no capacity. On-demand only, never spot.
 * Docs / OpenAPI: https://docs.shadeform.ai/openapi.yaml (server https://api.shadeform.ai, header X-API-KEY).
 *
 * Shadeform instances are VMs; the job image runs as a docker container on the VM (host networking by default),
 * and SSH goes to the VM as `ssh_user` (usually "shadeform") with the key registered via /v1/sshkeys.
 */

type ShadeInstance = {
  id?: string;
  status?: string; // creating | pending_provider | pending | active | deleting | deleted | error
  status_details?: string | null;
  ip?: string | null;
  ssh_user?: string | null;
  ssh_port?: number | null;
  tags?: string[] | null;
  port_forwards?: Array<{ internal_port: number; external_port: number }> | null;
  launch_configuration?: { docker_configuration?: { port_mappings?: Array<{ host_port: number; container_port: number }> | null } } | null;
};

const NO_CAPACITY_RE = /no (longer any )?(instances?|capacity|machines?) (is |are )?available|not available|insufficient capacity|no capacity|out of (stock|capacity)|sold out/i;

export class ShadeformProvider implements ProviderAdapter {
  readonly id = "shadeform";
  private key: string;
  private base = "https://api.shadeform.ai/v1";
  /** public key -> Shadeform ssh_key_id, so a key is registered once per process. */
  private sshKeyIds = new Map<string, string>();

  constructor(apiKey: string) {
    this.key = apiKey;
  }

  private headers() {
    return { "X-API-KEY": this.key, "Content-Type": "application/json", Accept: "application/json" };
  }

  private async call(path: string, init: RequestInit & { op: string }): Promise<unknown> {
    let res: Response;
    try {
      res = await fetch(`${this.base}${path}`, { ...init, headers: this.headers(), signal: AbortSignal.timeout(20_000) });
    } catch (e) {
      throw new ProviderError(`shadeform ${init.op}: network error: ${(e as Error).message}`, true);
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
    if (res.ok) return body;
    const detail = typeof body === "string" ? body : JSON.stringify(body ?? "");
    const msg = `shadeform ${init.op} -> ${res.status}: ${detail.slice(0, 300)}`;
    if (res.status === 401 || res.status === 403) {
      throw new ProviderError(`shadeform ${init.op}: API key rejected (${res.status}). Check SHADEFORM_API_KEY.`, false);
    }
    if (res.status === 404) throw new ProviderError(msg, false);
    if (NO_CAPACITY_RE.test(detail)) throw new ProviderError(`shadeform ${init.op}: no capacity: ${detail.slice(0, 200)}`, false);
    if (res.status === 429 || res.status >= 500) throw new ProviderError(msg, true);
    // 400 bad request, 409 refused (body has error + error_code): retrying the same request will not help.
    throw new ProviderError(msg, false);
  }

  /** https://docs.shadeform.ai/api-reference/instances/instances-types */
  async listOffers(): Promise<Offer[]> {
    const data = (await this.call(`/instances/types?num_gpus=1&available=true`, { method: "GET", op: "list instance types" })) as {
      instance_types?: Array<{
        cloud: string;
        shade_instance_type: string;
        gpu_type?: string;
        hourly_price: number; // on-demand price in cents
        num_gpus?: number;
        configuration?: { gpu_type?: string; vram_per_gpu_in_gb?: number; num_gpus?: number };
        availability?: Array<{ region: string; available: boolean; rental_type?: string }> | null;
      }> | null;
    } | null;
    const out: Offer[] = [];
    for (const t of data?.instance_types ?? []) {
      const gpus = t.configuration?.num_gpus ?? t.num_gpus ?? 1;
      if (gpus !== 1 || !(t.hourly_price > 0)) continue;
      const vram = t.configuration?.vram_per_gpu_in_gb ?? 0;
      const gpu = t.configuration?.gpu_type ?? t.gpu_type ?? t.shade_instance_type;
      // Each region can appear twice (on_demand + spot); only on-demand entries are usable here.
      const regions = new Set<string>();
      for (const a of t.availability ?? []) {
        if ((a.rental_type ?? "on_demand") !== "on_demand" || !a.available) continue;
        regions.add(a.region);
      }
      for (const region of regions) {
        out.push({
          providerRef: `${t.cloud}|${t.shade_instance_type}|${region}`,
          gpuName: `${gpu} ${vram}GB`,
          vramGb: vram,
          region,
          costUsdPerHour: t.hourly_price / 100,
          available: true,
        });
      }
    }
    return out;
  }

  /**
   * Shadeform installs keys by id: register the user's public key via POST /v1/sshkeys/add (or reuse a matching one).
   * https://docs.shadeform.ai/guides/sshkeys
   */
  private async sshKeyIdFor(publicKey: string): Promise<string> {
    const norm = normalizeKey(publicKey);
    const cached = this.sshKeyIds.get(norm);
    if (cached) return cached;
    const find = async () => {
      const list = (await this.call(`/sshkeys`, { method: "GET", op: "list ssh keys" })) as { ssh_keys?: Array<{ id: string; public_key: string }> | null } | null;
      return (list?.ssh_keys ?? []).find((k) => normalizeKey(k.public_key) === norm)?.id;
    };
    let id = await find();
    if (!id) {
      try {
        const added = (await this.call(`/sshkeys/add`, {
          method: "POST",
          op: "add ssh key",
          body: JSON.stringify({ name: `unitary-${fingerprintish(norm)}`, public_key: publicKey.trim() }),
        })) as { id?: string } | null;
        id = added?.id;
      } catch (e) {
        // 409 (e.g. key already registered under another name): look it up again.
        if (!(e instanceof ProviderError && / -> 409/.test(e.message))) throw e;
        id = await find();
      }
    }
    if (!id) throw new ProviderError("shadeform: could not register the SSH public key", false);
    this.sshKeyIds.set(norm, id);
    return id;
  }

  /** https://docs.shadeform.ai/api-reference/instances/instances-create */
  async create(spec: LaunchSpec) {
    const [cloud, type, region] = spec.providerRef.split("|");
    if (!cloud || !type || !region) throw new ProviderError(`shadeform: bad providerRef "${spec.providerRef}" (want cloud|type|region)`, false);
    const ports = parsePorts(spec.ports).filter((p) => p !== 22);
    const httpPorts = parsePorts(spec.ports.filter((p) => /\/http$/i.test(p)));
    const body: Record<string, unknown> = {
      cloud,
      region,
      shade_instance_type: type,
      shade_cloud: true,
      rental_type: "on_demand",
      name: spec.name,
      // Persist which ports are HTTP so status() can build URLs after a restart.
      tags: ["unitary", ...httpPorts.map((p) => `http:${p}`)],
      launch_configuration: {
        type: "docker",
        docker_configuration: {
          image: spec.image,
          // One string appended to `docker run <image>`. Template commands hold no spaces or shell characters.
          ...(spec.cmd?.length ? { args: spec.cmd.join(" ") } : {}),
          ...(spec.shmGb ? { shared_memory_in_gb: spec.shmGb } : {}),
          envs: Object.entries(spec.env).map(([name, value]) => ({ name, value: String(value) })),
          // Containers run with --network=host by default, so container ports are already the VM's ports.
        },
      },
      // Open SSH plus the requested ports on the VM firewall.
      networking: {
        ufw_rules: [22, ...ports].map((p) => ({ rule: "allow", port: String(p), proto: "tcp" })),
      },
    };
    if (spec.sshPublicKey) body.ssh_key_id = await this.sshKeyIdFor(spec.sshPublicKey);
    const res = (await this.call(`/instances/create`, { method: "POST", op: "create instance", body: JSON.stringify(body) })) as { id?: string } | null;
    if (!res?.id) throw new ProviderError("shadeform create instance: no instance id returned", false);
    return { instanceId: res.id };
  }

  /** https://docs.shadeform.ai/api-reference/instances/instances-info ; statuses: https://docs.shadeform.ai/getting-started/concepts */
  async status(instanceId: string): Promise<InstanceStatus> {
    let i: ShadeInstance | null;
    try {
      i = (await this.call(`/instances/${encodeURIComponent(instanceId)}/info`, { method: "GET", op: "get instance" })) as ShadeInstance | null;
    } catch (e) {
      if (e instanceof ProviderError && / -> 404/.test(e.message)) return { state: "stopped" };
      throw e;
    }
    switch (i?.status) {
      case "active": {
        if (!i.ip) return { state: "provisioning" };
        const sshPort = i.port_forwards?.find((f) => f.internal_port === 22)?.external_port ?? i.ssh_port ?? 22;
        const urls: Record<string, string> = {};
        const httpPorts = (i.tags ?? []).map((t) => /^http:(\d+)$/.exec(t)?.[1]).filter(Boolean).map(Number);
        for (const p of httpPorts) {
          const mapped = i.port_forwards?.find((f) => f.internal_port === p)?.external_port ?? p;
          urls[p === 8888 ? "jupyter" : `http-${p}`] = `http://${i.ip}:${mapped}`;
        }
        return {
          state: "running",
          access: {
            ssh: `ssh ${i.ssh_user ?? "shadeform"}@${i.ip} -p ${sshPort}`,
            urls: Object.keys(urls).length ? urls : undefined,
            note: "SSH lands on the VM; the job container runs under docker there (docker ps).",
          },
        };
      }
      case "deleting":
      case "deleted":
        return { state: "stopped", error: i.status_details === "preempted" ? "preempted" : undefined };
      case "error":
        return { state: "failed", error: i.status_details || "instance error" };
      case "creating":
      case "pending_provider":
      case "pending":
        return { state: "provisioning" };
      default:
        // Unknown statuses: the API describes "an error state" generically.
        if (i?.status && /error|fail/i.test(i.status)) return { state: "failed", error: i.status_details || i.status };
        return { state: "provisioning" };
    }
  }

  /** GET /v1/instances: instances with this exact name that are not deleted or on their way out. */
  async findByName(name: string): Promise<string[]> {
    const data = (await this.call(`/instances`, { method: "GET", op: "list instances" })) as { instances?: Array<ShadeInstance & { name?: string }> | null } | null;
    if (!data || (data.instances != null && !Array.isArray(data.instances))) throw new ProviderError("shadeform list instances: unexpected response shape", true);
    return (data.instances ?? []).filter((i) => i.id && i.name === name && i.status !== "deleted" && i.status !== "deleting").map((i) => i.id!);
  }

  /**
   * Prepaid credit left: `GET /v1/account` -> { balance: "19.98", hourly_burn }. The endpoint is not in the public
   * OpenAPI file; confirmed against a live key (2026-12-21). Unknown shape -> undefined (shown as "unknown").
   */
  async balanceUsd(): Promise<number | undefined> {
    try {
      const a = (await this.call(`/account`, { method: "GET", op: "get account" })) as { balance?: string | number } | null;
      const v = Number(a?.balance);
      return a?.balance != null && Number.isFinite(v) ? v : undefined;
    } catch {
      return undefined;
    }
  }

  /** https://docs.shadeform.ai/api-reference/instances/instances-delete — 409 while still "creating" (retryable). */
  async stop(instanceId: string) {
    try {
      await this.call(`/instances/${encodeURIComponent(instanceId)}/delete`, { method: "POST", op: "delete instance" });
    } catch (e) {
      if (e instanceof ProviderError && / -> 404/.test(e.message)) return;
      if (e instanceof ProviderError && / -> 409/.test(e.message)) {
        throw new ProviderError(`shadeform delete instance: not deletable yet (probably still creating), retry later`, true);
      }
      throw e;
    }
  }
}

function parsePorts(ports: string[]): number[] {
  const out: number[] = [];
  for (const p of ports) {
    const n = Number.parseInt(p, 10);
    if (Number.isInteger(n) && n > 0 && n < 65536 && !out.includes(n)) out.push(n);
  }
  return out;
}

/** "type base64 [comment]" -> "type base64" for comparison. */
function normalizeKey(k: string): string {
  return k.trim().split(/\s+/).slice(0, 2).join(" ");
}

function fingerprintish(norm: string): string {
  const b = norm.split(" ")[1] ?? norm;
  return b.slice(-12).replace(/[^A-Za-z0-9]/g, "x");
}
