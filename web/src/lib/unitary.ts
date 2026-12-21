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
  /** Supplier earnings can be paid in UNTR on this deployment (the UntrPayout contract is deployed). */
  untrPayout?: boolean;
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
  lastError: string | null;
  ccBurned: string | null;
  bonusUsed: string | null;
  ccRefunded: string | null;
  openedTx: string | null;
  closedTx: string | null;
  openedAt?: string | null;
  closedAt?: string | null;
};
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

export function friendlyError(e: unknown): string {
  const m = (e as { shortMessage?: string; message?: string }).shortMessage ?? (e as Error).message ?? String(e);
  if (/User rejected|denied/i.test(m)) return "You cancelled it in your wallet.";
  if (/insufficient funds/i.test(m)) return "Not enough ETH for gas on this chain.";
  return m.length > 220 ? `${m.slice(0, 220)}…` : m;
}
