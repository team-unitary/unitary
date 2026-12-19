// Move admin rights from the deployer to the multisig, then drop the deployer's roles.
//   MULTISIG_ADDRESS=0x... npx hardhat run scripts/handover.ts --network robinhoodTestnet
import { network } from "hardhat";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { keccak256, toHex, zeroHash, type Address } from "viem";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const { viem, networkName } = await network.getOrCreate();
const pc = await viem.getPublicClient();
const [deployer] = await viem.getWalletClients();
const multisig = process.env.MULTISIG_ADDRESS as Address;
if (!multisig || !/^0x[0-9a-fA-F]{40}$/.test(multisig)) throw new Error("Set MULTISIG_ADDRESS");

const d = JSON.parse(readFileSync(join(root, "deployments", `${networkName}.json`), "utf8"));
const PAUSER = keccak256(toHex("PAUSER_ROLE"));
const RATE = keccak256(toHex("RATE_SETTER_ROLE"));
const plan: [string, `0x${string}`[]][] = [
  ["ComputeCredit", [zeroHash]],
  ["BonusLedger", [zeroHash]],
  ["PricingConfig", [zeroHash, RATE]],
  ["CreditVault", [zeroHash, PAUSER]],
  ["PaymentRouter", [zeroHash, PAUSER]],
  ["SupplierRegistry", [zeroHash]],
  ["PayoutVault", [zeroHash, PAUSER]],
  ["JobEscrow", [zeroHash, PAUSER]],
];
for (const [name, roles] of plan) {
  const c = await viem.getContractAt(name, d.contracts[name]);
  for (const role of roles) {
    await pc.waitForTransactionReceipt({ hash: await c.write.grantRole([role, multisig]) });
  }
  // admin role last, so the deployer can still renounce the others
  for (const role of [...roles].reverse()) {
    await pc.waitForTransactionReceipt({ hash: await c.write.renounceRole([role, deployer.account.address]) });
  }
  console.log(`${name}: admin -> ${multisig}`);
}
