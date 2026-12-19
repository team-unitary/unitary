/**
 * TESTNET ONLY. Sends gas money from the deployer to the four backend hot wallets.
 *   node --env-file=../contracts/.env.testnet scripts/testnet-fund.ts
 */
import { createPublicClient, createWalletClient, defineChain, formatEther, http, parseEther, type Address } from "viem";
import { privateKeyToAccount } from "viem/accounts";

const rpc = process.env.RH_TESTNET_RPC_URL ?? "https://rpc.testnet.chain.robinhood.com";
const chain = defineChain({ id: 46630, name: "Robinhood Chain Testnet", nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 }, rpcUrls: { default: { http: [rpc] } } });
const pub = createPublicClient({ chain, transport: http(rpc) });
if ((await pub.getChainId()) !== 46630) throw new Error("RPC is not Robinhood Chain testnet (46630). Refusing.");

const deployer = privateKeyToAccount(process.env.DEPLOYER_PRIVATE_KEY as `0x${string}`);
const wallet = createWalletClient({ chain, transport: http(rpc), account: deployer });
const PER_WALLET = parseEther(process.env.FUND_PER_WALLET ?? "0.001");

const targets: Array<[string, Address]> = [
  ["settler", process.env.SETTLER_ADDRESS as Address],
  ["bonusGranter", process.env.BONUS_GRANTER_ADDRESS as Address],
  ["oracle", process.env.ORACLE_ADDRESS as Address],
  ["rateSetter", process.env.RATE_SETTER_ADDRESS as Address],
];

const bal = await pub.getBalance({ address: deployer.address });
console.log(`deployer ${deployer.address}: ${formatEther(bal)} ETH`);
const need = PER_WALLET * BigInt(targets.length) + parseEther("0.003");
if (bal < need) {
  console.error(`Need at least ${formatEther(need)} ETH on the deployer (funding + deploy gas). Use the testnet faucet first.`);
  process.exit(1);
}
for (const [name, to] of targets) {
  const has = await pub.getBalance({ address: to });
  if (has >= PER_WALLET) {
    console.log(`  ${name.padEnd(13)} already has ${formatEther(has)} ETH`);
    continue;
  }
  const hash = await wallet.sendTransaction({ to, value: PER_WALLET - has });
  await pub.waitForTransactionReceipt({ hash });
  console.log(`  ${name.padEnd(13)} funded -> ${formatEther(PER_WALLET)} ETH (${hash})`);
}
console.log(`deployer left: ${formatEther(await pub.getBalance({ address: deployer.address }))} ETH`);
