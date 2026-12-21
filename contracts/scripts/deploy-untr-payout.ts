// Deploys UntrPayout (supplier earnings paid in UNTR) next to the live suite and adds it to the deployment file.
//
// Mainnet only, and only with CONFIRM_MAINNET=yes. Settings (contracts/.env.mainnet):
//   UNTR_PAYOUT_MIN_USD_PER_UNTR   price floor, e.g. 0.000005: a quote selling UNTR cheaper than this is refused onchain
//   UNTR_PAYOUT_MAX_USDG           most USDG one payout can convert, e.g. 500
//   UNTR_PAYOUT_DAILY_CAP_USDG     most USDG converted per day, e.g. 2000
//   UNTR_PAYOUT_MIN_USDG           optional, default 1
//   UNTR_PAYOUT_TREASURY           optional, where the USDG goes; default: the treasury in the deployment file
//   UNTR_ADMIN_ADDRESS             optional, default: the wallet that holds the admin role on ComputeCredit
//
// The quote signer is the one UntrVault already uses (roles.quoteSigner): it only signs quotes and holds no funds.
// The deployer gets no rights. The contract pays nothing until the treasury sends it UNTR; this script prints that step.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { network } from "hardhat";
import { getAddress, parseUnits, zeroHash, type Address } from "viem";

const { viem, networkName } = await network.getOrCreate();
if (networkName !== "robinhoodMainnet") throw new Error("UNTR exists on mainnet only. Run with --network robinhoodMainnet.");
if (process.env.CONFIRM_MAINNET !== "yes") throw new Error("Refusing to deploy to mainnet without CONFIRM_MAINNET=yes");

const env = (name: string, fallback?: string): string => {
  const v = process.env[name] ?? fallback;
  if (v === undefined || v === "") throw new Error(`Set ${name}`);
  return v;
};
const dollars = (name: string, fallback?: string): bigint => {
  const v = env(name, fallback);
  if (!/^[1-9]\d*$/.test(v)) throw new Error(`${name} must be a whole number of dollars`);
  return parseUnits(v, 6);
};
const floor = env("UNTR_PAYOUT_MIN_USD_PER_UNTR");
if (!/^0\.\d+$/.test(floor) || Number(floor) <= 0) throw new Error("UNTR_PAYOUT_MIN_USD_PER_UNTR must be a price like 0.000005");
const limits = {
  // UNTR (18 decimals) one USDG base unit (1e-6 USD) may buy at the floor price.
  maxUntrPerUsdgUnit: 10n ** 30n / parseUnits(floor, 18),
  minUsdg: dollars("UNTR_PAYOUT_MIN_USDG", "1"),
  maxUsdg: dollars("UNTR_PAYOUT_MAX_USDG"),
  dailyCapUsdg: dollars("UNTR_PAYOUT_DAILY_CAP_USDG"),
};
if (limits.minUsdg > limits.maxUsdg || limits.maxUsdg > limits.dailyCapUsdg) throw new Error("Limits must satisfy: minimum <= per payout <= daily");

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const file = join(root, "deployments", `${networkName}.json`);
const d = JSON.parse(readFileSync(file, "utf8"));
if (d.contracts.UntrPayout) throw new Error(`${file} already has an UntrPayout (${d.contracts.UntrPayout}). Remove it from the file first if you really mean to replace it.`);
if (!d.contracts.UNTR || !d.roles?.quoteSigner) throw new Error("Deploy UntrVault first (npm run deploy:untr): UntrPayout uses the same token and quote signer.");

const deployer = (await viem.getWalletClients())[0].account.address as Address;
const quoteSigner = getAddress(d.roles.quoteSigner);
const credit = await viem.getContractAt("ComputeCredit", d.contracts.ComputeCredit);
const admins: Address[] = [];
for (const a of new Set(Object.values(d.roles as Record<string, Address>).map((x) => getAddress(x)))) if (await credit.read.hasRole([zeroHash, a])) admins.push(a);
const admin = process.env.UNTR_ADMIN_ADDRESS ? getAddress(process.env.UNTR_ADMIN_ADDRESS) : admins[0];
if (!admin || !(await credit.read.hasRole([zeroHash, admin]))) throw new Error("Could not find the admin of ComputeCredit. Set UNTR_ADMIN_ADDRESS to the wallet that holds its admin role.");
const treasury = getAddress(env("UNTR_PAYOUT_TREASURY", d.roles.treasury));

const show = JSON.stringify(limits, (_k, v) => (typeof v === "bigint" ? v.toString() : v));
console.log(`Deploying UntrPayout to ${networkName} from ${deployer}`);
console.log(`  UNTR ${d.contracts.UNTR}\n  USDG ${d.contracts.USDG}\n  admin ${admin}\n  treasury ${treasury}\n  quote signer ${quoteSigner}\n  limits ${show}`);
const payout = await viem.deployContract("UntrPayout", [admin, d.contracts.USDG, d.contracts.UNTR, treasury, quoteSigner, limits]);

d.contracts = { ...d.contracts, UntrPayout: payout.address };
d.untrPayout = { deployedAt: new Date().toISOString(), minUsdPerUntr: floor, limits: JSON.parse(show) };
writeFileSync(file, JSON.stringify(d, null, 2));
console.log(`\nUntrPayout: ${payout.address}\nSaved ${file}`);
console.log(`\nIt pays nothing until it holds UNTR. From the treasury, send UNTR to ${payout.address}; the admin can take unused UNTR back with withdraw().`);
