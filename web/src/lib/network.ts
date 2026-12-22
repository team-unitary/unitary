// Public mainnet facts shown in the docs. Source of truth: contracts/deployments/robinhoodMainnet.json
// and contracts/scripts/payment-assets.ts. Update this file whenever those change.
import { L, type Loc } from "./locale";

export const NETWORK = {
  name: "Robinhood Chain",
  chainId: 4663,
  rpcUrl: "https://rpc.mainnet.chain.robinhood.com",
  explorer: "https://robinhoodchain.blockscout.com",
  apiUrl: "https://api.unitary.cloud",
  appUrl: "https://unitary.cloud/app",
  contact: "contact@unitary.cloud",
};

export const CONTRACTS: Array<{ name: string; address: string; role: Loc }> = [
  { name: "ComputeCredit (CC)", address: "0xea54f58c35ee4524a6e72154ec12557967bc8996", role: L("The CC token. ERC-20, 18 decimals.", "CC 代币。ERC-20，18 位小数。") },
  { name: "Unitary token (UNTR)", address: "0x638d22df6f049a1c56abe9ab0e72a561a14a8680", role: L("The official Unitary token. ERC-20, traded on the open market. Separate from CC.", "Unitary 官方代币。ERC-20，在公开市场交易，与 CC 相互独立。") },
  { name: "CreditVault", address: "0x1c19261bcd8f1978e743f173e3839f5d905c5246", role: L("Takes USDG and mints CC at the fixed price.", "收取 USDG，并按固定价格铸造 CC。") },
  { name: "PaymentRouter", address: "0x46092c5a377cb7db0e5e029f462b282c98c9f6d0", role: L("Swaps ETH or a stock token to USDG and mints CC in one transaction.", "在一笔交易中把 ETH 或股票代币兑换成 USDG 并铸造 CC。") },
  { name: "PricingConfig", address: "0x155489d514a2a303aaf8319c4ddb78092918518f", role: L("Holds every listing's CC-per-minute price and the supplier payout terms.", "保存每个机型的每分钟 CC 价格以及供应方的结算条款。") },
  { name: "JobEscrow", address: "0xf245dab9a6c16ef5f0e879e46371b3eeb91ad808", role: L("Locks credits for a job, settles used minutes, refunds the rest.", "为任务锁定积分，按已用分钟结算，其余退还。") },
  { name: "BonusLedger", address: "0x3b33550f000a9c09a3db60886e31191dc4dbfd57", role: L("Tracks non-transferable bonus credits.", "记录不可转让的奖励积分。") },
  { name: "SupplierRegistry", address: "0x94cc6e8ba48f8f4d97b051ca76b5232c357c7ade", role: L("Community GPU nodes, their status and reputation.", "社区 GPU 节点及其状态和信誉。") },
  { name: "PayoutVault", address: "0x23ba1389c03037cef7895438f1fcc06b032d4728", role: L("Supplier earnings and payouts in CC or USDG.", "供应方收益，以及以 CC 或 USDG 发放的结算。") },
  { name: "UntrVault", address: "0x77c07b2e1d34ff6a2c1ff0d1e46b4a2989ece70c", role: L("Burns UNTR from the user's wallet and mints CC at the reviewed value plus a bonus, within onchain caps.", "从用户钱包销毁 UNTR，并按确认的价值加奖励铸造 CC，受链上限额约束。") },
  { name: "UntrPayout", address: "0x0496c5f6eeae21a87f49d68678b27f18a71daf55", role: L("Lets a supplier swap claimed USDG for UNTR at a signed quote, within an onchain price floor and caps.", "供应方可按签名报价把已领取的 USDG 兑换成 UNTR，受链上最低价格和限额约束。") },
  { name: "TaskRewards",address: "0x3e7a8e330db43c1fbef9774b7e3df0ca02b58089", role: L("Pays the USDG rewards for finished tasks from its own balance.", "用自身余额发放完成任务后的 USDG 奖励。") },
];

export const PAYMENT_TOKENS: Array<{ symbol: string; name: string; nameZh?: string; address?: string }> = [
  { symbol: "USDG", name: "Global Dollar", address: "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168" },
  { symbol: "ETH", name: "Ether (native)", nameZh: "以太币（原生）" },
  { symbol: "TSLA", name: "Tesla", address: "0x322F0929c4625eD5bAd873c95208D54E1c003b2d" },
  { symbol: "AMZN", name: "Amazon", address: "0x12f190a9F9d7D37a250758b26824B97CE941bF54" },
  { symbol: "MSFT", name: "Microsoft", address: "0xe93237C50D904957Cf27E7B1133b510C669c2e74" },
  { symbol: "NVDA", name: "NVIDIA", address: "0xd0601CE157Db5bdC3162BbaC2a2C8aF5320D9EEC" },
  { symbol: "ANT", name: "Anthropic", address: "0xbbB6c29bCc3a1028A2B54310DF73F4F7A3bcB373" },
  { symbol: "GOOGL", name: "Alphabet", address: "0x2e0847E8910a9732eB3fb1bb4b70a580ADAD4FE3" },
  { symbol: "META", name: "Meta", address: "0xc0D6457C16Cc70d6790Dd43521C899C87ce02f35" },
  { symbol: "INTC", name: "Intel", address: "0xc72b96e0E48ecd4DC75E1e45396e26300BC39681" },
];

export const addressUrl = (address: string) => `${NETWORK.explorer}/address/${address}`;

/**
 * The command a supplier runs on their GPU box. It starts a stock Node image, adds the Docker client, and runs the
 * agent served from this site, so the code a supplier runs always comes from our own domain.
 */
export function nodeAgentCommand(site: string, apiUrl: string, token: string): string {
  const boot = `apt-get update -qq && apt-get install -y -qq docker.io curl >/dev/null && curl -fsSL ${site}/node-agent.ts -o /agent.ts && exec node /agent.ts`;
  return `docker run -d --name unitary-node --restart unless-stopped --gpus all -v /var/run/docker.sock:/var/run/docker.sock -e UNITARY_API=${apiUrl} -e NODE_TOKEN=${token} -e PUBLIC_HOST=$(curl -s ifconfig.me) node:24-slim sh -c '${boot}'`;
}
