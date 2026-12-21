# GPUs, provider accounts and the CC credit on mainnet

How Unitary gets GPUs, how to connect the real providers (API keys), how they get paid, and how the CC token works as the GPU credit on mainnet. Provider steps are from the official RunPod and Shadeform docs, read 2026-12-19. Check the consoles if a menu has moved.

## 1. Where the GPUs come from

| Source | What it is | Status |
|---|---|---|
| **RunPod** | GPU cloud. We rent pods through their API on our company account (prepaid balance). | `backend/src/providers/runpod.ts`. **Verified live on 2026-12-21** (real rental through the backend: SSH, stop, refund) |
| **Shadeform** | Marketplace of many GPU clouds (Lambda, Nebius and others) at the provider's own price, no extra fee. One API and one balance. | `backend/src/providers/shadeform.ts`. **Verified live on 2026-12-21** (real rental through the backend: SSH, stop, refund) |
| **Community nodes** | GPU owners who list their own machine with the node agent and earn CC +10% or USDG | Working on testnet (dry-run agent) |
| **mock** | Fake provider for local and testnet testing | Working |

How a GPU becomes a listing users can rent:
1. Every hour, the backend's listing sync (`backend/src/services/listings.ts`) asks each enabled provider for its GPUs and prices.
2. The price users pay = provider cost + 20% (`MARGIN_BPS`), converted to CC per minute (1 CC = $0.01). Example: an H100 at $2.50/h becomes $3.00/h = 300 CC/h = 5 CC/min.
3. The rate setter wallet writes the price onchain in `PricingConfig`. It only writes again when the price moved more than 3%.
4. The app's Rent tab shows the listings (`GET /v1/listings`). When a user rents, `JobEscrow` locks their CC and the orchestrator creates the machine on that provider with the user's SSH key and image.

Enabled providers are set by `PROVIDERS` in the backend env, e.g. `PROVIDERS=runpod,shadeform,community`.

## 2. RunPod: account and API key

1. Sign up with a **company email** at https://console.runpod.io/signup.
2. Make it a team account:
   - Go to https://www.console.runpod.io/team, click **Convert to a Team Account** and enter the team name.
   - Invite people: **Invite New Member** → role. Roles: **Admin** (everything), **Dev** (create, start and stop pods; no billing), **Billing** (payments only), **Basic** (use existing pods only).
3. Add money at https://www.console.runpod.io/user/billing:
   - $10–25 is enough for testing. Card via Stripe; crypto also works, but needs KYC first.
   - Turn on **Auto-pay** with a threshold (e.g. $50) and an amount (e.g. $100).
   - **At $0 balance all pods are stopped or terminated at once**, so auto-pay matters.
4. Create the API key at https://console.runpod.io/user/credentials → **API Keys** → **Create API Key**:
   - Name: `unitary-testnet`. Make a separate one later for mainnet.
   - Permission: **All**. Read Only can't start or stop pods, and "Restricted" only scopes Serverless endpoints.
   - Copy it right away. RunPod does not store it, so save it in a password manager.
5. Limits on a new account: 8 GPUs at once and about $80/hour total. Raise them in Billing → **Usage Limits** (the $250/month tier and up).
6. **Do not add personal SSH keys** under Credentials → SSH Public Keys. RunPod injects every account key into every pod, which would give team members access to users' machines. Unitary passes each user's own key per pod instead (`PUBLIC_KEY` / `SSH_PUBLIC_KEY` env).
7. Billing is per second.

## 3. Shadeform: account and API key

1. Sign up at https://platform.shadeform.ai and verify your email. Organization name: **Unitary**; this becomes the workspace name.
2. Add money in the sidebar: **Billing** → **Add Funds** (minimum $20, card via Stripe).
3. Turn on **Configure Auto Top-Up** so a negative balance never kills running machines.
4. Create the API key at https://platform.shadeform.ai/settings/api:
   - The key is **shown once only**, so save it in a password manager.
   - Every Shadeform key has full admin access; there are no scopes, so guard it.
   - You can have up to 10 keys per workspace. Make separate testnet and mainnet keys.
5. Billing is per second, for as long as the instance exists (even when idle). The backend deletes instances on stop.
6. SSH user on Shadeform machines is `shadeform`.

## 4. Putting the keys in (never in chat or git)

**Locally (testnet):** edit `backend/.env.testnet`:

```
PROVIDERS=mock,community,runpod,shadeform
RUNPOD_API_KEY=...
SHADEFORM_API_KEY=...
```

Restart the backend: `cd backend && npm run testnet`.

**On Cloudflare:** put the same lines in `backend/.env.testnet` (or in `deploy/backend/.env.cloudflare`), then:

```bash
cd deploy/backend && npm run secrets && npm run deploy
```

**First real test** (costs under $0.50):
1. In the app, rent the cheapest RunPod GPU for 3 minutes and check that SSH works.
2. Stop it. The pod must disappear in the RunPod console, and the user must get the unused minutes back.
3. Do the same with Shadeform.
4. `GET /v1/admin/overview` (header `x-admin-token`) should show each provider's balance and runway.

The same test as one command (the backend must be running on testnet; it costs a few cents):

```bash
cd backend && PROVIDER=runpod node --env-file=../contracts/.env.testnet scripts/provider-live-test.ts
cd backend && PROVIDER=shadeform GPU=RTX6000Ada node --env-file=../contracts/.env.testnet scripts/provider-live-test.ts
```

Each run sends a little test ETH from the deployer wallet to a throwaway user, so keep the deployer funded from the faucet.

If something fails, the provider's error is in the backend log.

**Confirmed with live keys on 2026-12-21:**

| Check | RunPod | Shadeform |
|---|---|---|
| Catalog / offers | v2 catalog works with a standard key (34 GPU types) | 51 single-GPU on-demand offers |
| Start | RTX 2000 Ada running in 29 s | RTX 6000 Ada running in 164 s |
| SSH | `root`, direct IP and port | `shadeform` on port 22 |
| Stop | pod deleted, 2 min billed, rest refunded | instance deleted, 2 min billed, rest refunded |
| Failure path | "no longer any instances available" is read as no capacity: cancelled, full refund | the underlying cloud failed to launch an A4000: cancelled, full refund, instance deleted |
| Balance | `GET /v2/billing/balance` (GraphQL `clientBalance` as fallback) | `GET /v1/account` (`balance`); not in their public API file |

**Still open:**
- Jupyter was returned as a URL but not opened in a browser.
- Shadeform keeps every renter's SSH public key registered on the account (name `unitary-…`). They are only installed on that renter's own machine, but the list grows; clean it up from time to time or add a delete on stop.
- When one cloud fails behind Shadeform (or RunPod has no stock), the job is cancelled and refunded. It does not try the next cheapest offer yet.
- Both accounts hold under $100, so admin overview shows them as `low`. Add funds and turn on auto top-up before real users.

**Public testnet warning:** test tokens are free, so a public backend with real providers on gives real GPUs away. Set `REAL_PROVIDER_WALLETS=0xabc...,0xdef...` (only those wallets can rent RunPod and Shadeform GPUs; everyone else is cancelled and refunded), or run the public backend with `PROVIDERS=mock,community`.

## 5. How providers get paid (money flow)

```
User pays USDG / ETH / stock ──► PaymentRouter swaps to USDG ──► USDG to TREASURY (multisig)
                                                    │
                                  user gets CC ◄────┘
User rents GPU ──► CC locked in JobEscrow ──► burned per minute used, rest refunded
Team: treasury USDG ──► off-ramp to USD ──► top up RunPod / Shadeform prepaid balance (card/wire)
Provider bills our balance per second while the machine runs
```

- The 20% margin covers bonus credits, gas and profit.
- Keep about one week of expected usage on each provider, with auto top-up as a safety net.
- Every 10 minutes the backend checks balance vs burn and posts to `ALERT_WEBHOOK_URL` (Slack/Discord): a warning under 72 h of runway, critical under 12 h.
- Community suppliers are paid onchain from `PayoutVault`: CC instantly with +10%, or USDG after a hold period. No off-ramp needed.

## 6. The CC token on mainnet

- **CC is the GPU credit everywhere.**
  - One token buys GPU minutes from RunPod, Shadeform and community nodes, and 24/7 agent hosting.
  - It is a normal ERC-20 (18 decimals, 1 CC = $0.01), so users can send it to any wallet and that wallet can rent.
  - Bonus credits (from the LLM key bonus) live separately in `BonusLedger`, can only be spent on compute, and are used first.
- **Testnet CC and mainnet CC are different tokens.**
  - The testnet CC (`0x24faa1b7…`) has no value.
  - On launch, the same contracts are deployed fresh on Robinhood Chain mainnet (4663), and that deploy creates the real CC.
  - Nothing migrates from testnet.
- **What changes on mainnet:**
  - Real USDG (`0x5fc5360D…d168`), the real stock tokens, and the real Uniswap v3 router and quoter. These are all already listed in `contracts/scripts/payment-assets.ts`. No mocks.
  - No faucet.
  - The treasury is a multisig.
  - Separate provider API keys, separate Neon database, separate Cloudflare Worker.
- **Who can create CC:** only two contracts hold `MINTER_ROLE`.
  - `CreditVault` mints when USDG actually arrives in the treasury. `PaymentRouter` deposits go through it too.
  - `PayoutVault` mints supplier CC payouts.
  - No backend hot wallet can mint CC or move user funds.
  - The admin role can grant roles (including minter), pause and change economics. So the admin must be the multisig: `contracts/scripts/handover.ts` moves it there and removes the deployer.
- **Launch order:**
  1. Audit the contracts.
  2. The team generates mainnet keys on hardware wallets / KMS.
  3. `contracts/.env.mainnet` from the example, then `CONFIRM_MAINNET=yes npm run deploy:mainnet`.
  4. Hand roles to the multisig.
  5. Point the backend at `robinhoodMainnet.json` and put the mainnet provider keys in.
  6. Fund the providers.
  7. Do a small real rental.
  8. Open to users, with deposit caps at first.
