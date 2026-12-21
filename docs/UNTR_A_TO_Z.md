# UNTR: everything in one place

Status as of 21 December 2026. Everything here is on Robinhood Chain mainnet (chain 4663). This file replaces reading
`UNTR_DEPOSITS.md`, `UNTR_PAYOUTS.md` and `UNTR_LIVE.md` separately.

## 1. Where things stand

| Part | What it does | State |
|---|---|---|
| UNTR token | The official Unitary token | **Live**, trading |
| UNTR deposits | Burn UNTR, get CC plus a 10% bonus | Contract deployed, shown in the app, **cannot work yet** (two admin approvals missing) |
| UNTR payouts | GPU owners take earnings in UNTR | Contract deployed, shown as "Opening soon", **needs UNTR sent to it** |
| UNTR in the app | Logo, deposit option, payout card, credit history lines | **Live** |
| UNTR in the docs and stats | Docs page, public supply and burn counter | **Live** |
| Staking tiers, supplier boost | For UNTR holders | Planned, not built |

### What the team still has to do

Both steps need the admin wallet `0x0791591E2Dac15fA9c41970e4fC05CBb80Ba6749`. Its key is not in the repo, so nobody
else can do them.

**A. Open UNTR deposits: two approvals from the admin wallet**

The deposit contract is deployed but was never given the right to mint credits. Checked onchain on 21 December: both
rights are missing, and 0 UNTR has been burned. The app already offers UNTR on the Deposit tab, so today a user who
tries it gets a failed transaction (they keep their UNTR, nothing is lost).

Send these two calls from the admin wallet:

| Contract | Call |
|---|---|
| ComputeCredit `0xea54f58c35ee4524a6e72154ec12557967bc8996` | `grantRole(0x9f2df0fed2c77648de5860a4cc508cd0818c85b8b8a1ab4ceeef8d981c8956a6, 0x77c07b2e1d34ff6a2c1ff0d1e46b4a2989ece70c)` |
| BonusLedger `0x3b33550f000a9c09a3db60886e31191dc4dbfd57` | `grantRole(0x2dee5dd865e09c7ce6788d674a03682994f0b44339403ca07ac129a9de4bed6a, 0x77c07b2e1d34ff6a2c1ff0d1e46b4a2989ece70c)` |

The first is `MINTER_ROLE` (mint CC), the second is `GRANTER_ROLE` (grant the bonus). Then do one small real deposit
and check that the credits and bonus arrived and the UNTR supply fell.

**B. Open UNTR payouts: fund the payout contract**

Send UNTR to `0x0496c5f6eeae21a87f49d68678b27f18a71daf55`. On 21 December the treasury wallet held 0 UNTR, so it has
to be bought or moved there first. Nothing else is needed: once the contract holds UNTR the card in the app opens by
itself.

## 2. Addresses

| | Address |
|---|---|
| UNTR token | `0x638d22df6f049a1c56abe9ab0e72a561a14a8680` |
| UNTR deposits (`UntrVault`) | `0x77c07b2e1d34ff6a2c1ff0d1e46b4a2989ece70c` |
| UNTR payouts (`UntrPayout`) | `0x0496c5f6eeae21a87f49d68678b27f18a71daf55` |
| Admin and treasury | `0x0791591E2Dac15fA9c41970e4fC05CBb80Ba6749` |
| Quote signer (signs prices only, holds no funds) | `0x21da6a798D09c09385186B9635cA2F937b1B2CAb` |
| UNTR/ETH pool (Uniswap v4 pool manager) | `0x8366a39cc670b4001a1121b8f6a443a643e40951` |
| Pool id | `0x3e3f2c3eca89d3a1f14c7566f7f1a8055433d7a23eef7792af79fc4e0f92bf3d` |

Anyone can create a token with the same name. Only the token address above is ours.

## 3. The token

- ERC-20, fixed supply of 1,000,000,000 UNTR. The contract has no mint function, so the supply can only go down.
- Launched by the team on the Pons launchpad. It trades against ETH in one Uniswap v4 pool:
  https://ponsfamily.com/launchpad/0x638d22df6f049a1c56abe9ab0e72a561a14a8680
- Three other v4 pools for UNTR exist with fees above 80% and almost no liquidity. They are never used for pricing.
- Price on 21 December: about $0.0000126 per UNTR.

### UNTR and CC are different things

| | UNTR | CC |
|---|---|---|
| What it is | The Unitary token | The compute credit |
| Price | Set by the market, it moves | Fixed: 1 CC = $0.01 |
| How you get it | Buy it on the Pons launchpad, or take GPU earnings in it | Buy it in the app with USDG, ETH, stock tokens or UNTR |
| Used for | Trading, burning for credits, payouts to GPU owners | Paying for GPUs, AI agents and AI models |

## 4. How UNTR is priced (used by both deposits and payouts)

There is no swap inside our contracts. The backend works out the value and signs that number; the contract then uses
exactly the signed amount.

- The backend reads the pool price every minute and keeps the last 30 minutes.
- For every quote it takes the **worse of two prices for the user**: the price in the pool right now (including the
  price impact of that amount) and the 30-minute median price.
- 1% is taken off on top (covers the pool's own fee).
- ETH is converted to dollars through the same Uniswap v3 quoter the other deposits use.
- After a fresh backend start, no quote is given until 10 price samples exist (about 10 minutes).

Why: someone who pushes the price for a few minutes gains nothing. To move the median they would have to hold the
price for more than half the window.

Every quote is signed for one wallet, works once and expires in 2 minutes.

## 5. UNTR deposits: burn UNTR, get credits

### What the user does

1. Picks UNTR on the Deposit tab and enters an amount.
2. Clicks **Review**: sees the exact credits, the bonus, the price and a 2-minute countdown.
3. Signs one transaction.

The UNTR is **burned** straight from their wallet. The contract never holds it, so nobody can keep or sell it, and the
total supply falls with every deposit. The user receives CC at the reviewed value plus a **10% bonus**. The bonus is
compute-only: it cannot be sent, and it is used before normal CC.

### Limits (enforced by the contract)

| Limit | Launch value |
|---|---|
| Price ceiling | $0.00002 per UNTR: a quote valuing UNTR higher is refused |
| Smallest deposit | $1 (100 CC) |
| Largest deposit | $100, which is 11,000 CC with the bonus |
| Per day | $500, which is 55,000 CC with the bonus |
| In total | $2,000, which is 220,000 CC with the bonus |
| Bonus | 10% (can never be set above 30%) |

The admin can change them with `setLimits` and can pause the contract. The bonus also counts against the shared daily
bonus limit (200,000 CC a day).

### The cost to the team

Every credit minted from UNTR is unbacked: the UNTR is burned and no dollars come in, but the credits rent GPUs the
team pays for. So the caps above are the most this can cost, and they hold even if the quote signer key leaks.

Known and accepted: with community GPUs on (they are on in production), someone could deposit UNTR, rent their own
GPU and claim the earnings in USDG. The caps bound how much that can be.

## 6. UNTR payouts: GPU owners paid in UNTR

### What the GPU owner does

In the Earn tab there are three ways to take earnings: CC (+10%), USDG, and UNTR. **Claim UNTR** walks the wallet
through up to three confirmations:

1. Claim the earnings as USDG.
2. Approve the USDG for the payout contract (skipped when already approved).
3. Swap: the USDG goes to the treasury and the UNTR arrives in the wallet.

If they stop after step 1 nothing is lost: the USDG is in their wallet and they can finish later.

### How it works

- The live earnings contract (`PayoutVault`) only pays CC or USDG and cannot be changed, so UNTR is a second step in a
  new contract next to it.
- UNTR cannot be minted, so the contract pays from **its own UNTR balance, which the team funds**.
- The USDG handed in goes to the treasury. The treasury is selling UNTR at market price, not giving it away.
- **No bonus** on UNTR payouts.
- Only USDG a wallet really earned as a GPU owner can be converted: what it claimed from `PayoutVault`, minus what it
  already turned into UNTR, minus quotes it is still holding.

### Limits (enforced by the contract)

| Limit | Launch value |
|---|---|
| Price floor | $0.000006 per UNTR, about half the market price on the day: a quote selling UNTR cheaper is refused |
| Smallest payout | $1 |
| Largest payout | $100 |
| Per day | $500 |
| In total | Whatever UNTR the contract holds |

The admin can change them with `setLimits`, change the treasury address, pause, and take unused UNTR back with
`withdraw`. The deployer has no role. The contract cannot mint anything.

## 7. UNTR in the app and on the site

| Where | What |
|---|---|
| Credits tab, deposit panel | UNTR is a payment option with its own logo and Review screen |
| Earn tab | "Get paid in UNTR" card with the UNTR logo |
| Credits tab, credit history | "Bought with UNTR" with the amount burned, and "Bonus for paying with UNTR" |
| Docs | https://unitary.cloud/docs/untr (official address, UNTR and CC compared); "Getting paid" lists UNTR as "Opening soon" |
| Public stats | https://api.unitary.cloud/v1/stats: `untrSupply` and `untrBurned` |
| Operator view | `GET /v1/admin/overview`: `untr` (deposit caps used, the price the guard sees) and `untrPayout` (UNTR left, today's cap) |

## 8. How it was checked

| Part | Check | Result |
|---|---|---|
| Deposits | Contract rehearsal on a copy of mainnet (`npm run rehearse:untr`, 16 steps) | Passed |
| Deposits | Backend check on a copy of mainnet with the real pool (`backend/scripts/untr-fork-check.ts`, 8 steps) | Passed |
| Payouts | Contract tests (`contracts/test/untr-payout.test.ts`, 4 tests) | Passed |
| Payouts | Backend check on a copy of mainnet with the real pool (`backend/scripts/untr-payout-fork-check.ts`, 7 steps) | Passed |
| Both contracts | Source verified on Sourcify | Exact match |
| Deposits | A real deposit on mainnet | **Not done**: the contract cannot mint yet |
| Payouts | A real claim on mainnet | **Not done**: the contract holds no UNTR |

## 9. Where it is in the code

| Part | File |
|---|---|
| Deposit contract | `contracts/contracts/UntrVault.sol` |
| Payout contract | `contracts/contracts/UntrPayout.sol` |
| Deploy scripts | `contracts/scripts/deploy-untr.ts`, `contracts/scripts/deploy-untr-payout.ts` |
| Token and pool addresses | `contracts/scripts/payment-assets.ts` |
| Live addresses and limits | `contracts/deployments/robinhoodMainnet.json` |
| Pricing and deposit quotes | `backend/src/services/untr.ts` |
| Payout quotes and eligibility | `backend/src/services/untr-payout.ts` |
| Deposit quote route | `backend/src/services/payments.ts` (`quoteDeposit`, kind `untr`) |
| Payout quote route | `POST /v1/payouts/untr/quote` in `backend/src/api/server.ts` |
| Recording events | `backend/src/services/indexer.ts`, tables `untr_deposits` and `untr_payouts` |
| Backend setting | `UNTR_QUOTE_SIGNER_PRIVATE_KEY` (one key signs both kinds of quote), plus `UNTR_MEDIAN_WINDOW_MIN`, `UNTR_MIN_SAMPLES`, `UNTR_SAMPLE_INTERVAL_MS`, `UNTR_VALUE_HAIRCUT_BPS` |
| App: deposit | `web/src/components/app/Deposit.tsx` |
| App: payout card | Earn tab in `web/src/components/app/UnitaryApp.tsx` |
| App: history lines | `web/src/components/app/CreditHistory.tsx`, `backend/src/services/ledger.ts` |
| Logo | `web/public/tokens/untr.png`, `web/src/components/app/TokenLogo.tsx` |

## 10. Planned, not built

- Staking tiers for UNTR holders.
- A boost for GPU owners who hold UNTR. This needs a new earnings contract, because the live one has a single bonus
  for everyone.

*UNTR is a utility token for the Unitary platform. Nothing here is financial advice.*
