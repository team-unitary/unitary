/**
 * @unitary/sdk: rent GPUs and host agents with Unitary Compute Credits (CC) from any TS/JS app or AI agent.
 *
 *   const u = new Unitary({ api: "https://api.unitary.example", wallet });   // viem WalletClient with an account
 *   await u.signIn();
 *   const gpus = await u.listings();
 *   const job = await u.rent({ listingId: gpus[0].listingId, minutes: 60, kind: "gpu", sshPublicKey });
 *   const access = await u.waitUntilRunning(job.jobId);
 *   await u.stop(job.jobId);
 *
 * AI models, paid from a locked credit budget (unused credits come back when you close it):
 *   const budget = await u.ai.lock(500);                       // lock 500 CC
 *   const r = await u.ai.chat({ model: "anthropic/claude-sonnet-5.5", messages: [{ role: "user", content: "hi" }] });
 *   await u.stop(budget.jobId);
 * Or use any OpenAI client: baseURL `${api}/v1/ai`, apiKey from u.ai.createKey().
 */
import { createPublicClient, http, parseAbi, parseEventLogs, type Address, type Hex, type PublicClient, type WalletClient } from "viem";

const ESCROW_ABI = parseAbi([
  "function openJob(bytes32 listingId, uint64 maxMinutes, bytes32 specRef) returns (uint256)",
  "function topUp(uint256 jobId, uint64 mins)",
  "function requestClose(uint256 jobId)",
  "function forceClose(uint256 jobId)",
  "event JobOpened(uint256 indexed jobId, address indexed user, bytes32 indexed listingId, bytes32 specRef, uint256 nodeId, uint256 ratePerMinute, uint64 maxMinutes, uint256 bonusLocked, uint256 ccLocked)",
]);
const ERC20_ABI = parseAbi([
  "function approve(address spender, uint256 amount) returns (bool)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function transfer(address to, uint256 amount) returns (bool)",
]);
const VAULT_ABI = parseAbi(["function buyWithUSDG(uint256 usdgAmount)"]);
const AGENT_VAULT_ABI = parseAbi([
  "function deposit(uint256 amount)",
  "function withdraw(uint256 amount)",
  "function balanceOf(address owner) view returns (uint256)",
  "function requestClose(uint256 jobId)",
  "function forceClose(uint256 jobId)",
]);
const ROUTER_ABI = parseAbi([
  "function buyWithToken(address token, uint256 amountIn, uint256 minUsdgOut, address target, bytes swapData, address recipient, uint256 deadline)",
  "function buyWithETH(uint256 minUsdgOut, address target, bytes swapData, address recipient, uint256 deadline) payable",
]);

export type Listing = {
  listingId: Hex;
  source: "provider" | "community";
  provider: string;
  gpu: string;
  vramGb: number | null;
  region: string;
  nodeId: string;
  available: boolean;
  ccPerMinute: string;
  ccPerHour: string;
};
export type Job = {
  jobId: string;
  status: "opened" | "provisioning" | "running" | "stopping" | "closed" | "cancelled" | "failed";
  kind: "gpu" | "agent" | "ai";
  gpu: string | null;
  maxMinutes: number;
  usedMinutes: number;
  settledMinutes: number;
  ccPerHour: string;
  autoRenew: boolean;
  /** Rented by your agent from its spending limit (AgentVault). */
  viaAgent?: boolean;
  /** One-click template the job was started from, if any. */
  template?: string | null;
  lastError: string | null;
  ccBurned: string | null;
  bonusUsed: string | null;
  ccRefunded: string | null;
  closedTx: string | null;
};
/** Ready-made links and secrets of a job started from a one-click template. */
export type TemplateAccess =
  | { id: "jupyter"; url?: string }
  | { id: "comfyui"; url?: string; jupyterUrl?: string }
  | { id: "llm"; baseUrl?: string; apiKey?: string; model?: string };
export type Access = { ssh?: string; urls?: Record<string, string>; note?: string; template?: TemplateAccess };
/** A one-click template, as templates() lists it. */
export type Template = {
  id: "jupyter" | "comfyui" | "llm";
  image: string;
  ports: string[];
  minVramGb: number;
  sources: Array<"provider" | "community">;
  excludeGpu: string | null;
  ssh: boolean;
  models: Array<{ id: string; label: string; minVramGb: number; gated: boolean }> | null;
  customModelMinVramGb: number | null;
};
export type RentOptions = {
  listingId: Hex;
  minutes: number;
  kind?: "gpu" | "agent" | "ai";
  image?: string;
  /**
   * One-click template: "jupyter", "comfyui" or "llm" (see templates()). It sets the image and ports, so leave
   * `image` and `ports` out. For "llm", pass the model in `templateParams`; the API address and key come back
   * in access().template once the job runs.
   */
  template?: Template["id"];
  templateParams?: { model?: string; hfToken?: string };
  env?: Record<string, string>;
  /** id from keys() — your own LLM key is injected into the container (BYOK). */
  byokKeyId?: string;
  sshPublicKey?: string;
  ports?: string[];
  autoRenew?: boolean;
};

export type AiModel = {
  id: string;
  owned_by: string;
  name: string;
  context_window: number;
  max_output_tokens: number;
  /** Price in CC (1 CC = $0.01) per 1M tokens, margin included. */
  cc_per_million_input_tokens: number;
  cc_per_million_output_tokens: number;
};
export type AutomationSchedule =
  | { kind: "once"; at: string }
  | { kind: "interval"; everyMinutes: number }
  | { kind: "daily"; times: string[]; weekdays?: number[]; monthDays?: number[] };
export type AutomationRun = {
  id: string;
  startedBy: "schedule" | "manual";
  /** quiet = the agent ran and had nothing to report (a watch whose condition was not met). */
  status: "running" | "ok" | "quiet" | "failed";
  output: string | null;
  error: string | null;
  steps: Array<{ tool: string; detail?: string; ok: boolean }>;
  startedAt: string;
  finishedAt: string | null;
  /** CC charged to the AI budget for this run. */
  cost: string;
};
export type Automation = {
  /** May use the spending limit without a signature: your request asked to rent or keep a machine running. */
  canSpend?: boolean;
  id: string;
  name: string;
  summary: string;
  prompt: string;
  /** The instructions the agent wrote for itself. */
  task: string;
  schedule: AutomationSchedule;
  timezone: string;
  model: string;
  status: "active" | "paused" | "done";
  pausedReason: "user" | "budget" | "failures" | null;
  canStopMachines: boolean;
  webhookHost: string | null;
  running: boolean;
  nextRunAt: string | null;
  lastRunAt: string | null;
  runCount: number;
  createdAt: string;
  lastRun: AutomationRun | null;
};
/** Something an agent prepared that only your wallet can finish. Prices are the current ones. */
export type AutomationProposal = {
  id: string;
  automationId: string;
  automationName: string;
  kind: "rent" | "extend" | "buy";
  /** kind "buy": credits to buy, the token to pay with and roughly how much of it (priced exactly at signing). */
  credits: string | null;
  payToken: string | null;
  payAmount: string | null;
  listingId: string | null;
  jobId: string | null;
  gpu: string | null;
  vramGb: number | null;
  minutes: number;
  template: "jupyter" | "comfyui" | null;
  reason: string | null;
  ccPerHour: string | null;
  cost: string | null;
  /** false when the GPU sold out or the machine stopped since the agent prepared it. */
  ready: boolean;
  createdAt: string;
  expiresAt: string;
};
export type AutomationList = {
  proposals: AutomationProposal[];
  /** Credits (CC) the agent may still spend without a signature; null when the network has no AgentVault. */
  agentLimit: { vault: string; balance: string } | null;
  enabled: boolean;
  allowed: boolean;
  budgetLeft: string;
  spent: string;
  models: Array<{ id: string; name: string }>;
  defaultModel: string | null;
  limits: { max: number; minIntervalMinutes: number; maxCreditsPerRun: number };
  items: Automation[];
};

export type AiAccount = {
  enabled: boolean;
  allowed: boolean;
  listingId: Hex;
  autoRenewCC: number;
  budgets: Array<{ jobId: string; budget: string; spent: string; remaining: string; autoRenew: boolean }>;
  totals: { requests: number; spent: string };
  usage: Array<{ jobId: string; model: string; inputTokens: number; outputTokens: number; cost: string; at: string }>;
  keys: Array<{ id: string; last4: string; label: string | null; created_at: string }>;
};
export type ChatMessage = { role: "system" | "user" | "assistant" | "tool"; content: unknown; [k: string]: unknown };
export type ChatRequest = { model: string; messages: ChatMessage[]; max_tokens?: number; temperature?: number; [k: string]: unknown };
export type ChatResponse = {
  id: string;
  model: string;
  choices: Array<{ index: number; message: { role: string; content: string | null; [k: string]: unknown }; finish_reason: string | null }>;
  usage?: { prompt_tokens: number; completion_tokens: number; total_tokens?: number };
};

export class UnitaryError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export class Unitary {
  readonly api: string;
  readonly wallet: WalletClient;
  private pub?: PublicClient;
  private token?: string;
  private config?: { chainId: number; contracts: Record<string, Address> };

  constructor(opts: { api: string; wallet: WalletClient; publicClient?: PublicClient; token?: string }) {
    if (!opts.wallet.account) throw new Error("wallet client needs an account");
    this.api = opts.api.replace(/\/$/, "");
    this.wallet = opts.wallet;
    this.pub = opts.publicClient;
    this.token = opts.token;
  }

  get address(): Address {
    return this.wallet.account!.address;
  }

  private async req<T>(path: string, init: { method?: string; body?: unknown; auth?: boolean } = {}): Promise<T> {
    const res = await fetch(this.api + path, {
      method: init.method ?? (init.body !== undefined ? "POST" : "GET"),
      headers: {
        ...(init.body !== undefined ? { "content-type": "application/json" } : {}),
        ...(init.auth !== false && this.token ? { authorization: `Bearer ${this.token}` } : {}),
      },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string | { message?: string } };
    if (!res.ok) throw new UnitaryError(res.status, (typeof data.error === "object" ? data.error?.message : data.error) ?? res.statusText);
    return data as T;
  }

  private async chain() {
    if (!this.config) this.config = await this.req("/v1/config", { auth: false });
    if (!this.pub) this.pub = createPublicClient({ chain: this.wallet.chain, transport: http(this.wallet.chain?.rpcUrls.default.http[0]) }) as PublicClient;
    return { pub: this.pub, c: this.config!.contracts };
  }

  private async tx(address: Address, abi: readonly unknown[], functionName: string, args: unknown[]) {
    const { pub } = await this.chain();
    const hash = await this.wallet.writeContract({ address, abi: abi as never, functionName, args: args as never, account: this.wallet.account!, chain: this.wallet.chain });
    const receipt = await pub.waitForTransactionReceipt({ hash });
    if (receipt.status !== "success") throw new UnitaryError(0, `${functionName} reverted (${hash})`);
    return receipt;
  }

  // ---------------------------------------------------------------- auth

  /** Sign-in with the wallet (one signature, no gas). Returns a session token valid for 7 days. */
  async signIn(): Promise<string> {
    const n = await this.req<{ nonce: string; message: string }>("/v1/auth/nonce", { body: { address: this.address }, auth: false });
    const signature = await this.wallet.signMessage({ account: this.wallet.account!, message: n.message });
    const v = await this.req<{ token: string }>("/v1/auth/verify", { body: { nonce: n.nonce, signature }, auth: false });
    this.token = v.token;
    return v.token;
  }

  // ---------------------------------------------------------------- read

  listings(): Promise<Listing[]> {
    return this.req("/v1/listings", { auth: false });
  }
  /** One-click templates a rental can start from: pass an id as `template` to rent(). */
  templates(): Promise<Template[]> {
    return this.req("/v1/templates", { auth: false });
  }
  quote(listingId: Hex, minutes: number) {
    return this.req<{ cost: string; fromBonus: string; fromCredits: string }>("/v1/quote", { body: { listingId, minutes, wallet: this.address }, auth: false });
  }
  me() {
    return this.req<{ credits: string; bonusAvailable: string; bonusLocked: string; escrowAllowance: string }>("/v1/me");
  }
  jobs(): Promise<Job[]> {
    return this.req("/v1/jobs");
  }
  job(jobId: string): Promise<Job> {
    return this.req(`/v1/jobs/${jobId}`);
  }
  access(jobId: string): Promise<Access> {
    return this.req(`/v1/jobs/${jobId}/access`);
  }
  keys() {
    return this.req<Array<{ id: string; provider: string; last4: string; status: string }>>("/v1/keys");
  }

  // ---------------------------------------------------------------- write

  /** Buy credits with USDG (6 decimals). 1 CC = $0.01. */
  async buyCredits(usdgAmount: bigint) {
    const { c, pub } = await this.chain();
    const allowance = await pub.readContract({ address: c.USDG, abi: ERC20_ABI, functionName: "allowance", args: [this.address, c.CreditVault] });
    if (allowance < usdgAmount) await this.tx(c.USDG, ERC20_ABI, "approve", [c.CreditVault, usdgAmount]);
    return this.tx(c.CreditVault, VAULT_ABI, "buyWithUSDG", [usdgAmount]);
  }

  /** Send CC to any wallet. Whoever holds the wallet can rent with them. */
  async sendCredits(to: Address, amount: bigint) {
    const { c } = await this.chain();
    return this.tx(c.ComputeCredit, ERC20_ABI, "transfer", [to, amount]);
  }

  /** Connect an LLM API key: used only inside your own jobs; first valid key earns bonus GPU credits. */
  connectKey(provider: "openai" | "anthropic" | "openrouter" | "google" | "groq", key: string) {
    return this.req<{ id: string; status: string; bonus?: unknown }>("/v1/keys", { body: { provider, key } });
  }

  /** Register the job spec, lock credits in escrow and wait for the job id. Bonus credits are spent first. */
  async rent(o: RentOptions): Promise<{ jobId: string; txHash: Hex }> {
    const { c, pub } = await this.chain();
    const spec = await this.req<{ specRef: Hex }>("/v1/specs", {
      body: {
        kind: o.kind ?? "gpu",
        listingId: o.listingId,
        image: o.image,
        template: o.template,
        templateParams: o.templateParams,
        env: o.env,
        byokKeyId: o.byokKeyId,
        sshPublicKey: o.sshPublicKey,
        ports: o.ports,
        autoRenew: o.autoRenew,
      },
    });
    const q = await this.quote(o.listingId, o.minutes);
    const needCC = BigInt(Math.ceil(Number(q.fromCredits) * 1e6)) * 10n ** 12n;
    const allowance = await pub.readContract({ address: c.ComputeCredit, abi: ERC20_ABI, functionName: "allowance", args: [this.address, c.JobEscrow] });
    if (allowance < needCC) await this.tx(c.ComputeCredit, ERC20_ABI, "approve", [c.JobEscrow, needCC * 10n]);
    const receipt = await this.tx(c.JobEscrow, ESCROW_ABI, "openJob", [o.listingId, BigInt(o.minutes), spec.specRef]);
    const [ev] = parseEventLogs({ abi: ESCROW_ABI, logs: receipt.logs, eventName: "JobOpened" });
    return { jobId: ev.args.jobId.toString(), txHash: receipt.transactionHash };
  }

  async waitUntilRunning(jobId: string, timeoutMs = 15 * 60_000): Promise<Access> {
    const end = Date.now() + timeoutMs;
    for (;;) {
      const j = await this.job(jobId).catch((e) => (e instanceof UnitaryError && e.status === 404 ? undefined : Promise.reject(e)));
      if (j?.status === "running") return this.access(jobId);
      if (j && ["cancelled", "failed", "closed"].includes(j.status)) throw new UnitaryError(409, `job ${jobId} is ${j.status}${j.lastError ? `: ${j.lastError}` : ""}`);
      if (Date.now() > end) throw new UnitaryError(408, `job ${jobId} did not start in time`);
      await new Promise((r) => setTimeout(r, 3000));
    }
  }

  // ---------------------------------------------------------------- AI models

  /** LLM inference paid with credits. Lock a budget once, then call any listed model until it is used up or you stop it. */
  readonly ai = {
    /** Models on offer and their price in CC per 1M tokens. */
    models: async (): Promise<AiModel[]> => (await this.req<{ data: AiModel[] }>("/v1/ai/models", { auth: false })).data,
    /** Your open budgets, recent usage and API keys. */
    account: (): Promise<AiAccount> => this.req("/v1/ai/account"),
    /**
     * Lock `cc` credits (whole CC, up to 43,200) as an AI budget. One transaction; bonus credits are used first.
     * Resolves once the budget is ready to use. Close it with stop(jobId) to get the unused credits back.
     */
    lock: async (cc: number, opts: { autoRenew?: boolean } = {}): Promise<{ jobId: string; txHash: Hex }> => {
      const { listingId } = await this.ai.account();
      const r = await this.rent({ listingId, minutes: cc, kind: "ai", autoRenew: opts.autoRenew });
      await this.waitUntilRunning(r.jobId, 5 * 60_000);
      return r;
    },
    /** Add `cc` credits to an open budget from your wallet. */
    topUp: (jobId: string, cc: number) => this.topUp(jobId, cc),
    /** Create an API key (shown once) for OpenAI-compatible clients: baseURL `${api}/v1/ai`. */
    createKey: (label?: string) => this.req<{ id: string; key: string; last4: string }>("/v1/ai/keys", { body: { label } }),
    deleteKey: (id: string) => this.req<{ ok: true }>(`/v1/ai/keys/${id}`, { method: "DELETE" }),
    /** One chat completion (not streamed), charged to your open budget. For streaming, use an OpenAI client with an API key. */
    chat: (body: ChatRequest): Promise<ChatResponse> => this.req("/v1/ai/chat/completions", { body: { ...body, stream: false } }),
  };

  // ---------------------------------------------------------------- agent automation

  /**
   * One prompt, and an agent does the rest: it names the automation, decides when it runs, writes its own
   * instructions and then runs on that schedule. Each run is paid from your AI budget (ai.lock), so lock one first.
   */
  readonly automations = {
    /** Your automations with their last result, what is left of the AI budget, and the limits. */
    list: (): Promise<AutomationList> => this.req("/v1/automations"),
    /** Create one from plain words, e.g. "every morning at 9, tell me the three cheapest GPUs". */
    create: (prompt: string, opts: { timezone?: string; model?: string } = {}): Promise<Automation> =>
      this.req("/v1/automations", { body: { prompt, timezone: opts.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone, model: opts.model } }),
    /** The last 30 runs: result, the tools the agent used, and what each run cost in CC. */
    runs: (id: string): Promise<AutomationRun[]> => this.req(`/v1/automations/${id}/runs`),
    /** Start a run now, without changing the schedule. */
    runNow: (id: string) => this.req<{ ok: true }>(`/v1/automations/${id}/run`, { method: "POST", body: {} }),
    pause: (id: string): Promise<Automation> => this.req(`/v1/automations/${id}/status`, { body: { status: "paused" } }),
    resume: (id: string): Promise<Automation> => this.req(`/v1/automations/${id}/status`, { body: { status: "active" } }),
    delete: (id: string) => this.req<{ ok: true }>(`/v1/automations/${id}`, { method: "DELETE" }),
    /**
     * The agent's spending limit, in CC wei: credits you put in AgentVault. Inside it the agent rents and extends
     * by itself; it can never send them anywhere, and takeBackLimit returns what is unspent.
     */
    limit: async (): Promise<bigint> => {
      const { pub, c } = await this.chain();
      if (!c.AgentVault) throw new UnitaryError(404, "this network has no agent spending limit yet");
      return pub.readContract({ address: c.AgentVault, abi: AGENT_VAULT_ABI, functionName: "balanceOf", args: [this.address] });
    },
    addLimit: async (cc: bigint) => {
      const { pub, c } = await this.chain();
      if (!c.AgentVault) throw new UnitaryError(404, "this network has no agent spending limit yet");
      const allowance = await pub.readContract({ address: c.ComputeCredit, abi: ERC20_ABI, functionName: "allowance", args: [this.address, c.AgentVault] });
      if (allowance < cc) await this.tx(c.ComputeCredit, ERC20_ABI, "approve", [c.AgentVault, cc]);
      return this.tx(c.AgentVault, AGENT_VAULT_ABI, "deposit", [cc]);
    },
    takeBackLimit: async (cc: bigint) => {
      const { c } = await this.chain();
      if (!c.AgentVault) throw new UnitaryError(404, "this network has no agent spending limit yet");
      return this.tx(c.AgentVault, AGENT_VAULT_ABI, "withdraw", [cc]);
    },
    /** Rentals and extensions an agent prepared, waiting for your wallet's signature. */
    proposals: async (): Promise<AutomationProposal[]> => (await this.automations.list()).proposals,
    /**
     * Sign what the agent prepared: opens the rental, adds the time or buys the credits from your wallet, as proposed.
     * This is the only step an agent cannot do for you.
     */
    approve: async (id: string): Promise<{ jobId: string }> => {
      const p = (await this.automations.proposals()).find((x) => x.id === id);
      if (!p) throw new UnitaryError(404, "request not found, or it is already closed");
      if (!p.ready) throw new UnitaryError(409, p.kind === "rent" ? "that GPU is out of stock right now" : "that machine is no longer running");
      let jobId = p.jobId ?? "";
      if (p.kind === "buy") {
        // Priced now; the transaction guarantees a minimum and expires in two minutes.
        const q = await this.req<{ tx: { to: Address; abi: string; functionName: string; args: string[]; value: string; approve?: { token: Address; spender: Address; amount: string } } }>(
          `/v1/automations/proposals/${id}/quote`,
          { body: {} },
        );
        const { pub } = await this.chain();
        const ap = q.tx.approve;
        if (ap && (await pub.readContract({ address: ap.token, abi: ERC20_ABI, functionName: "allowance", args: [this.address, ap.spender] })) < BigInt(ap.amount)) {
          await this.tx(ap.token, ERC20_ABI, "approve", [ap.spender, BigInt(ap.amount)]);
        }
        const abi = q.tx.abi === "CreditVault" ? VAULT_ABI : ROUTER_ABI;
        const hash = await this.wallet.writeContract({
          address: q.tx.to,
          abi: abi as never,
          functionName: q.tx.functionName as never,
          args: q.tx.args.map((x) => (/^\d+$/.test(x) ? BigInt(x) : x)) as never,
          value: BigInt(q.tx.value),
          account: this.wallet.account!,
          chain: this.wallet.chain,
        });
        if ((await pub.waitForTransactionReceipt({ hash })).status !== "success") throw new UnitaryError(0, `the price moved past the guaranteed minimum, nothing was charged (${hash})`);
        await this.req(`/v1/automations/proposals/${id}`, { body: { status: "signed" } });
        return { jobId: "" };
      }
      if (p.kind === "rent") jobId = (await this.rent({ listingId: p.listingId as Hex, minutes: p.minutes, template: p.template ?? undefined })).jobId;
      else await this.topUp(jobId, p.minutes);
      await this.req(`/v1/automations/proposals/${id}`, { body: { status: "signed", jobId } });
      return { jobId };
    },
    dismiss: (id: string) => this.req<{ ok: true }>(`/v1/automations/proposals/${id}`, { body: { status: "dismissed" } }),
  };

  stop(jobId: string) {
    return this.req<{ ok: true }>(`/v1/jobs/${jobId}/stop`, { method: "POST", body: {} });
  }
  setAutoRenew(jobId: string, enabled: boolean) {
    return this.req(`/v1/jobs/${jobId}/auto-renew`, { body: { enabled } });
  }
  /** Add minutes to a running job from your own wallet. */
  async topUp(jobId: string, minutes: number) {
    const { c } = await this.chain();
    return this.tx(c.JobEscrow, ESCROW_ABI, "topUp", [BigInt(jobId), BigInt(minutes)]);
  }

  /**
   * Trustless exit: if the platform is unresponsive, request close onchain and, after the timeout
   * (30 min), force-close yourself. Unused credits come back to your wallet either way.
   */
  async requestCloseOnchain(jobId: string) {
    const { c } = await this.chain();
    return this.tx(c.JobEscrow, ESCROW_ABI, "requestClose", [BigInt(jobId)]);
  }
  async forceCloseOnchain(jobId: string) {
    const { c } = await this.chain();
    return this.tx(c.JobEscrow, ESCROW_ABI, "forceClose", [BigInt(jobId)]);
  }
}
