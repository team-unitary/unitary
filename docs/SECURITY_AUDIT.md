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

---

# Internal review of Tasks (TaskRewards), 2026-12-22

An internal review of `contracts/contracts/TaskRewards.sol` and the backend path that signs its claims
(`backend/src/services/tasks.ts`, the two `/v1/tasks` routes, the indexer case). It was done by the same hands that
wrote the code. It is not an external audit and does not replace one.

## What was done

- Read the contract line by line against the OpenZeppelin 5 code it inherits (AccessControl, Pausable,
  ReentrancyGuard, EIP712, ECDSA, SafeERC20).
- Read the live mainnet contract `0x3e7a8e330db43c1fbef9774b7e3df0ca02b58089`: its limits, balances, role holders,
  and every event it has emitted since deployment. Nothing was sent to mainnet for the review.
- Added two attack tests to `contracts/test/task-rewards.test.ts` (6 tests in the file now). Every attempt fails.
- Read the backend checks for each task and worked through how a group of wallets could farm the rewards.
- Tightened three backend checks (below).

## Results

| Check | Result |
|---|---|
| `contracts`: `npx hardhat test` | 39 pass (6 for TaskRewards, 2 of them new attack tests) |
| `backend`: `npm run e2e` on a fresh local chain | 20 checks pass |
| `backend`: `npx tsc --noEmit` | clean |
| Mainnet source | Sourcify exact match with the reviewed source |

No way was found for an outsider to take USDG from the contract, claim a reward twice, use another wallet's claim,
or block the admin from taking the funds back.

## Mainnet state when reviewed

- Limits: 5 USDG a claim, 50 a day, 300 in total. Not paused. 30 USDG held, 0 paid, 0 ETH held.
- Four events since deployment, all in the deployment block: the limits, and three role grants. Admin and pauser are
  `0x0791591E2Dac15fA9c41970e4fC05CBb80Ba6749` (the treasury wallet). The claim signer is
  `0x4E3928CcFDeC87aCcFE257272738Ce9459dfB8da`. Nobody else has ever held a role; the deployer holds none.
- `withdraw` simulated on mainnet: allowed from the treasury wallet, refused from the deployer, the claim signer and
  an unrelated wallet.

## What the attack tests try

| Attempt | Outcome |
|---|---|
| Use a valid claim on a second TaskRewards with the same signer | `BadSignature` (the signature names its contract and chain) |
| Keep the signature, change the task, the amount or the deadline | `BadSignature` |
| Send the mirrored (high-s) form of a valid signature, or a cut-off one | refused by ECDSA |
| Claim the same task twice, with the same or a fresh signature | `AlreadyClaimed` |
| Use another wallet's claim | `BadSignature` (bound to the caller) |
| A leaked signer key signs for many fresh wallets and made-up task names | stops at the daily cap, then the total cap, then the balance |
| Use a signature made before the admin removed the signer | `BadSignature` |
| The signer key tries to withdraw, change limits or pause | `AccessControlUnauthorizedAccount` |
| Lower the total cap below what was already paid | claims close, no underflow |
| Take the funds back while paused | works for the admin |

## Findings

### Fixed in the backend (2026-12-22)

T1. **Renting your own GPU completed two tasks** (medium, economic). A wallet that owns an active community node
    could rent it with its own credits: the rental task was done, the "earn with your own GPU" task was done, and
    80% of the cost came straight back as USDG (the supplier share; the USDG hold is 0 seconds). Now a rental on a
    node the same wallet owns does not count for the rental task, and earnings from a job the owner opened do not
    count for the own-GPU task. Two wallets working together can still do this; see T3.
T2. **One LLM key completed the key task on any number of wallets** (low). The key bonus already allows one bonus per
    key, but the task did not. Now a key whose reward another wallet has claimed does not count again.

### Open: needs a decision

T3. **Rewards per wallet are as large as the fee a farmer pays** (medium, economic). To unlock rewards a wallet buys
    25 USD of credits. Spent on a friend's node, 80% comes back as USDG, so the real cost is 5 USD. All five tasks
    pay 5 USDG. A group of wallets that rent each other's nodes therefore breaks even on tasks alone, and comes out
    ahead once the 500 CC key bonus is added (finding 7 above: about 4 USD a wallet). The loss is bounded by the
    contract: 50 USDG a day, 300 in total, and never more than it holds. Suggested: turn off or shrink the own-GPU
    reward (2 USDG, the largest) so that all rewards together stay clearly under 5 USD, or raise the purchase gate.
    Both are settings (`TASK_REWARDS_USDG`, `TASK_MIN_PURCHASE_USD`), no deploy of the contract needed.
    **Decided by the founder on 2026-12-22, the other way:** more tasks (eleven), easier ones, 2 to 3 USDG each
    (27 USDG a wallet) and a 10 USD purchase gate. Farming is now clearly profitable per wallet, and several tasks
    cost almost nothing to do. This is accepted as a marketing cost. The only bound left is the contract: its daily
    and total caps and the USDG it holds. Keep the pool small and refill it by hand.
T4. **The admin is one plain wallet** (high, operational; the same as finding 5 above). On this contract that key can
    withdraw the pool, raise the caps and add a signer. It is the team's own money, so the risk is loss of the pool
    and of whatever is sent to it later. A multisig closes it.
T5. **A leaked claim signer key can empty the pool up to the caps** (medium, accepted by design). The key lives in the
    backend's settings (a Worker secret and `backend/.env.mainnet`). It cannot move funds itself, but its signatures
    are what the contract pays on. The contract does not know the list of tasks, so a leaked key is not limited to
    five rewards a wallet; it is limited by 5 USDG a claim, 50 a day and 300 in total. If it leaks: `pause()`, then
    `revokeRole(CLAIM_SIGNER_ROLE, …)` and grant a new one. Keep the pool small; top it up as it is used.

### Low and informational

T6. **The daily cap is per UTC day.** Around midnight UTC up to two days' worth (100 USDG) can leave in a short time.
T7. **Limits are not checked against each other.** `setLimits` accepts a per-claim cap above the daily cap; the smaller
    one simply wins. The deploy script does check the order.
T8. **`withdraw` has no event of its own.** The token's own `Transfer` event records it.
T9. **If the admin renounces its role, the USDG left in the contract is stuck** and the signer can never be removed.
    Do not renounce; hand over with `grantRole` first.
T10. **USDG can freeze addresses.** A frozen wallet's claim reverts; nobody else is affected.
T11. **Eligibility is decided off-chain.** The contract proves who was paid and how much, not that the task was done.
     The backend reads tasks from indexed chain events (2 confirmations on mainnet) and its own tables, never from
     the browser.
T12. **A first signer key was pasted into a chat on 2026-12-22.** It was never given a role and holds nothing; the key
     in use was made afterwards. The pasted key must not be reused for anything.

## Not covered

- An independent reviewer. Everything here was checked by the author of the code.
- The USDG token contract itself.
- The Cloudflare account, the laptop that holds the env files, and how the treasury wallet's key is kept.
- Static analysers (Slither and the like) were not run; they are not installed in this repo.
