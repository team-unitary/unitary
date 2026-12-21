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
  { name: "ComputeCredit (CC)", address: "0xad0dec421fb1d92f8cd4261f8ca9cd963a1e00b3", role: "The CC token. ERC-20, 18 decimals." },
  { name: "CreditVault", address: "0x635be545177a580fa98442c3e1cf46b92db87dc8", role: "Takes USDG and mints CC at the fixed price." },
  { name: "PaymentRouter", address: "0x3e72c12c1bf65f160a89f39f1aefca053c27d0ec", role: "Swaps ETH or a stock token to USDG and mints CC in one transaction." },
  { name: "PricingConfig", address: "0x9fa34a14cadfa0582e33e194175d959b13dc1e26", role: "Holds every listing's CC-per-minute price and the supplier payout terms." },
  { name: "JobEscrow", address: "0xf9c05bd562d398497d2fecb6326dbe53a4c0525d", role: "Locks credits for a job, settles used minutes, refunds the rest." },
  { name: "BonusLedger", address: "0x5100634fa6c9e415a9dd377f72283dbf36c8926f", role: "Tracks non-transferable bonus credits." },
  { name: "SupplierRegistry", address: "0x4d04e97da2c00e3451651d458e461907068ed35b", role: "Community GPU nodes, their status and reputation." },
  { name: "PayoutVault", address: "0x417defeeeeac73b928b24279bbfdee13dc01cc8c", role: "Supplier earnings and payouts in CC or USDG." },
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
