import { configVariable, defineConfig } from "hardhat/config";
import hardhatToolboxViem from "@nomicfoundation/hardhat-toolbox-viem";

// Robinhood Chain RPC URLs, chain ids and the deployer key come from environment variables
// (or the Hardhat keystore). Nothing secret lives in this file.
export default defineConfig({
  plugins: [hardhatToolboxViem],
  solidity: {
    version: "0.8.28",
    settings: { optimizer: { enabled: true, runs: 500 }, viaIR: true },
  },
  networks: {
    hardhatLocal: { type: "edr-simulated", chainType: "generic" },
    localhost: { type: "http", chainType: "generic", url: process.env.LOCAL_RPC_URL ?? "http://127.0.0.1:8545" },
    // In-memory copy of mainnet for scripts/rehearse-mainnet.ts. Nothing here is ever sent to the real chain.
    mainnetFork: {
      type: "edr-simulated",
      chainType: "generic",
      chainId: 4663,
      forking: { url: process.env.RH_MAINNET_RPC_URL ?? "https://rpc.mainnet.chain.robinhood.com" },
    },
    robinhoodTestnet: {
      type: "http",
      chainType: "generic",
      chainId: 46630,
      url: configVariable("RH_TESTNET_RPC_URL"),
      accounts: [configVariable("DEPLOYER_PRIVATE_KEY")],
    },
    robinhoodMainnet: {
      type: "http",
      chainType: "generic",
      chainId: 4663,
      url: configVariable("RH_MAINNET_RPC_URL"),
      accounts: [configVariable("DEPLOYER_PRIVATE_KEY")],
    },
  },
});
