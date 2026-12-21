# UNTR: what was added on 21 December 2026

Everything here is on Robinhood Chain mainnet (chain 4663). UNTR deposits (burn UNTR, get credits) were built earlier
and are described in [UNTR_DEPOSITS.md](UNTR_DEPOSITS.md). This file covers what was added after that.

## Summary

| What | Status |
|---|---|
| "Get paid in UNTR" as a third payout choice for GPU owners, next to CC and USDG | Live in the app, shown as **Opening soon** |
| `UntrPayout` contract | Deployed and verified on mainnet, **holds no UNTR yet** |
| Backend pricing and signed quotes for UNTR payouts | Live |
| UNTR logo on the payout card | Live |
| UNTR purchases and UNTR bonus in the credit history | Live |

**The one step left:** send UNTR to the payout contract. Until it holds UNTR it cannot pay anyone, and the app keeps
showing "Opening soon". Once it is funded the option opens by itself.

```
UntrPayout   0x0496c5f6eeae21a87f49d68678b27f18a71daf55
UNTR token   0x638d22df6f049a1c56abe9ab0e72a561a14a8680
```

## 1. Get paid in UNTR

### What a GPU owner sees

In the Earn tab there are now three ways to take earnings:

| Choice | What they get |
|---|---|
| Get paid in CC (+10%) | Earnings plus a 10% bonus, as CC |
| Get paid in USDG | Earnings as stable dollars |
| Get paid in UNTR | Earnings as UNTR, at the live market price |

The UNTR card shows roughly how much UNTR the earnings are worth. Pressing **Claim UNTR** walks the wallet through up
to three confirmations:

1. Claim the earnings as USDG (the existing payout contract).
2. Approve the USDG for the UNTR payout contract (skipped when already approved).
3. Swap: the USDG goes to the treasury and the UNTR arrives in the wallet.

If the owner stops after step 1, nothing is lost: the USDG is in their wallet, and the app lets them finish the UNTR
step later.

### Why it is a second step

The live payout contract (`PayoutVault`) only pays CC or USDG and cannot be changed. So UNTR is done by a new contract
that sits next to it and never touches it.

### Where the UNTR comes from

UNTR has a fixed supply and cannot be minted. The payout contract pays from **its own UNTR balance, which the team
funds**. The USDG the owner hands in goes to the treasury, so the treasury is selling UNTR at market price, not giving
it away.

There is **no bonus** on UNTR payouts.

### How the price is set

The backend prices the UNTR and signs that number; the contract pays exactly the signed amount. The owner gets the
**lower** of:

- what the USDG would buy from the UNTR pool right now, including its own price impact, and
- its value at the median pool price of the last 30 minutes,

minus a 1% haircut. Because the lower number is used, pushing the UNTR price down for a moment does not get anyone
more UNTR.

### Who can use it

Only USDG a wallet really earned as a GPU owner. The backend signs a quote only for USDG the wallet claimed from
`PayoutVault`, minus what it has already turned into UNTR, minus quotes it is still holding. A wallet that just holds
USDG gets no quote.

### Safety limits (enforced by the contract)

A signed quote is not trusted on its own. Even if the signing key leaked, the contract allows at most:

| Limit | Launch value |
|---|---|
| Price floor | $0.000006 per UNTR (about half the market price on the day, which was about $0.0000126) |
| Smallest payout | $1 |
| Largest payout | $100 |
| Per day | $500 |
| In total | Whatever UNTR the contract holds |

Also:

- Each quote works once, only for the wallet it was signed for, and expires in 2 minutes.
- The contract can be paused.
- The contract cannot mint anything and holds no USDG.

### Who controls it

| Role | Wallet |
|---|---|
| Admin (limits, treasury address, pause, take unused UNTR back) | `0x0791591E2Dac15fA9c41970e4fC05CBb80Ba6749` |
| Treasury (receives the USDG) | `0x0791591E2Dac15fA9c41970e4fC05CBb80Ba6749` |
| Quote signer (signs prices only, holds no funds) | `0x21da6a798D09c09385186B9635cA2F937b1B2CAb`, the same signer UNTR deposits use |
| Deployer | No role on the contract |

### How to switch it on

1. Send UNTR to `0x0496c5f6eeae21a87f49d68678b27f18a71daf55` from any wallet. On the day this was written the
   treasury wallet held 0 UNTR, so the UNTR has to be bought or moved there first.
2. Nothing else. The backend sees the balance and the card changes from "Opening soon" to open.

To change the limits later, the admin wallet calls `setLimits`. To take unused UNTR back, the admin calls `withdraw`.

### How it was checked

- **Contract tests:** 4 tests (exact payout, quote rules, limits when the signer key leaks, admin-only actions). All
  33 contract tests pass.
- **Rehearsal on a copy of mainnet** with the real UNTR pool, 7 steps, all passed
  (`backend/scripts/untr-payout-fork-check.ts`). In it, $50 of earnings paid 3,953,107 UNTR; a 4x price dump did not
  raise the payout, and a 4x pump lowered it.
- **Source verified** on Sourcify (exact match).
- **Not done yet:** a real claim on mainnet, because the contract is empty.

## 2. UNTR in the rest of the app

- **Logo:** the "Get paid in UNTR" card shows the UNTR token logo (CC and USDG show theirs too).
- **Credit history** (Credits tab): a purchase made with UNTR shows as "Bought with UNTR" with the amount of UNTR
  burned, and its 10% bonus shows as "Bonus for paying with UNTR".
- **Docs:** the "Getting paid" page on unitary.cloud/docs lists UNTR as a third option, marked "Opening soon".

## 3. Where it is in the code

| Part | File |
|---|---|
| Contract | `contracts/contracts/UntrPayout.sol` |
| Contract tests | `contracts/test/untr-payout.test.ts` |
| Deploy script | `contracts/scripts/deploy-untr-payout.ts` (`npm run deploy:untr-payout`) |
| Address and limits | `contracts/deployments/robinhoodMainnet.json` (`UntrPayout`, `untrPayout`) |
| Pricing, quotes, eligibility | `backend/src/services/untr-payout.ts` |
| API | `POST /v1/payouts/untr/quote`; status inside `GET /v1/nodes`; operator view in `GET /v1/admin/overview` |
| Recording payouts | `backend/src/services/indexer.ts` (`UntrPayout.PaidInUntr`), table `untr_payouts` |
| Mainnet rehearsal | `backend/scripts/untr-payout-fork-check.ts` |
| App | Earn tab in `web/src/components/app/UnitaryApp.tsx` |

## 4. UNTR at a glance

| | Address | State |
|---|---|---|
| UNTR token | `0x638d22df6f049a1c56abe9ab0e72a561a14a8680` | Live, trading |
| UNTR deposits (`UntrVault`: burn UNTR, get CC +10%) | `0x77c07b2e1d34ff6a2c1ff0d1e46b4a2989ece70c` | Deployed; UNTR is offered on the Deposit tab |
| UNTR payouts (`UntrPayout`: earnings paid in UNTR) | `0x0496c5f6eeae21a87f49d68678b27f18a71daf55` | Deployed, waiting for UNTR |
