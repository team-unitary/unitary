"use client";
// Browser client for the Unitary app: talks to the backend API and the wallet the user connected.
import {
  createPublicClient,
  createWalletClient,
  custom,
  defineChain,
  formatUnits,
  getAddress,
  http,
  parseAbi,
  parseEventLogs,
  type Address,
  type Chain,
  type EIP1193Provider,
  type Hex,
  type PublicClient,
  type WalletClient,
} from "viem";
import type { Locale } from "./locale";

export const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8787").replace(/\/$/, "");

export const ABI = {
  erc20: parseAbi([
    "function balanceOf(address) view returns (uint256)",
    "function allowance(address owner, address spender) view returns (uint256)",
    "function approve(address spender, uint256 amount) returns (bool)",
    "function transfer(address to, uint256 amount) returns (bool)",
  ]),
  vault: parseAbi(["function buyWithUSDG(uint256 usdgAmount) returns (uint256)", "function minPurchase() view returns (uint256)"]),
  escrow: parseAbi([
    "function openJob(bytes32 listingId, uint64 maxMinutes, bytes32 specRef) returns (uint256)",
    "function topUp(uint256 jobId, uint64 mins)",
    "function requestClose(uint256 jobId)",
    "function forceClose(uint256 jobId)",
    "event JobOpened(uint256 indexed jobId, address indexed user, bytes32 indexed listingId, bytes32 specRef, uint256 nodeId, uint256 ratePerMinute, uint64 maxMinutes, uint256 bonusLocked, uint256 ccLocked)",
  ]),
  agentVault: parseAbi(["function deposit(uint256 amount)", "function withdraw(uint256 amount)", "function requestClose(uint256 jobId)", "function forceClose(uint256 jobId)"]),
  registry: parseAbi([
    "function registerNode(bytes32 specHash) returns (uint256)",
    "function setPausedByOwner(uint256 nodeId, bool paused)",
    "event NodeRegistered(uint256 indexed nodeId, address indexed owner, bytes32 specHash)",
  ]),
  payouts: parseAbi([
    "function claimCC() returns (uint256)",
    "function claimUSDG(uint256 maxItems) returns (uint256)",
    "function unclaimed(address) view returns (uint256)",
    "function maturedOf(address) view returns (uint256)",
  ]),
  untrPayout: parseAbi(["function convert(uint256 usdgAmount, uint256 untrAmount, uint256 deadline, bytes32 nonce, bytes signature)"]),
  taskRewards: parseAbi(["function claim(bytes32 taskId, uint256 amount, uint256 deadline, bytes signature)"]),
};

export type AppConfig = {
  chainId: number;
  chain: { id: number; name: string; rpcUrl: string; explorer: string; swapUrl: string };
  contracts: Record<string, Address>;
  usdgPerCredit: string;
  /** Community GPU families the backend accepts, largest first, with the hourly price renters pay. Missing on older backends. */
  communityGpus?: Array<{ name: string; vramGb: number; usdPerHour: number }>;
  /** Onchain supplier economics. Missing on older backends: use `economics(cfg)` for safe defaults. */
  economics?: { supplierShareBps: number; ccPayoutBonusBps: number; usdgHoldSeconds: number };
  llmProviders: Array<{ id: string; label: string }>;
  faucet?: boolean;
  /** AI models (LLM inference paid with credits) are on for this deployment. */
  aiModels?: boolean;
  /** Agent automation (one prompt, the agent schedules and runs itself) is on for this deployment. */
  automations?: boolean;
  /** Supplier earnings can be paid in UNTR on this deployment (the UntrPayout contract is deployed). */
  untrPayout?: boolean;
  /** Tasks with USDG rewards are on for this deployment. */
  tasks?: boolean;
  /** Pay later (borrow credits against staked UNTR) is on for this deployment. */
  payLater?: boolean;
  /** Referral rewards are on for this deployment. */
  referrals?: boolean;
};
export type Listing = {
  listingId: Hex;
  source: "provider" | "community";
  provider: string;
  gpu: string;
  vramGb: number | null;
  region: string;
  available: boolean;
  ccPerMinute: string;
  ccPerHour: string;
};
export type Job = {
  jobId: string;
  status: string;
  kind: string;
  gpu: string | null;
  maxMinutes: number;
  usedMinutes: number;
  settledMinutes: number;
  ccPerHour: string;
  autoRenew: boolean;
  /** One-click template the job was started from, if any. */
  template?: string | null;
  lastError: string | null;
  ccBurned: string | null;
  bonusUsed: string | null;
  ccRefunded: string | null;
  openedTx: string | null;
  closedTx: string | null;
  openedAt?: string | null;
  closedAt?: string | null;
};
/** A one-click template, as GET /v1/templates lists it. */
export type RentTemplate = {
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
/** Ready-made links and secrets of a running template job (owner only). */
export type TemplateAccess =
  | { id: "jupyter"; url?: string }
  | { id: "comfyui"; url?: string; jupyterUrl?: string }
  | { id: "llm"; baseUrl?: string; apiKey?: string; model?: string };
export type JobAccess = { ssh?: string; urls?: Record<string, string>; template?: TemplateAccess };
export type Me = { wallet: string; credits: string; bonusAvailable: string; bonusLocked: string; unreadNotifications: number };

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const TOKEN_KEY = "unitary.session";

export async function api<T>(path: string, opts: { body?: unknown; method?: string } = {}): Promise<T> {
  const token = typeof window !== "undefined" ? localStorage.getItem(TOKEN_KEY) : null;
  const res = await fetch(API_URL + path, {
    method: opts.method ?? (opts.body !== undefined ? "POST" : "GET"),
    headers: {
      ...(opts.body !== undefined ? { "content-type": "application/json" } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const data = (await res.json().catch(() => ({}))) as { error?: string | { message?: string } };
  if (res.status === 401) localStorage.removeItem(TOKEN_KEY);
  if (!res.ok) throw new ApiError(res.status, (typeof data.error === "object" ? data.error?.message : data.error) ?? res.statusText);
  return data as T;
}

/** Authorization header for calls made outside api() (streaming). */
export function authHeader(): Record<string, string> {
  const token = typeof window !== "undefined" ? localStorage.getItem(TOKEN_KEY) : null;
  return token ? { authorization: `Bearer ${token}` } : {};
}

export function chainFrom(cfg: AppConfig): Chain {
  return defineChain({
    id: cfg.chain.id,
    name: cfg.chain.name,
    nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
    rpcUrls: { default: { http: [cfg.chain.rpcUrl] } },
    blockExplorers: cfg.chain.explorer ? { default: { name: "Explorer", url: cfg.chain.explorer } } : undefined,
  });
}

export type Session = { address: Address; wallet: WalletClient; pub: PublicClient; cfg: AppConfig; chain: Chain };

/** Public Privy app id (safe in the browser). Override per deployment with NEXT_PUBLIC_PRIVY_APP_ID. */
export const PRIVY_APP_ID = process.env.NEXT_PUBLIC_PRIVY_APP_ID || "cmxwqxog5008s0hl28a2r8zbt";

/** Put the wallet on Unitary's chain, adding the chain first if the wallet doesn't know it. No prompt when it is already there. */
async function ensureChain(wallet: WalletClient, chain: Chain) {
  if ((await wallet.getChainId()) === chain.id) return;
  try {
    await wallet.switchChain({ id: chain.id });
  } catch {
    await wallet.addChain({ chain });
    await wallet.switchChain({ id: chain.id });
  }
}

function sessionFor(cfg: AppConfig, provider: EIP1193Provider, address: Address): Session {
  const chain = chainFrom(cfg);
  const wallet = createWalletClient({ account: address, chain, transport: custom(provider) });
  const pub = createPublicClient({ chain, transport: http(cfg.chain.rpcUrl) }) as PublicClient;
  return { address, wallet, pub, cfg, chain };
}

/**
 * Sign in with the wallet the user picked (its EIP-1193 provider comes from the Privy wallet picker):
 * switch it to the right chain, then one free signature for the Unitary session.
 */
export async function connect(cfg: AppConfig, provider: EIP1193Provider, picked?: Address): Promise<Session> {
  const accounts = (await provider.request({ method: "eth_requestAccounts" })) as Address[];
  const address = getAddress(accounts.find((a) => a.toLowerCase() === picked?.toLowerCase()) ?? accounts[0]);
  const s = sessionFor(cfg, provider, address);
  await ensureChain(s.wallet, s.chain);

  const existing = localStorage.getItem(TOKEN_KEY);
  let ok = false;
  if (existing) {
    const me = await api<Me>("/v1/me").catch(() => undefined);
    ok = !!me && me.wallet.toLowerCase() === address.toLowerCase();
  }
  if (!ok) {
    const n = await api<{ nonce: string; message: string }>("/v1/auth/nonce", { body: { address } });
    const signature = await s.wallet.signMessage({ account: address, message: n.message });
    const v = await api<{ token: string }>("/v1/auth/verify", { body: { nonce: n.nonce, signature } });
    localStorage.setItem(TOKEN_KEY, v.token);
  }
  return s;
}

/**
 * Bring back the last sign-in after a reload, with no wallet popup and no signature. Works while the
 * saved Unitary session is still valid and one of the browser's wallets still exposes that same
 * address to this site (`eth_accounts` never prompts). Anything else returns undefined and the user
 * connects as usual.
 */
export async function restore(cfg: AppConfig, providers: EIP1193Provider[]): Promise<Session | undefined> {
  if (!localStorage.getItem(TOKEN_KEY)) return undefined;
  const me = await api<Me>("/v1/me").catch(() => undefined);
  if (!me) return undefined;
  for (const provider of providers) {
    const accounts = (await provider.request({ method: "eth_accounts" }).catch(() => [])) as Address[];
    const match = accounts.find((a) => a.toLowerCase() === me.wallet.toLowerCase());
    if (match) return sessionFor(cfg, provider, getAddress(match));
  }
  return undefined;
}

export function signOut() {
  localStorage.removeItem(TOKEN_KEY);
}

export async function send(s: Session, address: Address, abi: readonly unknown[], functionName: string, args: unknown[]) {
  // A restored session skips the chain switch on page load, so make sure of it before the wallet signs.
  await ensureChain(s.wallet, s.chain);
  const hash = await s.wallet.writeContract({ address, abi: abi as never, functionName, args: args as never, account: s.address, chain: s.chain });
  const receipt = await s.pub.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success") throw new Error(`Transaction failed: ${hash}`);
  return receipt;
}

/** Approve only if the current allowance is too low. */
export async function ensureAllowance(s: Session, token: Address, spender: Address, amount: bigint) {
  const current = await s.pub.readContract({ address: token, abi: ABI.erc20, functionName: "allowance", args: [s.address, spender] });
  if (current < amount) await send(s, token, ABI.erc20, "approve", [spender, amount]);
}

export async function balances(s: Session) {
  const c = s.cfg.contracts;
  const [usdg, cc, eth] = await Promise.all([
    s.pub.readContract({ address: c.USDG, abi: ABI.erc20, functionName: "balanceOf", args: [s.address] }),
    s.pub.readContract({ address: c.ComputeCredit, abi: ABI.erc20, functionName: "balanceOf", args: [s.address] }),
    s.pub.getBalance({ address: s.address }),
  ]);
  return { usdg, cc, eth };
}

export function jobIdFrom(logs: Parameters<typeof parseEventLogs>[0]["logs"]): string | undefined {
  const [ev] = parseEventLogs({ abi: ABI.escrow, logs, eventName: "JobOpened" });
  return ev?.args.jobId.toString();
}
export function nodeIdFrom(logs: Parameters<typeof parseEventLogs>[0]["logs"]): string | undefined {
  const [ev] = parseEventLogs({ abi: ABI.registry, logs, eventName: "NodeRegistered" });
  return ev?.args.nodeId.toString();
}

export const fmt = (v: bigint, decimals: number, max = 2) =>
  Number(formatUnits(v, decimals)).toLocaleString(undefined, { maximumFractionDigits: max });

/** Supplier economics from the backend (read from PricingConfig), with the launch values as fallback. */
export const economics = (cfg: AppConfig) => cfg.economics ?? { supplierShareBps: 8_000, ccPayoutBonusBps: 1_000, usdgHoldSeconds: 0 };

export function txUrl(cfg: AppConfig, hash?: string | null) {
  return hash && cfg.chain.explorer ? `${cfg.chain.explorer.replace(/\/$/, "")}/tx/${hash}` : undefined;
}

// ---------------------------------------------------------------------------------------------- errors, in the page language
// The backend, the wallet and viem all speak English. On the Chinese site every one of their messages is
// mapped here, so nothing English reaches the screen. A rule is [pattern, Chinese text or a function of the match].
type ZhRule = [RegExp, string | ((m: RegExpExecArray) => string)];

const JOB_STATUS_ZH: Record<string, string> = {
  opened: "启动中",
  provisioning: "启动中",
  running: "运行中",
  stopping: "停止中",
  closed: "已结束",
  cancelled: "已取消",
  failed: "失败",
};
const CLOSE_REASON_ZH: Record<string, string> = {
  "ran out of locked credits": "锁定的积分已用完",
  "the machine stopped": "机器已停止",
  "you stopped it": "由你手动停止",
};

/** Text the backend writes: API errors, job errors, notifications and credit-history lines. */
const SERVER_ZH: ZhRule[] = [
  // sign-in and general
  [/^too many requests, slow down$/i, "请求太频繁，请稍后再试。"],
  [/^internal error$/i, "服务器出了点问题，请稍后重试。"],
  [/^sign in with your wallet first$/i, "请先用钱包登录。"],
  [/^nonce expired, request a new one$/i, "登录请求已过期，请重新连接钱包。"],
  [/^signature does not match wallet$/i, "签名与钱包不匹配，请重新登录。"],
  [/^The chain is busy( right now)?\. Try again in a (few seconds|moment)\.$/, "链上网络繁忙，请稍后重试。"],
  // rentals and jobs
  // one-click templates
  [/^unknown template$/i, "未知的模板，请刷新页面后重试。"],
  [/^templates are for GPU machines$/i, "模板只能用于 GPU 机器。"],
  [/^a template sets the image and ports itself/i, "模板会自行设置镜像和端口，无需填写。"],
  [/^templateParams needs a template$/i, "模板选项需要先选择模板。"],
  [/^listing not found$/i, "未找到该机型，请换一个。"],
  [/^this template runs on datacenter GPUs only/i, "该模板只能在数据中心 GPU 上运行，请选择一台数据中心 GPU。"],
  [/^this template does not run on (.+) yet/i, (m) => `该模板暂不支持 ${m[1]}，请换一台 GPU。`],
  [/^this needs a GPU with at least (\d+) GB of memory, the one you picked has (\d+) GB$/i, (m) => `需要至少 ${m[1]} GB 显存的 GPU，你选的这台只有 ${m[2]} GB。`],
  [/^model must be a Hugging Face repo id/i, "模型必须是 Hugging Face 仓库 ID，例如 Qwen/Qwen2.5-7B-Instruct。"],
  [/^that does not look like a Hugging Face token/i, "这看起来不是 Hugging Face 令牌（应以 hf_ 开头）。"],
  [/^(.+) is a gated model: add a Hugging Face token/i, (m) => `${m[1]} 是受限模型：请填写有访问权限的 Hugging Face 令牌。`],
  [/^this template takes no options$/i, "该模板没有可选项。"],
  [/^listing not active$/i, "该机型暂时不可用，请换一个。"],
  [/^kind "ai" goes with/i, "任务类型与所选机型不匹配。"],
  [/^API key not found or not valid$/i, "未找到该 API 密钥，或密钥已失效。"],
  [/^job not found \(jobs opened without a spec/i, "未找到该任务（未附带配置开启的任务无法自动续费）。"],
  [/^job not found$/i, "未找到该任务。"],
  [/^job is not running$/i, "任务未在运行。"],
  [/^job is (\w+)$/i, (m) => `任务当前处于「${JOB_STATUS_ZH[m[1]] ?? "其他"}」状态，无法执行此操作。`],
  // LLM keys (BYOK)
  [/^That key was rejected by the provider\.$/, "该密钥被服务商拒绝，请检查后重试。"],
  [/^Could not reach the provider to check the key\. Try again shortly\.$/, "暂时无法连接服务商验证密钥，请稍后重试。"],
  [/^key not found$/i, "未找到该密钥。"],
  [/^key: /i, "API 密钥格式不正确，请检查后重试。"],
  [/^Your (.+) key no longer works\. Agents using it/, (m) => `你的 ${m[1]} 密钥已失效。在你重新连接之前，使用它的智能体将无法调用大模型。`],
  // AI models
  [/^You already have (\d+) API keys\. Delete one first\.$/, (m) => `你已有 ${m[1]} 个 API 密钥，请先删除一个。`],
  [/^AI models are not enabled on this deployment\.$/, "当前网络尚未开放 AI 模型。"],
  [/^AI models are limited to approved testers for now\.?$/, "AI 模型目前仅对已获批准的测试用户开放。"],
  [/^AI models are limited to approved testers for now\. All credits were refunded\.$/, "AI 模型目前仅对已获批准的测试用户开放，积分已全部退还。"],
  [/^Send a JSON body with `model`/, "请求格式有误：需要 `model` 和非空的 `messages` 数组。"],
  [/^`n` must be 1\.$/, "`n` 只能为 1。"],
  [/^`max_tokens` must be a positive integer\.$/, "`max_tokens` 必须是正整数。"],
  [/^Unknown model "(.*)"\. See GET \/v1\/ai\/models\.$/, (m) => `未知模型「${m[1]}」。可通过 GET /v1/ai/models 查看可用模型。`],
  // agent automation
  [/^Lock credits for AI models first/, "请先为 AI 模型锁定积分（在「AI 模型」页操作）。智能体的思考费用从这份预算中扣除。"],
  [/^Your AI budget is empty/, "你的 AI 预算已用完或不足。请到「AI 模型」页锁定积分后再试。"],
  [/^You already have (\d+) automations\. Delete one first\.$/, (m) => `你已有 ${m[1]} 个自动化。请先删除一个。`],
  [/^An automation can run at most every (\d+) minutes\./, (m) => `自动化最快每 ${m[1]} 分钟运行一次。请改用更慢的频率。`],
  [/^The agent could not turn that into a plan\./, "智能体没能把这句话变成计划。请换个说法，写清要做什么、什么时候做。"],
  [/^The agent cannot do that with the tools it has\.$/, "智能体现有的工具做不到这件事。"],
  [/^This automation is already running\.$/, "这个自动化正在运行。"],
  [/^The agents are busy right now\./, "智能体现在比较忙，请一分钟后再试。"],
  [/^Agent automation is not available on this network yet\.$/, "当前网络暂未开放智能体自动化。"],
  [/say a little more about what you want done$/i, "请再多说一点你想做的事。"],
  [/^No active AI budget\./, "还没有可用的 AI 预算。请先为 AI 模型锁定积分（在「AI 模型」页操作，或调用 sdk.ai.lock）。"],
  [/^Your AI budget is too low for this request\./, "AI 预算不足，无法完成本次请求。请充值或重新锁定预算。"],
  [/^Your AI budget covers about (\d+) output tokens on this model, less than max_tokens \((\d+)\)\./, (m) => `你的 AI 预算在该模型上大约只够 ${m[1]} 个输出 token，低于 max_tokens（${m[2]}）。请充值或调低 max_tokens。`],
  [/^The model provider could not be reached\. You were not charged\.$/, "暂时无法连接模型服务商，本次未扣费。"],
  [/^AI models are temporarily unavailable\. You were not charged\.$/, "AI 模型暂时不可用，本次未扣费。"],
  [/^The model provider sent an unreadable answer\. You were not charged\.$/, "模型服务商返回了无法识别的内容，本次未扣费。"],
  [/^Invalid or deleted API key\.$/, "API 密钥无效或已删除。"],
  [/^Send your Unitary API key as/, "请在请求头中带上你的 Unitary API 密钥：`Authorization: Bearer uni_...`。"],
  // suppliers
  [/^Listing your own GPU is not open yet\.$/, "挂出自己的 GPU 的功能尚未开放。"],
  [/^this wallet does not own that node$/i, "该节点不属于当前钱包。"],
  // deposit quotes and the faucet
  [/^That token isn't accepted\.$/, "暂不支持该代币。"],
  [/^Enter a valid amount\.$/, "请输入有效的数量。"],
  [/^Enter an amount above zero\.$/, "请输入大于 0 的数量。"],
  [/^No (\S+) liquidity right now\. Try a smaller amount or another token\.$/, (m) => `${m[1]} 目前流动性不足。请减少数量或换一种代币。`],
  [/^Minimum deposit is (\$[\d.,]+)\.$/, (m) => `最低充值金额为 ${m[1]}。`],
  [/^Deposits are paused: the launch deposit limit has been reached\./, "充值已暂停：已达到上线初期的充值上限，上限很快会提高。"],
  [/^The most you can deposit at once is (\$[\d.,]+) for now\.$/, (m) => `目前单笔最多可充值 ${m[1]}。`],
  [/^Only (\$[\d.,]+) can be deposited right now \(launch deposit limit\)\./, (m) => `目前最多还能充值 ${m[1]}（上线初期充值上限）。请减少数量。`],
  [/^The faucet is only on testnet\.$/, "水龙头仅在测试网可用。"],
  [/^Faucet already used today\. Try again tomorrow\.$/, "今天已经领取过了，请明天再来。"],
  // UNTR deposits
  [/^UNTR has no pool liquidity right now\.$/, "UNTR 交易池目前没有流动性。"],
  [/^UNTR deposits are not available right now\.$/, "暂时无法使用 UNTR 充值。"],
  [/^The UNTR price is still warming up\./, "UNTR 价格数据还在准备中，请几分钟后重试。"],
  [/^UNTR cannot be priced right now\./, "暂时无法获取 UNTR 价格，请一分钟后重试。"],
  [/^UNTR deposits are paused right now\.$/, "UNTR 充值目前已暂停。"],
  [/^UNTR deposits are closed right now\.$/, "UNTR 充值目前已关闭。"],
  [/^That amount of UNTR is too small to price\./, "这个数量的 UNTR 太少，无法报价。请增加数量。"],
  [/^The smallest UNTR deposit is worth ([\d.,]+) CC \((\$[\d.,]+)\)\./, (m) => `UNTR 单笔充值至少需价值 ${m[1]} CC（${m[2]}）。请增加 UNTR 数量。`],
  [/^The most one UNTR deposit can give is ([\d.,]+) CC for now\./, (m) => `目前单笔 UNTR 充值最多可获得 ${m[1]} CC。请减少 UNTR 数量。`],
  [/^UNTR deposits are paused: the launch limit has been reached\./, "UNTR 充值已暂停：已达到上线初期的上限，上限很快会提高。"],
  [/^Only ([\d.,]+) CC can still come from UNTR \(launch limit\)\./, (m) => `通过 UNTR 最多还能获得 ${m[1]} CC（上线初期上限）。请减少 UNTR 数量。`],
  [/^Today's UNTR deposit limit has been reached\./, "今日 UNTR 充值额度已用完，将于 UTC 00:00 重新开放。"],
  [/^Only ([\d.,]+) CC can still come from UNTR today\./, (m) => `今天通过 UNTR 最多还能获得 ${m[1]} CC。请减少 UNTR 数量。`],
  [/^Today's bonus limit has been reached\./, "今日奖励额度已用完，UNTR 充值将于 UTC 00:00 重新开放。"],
  // tasks
  [/^Tasks are not available right now\.$/, "任务暂时不可用。"],
  [/^That task does not exist\.$/, "未找到该任务，请刷新页面后重试。"],
  [/^This task is not done yet\.$/, "这个任务还没有完成。"],
  [/^Buy at least \$([\d.,]+) of credits first\. Rewards unlock after that\.$/, (m) => `请先购买至少 $${m[1]} 的积分，之后即可领取奖励。`],
  [/^You already claimed this reward\.$/, "你已经领取过这份奖励了。"],
  [/^Task rewards are paused right now\.$/, "任务奖励目前已暂停。"],
  [/^Task rewards are closed right now\.$/, "任务奖励目前已关闭。"],
  [/^This reward is not available right now\.$/, "这份奖励暂时无法领取。"],
  [/^The reward budget has been used up\.$/, "奖励预算已发放完毕。"],
  [/^The reward pool is being refilled\. Try again later\.$/, "奖励池正在补充，请稍后再试。"],
  [/^Today's reward limit has been reached\. It opens again at 00:00 UTC\.$/, "今日奖励额度已发完，将于 UTC 00:00 重新开放。"],
  [/^Task rewards cannot be read right now\. Try again in a moment\.$/, "暂时无法读取任务奖励，请稍后重试。"],
  // UNTR payouts
  [/^UNTR payouts are not available right now\.$/, "暂时无法以 UNTR 结算。"],
  [/^UNTR payouts are paused right now\.$/, "UNTR 结算目前已暂停。"],
  [/^UNTR payouts are closed right now\.$/, "UNTR 结算目前已关闭。"],
  [/^The smallest UNTR payout is (\$[\d.,]+)\.$/, (m) => `UNTR 结算的最低金额为 ${m[1]}。`],
  [/^The most one UNTR payout can be is (\$[\d.,]+) for now\./, (m) => `目前单笔 UNTR 结算最多 ${m[1]}，其余部分请分次领取。`],
  [/^Only (\$[\d.,]+) of your claimed earnings can be turned into UNTR right now\.$/, (m) => `你已领取的收益中，目前只有 ${m[1]} 可以兑换成 UNTR。`],
  [/^UNTR payouts are for USDG you earned by renting out a GPU\./, "UNTR 结算仅适用于你出租 GPU 赚取的 USDG。请先以 USDG 领取收益，到账后可能需要一分钟才会显示在这里。"],
  [/^Today's UNTR payout limit has been reached\./, "今日 UNTR 结算额度已用完，将于 UTC 00:00 重新开放。"],
  [/^Only (\$[\d.,]+) can still be paid in UNTR today\.$/, (m) => `今天最多还能以 UNTR 结算 ${m[1]}。`],
  [/^That amount is too small to price\./, "这个数量太少，无法报价。请增加数量。"],
  [/^The UNTR payout pool is being refilled\./, "UNTR 结算池正在补充中。请稍后再试，或保留你的 USDG。"],
  // why a job ended
  [/^Stopped before the machine started\. All credits were refunded\.$/, "机器启动前已停止，积分已全部退还。"],
  [/^The machine did not start in time\. All credits were refunded\./, "机器未能按时启动，积分已全部退还。请重试或换一款 GPU。"],
  [/^This GPU is out of stock right now\. All credits were refunded\./, "这款 GPU 目前缺货，积分已全部退还。请稍后重试或换一款 GPU。"],
  [/^This GPU is limited to approved testers for now\. All credits were refunded\.$/, "这款 GPU 目前仅对已获批准的测试用户开放，积分已全部退还。"],
  [/^This GPU's price is being updated\. All credits were refunded\./, "这款 GPU 的价格正在更新，积分已全部退还。请几分钟后重试。"],
  [/^The job settings were not found for this wallet\. All credits were refunded\./, "未找到该钱包的任务配置，积分已全部退还。请重试。"],
  [/^The machine was reclaimed by the datacenter\. Unused credits were refunded\.$/, "机器已被数据中心收回，未使用的积分已退还。"],
  [/^Unitary could not start this machine\. All credits were refunded\./, "Unitary 未能启动这台机器，积分已全部退还。请重试或换一款 GPU。"],
  [/^The machine stopped unexpectedly\. Unused credits were refunded\.$/, "机器意外停止，未使用的积分已退还。"],
  [/^All credits were refunded\. Try again or pick another GPU\.$/, "积分已全部退还。请重试或换一款 GPU。"],
  // notifications
  [/^Job #(\d+) could not start\. (.+)$/, (m) => `任务 #${m[1]} 未能启动。${serverText(m[2], "zh", "积分已全部退还。")}`],
  [/^Your job could not start\. (.+)$/, (m) => `你的任务未能启动。${serverText(m[1], "zh", "积分已全部退还。")}`],
  [/^Job #(\d+) is running\.$/, (m) => `任务 #${m[1]} 已开始运行。`],
  [/^Job #(\d+) has about (\d+) min of credits left\.$/, (m) => `任务 #${m[1]} 的积分大约还够用 ${m[2]} 分钟。`],
  [/^AI budget #(\d+) was topped up with ([\d.,]+) CC\.$/, (m) => `AI 预算 #${m[1]} 已自动充值 ${m[2]} CC。`],
  [/^Job #(\d+) auto-renewed for (\d+) more minutes\.$/, (m) => `任务 #${m[1]} 已自动续费 ${m[2]} 分钟。`],
  [/^AI budget #(\d+) closed after using ([\d.,]+) CC \((.+)\)\. Unused credits were refunded\.$/, (m) => `AI 预算 #${m[1]} 已关闭，共使用 ${m[2]} CC（${CLOSE_REASON_ZH[m[3]] ?? "已结束"}）。未使用的积分已退还。`],
  [/^Job #(\d+) closed after (\d+) min \((.+)\)\. Unused credits were refunded\.$/, (m) => `任务 #${m[1]} 已关闭，共运行 ${m[2]} 分钟（${CLOSE_REASON_ZH[m[3]] ?? "已结束"}）。未使用的积分已退还。`],
  // credit history
  [/^Bought with UNTR$/, "用 UNTR 购买"],
  [/^([\d.,]+) UNTR burned$/, (m) => `已销毁 ${m[1]} UNTR`],
  [/^GPU earnings claimed$/, "已领取 GPU 收益"],
  [/^([\d.,]+) CC earned, plus the payout bonus$/, (m) => `赚取 ${m[1]} CC，另含结算奖励`],
  [/^Bought with a token$/, "用代币购买"],
  [/^Bought with (\S+)$/, (m) => `用 ${m[1]} 购买`],
  [/^(\$[\d.,]+) paid$/, (m) => `支付 ${m[1]}`],
  [/^Credits added$/, "积分到账"],
  [/^Bonus for paying with UNTR$/, "UNTR 支付奖励"],
  [/^Bonus credits$/, "奖励积分"],
  [/^Compute-only: used before your CC, cannot be sent$/, "仅限算力：优先于 CC 使用，不可转账"],
  [/^AI model budget locked$/, "已锁定 AI 模型预算"],
  [/^Budget #(\d+): the unused part comes back when you close it$/, (m) => `预算 #${m[1]}：关闭后未使用的部分会退还`],
  [/^Rented a machine$/, "租用机器"],
  [/^Rented (.+)$/, (m) => `租用 ${m[1]}`],
  [/^Job #(\d+): prepaid time locked, the unused part comes back$/, (m) => `任务 #${m[1]}：已锁定预付时长，未使用的部分会退还`],
  [/^Added time to a running job$/, "为运行中的任务加时"],
  [/^Top-up or auto-renew$/, "充值或自动续费"],
  [/^Refund$/, "退还"],
  [/^Unused AI budget back$/, "未使用的 AI 预算已退还"],
  [/^Budget #(\d+): ([\d.,]+) CC used on AI models$/, (m) => `预算 #${m[1]}：AI 模型使用了 ${m[2]} CC`],
  [/^Full refund: machine never started$/, "全额退还：机器未能启动"],
  [/^Full refund: (.+) never started$/, (m) => `全额退还：${m[1]} 未能启动`],
  [/^Job #(\d+)$/, (m) => `任务 #${m[1]}`],
  [/^Unused time back from a job$/, "任务未使用的时长已退还"],
  [/^Unused time back from (.+)$/, (m) => `${m[1]} 未使用的时长已退还`],
  [/^Job #(\d+): ([\d.,]+) CC used(?: and ([\d.,]+) bonus)? for (\d+) min$/, (m) => `任务 #${m[1]}：${m[4]} 分钟使用了 ${m[2]} CC${m[3] ? ` 和 ${m[3]} 奖励积分` : ""}`],
  [/^Sent to (\S+)$/, (m) => `发送至 ${m[1]}`],
  [/^Received from (\S+)$/, (m) => `收到来自 ${m[1]} 的转账`],
  [/^Credits burned$/, "积分已销毁"],
];

/** What wallets and viem say when something goes wrong before or while sending a transaction. */
const WALLET_ZH: ZhRule[] = [
  [/User rejected|denied|rejected the request|user cancel/i, "你已在钱包中取消了操作。"],
  [/Transaction failed: (0x[0-9a-fA-F]+)/, (m) => `交易失败：${m[1]}`],
  [/insufficient funds/i, "这条链上的 ETH 不足以支付 Gas 费。"],
  [/already pending|already processing/i, "钱包中已有待处理的请求，请先打开钱包处理。"],
  [/chain.{0,40}mismatch|does not match the target chain|Unrecognized chain|unsupported chain|wrong (network|chain)|switch(ing)? chain|wallet_(switch|add)EthereumChain/i, "钱包当前的网络不对，请切换到 Robinhood Chain 后重试。"],
  [/nonce too (low|high)|nonce has already been used|invalid nonce|replacement transaction underpriced|already known/i, "钱包中有交易尚未完成，或交易序号（nonce）不一致。请稍等片刻再试，必要时在钱包中重置账户活动。"],
  [/ERC20InsufficientAllowance|insufficient allowance|exceeds allowance/i, "授权额度不足，请重新授权后重试。"],
  [/ERC20InsufficientBalance|exceeds (the )?balance|insufficient balance/i, "余额不足。"],
  [/EnforcedPause|\bpaused\b/i, "合约目前已暂停，请稍后再试。"],
  [/intrinsic gas|gas (limit|required) exceeds|max fee per gas|fee cap|underpriced|out of gas/i, "Gas 费设置不足，请重试。"],
  [/timed? ?out|timeout|took too long/i, "请求超时，请检查网络后重试。"],
  [/Failed to fetch|NetworkError|Load failed|fetch failed|network (error|request failed)|HTTP request failed|ECONNREFUSED|ENOTFOUND/i, "网络连接出错，请检查网络后重试。"],
  [/receipt.{0,40}could not be found|Transaction with hash.{0,80}could not be found/i, "暂时查不到这笔交易的结果，请稍后在区块浏览器中确认。"],
  [/wallet.{0,20}locked|unlock your wallet/i, "钱包已锁定，请先解锁。"],
  [/disconnected|not connected|no provider|provider (is )?not (found|available)/i, "钱包已断开，请重新连接。"],
  [/does not support|not supported|unsupported method|method not found/i, "你的钱包不支持此操作，请换一个钱包试试。"],
];

/** Custom errors of the Unitary contracts, when a wallet or viem names one. */
const REVERT_ZH: Record<string, string> = {
  NotOpen: "这个任务已不在进行中。",
  NotJobOwner: "这个任务不属于当前钱包。",
  NotOwner: "该节点不属于当前钱包。",
  BadMinutes: "时长无效，请调整后重试。",
  BadStatus: "当前状态下无法执行此操作。",
  BadValue: "发送的 ETH 数量与报价不一致，请重新查看报价。",
  BadSignature: "报价签名无效，请重新查看报价。",
  BelowMinimum: "低于最低金额。",
  AboveMaximum: "超过单笔上限。",
  AmountTooLarge: "数量过大。",
  Insufficient: "余额不足。",
  QuoteExpired: "报价已过期，请重新查看报价。",
  QuoteUsed: "该报价已使用，请重新查看报价。",
  DeadlineTooFar: "报价有效期无效，请重新查看报价。",
  Slippage: "价格变动超出了滑点范围，交易已取消，未扣款。请重新查看报价。",
  SwapFailed: "兑换失败，交易已取消，未扣款。",
  EthRefundFailed: "多余的 ETH 无法退回，交易已取消。",
  BurnFailed: "销毁失败，交易已取消。",
  TokenNotAllowed: "暂不支持该代币。",
  TargetNotAllowed: "不支持该兑换路径。",
  NothingToClaim: "暂无可领取的收益。",
  DailyCapReached: "今日额度已用完，请明天再试。",
  DailyCapExceeded: "今日额度已用完，请明天再试。",
  TotalCapReached: "已达到总额度上限。",
  DepositCapReached: "已达到充值上限。",
  DepositsClosed: "充值目前已关闭。",
  PayoutsClosed: "结算目前已关闭。",
  PriceBelowFloor: "价格超出了允许的范围，请重新查看报价。",
  PriceAboveCeiling: "价格超出了允许的范围，请重新查看报价。",
  BonusTooHigh: "奖励超出了允许的上限。",
  NotEnoughUntr: "UNTR 余额不足。",
  ClaimExpired: "领取凭证已过期，请重新点击领取。",
  AlreadyClaimed: "你已经领取过这份奖励了。",
  RewardsClosed: "任务奖励目前已关闭。",
  ZeroAmount: "金额无效。",
  NotEnoughUsdg: "奖励池正在补充，请稍后再试。",
  NodeInactive: "该节点尚未激活。",
  ListingInactive: "该机型暂时不可用，请换一个。",
  TooEarly: "还没到可以操作的时间，请稍后再试。",
  TimeoutTooLong: "超时时间设置过长。",
  AlreadySettled: "这部分已经结算过了。",
  ZeroAddress: "地址无效。",
};

const CJK = /[\u3400-\u9fff]/;
const applyRules = (rules: ZhRule[], text: string): string | undefined => {
  for (const [re, zh] of rules) {
    const m = re.exec(text);
    if (m) return typeof zh === "string" ? zh : zh(m);
  }
  return undefined;
};

/**
 * Text written by the backend (a job's `lastError`, a notification, a credit-history title or detail) in the page language.
 * English returns it untouched. Chinese returns the translation, or `fallback` for a sentence that is not known here
 * (text without English words, such as an address or a GPU name, is returned as it is).
 */
export function serverText(text: string, locale: Locale = "en", fallback?: string): string {
  if (locale !== "zh" || !text) return text;
  const s = text.trim();
  const hit = applyRules(SERVER_ZH, s);
  if (hit) return hit;
  if (CJK.test(s) || /^0x[0-9a-fA-F]+$/.test(s) || !/[A-Za-z]{2,}\s+[A-Za-z]{2,}/.test(s)) return text;
  return fallback ?? "详情暂时无法显示。";
}

function zhError(e: unknown, m: string): string {
  // Already written in Chinese by the page itself.
  if (CJK.test(m)) return m;
  const server = applyRules(SERVER_ZH, m.trim());
  if (server) return server;
  const err = e as { details?: string; message?: string; status?: number; code?: number | string; cause?: { code?: number | string; message?: string } } | null;
  const all = [m, err?.details, err?.message, err?.cause?.message].filter((x): x is string => typeof x === "string").join("\n");
  const wallet = applyRules(WALLET_ZH, all);
  if (wallet && !/revert/i.test(all)) return wallet;
  const revert = /\b([A-Z][A-Za-z0-9]+)\(/g;
  for (let r = revert.exec(all); r; r = revert.exec(all)) if (REVERT_ZH[r[1]]) return REVERT_ZH[r[1]];
  const named = Object.keys(REVERT_ZH).find((k) => new RegExp(`\\b${k}\\b`).test(all));
  if (named) return REVERT_ZH[named];
  if (wallet) return wallet;
  if (/revert/i.test(all)) return "交易未通过合约检查，已被撤回。请稍后重试。";
  const status = e instanceof ApiError ? e.status : undefined;
  if (status === 400 || status === 422) return `请求内容有误，请检查后重试。（${status}）`;
  if (status === 401) return "登录已过期，请重新连接钱包。（401）";
  if (status === 403) return "当前钱包没有权限执行此操作。（403）";
  if (status === 404) return "未找到相关内容。（404）";
  if (status === 429) return "请求太频繁，请稍后再试。（429）";
  if (status && status >= 500) return `服务暂时不可用，请稍后重试。（${status}）`;
  const code = status ?? err?.code ?? err?.cause?.code;
  return typeof code === "number" || (typeof code === "string" && /^[\w.-]{1,40}$/.test(code) && !/[A-Za-z]{2}/.test(code)) ? `操作失败，请稍后重试。（${code}）` : "操作失败，请稍后重试。";
}

/** An error as one short sentence for the user. With `locale` "zh" the result is always Chinese. */
export function friendlyError(e: unknown, locale: Locale = "en"): string {
  const m = (e as { shortMessage?: string; message?: string }).shortMessage ?? (e as Error).message ?? String(e);
  if (locale === "zh") return zhError(e, m);
  if (/User rejected|denied/i.test(m)) return "You cancelled it in your wallet.";
  if (/insufficient funds/i.test(m)) return "Not enough ETH for gas on this chain.";
  return m.length > 220 ? `${m.slice(0, 220)}…` : m;
}
