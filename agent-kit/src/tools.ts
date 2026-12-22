// The tools an AI agent gets: browse GPUs and prices, rent a machine, host an agent, watch and stop jobs.
// Reading needs nothing. Spending needs a Unitary SDK client and stays inside the limits you set.

export const DEFAULT_API = "https://api.unitary.cloud";
/** 1 CC is always $0.01. */
export const USD_PER_CC = 0.01;

type Hex = `0x${string}`;
export type Listing = { listingId: Hex; source: "provider" | "community"; provider: string; gpu: string; vramGb: number | null; region: string; available: boolean; ccPerMinute: string; ccPerHour: string };
export type Template = { id: string; minVramGb: number; sources: string[]; excludeGpu: string | null; ssh: boolean; models: Array<{ id: string; label: string; minVramGb: number; gated: boolean }> | null };
export type JobView = { jobId: string; status: string; kind: string; gpu: string | null; maxMinutes: number; usedMinutes: number; ccPerHour: string; autoRenew: boolean; lastError: string | null; ccBurned: string | null; ccRefunded: string | null };

/**
 * The part of the `@unitary/sdk` client the kit uses. A `Unitary` instance fits as it is, so pass yours:
 * `createUnitaryTools({ unitary })`.
 */
export interface UnitaryClient {
  readonly api: string;
  readonly address: string;
  listings(): Promise<Listing[]>;
  quote(listingId: Hex, minutes: number): Promise<{ cost: string; fromBonus: string; fromCredits: string }>;
  me(): Promise<{ credits: string; bonusAvailable: string; bonusLocked: string }>;
  jobs(): Promise<JobView[]>;
  job(jobId: string): Promise<JobView>;
  access(jobId: string): Promise<Record<string, unknown>>;
  rent(o: {
    listingId: Hex;
    minutes: number;
    kind?: "gpu" | "agent" | "ai";
    image?: string;
    template?: string;
    templateParams?: { model?: string; hfToken?: string };
    env?: Record<string, string>;
    byokKeyId?: string;
    sshPublicKey?: string;
    ports?: string[];
    autoRenew?: boolean;
  }): Promise<{ jobId: string; txHash: string }>;
  waitUntilRunning(jobId: string, timeoutMs?: number): Promise<Record<string, unknown>>;
  stop(jobId: string): Promise<unknown>;
  topUp(jobId: string, minutes: number): Promise<unknown>;
}

/** What the kit asks before it spends: return false to refuse. */
export type SpendRequest = { tool: string; action: "rent" | "extend" | "host_agent"; gpu: string | null; minutes: number; costCC: number; costUsd: number; args: Record<string, unknown> };

export type KitOptions = {
  /** A signed-in `@unitary/sdk` client. Leave it out for a read-only kit (prices and availability only). */
  unitary?: UnitaryClient;
  /** API address for the read-only tools. Default: the client's own, or https://api.unitary.cloud. */
  api?: string;
  /** The most CC this kit may lock in total (rentals and extensions together). Default 1,000 CC = $10. */
  maxSpendCC?: number;
  /** The longest single rental or extension, in minutes. Default 1,440 (one day). */
  maxMinutes?: number;
  /** Called before every spend. Use it to ask a person, or to apply your own rule. */
  approve?: (request: SpendRequest) => boolean | Promise<boolean>;
  /** Only these tools are offered, by name. Default: all the kit can run. */
  allow?: string[];
  /** SSH public key put on rented machines when the model does not give one. */
  sshPublicKey?: string;
  /** How long rent waits for the machine before returning its job id. Default 10 minutes; 0 returns at once. */
  waitMs?: number;
  fetch?: typeof fetch;
};

export type JsonSchema = { type: "object"; properties: Record<string, unknown>; required?: string[]; additionalProperties: false };
export type Tool = {
  name: string;
  description: string;
  parameters: JsonSchema;
  /** True when the tool only reads. False when it can lock or move credits, or stop a machine. */
  readOnly: boolean;
  execute: (args: Record<string, unknown>) => Promise<unknown>;
};

export class ToolError extends Error {}

// ---------------------------------------------------------------- argument checks

const str = (a: Record<string, unknown>, k: string): string | undefined => {
  const v = a[k];
  if (v === undefined || v === null || v === "") return undefined;
  if (typeof v !== "string") throw new ToolError(`${k} must be a string`);
  return v;
};
const num = (a: Record<string, unknown>, k: string): number | undefined => {
  const v = a[k];
  if (v === undefined || v === null) return undefined;
  const n = typeof v === "string" ? Number(v) : v;
  if (typeof n !== "number" || !Number.isFinite(n) || n < 0) throw new ToolError(`${k} must be a number, zero or above`);
  return n;
};
const required = <T>(v: T | undefined, k: string): T => {
  if (v === undefined) throw new ToolError(`${k} is required`);
  return v;
};
const jobId = (a: Record<string, unknown>) => {
  const v = String(required(a.job_id as string | number | undefined, "job_id"));
  if (!/^\d+$/.test(v)) throw new ToolError("job_id is the job's number, for example \"12\"");
  return v;
};
const minutesOf = (a: Record<string, unknown>, max: number) => {
  const m = required(num(a, "minutes"), "minutes");
  if (!Number.isInteger(m) || m < 1) throw new ToolError("minutes must be a whole number, 1 or more");
  if (m > max) throw new ToolError(`minutes is above this agent's limit of ${max} per rental`);
  return m;
};
const envOf = (a: Record<string, unknown>): Record<string, string> | undefined => {
  if (a.env === undefined || a.env === null) return undefined;
  if (typeof a.env !== "object" || Array.isArray(a.env)) throw new ToolError("env must be an object of NAME: value");
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(a.env as Record<string, unknown>)) {
    if (!/^[A-Z_][A-Z0-9_]{0,63}$/.test(k)) throw new ToolError(`env name "${k}" must be capitals, digits and underscores`);
    env[k] = String(v);
  }
  return Object.keys(env).length ? env : undefined;
};
const portsOf = (a: Record<string, unknown>): string[] | undefined => {
  if (a.ports === undefined || a.ports === null) return undefined;
  if (!Array.isArray(a.ports)) throw new ToolError("ports must be a list like [\"8080/http\"]");
  return a.ports.map((p) => {
    const v = /^\d{2,5}$/.test(String(p)) ? `${p}/http` : String(p);
    if (!/^\d{2,5}\/(tcp|http)$/.test(v)) throw new ToolError(`port "${p}" must look like 8080/http or 22/tcp`);
    return v;
  });
};

// ---------------------------------------------------------------- GPU choice

type GpuFilter = { search?: string; minVramGb?: number; maxUsdPerHour?: number; includeBusy?: boolean };
const usdPerHour = (l: Listing) => Number(l.ccPerHour) * USD_PER_CC;

/** Listings that match, cheapest first. */
export function filterListings(listings: Listing[], f: GpuFilter = {}): Listing[] {
  const words = (f.search ?? "").toLowerCase().split(/[\s,]+/).filter(Boolean);
  return listings
    .filter((l) => f.includeBusy || l.available)
    .filter((l) => words.every((w) => l.gpu.toLowerCase().includes(w)))
    .filter((l) => f.minVramGb === undefined || (l.vramGb ?? 0) >= f.minVramGb)
    .filter((l) => f.maxUsdPerHour === undefined || usdPerHour(l) <= f.maxUsdPerHour)
    .sort((a, b) => Number(a.ccPerMinute) - Number(b.ccPerMinute));
}

const templateFits = (t: Template, l: Listing) =>
  (l.vramGb ?? 0) >= t.minVramGb && t.sources.includes(l.source) && !(t.excludeGpu && new RegExp(t.excludeGpu, "i").test(l.gpu));

const gpuView = (l: Listing) => ({ gpu: l.gpu, listing_id: l.listingId, vram_gb: l.vramGb, usd_per_hour: round(usdPerHour(l)), cc_per_hour: Number(l.ccPerHour), source: l.source, available: l.available });
const round = (n: number, d = 4) => Math.round(n * 10 ** d) / 10 ** d;

const GPU_ARGS = {
  gpu: { type: "string", description: "GPU to look for, by words in its name: \"4090\", \"rtx 4090\", \"h100\". The cheapest free match is used." },
  listing_id: { type: "string", description: "Exact listing id (0x…) from unitary_list_gpus. Use it instead of gpu to pin one machine type." },
  min_vram_gb: { type: "number", description: "Least GPU memory needed, in GB." },
  max_usd_per_hour: { type: "number", description: "Highest price to accept, in US dollars per hour." },
};

// ---------------------------------------------------------------- the kit

export type Kit = {
  /** The tools, ready to adapt to any model API. */
  readonly tools: Tool[];
  /** CC locked by this kit so far (rentals and extensions). Refunds for unused minutes are not subtracted. */
  readonly spentCC: number;
  /** Runs one tool by name. Never throws: a failure comes back as `{ error }` so the model can read it and react. */
  call(name: string, args?: Record<string, unknown> | string): Promise<unknown>;
};

export function createUnitaryTools(opts: KitOptions = {}): Kit {
  const u = opts.unitary;
  const api = (opts.api ?? u?.api ?? DEFAULT_API).replace(/\/+$/, "");
  const fetchImpl = opts.fetch ?? fetch;
  const maxSpend = opts.maxSpendCC ?? 1000;
  const maxMinutes = opts.maxMinutes ?? 1440;
  const waitMs = opts.waitMs ?? 10 * 60_000;
  let spent = 0;
  /** What each rental opened here counted against the limit, so a rental that never started can give it back. */
  const counted = new Map<string, number>();
  /** A cancelled rental was refunded in full: it no longer counts against this agent's limit. Returns true if it gave room back. */
  const giveBack = (j: JobView): boolean => {
    const cost = counted.get(j.jobId);
    if (j.status !== "cancelled" || cost === undefined) return false;
    counted.delete(j.jobId);
    spent = Math.max(0, spent - cost);
    return true;
  };

  async function get<T>(path: string, body?: unknown): Promise<T> {
    const res = await fetchImpl(api + path, {
      method: body === undefined ? "GET" : "POST",
      headers: body === undefined ? {} : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string | { message?: string } };
    if (!res.ok) throw new ToolError((typeof data.error === "object" ? data.error?.message : data.error) ?? `Unitary API answered ${res.status}`);
    return data as T;
  }
  const listings = () => get<Listing[]>("/v1/listings");
  const templates = () => get<Template[]>("/v1/templates");
  const wallet = (): UnitaryClient => {
    if (!u) throw new ToolError("this tool needs a wallet, and the kit was created without one");
    return u;
  };

  async function pick(a: Record<string, unknown>, template?: Template): Promise<Listing> {
    const all = await listings();
    const id = str(a, "listing_id");
    if (id) {
      const exact = all.find((l) => l.listingId.toLowerCase() === id.toLowerCase());
      if (!exact) throw new ToolError(`no listing with id ${id}; call unitary_list_gpus to see what is on offer`);
      return exact;
    }
    let pool = filterListings(all, { search: str(a, "gpu"), minVramGb: num(a, "min_vram_gb"), maxUsdPerHour: num(a, "max_usd_per_hour") });
    if (template) pool = pool.filter((l) => templateFits(template, l));
    if (!pool.length) throw new ToolError("no free GPU matches; call unitary_list_gpus to see what is on offer");
    return pool[0];
  }

  /** Every spend goes through here: price it, hold it to the limits, ask, then count it. */
  async function spend<T>(req: Omit<SpendRequest, "costUsd">, run: () => Promise<T>): Promise<T> {
    if (spent + req.costCC > maxSpend) {
      throw new ToolError(`this would lock ${round(req.costCC, 2)} CC, and only ${round(maxSpend - spent, 2)} CC of this agent's ${maxSpend} CC limit is left`);
    }
    spent += req.costCC; // reserved before anything is awaited, so two calls at once cannot both fit under the limit
    try {
      if (opts.approve && !(await opts.approve({ ...req, costUsd: round(req.costCC * USD_PER_CC) }))) throw new ToolError("the spend was not approved");
      return await run();
    } catch (e) {
      spent -= req.costCC;
      throw e;
    }
  }

  async function open(tool: string, action: "rent" | "host_agent", a: Record<string, unknown>, listing: Listing, spec: Parameters<UnitaryClient["rent"]>[0]) {
    const c = wallet();
    const q = await c.quote(listing.listingId, spec.minutes);
    const costCC = Number(q.cost);
    const r = await spend({ tool, action, gpu: listing.gpu, minutes: spec.minutes, costCC, args: a }, () => c.rent(spec));
    counted.set(r.jobId, costCC);
    const base = { job_id: r.jobId, gpu: listing.gpu, minutes: spec.minutes, cost_cc: costCC, cost_usd: round(costCC * USD_PER_CC), tx: r.txHash };
    if (a.wait === false || waitMs === 0) return { ...base, status: "starting", next: "call unitary_job_status until it is running" };
    try {
      const access = await c.waitUntilRunning(r.jobId, waitMs);
      return { ...base, status: "running", access };
    } catch (e) {
      // Already cancelled: everything was refunded, so it does not count against the limit either.
      const now = await c.job(r.jobId).catch(() => undefined);
      if (now && giveBack(now)) {
        return { ...base, status: "cancelled", detail: "the machine could not be started; all credits were refunded and this agent's limit was given back", limit_left_cc: round(maxSpend - spent, 2), next: "try another GPU" };
      }
      // The credits are already locked: say so, and say what happens to them.
      return { ...base, status: "not_running_yet", detail: (e as Error).message, next: "call unitary_job_status; a machine that never starts is cancelled and refunded in full" };
    }
  }

  const tools: Tool[] = [
    {
      name: "unitary_list_gpus",
      description: "List GPUs for rent on Unitary with live prices, cheapest first. Prices are per hour; billing is per minute. Free to call.",
      readOnly: true,
      parameters: {
        type: "object",
        properties: {
          search: { type: "string", description: "Words in the GPU name, for example \"4090\" or \"a100\"." },
          min_vram_gb: GPU_ARGS.min_vram_gb,
          max_usd_per_hour: GPU_ARGS.max_usd_per_hour,
          include_busy: { type: "boolean", description: "Also list machines that are rented out right now." },
          limit: { type: "number", description: "How many to return. Default 15." },
        },
        additionalProperties: false,
      },
      execute: async (a) => {
        const all = filterListings(await listings(), { search: str(a, "search"), minVramGb: num(a, "min_vram_gb"), maxUsdPerHour: num(a, "max_usd_per_hour"), includeBusy: a.include_busy === true });
        const limit = Math.max(1, Math.min(100, num(a, "limit") ?? 15));
        return { count: all.length, gpus: all.slice(0, limit).map(gpuView) };
      },
    },
    {
      name: "unitary_best_gpu_for_budget",
      description:
        "The strongest GPUs a budget can pay for, for a given time: every free machine whose full cost fits, most GPU memory first, then cheapest. Use this to choose what to rent when the user gives a budget. Free to call.",
      readOnly: true,
      parameters: {
        type: "object",
        properties: {
          budget_usd: { type: "number", description: "The most to spend on this rental, in US dollars." },
          minutes: { type: "number", description: "How long the machine is needed, in minutes." },
          min_vram_gb: GPU_ARGS.min_vram_gb,
          template: { type: "string", description: "Only machines that can run this one-click setup: jupyter, comfyui or llm." },
          limit: { type: "number", description: "How many to return. Default 5." },
        },
        required: ["budget_usd", "minutes"],
        additionalProperties: false,
      },
      execute: async (a) => {
        const budget = required(num(a, "budget_usd"), "budget_usd");
        const minutes = minutesOf(a, 43_200);
        const templateId = str(a, "template");
        const tpl = templateId ? (await templates()).find((t) => t.id === templateId) : undefined;
        if (templateId && !tpl) throw new ToolError(`no template "${templateId}"; call unitary_list_templates`);
        const seen = new Set<string>();
        const fits = filterListings(await listings(), { minVramGb: num(a, "min_vram_gb") })
          .filter((l) => !tpl || templateFits(tpl, l))
          .map((l) => ({ l, costCC: Number(l.ccPerMinute) * minutes }))
          .filter((x) => x.costCC * USD_PER_CC <= budget + 1e-9)
          // cheapest first already, so the first of each GPU name is its best price
          .filter((x) => (seen.has(x.l.gpu) ? false : (seen.add(x.l.gpu), true)))
          .sort((x, y) => (y.l.vramGb ?? 0) - (x.l.vramGb ?? 0) || x.costCC - y.costCC);
        const limit = Math.max(1, Math.min(20, num(a, "limit") ?? 5));
        if (!fits.length) return { count: 0, gpus: [], note: `nothing free fits $${budget} for ${minutes} minutes; try fewer minutes or a larger budget` };
        return { count: fits.length, gpus: fits.slice(0, limit).map((x) => ({ ...gpuView(x.l), minutes, cost_cc: round(x.costCC, 2), cost_usd: round(x.costCC * USD_PER_CC) })) };
      },
    },
    {
      name: "unitary_quote",
      description: "Exact cost of renting a GPU for a number of minutes, before spending anything. Free to call.",
      readOnly: true,
      parameters: { type: "object", properties: { ...GPU_ARGS, minutes: { type: "number", description: "Minutes to prepay. Unused minutes are refunded when the job stops." } }, required: ["minutes"], additionalProperties: false },
      execute: async (a) => {
        const minutes = minutesOf(a, 43_200);
        const l = await pick(a);
        const q = await get<{ cost: string }>("/v1/quote", { listingId: l.listingId, minutes });
        return { ...gpuView(l), minutes, cost_cc: Number(q.cost), cost_usd: round(Number(q.cost) * USD_PER_CC) };
      },
    },
    {
      name: "unitary_list_templates",
      description: "One-click setups a rental can start from: jupyter (PyTorch notebook), comfyui (image generation), llm (an OpenAI-compatible API serving an open model). Free to call.",
      readOnly: true,
      parameters: { type: "object", properties: {}, additionalProperties: false },
      execute: async () => (await templates()).map((t) => ({ id: t.id, min_vram_gb: t.minVramGb, ssh: t.ssh, models: t.models?.map((m) => ({ id: m.id, min_vram_gb: m.minVramGb, needs_hf_token: m.gated })) ?? null })),
    },
    {
      name: "unitary_list_ai_models",
      description: "Hosted AI models on Unitary and their price per 1M tokens. Free to call.",
      readOnly: true,
      parameters: { type: "object", properties: {}, additionalProperties: false },
      execute: async () => {
        const { data } = await get<{ data: Array<{ id: string; name: string; context_window: number; cc_per_million_input_tokens: number; cc_per_million_output_tokens: number }> }>("/v1/ai/models");
        return data.map((m) => ({ id: m.id, name: m.name, context_window: m.context_window, usd_per_million_input_tokens: round(m.cc_per_million_input_tokens * USD_PER_CC), usd_per_million_output_tokens: round(m.cc_per_million_output_tokens * USD_PER_CC) }));
      },
    },
    {
      name: "unitary_balance",
      description: "Credits this agent's wallet holds, and how much of its spending limit is left. 1 CC = $0.01.",
      readOnly: true,
      parameters: { type: "object", properties: {}, additionalProperties: false },
      execute: async () => {
        const me = await wallet().me();
        return { wallet: wallet().address, credits_cc: Number(me.credits), bonus_credits_cc: Number(me.bonusAvailable), usd_value: round((Number(me.credits) + Number(me.bonusAvailable)) * USD_PER_CC), limit_left_cc: round(maxSpend - spent, 2) };
      },
    },
    {
      name: "unitary_rent_gpu",
      description:
        "Rent a GPU machine and wait until it is running. Locks the credits for the prepaid minutes; unused minutes are refunded when the job is stopped, and a machine that never starts is refunded in full. Returns the job id and how to reach the machine (SSH command, links). Always stop the job when the work is done.",
      readOnly: false,
      parameters: {
        type: "object",
        properties: {
          ...GPU_ARGS,
          minutes: { type: "number", description: "Minutes to prepay." },
          template: { type: "string", description: "Optional one-click setup: jupyter, comfyui or llm. Leave image and ports out when you use one." },
          model: { type: "string", description: "For the llm template: the model to serve, from unitary_list_templates." },
          image: { type: "string", description: "Optional container image to run instead of the default." },
          ports: { type: "array", items: { type: "string" }, description: "Ports to open, like \"8080/http\" or \"22/tcp\"." },
          env: { type: "object", description: "Environment variables for the container, NAME: value." },
          ssh_public_key: { type: "string", description: "SSH public key to put on the machine." },
          auto_renew: { type: "boolean", description: "Keep topping up from the wallet when time runs low. Default false." },
          wait: { type: "boolean", description: "Wait for the machine to be running. Default true." },
          retry_other_gpus: { type: "boolean", description: "If the machine cannot start, try up to two other GPUs with at least the same memory and at most twice the price. Default true." },
        },
        required: ["minutes"],
        additionalProperties: false,
      },
      execute: async (a) => {
        const minutes = minutesOf(a, maxMinutes);
        const templateId = str(a, "template");
        const tpl = templateId ? (await templates()).find((t) => t.id === templateId) : undefined;
        if (templateId && !tpl) throw new ToolError(`no template "${templateId}"; call unitary_list_templates`);
        if (tpl && (a.image || a.ports)) throw new ToolError("a template sets the image and ports itself: leave them out");
        const model = str(a, "model");
        if (model && tpl?.id !== "llm") throw new ToolError("model goes with the llm template");
        const listing = await pick(a, tpl);
        const rentOn = (l: Listing) =>
          open("unitary_rent_gpu", "rent", a, l, {
            listingId: l.listingId,
            minutes,
            kind: "gpu",
            image: str(a, "image"),
            template: tpl?.id,
            templateParams: model ? { model } : undefined,
            env: envOf(a),
            ports: portsOf(a),
            sshPublicKey: !tpl || tpl.ssh ? (str(a, "ssh_public_key") ?? opts.sshPublicKey) : undefined,
            autoRenew: a.auto_renew === true,
          });
        let result: Awaited<ReturnType<typeof open>> & { retry_stopped?: string } = await rentOn(listing);
        // A machine that could not start was refunded in full. Try up to two other free GPUs with at least the same
        // memory and at most twice the price, cheapest first. Each one is a new spend: same limit, same approval.
        const tried: Array<{ gpu: string; job_id: string; outcome: string }> = [];
        const used = new Set([listing.listingId]);
        while (result.status === "cancelled" && a.retry_other_gpus !== false && tried.length < 2) {
          tried.push({ gpu: result.gpu, job_id: result.job_id, outcome: "could not start; refunded in full" });
          const next = filterListings(await listings(), { minVramGb: listing.vramGb || undefined, maxUsdPerHour: num(a, "max_usd_per_hour") }).find(
            (l) => !used.has(l.listingId) && (!tpl || templateFits(tpl, l)) && Number(l.ccPerHour) <= Number(listing.ccPerHour) * 2,
          );
          if (!next) break;
          used.add(next.listingId);
          try {
            result = await rentOn(next);
          } catch (e) {
            result = { ...result, retry_stopped: `${next.gpu} was not rented: ${(e as Error).message}` };
            break;
          }
        }
        return tried.length ? { ...result, tried_first: tried } : result;
      },
    },
    {
      name: "unitary_host_agent",
      description: "Run a container image nonstop on Unitary, for example an AI agent or a bot. Locks the credits for the prepaid minutes, refunded for unused time on stop. Returns the job id.",
      readOnly: false,
      parameters: {
        type: "object",
        properties: {
          image: { type: "string", description: "Container image to run, for example ghcr.io/you/agent:latest." },
          minutes: { type: "number", description: "Minutes to prepay. 1440 is one day." },
          ...GPU_ARGS,
          ports: { type: "array", items: { type: "string" }, description: "Ports to open, like \"8080/http\"." },
          env: { type: "object", description: "Environment variables for the container, NAME: value." },
          llm_key_id: { type: "string", description: "Id of an LLM key connected to this wallet, injected into the container." },
          auto_renew: { type: "boolean", description: "Keep it running by topping up from the wallet. Default true." },
          wait: { type: "boolean", description: "Wait for it to be running. Default true." },
        },
        required: ["image", "minutes"],
        additionalProperties: false,
      },
      execute: async (a) => {
        const image = required(str(a, "image"), "image");
        if (!/^[\w./:@-]{3,300}$/.test(image)) throw new ToolError("image is not a container image name");
        const minutes = minutesOf(a, maxMinutes);
        const listing = await pick(a);
        return open("unitary_host_agent", "host_agent", a, listing, {
          listingId: listing.listingId,
          minutes,
          kind: "agent",
          image,
          env: envOf(a),
          ports: portsOf(a),
          byokKeyId: str(a, "llm_key_id"),
          sshPublicKey: opts.sshPublicKey,
          autoRenew: a.auto_renew !== false,
        });
      },
    },
    {
      name: "unitary_list_jobs",
      description: "This wallet's rentals, newest first, with their status and minutes used.",
      readOnly: true,
      parameters: { type: "object", properties: { only_running: { type: "boolean", description: "Leave out jobs that have ended." } }, additionalProperties: false },
      execute: async (a) => {
        const js = await wallet().jobs();
        return js.filter((j) => a.only_running !== true || ["opened", "provisioning", "running"].includes(j.status)).map(jobView);
      },
    },
    {
      name: "unitary_job_status",
      description: "Status of one rental. When it is running, also how to reach the machine (SSH command, links).",
      readOnly: true,
      parameters: { type: "object", properties: { job_id: { type: "string", description: "The job's number." } }, required: ["job_id"], additionalProperties: false },
      execute: async (a) => {
        const c = wallet();
        const j = await c.job(jobId(a));
        if (giveBack(j)) return { ...jobView(j), note: "never started: all credits were refunded and this agent's limit was given back", limit_left_cc: round(maxSpend - spent, 2) };
        return j.status === "running" ? { ...jobView(j), access: await c.access(j.jobId) } : jobView(j);
      },
    },
    {
      name: "unitary_extend_job",
      description: "Add prepaid minutes to a running rental from the wallet.",
      readOnly: false,
      parameters: { type: "object", properties: { job_id: { type: "string", description: "The job's number." }, minutes: { type: "number", description: "Minutes to add." } }, required: ["job_id", "minutes"], additionalProperties: false },
      execute: async (a) => {
        const c = wallet();
        const id = jobId(a);
        const minutes = minutesOf(a, maxMinutes);
        const j = await c.job(id);
        if (j.status !== "running") throw new ToolError(`job ${id} is ${j.status}, so it cannot be extended`);
        const costCC = (Number(j.ccPerHour) / 60) * minutes;
        await spend({ tool: "unitary_extend_job", action: "extend", gpu: j.gpu, minutes, costCC, args: a }, () => c.topUp(id, minutes));
        return { job_id: id, added_minutes: minutes, cost_cc: round(costCC, 2), cost_usd: round(costCC * USD_PER_CC) };
      },
    },
    {
      name: "unitary_stop_job",
      description: "Stop a rental. The machine is shut down and the unused prepaid minutes go back to the wallet. Do this as soon as the work is done.",
      readOnly: false,
      parameters: { type: "object", properties: { job_id: { type: "string", description: "The job's number." } }, required: ["job_id"], additionalProperties: false },
      execute: async (a) => {
        const id = jobId(a);
        await wallet().stop(id);
        return { job_id: id, status: "stopping", note: "unused minutes are refunded when the receipt is written" };
      },
    },
  ];

  const offered = tools.filter((t) => (u || NO_WALLET.has(t.name)) && (!opts.allow || opts.allow.includes(t.name)));
  const unknown = (opts.allow ?? []).filter((n) => !tools.some((t) => t.name === n));
  if (unknown.length) throw new Error(`createUnitaryTools: no such tool in allow: ${unknown.join(", ")}`);

  return {
    tools: offered,
    get spentCC() {
      return round(spent, 6);
    },
    async call(name, args = {}) {
      const tool = offered.find((t) => t.name === name);
      if (!tool) return { error: `unknown tool "${name}"` };
      try {
        const parsed = typeof args === "string" ? (args.trim() ? JSON.parse(args) : {}) : args;
        if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw new ToolError("arguments must be a JSON object");
        const extra = Object.keys(parsed).filter((k) => !(k in tool.parameters.properties));
        if (extra.length) throw new ToolError(`unknown argument: ${extra.join(", ")}`);
        return await tool.execute(parsed as Record<string, unknown>);
      } catch (e) {
        return { error: e instanceof SyntaxError ? "arguments are not valid JSON" : ((e as Error).message ?? String(e)) };
      }
    },
  };
}

const NO_WALLET = new Set(["unitary_list_gpus", "unitary_best_gpu_for_budget", "unitary_quote", "unitary_list_templates", "unitary_list_ai_models"]);

const jobView = (j: JobView) => ({
  job_id: j.jobId,
  status: j.status,
  kind: j.kind,
  gpu: j.gpu,
  minutes_used: j.usedMinutes,
  minutes_prepaid: j.maxMinutes,
  cc_per_hour: Number(j.ccPerHour),
  auto_renew: j.autoRenew,
  ...(j.lastError ? { last_error: j.lastError } : {}),
  ...(j.ccBurned ? { spent_cc: Number(j.ccBurned), refunded_cc: Number(j.ccRefunded ?? 0) } : {}),
});
