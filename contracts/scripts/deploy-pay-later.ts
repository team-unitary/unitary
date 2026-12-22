// Deploys PayLater (rent against deposited UNTR, pay later) next to the live suite and adds it to the
// deployment file. Mainnet only: UNTR has no testnet token. Mainnet needs CONFIRM_MAINNET=yes.
//
//   CONFIRM_MAINNET=yes npm run deploy:pay-later
//
// Settings in contracts/.env.mainnet, on top of what the main deploy uses:
//   PAYLATER_SIGNER_ADDRESS        address of the backend key that signs the terms. The backend signs with
//                                  UNTR_QUOTE_SIGNER_PRIVATE_KEY, so this is that key's address (roles.quoteSigner).
//   PAYLATER_MAX_LINE_USD          most one wallet may owe, whole dollars, e.g. 25
//   PAYLATER_MAX_OUTSTANDING_USD   most owed at one time over all wallets, e.g. 250
//   PAYLATER_TERM_DAYS             days from a wallet's first rental to its due date, e.g. 14
//   PAYLATER_CASHBACK_BPS          optional, cashback on an on-time payment in basis points, default 500 (5%)
//   PAYLATER_MIN_UNTR_PER_USD      least UNTR deposited per dollar owed, whatever the price says, e.g. 100000
//   PAYLATER_ADMIN_ADDRESS         optional, default: the wallet that holds the admin role on ComputeCredit
//   PAYLATER_TREASURY_ADDRESS      optional, default: roles.treasury in the deployment file
//
// The deployer gets no rights. Nothing can be borrowed until the admin grants the contract GRANTER_ROLE on
// BonusLedger; this script prints that call. Loans count against BonusLedger's daily grant cap.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { network } from "hardhat";
import { getAddress, keccak256, toHex, zeroHash, type Address } from "viem";
import { payLaterLimitsArg } from "./deploy-lib.js";

const { viem, networkName } = await network.getOrCreate();
if (networkName !== "robinhoodMainnet") throw new Error("UNTR exists on mainnet only. Run with --network robinhoodMainnet. Local chains get PayLater from scripts/deploy.ts.");
if (process.env.CONFIRM_MAINNET !== "yes") throw new Error("Refusing to deploy to mainnet without CONFIRM_MAINNET=yes");

const env = (name: string, fallback?: string): string => {
  const v = process.env[name] ?? fallback;
  if (v === undefined || v === "") throw new Error(`Set ${name}`);
  return v;
};
const whole = (name: string, fallback?: string): bigint => {
  const v = env(name, fallback);
  if (!/^[1-9]\d*$/.test(v)) throw new Error(`${name} must be a whole number`);
  return BigInt(v);
};
const limits = payLaterLimitsArg({
  maxLineUsd: whole("PAYLATER_MAX_LINE_USD"),
  maxOutstandingUsd: whole("PAYLATER_MAX_OUTSTANDING_USD"),
  termDays: whole("PAYLATER_TERM_DAYS"),
  cashbackBps: Number(whole("PAYLATER_CASHBACK_BPS", "500")),
  minUntrPerUsd: whole("PAYLATER_MIN_UNTR_PER_USD"),
});

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const file = join(root, "deployments", `${networkName}.json`);
const d = JSON.parse(readFileSync(file, "utf8"));
if (d.contracts.PayLater && process.env.PAYLATER_REPLACE !== "yes") throw new Error(`${file} already has a PayLater (${d.contracts.PayLater}). Set PAYLATER_REPLACE=yes to deploy a new one in its place; the old address is kept under payLaterPrevious.`);
if (!d.contracts.UNTR) throw new Error(`${file} has no UNTR token address`);

const deployer = (await viem.getWalletClients())[0].account.address as Address;
const signer = getAddress(env("PAYLATER_SIGNER_ADDRESS"));
// A signer that also holds a hot-wallet role would give one leaked key two powers.
const hot = ["admin", "treasury", "settler", "bonusGranter", "oracle", "rateSetter"].map((k) => String(d.roles[k] ?? "").toLowerCase());
if (signer.toLowerCase() === deployer.toLowerCase() || hot.includes(signer.toLowerCase())) throw new Error("PAYLATER_SIGNER_ADDRESS must be a signing-only key: not the deployer and not a hot wallet");

const credit = await viem.getContractAt("ComputeCredit", d.contracts.ComputeCredit);
const admins: Address[] = [];
for (const a of new Set(Object.values(d.roles as Record<string, Address>).map((x) => getAddress(x)))) if (await credit.read.hasRole([zeroHash, a])) admins.push(a);
const admin = process.env.PAYLATER_ADMIN_ADDRESS ? getAddress(process.env.PAYLATER_ADMIN_ADDRESS) : admins[0];
if (!admin || !(await credit.read.hasRole([zeroHash, admin]))) throw new Error("Could not find the admin of ComputeCredit. Set PAYLATER_ADMIN_ADDRESS to the wallet that holds its admin role.");
const treasury = getAddress(env("PAYLATER_TREASURY_ADDRESS", d.roles.treasury));

const show = JSON.parse(JSON.stringify(limits, (_k, v) => (typeof v === "bigint" ? v.toString() : v)));
console.log(`Deploying PayLater to ${networkName} from ${deployer}`);
console.log(`  UNTR ${d.contracts.UNTR}\n  USDG ${d.contracts.USDG}\n  BonusLedger ${d.contracts.BonusLedger}\n  admin ${admin}\n  treasury ${treasury}\n  terms signer ${signer}\n  limits ${JSON.stringify(show)}`);
const pc = await viem.getPublicClient();
const block = await pc.getBlockNumber();
const pl = await viem.deployContract("PayLater", [admin, d.contracts.UNTR, d.contracts.USDG, d.contracts.JobEscrow, treasury, signer, limits]);

if (d.contracts.PayLater) d.payLaterPrevious = [...(d.payLaterPrevious ?? []), d.contracts.PayLater];
d.contracts = { ...d.contracts, PayLater: pl.address };
d.roles = { ...d.roles, payLaterSigner: signer };
d.payLater = { deployedAt: new Date().toISOString(), block: block.toString(), limits: show };
writeFileSync(file, JSON.stringify(d, null, 2));
console.log(`\nPayLater: ${pl.address}\nSaved ${file}`);
console.log(`\nNothing can be rented on credit yet. From the admin wallet (${admin}), on BonusLedger ${d.contracts.BonusLedger}, call:`);
console.log(`  grantRole(${keccak256(toHex("GRANTER_ROLE"))}, ${pl.address})`);
console.log("Rentals and cashback count against BonusLedger's dailyGrantCap; raise it with setDailyGrantCap if they should not compete with other bonuses.");
