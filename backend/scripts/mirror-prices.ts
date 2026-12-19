// One-off: copy live mainnet Uniswap prices into the testnet/local mock DEX, then print a TSLA quote.
//   PRICE_MIRROR_RPC_URL=https://rpc.mainnet.chain.robinhood.com node --env-file=.env scripts/mirror-prices.ts
import { startApp } from "../src/app.ts";
import { mirrorMainnetPrices, quoteDeposit } from "../src/services/payments.ts";

process.env.PORT = process.env.PORT ?? "0";
const app = await startApp({ workers: false });
try {
  await mirrorMainnetPrices(app.ctx);
  for (const [sym, amt] of [["TSLA", "2"], ["ANT", "1"], ["ETH", "0.1"]] as const) {
    const q = await quoteDeposit(app.ctx, sym, amt, "0x0000000000000000000000000000000000000001");
    console.log(`${amt} ${sym}: $${q.pricePerToken}/token -> $${q.usdValue} -> ${q.credits} CC (min ${q.minCredits})`);
  }
} finally {
  await app.stop();
}
