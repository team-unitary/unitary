# UNTR deposits: burn UNTR, get credits

Status (2026-12-21): **`UntrVault` is deployed on mainnet at `0x77c07b2e1d34ff6a2c1ff0d1e46b4a2989ece70c`, but the admin has
not granted its two roles yet (step 4 below), so deposits fail until then.** Everything about UNTR in one place:
[UNTR_A_TO_Z.md](UNTR_A_TO_Z.md).

## What it does

A holder picks UNTR on the Deposit tab, clicks Review and signs one transaction. `UntrVault` burns the UNTR straight
from their wallet (`burnFrom`, so the vault never holds any) and mints the reviewed number of CC, plus a bonus through
`BonusLedger` (compute-only, not transferable). UNTR's `totalSupply` falls by the deposit.

UNTR is mainnet only. There is no mock and no testnet version: everything is tested against the real token on a fork.

## How UNTR is priced

UNTR trades against ETH in one Uniswap v4 pool, created by the Pons launchpad
(`poolId 0x3e3f…bf3d`, in `contracts/scripts/payment-assets.ts`). Three other v4 pools exist with fees above 80% and
almost no liquidity; they are never used.

There is no swap, so the backend values the UNTR and signs that number (EIP-712, bound to the user, single use,
2-minute expiry). The value is the **lower** of:

1. what this exact amount would sell for in the pool right now (with its price impact), then ETH to USDG through the
   same Uniswap v3 quoter the other deposits use, and
2. the amount at the pool's **median price over the last 30 minutes** (sampled every minute, kept in the database).

Both are reduced by `UNTR_VALUE_HAIRCUT_BPS` (1%). A pump has to be held for more than half the window to move the
median, and a dump lowers the quote at once.

## What limits the damage (onchain, in `UntrVault.Limits`)

Every credit minted from UNTR is unbacked: the UNTR is burned and no USDG comes in, but the credits rent GPUs the team
pays for. So the caps are the treasury's maximum cost, and they hold even if the quote signer key leaks.

| Limit | Meaning |
|---|---|
| `maxCreditsPerUntr` | Price ceiling. A signed quote above it is refused. 0 closes deposits. |
| `maxCredits` | Most credits plus bonus from one deposit. |
| `dailyCap` | Most credits plus bonus per UTC day. |
| `totalCap` | Most credits plus bonus ever. |
| `bonusBps` | Bonus on top, at most 30%. |

The admin changes them with `setLimits` and can `pause`. The bonus also counts against `BonusLedger.dailyGrantCap`
(200,000 CC a day on mainnet), shared with the API-key bonus.

Known and accepted: with community GPUs on, someone could deposit UNTR, rent their own node and claim the supplier
share in USDG. The caps bound it; `COMMUNITY_ENABLED=false` (the launch setting) closes it.

## Going live

1. Rehearse: `cd contracts && npm run rehearse:untr` (16 steps on a fork) and the backend check in
   `backend/scripts/untr-fork-check.ts` (8 steps; needs a local fork node, see its header).
2. Have the contract reviewed. It can mint CC.
3. Generate a new key for the quote signer (not one of the four hot wallets). Put its address and the caps in
   `contracts/.env.mainnet` (see the example file), then `CONFIRM_MAINNET=yes npm run deploy:untr`. The deployer gets
   no rights on the vault. The script adds `UNTR`, `UntrVault` and the pool to `deployments/robinhoodMainnet.json`.
4. From the admin wallet, send the two `grantRole` calls the script prints (MINTER_ROLE on ComputeCredit, GRANTER_ROLE
   on BonusLedger). Until then the vault cannot mint.
5. Backend: set `UNTR_QUOTE_SIGNER_PRIVATE_KEY`, ship the new deployment file, redeploy. Quotes start once the price
   window has 10 samples (about 10 minutes).
6. Do one small real deposit. Check that `totalSupply` fell and the credits and bonus arrived.
7. Watch `GET /v1/admin/overview` → `untr`: credits issued today against the daily cap, and the price the guard sees.

Phase 2 (not built): staking tiers and the supplier boost. The boost needs a new `PayoutVault`, because the live one
reads a single global bonus.
