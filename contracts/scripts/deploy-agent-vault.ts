// Deploys AgentVault (the agent's spending limit) next to a live suite and adds it to the deployment file.
//
// It needs no role on any other contract and changes nothing that is already deployed: owners opt in by depositing.
// Testnet or mainnet (mainnet only with CONFIRM_MAINNET=yes). Optional settings (contracts/.env.testnet or .env.mainnet):
//   AGENT_VAULT_ADMIN_ADDRESS   default: the wallet that holds the admin role on ComputeCredit
//   AGENT_VAULT_AGENT_ADDRESS   default: the settler in the deployment file (the backend key that already tops up jobs)
//
// The deployer gets no rights. The admin can only replace the agent key; nobody but an owner can take that owner's credits out.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { network } from "hardhat";
import { getAddress, zeroHash, type Address } from "viem";

const { viem, networkName } = await network.getOrCreate();
if (networkName !== "robinhoodTestnet" && networkName !== "robinhoodMainnet") throw new Error("Run with --network robinhoodTestnet or robinhoodMainnet. Local chains get AgentVault from scripts/deploy.ts.");
if (networkName === "robinhoodMainnet" && process.env.CONFIRM_MAINNET !== "yes") throw new Error("Refusing to deploy to mainnet without CONFIRM_MAINNET=yes");

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const file = join(root, "deployments", `${networkName}.json`);
const d = JSON.parse(readFileSync(file, "utf8"));
if (d.contracts.AgentVault) throw new Error(`${file} already has an AgentVault (${d.contracts.AgentVault}). Remove it from the file first if you really mean to replace it.`);

const deployer = (await viem.getWalletClients())[0].account.address as Address;
const credit = await viem.getContractAt("ComputeCredit", d.contracts.ComputeCredit);
const admins: Address[] = [];
for (const a of new Set(Object.values(d.roles as Record<string, Address>).map((x) => getAddress(x)))) if (await credit.read.hasRole([zeroHash, a])) admins.push(a);
const admin = process.env.AGENT_VAULT_ADMIN_ADDRESS ? getAddress(process.env.AGENT_VAULT_ADMIN_ADDRESS) : admins[0];
if (!admin || !(await credit.read.hasRole([zeroHash, admin]))) throw new Error("Could not find the admin of ComputeCredit. Set AGENT_VAULT_ADMIN_ADDRESS to the wallet that holds its admin role.");
const agent = getAddress(process.env.AGENT_VAULT_AGENT_ADDRESS ?? d.roles.settler);

console.log(`Deploying AgentVault to ${networkName} from ${deployer}`);
console.log(`  ComputeCredit ${d.contracts.ComputeCredit}\n  JobEscrow ${d.contracts.JobEscrow}\n  admin ${admin}\n  agent ${agent}`);
const vault = await viem.deployContract("AgentVault", [admin, d.contracts.ComputeCredit, d.contracts.JobEscrow, agent]);

d.contracts = { ...d.contracts, AgentVault: vault.address };
d.agentVault = { deployedAt: new Date().toISOString(), agent };
writeFileSync(file, JSON.stringify(d, null, 2));
console.log(`\nAgentVault: ${vault.address}\nSaved ${file}`);
console.log("Restart the backend on this file: the Automation tab then shows \"Agent spending limit\".");
