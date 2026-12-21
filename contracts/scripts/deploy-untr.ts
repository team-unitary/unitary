// Deploys UntrVault next to the live suite and records it in the deployment file. Mainnet only: UNTR has no testnet
// token, and there is no mock. Rehearse first on a fork: npx hardhat run scripts/rehearse-untr.ts --network mainnetFork
//
//   CONFIRM_MAINNET=yes npm run deploy:untr
//
// Needs in contracts/.env.mainnet, on top of what the main deploy uses:
//   UNTR_QUOTE_SIGNER_ADDRESS   address of the backend's quote signer key (a new key, not one of the hot wallets)
//   UNTR_MAX_USD_PER_UNTR       price ceiling, e.g. 0.00002
//   UNTR_MAX_CREDITS            most CC (plus bonus) one deposit can give, e.g. 11000  ($110)
//   UNTR_DAILY_CAP_CREDITS      most CC (plus bonus) per day, e.g. 50000  ($500)
//   UNTR_TOTAL_CAP_CREDITS      most CC (plus bonus) ever, e.g. 200000  ($2,000)
//   UNTR_MIN_CREDITS            optional, default 100  ($1)
//   UNTR_BONUS_BPS              optional, default 1000 (+10%)
//
// The deployer gets no rights on the vault. The vault cannot mint until the admin grants it MINTER_ROLE on
// ComputeCredit and GRANTER_ROLE on BonusLedger; this script prints those two calls.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { network } from "hardhat";
import { getAddress, zeroHash, type Address } from "viem";
import { deployUntr, type UntrLimits } from "./deploy-lib.js";
import { UNTR } from "./payment-assets.js";

const { viem, networkName } = await network.getOrCreate();
if (networkName !== "robinhoodMainnet") throw new Error("UNTR exists on mainnet only. Run with --network robinhoodMainnet (rehearse with scripts/rehearse-untr.ts).");
if (process.env.CONFIRM_MAINNET !== "yes") throw new Error("Refusing to deploy to mainnet without CONFIRM_MAINNET=yes");

const env = (name: string, fallback?: string): string => {
  const v = process.env[name] ?? fallback;
  if (v === undefined || v === "") throw new Error(`Set ${name}`);
  return v;
};
const whole = (name: string, fallback?: string): bigint => {
  const v = env(name, fallback);
  if (!/^[1-9]\d*$/.test(v)) throw new Error(`${name} must be a whole number of credits`);
  return BigInt(v);
};
const ceiling = env("UNTR_MAX_USD_PER_UNTR");
if (!/^0\.\d+$/.test(ceiling) || Number(ceiling) <= 0) throw new Error("UNTR_MAX_USD_PER_UNTR must be a price like 0.00002");
const bonusBps = Number(env("UNTR_BONUS_BPS", "1000"));
if (!Number.isInteger(bonusBps) || bonusBps < 0 || bonusBps > 3000) throw new Error("UNTR_BONUS_BPS must be between 0 and 3000");
const limits: UntrLimits = {
  maxUsdPerUntr: ceiling,
  minCredits: whole("UNTR_MIN_CREDITS", "100"),
  maxCredits: whole("UNTR_MAX_CREDITS"),
  dailyCapCredits: whole("UNTR_DAILY_CAP_CREDITS"),
  totalCapCredits: whole("UNTR_TOTAL_CAP_CREDITS"),
  bonusBps,
};
if (limits.maxCredits > limits.dailyCapCredits || limits.dailyCapCredits > limits.totalCapCredits) throw new Error("Caps must satisfy: per deposit <= daily <= total");

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const file = join(root, "deployments", `${networkName}.json`);
const d = JSON.parse(readFileSync(file, "utf8"));
if (d.contracts.UntrVault) throw new Error(`${file} already has an UntrVault (${d.contracts.UntrVault}). Remove it from the file first if you really mean to replace it.`);

const pc = await viem.getPublicClient();
const deployer = (await viem.getWalletClients())[0].account.address as Address;
const quoteSigner = getAddress(env("UNTR_QUOTE_SIGNER_ADDRESS"));
// One key, one power: the quote signer must not be the deployer or any existing role holder.
const taken = [deployer, ...Object.values(d.roles as Record<string, Address>)].map((a) => a.toLowerCase());
if (taken.includes(quoteSigner.toLowerCase())) throw new Error("UNTR_QUOTE_SIGNER_ADDRESS must be a new address, not the deployer or an existing role holder");

// The admin is whoever holds DEFAULT_ADMIN_ROLE on the CC token now (the deployment file still names the deployer).
const credit = await viem.getContractAt("ComputeCredit", d.contracts.ComputeCredit);
const admins: Address[] = [];
for (const a of new Set(Object.values(d.roles as Record<string, Address>).map((x) => getAddress(x)))) if (await credit.read.hasRole([zeroHash, a])) admins.push(a);
const admin = process.env.UNTR_ADMIN_ADDRESS ? getAddress(process.env.UNTR_ADMIN_ADDRESS) : admins[0];
if (!admin || !(await credit.read.hasRole([zeroHash, admin]))) throw new Error("Could not find the admin of ComputeCredit. Set UNTR_ADMIN_ADDRESS to the wallet that holds its admin role.");

console.log(`Deploying UntrVault to ${networkName} from ${deployer}`);
console.log(`  UNTR ${UNTR.address}\n  admin ${admin}\n  quote signer ${quoteSigner}\n  limits ${JSON.stringify(limits, (_k, v) => (typeof v === "bigint" ? v.toString() : v))}`);
const out = await deployUntr(viem, d.contracts, admin, { token: UNTR.address, quoteSigner, limits });

d.contracts = { ...d.contracts, ...out.contracts };
d.untr = { poolManager: UNTR.poolManager, poolId: UNTR.poolId, deployedAt: new Date().toISOString(), block: (await pc.getBlockNumber()).toString(), limits: JSON.parse(JSON.stringify(limits, (_k, v) => (typeof v === "bigint" ? v.toString() : v))) };
d.roles = { ...d.roles, quoteSigner };
writeFileSync(file, JSON.stringify(d, null, 2));
console.log(`\nUntrVault: ${out.contracts.UntrVault}\nSaved ${file}`);
if (out.pendingGrants.length) {
  console.log(`\nThe vault cannot mint yet. From the admin wallet ${admin}, send these two calls:`);
  for (const g of out.pendingGrants) console.log(`  ${g.contract} ${g.address}\n    grantRole(${g.roleId}, ${g.to})   // ${g.role}`);
}
