# Pay later: rent now, pay with USDG or UNTR later

A wallet stakes UNTR as collateral, borrows compute credits against it, uses them on GPUs and AI models, and pays the loan back in USDG or in UNTR. Status on 2026-12-22: built and tested on a local chain. **Not deployed to mainnet yet.**

## How it works for a user

1. **Stake UNTR** in the app's "Pay later" tab. The UNTR stays the user's.
2. **Credit line** = 25% of what the stake is worth (`PAYLATER_LTV_BPS`). A stake worth $100 backs $25 of loans.
3. **Borrow** credits for 1 to 30 days. They arrive at once as bonus credits: they pay for GPUs and AI models and cannot be sent or cashed out.
4. **Fee**: 1% per 30 days (`PAYLATER_FEE_BPS_PER_30D`), fixed when borrowing. A $20 loan for 15 days costs $0.10.
5. **Pay back** in USDG, in UNTR from the wallet, or in UNTR from the stake. The stake is locked while a loan is open and free again once it is paid. One loan per wallet at a time.
6. **Not paid**: after the due date there are 3 more days. Then UNTR worth what is owed plus 10% (`PAYLATER_LATE_BPS`) is taken from the stake; the rest stays with the user. If the stake does not cover it, all of it is taken and the wallet cannot borrow again until the admin clears it.

## Where the money goes

- A loan mints nothing and moves no USDG: the credits are bonus credits from `BonusLedger`.
- Repayments in USDG and in UNTR go to the treasury. UNTR taken from an unpaid loan goes to the treasury too.
- The treasury still pays the GPU providers in dollars, so UNTR it receives has to be sold to cover that.

## Safety limits

UNTR's price moves, so loan terms are signed by the backend, the way UNTR deposits are. The UNTR price used is the lower of what the amount would sell for now and its value at the 30-minute median price. The contract bounds the signed terms on its own:

| Limit | Meaning |
|---|---|
| One loan per wallet | No stacking loans on one stake |
| `minPrincipal`, `maxPrincipal` | Smallest and largest loan |
| `maxOutstanding` | Most lent at one time over all wallets. This is the most the platform can lose. |
| `maxFeeBps` | Ceiling on the fee |
| `maxTerm` | Longest term |
| `minUntrPerUsdg` | Least UNTR staked per dollar borrowed, whatever the signed price says |
| 15-minute terms | Signed terms expire, and each is bound to one wallet and one loan |
| Grace | A stake can only be taken 3 days after the due date |

Loans also count against `BonusLedger.dailyGrantCap`.

**Open risk:** there is no margin call. If UNTR falls more than 75% before a loan is due, the stake is worth less than the debt and the platform loses the difference. Keep `maxOutstanding` small at launch.

The contract has not had an outside audit.

## Code

| What | Where |
|---|---|
| Contract | `contracts/contracts/PayLater.sol` (9 tests in `contracts/test/pay-later.test.ts`) |
| Backend | `backend/src/services/paylater.ts`: line, signed terms, UNTR repay quote, worker for reminders and unpaid loans |
| API | `GET /v1/paylater`, `POST /v1/paylater/borrow-quote`, `POST /v1/paylater/repay-untr-quote`; `payLater` in `/v1/config` and in the admin overview |
| Web | `web/src/components/app/PayLater.tsx`, the "Pay later" tab (shown only when the backend has it on) |
| e2e | step "pay later" in `backend/scripts/e2e.ts` |

## Deploy to mainnet

1. Fill the `PAYLATER_*` lines in `contracts/.env.mainnet`. `PAYLATER_SIGNER_ADDRESS` is the address of the UNTR quote signer (`roles.quoteSigner` in the deployment file). Suggested start: min $5, max $25, outstanding $250, 30 days, 100000 UNTR per dollar.
2. `cd contracts && CONFIRM_MAINNET=yes npm run deploy:pay-later`
3. From the admin wallet, on BonusLedger: `grantRole(GRANTER_ROLE, <PayLater address>)`. The script prints the exact call.
4. Deploy the backend and the web app. The tab appears by itself.
5. Test with a small stake: borrow, rent, pay back in USDG and in UNTR.

To stop lending: the admin calls `pause()` on PayLater, or `setLimits` with `maxPrincipal` 0. Paying back and unstaking keep working while paused.
