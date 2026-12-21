export type Offer = {
  /** Provider's id for this GPU / instance type, e.g. RunPod gpuTypeId or Shadeform shade_instance_type. */
  providerRef: string;
  gpuName: string;
  vramGb: number;
  region: string;
  costUsdPerHour: number;
  available: boolean;
};

export type LaunchSpec = {
  jobId: string;
  /** Machine name at the provider. Unique per chain + escrow + job, so a machine can be found again by name. */
  name: string;
  kind: "gpu" | "agent" | "ai";
  image: string;
  env: Record<string, string>;
  ports: string[]; // e.g. ["22/tcp", "8888/http"]
  /** Arguments for the image's entrypoint (Docker CMD). Unset: the image's own default. */
  cmd?: string[];
  /** Shared memory (/dev/shm) the container needs, in GB. Unset: the provider's default. */
  shmGb?: number;
  sshPublicKey?: string;
  providerRef: string;
  region: string;
  nodeId?: string;
};

export type InstanceState = "provisioning" | "running" | "stopped" | "failed";

export type Access = {
  ssh?: string; // e.g. "ssh root@1.2.3.4 -p 22022"
  urls?: Record<string, string>; // e.g. { jupyter: "https://..." }
  note?: string;
};

export type InstanceStatus = {
  state: InstanceState;
  access?: Access;
  error?: string;
};

export interface ProviderAdapter {
  readonly id: string;
  listOffers(): Promise<Offer[]>;
  create(spec: LaunchSpec): Promise<{ instanceId: string }>;
  status(instanceId: string): Promise<InstanceStatus>;
  stop(instanceId: string): Promise<void>;
  /**
   * Ids of machines with exactly this name that still exist (and may be billing). Lets the orchestrator find a
   * machine whose create answer was lost, instead of starting a second one or leaving it running unpaid for.
   */
  findByName?(name: string): Promise<string[]>;
  /** Prepaid USD left in our account at this provider, if the provider exposes it. */
  balanceUsd?(): Promise<number | undefined>;
}

export class ProviderError extends Error {
  readonly retryable: boolean;
  constructor(message: string, retryable: boolean) {
    super(message);
    this.retryable = retryable;
  }
}

export async function fetchJson(url: string, init: RequestInit & { timeoutMs?: number } = {}): Promise<unknown> {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(init.timeoutMs ?? 20_000) });
  const text = await res.text();
  if (!res.ok) {
    const retryable = res.status >= 500 || res.status === 429;
    throw new ProviderError(`${init.method ?? "GET"} ${new URL(url).pathname} -> ${res.status}: ${text.slice(0, 300)}`, retryable);
  }
  return text ? JSON.parse(text) : {};
}
