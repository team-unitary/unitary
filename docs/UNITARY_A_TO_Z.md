# Unitary A to Z

The complete picture of Unitary in one document: the product, the CC token, where GPUs come from, every smart contract, the backend, the AI parts, the web app, money flows, security, what is built, what is not, and how to take it to mainnet. Written from the code as of 2026-12-20 (git `main`). Marketing videos are handled separately by the founder and are not covered here.

Related docs:
- [CC_TOKEN.md](CC_TOKEN.md): the CC token in one page.
- [DEPLOY_CLOUDFLARE.md](DEPLOY_CLOUDFLARE.md): hosting.
- [HANDOVER.md](HANDOVER.md).
- [README.md](../README.md): run commands.
- [COMPUTE_CREDIT_PLATFORM_SPEC.md](../COMPUTE_CREDIT_PLATFORM_SPEC.md): the original product spec.

---

## Contents

1. [What Unitary is](#1-what-unitary-is)
2. [The CC token (what it does on mainnet)](#2-the-cc-token-what-it-does-on-mainnet)
3. [Everything a user can do](#3-everything-a-user-can-do)
4. [Where GPUs come from](#4-where-gpus-come-from)
5. [AI compute: GPUs, agents and LLM keys](#5-ai-compute-gpus-agents-and-llm-keys)
6. [Smart contracts, one by one](#6-smart-contracts-one-by-one)
7. [Backend, part by part](#7-backend-part-by-part)
8. [Web app](#8-web-app)
9. [SDK and node agent](#9-sdk-and-node-agent)
10. [Money flows](#10-money-flows)
11. [Economics and numbers](#11-economics-and-numbers)
12. [Security model](#12-security-model)
13. [Networks, addresses and environments](#13-networks-addresses-and-environments)
14. [Hosting](#14-hosting)
15. [Status: built, tested, not built](#15-status-built-tested-not-built)
16. [Road to mainnet, step by step](#16-road-to-mainnet-step-by-step)
17. [Run and test](#17-run-and-test)
18. [Glossary](#18-glossary)

---

## 1. What Unitary is

Unitary is **one universal credit for AI compute**, on **Robinhood Chain**.

- The credit is **CC** (Compute Credit). **1 CC = $0.01**, a fixed price.
- **Buy CC** with USDG (a dollar stablecoin), ETH, or Robinhood stock tokens: TSLA, AMZN, MSFT, NVDA, ANT (Anthropic), GOOGL, META, INTC.
- **Spend CC per minute** on:
  - GPU machines from real cloud providers 
  - GPU machines listed by community owners
  - 24/7 AI agent hosting
- **Earn**: GPU owners list their machines and earn CC (+10% bonus) or USDG.
- **Bonus**: connecting an LLM API key (OpenAI, Anthropic, etc.) gives one-time bonus credits.
- **Transferable**: CC is a normal token. Send it to any wallet (a teammate, an AI agent's wallet) and that wallet can rent compute with it.
- **Onchain and verifiable**: payments, rentals, usage and refunds are all onchain, and every job ends with a public receipt.

Why it is different: one prepaid credit that works across providers, can be bought with stock tokens in one click, has per-minute billing with automatic refunds, and is usable by AI agents through an SDK.

---

## 2. The CC token (what it does on mainnet)

| Property | Value |
|---|---|
| Standard | ERC-20 (OpenZeppelin), with burn and EIP-2612 `permit` (gasless approvals by signature) |
| Name / symbol | Unitary Compute Credit / CC |
| Decimals | 18 |
| Price | Fixed 1 CC = 0.01 USDG (`PricingConfig.usdgPerCredit = 10_000` in 6-decimal USDG units) |
| Transferable | Yes, freely |
| Redeemable for USDG by renters | **No**. One-way: CC is prepaid compute, not a stablecoin. Only suppliers cash out to USDG, via `PayoutVault`. |
| Who can mint | Only contracts with `MINTER_ROLE`: `CreditVault` (when USDG is paid into the treasury) and `PayoutVault` (supplier payouts taken as CC). No person or backend wallet. |
| How it is destroyed | `JobEscrow` burns the CC for minutes actually used. |
| Chain | Robinhood Chain mainnet (4663) at launch. Testnet (46630) has its own valueless CC. |

**What CC does on mainnet:**
1. **It pays for every GPU.** Cloud and community machines are all priced in CC per minute.
2. **It pays for 24/7 AI agents.** Same per-minute billing, with auto-renew.
3. **It moves value between people and agents.** Gift it, fund a team, or fund an AI agent's own wallet so it can rent compute by itself through the SDK.
4. **It pays suppliers.** Community GPU owners can take earnings as CC with +10%.
5. **Every use is accountable.** Locked in escrow, burned per minute, the rest refunded, and a public `JobReceipt` for each job.

**Bonus credits are not CC.** Bonus credits (from the LLM key bonus) live in `BonusLedger`:
- Not transferable.
- Spendable only on compute.
- Always used before CC.

**Testnet vs mainnet CC:**
- The testnet CC (`0x24faa1b7253e292b7fb0e118f869c70e5c2f148e`) has no value.
- At launch, the same contracts are deployed fresh on mainnet, and that deploy creates the real CC.
- Nothing migrates from testnet.

**Platform token (v2, not built):** the spec plans a separate platform token later (payment discount, bonuses). CC stays the fixed-price compute credit.

---

## 3. Everything a user can do

| # | Feature | What the user does | What happens |
|---|---|---|---|
| 1 | Sign in | Connect MetaMask and sign one message | Free, no gas, no email. The app adds Robinhood Chain to MetaMask automatically. |
| 2 | Buy with USDG | Enter an amount, approve, confirm | `CreditVault` takes USDG into the treasury and mints CC 1:100 (1 USDG = 100 CC). Minimum $1. |
| 3 | Buy with ETH or a stock token | Pick a token and amount, then **Review** | Shows the locked price per token, the credits, the guaranteed minimum (0.5% slippage), the price impact, what the credits buy in GPU hours or days, and a 2-minute countdown. Then **Approve & deposit**: one transaction swaps the token to USDG on Uniswap and mints CC. Credits equal the USDG really received, never below the minimum. If the price runs or time is up, the tx reverts and the user keeps the token. |
| 4 | Send CC | Enter an address and amount | Plain token transfer. |
| 5 | Rent a GPU | Pick a GPU, minutes, and optionally an image, SSH key, ports | Credits are locked; the machine starts; the app shows SSH and Jupyter links. Per-minute billing, settled onchain every 15 minutes, unused minutes refunded on stop. |
| 6 | Run an AI agent 24/7 | Same flow, kind "AI agent 24/7", own Docker image optional | The container runs nonstop with the user's LLM key injected. Auto-renew and low-balance alerts keep it alive. |
| 7 | Stop, top up, auto-renew | Buttons in My GPUs and My jobs | Stop gives back the unused minutes. Top-up adds minutes. Auto-renew adds 1440 minutes when credits run low. |
| 8 | Get money back even if Unitary disappears | `requestClose`, then after 30 min `forceClose` (via the SDK or directly on the contract) | Works even when contracts are paused. The user gets everything not yet settled. |
| 9 | Connect an LLM key | Paste the key in the API keys tab | Validated live, encrypted, never shown again. The first valid key earns 500 bonus credits. On testnet this waits for a $10 purchase. |
| 10 | List a GPU and earn | Earn tab: register the node, copy the docker command, run it on the GPU box | The machine is benchmarked, listed, rented by others, and spot-checked. Earnings go to `PayoutVault`. |
| 11 | Claim earnings | Earn tab | As CC instantly with +10%, or as USDG, also instantly (the USDG hold is set to zero). |
| 12 | Notifications | In app | Job started, low balance, renewed, stopped, refunded, node paused. |
| 13 | Get test tokens (testnet) | Button in the deposit panel | 1000 USDG + 2 of each stock token, once a day. |
| 14 | Use it from code / AI agents | `@unitary/sdk` | Sign in, buy, send, rent, wait for access, top up, stop, force-close. |
| 15 | Use AI models with credits | AI models tab: lock a budget, then chat in the playground or call the API with a Unitary key | Any listed OpenAI, Claude, Gemini or Grok model, charged per token from the locked budget. Settled onchain every 15 minutes; closing the budget refunds the rest. |
| 16 | Agent automation | Automation tab: write one prompt; the agent names it, picks the schedule and runs it on its own | Each run is an agent with tools (public web pages, GPU prices, the owner's account, stop a machine if asked), paid per token from the AI budget. It cannot spend credits or sign. See `docs/AGENT_AUTOMATION.md`. |

---

## 4. Where GPUs come from

| Source | What it is | Code | Status |
|---|---|---|---|
| **Provider A** | GPU cloud. We rent pods through their API on our company account, which has a prepaid balance. Secure Cloud, on-demand (not spot). | `backend/src/providers/` | **Verified live on 2026-12-21** (real rental through the backend: SSH, stop, refund) |
| **Provider B** | One API over many GPU clouds at the clouds' own price. On-demand only. | `backend/src/providers/` | **Verified live on 2026-12-21** (real rental through the backend: SSH, stop, refund) |
| **Community** | GPU owners running the Unitary node agent | `backend/src/providers/community.ts`, `node-agent/` | Working end to end on a local chain; the agent is dry-run only so far |
| **mock** | Fake provider for tests | `backend/src/providers/mock.ts` | Used on testnet now |

Every provider implements the same interface (`backend/src/providers/types.ts`): `listOffers`, `create`, `status`, `stop`, and optionally `findByName` and `balanceUsd`. Adding another cloud later means adding one file.

**From provider price to a listing users can rent:**
1. Every hour (`LISTING_SYNC_INTERVAL_MS`), `services/listings.ts` asks each enabled provider for offers.
   - Since 2026-12-22 RunPod and Shadeform list small machines only: offers with more GPU memory than
     `PROVIDER_MAX_VRAM_GB` (default 24, so no 48 GB or larger) are dropped, and ones listed earlier become
     unavailable at the next sync. 0 lifts the limit. Community GPUs are not affected.
2. The price is provider USD/hour × (1 + 20% margin), converted to **CC per minute**. Example: H100 at $2.50/h becomes $3.00/h = 300 CC/h = 5 CC/min.
3. The rate-setter wallet writes it onchain in `PricingConfig.setListing`, only when the price moved more than 3%. Open jobs keep the price they started with.
4. Community GPUs use a fixed table in `listings.ts`, also + margin:

   | GPU | USD/h |
   |---|---|
   | H100 | 2.00 |
   | A100 | 1.20 |
   | L40S | 0.75 |
   | 5090 | 0.60 |
   | 4090 | 0.40 |
   | 4080 | 0.30 |
   | 3090 | 0.22 |

**How a machine is started:**
- The orchestrator calls the provider with the user's image, their SSH key and ports.
- Default GPU image: PyTorch + Jupyter. Ports `22/tcp` and `8888/http`.
- Agent: `python:3.12-slim` on port `8080/http`.
- It waits until the provider reports the machine running, then shows the access info.
- If it can't start after 3 attempts or 15 minutes, it cancels and refunds everything onchain.
- Every machine gets a unique name (`unitary-<chain id>-<escrow prefix>-job-<id>`). Before starting one, and before cancelling after a failed start, the orchestrator looks that name up at the provider. So a machine whose create answer was lost is taken over or deleted, never left running and billing.
- `REAL_PROVIDER_WALLETS` (optional) limits paid-provider rentals to a list of wallets. **Set it on any public testnet backend:** test tokens are free there, so otherwise anyone could rent real GPUs for nothing. Leave it empty on mainnet.

Accounts, API keys and paying providers: see the provider guide, kept outside the repo.

---

## 5. AI compute: GPUs, agents and LLM keys

**GPU machines (training, inference, notebooks):**
- A full machine with SSH and Jupyter.
- Users bring any Docker image or use the default PyTorch image.

**24/7 AI agents:**
- A container that runs nonstop on rented compute.
- The user's own LLM key is injected as an env var:

  | Provider | Env var |
  |---|---|
  | OpenAI | `OPENAI_API_KEY` |
  | Anthropic | `ANTHROPIC_API_KEY` |
  | OpenRouter | `OPENROUTER_API_KEY` |
  | Google Gemini | `GEMINI_API_KEY` |
  | Groq | `GROQ_API_KEY` |

- Auto-renew and low-balance alerts (warning at 120 minutes left) keep it running.

**LLM keys (BYOK, "bring your own key")** (`backend/src/services/byok.ts`):
1. **Validation** is free: it calls each provider's model-list endpoint, no paid inference.
2. **Storage:** encrypted with AES-256-GCM (`KEY_ENCRYPTION_KEY`). The API only ever returns the last 4 characters.
3. **Use:** the key is decrypted only into that user's own containers.
4. **Fingerprint:** an HMAC (`KEY_HASH_PEPPER`), so the same key can't claim the bonus on many wallets.
5. **Re-validation:** keys are re-checked hourly. Revoked keys are marked.
6. **Bonus:** 500 bonus credits for the first valid key per wallet (`API_KEY_BONUS_CC`), granted onchain by the bonus-granter wallet. Optionally it waits for a first purchase (`BONUS_REQUIRES_PURCHASE_USD`).

**AI agents as customers:** with the SDK, an agent with its own wallet and CC can rent GPUs for itself, wait until they run, and stop them, with no human in the loop.

**AI models paid with credits** (`backend/src/services/ai.ts`, `backend/src/providers/ai.ts`, web `AiModels.tsx`):
1. **Supply:** one OpenAI-compatible AI gateway account with a prepaid USD balance (`AI_GATEWAY_API_KEY`). The feature is off while the key is empty. The model list is fixed in `ai.ts` (10 OpenAI, 10 Claude, 10 Gemini, 7 Grok); names, limits and prices are read from the gateway catalog every hour. A model without a price is not offered.
2. **Price:** gateway cost + `MARGIN_BPS` (20%), shown in CC per 1M tokens.
3. **Budget:** the user opens a job on the "AI models" listing in `JobEscrow`, priced at 1 CC per unit, so the "minutes" of that job are CC of budget (up to 43,200 per lock). No contract change. Bonus credits are locked first, as for GPUs.
4. **Requests:** `POST /v1/ai/chat/completions` (OpenAI format, streaming supported), with a Unitary API key (`uni_...`, made in the app's API keys tab; older `uk_...` keys keep working, hashed at rest, shown once) or the wallet session. Before each request the worst case (estimated input + output-token limit) is reserved against the budget, so parallel requests can never spend more than was locked. A request the budget cannot cover is refused with 402.
5. **Charging:** from the token usage in the answer; when the gateway's own cost record is available, the charge is corrected to exactly that cost + margin. Tracked offchain in micro-CC (`ai_budgets`, `ai_usage`).
6. **Settlement:** the meter loop rounds usage up to whole CC and the settler burns it with `settle` on the GPU schedule. Stop calls `closeJob`: the rest is refunded and a `JobReceipt` is emitted. Force-close works as for any job.
7. **Guards:** `AI_ALLOWED_WALLETS` (required where the faucet is on, because test tokens are free); the gateway balance is in the provider funding monitor and admin overview as provider `ai`.
8. **Open before mainnet:** confirm the gateway's terms allow reselling access; decide whether bonus credits may pay for AI models (today they can).

---

## 6. Smart contracts, one by one

Solidity 0.8.28, OpenZeppelin 5, in `contracts/contracts/`. Access control is role-based, and most contracts can be paused by a `PAUSER_ROLE`.

### ComputeCredit (CC)
- **What:** the CC token. ERC-20 with burn and `permit`.
- **Functions:** `mint(to, amount)`, `MINTER_ROLE` only.
- **Minters:** `CreditVault`, `PayoutVault`.
- **Burns:** `JobEscrow` burns the CC for minutes used.

### PricingConfig
- **What:** every price and economic setting in one place.
- **Settings:**
  - `usdgPerCredit` = 10,000, which makes 1 CC = $0.01
  - `supplierShareBps` = 8,000: suppliers get 80% of a community job's cost
  - `ccPayoutBonusBps` = 1,000: +10% when claiming as CC
  - `usdgHoldPeriod` = 0 on mainnet (no hold; the contract's default for a fresh deploy is still 7 days)
- **Functions:**
  - `setListing(listingId, ccPerMinute, nodeId, active)`, `RATE_SETTER_ROLE` only.
  - `setEconomics(...)`, admin only.
  - `creditsForUsdg`, `usdgForCredits`.

### CreditVault
- **What:** sells CC for USDG at the fixed price. USDG goes straight to the treasury.
- **Functions:**
  - `buyWithUSDG(amount)`
  - `buyFor(recipient, amount)`: buy for someone else, e.g. gifts, teams, agent wallets.
  - `buyForWithAsset(...)`: used by PaymentRouter, so the event records the real asset paid.
  - `quote(amount)`
- **Settings:** `minPurchase` = $1. Admin can `setTreasury`, `setMinPurchase`. Pausable.
- **Note:** one-way. Renters cannot redeem CC back to USDG.

### PaymentRouter
- **What:** pay with ETH or an allowlisted token. Swap to USDG through an allowlisted DEX (Uniswap SwapRouter02 on mainnet) and mint CC, all in one transaction.
- **Functions:**
  - `buyWithToken(token, amountIn, minUsdgOut, target, swapData, recipient, deadline)`
  - `buyWithETH(minUsdgOut, target, swapData, recipient, deadline)` (payable)
- **Rules:**
  - Allowlists: `allowedToken` (ETH is `address(0)`), `allowedSwapTarget`, both set by admin.
  - It reverts if USDG out < `minUsdgOut` (Slippage) or after `deadline` (QuoteExpired).
  - Unused input is returned to the payer, and the platform never keeps the token.
  - It only accepts ETH from swap targets (for refunds).
- **Backend side:** `services/payments.ts` quotes Uniswap QuoterV2 on the 0.05%, 0.3% and 1% pools, picks the best, and builds the swap calldata with the PaymentRouter as recipient.

### JobEscrow
- **What:** the rental engine. It locks credits for a job, settles usage per minute (bonus first, then CC), burns what was used, refunds the rest and emits a public receipt.
- **User functions:**
  - `openJob(listingId, maxMinutes, specRef)`: max 43,200 minutes (30 days) per lock.
  - `topUp(jobId, mins)`: the settler can call it for auto-renew, using the user's existing allowance.
  - `requestClose(jobId)`, then `forceClose(jobId)` after `closeTimeout` (30 min). Works even when paused.
- **Settler functions:**
  - `settle(jobId, minutesTotal)` (every 15 min)
  - `closeJob(jobId, finalMinutes)`
  - `cancelJob(jobId)`: full refund when a machine never starts.
- **Events:** `JobOpened`, `JobToppedUp`, `JobSettled`, `CloseRequested`, `JobReceipt` (the public receipt), `JobCancelled`.
- **Community jobs:** the supplier's 80% share is accrued to `PayoutVault`.

### BonusLedger
- **What:** non-transferable bonus credits (API-key bonus now, promos and referrals later). Spendable only on compute through JobEscrow, and used first.
- **Functions:**
  - `grant(user, amount, reason, ref)`: `GRANTER_ROLE`, limited by `dailyGrantCap` per UTC day (default 200,000) so a leaked hot key can't print unlimited bonus.
  - `lock`, `unlock`, `consumeLocked`: escrow only.

### SupplierRegistry
- **What:** community GPU nodes.
- **Functions:**
  - `registerNode(specHash)`: anyone.
  - `setPausedByOwner`: the node owner.
  - `setStatus`, `setReputation`: oracle only.
- **Flow:** the backend's oracle wallet activates a node after its benchmark passes, and pauses or bans it after failed spot checks.

### PayoutVault
- **What:** supplier earnings.
- **Functions:**
  - `accrue(...)`: escrow only.
  - `claimCC()`: instant, +10% minted as CC.
  - `claimUSDG(maxItems)`: earnings older than the hold (zero on mainnet, so all of them), paid from this contract's USDG, which the treasury must fund.
  - `maturedOf`.
  - Admin `withdrawUSDG`.

### Accepted community GPUs
- The list is `COMMUNITY_GPUS` in `backend/src/services/listings.ts` (name, match, price, expected benchmark score). The app reads it from `/v1/config`, so "Check my GPU" and the model list follow it.
- **GTX 1050 Ti 4GB** was added on 2026-12-21 at the founder's request, at $0.02/h. Its benchmark score is not known, so it has its own wide pass range (`tflopsRange`); tighten it once a real node has reported. The agent benchmark (v0.1.1) now uses smaller matrices on cards under 6 GB and stops after 60 seconds, so slow cards finish.

### UntrPayout (deployed on mainnet 2026-12-21 at `0x0496c5f6eeae21a87f49d68678b27f18a71daf55`, verified on Sourcify, **holds no UNTR yet**)
- **What:** supplier earnings paid in UNTR. `PayoutVault` is fixed and only pays CC or USDG, so UNTR is a second step: the supplier claims USDG, hands it to `UntrPayout.convert(...)` and receives UNTR from this contract's own balance. The USDG goes to the treasury. It mints nothing.
- **Price:** a quote signed by the backend (`backend/src/services/untr-payout.ts`): the lower of what the USDG buys from the UNTR pool right now and its value at the 30-minute median price, minus the haircut. Same signer key as `UntrVault` (`UNTR_QUOTE_SIGNER_PRIVATE_KEY`).
- **Onchain bounds:** a price floor (most UNTR one USDG may buy), a cap per payout, a cap per day, and its own UNTR balance. Admin: `setLimits`, `setTreasury`, `withdraw`, pause.
- **Who can use it:** the backend only signs for USDG a wallet really claimed from `PayoutVault` (`supplier_earnings`), minus what it already converted (`untr_payouts`).
- **Launch limits:** price floor $0.000006 per UNTR (about half the market price on the day), $1 to $100 per payout, $500 per day. Admin and treasury are the `0x0791…6749` wallet; the deployer holds no role.
- **To switch it on:** send UNTR to the contract from any wallet. While it holds none, the Earn tab shows the UNTR choice as "Opening soon"; once funded it opens by itself. Unused UNTR comes back with `withdraw` (admin). Rehearsal: `backend/scripts/untr-payout-fork-check.ts` (7 steps on a mainnet fork).

### Mocks (testnet and local only), `contracts/contracts/mocks/`
- `MockToken`: mock USDG and the 8 mock stocks.
- `MockWETH`.
- `MockUniswapV3`: same `exactInputSingle` and `quoteExactInputSingle` interface as the real Uniswap, with prices set by the rate setter and mirrored from mainnet.

### Roles after deploy

| Role | Held by | Can do |
|---|---|---|
| `DEFAULT_ADMIN_ROLE` (all contracts) | Deployer, then **multisig** after `handover.ts` | Grant or revoke roles (including minter), economics, treasury, allowlists, timeouts |
| `PAUSER_ROLE` | Admin / multisig | Pause buying, rentals, payouts. User exits still work. |
| `MINTER_ROLE` on CC | CreditVault, PayoutVault | Mint CC |
| `SETTLER_ROLE` on JobEscrow | Settler hot wallet | Settle, close, cancel, top up for auto-renew |
| `GRANTER_ROLE` on BonusLedger | Bonus-granter hot wallet | Grant bonus within the daily cap |
| `ORACLE_ROLE` on SupplierRegistry | Oracle hot wallet | Activate, pause, ban nodes; set reputation |
| `RATE_SETTER_ROLE` on PricingConfig | Rate-setter hot wallet | Set listing prices (and testnet mock prices) |
| `ESCROW_ROLE` on BonusLedger and PayoutVault | JobEscrow | Lock and consume bonus; accrue supplier earnings |

**Scripts** (`contracts/scripts/`):
- `deploy.ts` + `deploy-lib.ts`: deploy everything and wire the roles. Testnet adds the mocks. Mainnet uses the real addresses and needs `CONFIRM_MAINNET=yes`.
- `payment-assets.ts`: mainnet USDG, the 8 stock tokens, WETH and the Uniswap addresses, all verified onchain.
- `handover.ts`: move admin to the multisig and remove the deployer.
- `export-abi.ts` (`npm run abi`).

**Tests:** `contracts/test/unitary.test.ts`, 16 tests (buying, stock and ETH deposits at the reviewed price, slippage and expiry reverts, allowlists, escrow, refunds, force-close, bonus, payouts).

---

## 7. Backend, part by part

Node 24 + TypeScript (runs .ts directly, no build), Fastify 5, zod 4, viem. Postgres in production, embedded PGlite locally. Folder: `backend/src/`.

**Startup** (`app.ts`):
1. Start the HTTP server.
2. Catch up with the chain.
3. Start the background loops.

`WORKERS=0` runs the API only, if you ever want extra API replicas. **Never run two instances with workers on**: they would double-settle.

**Background loops:**

| Loop | Every | Does |
|---|---|---|
| indexer (`services/indexer.ts`) | 2 s | Reads contract events into the DB: purchases, jobs, settlements, receipts, nodes, payouts. |
| orchestrator (`services/jobs.ts`) | 3 s | Starts machines for new jobs, finalizes stops, cancels failed starts. |
| ai-models (`services/ai.ts`) | 1 h, only with `AI_GATEWAY_API_KEY` | Reads model prices from the AI gateway and applies the margin. |
| meter (`services/jobs.ts`) | 15 s | Counts used minutes (for AI budgets: CC used), settles onchain every 15 min, auto-renews, sends low-balance alerts, stops jobs whose credits are used up. |
| listings (`services/listings.ts`) | 1 h | Provider prices to onchain listings. |
| nodes (`services/nodes.ts`) | 1 min | Marks nodes offline after 3 min without a heartbeat; schedules spot checks every 6 h; pauses a node after 3 failed checks. |
| bonus-retry (`services/bonus.ts`) | 5 min | Retries failed bonus grants. |
| key-revalidate (`services/byok.ts`) | 1 h | Re-checks LLM keys. |
| provider-funding (`services/treasury.ts`) | 10 min | Provider balance vs burn, with alerts to `ALERT_WEBHOOK_URL`. |
| price-mirror (`services/payments.ts`) | 5 min, testnet only | Copies mainnet Uniswap prices into the testnet mock DEX. |

**API** (`api/server.ts`):
- **Public:**
  - `GET /health`
  - `GET /v1/config`: chain, contracts, explorer, faucet on/off.
  - `GET /v1/listings`
  - `POST /v1/quote`: price for a rental.
  - `GET /v1/stats`
  - `GET /v1/receipts`
  - `GET /v1/rentals` (who is renting now, and recent rentals; shown on the landing page)
  - `GET /v1/payments/assets?wallet=`: accepted tokens and balances.
  - `POST /v1/payments/quote`: the Review quote with transaction data.
- **Sign-in:** `POST /v1/auth/nonce`, `POST /v1/auth/verify`. Wallet signature, single-use nonce, rate-limited per IP.
- **Signed-in user:**
  - `GET /v1/me`, `GET /v1/notifications`
  - `POST /v1/specs`: register what to run.
  - `GET /v1/jobs`, `GET /v1/jobs/:id`, `GET /v1/jobs/:id/access`
  - `POST /v1/jobs/:id/stop`, `POST /v1/jobs/:id/auto-renew`
  - `POST /v1/faucet`
  - `GET|POST /v1/keys`, `DELETE /v1/keys/:id`
  - `POST /v1/nodes/enroll`, `GET /v1/nodes`
- **Node agent** (node token): `POST /v1/node/heartbeat`, `POST /v1/node/benchmark`, `GET /v1/node/assignments`, `POST /v1/node/assignments/:id`.
- **Admin** (`x-admin-token`): `POST /v1/admin/listings/sync`, `GET /v1/admin/overview` (stuck jobs, hot-wallet gas, provider balances and runway, treasury USDG).

**Community node checks:**
- Benchmark TFLOPS must be within 0.5–1.6× of the expected value for the GPU family:

  | GPU | Expected TFLOPS |
  |---|---|
  | H100 | 600 |
  | A100 | 250 |
  | L40S | 300 |
  | 5090 | 200 |
  | 4090 | 150 |
  | 4080 | 95 |
  | 3090 | 70 |

- On the first pass the node is activated with reputation 6000/10000.
- Each later spot check gives +250 on a pass and −1500 on a fail. After 3 failures in a row the node is paused and the owner is notified.

**Config:** every setting is in `backend/.env.example`, with testnet and mainnet templates next to it. `backend/src/config.ts` validates them at start.

**Database:**
- Schema in `backend/src/schema.sql`, created automatically on start.
- Tables include jobs, job_specs, nodes, notifications, keys, bonuses and indexer state.

---

## 8. Web app

Next.js 16, Tailwind 4, Motion, viem (no wagmi). Folder: `web/`.

**Landing page (`/`):**
- Sections in `src/components/sections/`: Navbar, Hero, Product, Pricing, Earn, Developers, Closing.
- Glass-style UI pieces in `src/components/ui/`.
- **To be restyled** from the founder's reference site (copy style only).

**The app (`/app`)** (`src/components/app/UnitaryApp.tsx`):

| Tab | Contents |
|---|---|
| Credits | Balances, the deposit panel (`Deposit.tsx`: token grid with balances, amount + MAX, Review modal with countdown, faucet button), send CC; **Credit history** (`CreditHistory.tsx`, `GET /v1/credits/history`, `backend/src/services/ledger.ts`): every credit added, locked, refunded, sent or received for the wallet, with totals, filters and a link to each transaction. Built from CC Transfer events and bonus grants by its own indexer (`credit_ledger` table, cursor `ledger.cursor`), so it backfills from the deployment block |
| Rent | GPU machine or AI agent 24/7, listing, minutes, image, SSH key, LLM key, auto-renew |
| AI models | Shown when the backend has AI models on (`AiModels.tsx`): lock or top up a budget, close and refund, API keys, playground with streaming, model prices, recent usage |
| My GPUs | `MyGpus.tsx`: every machine the wallet is renting now (status, price, time used and left, spent so far, Connect, Stop, auto-renew switch) and the machines it rented before with their receipts |
| My jobs | All jobs including AI budgets: status, access (SSH/Jupyter), stop, history |
| API keys | Connect, list and delete LLM keys; bonus status |
| Earn | Earnings with three payout choices (CC +10%, USDG, UNTR once `UntrPayout` is deployed); "Check my GPU" reads the GPU of the computer in the browser (`web/src/lib/gpu-detect.ts`), matches it to an accepted family, shows what it would earn and offers "List this GPU"; manual model list; enroll command; nodes |

All chain and API logic is in `src/lib/unitary.ts`: connect, switch or add the chain, sign-in, send transactions, allowances, balances, friendly errors.

Config: `NEXT_PUBLIC_API_URL` (`web/.env.local` locally; `web/.env.production` for deploys).

---

## 9. SDK and node agent

**SDK `@unitary/sdk`** (`sdk/src/index.ts`):
- `signIn`, `buyCredits`, `sendCredits`
- `rent`, `waitUntilRunning` (returns access info), `topUp`
- `requestCloseOnchain` / `forceCloseOnchain` (trustless exit)

The e2e test uses it. It is not published to npm yet.

**Node agent** (`node-agent/`) runs on a supplier's GPU machine in Docker:
- Settings:
  - `UNITARY_API`
  - `NODE_TOKEN` (from the Earn tab)
  - `PUBLIC_HOST`
  - `DOCKER_RUNTIME` (e.g. nvidia)
  - `BENCH_IMAGE`
  - `DRY_RUN=1` for testing without a GPU
- Loop: detect the GPU, run the benchmark, send a heartbeat every 30 s, poll for assignments every 5 s, start and stop job containers, and report results.
- Status: works in dry-run; **not yet run on a real GPU**.

---

## 10. Money flows

```
BUYING
  User USDG ───────────────► CreditVault ──► USDG to TREASURY (multisig) ──► CC minted to user
  User ETH / stock token ──► PaymentRouter ──► Uniswap swap ──► USDG ──► CreditVault ──► CC minted
                                               (same transaction; token never held by Unitary)

SPENDING
  User CC (+ bonus) ──► JobEscrow (locked) ──► per minute: bonus first, then CC burned
                                         └──► on stop: unused refunded to user, JobReceipt event

PAYING GPU PROVIDERS (off-chain)
  Treasury USDG ──► off-ramp to USD ──► top up the providers' prepaid balances
  Provider bills that balance per second while the machine runs

PAYING COMMUNITY SUPPLIERS (onchain)
  JobEscrow ──► 80% of the job cost accrued in PayoutVault
  Supplier ──► claimCC (instant, +10% minted)  or  claimUSDG (instant while the hold is zero, from PayoutVault's USDG, funded by treasury)
```

**Treasury rules of thumb** (from the spec):
- Keep at least 30 days of projected provider spend.
- Keep about 1 week of usage on each provider, with auto top-up.
- Reconcile daily: CC outstanding vs treasury USDG vs provider balances.

---

## 11. Economics and numbers

| Item | Value | Where |
|---|---|---|
| CC price | $0.01 fixed | `PricingConfig.usdgPerCredit` |
| Margin on provider GPUs | 20% | `MARGIN_BPS=2000` |
| Price update threshold | 3% | `RATE_CHANGE_THRESHOLD_BPS` |
| Minimum deposit | $1 on testnet, $2 on mainnet (`MIN_PURCHASE_USDG` at deploy) | `CreditVault.minPurchase` |
| Deposit slippage | 0.5% | `DEPOSIT_SLIPPAGE_BPS=50` |
| Quote validity | 120 s | `QUOTE_TTL_SEC` |
| Settlement | every 15 min | `SETTLE_EVERY_MINUTES` |
| Max minutes per lock | 43,200 (30 days) | `JobEscrow.maxMinutesPerLock` |
| User force-close wait | 30 min | `JobEscrow.closeTimeout` |
| LLM key bonus | 500 bonus credits ($5) | `API_KEY_BONUS_CC` |
| Bonus daily cap | 200,000 | `BonusLedger.dailyGrantCap` |
| Supplier share | 80% of job cost | `supplierShareBps` |
| Supplier CC payout bonus | +10% | `ccPayoutBonusBps` |
| Supplier USDG hold | none (0) | `usdgHoldPeriod` |
| Auto-renew block | 1440 min | `RENEW_BLOCK_MINUTES` |
| Low-balance alert | GPU 10 min, agent 120 min | `LOW_BALANCE_*` |
| Provider runway alerts | 72 h warning, 12 h critical | `PROVIDER_*_HOURS` |

Example GPU prices at a 20% margin:

| GPU | Provider cost | Our price | Per minute |
|---|---|---|---|
| RTX 4090 | $0.40/h | 48 CC/h | 0.8 CC/min |
| A100 80GB | $1.40/h | 168 CC/h | 2.8 CC/min |
| H100 80GB | $2.50/h | 300 CC/h | 5 CC/min |

---

## 12. Security model

**User funds:**
- Credits sit in the user's wallet or in `JobEscrow`.
- Users can always exit with `requestClose` + `forceClose`, even if the backend dies or the contracts are paused.
- Stock-token deposits are atomic, with a minimum and a deadline.

**Hot wallets:**
- Four backend keys, each with one narrow role.
- None can mint CC or move user funds.
- Bonus grants are capped per day onchain.
- Keep only gas money in them.

**Admin:**
- After `handover.ts`, a multisig holds admin and pause, and the deployer is removed.
- The admin can grant roles (including minter), so the multisig is critical.

**LLM keys:** encrypted at rest, never returned, used only in the owner's containers, fingerprinted against bonus abuse.

**Before real money:**
- External contract audit.
- Deposit caps at launch.
- Multisig treasury.
- Separate mainnet keys made on hardware wallets / KMS.

**Ops rules:**
- Never commit secrets; `.env*` files are gitignored.
- Never paste keys in chat.
- Never put personal SSH keys on the company provider accounts: one provider injects them into every pod.

**The shared project zip includes testnet secrets** (`backend/.env.testnet`, `contracts/.env.testnet`):
- Testnet only and low value, but never post the zip publicly.
- Regenerate with `node backend/scripts/testnet-setup.ts` if needed.

---

## 13. Networks, addresses and environments

| | Testnet (live) | Mainnet (launch) |
|---|---|---|
| Chain id | 46630 | 4663 |
| RPC | https://rpc.testnet.chain.robinhood.com | https://rpc.mainnet.chain.robinhood.com |
| Explorer | https://explorer.testnet.chain.robinhood.com | https://robinhoodchain.blockscout.com |
| Faucet | https://faucet.testnet.chain.robinhood.com | none |
| USDG | Mock (our deploy) | `0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168` (6 decimals) |
| Stock tokens | 8 mocks, prices mirrored from mainnet | Real Robinhood tokens (18 decimals), addresses in `payment-assets.ts` |
| Uniswap | MockUniswapV3 | SwapRouter02 `0xcaf681a66d020601342297493863e78c959e5cb2`, QuoterV2 `0x33e885ed0ec9bf04ecfb19341582aadcb4c8a9e7` |
| Contracts | `contracts/deployments/robinhoodTestnet.json` | Created at launch: `robinhoodMainnet.json` |
| Backend env | `backend/.env.testnet` | `backend/.env.mainnet` (from the example) |

Mainnet stock tokens (from Robinhood's official registry; all have direct USDG pools on Uniswap v3):

| Token | Address |
|---|---|
| TSLA | `0x322F0929c4625eD5bAd873c95208D54E1c003b2d` |
| AMZN | `0x12f190a9F9d7D37a250758b26824B97CE941bF54` |
| MSFT | `0xe93237C50D904957Cf27E7B1133b510C669c2e74` |
| NVDA | `0xd0601CE157Db5bdC3162BbaC2a2C8aF5320D9EEC` |
| ANT | `0xbbB6c29bCc3a1028A2B54310DF73F4F7A3bcB373` |
| GOOGL | `0x2e0847E8910a9732eB3fb1bb4b70a580ADAD4FE3` |
| META | `0xc0D6457C16Cc70d6790Dd43521C899C87ce02f35` |
| INTC | `0xc72b96e0E48ecd4DC75E1e45396e26300BC39681` |

Testnet backend wallets:

| Role | Address |
|---|---|
| deployer/treasury | `0x6Ca0Cb305600A251A222b6AB82f93135254BD13C` |
| settler | `0x556F3669634DE2A0b5e45Cf16Ff2bF366b220BC7` |
| bonusGranter | `0x3cEf47e38b85784E2E49fbFA49037c917197882d` |
| oracle | `0xB6e27C138acdc981ff1ef2A38e65edFE77102293` |
| rateSetter | `0x9f22a02Fd46Fc2F39846c9C72DaB62DdF6efb049` |

---

## 14. Hosting

| Part | Where | How |
|---|---|---|
| Web | Cloudflare Workers (OpenNext) | `cd web && npm run deploy` (needs `NEXT_PUBLIC_API_URL` in `web/.env.production`) |
| Backend | Cloudflare Containers | `cd deploy/backend && npm run deploy`. A Worker forwards every request to one container. A 1-minute cron keeps it awake and restarts it if needed. Secrets are uploaded with `npm run secrets`, which never prints values. |
| Database | Neon Postgres | `DATABASE_URL` |
| Contracts | Robinhood Chain | Hardhat from a laptop |
| Alerts | Slack/Discord webhook | `ALERT_WEBHOOK_URL` |

Rough cost: Workers Paid $5/month + container ~$7–15/month + Neon free plan. Full steps: [DEPLOY_CLOUDFLARE.md](DEPLOY_CLOUDFLARE.md).

---

## 15. Status: built, tested, not built

**Built and tested:**
- All 8 contracts. 16 tests. Live on testnet.
- Backend: every loop and route above.
  - 17-step e2e test on a local chain (the two AI-models steps run against a fake gateway): listings, sign-in, BYOK bonus, USDG purchase, TSLA + ETH + all 7 other stocks at the exact reviewed credits, GPU rent, metering, settlement, stop/refund, failed-start cancel, out-of-credit stop, community node, transfer, SDK, admin guards.
  - 7-step smoke test on real testnet, with PGlite and with Postgres.
- Web app with every tab, driven in a browser.
- Testnet tooling: wallet setup, funding, mainnet price mirror, faucet, smoke test.
- Cloudflare deploy code: tested locally, not yet deployed.

**Verified live with real provider keys (2026-12-21, testnet):**
- Provider A: catalog, pod start in about 30 s, SSH as `root`, Jupyter URL, delete on stop, refund, the "no capacity" error, balance.
- Provider B: instance types, VM start in about 3 min, SSH as the provider's default user, delete on stop, refund, a failed launch at the underlying cloud (cancelled and fully refunded), balance.
- Provider balances in admin overview for both.

**Built but not verified live:**
- The node agent on a real GPU.
- The Cloudflare container keep-alive in production.

**In the spec but not built:**
- MCP server for AI agents (the SDK exists).
- First-purchase bonus and referral bonus (`BonusLedger` is ready for them).
- Platform token and its payment discount (`setTokenDiscount` is not in `PricingConfig` yet).
- Our own LLM inference gateway billed in CC (v1.5).
- A public stats dashboard page (the `/v1/stats` and `/v1/receipts` APIs exist).
- An agent template catalog (a `template` field is stored, but there's no catalog; users give an image).
- Daily treasury reconciliation report.
- Multichain (v2).

**Not done yet (operations):**
- Web restyle from the reference site.
- Cloudflare deploy.
- Audit.
- Multisig.
- Mainnet deploy.
- GitHub remote (the repo has local commits only).

---

## 16. Road to mainnet, step by step

1. **Web restyle and UI polish** (reference site from the founder; style only; dark, premium, soft blue; logo not final).
2. **Real providers on testnet: done** (2026-12-21). Accounts, keys and a real rental on each, with SSH, stop and refund checked. Still to do there: auto top-up on both accounts, and a balance above the $100 alert line before real users.
3. **Cloudflare deploy on testnet** ([DEPLOY_CLOUDFLARE.md](DEPLOY_CLOUDFLARE.md)). Tick the feature checklist and confirm the keep-alive in the logs. Before it is public, set `REAL_PROVIDER_WALLETS` or run it with `PROVIDERS=mock,community`. Never run the local backend and the hosted one against the same contracts at the same time.
4. **One real community GPU** with the node agent: list, rent, payout.
5. **Audit** the contracts. Decide deposit caps.
6. **Mainnet keys:** deployer + 4 hot wallets on hardware wallets / KMS. Treasury and admin multisig.
7. **Deploy mainnet:**
   - Fill `contracts/.env.mainnet` from the example.
   - Check it, then run `CONFIRM_MAINNET=yes npm run deploy:mainnet`.
   - Run `handover.ts` to the multisig.
8. **Backend on mainnet:**
   - Use `robinhoodMainnet.json`, `FAUCET_ENABLED=false` and no price mirror.
   - Use mainnet provider keys, a separate Neon database and a separate Worker name.
9. **Fund providers** from the treasury (off-ramp), and fund `PayoutVault` with USDG for supplier claims.
10. **Soft launch:** a small real deposit with a stock token, a short real rental, a refund; then open to users with caps.
11. Later: the SDK on npm, an MCP server, referrals, the platform token, multichain.

---

## 17. Run and test

Needs Node 24+. Run `npm install` at the repo root.

```bash
# Fully local
cd contracts && npx hardhat node                        # terminal 1
cd contracts && npm run deploy:local && npm run abi     # terminal 2
cd backend && npm run dev                               # terminal 3
cd web && npm run dev                                   # terminal 4 → http://localhost:3000/app

# Against live testnet
cd backend && npm run testnet                           # API + workers on testnet
cd web && npm run dev                                   # web/.env.local: NEXT_PUBLIC_API_URL=http://localhost:8787

# Checks
cd contracts && npx hardhat test                        # 16 tests
cd backend && npx tsc --noEmit
cd web && npx tsc --noEmit && npx eslint .
cd backend && npm run e2e                               # local chain must be running; 17 checks
cd backend && node --env-file=../contracts/.env.testnet scripts/testnet-smoke.ts   # real testnet; 7 checks
```

After a contract change, run `cd contracts && npm run abi`.

---

## 18. Glossary

| Term | Meaning |
|---|---|
| **CC** | Compute Credit, the Unitary token. 1 CC = $0.01. |
| **Bonus credits** | Non-transferable credits in `BonusLedger`, for compute only, used first. |
| **USDG** | A dollar stablecoin on Robinhood Chain (6 decimals); what the treasury holds. |
| **Stock tokens** | Robinhood's tokenized shares (TSLA, NVDA, ...), accepted as payment. |
| **Listing** | A rentable GPU type with a CC-per-minute price onchain. |
| **Job** | One rental (GPU or agent) in `JobEscrow`. |
| **Settle** | Burn the credits for minutes used so far. |
| **Receipt** | The `JobReceipt` event at the end of every job. |
| **BYOK** | Bring your own key: the user's own LLM API key. |
| **Node** | A community GPU machine running the node agent. |
| **Hot wallet** | A backend key with one narrow onchain role. |
| **Multisig** | A wallet needing several signers; holds admin and treasury. |
| **Provider** | A GPU source: a cloud provider, community, or mock. |
