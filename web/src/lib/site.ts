// Single place for brand + copy data. Brand config: change BRAND to rename the whole site.
// Copy is L(english, chinese); components read it with t(...).
import { L, type Loc } from "./locale";

export const BRAND = {
  name: "Unitary",
  credit: "CC",
  creditLong: L("Compute Credit", "算力积分"),
  tagline: L("Compute, tokenized.", "算力，代币化。"),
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
  { id: "product", label: L("Product", "产品") },
  { id: "pricing", label: L("Pricing", "价格") },
  { id: "earn", label: L("Earn", "赚取收益") },
  { id: "developers", label: L("Developers", "开发者") },
  { id: "faq", label: L("FAQ", "常见问题") },
];

export type Gpu = {
  name: string;
  vram: string;
  ccPerHour: number;
  source: "Provider" | "Community";
  tier: Loc;
  region: Loc;
};

// Indicative example prices from the spec (§7.2). Real prices come from provider quotes.
export const GPUS: Gpu[] = [
  { name: "H100 SXM", vram: "80 GB", ccPerHour: 300, source: "Provider", tier: L("Datacenter", "数据中心"), region: L("US-East", "美国东部") },
  { name: "A100", vram: "80 GB", ccPerHour: 168, source: "Provider", tier: L("Datacenter", "数据中心"), region: L("EU-West", "欧洲西部") },
  { name: "L40S", vram: "48 GB", ccPerHour: 108, source: "Provider", tier: L("Datacenter", "数据中心"), region: L("US-West", "美国西部") },
  { name: "RTX 5090", vram: "32 GB", ccPerHour: 60, source: "Community", tier: L("Verified node", "已验证节点"), region: L("Global", "全球") },
  { name: "RTX 4090", vram: "24 GB", ccPerHour: 48, source: "Provider", tier: L("Datacenter", "数据中心"), region: L("US-East", "美国东部") },
  { name: "RTX 4090", vram: "24 GB", ccPerHour: 40, source: "Community", tier: L("Verified node", "已验证节点"), region: L("Global", "全球") },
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
    q: L("What is a Compute Credit?", "什么是算力积分？"),
    a: L(
      "CC is a prepaid compute unit on Robinhood Chain with a fixed price: 1 CC = $0.01. You spend it on GPU rentals, 24/7 AI agents and other workloads, billed by the minute. It is prepaid compute, not an investment product.",
      "CC 是 Robinhood Chain 上的预付算力单位，价格固定：1 CC = 0.01 美元。你可以用它支付 GPU 租用、7×24 小时 AI 智能体及其他任务，按分钟计费。它是预付算力，不是投资产品。",
    ),
  },
  {
    q: L("What is UNTR, and how is it different from CC?", "UNTR 是什么？它和 CC 有什么区别？"),
    a: L(
      "UNTR is the official Unitary token on Robinhood Chain. Its only contract address is 0x638d22df6f049a1c56abe9ab0e72a561a14a8680, and it trades on the open market, so its price moves. CC is the compute credit: its price is fixed at $0.01 and it is what you spend on GPUs and agents. Two tokens, two contracts, both ours.",
      "UNTR 是 Unitary 在 Robinhood Chain 上的官方代币，唯一的合约地址是 0x638d22df6f049a1c56abe9ab0e72a561a14a8680。它在公开市场交易，价格会波动。CC 是算力积分，价格固定为 0.01 美元，用来支付 GPU 和智能体的费用。两种代币，两个合约，均由我们发行。",
    ),
  },
  {
    q: L("How do I pay with stock tokens?", "如何用股票代币支付？"),
    a: L(
      "Pick a supported stock token at checkout. It is swapped to USDG and credits are minted in a single atomic transaction. If the swap fails or slippage is too high, nothing happens and nothing is charged.",
      "结算时选择一种受支持的股票代币即可。它会被兑换成 USDG，并在同一笔原子交易中铸造积分。如果兑换失败或滑点过高，交易不会执行，也不会扣款。",
    ),
  },
  {
    q: L("Can I send credits to another wallet?", "我可以把积分转到其他钱包吗？"),
    a: L(
      "Yes. CC is a standard token. Send it to any wallet, and whoever connects that wallet can spend the credits right away. Bonus credits are tied to your wallet and can't be transferred.",
      "可以。CC 是标准代币，可以转到任意钱包，连接该钱包的人可以立即使用这些积分。奖励积分与你的钱包绑定，无法转让。",
    ),
  },
  {
    q: L("Why do I get bonus credits for connecting an API key?", "为什么连接 API 密钥可以获得奖励积分？"),
    a: L(
      "Connect a valid LLM API key and your agents can use it on our compute. As a welcome, we add one-time bonus GPU credits to your wallet. We check the key with a free call, store it encrypted, and you can delete it anytime.",
      "连接一个有效的大模型 API 密钥后，你的智能体就能在我们的算力上使用它。作为欢迎礼，我们会向你的钱包一次性发放 GPU 奖励积分。我们通过一次免费调用验证密钥，加密存储，你可以随时删除。",
    ),
  },
  {
    q: L("Where do the GPUs come from?", "GPU 从哪里来？"),
    a: L(
      "From vetted cloud providers, plus community GPUs listed by people like you. Every node is benchmarked, monitored and spot-checked. Sensitive workloads run only on provider hardware.",
      "来自经过审核的云服务商，以及像你一样的用户挂出的社区 GPU。每个节点都经过性能测试、持续监控和抽查。敏感任务只在云服务商的硬件上运行。",
    ),
  },
  {
    q: L("What happens to unused credits on a job?", "任务中没用完的积分怎么办？"),
    a: L(
      "Credits are locked in escrow when a job starts and settled onchain as you use them. When you stop, everything you didn't use goes straight back to your wallet.",
      "任务开始时，积分会锁定在链上托管合约中，并随使用在链上结算。停止任务后，未使用的部分会立即退回你的钱包。",
    ),
  },
];

// Everything one CC balance pays for. Shown in the app (Credits and Earn tabs).
export const CC_USES: Array<{ use: Loc; how: Loc; live: boolean }> = [
  { use: L("GPU compute", "GPU 算力"), how: L("Rent any GPU by the minute: datacenter or community. Unused minutes are refunded.", "按分钟租用任意 GPU：数据中心或社区机器均可。未使用的分钟数会退还。"), live: true },
  { use: L("Model hosting", "模型托管"), how: L("Run an open LLM (DeepSeek, Llama, Qwen, Mistral) on a GPU you rent.", "在你租用的 GPU 上运行开源大模型（DeepSeek、Llama、Qwen、Mistral）。"), live: true },
  { use: L("Agent hosting", "智能体托管"), how: L("Keep an AI agent online 24/7 with auto-renew and low-balance alerts.", "让 AI 智能体 7×24 小时在线，支持自动续费和余额不足提醒。"), live: true },
  { use: L("Cloud servers", "云服务器"), how: L("Any long-running workload: inference endpoint, training, notebook, bot.", "任何长时间运行的任务：推理接口、模型训练、Notebook、机器人。"), live: true },
  { use: L("Transfer", "转账"), how: L("Send CC to any wallet. That wallet can spend it right away.", "把 CC 发送到任意钱包，对方可以立即使用。"), live: true },
  { use: L("LLM credit", "大模型额度"), how: L("Pay for model tokens in CC, no provider key needed: OpenAI, Claude, Gemini and Grok models in the AI models tab or over the API.", "用 CC 支付模型 token 费用，无需服务商密钥：可在「AI 模型」页或通过 API 使用 OpenAI、Claude、Gemini 和 Grok 模型。"), live: true },
];

/** Official accounts, shown in the footers. */
export const SOCIAL = [
  { name: "X", label: L("Unitary on X", "Unitary 的 X 账号"), href: "https://x.com/UnitaryCompute", icon: "M18.901 1.153h3.68l-8.04 9.19L24 22.846h-7.406l-5.8-7.584-6.638 7.584H.474l8.6-9.83L0 1.154h7.594l5.243 6.932ZM17.61 20.644h2.039L6.486 3.24H4.298Z" },
  { name: "GitHub", label: L("Unitary on GitHub", "Unitary 的 GitHub"), href: "https://github.com/team-unitary", icon: "M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12" },
] as const;
