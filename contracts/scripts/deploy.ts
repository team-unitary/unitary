// Deploy the Unitary suite.
//   Local:    npx hardhat node            (separate terminal)
//             npx hardhat run scripts/deploy.ts --network localhost
//   Testnet:  set RH_TESTNET_RPC_URL, DEPLOYER_PRIVATE_KEY and the role env vars below, then
//             npx hardhat run scripts/deploy.ts --network robinhoodTestnet
//   Mainnet:  same with RH_MAINNET_RPC_URL and CONFIRM_MAINNET=yes
import { network } from "hardhat";
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Address } from "viem";
import { deployAll } from "./deploy-lib.js";
import { MAINNET_PAYMENTS } from "./payment-assets.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const conn = await network.getOrCreate();
const { viem, networkName } = conn;
const wallets = await viem.getWalletClients();
const deployer = wallets[0].account.address as Address;
const isDev = networkName === "localhost" || networkName === "hardhatLocal";
// Testnet has no stock tokens or Uniswap: it gets mock USDG/stocks/DEX (prices mirrored from mainnet by the backend).
const isTestnet = networkName === "robinhoodTestnet";

function isMainnetNetwork() {
  return networkName === "robinhoodMainnet";
}

function env(name: string): Address {
  const v = process.env[name];
  if (!v || !/^0x[0-9a-fA-F]{40}$/.test(v)) throw new Error(`Missing or invalid ${name}`);
  return v as Address;
}

if (isMainnetNetwork() && process.env.CONFIRM_MAINNET !== "yes") {
  throw new Error("Refusing to deploy to mainnet without CONFIRM_MAINNET=yes");
}

const isMainnet = networkName === "robinhoodMainnet";
/** Whole-dollar cap from the environment. Mainnet must set both: launching uncapped is a decision, not a default. */
function cap(name: string, required = true): bigint | undefined {
  const v = process.env[name];
  if (v === undefined || v === "") {
    if (isMainnet && required) throw new Error(`Set ${name} (whole USDG) for mainnet: the launch deposit caps are required`);
    return undefined;
  }
  if (!/^[1-9]\d*$/.test(v)) throw new Error(`${name} must be a whole number of USDG`);
  return BigInt(v);
}
if (isMainnet) {
  const roles = ["TREASURY_ADDRESS", "SETTLER_ADDRESS", "BONUS_GRANTER_ADDRESS", "ORACLE_ADDRESS", "RATE_SETTER_ADDRESS"].map((n) => env(n).toLowerCase());
  // One key per role, and none of them the deployer: a single leaked key must only ever hold one power.
  if (new Set([...roles, deployer.toLowerCase()]).size !== roles.length + 1) throw new Error("Mainnet: treasury, settler, bonus granter, oracle, rate setter and deployer must be six different addresses");
}

const params = isDev
  ? {
      admin: deployer,
      treasury: deployer,
      settler: wallets[1].account.address as Address,
      bonusGranter: wallets[2].account.address as Address,
      oracle: wallets[3].account.address as Address,
      rateSetter: wallets[4].account.address as Address,
      bonusDailyCapCC: 1_000_000n,
      devMocks: true,
      // Task rewards, funded with mock USDG. Its claim signer is its own dev account, like every other role.
      taskRewards: { claimSigner: wallets[7].account.address as Address, limits: { maxPerClaimUsdg: 25n, dailyCapUsdg: 1_000n, totalCapUsdg: 100_000n }, devFundUsdg: 100_000n },
      // Pay later, with a mock UNTR token. Its terms signer is dev account #8.
      payLater: { termsSigner: wallets[8].account.address as Address, limits: { minUsd: 1n, maxUsd: 500n, maxOutstandingUsd: 10_000n, maxFeeBps: 1000, maxDays: 30n, minUntrPerUsd: 1_000n } },
    }
  : {
      admin: deployer, // hand admin to the multisig afterwards with scripts/handover.ts
      treasury: env("TREASURY_ADDRESS"),
      usdg: isTestnet ? undefined : env("USDG_ADDRESS"),
      settler: env("SETTLER_ADDRESS"),
      bonusGranter: env("BONUS_GRANTER_ADDRESS"),
      oracle: env("ORACLE_ADDRESS"),
      rateSetter: env("RATE_SETTER_ADDRESS"),
      bonusDailyCapCC: BigInt(process.env.BONUS_DAILY_CAP_CC ?? "200000"),
      devMocks: isTestnet,
      payments: isMainnet ? MAINNET_PAYMENTS : undefined,
      depositCapUsdg: cap("DEPOSIT_CAP_USDG"),
      maxPurchaseUsdg: cap("MAX_PURCHASE_USDG"),
      minPurchaseUsdg: cap("MIN_PURCHASE_USDG", false),
    };

console.log(`Deploying to ${networkName} from ${deployer}`);
const d = await deployAll(viem, params);
mkdirSync(join(root, "deployments"), { recursive: true });
const file = join(root, "deployments", `${networkName}.json`);
writeFileSync(file, JSON.stringify({ network: networkName, ...d }, null, 2));
console.log(JSON.stringify(d.contracts, null, 2));
console.log(`Saved ${file}`);
