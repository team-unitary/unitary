# Unitary

One universal compute credit (**CC**, 1 CC = $0.01) on Robinhood Chain. Buy CC with USDG or Robinhood stock tokens, then spend it on GPU rentals, 24/7 AI agent hosting and LLM use. Credits are plain ERC-20s: send them to any wallet and that wallet can rent with them. GPU owners list their machines and earn CC (+10%) or USDG.

Full product spec: [COMPUTE_CREDIT_PLATFORM_SPEC.md](COMPUTE_CREDIT_PLATFORM_SPEC.md). New to the project? Start with [docs/HANDOVER.md](docs/HANDOVER.md). The CC token in one page: [docs/CC_TOKEN.md](docs/CC_TOKEN.md).

## Repo

| Folder | What it is |
|---|---|
| `contracts/` | Solidity (Hardhat 3): ComputeCredit, CreditVault, PaymentRouter, PricingConfig, BonusLedger, JobEscrow, SupplierRegistry, PayoutVault. 17 tests. |
| `backend/` | Node 24 + TypeScript (no build step). REST API, chain indexer, job orchestrator, per-minute metering + onchain settlement, BYOK key vault, bonus grants, community node verification. Postgres in production, embedded Postgres (PGlite) in dev. |
| `node-agent/` | Runs on a supplier's GPU box: heartbeat, benchmark, runs rented jobs in Docker. |
| `sdk/` | `@unitary/sdk` for apps and AI agents: sign in, list GPUs, rent, wait, access, stop, trustless force-close. |
| `cli/` | `@unitary/cli`, the `unitary` command: browse GPUs, create a wallet, buy credits, rent with one-click templates, host agents, use AI models. 16 tests. |
| `agent/` | `@unitary/agent`, the `unitary-agent` command: an AI agent in the terminal. Paste an API key, pick an agent, set a budget; it finds the best GPU the budget covers, asks for approval and rents it. 11 tests. |
| `agent-kit/` | `@unitary/agent-kit`: tools that let an AI agent rent GPUs by itself (OpenAI, Anthropic and Vercel AI SDK formats), with spending limits and a small agent loop. 17 tests. |
| `deploy/backend/` | Cloudflare Containers setup for the backend (Worker, Dockerfile, secrets upload). |
| `web/` | Landing page and the app at `/app` (Next.js 16): wallet connect, deposits with Review, rent, jobs, API keys, earn. |

## How a rental works

1. The client registers a job spec with the API (`POST /v1/specs`) and gets a `specRef`.
2. The user calls `JobEscrow.openJob(listingId, minutes, specRef)`. Bonus credits are locked first, then CC.
3. The indexer sees `JobOpened`; the orchestrator starts the machine on a cloud GPU provider or a community node.
4. Every started minute while the machine is running is metered. Every 15 minutes the settler calls `settle`, which burns the used credits.
5. On stop (user, out of credits, or the machine died) the backend stops the machine and calls `closeJob`. Unused credits return to the wallet, and a `JobReceipt` event is the public receipt.
6. If the machine never starts, `cancelJob` refunds everything. If the platform ever goes silent, the user can `requestClose` and then `forceClose` after 30 minutes, even while contracts are paused.

## Deposits: USDG, ETH and stock tokens

Accepted: USDG, ETH, TSLA, AMZN, MSFT, NVDA, ANT (Anthropic), GOOGL, META, INTC. Stock token addresses come from Robinhood's registry (`api.robinhood.com/rhj/assets`); the list lives in [contracts/scripts/payment-assets.ts](contracts/scripts/payment-assets.ts).

1. **Review:** the app calls `POST /v1/payments/quote`. The backend asks Uniswap's QuoterV2 what that exact amount sells for right now (best of the 0.05%, 0.3% and 1% pools), and returns:
   - the credits the user will get
   - a guaranteed minimum (0.5% below the quote)
   - the price per token and the price impact
   - how many hours of each GPU that buys
   - the transaction to sign
2. **Confirm:** one transaction to `PaymentRouter`. It swaps the token to USDG through Uniswap's SwapRouter02 and mints credits in the same transaction. USDG goes to the treasury.
3. If the price falls below the guaranteed minimum, or the 2-minute quote window passes, the transaction reverts and the user keeps their tokens. The platform never holds stock tokens, so it carries no price risk.

On testnet there are no stock tokens or Uniswap pools. The testnet deploy creates mock tokens and a mock DEX with the same interface. The backend copies live mainnet prices into it every 5 minutes (`PRICE_MIRROR_RPC_URL`), and testers get tokens from **Get test tokens** in the app (`FAUCET_ENABLED=true`).

## Paying the GPU providers

Users pay us onchain; the GPU cloud providers bill a prepaid USD balance on our account.

1. **Treasury:** USDG from every deposit lands in the treasury (multisig).
2. **Margin:** the price users pay is provider cost + 20% (`MARGIN_BPS`). The 20% covers bonus credits, gas and profit.
3. **Top-ups:** the team periodically converts USDG to USD (any USDG off-ramp, e.g. Paxos or an exchange) and tops up each provider account by card, wire or crypto, depending on what the provider accepts.
4. **Monitoring:** every 10 minutes the backend compares each provider balance with what running jobs burn per hour. When the runway drops under 72 h, or under 12 h for a critical alert, it posts to `ALERT_WEBHOOK_URL` (Slack/Discord). `GET /v1/admin/overview` shows provider balances, burn, runway and the treasury's USDG.
5. **Keep it simple at launch:** fund each provider with about one week of expected usage, and top up when alerted.

## Run it locally

Needs Node 24+.

```bash
npm install
```

Terminal 1, local chain:

```bash
cd contracts && npx hardhat node
```

Terminal 2, deploy the contracts (with mock USDG, a mock TSLA stock token and a mock swap router):

```bash
cd contracts && npm run deploy:local && npm run abi
```

Terminal 3, the backend (uses `backend/.env`, which points at the local chain and the mock GPU provider):

```bash
cd backend && npm run dev
```

Full end-to-end test (needs the local chain + deploy from above; it snapshots and reverts the chain, so it can be rerun):

```bash
cd backend && npm run e2e
```

Contract tests:

```bash
cd contracts && npx hardhat test
```

## Backend configuration

Every setting is documented in [backend/.env.example](backend/.env.example). Things to know:

- **Hot wallets.** The backend holds four keys, each with exactly one onchain role: settler (settle/close/cancel jobs), bonus granter (capped by `dailyGrantCap` onchain), oracle (activate or pause community nodes), rate setter (push prices). None of them can mint CC or move user funds. Keep only gas money in them.
- **Admin** roles (pause, set economics, grant roles) go to a multisig with `contracts/scripts/handover.ts`, which also removes the deployer.
- **LLM keys** are encrypted with AES-256-GCM (`KEY_ENCRYPTION_KEY`), never returned by the API, and only decrypted into the owner's own container.
- **GPU providers:** set `PROVIDERS` and the provider API keys as listed in `backend/.env.example`. Both cloud provider adapters have passed a real rental on testnet (start, SSH, stop, refund).
- `WORKERS=0` runs the API without background workers, so you can scale API replicas separately from the single worker process.

## Testnet, then mainnet

### Testnet (live)

Robinhood Chain testnet (46630) has no stock tokens and no Uniswap, so the testnet deploy adds mock USDG, MockWETH, the 8 mock stock tokens and a MockUniswapV3 with the same interface as the real router and quoter. The backend copies real mainnet prices into the mock every 5 minutes, so Review quotes on testnet match mainnet prices. Addresses: `contracts/deployments/robinhoodTestnet.json`.

```bash
node backend/scripts/testnet-setup.ts          # once: makes testnet-only wallets + secrets into the gitignored .env.testnet files, prints addresses
```

Fund the printed deployer from https://faucet.testnet.chain.robinhood.com (0.01 ETH is enough), then:

```bash
cd backend && npm run testnet:fund             # gas to the 4 hot wallets
```

```bash
cd contracts && npm run deploy:testnet
```

```bash
cd backend && npm run testnet                  # API + workers against testnet
```

```bash
cd backend && node --env-file=../contracts/.env.testnet scripts/testnet-smoke.ts   # real-chain smoke test
```

In the app (`/app`), MetaMask adds the testnet automatically; "Get test tokens" gives 1000 USDG + 2 of each stock once a day. Wallet gas comes from the faucet.

### Hosting (Cloudflare)

Step-by-step guide: [docs/DEPLOY_CLOUDFLARE.md](docs/DEPLOY_CLOUDFLARE.md). Web runs on Cloudflare Workers (OpenNext), the backend in Cloudflare Containers (`deploy/backend/`), the database on Neon.

### Mainnet

Before anything is deployed, two checks that send nothing to the real chain and need no key:

```bash
cd backend && node scripts/mainnet-preflight.ts                                   # addresses, pools and live liquidity for every accepted token
cd contracts && npx hardhat run scripts/rehearse-mainnet.ts --network mainnetFork  # full launch path on an in-memory copy of mainnet
```

The rehearsal deploys with the real USDG, stock tokens and Uniswap, deposits every asset through the real pools, hits the deposit caps, rents and refunds, hands admin to a multisig and checks the deployer is left with no role.

1. Generate the deployer and the four hot-wallet keys on the team's own hardware wallet / KMS (never reuse testnet keys). Store the deployer key in Hardhat's keystore: `cd contracts && npx hardhat keystore set DEPLOYER_PRIVATE_KEY`.
2. Copy `contracts/.env.mainnet.example` to `contracts/.env.mainnet`. Fill the role addresses (six different addresses: treasury, settler, bonus granter, oracle, rate setter, and the deployer) and the launch deposit caps `DEPOSIT_CAP_USDG` and `MAX_PURCHASE_USDG` (required). Review, set `CONFIRM_MAINNET=yes`, then `npm run deploy:mainnet`.
3. Point the backend at it (`.env.mainnet.example`): Postgres `DATABASE_URL`, real provider keys, `FAUCET_ENABLED` off, `COMMUNITY_ENABLED=false` at launch, an alert webhook. On mainnet the backend refuses to start with unsafe settings (mock provider, faucet, wrong or shared hot keys, no database, no alert webhook) and says which.
4. Run real rentals with small amounts. Check `GET /v1/admin/overview` (`x-admin-token`) for stuck jobs, hot-wallet gas and provider balances.
5. Hand admin roles to the multisig: `MULTISIG_ADDRESS=... npx hardhat run scripts/handover.ts --network robinhoodMainnet`. The script verifies onchain that the multisig holds every admin role and the deployer none, and refuses an address that is not a deployed contract.
6. Raise the caps from the multisig as confidence grows: `CreditVault.setDepositCap` / `setMaxPurchase`.
7. **Get an external audit of the contracts before taking real money.**

## Status

Working and tested locally: contracts (16 tests), full backend loop (21 e2e checks: deposits in USDG, ETH and all 8 stock tokens with credits equal to the reviewed quote, bonus, rent, metering, settlement, refunds, cancellation, out-of-credit stop, community node onboarding and payout, SDK, AI models paid per token from a locked budget, agent automation from one prompt), and the web app (`/app`) driven in a browser.

Live on Robinhood Chain testnet: all contracts deployed; smoke test passes 7 checks on real blocks (sign-in, faucet, 2 TSLA deposit credited exactly at the Review price, USDG and ETH deposits, H100 rent, stop, refund).

Mainnet (chain 4663): contracts deployed on 2026-12-21 with launch limits (total deposits $5,000, $100 per deposit, minimum $2). Addresses: `contracts/deployments/robinhoodMainnet.json`. Live at https://unitary.cloud (web) and https://api.unitary.cloud (backend), both on Cloudflare.

Not yet done: the node agent on a real GPU, admin and treasury on a multisig, and a contract audit.

## License and security

Proprietary, all rights reserved: see [LICENSE](LICENSE). To report a vulnerability, see [SECURITY.md](SECURITY.md).
