# Pay later: deposit UNTR, rent a GPU, pay what you used afterwards

A wallet deposits UNTR as collateral and rents GPUs straight against it, with no credits. When a rental stops, only the minutes it ran are owed. The wallet pays in USDG or in UNTR and gets cashback for paying on time. Updated 2026-12-22.

## How it works for a user

1. **Deposit UNTR** in the app's "Pay later" tab. The UNTR stays the user's.
2. **Limit** = 25% of what the deposit is worth (`PAYLATER_LTV_BPS`). A deposit worth $100 backs $25.
3. **Rent**: in the Rent tab choose "Pay later". Nothing is paid up front. The minutes chosen are reserved against the limit.
4. **Stop**: only the minutes the machine actually ran become the amount to pay. Unused minutes cost nothing.
5. **Pay** in USDG, in UNTR from the wallet, or in UNTR from the deposit. Part payments in USDG are allowed.
6. **Cashback in USDG**: paid before the due date, 5% comes back in USDG. A USDG payment is simply 5% smaller. A UNTR payment gets its 5% sent in USDG from the contract's cashback pool, so the pool must hold USDG (send USDG to the PayLater address; the admin can take it back with `withdrawCashbackPool`).
7. **Due date**: 14 days after the first unpaid rental. After it, pay-later machines are stopped and no new one starts.
8. **Not paid**: 3 days after the due date, UNTR worth what is owed plus 10% (`PAYLATER_LATE_BPS`) is taken from the deposit; the rest stays with the user. If the deposit does not cover it, all of it is taken and the wallet is blocked until the admin clears it.
9. **Take the deposit back** any time nothing is owed and no pay-later machine is running.

## How it works inside

- `PayLater` opens the job in `JobEscrow` itself, the way `AgentVault` does, and records whose job it is. It pays with bonus credit it grants to itself (it holds the granter role on `BonusLedger`).
- When the job ends, `collect(jobId)` books what the job burned as the owner's debt. The backend calls it; anyone may. Credits the job did not use stay in the contract and pay for the next rental, so they are granted once.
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

Rentals count against `BonusLedger.dailyGrantCap`. An empty cashback pool never blocks a payment; the cashback is skipped.

**Open risks**
- There is no margin call. If UNTR falls more than 75% before a debt is due, the deposit is worth less than the debt and the platform loses the difference. Keep `maxOutstanding` small at launch.
- The treasury pays GPU providers in dollars, so UNTR it receives has to be sold to cover that. The cashback comes out of the 20% margin.
- The contract has not had an outside audit.

## Code

| What | Where |
|---|---|
| Contract | `contracts/contracts/PayLater.sol` (8 tests in `contracts/test/pay-later.test.ts`) |
| Backend | `backend/src/services/paylater.ts`: limit, signed terms, UNTR payment quote, worker (books ended rentals, reminders, stops overdue machines, closes unpaid balances) |
| API | `GET /v1/paylater`, `POST /v1/paylater/line`, `POST /v1/paylater/repay-untr-quote`; `payLater` in `/v1/config` and in the admin overview; jobs carry `viaPayLater` |
| Web | "Pay later" option in the Rent tab (`UnitaryApp.tsx`) and the "Pay later" tab (`PayLater.tsx`) |
| e2e | step "pay later" in `backend/scripts/e2e.ts` |

## Deploy to mainnet

1. Fill the `PAYLATER_*` lines in `contracts/.env.mainnet`. `PAYLATER_SIGNER_ADDRESS` is `roles.quoteSigner` in the deployment file.
2. `cd contracts && CONFIRM_MAINNET=yes npm run deploy:pay-later`
3. From the admin wallet, on BonusLedger: `grantRole(GRANTER_ROLE, <PayLater address>)`. The script prints the exact call.
4. Deploy the backend, then the web app.

The first version of this contract (borrow a fixed amount, then rent) is at `0x0f83687c416dee57ef2f5b5357873cf4cba682a1` on mainnet. Nobody used it. After the new one is live, the admin should revoke its granter role on BonusLedger.

To stop new rentals: the admin calls `pause()` on PayLater. Paying, taking the deposit back and the forced exit keep working while paused.
