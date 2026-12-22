# Pay later: deposit UNTR, rent a GPU, pay what you used afterwards

A wallet deposits UNTR as collateral and rents GPUs straight against it, with no credits. When a rental stops, only the minutes it ran are owed. The wallet pays in USDG or in UNTR and gets 5% cashback in USDG for paying on time.

**Status on 2026-12-22: live on mainnet** at https://unitary.cloud/app (Rent tab and Pay later tab).

## Live facts

| | |
|---|---|
| PayLater contract | `0x2b2de9563f1dd5daff26810ea9d692dfcdf69537` (Robinhood Chain, 4663) |
| Admin and treasury | `0x0791591E2Dac15fA9c41970e4fC05CBb80Ba6749` |
| Terms signer | `0x21da6a798D09c09385186B9635cA2F937b1B2CAb` (the UNTR quote signer key in the backend) |
| Most one wallet may owe | $25 |
| Most owed over all wallets | $250 |
| Limit | 25% of the deposit's value (`PAYLATER_LTV_BPS`) |
| Due date | 14 days after the first unpaid rental |
| Cashback | 5%, in USDG, for paying before the due date |
| Late charge | 10% (`PAYLATER_LATE_BPS`), 3 days after the due date |
| UNTR floor | at least 100,000 UNTR deposited per dollar owed |
| Cashback pool | 30 USDG in the contract (checked 2026-12-22) |

## How a user uses it

1. **Deposit UNTR**: app → "Pay later" tab → enter an amount → Deposit. The UNTR stays the user's.
2. **Rent**: app → "Rent" tab → pick a GPU and the hours → choose "Pay later" → "Rent now, pay later". Nothing is paid up front. The chosen minutes are reserved against the limit.
3. **Stop** the machine in "My GPUs". Only the minutes it ran show up in the Pay later tab as "To pay". Unused minutes cost nothing.
4. **Pay** in the Pay later tab, one of three ways:
   - USDG: the 5% cashback is taken straight off the payment ($1.00 owed costs $0.95).
   - UNTR from the wallet, or UNTR from the deposit: at the live UNTR price. The 5% cashback is sent in USDG from the contract's cashback pool.
5. **Take the deposit back** any time nothing is owed and no pay-later machine is running.

What happens when a user does not pay:
- After the due date, pay-later machines are stopped and no new one starts. No cashback any more.
- 3 days later, UNTR worth what is owed plus 10% is taken from the deposit. The rest stays with the user.
- If the deposit does not cover it, all of it is taken and the wallet is blocked until the admin clears it.

## Example

| Step | Numbers |
|---|---|
| Deposit | UNTR worth $100 → limit $25 |
| Rent an A4000 for 10 hours | 180 CC ($1.80) reserved, $0 paid |
| Stop after 3 h 20 min | owes $0.60 |
| Pay in USDG on time | pays $0.57, keeps $0.03 |
| or pay in UNTR on time | pays UNTR worth $0.60, receives $0.03 USDG |

## How it works inside

- `PayLater` opens the job in `JobEscrow` itself, the way `AgentVault` does, and records whose job it is. It pays with bonus credit it grants to itself, so it holds the granter role on `BonusLedger`.
- When the job ends, `collect(jobId)` books what the job burned as the owner's debt. The backend calls it within about a minute; anyone may.
- Credits a job did not use stay in the contract and pay for the next rental, so they are granted once.
- No credits are minted and no USDG moves when renting. Payments in USDG and UNTR go to the treasury.
- Pay-later jobs are never auto-renewed.

## Safety limits

UNTR's price moves, so the limit and the UNTR price of a payment are signed by the backend, the way UNTR deposits are. The price used is the lower of what the amount would sell for now and its value at the 30-minute median price. The contract bounds the signed terms on its own:

| Limit | Meaning |
|---|---|
| `maxLine` | Most one wallet may owe |
| `maxOutstanding` | Most owed over all wallets. This is the most the platform can lose. |
| `minUntrPerUsdg` | Least UNTR deposited per dollar owed, whatever the signed price says |
| `term`, grace | A deposit can only be taken 3 days after the due date |
| `cashbackBps` | At most 20% |
| 15-minute terms | Signed terms expire; payment terms work once |

Rentals count against `BonusLedger.dailyGrantCap` (200,000 CC a day). An empty cashback pool never blocks a payment; the cashback is skipped.

**Open risks**
- There is no margin call. If UNTR falls more than 75% before a debt is due, the deposit is worth less than the debt and the platform loses the difference. Keep `maxOutstanding` small.
- The treasury pays GPU providers in dollars, so UNTR it receives has to be sold to cover that. The cashback comes out of the 20% margin.
- The contract has not had an outside audit.
- A machine only starts when the provider account (RunPod, Shadeform) has balance.

## Admin actions

All from the admin wallet, on the PayLater contract, for example through the block explorer's "Write contract" page.

| To do | Call |
|---|---|
| Add to the cashback pool | Send USDG to the PayLater address. No function call. |
| Take the cashback pool back | `withdrawCashbackPool(to, amount)`; amount in USDG base units (1 USDG = 1000000) |
| Change the limits or the cashback | `setLimits((maxLine, maxOutstanding, term, cashbackBps, minUntrPerUsdg))` |
| Stop new rentals | `pause()`. Paying, taking the deposit back and the forced exit keep working. |
| Start again | `unpause()` |
| Let a blocked wallet rent again | `clearBlock(user)` |

Operator view: `GET /v1/admin/overview` → `payLater` (outstanding, total deposited, cashback pool, wallets owing and overdue).

## What was tested

- Contract: 8 tests in `contracts/test/pay-later.test.ts`; the whole contract suite passes (52).
- Backend with a local chain: the "pay later" step in `backend/scripts/e2e.ts` (rent with no credits, stop, pay half in USDG and half in UNTR, cashback, an unpaid balance closed from the deposit). 22 e2e checks pass.
- The live contracts on an in-memory copy of mainnet: `cd contracts && LISTING_ID=<listing id> npm run rehearse:pay-later`. Real UNTR, real USDG, a real listing, the live JobEscrow. Nothing is sent to the real chain.
- Not tested yet: a rental from a real wallet on mainnet, and the two screens in a browser with a wallet.

## Code

| What | Where |
|---|---|
| Contract | `contracts/contracts/PayLater.sol` |
| Backend | `backend/src/services/paylater.ts`: limit, signed terms, UNTR payment quote, worker (books ended rentals, reminders, stops overdue machines, closes unpaid balances) |
| API | `GET /v1/paylater`, `POST /v1/paylater/line`, `POST /v1/paylater/repay-untr-quote`; `payLater` in `/v1/config`; jobs carry `viaPayLater` |
| Web | "Pay later" option in the Rent tab (`web/src/components/app/UnitaryApp.tsx`) and the "Pay later" tab (`web/src/components/app/PayLater.tsx`) |
| Deploy script | `contracts/scripts/deploy-pay-later.ts` |

## Deploying a new version

1. Fill the `PAYLATER_*` lines in `contracts/.env.mainnet`. `PAYLATER_SIGNER_ADDRESS` is `roles.quoteSigner` in the deployment file.
2. `cd contracts && CONFIRM_MAINNET=yes PAYLATER_REPLACE=yes npm run deploy:pay-later`
3. From the admin wallet, on BonusLedger: `grantRole(GRANTER_ROLE, <PayLater address>)`. The script prints the exact call.
4. Deploy the backend, then the web app. The backend takes about 5 minutes to switch to the new build.
5. Take the cashback pool out of the old contract and send it to the new one.

## Left to do

- The first version of this contract, `0x0f83687c416dee57ef2f5b5357873cf4cba682a1`, was never used but still holds the granter role on BonusLedger. The admin should call `revokeRole(GRANTER_ROLE, 0x0f83…82a1)` there.
- Adding time to a pay-later machine from "My GPUs" is not built; the user rents again instead.
- TaskRewards holds 0 USDG since its 30 USDG was moved to the cashback pool, so task rewards cannot be claimed until it is funded again.
