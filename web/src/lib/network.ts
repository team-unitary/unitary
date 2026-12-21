// Public mainnet facts shown in the docs. Source of truth: contracts/deployments/robinhoodMainnet.json
// and contracts/scripts/payment-assets.ts. Update this file whenever those change.
export const NETWORK = {
  name: "Robinhood Chain",
  chainId: 4663,
  rpcUrl: "https://rpc.mainnet.chain.robinhood.com",
  explorer: "https://robinhoodchain.blockscout.com",
  apiUrl: "https://api.unitary.cloud",
  appUrl: "https://unitary.cloud/app",
  contact: "contact@unitary.cloud",
};

export const CONTRACTS: Array<{ name: string; address: string; role: string }> = [
  { name: "ComputeCredit (CC)", address: "0xea54f58c35ee4524a6e72154ec12557967bc8996", role: "The CC token. ERC-20, 18 decimals." },
  { name: "Unitary token (UNTR)", address: "0x638d22df6f049a1c56abe9ab0e72a561a14a8680", role: "The official Unitary token. ERC-20, traded on the open market. Separate from CC." },
  { name: "CreditVault", address: "0x1c19261bcd8f1978e743f173e3839f5d905c5246", role: "Takes USDG and mints CC at the fixed price." },
  { name: "PaymentRouter", address: "0x46092c5a377cb7db0e5e029f462b282c98c9f6d0", role: "Swaps ETH or a stock token to USDG and mints CC in one transaction." },
  { name: "PricingConfig", address: "0x155489d514a2a303aaf8319c4ddb78092918518f", role: "Holds every listing's CC-per-minute price and the supplier payout terms." },
  { name: "JobEscrow", address: "0xf245dab9a6c16ef5f0e879e46371b3eeb91ad808", role: "Locks credits for a job, settles used minutes, refunds the rest." },
  { name: "BonusLedger", address: "0x3b33550f000a9c09a3db60886e31191dc4dbfd57", role: "Tracks non-transferable bonus credits." },
  { name: "SupplierRegistry", address: "0x94cc6e8ba48f8f4d97b051ca76b5232c357c7ade", role: "Community GPU nodes, their status and reputation." },
  { name: "PayoutVault", address: "0x23ba1389c03037cef7895438f1fcc06b032d4728", role: "Supplier earnings and payouts in CC or USDG." },
];

export const PAYMENT_TOKENS: Array<{ symbol: string; name: string; address?: string }> = [
  { symbol: "USDG", name: "Global Dollar", address: "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168" },
  { symbol: "ETH", name: "Ether (native)" },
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
