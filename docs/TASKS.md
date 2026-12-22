# Tasks: USDG rewards for things done on Unitary

A **Tasks** tab in the app lists a few things to do once. Each one pays a small USDG reward, onchain, straight to the
user's wallet. Added 2026-12-21.

| Where | Status |
|---|---|
| Testnet (chain 46630) | **Deployed 2026-12-22**, funded with 2,000 test USDG, verified on Sourcify. The tab shows on any backend started with `backend/.env.testnet` |
| Mainnet (chain 4663) | **Live since 2026-12-22**: deployed, verified on Sourcify, backend and web deployed, funded with 30 USDG |

The tab stays hidden wherever the contract is not deployed or the backend has no signer key.

## Mainnet deployment

```
TaskRewards   0x3e7a8e330db43c1fbef9774b7e3df0ca02b58089
USDG          0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168
Admin         0x0791591E2Dac15fA9c41970e4fC05CBb80Ba6749   (the treasury wallet; it can set limits, pause and withdraw)
Claim signer  0x4E3928CcFDeC87aCcFE257272738Ce9459dfB8da   (key in backend/.env.mainnet and on the unitary-api Worker)
Deployer      0x89C2a012392F09dBAF9cf03Eda5d17994D4214f9   (holds no role on it)
```

| Limit | Value |
|---|---|
| Per claim | 5 USDG |
| Per day | 50 USDG |
| In total | 300 USDG |
| Rewards | first purchase 1, first rental 1, LLM key 0.5, AI model 0.5, own GPU 2 USDG: up to 5 USDG a wallet (AI models and community GPUs are both on in production) |
| Purchase gate (`TASK_MIN_PURCHASE_USD`) | 25 USD |

**Pool size against the rewards.** One wallet can now claim up to 27 USDG, so 30 USDG pays about one wallet, the
daily cap of 50 pays about two wallets a day, and the total cap of 300 about eleven wallets in all. To pay more
people, the treasury wallet sends more USDG and raises the caps with `setLimits` (per claim can stay at 5).

**Funding.** The treasury sent 30 USDG on 2026-12-22. When that runs out, claims say the reward pool is being
refilled until more arrives: send USDG on Robinhood Chain to `0x3e7a8e330db43c1fbef9774b7e3df0ca02b58089` (up to 300 in
all, the total cap). The contract is not audited, which is why the total cap starts small; raise it later with
`setLimits` from the admin wallet.

**Taking it back.** Only the treasury wallet `0x0791…6749` can call `withdraw(USDG, to, amount)`, at any time, paused
or not. Checked by simulation on mainnet: allowed from the treasury wallet; refused from the deployer, the claim signer
and any other wallet.

Checked after the deploy: limits read back as 5 / 50 / 300, the signer holds the claim role, the deployer holds no
role, and a claim signed by the backend's key is accepted up to the point where the contract finds it has no USDG.

## Testnet deployment

```
TaskRewards   0x63ecfe69257a2623e9d1cf2245d0907be5b776a0
USDG (mock)   0x27983bbeec1492aaf0d6967c914cbc427c4aebac
Admin         0x6Ca0Cb305600A251A222b6AB82f93135254BD13C   (the testnet deployer)
Claim signer  0x18c905DB74848aFfF7A60dC90270D8eEc7014e0F   (key in backend/.env.testnet, testnet only)
Funding tx    0xdeab1e0a503dc34f2da5c557f93f0d2434d748914bec4092befb0d259f9acf94
```

| Limit | Value |
|---|---|
| Per claim | 5 USDG |
| Per day | 200 USDG |
| In total | 2,000 USDG |
| Purchase gate on the testnet backend (`TASK_MIN_PURCHASE_USD`) | 10 USD |

Checked on testnet after the deploy: the contract holds 2,000 USDG, the signer holds the claim role, a claim signed by
the backend's key passes a simulated `claim`, and one signed by any other key is refused (`BadSignature`).

To try it: `cd backend && npm run testnet`, run the web app against it, press **Get test tokens**, buy 10 USDG of
credits, open **Tasks** and claim.

## What a user sees

| Task | Done when | Default reward |
|---|---|---|
| Buy your first credits (`first-purchase`) | The wallet bought at least `TASK_MIN_PURCHASE_USD` of CC (USDG, ETH or stock token) | 3 USDG |
| Send credits to a wallet (`send-credits`) | The wallet sent any amount of CC to another wallet | 2 USDG |
| Connect an LLM key (`connect-key`) | The wallet has a valid LLM key connected, and no other wallet claimed this reward with the same key | 2 USDG |
| Use an AI model (`use-ai`) | The wallet used an AI model at least once | 2 USDG |
| Create an AI API key (`create-ai-key`) | The wallet created a key for the AI models | 2 USDG |
| Buy credits with ETH or a stock token (`buy-with-token`) | The wallet bought CC of any amount with anything but USDG | 2 USDG |
| Rent a GPU (`first-rental`) | A GPU or agent rental ran at least `TASK_RENTAL_MIN_MINUTES` billed minutes and closed | 3 USDG |
| Start a one-click template (`use-template`) | A GPU rented from a one-click template came up | 2 USDG |
| Host an AI agent (`host-agent`) | An agent rental came up | 3 USDG |
| Create an automation (`create-automation`) | The wallet created an automation | 3 USDG |
| Earn with your own GPU (`earn-gpu`) | A GPU the wallet listed earned from a rental by another wallet | 3 USDG |

Eleven tasks, 27 USDG for a wallet that does them all (24 without the own-GPU task). `use-ai`, `create-ai-key` and
`create-automation` show only where AI models are on; `earn-gpu` only where community GPUs are on. A rental on a GPU
the same wallet owns counts for no task.

Each card shows the reward, the progress and a button: go do it, or **Claim**. Claiming is one transaction from the
user's wallet (they pay the gas); the USDG arrives in that same transaction.

## How it works

1. The backend decides whether a task is done from its own data (indexed chain events and its tables), never from
   the browser.
2. `POST /v1/tasks/:id/claim` returns a claim signed by the task signer key: this wallet, this task, this amount,
   valid for `QUOTE_TTL_SEC`.
3. The wallet sends it to `TaskRewards.claim(...)`. The contract checks the signature and pays USDG from its own
   balance.

The backend moves no money and pays no gas. The task signer key holds no funds.

## Review

An internal security review was done on 2026-12-22: `docs/SECURITY_AUDIT.md`, second part. No way was found to take
USDG, claim twice or block a withdrawal. Its finding T3 (rewards as large as the fee a farmer pays) was answered by
the founder the same day with larger rewards and easier tasks: see "What limits the cost".

## What limits the cost

- **Purchase gate.** No task pays until the wallet has bought `TASK_MIN_PURCHASE_USD` of credits. Free actions
  (connect a key, send one AI message) earn nothing for a fresh wallet, so making many wallets does not pay.
- **Once per wallet per task**, enforced onchain.
- **Onchain caps**: per claim, per day and in total (`TaskRewards.limits`). With the USDG the contract holds, these
  are the most that can ever leave it, even if the signer key leaks.
- **Pause** and **withdraw** by the admin at any time.

The rewards are a marketing cost, and since 2026-12-22 a deliberate one: a wallet that buys 10 USD of credits can
collect up to 27 USDG, far more than the margin on that purchase (about a sixth of it). A wallet made only to collect
rewards therefore comes out ahead, and several of the tasks cost almost nothing to do. What bounds the loss is the
contract alone: its daily cap, its total cap and the USDG it holds. Fund it in small amounts and watch
`/v1/admin/overview` (`tasks.claims`, `tasks.totalPaidUsdg`).

## Settings

Backend (`backend/.env.*`, all passed through by the Cloudflare worker):

| Variable | Default | Meaning |
|---|---|---|
| `TASK_SIGNER_PRIVATE_KEY` | empty | Key that signs claims. Empty = tasks off. Must be its own key |
| `TASK_REWARDS_USDG` | `first-purchase:3,send-credits:2,connect-key:2,use-ai:2,create-ai-key:2,buy-with-token:2,first-rental:3,use-template:2,host-agent:3,create-automation:3,earn-gpu:3` | Reward per task. Leave a task out to turn it off |
| `TASK_MIN_PURCHASE_USD` | 10 | Credits a wallet must have bought before any task pays |
| `TASK_RENTAL_MIN_MINUTES` | 5 | Billed minutes for the rental task |

Contract deploy (`contracts/.env.testnet` or `.env.mainnet`): `TASK_SIGNER_ADDRESS`,
`TASK_REWARDS_MAX_PER_CLAIM_USDG`, `TASK_REWARDS_DAILY_CAP_USDG`, `TASK_REWARDS_TOTAL_CAP_USDG` (whole USDG).
The per-claim cap must be at least the largest reward in `TASK_REWARDS_USDG`.

## Going live on a new network (how mainnet was done)

1. Decide the rewards, the purchase gate and the three caps.
2. Make a new key for the task signer (mainnet: by the team, not by a script). Put its **address** in the contracts
   env file and its **private key** in the backend env file.
3. Deploy: `cd contracts && npm run deploy:tasks:testnet` (or `CONFIRM_MAINNET=yes npm run deploy:tasks:mainnet`).
   It adds `TaskRewards` to the deployment file. The deployer gets no rights; the admin of `ComputeCredit` is the admin.
4. From the treasury, send USDG to the `TaskRewards` address. It pays nothing until it holds USDG.
5. Deploy the backend (with the new env values and deployment file), then the web app. The Tasks tab appears by itself.
6. Verify the contract on Sourcify and add its address to `web/src/lib/network.ts` and the docs contracts page.

To stop: `pause()` on the contract, or remove `TASK_SIGNER_PRIVATE_KEY` (the tab disappears). `withdraw()` takes the
unused USDG back.

## Operator view

`GET /v1/admin/overview` has a `tasks` block: USDG left in the pool, left today, left in total, paid so far, and
claims per task.

## Where it lives

| What | Where |
|---|---|
| Contract | `contracts/contracts/TaskRewards.sol` |
| Contract tests | `contracts/test/task-rewards.test.ts` |
| Deploy | `contracts/scripts/deploy-task-rewards.ts` (testnet, mainnet), `deploy-lib.ts` (local) |
| Backend | `backend/src/services/tasks.ts`, routes `GET /v1/tasks` and `POST /v1/tasks/:id/claim` in `backend/src/api/server.ts` |
| Recording claims | `backend/src/services/indexer.ts` (`TaskRewards.RewardClaimed`), table `task_claims` |
| Start-up checks | `backend/src/preflight.ts` |
| App | `web/src/components/app/Tasks.tsx`, tab wiring in `UnitaryApp.tsx` |
| User docs | `/docs/tasks` and `/zh/docs/tasks` |
| End-to-end test | the "tasks" step in `backend/scripts/e2e.ts` |

## Adding a task

Add its id to `TASK_IDS` and a case to `check()` in `backend/src/services/tasks.ts`, its text to `COPY` in
`web/src/components/app/Tasks.tsx`, a row in both docs pages, and a reward in `TASK_REWARDS_USDG`. The contract does
not change: a task id is just a hash to it.
