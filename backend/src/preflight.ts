import { privateKeyToAccount } from "viem/accounts";
import type { Config } from "./config.ts";
import type { Deployment } from "./chain.ts";

export const MAINNET_CHAIN_ID = 4663;

/**
 * Settings that are fine on a test chain but must never reach mainnet, where credits are real money.
 * `errors` stop the backend from starting; `warnings` are logged.
 */
export function productionChecks(cfg: Config, deployment: Deployment): { errors: string[]; warnings: string[] } {
  const errors: string[] = [];
  const warnings: string[] = [];
  const providers = cfg.PROVIDERS.split(",").map((s) => s.trim()).filter(Boolean);
  const local = /localhost|127\.0\.0\.1|0\.0\.0\.0/;

  if (cfg.FAUCET_ENABLED) errors.push("FAUCET_ENABLED must be off on mainnet");
  if (cfg.PAYLATER_DEV_USD_PER_UNTR > 0) errors.push("PAYLATER_DEV_USD_PER_UNTR is a development setting (a made-up UNTR price); remove it on mainnet");
  if (providers.includes("mock")) errors.push("PROVIDERS must not include the mock provider on mainnet (it would bill users for machines that do not exist)");
  if (deployment.payments?.mock) errors.push("the deployment file uses the mock DEX; mainnet needs the real Uniswap addresses");
  if (!deployment.payments) errors.push("the deployment file has no payment (Uniswap) addresses");
  if (cfg.PRICE_MIRROR_RPC_URL) errors.push("PRICE_MIRROR_RPC_URL is a testnet setting; remove it on mainnet");
  if (cfg.MINUTE_MS !== 60_000) errors.push("MINUTE_MS must be 60000 on mainnet (a billing minute must be a real minute)");
  if (!cfg.DATABASE_URL) errors.push("DATABASE_URL (hosted Postgres) is required on mainnet; the embedded database is for development");
  if (local.test(cfg.RPC_URL)) errors.push("RPC_URL points at a local node");
  if (!/^https:\/\//.test(cfg.PUBLIC_ORIGIN) || local.test(cfg.PUBLIC_ORIGIN)) errors.push("PUBLIC_ORIGIN must be the real https web address");
  if (cfg.MARGIN_BPS < 0) errors.push("MARGIN_BPS must not be negative");

  // Each hot key holds one role. They must be four different keys, and the ones the contracts were deployed for.
  const signers = {
    settler: privateKeyToAccount(cfg.SETTLER_PRIVATE_KEY as `0x${string}`).address.toLowerCase(),
    bonusGranter: privateKeyToAccount(cfg.BONUS_GRANTER_PRIVATE_KEY as `0x${string}`).address.toLowerCase(),
    oracle: privateKeyToAccount(cfg.ORACLE_PRIVATE_KEY as `0x${string}`).address.toLowerCase(),
    rateSetter: privateKeyToAccount(cfg.RATE_SETTER_PRIVATE_KEY as `0x${string}`).address.toLowerCase(),
  };
  if (new Set(Object.values(signers)).size !== 4) errors.push("the four hot-wallet keys must be four different keys");
  for (const [role, addr] of Object.entries(signers)) {
    const want = deployment.roles?.[role]?.toLowerCase();
    if (!want) errors.push(`the deployment file does not record the ${role} address`);
    else if (want !== addr) errors.push(`${role} key is for ${addr}, but the contracts gave that role to ${want}`);
    if (deployment.roles?.admin?.toLowerCase() === addr || deployment.roles?.treasury?.toLowerCase() === addr) {
      errors.push(`${role} hot key is also the admin or the treasury; those must be the multisig`);
    }
  }

  if (cfg.UNTR_QUOTE_SIGNER_PRIVATE_KEY) {
    const q = privateKeyToAccount(cfg.UNTR_QUOTE_SIGNER_PRIVATE_KEY as `0x${string}`).address.toLowerCase();
    if (Object.values(signers).includes(q)) errors.push("the UNTR quote signer must be its own key, not one of the four hot wallets");
    if (deployment.roles?.admin?.toLowerCase() === q || deployment.roles?.treasury?.toLowerCase() === q) errors.push("the UNTR quote signer is also the admin or the treasury");
    if (!deployment.contracts.UntrVault || !deployment.untr) errors.push("UNTR_QUOTE_SIGNER_PRIVATE_KEY is set but the deployment file has no UntrVault");
    else if (deployment.roles?.quoteSigner && deployment.roles.quoteSigner.toLowerCase() !== q) errors.push(`the UNTR quote signer key is for ${q}, but UntrVault was deployed for ${deployment.roles.quoteSigner.toLowerCase()}`);
  }

  if (cfg.TASK_SIGNER_PRIVATE_KEY) {
    const t = privateKeyToAccount(cfg.TASK_SIGNER_PRIVATE_KEY as `0x${string}`).address.toLowerCase();
    const others = [...Object.values(signers), ...(cfg.UNTR_QUOTE_SIGNER_PRIVATE_KEY ? [privateKeyToAccount(cfg.UNTR_QUOTE_SIGNER_PRIVATE_KEY as `0x${string}`).address.toLowerCase()] : [])];
    if (others.includes(t)) errors.push("the task signer must be its own key, not a hot wallet or the UNTR quote signer");
    if (deployment.roles?.admin?.toLowerCase() === t || deployment.roles?.treasury?.toLowerCase() === t) errors.push("the task signer is also the admin or the treasury");
    if (!deployment.contracts.TaskRewards) errors.push("TASK_SIGNER_PRIVATE_KEY is set but the deployment file has no TaskRewards");
    else if (deployment.roles?.taskSigner && deployment.roles.taskSigner.toLowerCase() !== t) errors.push(`the task signer key is for ${t}, but TaskRewards was deployed for ${deployment.roles.taskSigner.toLowerCase()}`);
  }

  if (!providers.includes("runpod") && !providers.includes("shadeform")) warnings.push("no real GPU provider is enabled");
  // Founder decision 2026-12-21: launch without a Slack/Discord webhook. Low provider balance then only shows in the
  // log and in /v1/admin/overview, so somebody has to look there.
  if (!cfg.ALERT_WEBHOOK_URL) warnings.push("ALERT_WEBHOOK_URL is not set: nobody is alerted when a provider balance runs low, and at $0 every running machine stops");
  if (cfg.COMMUNITY_ENABLED) warnings.push("community GPUs are enabled: node benchmarks are self-reported, so only enable this once suppliers are vetted");
  if (cfg.BONUS_REQUIRES_PURCHASE_USD <= 0) warnings.push("BONUS_REQUIRES_PURCHASE_USD is 0: the API-key bonus is granted without any purchase and can be farmed");
  if (/rpc\.mainnet\.chain\.robinhood\.com/.test(cfg.RPC_URL)) warnings.push("RPC_URL is the public rate-limited RPC; use a paid RPC for production");
  if (cfg.CONFIRMATIONS < 1) warnings.push("CONFIRMATIONS is 0; use at least 1-2 on mainnet");
  return { errors, warnings };
}
