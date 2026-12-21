// Deploys TaskRewards (USDG rewards for completed tasks) next to a live suite and adds it to the deployment file.
//
// Testnet or mainnet (mainnet only with CONFIRM_MAINNET=yes). Settings (contracts/.env.testnet or .env.mainnet):
//   TASK_SIGNER_ADDRESS                 address of the backend key that signs claims. It must be a key of its own:
//                                       not the deployer, and none of the roles already in the deployment file.
//   TASK_REWARDS_MAX_PER_CLAIM_USDG     largest single reward, whole USDG, e.g. 5
//   TASK_REWARDS_DAILY_CAP_USDG         most USDG paid out per day, e.g. 100
//   TASK_REWARDS_TOTAL_CAP_USDG         most USDG it will ever pay out, e.g. 1000
//   TASK_REWARDS_ADMIN_ADDRESS          optional, default: the wallet that holds the admin role on ComputeCredit
//
// The deployer gets no rights. The contract pays nothing until it holds USDG; this script prints that step.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { network } from "hardhat";
import { getAddress, zeroHash, type Address } from "viem";
import { taskRewardsLimitsArg } from "./deploy-lib.js";

const { viem, networkName } = await network.getOrCreate();
if (networkName !== "robinhoodTestnet" && networkName !== "robinhoodMainnet") throw new Error("Run with --network robinhoodTestnet or robinhoodMainnet. Local chains get TaskRewards from scripts/deploy.ts.");
if (networkName === "robinhoodMainnet" && process.env.CONFIRM_MAINNET !== "yes") throw new Error("Refusing to deploy to mainnet without CONFIRM_MAINNET=yes");

const env = (name: string): string => {
  const v = process.env[name];
  if (v === undefined || v === "") throw new Error(`Set ${name}`);
  return v;
};
const dollars = (name: string): bigint => {
  const v = env(name);
  if (!/^[1-9]\d*$/.test(v)) throw new Error(`${name} must be a whole number of dollars`);
  return BigInt(v);
};
const limits = taskRewardsLimitsArg({
  maxPerClaimUsdg: dollars("TASK_REWARDS_MAX_PER_CLAIM_USDG"),
  dailyCapUsdg: dollars("TASK_REWARDS_DAILY_CAP_USDG"),
  totalCapUsdg: dollars("TASK_REWARDS_TOTAL_CAP_USDG"),
});

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const file = join(root, "deployments", `${networkName}.json`);
const d = JSON.parse(readFileSync(file, "utf8"));
if (d.contracts.TaskRewards) throw new Error(`${file} already has a TaskRewards (${d.contracts.TaskRewards}). Remove it from the file first if you really mean to replace it.`);

const deployer = (await viem.getWalletClients())[0].account.address as Address;
const claimSigner = getAddress(env("TASK_SIGNER_ADDRESS"));
// One key, one power: a leaked claim signer must not also hold any other role.
const taken = new Set([deployer, ...Object.values(d.roles as Record<string, Address>)].map((a) => a.toLowerCase()));
if (taken.has(claimSigner.toLowerCase())) throw new Error("TASK_SIGNER_ADDRESS must be a new address: not the deployer and not a role that already exists in the deployment file");

const credit = await viem.getContractAt("ComputeCredit", d.contracts.ComputeCredit);
const admins: Address[] = [];
for (const a of new Set(Object.values(d.roles as Record<string, Address>).map((x) => getAddress(x)))) if (await credit.read.hasRole([zeroHash, a])) admins.push(a);
const admin = process.env.TASK_REWARDS_ADMIN_ADDRESS ? getAddress(process.env.TASK_REWARDS_ADMIN_ADDRESS) : admins[0];
if (!admin || !(await credit.read.hasRole([zeroHash, admin]))) throw new Error("Could not find the admin of ComputeCredit. Set TASK_REWARDS_ADMIN_ADDRESS to the wallet that holds its admin role.");

const show = JSON.parse(JSON.stringify(limits, (_k, v) => (typeof v === "bigint" ? v.toString() : v)));
console.log(`Deploying TaskRewards to ${networkName} from ${deployer}`);
console.log(`  USDG ${d.contracts.USDG}\n  admin ${admin}\n  claim signer ${claimSigner}\n  limits ${JSON.stringify(show)}`);
const rewards = await viem.deployContract("TaskRewards", [admin, d.contracts.USDG, claimSigner, limits]);

d.contracts = { ...d.contracts, TaskRewards: rewards.address };
d.roles = { ...d.roles, taskSigner: claimSigner };
d.taskRewards = { deployedAt: new Date().toISOString(), limits: show };
writeFileSync(file, JSON.stringify(d, null, 2));
console.log(`\nTaskRewards: ${rewards.address}\nSaved ${file}`);
console.log(`\nIt pays nothing until it holds USDG. From the treasury, send USDG to ${rewards.address}; the admin can take unused USDG back with withdraw().`);
