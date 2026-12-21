/**
 * READ-ONLY check of Robinhood Chain MAINNET before a launch. Sends no transaction and needs no key.
 * Verifies that every address in contracts/scripts/payment-assets.ts is what we think it is, and that each
 * accepted token can really be sold for USDG on Uniswap v3 right now (pool, price, price impact at several sizes).
 *   node scripts/mainnet-preflight.ts            # uses the public RPC
 *   RH_MAINNET_RPC_URL=... USDG_ADDRESS=... node scripts/mainnet-preflight.ts
 * Exit code 1 if anything a launch depends on is wrong.
 */
import { createPublicClient, defineChain, formatUnits, getAddress, http, parseAbi, parseUnits, type Address } from "viem";
import { MAINNET_PAYMENTS } from "../../contracts/scripts/payment-assets.ts";

const rpcUrl = process.env.RH_MAINNET_RPC_URL ?? "https://rpc.mainnet.chain.robinhood.com";
const USDG = getAddress(process.env.USDG_ADDRESS ?? "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168");
const chain = defineChain({ id: 4663, name: "Robinhood Chain", nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 }, rpcUrls: { default: { http: [rpcUrl] } } });
const pub = createPublicClient({ chain, transport: http(rpcUrl, { timeout: 30_000, retryCount: 8, retryDelay: 1000 }) });

const erc20 = parseAbi(["function symbol() view returns (string)", "function name() view returns (string)", "function decimals() view returns (uint8)", "function totalSupply() view returns (uint256)"]);
const quoterAbi = parseAbi([
  "struct QuoteExactInputSingleParams { address tokenIn; address tokenOut; uint256 amountIn; uint24 fee; uint160 sqrtPriceLimitX96; }",
  "function quoteExactInputSingle(QuoteExactInputSingleParams params) returns (uint256 amountOut, uint160 sqrtPriceX96After, uint32 initializedTicksCrossed, uint256 gasEstimate)",
  "function factory() view returns (address)",
  "function WETH9() view returns (address)",
]);
const routerAbi = parseAbi(["function factory() view returns (address)", "function WETH9() view returns (address)"]);
const factoryAbi = parseAbi(["function getPool(address,address,uint24) view returns (address)"]);
const poolAbi = parseAbi(["function liquidity() view returns (uint128)"]);

let problems = 0;
const ok = (m: string) => console.log(`  ✔ ${m}`);
const bad = (m: string) => {
  problems++;
  console.log(`  ✖ ${m}`);
};
const warn = (m: string) => console.log(`  ! ${m}`);

const chainId = await pub.getChainId();
console.log(`\nMainnet preflight. RPC ${rpcUrl}, chain ${chainId}, block ${await pub.getBlockNumber()}\n`);
if (chainId !== 4663) {
  bad(`chain id is ${chainId}, expected 4663`);
  process.exit(1);
}

const hasCode = async (a: Address) => ((await pub.getCode({ address: a })) ?? "0x").length > 2;
const P = MAINNET_PAYMENTS;

console.log("Contracts we depend on");
for (const [label, a] of [["USDG", USDG], ["Uniswap SwapRouter02", P.swapRouter], ["Uniswap QuoterV2", P.quoter], ["WETH", P.weth]] as Array<[string, Address]>) {
  if (await hasCode(a)) ok(`${label} ${a} has code`);
  else bad(`${label} ${a} has NO code`);
}
const usdgDec = await pub.readContract({ address: USDG, abi: erc20, functionName: "decimals" });
const usdgSym = await pub.readContract({ address: USDG, abi: erc20, functionName: "symbol" });
if (usdgDec === 6) ok(`USDG symbol "${usdgSym}", 6 decimals`);
else bad(`USDG has ${usdgDec} decimals, the contracts assume 6`);

let factory: Address | undefined;
try {
  factory = await pub.readContract({ address: P.swapRouter, abi: routerAbi, functionName: "factory" });
  const qf = await pub.readContract({ address: P.quoter, abi: quoterAbi, functionName: "factory" });
  if (qf.toLowerCase() === factory.toLowerCase()) ok(`router and quoter share factory ${factory}`);
  else bad(`router factory ${factory} != quoter factory ${qf}`);
  const w = await pub.readContract({ address: P.swapRouter, abi: routerAbi, functionName: "WETH9" });
  if (w.toLowerCase() === P.weth.toLowerCase()) ok(`router WETH9 matches ${P.weth}`);
  else bad(`router WETH9 is ${w}, payment-assets.ts says ${P.weth}`);
} catch (e) {
  bad(`could not read factory / WETH9 from the router or quoter: ${(e as Error).message.split("\n")[0]}`);
}

/** Best USDG out for `amountIn` of `token` across the fee tiers. */
async function best(token: Address, amountIn: bigint) {
  let top: { out: bigint; fee: number } | undefined;
  for (const fee of P.feeTiers) {
    try {
      const { result } = await pub.simulateContract({ address: P.quoter, abi: quoterAbi, functionName: "quoteExactInputSingle", args: [{ tokenIn: token, tokenOut: USDG, amountIn, fee, sqrtPriceLimitX96: 0n }] });
      if (!top || result[0] > top.out) top = { out: result[0], fee };
    } catch {
      /* no pool or no liquidity at this fee tier */
    }
  }
  return top;
}

console.log("\nTokens: identity, pool, and what selling them for USDG gives right now");
const SIZES_USD = [10, 1_000, 10_000, 50_000];
const assets: Array<{ symbol: string; address: Address; decimals: number; isEth?: boolean }> = [{ symbol: "ETH", address: P.weth, decimals: 18, isEth: true }, ...P.tokens];
for (const t of assets) {
  try {
    const [sym, dec] = await Promise.all([
      pub.readContract({ address: t.address, abi: erc20, functionName: "symbol" }),
      pub.readContract({ address: t.address, abi: erc20, functionName: "decimals" }),
    ]);
    if (dec !== t.decimals) bad(`${t.symbol}: onchain decimals ${dec}, config says ${t.decimals}`);
    if (!t.isEth && sym.toUpperCase() !== t.symbol.toUpperCase()) warn(`${t.symbol}: onchain symbol is "${sym}" (check it is the right token)`);
    const one = await best(t.address, parseUnits("0.01", t.decimals));
    if (!one) {
      bad(`${t.symbol} ${t.address}: no Uniswap v3 pool against USDG gives a quote`);
      continue;
    }
    const spot = (Number(formatUnits(one.out, 6)) / 0.01);
    const pools: string[] = [];
    if (factory) {
      for (const fee of P.feeTiers) {
        const pool = await pub.readContract({ address: factory, abi: factoryAbi, functionName: "getPool", args: [t.address, USDG, fee] });
        if (pool !== "0x0000000000000000000000000000000000000000") pools.push(`${fee / 10_000}%:${(await pub.readContract({ address: pool, abi: poolAbi, functionName: "liquidity" })) > 0n ? "live" : "EMPTY"}`);
      }
    }
    const impacts: string[] = [];
    for (const usd of SIZES_USD) {
      const amt = parseUnits((usd / spot).toFixed(t.decimals > 12 ? 12 : t.decimals), t.decimals);
      const q = await best(t.address, amt);
      if (!q) impacts.push(`$${usd}: no quote`);
      else impacts.push(`$${usd}: ${(((usd - Number(formatUnits(q.out, 6))) / usd) * 100).toFixed(2)}%`);
    }
    ok(`${t.symbol.padEnd(5)} "${sym}" $${spot.toFixed(2)}  best pool ${one.fee / 10_000}%  [${pools.join(", ")}]  loss vs spot -> ${impacts.join(", ")}`);
  } catch (e) {
    bad(`${t.symbol} ${t.address}: ${(e as Error).message.split("\n")[0]}`);
  }
}

console.log(problems ? `\n${problems} problem(s). Do not launch until these are understood.` : "\nAll mainnet dependencies check out (read-only).");
process.exit(problems ? 1 : 0);
