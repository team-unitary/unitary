# Unitary: Tokenized Compute Credit Platform — Product & Technical Spec

> **Status:** Draft v0.1 · for internal team review
> **Name:** Unitary (this doc also calls it "the Platform"; the credit token is **CC**, short for Compute Credit)
> **Chain (v1):** Robinhood Chain only. Multichain comes in v2.
> **Date:** 2026-12-19

---

## Table of contents

1. [One-liner](#1-one-liner)
2. [Why now](#2-why-now)
3. [Competitive landscape & differentiation](#3-competitive-landscape--differentiation)
4. [v1 scope](#4-v1-scope)
5. [Core concepts](#5-core-concepts)
6. [User journeys](#6-user-journeys)
7. [Credit economics & pricing](#7-credit-economics--pricing)
8. [System architecture](#8-system-architecture)
9. [Smart contracts](#9-smart-contracts)
10. [Backend services](#10-backend-services)
11. [Metering & settlement](#11-metering--settlement)
12. [Community GPU supply (user-listed GPUs)](#12-community-gpu-supply-user-listed-gpus)
13. [LLM API key connect (BYOK + bonus)](#13-llm-api-key-connect-byok--bonus)
14. [AI agent hosting & agent API](#14-ai-agent-hosting--agent-api)
15. [Data model](#15-data-model)
16. [Security](#16-security)
17. [Legal & compliance notes](#17-legal--compliance-notes)
18. [Tech stack](#18-tech-stack)
19. [Roadmap & milestones](#19-roadmap--milestones)
20. [KPIs](#20-kpis)
21. [Risks](#21-risks)
22. [Open decisions](#22-open-decisions)

---

## 1. One-liner

**One universal, onchain Compute Credit for AI.** Users buy it with USDG or Robinhood stock tokens. They spend it on GPU rentals, 24/7 AI agent hosting and LLM calls. Anyone can list their own GPU and earn credits or USDG. Every rental leaves an onchain receipt, so the network's real work can be checked publicly.

## 2. Why now

- AI compute demand keeps outrunning supply, and GPU prices are fragmented across dozens of clouds.
- AI agents now need to **buy compute on their own**, which calls for wallet-native, programmatic payment.
- Robinhood Chain gives us a live L2 with USDG and 24/7-tradable stock tokens. Its user base already holds onchain assets and has no compute product built for them.
- Tokenized compute launches on Robinhood Chain are getting attention right now. The window for a better-designed product is open.

## 3. Competitive landscape & differentiation

### 3.1 Closest competitor: Hourglass (hourglassgpu.com)

Live on Robinhood Chain mainnet. What they do:

- **1 token = 1 GPU hour.** There is a separate ERC-20 per GPU type × expiry (30/90/180 days), e.g. `hH100-90`.
- Payment is **USDG only**. Hour tokens trade on their market, and expired tokens swap back to USDG at −5%.
- Price = market median × (1 + 5% markup + forward premium of 2/6/12%).
- GPUs come from one unnamed cloud provider. A second provider is still on the roadmap.
- Agent API (MCP server + JS SDK) is in beta, with sessions capped at 24h.
- They have a separate $HRGL token that cannot pay for hours. Staking is in development.
- Contracts are unaudited. There is no user GPU listing, no stock-token payment, no credit system and no API-key features.

### 3.2 Others

| Project | Model | Gap we exploit |
|---|---|---|
| io.net, Aethir | Decentralized GPU networks, own tokens | Complex UX, speculative token is the unit of payment |
| Akash | Decentralized cloud marketplace | Dev-heavy, not consumer-friendly |
| Render | GPU rendering network | Focused on rendering, not AI agents |
| Compute Labs, GAIB | GPUs as yield-bearing RWAs | Investment products, not usage products |

### 3.3 Our differentiation

| | Hourglass | **Us** |
|---|---|---|
| Unit | Many tokens (per GPU × expiry) | **One universal credit (CC)** for GPU, agents and LLM |
| Payment | USDG | USDG + **Robinhood stock tokens**, later our token at a discount |
| Supply | Single cloud provider | **Multiple providers + community GPUs** |
| Agents | Sessions up to 24h | **24/7 persistent agent hosting** |
| Onboarding | — | **Connect an LLM API key → bonus GPU credits** |
| Suppliers | — | **List your GPU, earn CC (+bonus) or USDG** |
| Transparency | Price posted onchain | **Onchain receipt per job + public "verified compute" dashboard** |

## 4. v1 scope

**In scope (v1):**
- Robinhood Chain only
- Buying CC with USDG, and with stock tokens through swap-at-checkout
- Transferable CC (ERC-20)
- GPU rental from third-party providers (RunPod primary, Shadeform backup)
- 24/7 AI agent hosting (templates + custom Docker image)
- LLM API key connect: validation, BYOK use in agents, one-time bonus credits
- Community GPU listing with node agent, payout in CC (+bonus) or USDG
- Agent API: MCP server + TypeScript SDK
- Public stats dashboard

**Out of scope (v1 → v2+):**
- Multichain
- Platform token launch (contracts are designed for it now, see §7.4)
- Compute futures / forward pricing
- Our own LLM inference gateway billed in CC (v1.5 candidate)

## 5. Core concepts

| Concept | Description |
|---|---|
| **CC (Compute Credit)** | ERC-20 on Robinhood Chain with a **fixed price of 1 CC = $0.01 USDG**. Transferable: whoever holds CC in a wallet can connect and spend it. Only minted on purchase or as supplier earnings. **Not redeemable back to USDG** by renters (one-way). |
| **Bonus Credit (BC)** | A non-transferable balance per wallet, from API-key bonuses, promos and referrals. It is spent **before** CC and can only pay for compute. |
| **Listing** | A rentable GPU offer, either from a provider (RunPod, …) or a community node. Has GPU type, VRAM, region, CC/hour rate and reliability tier. |
| **Job** | A single rental: a GPU session or an agent deployment. Has an onchain escrow, minute-level metering and an onchain receipt at the end. |
| **Receipt** | Onchain event with jobId, GPU type, minutes, CC burned and supplier. Feeds the public dashboard. |
| **Supplier** | A user who lists a GPU through the node agent. |
| **Platform token (later)** | Paying with it gives a discount plus bonus CC. Not needed for v1. |

## 6. User journeys

### 6.1 Buy credits with USDG
1. Connect wallet (Robinhood Chain).
2. Enter an amount, e.g. 50 USDG.
3. `approve(USDG)` → `CreditVault.buyWithUSDG(50e6)`.
4. Vault sends USDG to Treasury and mints 5,000 CC to the user.
5. The UI updates the balance from the `CreditsPurchased` event.

### 6.2 Buy credits with a stock token
1. The user picks a stock token (e.g. TSLA token) and an amount.
2. The UI shows a live quote: stock token → USDG through a DEX aggregator, with a slippage limit.
3. `PaymentRouter.buyWithToken(token, amountIn, minUSDGOut, swapData)` swaps and then calls the vault in one transaction.
4. CC is minted from the actual USDG received. **The Platform never holds stock tokens.**
5. Tokens go on an allowlist only once there is enough liquidity. If a swap fails or exceeds slippage, the whole transaction reverts.

### 6.3 Rent a GPU
1. Browse GPUs: type, VRAM, region, CC/hour, source (Provider or Community), reliability.
2. Choose a duration (e.g. 4h) or "run until stopped" (rolling escrow).
3. `JobEscrow.openJob(listingId, maxMinutes)` locks `rate × maxMinutes` from BC first, then CC.
4. The orchestrator sees `JobOpened`, provisions through the provider API and returns access (SSH / Jupyter / container URL) over the authenticated web session. Access details are **never posted onchain**.
5. Metering runs per minute, with periodic onchain settlement (§11).
6. When the user stops the job (or the escrow runs out), final settlement burns what was used, refunds the rest and emits a `JobReceipt`.
7. If provisioning fails, the job is cancelled with a full refund and nothing is burned.

### 6.4 Deploy an AI agent (24/7)
1. Pick a template (e.g. trading-research agent, Discord bot, browser agent, custom Docker image) and a size (CPU-only / small GPU / large GPU).
2. Optionally attach a connected LLM API key (BYOK, §13) and environment secrets.
3. Fund a **rolling escrow** (e.g. 24h ahead). Auto-renew pulls the next block from the wallet's CC allowance.
4. The agent runs continuously with logs, restart and stop controls in the dashboard.
5. Below 2h of runway: notify. At zero: auto-stop, keeping the persistent volume for 7 days.

### 6.5 Connect an LLM API key
See §13. In short: connect key → backend validates with a zero-cost call → one-time BC bonus → the key can be used by the user's own agents.

### 6.6 List your own GPU (supplier)
See §12. In short: install the node agent → auto benchmark → listed → jobs run in isolated containers → earnings accrue → claim as CC (+10% bonus) or USDG (after a hold period).

### 6.7 Transfer credits
A standard ERC-20 `transfer`. The receiving wallet connects and can spend the CC right away. Use cases: gifting, team budgets, funding agent wallets. BC cannot be transferred.

### 6.8 Agent buys compute itself (API)
An agent with its own wallet holding CC uses the MCP server or SDK: `quote → openJob → getAccess → stop`. Auth is a wallet signature (SIWE-style) and the Platform never holds the agent's key.

## 7. Credit economics & pricing

### 7.1 Price of CC
- **1 CC = 0.01 USDG**, fixed, set in `PricingConfig`.
- The fixed price keeps CC a prepaid-compute unit, not a speculative asset.

### 7.2 GPU rates
`rate_CC_per_hour = provider_cost_per_hour × (1 + margin) / 0.01`

- Default margin: **15–25%** on provider GPUs (to be tuned against Hourglass's ~7–17% all-in and our extra value).
- Community GPUs are priced **below** provider GPUs, since they are less reliable.
- Rates are refreshed from provider APIs (e.g. hourly) and change for **new** jobs only. An open job keeps its rate.

_Example only (real numbers come from provider quotes):_

| GPU | Provider cost/h | Margin | CC/h |
|---|---|---|---|
| RTX 4090 | $0.40 | 20% | 48 |
| A100 80GB | $1.40 | 20% | 168 |
| H100 80GB | $2.50 | 20% | 300 |

### 7.3 Bonuses
| Trigger | Bonus (BC) | Limits |
|---|---|---|
| Valid LLM API key connected | e.g. 500 BC ($5) | Once per wallet and once per key hash |
| First purchase | e.g. +10% | Once per wallet |
| Referral | e.g. 5% of referee's first purchase | Cap per referrer |
| Supplier takes payout in CC | +10% CC | — |

### 7.4 Platform token (designed now, launched later)
- `PaymentRouter` gets a token path: paying with the token gives a **discount** (e.g. 15%) plus **bonus BC**.
- Tier staking (lower margin, priority access) is a later design.
- v1 contracts include `PricingConfig.setTokenDiscount()` so no redeploy is needed.

### 7.5 Treasury flow
```
User USDG ──► Treasury (multisig)
                 ├──► Ops wallet ──► Provider prepaid balances (RunPod / Shadeform)  [off-ramp if needed]
                 ├──► PayoutVault (supplier USDG claims)
                 └──► Reserve / margin
```
- Keep a **reserve ratio** (e.g. ≥ 30 days of projected provider spend).
- Daily reconciliation: CC outstanding vs. USDG in treasury vs. provider balances.

## 8. System architecture

```mermaid
flowchart LR
  subgraph Client
    W[Web app - Next.js]
    SDK[MCP server / TS SDK]
  end
  subgraph Chain[Robinhood Chain]
    CV[CreditVault]
    PR[PaymentRouter]
    CC[CC ERC-20]
    BL[BonusLedger]
    JE[JobEscrow]
    SR[SupplierRegistry]
    PV[PayoutVault]
    PC[PricingConfig]
    T[Treasury multisig]
  end
  subgraph Backend
    IDX[Chain indexer]
    ORC[Orchestrator]
    MET[Metering and Settler]
    KV[Key vault / BYOK service]
    AH[Agent hosting runtime]
    RISK[Risk and fraud]
    API[Public API]
  end
  subgraph Supply
    RP[RunPod]
    SF[Shadeform]
    VA[Vast.ai - optional]
    NA[Community node agents]
  end
  W --> CV & PR & JE
  SDK --> API
  W --> API
  CV --> CC
  PR --> CV
  JE --> CC & BL
  IDX --> ORC
  ORC --> RP & SF & VA & NA
  ORC --> AH
  MET --> JE
  MET --> PV
  KV --> AH
  CV --> T
```

**Principle:** compute is offchain. Money, escrow, receipts, bonuses and supplier earnings are onchain. The backend only acts on onchain events and settles back onchain.

## 9. Smart contracts

Solidity 0.8.x, Foundry, OpenZeppelin. UUPS upgradeable behind a timelock + multisig for v1, so fixes are possible. The plan is to freeze core contracts after audit.

### 9.1 Contracts

| Contract | Responsibility | Key functions | Key events |
|---|---|---|---|
| `ComputeCredit` (CC) | ERC-20, 2 decimals or 18 (TBD). Mint/burn restricted to roles | `mint(to, amt)` (MINTER), `burnFrom(from, amt)` (BURNER) | `Transfer` |
| `BonusLedger` | Non-transferable bonus balances | `grant(user, amt, reason)`, `consume(user, amt)` | `BonusGranted`, `BonusConsumed` |
| `CreditVault` | Sells CC for USDG at a fixed price | `buyWithUSDG(amount)`, `buyFor(recipient, amount)` | `CreditsPurchased(buyer, usdgIn, ccOut, paymentAsset)` |
| `PaymentRouter` | Swaps an allowlisted token → USDG, then calls the vault; token discount path later | `buyWithToken(token, amtIn, minOut, swapData)` | `TokenPayment(token, amtIn, usdgOut)` |
| `JobEscrow` | Locks credits per job, partial settle, close/refund | `openJob(listingId, maxMinutes)`, `topUp(jobId, minutes)`, `settle(jobId, minutesUsed)` (SETTLER), `closeJob(jobId, finalMinutes)`, `cancelJob(jobId)` | `JobOpened`, `JobSettled`, `JobReceipt`, `JobCancelled` |
| `SupplierRegistry` | Community nodes: owner, GPU specs hash, status, reputation | `registerNode`, `setStatus`, `updateReputation` (ORACLE) | `NodeRegistered`, `NodeStatusChanged` |
| `PayoutVault` | Accrues supplier earnings; claim as CC (+bonus) or USDG after hold | `accrue(node, amt)` (SETTLER), `claimCC()`, `claimUSDG()` | `EarningsAccrued`, `Claimed` |
| `PricingConfig` | CC price, rates/listing, margins, bonus params, token discount, hold period | setters behind timelock | `ConfigUpdated` |
| `Treasury` | Safe multisig holding USDG | — | — |

### 9.2 Escrow logic (sketch)
```
openJob(listingId, maxMinutes):
  rate = PricingConfig.rate(listingId)          // CC per minute, frozen into the job
  need = rate * maxMinutes
  fromBonus = min(BonusLedger.balance(user), need)
  BonusLedger.lock(user, fromBonus)
  CC.transferFrom(user, escrow, need - fromBonus)
  jobs[id] = {user, listingId, rate, lockedBonus, lockedCC, usedMinutes: 0, status: OPEN}

settle(jobId, minutesUsedTotal):               // SETTLER only, monotonic
  delta = minutesUsedTotal - job.usedMinutes
  cost  = delta * job.rate
  consume bonus first, then burn CC from escrow
  if listing is community: PayoutVault.accrue(node, cost * supplierShare)
  emit JobSettled

closeJob(jobId, finalMinutes):
  settle(jobId, finalMinutes)
  refund remaining bonus + CC to user
  emit JobReceipt(jobId, user, gpuType, minutes, ccBurned, bcUsed, supplier)
```

**Guards:**
- `minutesUsed` is monotonic and capped by `maxMinutes` plus top-ups.
- The settler can never take more than what is locked.
- The user can always `requestClose`. If the settler does not close within a timeout (e.g. 30 min), the user can `forceClose` with the last settled minutes, so funds can never be stuck.

### 9.3 Roles
| Role | Holder |
|---|---|
| `DEFAULT_ADMIN` | Timelock (48h) ← Multisig (3/5) |
| `MINTER` | CreditVault, PayoutVault |
| `BURNER` | JobEscrow |
| `SETTLER` | Settler service hot wallet (rate-limited, rotated) |
| `BONUS_GRANTER` | Bonus service hot wallet (daily cap enforced in contract) |
| `ORACLE` | Node verification service |
| `PAUSER` | Multisig + on-call ops key (pause only) |

## 10. Backend services

| Service | Job | Notes |
|---|---|---|
| **Chain indexer** | Reads all Platform contract events into Postgres | Reorg-safe, with confirmation depth |
| **Orchestrator** | `JobOpened` → pick a provider → provision → health check → expose access | Provider adapter interface (below) |
| **Provider adapters** | `RunPodAdapter`, `ShadeformAdapter`, `VastAdapter`, `CommunityAdapter` | Common interface: `quote`, `create`, `status`, `stop`, `logs`, `cost` |
| **Metering & Settler** | Minute-level usage from provider status/heartbeats; batches `settle` txs | §11 |
| **Agent hosting runtime** | Runs persistent agent containers (on provider pods or our k8s cluster for CPU agents) | Templates, logs, restart policy, volumes |
| **Key vault / BYOK** | Validates, encrypts and injects LLM keys | §13 |
| **Bonus service** | Grants BC after checks | Dedup by key hash/wallet; daily cap |
| **Risk & fraud** | Sybil checks, abuse detection (crypto mining, illegal content), supplier spot checks | Kill-switch per job/node |
| **Public API** | REST + WebSocket for the web app, SDK and MCP | Wallet-signature auth (SIWE) |
| **Notifications** | Email/Telegram/Discord/web push for low balance, job events | Optional |
| **Admin console** | Rates, margins, provider balances, reconciliation, manual refunds | Internal only, SSO + 2FA |
| **Provider balance monitor** | Watches RunPod/Shadeform prepaid balance, alerts and auto top-up request | Prevents "no capacity" caused by unpaid balance |

### 10.1 Provider adapter interface
```ts
interface ProviderAdapter {
  id: 'runpod' | 'shadeform' | 'vast' | 'community';
  listOffers(filter: GpuFilter): Promise<Offer[]>;        // type, region, cost/h, availability
  create(spec: JobSpec): Promise<{ instanceId: string }>;
  status(instanceId: string): Promise<InstanceStatus>;     // provisioning | running | stopped | failed
  access(instanceId: string): Promise<AccessInfo>;         // ssh/jupyter/url
  stop(instanceId: string): Promise<void>;
  usage(instanceId: string, since: Date): Promise<UsageSample[]>;
}
```

### 10.2 Provider strategy
- **Primary: RunPod.** Full API, prepaid balance with auto-billing, GPU pods + serverless. Good for persistent agents.
- **Backup / breadth: Shadeform.** One API across many clouds with unified billing. Used when RunPod lacks capacity.
- **Optional: Vast.ai.** Cheap consumer GPUs.
- **Before launch:** get written confirmation from each provider that resale is allowed (partner/reseller terms) and ask about volume pricing.
- Routing order: price → availability → reliability score → region preference.

## 11. Metering & settlement

- **Metering:** every 60s, poll provider status (or community node heartbeat) and record `job_usage(job_id, minute, state)`. A minute counts only if the instance was `running`. Billing is **per started minute**.
- **Settlement:** batch `settle()` every **15 minutes** per open job (configurable), plus a final settle on close. This keeps gas low and onchain state at most 15 minutes behind.
- **Low balance:** when remaining locked minutes are under 2h (agents) or 10 min (rentals), notify the user. If an auto-renew allowance exists, `topUp` happens automatically.
- **Escrow exhausted:** stop the instance → final settle → receipt.
- **Failures:**
  - Provision failure → `cancelJob` with full refund.
  - Provider outage mid-job → minutes after the last healthy heartbeat are not billed. Try to migrate the job if it is stateless, otherwise refund the rest.
  - Settler down → the user's `forceClose` path (§9.2).
- **Reconciliation (daily):** onchain CC burned vs. our usage records vs. provider invoices. Differences beyond 1% trigger an alert.

## 12. Community GPU supply (user-listed GPUs)

### 12.1 Onboarding
1. The supplier connects a wallet and accepts supplier terms.
2. They install the **node agent** (Docker image, Linux + NVIDIA driver + container toolkit; Windows via WSL2 later).
3. The agent detects GPUs (model, VRAM, driver, CUDA), runs a benchmark (fixed inference + matmul workload) and checks bandwidth.
4. The backend verifies the benchmark against the expected range for that GPU model, then calls `SupplierRegistry.registerNode`.
5. The supplier sets availability windows and a price within an allowed range.

### 12.2 Running jobs safely
- Jobs run as **isolated containers** (gVisor / Kata where possible) with no host access and a network egress policy.
- Supplier side: they cannot read job data volumes (encrypted). Strong confidentiality can't be guaranteed on consumer hardware, so community GPUs are labelled clearly and **sensitive workloads are routed to providers only**.
- Allowed workloads (v1): inference, fine-tuning, agent runtimes. Crypto mining is blocked.

### 12.3 Verification & reputation
- Heartbeat every 30s. Missing it for 3 minutes → job paused or migrated, supplier not paid for that time.
- **Random spot checks:** a small hidden benchmark task is injected periodically and the result and timing are checked.
- Reputation score (uptime, completed jobs, spot-check pass rate) drives job routing and the listing tier.
- Optional supplier **stake** in CC (v1.5) for higher tiers, slashable for proven fraud.

### 12.4 Payouts
- Supplier share: e.g. **80%** of the job's CC cost goes to `PayoutVault.accrue`. The Platform keeps 20%.
- Claim options:
  - **CC:** instant, with **+10% bonus**.
  - **USDG:** after a **7-day hold** (fraud window), minimum claim amount, paid from treasury at 1 CC = 0.01 USDG. Weekly batch.
- USDG payouts may need KYC above a threshold (see §17).

## 13. LLM API key connect (BYOK + bonus)

### 13.1 Purpose
1. **BYOK:** the user's own agents running on our compute use the user's LLM key, so LLM calls do not cost CC.
2. **Growth:** a one-time bonus of GPU credits (BC) for connecting a valid key. **We pay provider costs for that bonus compute from our own margin** (customer-acquisition cost).

### 13.2 Flow
1. The user picks a provider (OpenAI, Anthropic, Google, OpenRouter, Groq, …) and pastes a key, sent over TLS to the backend only.
2. **Validation:** call the provider's free model-list endpoint (e.g. `GET /v1/models`). No inference call, so no cost to the user.
3. If valid:
   - Store the key **encrypted** (envelope encryption, KMS) and store `sha256(key)` separately for dedup.
   - Check bonus eligibility: key hash never bonused, wallet never bonused, risk checks pass.
   - `BonusLedger.grant(wallet, bonusAmount, "api_key_connect")`.
4. The key is listed in "Connected keys" (provider, last 4 chars, added date, status). The user can **revoke or delete** it anytime; deletion wipes the ciphertext.
5. When an agent is deployed with this key, it is injected as an env var at container start, and never logged.

### 13.3 Anti-abuse
- One bonus per key hash, one per wallet, plus device/IP velocity limits.
- Bonus credits are **non-transferable** and **compute-only**, so farmed bonuses can't be pooled or sold.
- Optional: unlock the bonus only after the first paid purchase of ≥ X USDG, or vest it over the first N hours of usage.
- Contract-level daily cap on `BONUS_GRANTER`.

### 13.4 Rules we follow
- We **never** use a user's key for our own purposes or for other users. It is used only inside that user's own workloads.
- Re-validate keys periodically (e.g. daily). Mark revoked keys as invalid and notify the user.

## 14. AI agent hosting & agent API

### 14.1 Hosting
- **Sizes:** CPU-only (cheap, for agents that call external LLMs), small GPU (4090) and large GPU (A100/H100) for local models.
- **Templates (v1):** custom Docker image, Python agent starter, Node agent starter, LLM chat/bot (Telegram/Discord), local model server (vLLM/Ollama).
- **Features:** env secrets, BYOK key attach, persistent volume, logs (streamed), restart policy, scheduled run (cron), public HTTPS endpoint.
- Billing uses the same rolling escrow as GPU jobs. CPU agents are billed at a lower CC/h tier.

### 14.2 Agent API (machine-to-machine)
- **MCP server** (for MCP clients) and **TypeScript SDK**.
- Methods: `quote`, `listGpus`, `buyCredits`, `openJob`, `getAccess`, `status`, `topUp`, `stop`, `deployAgent`, `logs`.
- Auth: wallet signature per session (SIWE). The agent holds its own key and we never custody it.
- Agents need a small amount of ETH for gas on Robinhood Chain (meta-tx/gas sponsorship is a v1.5 option).

## 15. Data model

```
users(wallet PK, created_at, risk_score, kyc_status)
credit_purchases(tx_hash PK, wallet, asset, amount_in, usdg_out, cc_minted, block_time)
bonus_grants(id PK, wallet, amount, reason, ref_id, tx_hash, created_at)
listings(id PK, source[provider|community], provider_id, node_id, gpu_type, vram_gb, region, cc_per_min, reliability, active)
jobs(id PK, onchain_job_id, wallet, listing_id, kind[gpu|agent], status, rate_cc_per_min, max_minutes, used_minutes, settled_minutes, provider_instance_id, created_at, closed_at)
job_usage(job_id, minute_ts, state)  -- PK(job_id, minute_ts)
settlements(id PK, job_id, minutes_total, cc_burned, bc_used, tx_hash, created_at)
agents(id PK, wallet, job_id, template, image, env_secret_ref, byok_key_id, volume_id, endpoint_url, status)
api_keys(id PK, wallet, provider, key_hash UNIQUE, ciphertext_ref, last4, status, validated_at, bonus_granted bool)
nodes(id PK, onchain_node_id, owner_wallet, gpu_model, vram_gb, benchmark_score, reputation, status, last_heartbeat)
supplier_earnings(id PK, node_id, job_id, cc_amount, accrued_at, claimable_at, claimed_as, claim_tx)
provider_balances(provider_id, balance_usd, checked_at)
reconciliation(date PK, cc_burned_onchain, usage_cc_calc, provider_cost_usd, delta_pct)
```

## 16. Security

**Smart contracts**
- At least one external audit before mainnet funds go above a cap. Until then, a TVL/purchase cap per day.
- Pausable purchase, escrow open and payouts. A user's close/refund path is **never pausable**.
- Timelock on config and upgrades. Multisig for admin. Settler/bonus hot wallets have contract-enforced caps.
- Invariant tests: total CC supply = minted − burned; escrow balance = Σ open job locks.

**Backend**
- LLM keys: KMS envelope encryption, decrypted only in the container-injection path. Never logged. Access is audited.
- Provider API keys and hot wallet keys are kept in a secrets manager with rotation.
- Access info (SSH keys, URLs) is per-job, short-lived and delivered only over an authenticated session.
- Rate limits, WAF, DDoS protection on the public API.

**Workload abuse**
- Block crypto mining (GPU usage pattern + process detection), malware and illegal content. Takedown flow with kill-switch.
- Terms of Use and an Acceptable Use Policy are required at first rental.

## 17. Legal & compliance notes

_Not legal advice. Have crypto counsel review before mainnet._

- **CC positioning:** prepaid compute with a fixed price, no redemption to USDG for renters and no yield. Marketing must never call it an investment. (Hourglass uses the same line in its docs.)
- **Transferability:** CC is transferable by design. Counsel should confirm this does not make it a stored-value/money instrument in our target jurisdictions.
- **Stock tokens:** we only accept them through an atomic swap to USDG and never hold them. Counsel should confirm whether accepting them as payment creates any obligation (they are securities-linked and region-restricted for holders).
- **Supplier USDG payouts:** may need KYC/tax reporting above a threshold.
- **Platform token:** a separate legal process before launch.
- **Provider ToS:** a written resale/partner agreement with each provider.
- **Geo-blocking:** sanctioned jurisdictions, plus any region counsel flags.

## 18. Tech stack

| Layer | Choice |
|---|---|
| Contracts | Solidity, Foundry, OpenZeppelin (upgradeable), Safe multisig |
| Chain access | viem; chain indexer (custom or Ponder) |
| Backend | TypeScript (Node, Fastify/NestJS), Postgres, Redis (BullMQ queues) |
| Infra | Docker, Kubernetes (agent runtime for CPU agents), Terraform |
| Secrets | AWS KMS / HashiCorp Vault |
| Frontend | Next.js, wagmi + RainbowKit/ConnectKit, Tailwind |
| Node agent | Go (single binary + Docker), NVIDIA container toolkit |
| Observability | Grafana, Prometheus, Loki, Sentry |
| Agent API | MCP server (TS), TS SDK (npm) |

## 19. Roadmap & milestones

| Phase | Duration (est.) | Deliverables |
|---|---|---|
| **M0: Foundations** | 1–2 wks | Repo/monorepo, CI, contract skeletons, provider accounts (RunPod, Shadeform), legal kickoff, website design |
| **M1: Credits + GPU rental (testnet)** | 3–4 wks | CC, CreditVault, JobEscrow, PricingConfig, BonusLedger; indexer, orchestrator + RunPod adapter, metering/settler; web app: buy CC (USDG), rent GPU, dashboard |
| **M2: Agents + BYOK** | 2–3 wks | Agent hosting runtime + templates, key vault, API-key validation + bonus, low-balance/auto-renew |
| **M3: Stock-token payments + Agent API** | 2 wks | PaymentRouter + DEX aggregator integration + allowlist; MCP server + TS SDK |
| **M4: Community GPUs** | 3–4 wks | Node agent, SupplierRegistry, PayoutVault, benchmark/spot checks, supplier dashboard |
| **M5: Hardening + mainnet beta** | 2–3 wks | Audit, invariant/fuzz tests, caps, monitoring, Shadeform failover, public stats dashboard, mainnet launch with caps |
| **v2** | — | Multichain, platform token + discounts, LLM gateway billed in CC, compute futures, gas sponsorship |

## 20. KPIs

- CC sold (USDG) per week; % paid with stock tokens
- GPU-hours delivered (verified onchain receipts)
- Active agents (24/7) and average agent lifetime
- API keys connected → bonus → first paid purchase conversion
- Community nodes online, utilization, spot-check pass rate
- Gross margin per GPU-hour; provider cost vs. CC revenue reconciliation delta
- Provisioning success rate and p95 time-to-access

## 21. Risks

| Risk | Impact | Mitigation |
|---|---|---|
| Provider capacity shortage | Jobs fail, bad UX | Multi-provider routing (RunPod + Shadeform), "no capacity = no charge" |
| Provider forbids resale | Supply cut | Written partner agreements before launch |
| Bonus farming | Margin loss | Non-transferable BC, dedup, velocity limits, caps |
| Settler key compromise | Over-burning user credits | Contract caps, monotonic minutes, rate limits, forceClose path |
| Community GPU fraud | Bad results, refunds | Spot checks, reputation, hold period, stake |
| Stock-token liquidity thin | Bad swap rates | Allowlist only liquid tokens, slippage limits |
| Regulatory | Delisting / shutdown | Counsel review, prepaid framing, KYC on payouts |
| Copycat / Hourglass ships same features | Lost edge | Ship faster on what they lack: universal credit, agents 24/7, community supply, BYOK |

## 22. Open decisions

| # | Decision | Owner | Proposed default |
|---|---|---|---|
| 1 | Product & credit names | Founders | **Decided:** Unitary, credit ticker CC |
| 2 | CC decimals (2 vs 18) | Eng | 18 (ERC-20 standard), UI shows 2 |
| 3 | Margin per GPU tier | Founders | 20% |
| 4 | API-key bonus size & unlock rule | Growth | 500 BC, unlocked after first ≥ $10 purchase |
| 5 | Supplier share & USDG hold period | Founders | 80%, 7 days |
| 6 | Which stock tokens to allowlist + which DEX/aggregator on Robinhood Chain | Eng | Top liquid tokens only |
| 7 | Upgradeable contracts vs. immutable | Eng | Upgradeable + timelock for v1 |
| 8 | Agent runtime: provider pods only vs. own k8s for CPU agents | Eng | Own k8s for CPU, provider for GPU |
| 9 | KYC threshold for supplier USDG payouts | Legal | Counsel to define |
| 10 | Audit firm & timing | Founders | Before caps are lifted |

---

_Website & UX spec: see §23._

---

## 23. Website & UX spec

### 23.1 Design direction
- **Feel:** premium and handmade, not template-like. Every surface is intentional, with precise alignment on an 8px grid.
- **Theme:** dark-first, near-black base (`#07080B`) with soft aurora light (cyan → violet) behind glass surfaces.
- **Material: liquid glass.** Translucent panels with `backdrop-filter: blur + saturate`, a 1px inner highlight border, a specular top gradient and a soft shadow. Used for navbar, cards, modals and sheets. Never on body text blocks, so text stays readable.
- **Type:** Geist Sans (UI/body), Geist Mono (numbers, prices, code), Instrument Serif italic for a few accent words in headlines.
- **Accent:** iridescent cyan (#67E8F9) → violet (#A78BFA). We do **not** reuse Robinhood's brand colours or logo.
- **Numbers:** tabular figures everywhere prices or credits appear.

### 23.2 Motion & interaction
- **Library:** Motion (Framer Motion) for components + Lenis for buttery smooth scroll.
- **Springs, not linear easing:** default `stiffness 260–400, damping 26–32`.
- **Buttons:** spring press (scale 0.96), magnetic pull on hover (desktop), light sheen sweep, and a tiny haptic tick (`navigator.vibrate`) on supported phones.
- **Cards:** pointer-tracking glow + subtle 3D tilt on desktop; on touch, press-scale only.
- **Scroll reveals:** stagger fade/blur-up, run once. Numbers count up when they enter the viewport.
- **Navbar:** floating glass pill, shrinks and gains contrast after scrolling. Active-section indicator slides with a shared layout animation.
- **Reduced motion:** everything respects `prefers-reduced-motion` (reveals become instant, no tilt/magnet).

### 23.3 Landing page sections (top → bottom)
1. **Navbar:** logo, links (Product, Pricing, Earn, Developers, FAQ), "Launch app" button. Mobile: glass sheet menu with staggered links.
2. **Hero:** headline, sub-headline, two CTAs, animated glass "credit" visual, a live-style GPU price ticker, and three product facts.
3. **Rails strip:** Robinhood Chain · USDG · Stock tokens · Per-minute billing · Onchain receipts.
4. **How it works:** 3 steps: buy credits → rent GPU / deploy agent → onchain receipt.
5. **One credit, everything (bento):** GPU rentals, 24/7 agents, API-key bonus, list your GPU, transferable credits, agent API.
6. **Pay with anything:** interactive checkout card (USDG / stock token → credits).
7. **GPU marketplace preview:** GPU cards with CC/hour (indicative prices).
8. **Developers:** MCP / SDK code tabs.
9. **Earn with your GPU:** earnings calculator (GPU type + hours/day → monthly CC and USDG).
10. **Onchain transparency:** sample receipts feed.
11. **Comparison:** us vs. typical tokenized compute.
12. **FAQ:** accordion.
13. **Final CTA**.
14. **Footer:** product, developers, company, legal, socials, "prepaid compute, not an investment" disclaimer.

### 23.4 App pages (next phase)
`/app` dashboard · `/app/credits` buy & transfer · `/app/gpus` marketplace · `/app/agents` deploy & manage · `/app/keys` API keys · `/app/earn` supplier · `/app/receipts` history.

### 23.5 Responsive rules
- Breakpoints: 390 (phone), 768 (tablet), 1024, 1280, 1440+. Content max width 1200px.
- Mobile gets the full experience re-laid out (not hidden): bento becomes a single column, tables become cards, tap targets ≥ 44px.
- Safe-area insets respected on iOS.

### 23.6 Quality bar
- Lighthouse ≥ 90 on performance and accessibility. LCP < 2.5s on mobile.
- Keyboard accessible, visible focus rings, colour contrast AA.
- No layout shift from fonts (next/font) or images.
- No fabricated live metrics before launch: anything sample-based is labelled.
