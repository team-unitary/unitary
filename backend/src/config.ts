import { z } from "zod";

const hexKey = z.string().regex(/^0x[0-9a-fA-F]{64}$/, "expected a 0x-prefixed 32-byte hex private key");
const bool = z
  .string()
  .optional()
  .transform((v) => v === "1" || v === "true");

const Env = z.object({
  NODE_ENV: z.string().default("development"),
  PORT: z.coerce.number().default(8787),
  HOST: z.string().default("0.0.0.0"),
  PUBLIC_ORIGIN: z.string().default("http://localhost:3000"),

  // Database: a postgres:// URL in production. Empty = embedded PGlite in DATA_DIR (dev/tests).
  DATABASE_URL: z.string().optional(),
  DATA_DIR: z.string().default(".data/db"),

  // Chain
  RPC_URL: z.string().default("http://127.0.0.1:8545"),
  /** Shown to wallets/browsers. Keep RPC_URL (private, paid node) separate from this public one. */
  PUBLIC_RPC_URL: z.string().optional(),
  /**
   * Node used only to read event logs (the indexer). Empty = RPC_URL. Set it when RPC_URL is a provider plan that
   * limits eth_getLogs to a few blocks per request: the indexer reads INDEXER_BATCH_BLOCKS at a time.
   */
  LOGS_RPC_URL: z.string().optional(),
  CHAIN_NAME: z.string().default("Robinhood Chain (local)"),
  EXPLORER_URL: z.string().default(""),
  UNISWAP_URL: z.string().default("https://app.uniswap.org/swap"),
  /** Deposit price protection: the user gets at least (quote - this) or the tx reverts. */
  DEPOSIT_SLIPPAGE_BPS: z.coerce.number().int().min(1).max(500).default(50),
  /** How long a reviewed deposit quote stays valid onchain. */
  QUOTE_TTL_SEC: z.coerce.number().int().min(20).max(600).default(120),
  /** Testnet only: mainnet RPC used to mirror live stock/ETH prices into the mock DEX. */
  PRICE_MIRROR_RPC_URL: z.string().optional(),
  PRICE_MIRROR_INTERVAL_MS: z.coerce.number().int().default(300_000),
  /** Testnet only: lets testers mint mock USDG + stock tokens once a day. */
  FAUCET_ENABLED: bool,
  /**
   * Optional comma list of wallets allowed to rent from paid providers (runpod, shadeform). Empty = everyone.
   * Set it on a public testnet: test tokens are free there, so open access would hand out real GPUs for nothing.
   */
  REAL_PROVIDER_WALLETS: z.string().default(""),
  /** Provider account alerts: warn below this many hours of runway or this balance. */
  PROVIDER_LOW_HOURS: z.coerce.number().default(72),
  PROVIDER_CRITICAL_HOURS: z.coerce.number().default(12),
  PROVIDER_MIN_BALANCE_USD: z.coerce.number().default(100),
  /** Slack/Discord-compatible webhook for ops alerts. */
  ALERT_WEBHOOK_URL: z.string().url().optional(),
  DEPLOYMENT_FILE: z.string().default("../contracts/deployments/localhost.json"),
  CONFIRMATIONS: z.coerce.number().default(0),
  INDEXER_BATCH_BLOCKS: z.coerce.number().default(2000),

  // Hot wallets, each with exactly one onchain role
  SETTLER_PRIVATE_KEY: hexKey,
  BONUS_GRANTER_PRIVATE_KEY: hexKey,
  ORACLE_PRIVATE_KEY: hexKey,
  RATE_SETTER_PRIVATE_KEY: hexKey,

  /**
   * UNTR deposits (UntrVault). This key only signs deposit quotes: it holds no funds and sends no transactions.
   * Empty = UNTR deposits are off. It must be a fifth key, different from the four hot wallets.
   */
  UNTR_QUOTE_SIGNER_PRIVATE_KEY: hexKey.optional(),
  /** UNTR is valued at no more than its median pool price over this many minutes. */
  UNTR_MEDIAN_WINDOW_MIN: z.coerce.number().int().min(5).max(1440).default(30),
  /** No UNTR quote until this many price samples are in the window (after a fresh start). */
  UNTR_MIN_SAMPLES: z.coerce.number().int().min(1).default(10),
  UNTR_SAMPLE_INTERVAL_MS: z.coerce.number().int().min(1000).default(60_000),
  /** Taken off the UNTR sale value, to cover the launchpad pool's own fee. */
  UNTR_VALUE_HAIRCUT_BPS: z.coerce.number().int().min(0).max(2000).default(100),

  /**
   * Tasks (TaskRewards): USDG rewards for things done on the platform. This key only signs claims: it holds no funds
   * and sends no transactions. Empty = tasks are off. It must be a key of its own, different from every other key.
   */
  TASK_SIGNER_PRIVATE_KEY: hexKey.optional(),
  /** Reward per task in USDG, as "task:amount" pairs. Leave a task out (or set 0) to turn it off. */
  TASK_REWARDS_USDG: z.string().default("first-purchase:3,send-credits:2,connect-key:2,use-ai:2,create-ai-key:2,buy-with-token:2,first-rental:3,use-template:2,host-agent:3,create-automation:3,earn-gpu:3"),
  /**
   * Credits (USD) a wallet must have bought before any task pays, so a wallet that spent nothing earns nothing.
   * The rewards are larger than the margin on this purchase: they are a marketing cost, bounded by the contract's caps.
   */
  TASK_MIN_PURCHASE_USD: z.coerce.number().int().min(1).default(10),
  /** Billed minutes a rental needs for the "first rental" task. */
  TASK_RENTAL_MIN_MINUTES: z.coerce.number().int().min(1).default(5),

  // Secrets
  SESSION_SECRET: z.string().min(32),
  /** 32-byte key (hex) that encrypts stored LLM API keys. In production, load it from your KMS/secret manager. */
  KEY_ENCRYPTION_KEY: z.string().regex(/^[0-9a-fA-F]{64}$/),
  /** Pepper for API-key fingerprints (dedup of bonuses). */
  KEY_HASH_PEPPER: z.string().min(16),
  ADMIN_TOKEN: z.string().min(24),

  // Providers
  PROVIDERS: z.string().default("mock"), // comma list: mock,runpod,shadeform,community
  RUNPOD_API_KEY: z.string().optional(),
  SHADEFORM_API_KEY: z.string().optional(),
  /** Community (supplier-owned) GPUs. Off = no enrollment and no node is activated; existing jobs still settle. */
  COMMUNITY_ENABLED: z
    .string()
    .optional()
    .transform((v) => v === undefined || v === "" || v === "1" || v === "true"),
  DEFAULT_GPU_IMAGE: z.string().default("runpod/pytorch:2.4.0-py3.11-cuda12.4.1-devel-ubuntu22.04"),
  DEFAULT_AGENT_IMAGE: z.string().default("python:3.12-slim"),

  // AI models (LLM inference resold for credits through an OpenAI-compatible gateway). Off unless the key is set.
  AI_GATEWAY_API_KEY: z.string().optional(),
  AI_GATEWAY_URL: z.string().url().default("https://ai-gateway.vercel.sh/v1"),
  /**
   * Wallets allowed to use AI models: a comma list, or "*" for everyone. Empty means everyone, except where the
   * faucet is on: test tokens are free there, so empty means nobody (otherwise anyone could spend our gateway balance).
   */
  AI_ALLOWED_WALLETS: z.string().default(""),
  /** Warn (and auto top-up, if the user turned it on) when an AI budget has this many CC left. */
  AI_LOW_BALANCE_CC: z.coerce.number().int().min(1).default(50),
  /** CC added by one auto top-up of an AI budget. */
  AI_RENEW_CC: z.coerce.number().int().min(1).max(43_200).default(500),
  AI_MODEL_SYNC_INTERVAL_MS: z.coerce.number().default(3_600_000),

  // Agent automation (one prompt -> an agent that schedules and runs itself). On wherever AI models are on.
  /** Automations one wallet can have at a time (active or paused). */
  AUTOMATION_MAX_PER_WALLET: z.coerce.number().int().min(1).default(10),
  /** A repeating automation cannot run more often than this. */
  AUTOMATION_MIN_INTERVAL_MIN: z.coerce.number().int().min(1).default(15),
  /** One run is stopped when it has used about this many CC of the owner's AI budget. */
  AUTOMATION_MAX_CC_PER_RUN: z.coerce.number().min(1).default(25),
  /** How often the scheduler looks for automations that are due. */
  AUTOMATION_TICK_MS: z.coerce.number().int().min(250).default(20_000),

  // Pay later (PayLater contract): borrow compute credits against staked UNTR. Terms are signed with
  // UNTR_QUOTE_SIGNER_PRIVATE_KEY, which must hold TERMS_SIGNER_ROLE on the contract.
  /** Credit line as a share of the stake's value. 2500 = a stake worth $100 backs $25 of loans. */
  PAYLATER_LTV_BPS: z.coerce.number().int().min(100).max(9000).default(2500),
  /** Fee per 30 days of term, in basis points of the principal. Fixed when borrowing. */
  /** Added to what is owed when a stake is taken for an unpaid loan. */
  PAYLATER_LATE_BPS: z.coerce.number().int().min(0).max(5000).default(1000),
  /** Development chains without a UNTR pool: value one UNTR at this many dollars. Never set on mainnet. */
  PAYLATER_DEV_USD_PER_UNTR: z.coerce.number().min(0).default(0),
  PAYLATER_INTERVAL_MS: z.coerce.number().int().min(250).default(60_000),

  // Economics
  MARGIN_BPS: z.coerce.number().default(2000), // 20% on provider cost
  RATE_CHANGE_THRESHOLD_BPS: z.coerce.number().default(300), // only push onchain if price moved > 3%
  API_KEY_BONUS_CC: z.coerce.number().default(500),
  // Referrals: bonus credits for the referrer once a wallet it referred has bought this much. 0 turns referrals off.
  REFERRAL_BONUS_CC: z.coerce.number().min(0).default(100),
  REFERRAL_MIN_PURCHASE_USD: z.coerce.number().min(0).default(5),
  BONUS_REQUIRES_PURCHASE_USD: z.coerce.number().default(0),

  // Timing. MINUTE_MS lets tests run a "billing minute" in one second.
  MINUTE_MS: z.coerce.number().default(60_000),
  METER_INTERVAL_MS: z.coerce.number().default(15_000),
  SETTLE_EVERY_MINUTES: z.coerce.number().default(15),
  ORCHESTRATOR_INTERVAL_MS: z.coerce.number().default(3_000),
  INDEXER_INTERVAL_MS: z.coerce.number().default(2_000),
  MAX_LISTINGS_PER_PROVIDER: z.coerce.number().int().min(1).default(40), // one per GPU model (cheapest available), capped
  /** Largest GPU memory (GB) listed from RunPod and Shadeform: small machines only. 0 = no limit. */
  PROVIDER_MAX_VRAM_GB: z.coerce.number().int().min(0).default(24),
  LISTING_SYNC_INTERVAL_MS: z.coerce.number().default(3_600_000),
  NODE_OFFLINE_AFTER_MS: z.coerce.number().default(180_000),
  LOW_BALANCE_AGENT_MINUTES: z.coerce.number().default(120),
  LOW_BALANCE_GPU_MINUTES: z.coerce.number().default(10),
  RENEW_BLOCK_MINUTES: z.coerce.number().default(1440),

  DEBUG_SQL: bool,
});

export type Config = z.infer<typeof Env>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = Env.safeParse(env);
  if (!parsed.success) {
    const msg = parsed.error.issues.map((i) => `  ${i.path.join(".")}: ${i.message}`).join("\n");
    throw new Error(`Invalid configuration:\n${msg}\nSee backend/.env.example`);
  }
  return parsed.data;
}
