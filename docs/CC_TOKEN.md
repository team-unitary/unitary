# CC: tokenized GPU compute, in one page

Unitary turns GPU compute into a token. That token is **CC** (Compute Credit). One balance pays for every GPU, every model and every agent on the platform.

Deeper detail: [UNITARY_A_TO_Z.md](UNITARY_A_TO_Z.md).

## What CC is

- An ERC-20 token on Robinhood Chain (mainnet `4663`, testnet `46630`), 18 decimals.
- **1 CC = $0.01, fixed.** 100 CC = 1 USDG.
- Only two contracts can mint it: `CreditVault`, when USDG is actually paid in, and `PayoutVault`, for supplier payouts. Nobody can print CC out of thin air.
- It burns as it is used. Every 15 minutes, `JobEscrow.settle` burns the minutes a job actually used.

## What "tokenized compute" means here

GPU time is normally locked inside one provider's account with its own billing. We put a single token in front of all of them:

1. **Sources:** GPUs come from cloud GPU providers and community nodes.
2. **Pricing:** the backend syncs provider prices hourly, adds 20%, and writes a **CC-per-minute price onchain** for each listing (`PricingConfig`).
3. **Spending:** anyone holding CC can spend it on any listing. The user never needs an account with any GPU provider. We pay the providers from our prepaid company accounts.

So CC is a claim on compute: the wallet that holds it can turn it into GPU minutes.

## What a user can do with CC

| Use | How |
|---|---|
| **Rent a GPU** | Pick a GPU (H100, A100, L40S, RTX 4090, community…) and prepay minutes. CC is locked in `JobEscrow`, the machine starts, and the user gets SSH and Jupyter. Billing is per started minute, and unused minutes are refunded on stop. |
| **Run their own LLM** | Rent a GPU and run an open model on it: DeepSeek, Llama, Qwen, Mistral, and others. It is their own model on their own machine, served from the cloud, paid in CC. |
| **Host an AI agent 24/7** | A container runs nonstop (job kind `agent`), with auto-renew and low-balance alerts. With BYOK, the user's own LLM key (OpenAI, Anthropic, etc.) is injected into the container. Hosting is paid in CC; tokens for closed models like Claude or GPT are billed to the user's own provider account. |
| **Run a cloud server** | Any long-running workload on a rented machine: inference endpoint, training, notebook, bot. Auto-renew tops the job up from the wallet, so it keeps running. |
| **Send it to anyone** | A plain ERC-20 transfer to any wallet. |
| **Earn it** | GPU owners list their own machine and earn CC (+10% bonus) or USDG. Full steps in "List your own GPU and earn" below. |

**Ways to get CC:** USDG, ETH, or Robinhood stock tokens (TSLA, NVDA, MSFT…). The swap to USDG and the CC mint happen in the user's own transaction (`PaymentRouter`). There is also a one-time bonus for connecting an LLM key.

## Transfer: CC works in whatever wallet holds it

This is a core feature. Make sure the UI makes it obvious.

1. Wallet A buys 1,000 CC and sends 500 to Wallet B (Credits tab → Send, or any wallet app).
2. The owner of Wallet B opens Unitary, connects Wallet B, and signs in. That is one free signature: no email, no account.
3. The app reads Wallet B's CC balance onchain. B sees 500 CC and can rent GPUs, run models or host agents right away, up to that balance.

Nothing ties CC to the buyer. **Login = wallet, balance = CC in that wallet.** That is why a company can buy CC once and hand it to team members, and why an AI agent with a wallet can pay for its own compute (via `@unitary/sdk`).

One exception: **bonus credits** (`BonusLedger`, for example the BYOK bonus) are **not transferable**. They can only be spent on compute by the wallet that earned them, and they are used before normal CC.

## List your own GPU and earn

Anyone with a GPU can supply compute to the network, not only use it. Their machine appears in the Rent list next to the datacenter GPUs, and other users pay for it in CC.

**Steps for the supplier (Earn tab):**

1. **Connect a wallet and register the machine.** The app calls `SupplierRegistry.registerNode`, which creates an onchain node owned by that wallet. Its status starts as `Pending`.
2. **Get an enroll token.** The backend gives a one-time node token (`/v1/nodes/enroll`). The app shows a ready-made command for it.
3. **Run the node agent on the GPU box.** This needs Linux with an NVIDIA GPU and Docker:
   ```bash
   docker run -d --name unitary-node --restart unless-stopped --gpus all \
     -v /var/run/docker.sock:/var/run/docker.sock \
     -e UNITARY_API=<api url> -e NODE_TOKEN=<token> \
     -e PUBLIC_HOST=$(curl -s ifconfig.me) node:24-slim sh -c \
     'apt-get update -qq && apt-get install -y -qq docker.io curl >/dev/null && curl -fsSL https://unitary.cloud/node-agent.ts -o /agent.ts && exec node /agent.ts'
   ```
   The agent sends heartbeats, reports the GPU model and VRAM, and pulls work from the backend.
4. **Benchmark.** The agent runs an FP16 matmul test. The score must be within 0.5x–1.6x of what that GPU family should do. Supported families today: H100, A100, L40S, RTX 5090, 4090, 4080 and 3090.
5. **Go live.** If the benchmark passes, the oracle sets the node to `Active` and the rate setter writes its listing onchain (CC per minute, from a fixed USD/hour table per GPU model). The node now shows in the Rent tab.
6. **Serve jobs.** When someone rents it, the job runs in Docker on the supplier's machine. The renter pays CC into `JobEscrow`, the same as for any GPU.

**Keeping the network honest:**

- A machine that stops sending heartbeats is hidden from the list.
- Every ~6 hours an idle node gets a random benchmark spot check. A pass raises its reputation (0–10,000, stored onchain); a fail lowers it.
- After 3 failed spot checks the node is **paused**, its listing is hidden, and the owner gets a notification.
- The owner can also pause or unpause their own node at any time (`setPausedByOwner`).

**Getting paid:**

- On each settlement, **80% of what the renter paid** (`supplierShareBps`) is credited to the supplier in `PayoutVault`. The platform keeps 20%.
- **The supplier chooses how to be paid: USDG or CC.**
  - **USDG (cash out):** stable dollars, claimable at once. The hold (`usdgHoldPeriod`) is set to zero on mainnet since 2026-12-21; it was 7 days before.
  - **CC (keep it in the network):** instant, with a **+10% bonus** (`ccPayoutBonusBps`). CC is worth more than cash here because it has many uses (next section).
- All three numbers can be changed by the admin multisig in `PricingConfig.setEconomics`.

The UI should present this as a clear choice on the Earn tab: "Get paid in USDG" vs "Get paid in CC (+10%)", with one line on what CC can be used for.

### Why a supplier would take CC: one credit, many uses

CC is not only a GPU credit. It is meant to be the one credit for everything compute and AI on Unitary:

| Use of CC | Status |
|---|---|
| **GPU compute credit:** rent any GPU (datacenter or community) by the minute | Live |
| **Model hosting:** run open LLMs (DeepSeek, Llama, Qwen, Mistral) on a rented GPU | Live (via GPU rental) |
| **Agent hosting:** keep AI agents online 24/7 with auto-renew | Live |
| **Cloud servers:** any long-running workload | Live (via GPU rental) |
| **Transfer:** send CC to any wallet, which can then spend it | Live |
| **LLM credit:** pay for LLM API usage (model tokens) directly in CC, without the user's own provider key | Live. OpenAI, Claude, Gemini and Grok models in the AI models tab and over an OpenAI-compatible API, charged per token at gateway cost + 20%. |
| More AI and compute services added later, all paid in the same CC | Planned |

So a GPU owner can earn CC from their own machine and spend it on bigger GPUs, model hosting, agents and, later, LLM usage. Or they can cash out to USDG.

Status: the node agent has been tested in dry-run only. Running it end to end on one real GPU box is still to do (see [HANDOVER.md](HANDOVER.md), "What is left").

## Money flow, short version

User pays (USDG / ETH / stock token) → USDG goes to the treasury → CC is minted to the user → the user spends CC on a job → used CC is burned → the team pays the GPU providers from the prepaid balances. The 20% margin covers bonuses, gas and profit.

On mainnet the same contracts are deployed fresh, and that deploy creates the real CC. Testnet CC has no value and does not migrate.

## For the UI and copy

- Show the CC balance everywhere, with its dollar value (`CC × $0.01`) next to it.
- Show prices as **CC per minute** and as an estimate of how many hours the balance buys.
- Make **Send** a first-class action, and say plainly that the recipient can rent with it.
- Robinhood is mentioned as plain text only ("on Robinhood Chain"): no logo, feather or brand colors.

Where this is in the app (`web/src/components/app/UnitaryApp.tsx`): the balance with its dollar value and hours estimate is in the top bar, Send is on the balance card and in the Credits tab, CC-per-minute prices are in the Rent tab, and the USDG / CC payout choice is in the Earn tab. The payout numbers shown there come from `PricingConfig` through `/v1/config` (`economics`).
