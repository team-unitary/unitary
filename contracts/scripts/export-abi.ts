// Copies the ABIs the backend/SDK need from Hardhat artifacts into contracts/abi/*.json.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const names = [
  "ComputeCredit",
  "BonusLedger",
  "PricingConfig",
  "CreditVault",
  "PaymentRouter",
  "SupplierRegistry",
  "PayoutVault",
  "JobEscrow",
  "UntrVault",
  "UntrPayout",
  "PayLater",
  "TaskRewards",
  "AgentVault",
];
mkdirSync(join(root, "abi"), { recursive: true });
for (const n of names) {
  const art = JSON.parse(readFileSync(join(root, "artifacts/contracts", `${n}.sol`, `${n}.json`), "utf8"));
  writeFileSync(join(root, "abi", `${n}.json`), JSON.stringify(art.abi, null, 2));
}
const mock = JSON.parse(readFileSync(join(root, "artifacts/contracts/mocks/Mocks.sol/MockToken.json"), "utf8"));
writeFileSync(join(root, "abi", "ERC20.json"), JSON.stringify(mock.abi, null, 2));
console.log(`exported ${names.length + 1} ABIs to contracts/abi`);
