import { readFileSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  createPublicClient,
  createWalletClient,
  defineChain,
  http,
  type Abi,
  type Address,
  type Hash,
  type PublicClient,
  type WalletClient,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import type { Config } from "./config.ts";

const here = dirname(fileURLToPath(import.meta.url));
const abiDir = join(here, "../../contracts/abi");

function loadAbi(name: string): Abi {
  return JSON.parse(readFileSync(join(abiDir, `${name}.json`), "utf8")) as Abi;
}

export const ABI = {
  ComputeCredit: loadAbi("ComputeCredit"),
  BonusLedger: loadAbi("BonusLedger"),
  PricingConfig: loadAbi("PricingConfig"),
  CreditVault: loadAbi("CreditVault"),
  PaymentRouter: loadAbi("PaymentRouter"),
  SupplierRegistry: loadAbi("SupplierRegistry"),
  PayoutVault: loadAbi("PayoutVault"),
  JobEscrow: loadAbi("JobEscrow"),
  UntrVault: loadAbi("UntrVault"),
  UntrPayout: loadAbi("UntrPayout"),
  TaskRewards: loadAbi("TaskRewards"),
  AgentVault: loadAbi("AgentVault"),
  PayLater: loadAbi("PayLater"),
  ERC20: loadAbi("ERC20"),
};

export type ContractName = Exclude<keyof typeof ABI, "ERC20">;

export type PaymentAsset = { symbol: string; name: string; address: Address; decimals: number };
export type PaymentsConfig = {
  swapRouter: Address;
  quoter: Address;
  weth: Address;
  feeTiers: number[];
  tokens: PaymentAsset[];
  mock: boolean;
};

export type Deployment = {
  network: string;
  chainId: number;
  startBlock: string;
  contracts: Record<string, Address>;
  payments?: PaymentsConfig;
  /** UNTR deposits: the Uniswap v4 pool the token is priced from. The token and vault are in `contracts`. */
  untr?: { poolManager: Address; poolId: `0x${string}` };
  roles?: Record<string, Address>;
};

type Signer = "settler" | "bonusGranter" | "oracle" | "rateSetter";

export type Chain = {
  deployment: Deployment;
  pub: PublicClient;
  /** Reads event logs and the block they are complete up to. The same node as `pub` unless LOGS_RPC_URL is set. */
  logs: PublicClient;
  addr: (name: ContractName | "USDG") => Address;
  read: <T = unknown>(name: ContractName, fn: string, args?: unknown[]) => Promise<T>;
  /** Sends a tx from one of the backend hot wallets, serialized per wallet, and waits for the receipt. */
  write: (signer: Signer, name: ContractName, fn: string, args: unknown[]) => Promise<Hash>;
  /** Same as write, for any address + ABI (mock DEX price mirror, testnet faucet). */
  writeTo: (signer: Signer, address: Address, abi: Abi, fn: string, args: unknown[]) => Promise<Hash>;
  signerAddress: (signer: Signer) => Address;
};

export function loadDeployment(cfg: Config): Deployment {
  const file = isAbsolute(cfg.DEPLOYMENT_FILE) ? cfg.DEPLOYMENT_FILE : resolve(here, "..", cfg.DEPLOYMENT_FILE);
  return JSON.parse(readFileSync(file, "utf8")) as Deployment;
}

export function connectChain(cfg: Config): Chain {
  const deployment = loadDeployment(cfg);
  const chain = defineChain({
    id: deployment.chainId,
    name: deployment.network,
    nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
    rpcUrls: { default: { http: [cfg.RPC_URL] } },
  });
  // The public RPC answers 429 in bursts. Back off long enough to ride one out (0.2 s doubling, about 12 s in all).
  const transport = http(cfg.RPC_URL, { retryCount: 6, retryDelay: 200, timeout: 20_000 });
  const pub = createPublicClient({ chain, transport, pollingInterval: 1_000 }) as PublicClient;
  const logs = cfg.LOGS_RPC_URL
    ? (createPublicClient({ chain, transport: http(cfg.LOGS_RPC_URL, { retryCount: 6, retryDelay: 200, timeout: 20_000 }) }) as PublicClient)
    : pub;

  const keys: Record<Signer, `0x${string}`> = {
    settler: cfg.SETTLER_PRIVATE_KEY as `0x${string}`,
    bonusGranter: cfg.BONUS_GRANTER_PRIVATE_KEY as `0x${string}`,
    oracle: cfg.ORACLE_PRIVATE_KEY as `0x${string}`,
    rateSetter: cfg.RATE_SETTER_PRIVATE_KEY as `0x${string}`,
  };
  const wallets = {} as Record<Signer, WalletClient>;
  const queues = {} as Record<Signer, Promise<unknown>>;
  for (const s of Object.keys(keys) as Signer[]) {
    wallets[s] = createWalletClient({ chain, transport, account: privateKeyToAccount(keys[s]) });
    queues[s] = Promise.resolve();
  }

  const addr = (name: ContractName | "USDG"): Address => {
    const a = deployment.contracts[name];
    if (!a) throw new Error(`Contract ${name} missing from deployment file`);
    return a;
  };

  const writeTo = (signer: Signer, address: Address, abi: Abi, fn: string, args: unknown[]): Promise<Hash> => {
    const run = async () => {
      const w = wallets[signer];
      const { request } = await pub.simulateContract({ address, abi, functionName: fn, args, account: w.account! });
      const hash = await w.writeContract(request);
      const receipt = await pub.waitForTransactionReceipt({ hash, timeout: 120_000 });
      if (receipt.status !== "success") throw new Error(`${fn} on ${address} reverted in ${hash}`);
      return hash;
    };
    const p = queues[signer].then(run, run);
    queues[signer] = p.catch(() => undefined);
    return p;
  };

  return {
    deployment,
    pub,
    logs,
    addr,
    signerAddress: (s) => wallets[s].account!.address,
    read: async <T>(name: ContractName, fn: string, args: unknown[] = []) =>
      (await pub.readContract({ address: addr(name), abi: ABI[name], functionName: fn, args })) as T,
    write: (signer, name, fn, args) => writeTo(signer, addr(name), ABI[name], fn, args),
    writeTo,
  };
}
