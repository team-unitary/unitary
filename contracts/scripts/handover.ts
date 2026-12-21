// Move admin rights from the deployer to the multisig, then drop the deployer's roles and verify the result.
//   MULTISIG_ADDRESS=0x... npx hardhat run scripts/handover.ts --network robinhoodTestnet
import { network } from "hardhat";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Address } from "viem";
import { handoverAll } from "./handover-lib.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const { viem, networkName } = await network.getOrCreate();
const multisig = process.env.MULTISIG_ADDRESS as Address;
if (!multisig || !/^0x[0-9a-fA-F]{40}$/.test(multisig)) throw new Error("Set MULTISIG_ADDRESS");

const d = JSON.parse(readFileSync(join(root, "deployments", `${networkName}.json`), "utf8"));
await handoverAll(viem, d.contracts, multisig);
