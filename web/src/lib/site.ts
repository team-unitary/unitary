// Single place for brand + copy data. Brand config: change BRAND to rename the whole site.
export const BRAND = {
  name: "Unitary",
  credit: "CC",
  creditLong: "Compute Credit",
  tagline: "Compute, tokenized.",
  usdPerCredit: 0.01,
};

// The Unitary token. It trades on the Pons launchpad; CC stays the fixed-price compute credit.
export const TOKEN = {
  symbol: "UNTR",
  address: "0x638d22df6f049a1c56abe9ab0e72a561a14a8680",
  buyUrl: "https://ponsfamily.com/launchpad/0x638d22df6f049a1c56abe9ab0e72a561a14a8680",
  venue: "Pons",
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
    q: "What is UNTR, and how is it different from CC?",
    a: "UNTR is the official Unitary token on Robinhood Chain. Its only contract address is 0x638d22df6f049a1c56abe9ab0e72a561a14a8680, and it trades on the open market, so its price moves. CC is the compute credit: its price is fixed at $0.01 and it is what you spend on GPUs and agents. Two tokens, two contracts, both ours.",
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
  { use: "LLM credit", how: "Pay for model tokens in CC, no provider key needed: OpenAI, Claude, Gemini and Grok models in the AI models tab or over the API.", live: true },
];

/** Official accounts, shown in the footers. */
export const SOCIAL = [
  { name: "X", label: "Unitary on X", href: "https://x.com/UnitaryCompute", icon: "M18.901 1.153h3.68l-8.04 9.19L24 22.846h-7.406l-5.8-7.584-6.638 7.584H.474l8.6-9.83L0 1.154h7.594l5.243 6.932ZM17.61 20.644h2.039L6.486 3.24H4.298Z" },
  { name: "GitHub", label: "Unitary on GitHub", href: "https://github.com/team-unitary", icon: "M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12" },
] as const;
