import { randomUUID } from "node:crypto";
import type { InstanceStatus, LaunchSpec, Offer, ProviderAdapter } from "./types.ts";

/**
 * In-memory provider for local development and end-to-end tests.
 * Instances become "running" shortly after creation. Image names containing "fail" never start.
 */
export class MockProvider implements ProviderAdapter {
  readonly id = "mock";
  private instances = new Map<string, { spec: LaunchSpec; createdAt: number; stopped: boolean }>();
  private bootMs: number;

  constructor(bootMs = 1500) {
    this.bootMs = bootMs;
  }

  async listOffers(): Promise<Offer[]> {
    return [
      { providerRef: "mock-h100", gpuName: "H100 80GB", vramGb: 80, region: "us-east", costUsdPerHour: 2.5, available: true },
      { providerRef: "mock-a100", gpuName: "A100 80GB", vramGb: 80, region: "eu-west", costUsdPerHour: 1.4, available: true },
      { providerRef: "mock-l40s", gpuName: "L40S 48GB", vramGb: 48, region: "us-west", costUsdPerHour: 0.9, available: true },
      { providerRef: "mock-4090", gpuName: "RTX 4090 24GB", vramGb: 24, region: "us-east", costUsdPerHour: 0.4, available: true },
      { providerRef: "mock-cpu", gpuName: "CPU agent (4 vCPU)", vramGb: 0, region: "us-east", costUsdPerHour: 0.05, available: true },
    ];
  }

  async create(spec: LaunchSpec) {
    const instanceId = `mock-${randomUUID()}`;
    this.instances.set(instanceId, { spec, createdAt: Date.now(), stopped: false });
    return { instanceId };
  }

  async status(instanceId: string): Promise<InstanceStatus> {
    const i = this.instances.get(instanceId);
    if (!i) return { state: "failed", error: "unknown instance" };
    if (i.stopped) return { state: "stopped" };
    if (i.spec.image.includes("fail")) return { state: "failed", error: "image failed to start" };
    if (Date.now() - i.createdAt < this.bootMs) return { state: "provisioning" };
    return {
      state: "running",
      access: {
        ssh: `ssh root@127.0.0.1 -p 2${instanceId.slice(5, 9).replace(/\D/g, "0")}`,
        urls: { jupyter: `http://127.0.0.1:8888/?token=${instanceId.slice(-8)}` },
        note: "mock instance",
      },
    };
  }

  async stop(instanceId: string) {
    const i = this.instances.get(instanceId);
    if (i) i.stopped = true;
  }
}
