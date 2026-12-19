# Unitary handover

Status as of 2026-12-20. Everything below is in this repo; secrets are not (see "Secrets").

## What is built

| Part | Status |
|---|---|
| Smart contracts (`contracts/`) | Done. 16 tests pass. Deployed on Robinhood Chain **testnet**. |
| Backend API + workers (`backend/`) | Done. 15-step end-to-end test passes on a local chain; 7-step smoke test passes on real testnet. |
| Web app (`web/`, route `/app`) | Done: wallet connect, buy credits (Review screen with locked price), send CC, rent GPU, my jobs, API keys, earn (list your GPU). Landing page at `/`. Restyle pending (the team will give a reference site; copy style only). |
| SDK (`sdk/`) | Done, used by the e2e test. Not published to npm yet. |
| Node agent (`node-agent/`) | Done in dry-run. Not yet run on a real GPU box. |

### What a user can do today on testnet

1. Connect a wallet (MetaMask adds Robinhood Chain testnet automatically) and sign in with one free signature.
2. **Get test tokens** gives 1000 USDG + 2 of each stock token, once a day.
3. Buy credits with USDG, ETH or any of the 8 stock tokens. Review shows the live price (copied from mainnet Uniswap every 5 min), the credits, the guaranteed minimum, and how many GPU hours that buys. One transaction; credits arrive in the same block and equal the Review number.
4. Rent a GPU, see SSH/Jupyter access, stop it, get unused minutes refunded. **On testnet GPUs come from a mock provider** until real RunPod/Shadeform keys are added.
5. Connect an LLM key for a bonus, send CC to another wallet, register a GPU as a supplier.

## Testnet deployment (live)

- Chain: Robinhood Chain testnet, id 46630, RPC `https://rpc.testnet.chain.robinhood.com`, explorer `https://explorer.testnet.chain.robinhood.com`.
- Contract addresses: [contracts/deployments/robinhoodTestnet.json](../contracts/deployments/robinhoodTestnet.json).
- Backend wallets (testnet only, keys are in the gitignored `.env.testnet` files on the founder's Mac):

| Role | Address |
|---|---|
| Deployer + testnet treasury | `0x6Ca0Cb305600A251A222b6AB82f93135254BD13C` |
| Settler | `0x556F3669634DE2A0b5e45Cf16Ff2bF366b220BC7` |
| Bonus granter | `0x3cEf47e38b85784E2E49fbFA49037c917197882d` |
| Oracle | `0xB6e27C138acdc981ff1ef2A38e65edFE77102293` |
| Rate setter | `0x9f22a02Fd46Fc2F39846c9C72DaB62DdF6efb049` |

Gas for these comes from https://faucet.testnet.chain.robinhood.com. 0.001 ETH lasts each hot wallet a long time.

## Run it on your machine

Needs Node 24+. From the repo root: `npm install`.

**Option A: against the live testnet.** You need the two `.env.testnet` files. Either get them from the founder through a password manager, or make your own fresh testnet setup (new wallets, new contract deploy, about 0.01 testnet ETH):

```bash
node backend/scripts/testnet-setup.ts
```

Then follow README → "Testnet (live)". Run the backend:

```bash
cd backend && npm run testnet
```

And the web app (points at `http://localhost:8787` via `web/.env.local`; copy `web/.env.example` first):

```bash
cd web && npm run dev
```

**Option B: fully local** (Hardhat chain, mock everything): README → "Run it locally". This is also how the e2e test runs.

## Where each part gets deployed

| Part | Where it runs | Notes |
|---|---|---|
| Contracts | Robinhood Chain (testnet now, mainnet at launch) | Deployed once from a laptop with Hardhat. Not hosted anywhere. |
| Web (`web/`) | **Cloudflare** (Workers, Next.js via the OpenNext adapter) | `cd web && npm run deploy`; needs `NEXT_PUBLIC_API_URL` (backend URL) in `web/.env.production`. Domain e.g. `app.<domain>`. |
| Backend (`backend/`) | **Cloudflare Containers**, set up in `deploy/backend/` | A long-running Node process: API + background loops (indexer, metering every minute, settlement, provider sync), so it cannot run on plain Workers. A Worker forwards every request to one container and a 1-minute cron keeps it awake. `cd deploy/backend && npm run deploy`. Domain e.g. `api.<domain>`; `PUBLIC_ORIGIN` = the web domain. |
| Database | Hosted **Postgres** (e.g. Neon or Supabase) | Set `DATABASE_URL`. Schema is created automatically on start. (Locally it uses embedded PGlite instead.) |
| Secrets | Backend host's secret store | The hot-wallet keys, `SESSION_SECRET`, `KEY_ENCRYPTION_KEY`, `KEY_HASH_PEPPER`, `ADMIN_TOKEN`, provider API keys. Never in git. |
| Node agent | Suppliers' own GPU machines (Docker) | Suppliers run the command shown in the app's Earn tab. |
| Alerts | A Slack/Discord webhook | `ALERT_WEBHOOK_URL`: low provider balance, etc. |

Full steps: [DEPLOY_CLOUDFLARE.md](DEPLOY_CLOUDFLARE.md). The container image includes `contracts/abi` and `contracts/deployments` (packed by `deploy/backend/bundle.ts`). Tested without Cloudflare: the bundled backend on Postgres passes the 7 testnet smoke checks, and the web app's Cloudflare build serves `/` and `/app` in the local Workers runtime. The first real `wrangler deploy` (needs Docker + a Cloudflare account) has not been run yet.

## What is left, in order

1. **Real GPU providers.** Create company RunPod and Shadeform accounts (team accounts, small prepaid balance, auto top-up). Put the keys in `backend/.env.testnet` (`PROVIDERS=mock,community,runpod,shadeform`). Then rent the cheapest GPU for 2–3 minutes and check SSH works and billing stops on stop. Things not yet confirmed without a live key: RunPod capacity error formats and the v2 catalog with a standard key; `balanceUsd()` via GraphQL `myself { clientBalance }`; Shadeform firewall rules, tags and 409 handling; Shadeform SSH user is `shadeform`.
2. **Hosting on Cloudflare**: follow [DEPLOY_CLOUDFLARE.md](DEPLOY_CLOUDFLARE.md), then tick every item in its Step 4 checklist on the hosted testnet app.
3. **Website restyle** from the team's reference site (style only).
4. **Node agent** on one real GPU box, end to end.
5. **Security before real money:** external audit of the contracts, deposit caps at launch, admin roles handed to a multisig (`contracts/scripts/handover.ts`).
6. **Mainnet:** new keys generated by the team (hardware wallet / KMS), `contracts/.env.mainnet` from the example, `CONFIRM_MAINNET=yes`, deploy, point the backend at `robinhoodMainnet.json`, `FAUCET_ENABLED=false`, real treasury multisig. Stock tokens and Uniswap addresses for mainnet are already in `contracts/scripts/payment-assets.ts`.

## Secrets

Nothing secret is in this repo. What exists and where:

- `contracts/.env.testnet`, `backend/.env.testnet`: testnet keys and secrets, on the founder's Mac only. Share through a password manager if needed, or generate new ones.
- Provider API keys: each person should be invited to the RunPod/Shadeform team accounts instead of sharing keys.
- Mainnet: not created yet. Generate on hardware wallets / KMS when the time comes.
