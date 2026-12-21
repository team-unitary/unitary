import { keccak256, toHex, zeroHash, type Address } from "viem";

const PAUSER = keccak256(toHex("PAUSER_ROLE"));
const RATE = keccak256(toHex("RATE_SETTER_ROLE"));

/** Roles the deployer holds on each contract right after deploy (admin everywhere, plus what the constructors grant). */
export const HANDOVER_PLAN: Array<[string, `0x${string}`[]]> = [
  ["ComputeCredit", [zeroHash]],
  ["BonusLedger", [zeroHash]],
  ["PricingConfig", [zeroHash, RATE]],
  ["CreditVault", [zeroHash, PAUSER]],
  ["PaymentRouter", [zeroHash, PAUSER]],
  ["SupplierRegistry", [zeroHash]],
  ["PayoutVault", [zeroHash, PAUSER]],
  ["JobEscrow", [zeroHash, PAUSER]],
];

/** Every role id used anywhere in the suite, for checking that the deployer is left with none. */
export const ALL_ROLES: Record<string, `0x${string}`> = {
  DEFAULT_ADMIN_ROLE: zeroHash,
  PAUSER_ROLE: PAUSER,
  RATE_SETTER_ROLE: RATE,
  MINTER_ROLE: keccak256(toHex("MINTER_ROLE")),
  GRANTER_ROLE: keccak256(toHex("GRANTER_ROLE")),
  ESCROW_ROLE: keccak256(toHex("ESCROW_ROLE")),
  SETTLER_ROLE: keccak256(toHex("SETTLER_ROLE")),
  ORACLE_ROLE: keccak256(toHex("ORACLE_ROLE")),
};

/**
 * Move admin rights from the deployer to the multisig, drop the deployer's roles, then verify onchain that the
 * multisig holds every role in the plan and the deployer holds no role at all. Throws if the result is not that.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function handoverAll(viem: any, contracts: Record<string, Address>, multisig: Address, log: (m: string) => void = console.log) {
  const pc = await viem.getPublicClient();
  const [deployer] = await viem.getWalletClients();
  const me = deployer.account.address as Address;
  if (multisig.toLowerCase() === me.toLowerCase()) throw new Error("MULTISIG_ADDRESS is the deployer itself");
  // A multisig is a contract. An address with no code is almost certainly a typo or a plain wallet.
  if (((await pc.getCode({ address: multisig })) ?? "0x").length <= 2 && process.env.ALLOW_EOA_ADMIN !== "yes") {
    throw new Error(`${multisig} has no contract code on this chain: it is not a deployed multisig. (ALLOW_EOA_ADMIN=yes overrides, for rehearsals only.)`);
  }
  for (const [name, roles] of HANDOVER_PLAN) {
    const c = await viem.getContractAt(name, contracts[name]);
    for (const role of roles) {
      if (!(await c.read.hasRole([role, multisig]))) await pc.waitForTransactionReceipt({ hash: await c.write.grantRole([role, multisig]) });
    }
    // admin role last, so the deployer can still renounce the others
    for (const role of [...roles].reverse()) {
      if (await c.read.hasRole([role, me])) await pc.waitForTransactionReceipt({ hash: await c.write.renounceRole([role, me]) });
    }
    log(`${name}: admin -> ${multisig}`);
  }
  const problems: string[] = [];
  for (const [name, roles] of HANDOVER_PLAN) {
    const c = await viem.getContractAt(name, contracts[name]);
    for (const role of roles) if (!(await c.read.hasRole([role, multisig]))) problems.push(`${name}: multisig is missing a role`);
    for (const [roleName, role] of Object.entries(ALL_ROLES)) if (await c.read.hasRole([role, me])) problems.push(`${name}: deployer still holds ${roleName}`);
  }
  if (problems.length) throw new Error(`Handover incomplete:\n  ${problems.join("\n  ")}`);
  log("Verified: the multisig holds every admin role and the deployer holds none.");
}
