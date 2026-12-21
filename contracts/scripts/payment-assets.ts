// Payment assets accepted for buying credits. Mainnet addresses come from Robinhood's official
// stock-token registry (https://api.robinhood.com/rhj/assets) and Uniswap's deployment pages
// (developers.uniswap.org, Robinhood Chain 4663). Checked onchain on 2026-12-19.
import type { Address } from "viem";

export type PaymentAsset = { symbol: string; name: string; address: Address; decimals: number };
export type PaymentsConfig = {
  /** Uniswap v3 SwapRouter02 (or the mock with the same interface). */
  swapRouter: Address;
  /** Uniswap v3 QuoterV2 (or the mock). */
  quoter: Address;
  weth: Address;
  feeTiers: number[];
  /** Stock tokens; ETH and USDG are always accepted. */
  tokens: PaymentAsset[];
  mock: boolean;
};

export const STOCKS: Array<{ symbol: string; name: string; mainnet: Address; devPriceUsd: number }> = [
  { symbol: "TSLA", name: "Tesla", mainnet: "0x322F0929c4625eD5bAd873c95208D54E1c003b2d", devPriceUsd: 392.7 },
  { symbol: "AMZN", name: "Amazon", mainnet: "0x12f190a9F9d7D37a250758b26824B97CE941bF54", devPriceUsd: 228 },
  { symbol: "MSFT", name: "Microsoft", mainnet: "0xe93237C50D904957Cf27E7B1133b510C669c2e74", devPriceUsd: 512 },
  { symbol: "NVDA", name: "NVIDIA", mainnet: "0xd0601CE157Db5bdC3162BbaC2a2C8aF5320D9EEC", devPriceUsd: 186 },
  { symbol: "ANT", name: "Anthropic", mainnet: "0xbbB6c29bCc3a1028A2B54310DF73F4F7A3bcB373", devPriceUsd: 154.8 },
  { symbol: "GOOGL", name: "Alphabet", mainnet: "0x2e0847E8910a9732eB3fb1bb4b70a580ADAD4FE3", devPriceUsd: 251 },
  { symbol: "META", name: "Meta", mainnet: "0xc0D6457C16Cc70d6790Dd43521C899C87ce02f35", devPriceUsd: 742 },
  { symbol: "INTC", name: "Intel", mainnet: "0xc72b96e0E48ecd4DC75E1e45396e26300BC39681", devPriceUsd: 37 },
];
export const DEV_ETH_PRICE_USD = 1575;

export const MAINNET_PAYMENTS: PaymentsConfig = {
  swapRouter: "0xcaf681a66d020601342297493863e78c959e5cb2",
  quoter: "0x33e885ed0ec9bf04ecfb19341582aadcb4c8a9e7",
  weth: "0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73",
  feeTiers: [500, 3000, 10000],
  tokens: STOCKS.map((s) => ({ symbol: s.symbol, name: s.name, address: s.mainnet, decimals: 18 })),
  mock: false,
};

/**
 * The Unitary token (mainnet only). It trades against native ETH in a Uniswap v4 pool created by the Pons launchpad;
 * `poolId` is that pool. Other v4 pools for UNTR exist with fees above 80% and almost no liquidity: never price from them.
 */
export const UNTR = {
  address: "0x638d22df6f049a1c56abe9ab0e72a561a14a8680" as Address,
  poolManager: "0x8366a39cc670b4001a1121b8f6a443a643e40951" as Address,
  poolId: "0x3e3f2c3eca89d3a1f14c7566f7f1a8055433d7a23eef7792af79fc4e0f92bf3d" as `0x${string}`,
};
