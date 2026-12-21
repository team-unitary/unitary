// Single place for brand + copy data. Brand config: change BRAND to rename the whole site.
export const BRAND = {
  name: "Unitary",
  credit: "CC",
  creditLong: "Compute Credit",
  tagline: "Compute, tokenized.",
  usdPerCredit: 0.01,
};

export const NAV = [
  { id: "product", label: "Product" },
  { id: "pricing", label: "Pricing" },
  { id: "earn", label: "Earn" },
  { id: "developers", label: "Developers" },
  { id: "faq", label: "FAQ" },
];

export type Gpu = {
  name: string;
  vram: string;
  ccPerHour: number;
  source: "Provider" | "Community";
  tier: string;
  region: string;
};

// Indicative example prices from the spec (§7.2). Real prices come from provider quotes.
export const GPUS: Gpu[] = [
  { name: "H100 SXM", vram: "80 GB", ccPerHour: 300, source: "Provider", tier: "Datacenter", region: "US-East" },
  { name: "A100", vram: "80 GB", ccPerHour: 168, source: "Provider", tier: "Datacenter", region: "EU-West" },
  { name: "L40S", vram: "48 GB", ccPerHour: 108, source: "Provider", tier: "Datacenter", region: "US-West" },
  { name: "RTX 5090", vram: "32 GB", ccPerHour: 60, source: "Community", tier: "Verified node", region: "Global" },
  { name: "RTX 4090", vram: "24 GB", ccPerHour: 48, source: "Provider", tier: "Datacenter", region: "US-East" },
  { name: "RTX 4090", vram: "24 GB", ccPerHour: 40, source: "Community", tier: "Verified node", region: "Global" },
];

export const SUPPLIER_RATES: Record<string, number> = {
  "RTX 4090": 40,
  "RTX 5090": 60,
  "A100 80GB": 140,
  "H100 80GB": 250,
};

export const STOCK_TOKENS = ["TSLA", "NVDA", "AAPL", "AMZN", "MSFT"];

export const FAQS = [
  {
    q: "What is a Compute Credit?",
    a: "CC is a prepaid compute unit on Robinhood Chain with a fixed price: 1 CC = $0.01. You spend it on GPU rentals, 24/7 AI agents and other workloads, billed by the minute. It is prepaid compute, not an investment product.",
  },
  {
    q: "How do I pay with stock tokens?",
    a: "Pick a supported stock token at checkout. It is swapped to USDG and credits are minted in a single atomic transaction. If the swap fails or slippage is too high, nothing happens and nothing is charged.",
  },
  {
    q: "Can I send credits to another wallet?",
    a: "Yes. CC is a standard token. Send it to any wallet, and whoever connects that wallet can spend the credits right away. Bonus credits are tied to your wallet and can't be transferred.",
  },
  {
    q: "Why do I get bonus credits for connecting an API key?",
    a: "Connect a valid LLM API key and your agents can use it on our compute. As a welcome, we add one-time bonus GPU credits to your wallet. We check the key with a free call, store it encrypted, and you can delete it anytime.",
  },
  {
    q: "Where do the GPUs come from?",
    a: "From vetted cloud providers, plus community GPUs listed by people like you. Every node is benchmarked, monitored and spot-checked. Sensitive workloads run only on provider hardware.",
  },
  {
    q: "What happens to unused credits on a job?",
    a: "Credits are locked in escrow when a job starts and settled onchain as you use them. When you stop, everything you didn't use goes straight back to your wallet.",
  },
];

// Everything one CC balance pays for. Shown in the app (Credits and Earn tabs).
export const CC_USES: Array<{ use: string; how: string; live: boolean }> = [
  { use: "GPU compute", how: "Rent any GPU by the minute: datacenter or community. Unused minutes are refunded.", live: true },
  { use: "Model hosting", how: "Run an open LLM (DeepSeek, Llama, Qwen, Mistral) on a GPU you rent.", live: true },
  { use: "Agent hosting", how: "Keep an AI agent online 24/7 with auto-renew and low-balance alerts.", live: true },
  { use: "Cloud servers", how: "Any long-running workload: inference endpoint, training, notebook, bot.", live: true },
  { use: "Transfer", how: "Send CC to any wallet. That wallet can spend it right away.", live: true },
  { use: "LLM credit", how: "Pay for model tokens in CC without your own provider key. Today, closed models run on your own key.", live: false },
];
