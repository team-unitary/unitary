# Internal contract review, 2026-12-21

An internal review of the eight contracts in `contracts/contracts/` (not `mocks/`). It is not an external
audit and does not replace one.

## What was done

- Read every contract line by line.
- Read the live mainnet state from the chain (roles, caps, pause flags). Nothing was sent to mainnet.
- Added `contracts/test/attacks.test.ts`: 12 tests in which an attacker, a user, a supplier or a stolen
  settler key tries to take funds or block an exit on a local chain. All attempts fail.
- Fixed four issues in the contract source (below) and one bug in the backend end-to-end test.

## Results

| Check | Result |
|---|---|
| `contracts`: `npx hardhat test` | 29 pass (17 existing, 12 new) |
| `backend`: `npm run e2e` on a fresh local chain | 17 checks pass |
| `backend` and `web`: `npx tsc --noEmit` | clean |

No way was found for an outsider to mint credits, take another wallet's tokens or credits, get paid twice,
or stop a user from exiting.

## Redeployed the same day

The four fixes below went live on mainnet on 2026-12-21 (06:24 UTC). The eight contracts were redeployed while
mainnet was still empty: the first deployment had seen no purchase, job, bonus or node, only role and cap setup.
The first deployment's addresses are abandoned. Current addresses are in
`contracts/deployments/robinhoodMainnet.json`, and all eight are verified on Sourcify with an exact match.
Later the same day every admin and pauser role was handed to `0x0791591E2Dac15fA9c41970e4fC05CBb80Ba6749`,
which is also the treasury, and the deployer `0x89C2a012392F09dBAF9cf03Eda5d17994D4214f9` was left with no role
on any contract (the `roles.admin` field in the deployment file still names the deployer, as it did at deploy
time). The admin is still one plain wallet, so finding 5 stays open until a multisig takes over.

## Mainnet state when reviewed (first deployment)

- Admin (`DEFAULT_ADMIN_ROLE` on all contracts), pauser, a rate setter and the treasury are the same
  externally owned account, `0x0791591E2Dac15fA9c41970e4fC05CBb80Ba6749`. It is not a multisig.
- Deposit cap 5,000 USDG, maximum purchase 100 USDG, minimum 2 USDG. Nothing deposited, no jobs, no nodes,
  CC supply 0.
- Only CreditVault and PayoutVault can mint CC. JobEscrow is the only escrow role holder.
- Settler, bonus granter, oracle and rate setter are four separate hot wallets.
- Bonus daily cap: 200,000 CC ($2,000 a day).

## Findings

### Fixed (live on mainnet since the redeploy)

1. **A node owner could undo a pause set by the oracle** (medium). `SupplierRegistry` used one `Paused`
   status for both "the owner paused it" and "the oracle paused it after a failed check", and the backend
   pauses failing nodes with that status. The owner could call `setPausedByOwner(false)` and take jobs
   again. Now the registry records oracle pauses and only the oracle can lift them.
2. **The admin could switch off force-close** (medium, needs the admin key). `setCloseTimeout` had no upper
   bound; a huge value makes `forceClose` revert forever. It is now limited to 7 days.
3. **A bad hold period could freeze supplier USDG claims** (low). A hold longer than the chain's age made
   every claim revert. `setEconomics` now rejects holds over 365 days.
4. **Unchecked narrowing in `PayoutVault.accrue`** (low). An amount above `uint128` would have been stored
   truncated. It now reverts.

### Open: needs a decision

5. **Admin and treasury are one plain wallet** (high, operational). Whoever holds that key can grant
   itself the minter role and mint unlimited CC, redirect the treasury, change prices and withdraw the
   payout vault. `contracts/scripts/handover.ts` moves the roles to a multisig and is ready to run.
6. **A stolen settler key can burn user credits** (medium). The settler can settle any open job to its
   maximum and can top up any job from the user's CC allowance to JobEscrow, then settle that too. It
   cannot send credits to itself, and on provider jobs nobody profits. The SDK approves ten times the
   needed amount, which widens this. Suggested: an onchain auto-renew opt-in per job, and exact approvals.
7. **Bonus credits pay suppliers as if they were paid credits** (medium, economic). A user who also owns
   an active node can spend the 500 CC key bonus on their own node and claim about 440 real CC, or $4 in
   USDG. One key gives one bonus, so this is small per wallet, but with a stolen bonus-granter key it
   scales to the daily cap. Suggested: lower the daily cap, and do not let bonus credits be spent on a
   node owned by the same wallet.
8. **No price guard on `openJob`** (low). The rate is read when the transaction lands. If the listing price
   changes between review and signing, the user locks at the new price. Suggested: a `maxRatePerMinute`
   argument.
9. **`PayoutVault.withdrawUSDG` can remove USDG that suppliers are owed** (low, needs the admin key).
10. **`CreditVault.buyForWithAsset` is public** (informational). Anyone can make the purchase event name
    any payment asset. The USDG amount is always real, so no funds are at risk.
11. **Trust model** (informational). Minutes are metered off-chain. The contracts cap the damage but do
    not prove usage. When the settler is offline, `forceClose` gives users unbilled minutes for free.

## Not covered

- The real USDG and stock token contracts and the Uniswap pools on mainnet.
- The backend API, the node agent and the hosting setup, beyond the end-to-end test.
- Gas limits under very large supplier accrual lists (`claimUSDG` takes a `maxItems` bound for this).
