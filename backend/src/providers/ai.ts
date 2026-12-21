import { fetchJson, type InstanceStatus, type LaunchSpec, type Offer, type ProviderAdapter } from "./types.ts";

/**
 * AI models (LLM inference through the AI gateway). There is no machine to start: a job on the AI listing is a
 * prepaid budget, "running" from the moment it is opened until it is closed. Requests are served and metered by
 * services/ai.ts. Being a provider gives the budget the normal job lifecycle (open, settle, close, refund,
 * force-close) and puts the gateway's prepaid balance in the funding monitor.
 */
export class AiProvider implements ProviderAdapter {
  readonly id = "ai";
  private url: string;
  private key: string;

  constructor(url: string, key: string) {
    this.url = url.replace(/\/+$/, "");
    this.key = key;
  }

  async listOffers(): Promise<Offer[]> {
    return [];
  }

  async create(spec: LaunchSpec) {
    return { instanceId: `ai-${spec.jobId}` };
  }

  async status(): Promise<InstanceStatus> {
    return { state: "running", access: { note: "AI models budget" } };
  }

  async stop() {}

  async balanceUsd(): Promise<number | undefined> {
    try {
      const r = (await fetchJson(`${this.url}/credits`, { headers: { authorization: `Bearer ${this.key}` }, timeoutMs: 10_000 })) as { balance?: string };
      const n = Number(r.balance);
      return Number.isFinite(n) ? n : undefined;
    } catch {
      return undefined;
    }
  }
}
