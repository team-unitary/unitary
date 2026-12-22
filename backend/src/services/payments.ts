/**
 * Deposits: turn USDG, ETH or a Robinhood stock token into credits.
 *
 * Review: we ask the Uniswap v3 quoter (on mainnet the real pools, on testnet a mock that mirrors
 * mainnet prices) what the exact amount would sell for right now, and build the swap calldata.
 * Confirm: the user's wallet sends one transaction to PaymentRouter, which swaps through Uniswap
 * and mints credits in the same transaction. If the price falls below the reviewed minimum or the
 * quote expires, it reverts and the user keeps their tokens. We never hold the stock token.
 */
import { encodeFunctionData, formatUnits, parseAbi, parseUnits, zeroAddress, createPublicClient, http, type Address, BaseError, HttpRequestError, TimeoutError } from "viem";
import type { Ctx } from "../context.ts";
import type { PaymentAsset } from "../chain.ts";
import { kvGet, kvSet } from "../db.ts";
import { quoteUntr, untrEnabled, UntrError } from "./untr.ts";

export const QUOTER_ABI = parseAbi([
  "function quoteExactInputSingle((address tokenIn,address tokenOut,uint256 amountIn,uint24 fee,uint160 sqrtPriceLimitX96) params) returns (uint256 amountOut,uint160 sqrtPriceX96After,uint32 initializedTicksCrossed,uint256 gasEstimate)",
]);
export const SWAP_ROUTER_ABI = parseAbi([
  "function exactInputSingle((address tokenIn,address tokenOut,uint24 fee,address recipient,uint256 amountIn,uint256 amountOutMinimum,uint160 sqrtPriceLimitX96) params) payable returns (uint256 amountOut)",
]);
const MOCK_DEX_ABI = parseAbi(["function setPrice(address token, uint256 price)", "function usdgPerToken(address) view returns (uint256)"]);
const MINT_ABI = parseAbi(["function mint(address to, uint256 amount)"]);
const ERC20_BAL = parseAbi(["function balanceOf(address) view returns (uint256)"]);

export type Asset = PaymentAsset & { kind: "usdg" | "eth" | "stock" | "untr" };

export function paymentAssets(ctx: Ctx): Asset[] {
  const p = ctx.chain.deployment.payments;
  const list: Asset[] = [
    { symbol: "USDG", name: "Global Dollar", address: ctx.chain.addr("USDG"), decimals: 6, kind: "usdg" },
  ];
  if (p) {
    list.push({ symbol: "ETH", name: "Ether", address: zeroAddress, decimals: 18, kind: "eth" });
    for (const t of p.tokens) list.push({ ...t, kind: "stock" });
  }
  // UNTR is burned for credits (UntrVault), not swapped. It is priced through ETH, so it needs the Uniswap config too.
  if (p && untrEnabled(ctx)) list.push({ symbol: "UNTR", name: "Unitary", address: ctx.chain.deployment.contracts.UNTR, decimals: 18, kind: "untr" });
  return list;
}

function findAsset(ctx: Ctx, symbolOrAddress: string): Asset | undefined {
  const k = symbolOrAddress.toLowerCase();
  return paymentAssets(ctx).find((a) => a.symbol.toLowerCase() === k || a.address.toLowerCase() === k);
}

async function bestQuote(ctx: Ctx, tokenIn: Address, amountIn: bigint) {
  const p = ctx.chain.deployment.payments!;
  const usdg = ctx.chain.addr("USDG");
  const results = await Promise.all(
    p.feeTiers.map(async (fee) => {
      try {
        const { result } = await ctx.chain.pub.simulateContract({
          address: p.quoter,
          abi: QUOTER_ABI,
          functionName: "quoteExactInputSingle",
          args: [{ tokenIn, tokenOut: usdg, amountIn, fee, sqrtPriceLimitX96: 0n }],
        });
        return { fee, out: result[0] };
      } catch (e) {
        // A revert means no pool or no liquidity at this tier. An RPC failure is not that: pricing from the tiers
        // that happened to answer could pick a worse pool, so the whole quote fails and is tried again.
        if (rpcFailed(e)) throw e;
        return undefined;
      }
    }),
  );
  return results.filter((r) => r !== undefined).sort((a, b) => (b.out > a.out ? 1 : -1))[0];
}

/** USDG base units that `wei` of ETH sells for right now, through the best Uniswap v3 pool. */
export async function ethToUsdg(ctx: Ctx, wei: bigint): Promise<bigint | undefined> {
  const p = ctx.chain.deployment.payments;
  if (!p || wei <= 0n) return undefined;
  return (await bestQuote(ctx, p.weth, wei))?.out;
}

/** ETH (wei) worth `usdg` USDG base units, from the price a small ETH -> USDG trade gets right now. */
export async function ethWeiForUsdg(ctx: Ctx, usdg: bigint): Promise<bigint | undefined> {
  const p = ctx.chain.deployment.payments;
  if (!p) return undefined;
  const ref = 10n ** 16n;
  const q = await bestQuote(ctx, p.weth, ref);
  return q?.out ? (usdg * ref) / q.out : undefined;
}

export class QuoteError extends Error {}

/** True when the node did not answer (rate limit, timeout, network), as opposed to the call reverting. */
export function rpcFailed(e: unknown): boolean {
  if (!(e instanceof BaseError)) return false;
  return !!e.walk((x) => x instanceof HttpRequestError || x instanceof TimeoutError || (x as { code?: number }).code === 429);
}

export type DepositQuote = {
  asset: { symbol: string; name: string; address: Address; decimals: number };
  amountIn: string;
  amountInWei: string;
  /** USDG value of the whole amount at the executable price right now. */
  usdValue: string;
  /** Price of one token in USD, as this trade executes (after pool fee and price impact). */
  pricePerToken: string;
  /** Spot price for a tiny trade, to show the price impact of this size. */
  marketPrice: string;
  priceImpactPct: string;
  credits: string;
  minCredits: string;
  slippagePct: string;
  expiresAt: number;
  /** UNTR only: extra compute-only credits granted on top, and the UNTR that is burned. */
  bonusCredits?: string;
  bonusPct?: string;
  burned?: string;
  spend: Array<{ label: string; hours: number }>;
  tx: { to: Address; functionName: string; args: string[]; value: string; abi: "PaymentRouter" | "CreditVault" | "UntrVault"; approve?: { token: Address; spender: Address; amount: string } };
};

/** USDG (6 decimals) that one whole token fetches right now, from a small trade. 0 when there is no pool. */
export async function spotUsdg(ctx: Ctx, asset: Asset): Promise<bigint> {
  if (asset.kind === "usdg") return 10n ** 6n;
  const p = ctx.chain.deployment.payments;
  if (!p || asset.kind === "untr") return 0n;
  const unit = 10n ** BigInt(asset.decimals);
  const small = unit / 100n;
  const q = await bestQuote(ctx, asset.kind === "eth" ? p.weth : asset.address, small);
  return q ? (q.out * unit) / small : 0n;
}

export async function quoteDeposit(ctx: Ctx, symbolOrAddress: string, amount: string, recipient: Address): Promise<DepositQuote> {
  const asset = findAsset(ctx, symbolOrAddress);
  if (!asset) throw new QuoteError("That token isn't accepted.");
  if (!/^\d+(\.\d+)?$/.test(amount)) throw new QuoteError("Enter a valid amount.");
  const amountIn = parseUnits(amount, asset.decimals);
  if (amountIn <= 0n) throw new QuoteError("Enter an amount above zero.");

  const usdgPerCredit = await ctx.chain.read<bigint>("PricingConfig", "usdgPerCredit");
  if (asset.kind === "untr") return quoteUntrDeposit(ctx, asset, amount, amountIn, recipient, usdgPerCredit);
  const minPurchase = await ctx.chain.read<bigint>("CreditVault", "minPurchase");
  const toCredits = (usdg: bigint) => (usdg * 10n ** 18n) / usdgPerCredit;
  const expiresAt = Math.floor(Date.now() / 1000) + ctx.cfg.QUOTE_TTL_SEC;
  const router = ctx.chain.addr("PaymentRouter");

  let usdgOut: bigint;
  let minOut: bigint;
  let market = 0n;
  let tx: DepositQuote["tx"];

  if (asset.kind === "usdg") {
    usdgOut = minOut = amountIn;
    market = 10n ** BigInt(asset.decimals); // 1 USDG is worth 1 USDG: no swap, so no price impact
    tx = {
      to: ctx.chain.addr("CreditVault"),
      abi: "CreditVault",
      functionName: "buyWithUSDG",
      args: [amountIn.toString()],
      value: "0",
      approve: { token: asset.address, spender: ctx.chain.addr("CreditVault"), amount: amountIn.toString() },
    };
  } else {
    const p = ctx.chain.deployment.payments!;
    const tokenIn = asset.kind === "eth" ? p.weth : asset.address;
    const best = await bestQuote(ctx, tokenIn, amountIn);
    if (!best || best.out === 0n) throw new QuoteError(`No ${asset.symbol} liquidity right now. Try a smaller amount or another token.`);
    usdgOut = best.out;
    minOut = (usdgOut * BigInt(10_000 - ctx.cfg.DEPOSIT_SLIPPAGE_BPS)) / 10_000n;
    // Spot price from a tiny trade on the same pool, to show price impact honestly.
    const unit = 10n ** BigInt(asset.decimals);
    const small = unit / 100n;
    const tiny = await bestQuote(ctx, tokenIn, small);
    market = tiny ? (tiny.out * unit) / small : 0n;

    const swapData = encodeFunctionData({
      abi: SWAP_ROUTER_ABI,
      functionName: "exactInputSingle",
      args: [{ tokenIn, tokenOut: ctx.chain.addr("USDG"), fee: best.fee, recipient: router, amountIn, amountOutMinimum: minOut, sqrtPriceLimitX96: 0n }],
    });
    tx =
      asset.kind === "eth"
        ? { to: router, abi: "PaymentRouter", functionName: "buyWithETH", args: [minOut.toString(), p.swapRouter, swapData, recipient, String(expiresAt)], value: amountIn.toString() }
        : {
            to: router,
            abi: "PaymentRouter",
            functionName: "buyWithToken",
            args: [asset.address, amountIn.toString(), minOut.toString(), p.swapRouter, swapData, recipient, String(expiresAt)],
            value: "0",
            approve: { token: asset.address, spender: router, amount: amountIn.toString() },
          };
  }
  if (minOut < minPurchase) throw new QuoteError(`Minimum deposit is $${formatUnits(minPurchase, 6)}.`);
  // Launch caps (CreditVault). Refuse here so the user is told why, instead of signing a transaction that reverts.
  // A vault deployed before caps existed has no such functions: treat it as uncapped.
  const caps = await Promise.all([ctx.chain.read<bigint>("CreditVault", "maxPurchase"), ctx.chain.read<bigint>("CreditVault", "remainingCap")]).catch(() => undefined);
  if (caps) {
    const [maxPurchase, remaining] = caps;
    const usd = (v: bigint) => Number(formatUnits(v, 6)).toLocaleString("en-US", { maximumFractionDigits: 2 });
    if (remaining < minPurchase) throw new QuoteError("Deposits are paused: the launch deposit limit has been reached. It will be raised soon.");
    if (usdgOut > maxPurchase) throw new QuoteError(`The most you can deposit at once is $${usd(maxPurchase)} for now.`);
    if (usdgOut > remaining) throw new QuoteError(`Only $${usd(remaining)} can be deposited right now (launch deposit limit). Try a smaller amount.`);
  }

  const credits = toCredits(usdgOut);
  const perToken = (usdgOut * 10n ** BigInt(asset.decimals)) / amountIn;
  const impact = market > 0n && perToken < market ? Number(((market - perToken) * 1_000_000n) / market) / 10_000 : 0;

  return {
    asset: { symbol: asset.symbol, name: asset.name, address: asset.address, decimals: asset.decimals },
    amountIn: amount,
    amountInWei: amountIn.toString(),
    usdValue: formatUnits(usdgOut, 6),
    pricePerToken: formatUnits(perToken, 6),
    marketPrice: formatUnits(market || perToken, 6),
    priceImpactPct: impact.toFixed(2),
    credits: formatUnits(credits, 18),
    minCredits: formatUnits(toCredits(minOut), 18),
    slippagePct: (ctx.cfg.DEPOSIT_SLIPPAGE_BPS / 100).toFixed(2),
    expiresAt,
    spend: await spendEstimates(ctx, credits),
    tx,
  };
}

/** UNTR: no swap and no USDG. The UNTR is burned and the signed number of credits is minted, plus the bonus. */
async function quoteUntrDeposit(ctx: Ctx, asset: Asset, amount: string, amountIn: bigint, user: Address, usdgPerCredit: bigint): Promise<DepositQuote> {
  const weth = ctx.chain.deployment.payments!.weth;
  let q;
  try {
    q = await quoteUntr(ctx, amountIn, user, usdgPerCredit, async (wei) => (await bestQuote(ctx, weth, wei))?.out);
  } catch (e) {
    if (e instanceof UntrError) throw new QuoteError(e.message);
    throw e;
  }
  const vault = ctx.chain.addr("UntrVault");
  const impact = q.marketE12 > q.perTokenE12 ? Number(((q.marketE12 - q.perTokenE12) * 1_000_000n) / q.marketE12) / 10_000 : 0;
  return {
    asset: { symbol: asset.symbol, name: asset.name, address: asset.address, decimals: asset.decimals },
    amountIn: amount,
    amountInWei: amountIn.toString(),
    usdValue: formatUnits(q.usdgOut, 6),
    pricePerToken: formatUnits(q.perTokenE12, 18),
    marketPrice: formatUnits(q.marketE12 > q.perTokenE12 ? q.marketE12 : q.perTokenE12, 18),
    priceImpactPct: impact.toFixed(2),
    credits: formatUnits(q.credits, 18),
    // The credits are signed, not swapped: what Review shows is exactly what arrives.
    minCredits: formatUnits(q.credits, 18),
    slippagePct: "0.00",
    expiresAt: q.expiresAt,
    bonusCredits: formatUnits(q.bonusCredits, 18),
    bonusPct: q.credits > 0n ? (Number((q.bonusCredits * 10_000n) / q.credits) / 100).toString() : "0",
    burned: amount,
    spend: await spendEstimates(ctx, q.credits + q.bonusCredits),
    tx: { to: vault, abi: "UntrVault", functionName: "deposit", args: q.args, value: "0", approve: { token: asset.address, spender: vault, amount: amountIn.toString() } },
  };
}

/** "What does this buy?": hours on a few representative GPUs plus days of 24/7 agent hosting. */
async function spendEstimates(ctx: Ctx, credits: bigint) {
  const rows = await ctx.db.query<{ gpu_name: string; onchain_cc_per_minute: string }>(
    `SELECT gpu_name, MIN(onchain_cc_per_minute) AS onchain_cc_per_minute FROM listings
      WHERE active = true AND available = true AND onchain_cc_per_minute IS NOT NULL
      GROUP BY gpu_name ORDER BY MIN(onchain_cc_per_minute) DESC`,
  );
  const out: Array<{ label: string; hours: number }> = [];
  for (const r of rows) {
    const perHour = BigInt(String(r.onchain_cc_per_minute).split(".")[0]) * 60n;
    if (perHour === 0n) continue;
    out.push({ label: r.gpu_name, hours: Number((credits * 100n) / perHour) / 100 });
  }
  // Highlight a spread: the top datacenter GPU, a mid one, the cheapest, and agent hosting on the cheapest.
  const pick = out.length <= 4 ? out : [out[0], out[Math.floor(out.length / 3)], out[Math.floor((2 * out.length) / 3)], out[out.length - 1]];
  return pick;
}

/** Token balances for the deposit picker. */
export async function assetBalances(ctx: Ctx, wallet: Address) {
  const assets = paymentAssets(ctx);
  return Promise.all(
    assets.map(async (a) => {
      const bal =
        a.kind === "eth"
          ? await ctx.chain.pub.getBalance({ address: wallet })
          : ((await ctx.chain.pub.readContract({ address: a.address, abi: ERC20_BAL, functionName: "balanceOf", args: [wallet] })) as bigint);
      return { symbol: a.symbol, name: a.name, address: a.address, decimals: a.decimals, kind: a.kind, balance: formatUnits(bal, a.decimals) };
    }),
  );
}

// ------------------------------------------------------------------ testnet helpers

const MAINNET_RPC_DEFAULT = "https://rpc.mainnet.chain.robinhood.com";
const MAINNET = {
  usdg: "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168" as Address,
  quoter: "0x33e885ed0ec9bf04ecfb19341582aadcb4c8a9e7" as Address,
  weth: "0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73" as Address,
  fees: [500, 3000, 10000],
};
// Same list as contracts/scripts/payment-assets.ts (Robinhood registry, mainnet).
const MAINNET_STOCKS: Record<string, Address> = {
  TSLA: "0x322F0929c4625eD5bAd873c95208D54E1c003b2d",
  AMZN: "0x12f190a9F9d7D37a250758b26824B97CE941bF54",
  MSFT: "0xe93237C50D904957Cf27E7B1133b510C669c2e74",
  NVDA: "0xd0601CE157Db5bdC3162BbaC2a2C8aF5320D9EEC",
  ANT: "0xbbB6c29bCc3a1028A2B54310DF73F4F7A3bcB373",
  GOOGL: "0x2e0847E8910a9732eB3fb1bb4b70a580ADAD4FE3",
  META: "0xc0D6457C16Cc70d6790Dd43521C899C87ce02f35",
  INTC: "0xc72b96e0E48ecd4DC75E1e45396e26300BC39681",
};

/**
 * Testnet: copy live mainnet prices (1 token -> USDG, best pool, before pool fee) into the mock DEX,
 * so testers see the same prices as mainnet. Only runs when the deployment uses the mock DEX.
 */
export async function mirrorMainnetPrices(ctx: Ctx) {
  const p = ctx.chain.deployment.payments;
  if (!p?.mock || !ctx.cfg.PRICE_MIRROR_RPC_URL) return;
  const main = createPublicClient({ transport: http(ctx.cfg.PRICE_MIRROR_RPC_URL || MAINNET_RPC_DEFAULT, { timeout: 15_000 }) });
  const pairs: Array<[string, Address, Address]> = [["ETH", p.weth, MAINNET.weth], ...p.tokens.filter((t) => MAINNET_STOCKS[t.symbol]).map((t) => [t.symbol, t.address, MAINNET_STOCKS[t.symbol]] as [string, Address, Address])];
  for (const [sym, testAddr, mainAddr] of pairs) {
    let best: { out: bigint; fee: number } | undefined;
    for (const fee of MAINNET.fees) {
      try {
        const { result } = await main.simulateContract({
          address: MAINNET.quoter,
          abi: QUOTER_ABI,
          functionName: "quoteExactInputSingle",
          args: [{ tokenIn: mainAddr, tokenOut: MAINNET.usdg, amountIn: 10n ** 18n, fee, sqrtPriceLimitX96: 0n }],
        });
        if (!best || result[0] > best.out) best = { out: result[0], fee };
      } catch {
        /* no pool at this tier */
      }
    }
    if (!best) continue;
    // The mock applies the fee tier the backend picks; store the pre-fee price so totals match mainnet.
    const preFee = (best.out * 1_000_000n) / BigInt(1_000_000 - best.fee);
    const current = (await ctx.chain.pub.readContract({ address: p.quoter, abi: MOCK_DEX_ABI, functionName: "usdgPerToken", args: [testAddr] })) as bigint;
    const moved = current === 0n ? 10_000n : ((preFee > current ? preFee - current : current - preFee) * 10_000n) / current;
    if (moved >= 5n) {
      await ctx.chain.writeTo("rateSetter", p.quoter, MOCK_DEX_ABI, "setPrice", [testAddr, preFee]);
      ctx.log("payments", "mirrored mainnet price", { sym, usd: formatUnits(preFee, 6) });
    }
  }
}

/** Testnet faucet: 1,000 mock USDG and 2 of each mock stock token, once per wallet per day. */
export async function faucet(ctx: Ctx, wallet: Address) {
  const p = ctx.chain.deployment.payments;
  if (!ctx.cfg.FAUCET_ENABLED || !p?.mock) throw new QuoteError("The faucet is only on testnet.");
  const key = `faucet:${wallet.toLowerCase()}`;
  const last = Number((await kvGet(ctx.db, key)) ?? 0);
  if (Date.now() - last < 24 * 3600_000) throw new QuoteError("Faucet already used today. Try again tomorrow.");
  await kvSet(ctx.db, key, String(Date.now()));
  await ctx.chain.writeTo("settler", ctx.chain.addr("USDG"), MINT_ABI, "mint", [wallet, parseUnits("1000", 6)]);
  for (const t of p.tokens) await ctx.chain.writeTo("settler", t.address, MINT_ABI, "mint", [wallet, parseUnits("2", t.decimals)]);
  return { usdg: "1000", stocks: p.tokens.map((t) => `2 ${t.symbol}`) };
}
