# Agent automation

One prompt in, and an agent does the rest. The user writes what they want in plain words ("every morning at 9, tell me
the three cheapest GPUs with at least 24 GB"). The agent names the automation, picks the schedule, writes its own
instructions and then runs on that schedule. Results show in the app, in the alerts, and on a webhook if the prompt
gave one.

It is on wherever AI models are on (`AI_GATEWAY_API_KEY` set), and shows as the **Automation** tab in `/app`.

## How it works

1. **Create** (`POST /v1/automations`, body `{ prompt, timezone, model? }`). One planning call to the model returns a
   JSON plan: name, one-line summary, the task text for each run, a schedule, whether machines may be stopped, and a
   webhook if the prompt contained one. `readPlan` checks it. A request the agent cannot do comes back as a 422 with a
   sentence for the user, and nothing is created.
2. **Schedule.** Three kinds, in `services/schedule.ts`: once (an instant), interval (every N minutes), daily (times of
   day, optionally only some weekdays or days of the month). Wall-clock times are in the user's time zone, daylight
   saving included. No schedule in the prompt means "run once, now". An interval runs its first time right away.
3. **Scheduler.** `automationsTick` runs every `AUTOMATION_TICK_MS` (20 s) on the one backend instance with workers.
   It moves `next_run_at` on before a run starts, so a crash can never repeat a run in a loop. Runs missed while the
   backend was down are not replayed: the next one is counted from now. At most 4 runs are in flight at once.
4. **Run.** An agent loop of up to 8 model calls with these tools:

   | Tool | What it does |
   |---|---|
   | `fetch_url` | Reads a public web page or JSON/RSS feed (6 per run, text only, 12,000 characters) |
   | `gpu_prices` | The live GPU list with price per hour |
   | `my_account` | The owner's CC, bonus credits, running machines with minutes left, AI budget left |
   | `stop_machine` | Stops one of the owner's machines. Only offered when the plan says the prompt asked for it |
   | `prepare_rental` | Picks a GPU and a time (optionally Jupyter or ComfyUI) and leaves a ready rental for the owner to sign |
   | `prepare_purchase` | Picks how many credits to buy and a token the owner holds, and leaves the purchase for the owner to sign |
   | `prepare_extension` | Leaves "add N minutes to machine #X" for the owner to sign |
   | `remember` | A note (2,000 characters) handed to the next run |

   The last message is the result. A watch with nothing to tell replies `NOTHING_TO_REPORT`: the run is saved as
   `quiet` and no alert is sent.
5. **Delivery.** The result is saved on the run, added to the wallet's notifications, and posted as
   `{ text, content }` (Slack and Discord both read it) to the webhook, if any.

## The agent does the work, the owner only signs

The agent cannot sign, so it cannot rent. Instead it does everything up to the signature: compares prices, picks the
machine and the time, checks that the chain would accept the listing and that the balance is enough, and records a
proposal (`automation_proposals`). The owner gets an alert and sees it at the top of the Automation tab under
"Waiting for your signature" with the cost at today's price. **Sign and rent** runs the normal rental from their
wallet (`POST /v1/specs`, allowance, `JobEscrow.openJob`, or `topUp` for more time), then marks the proposal signed.
Nothing is spent before that. A proposal lasts 24 hours; one automation keeps one open proposal of each kind, so an
hourly agent that reaches the same conclusion again neither piles them up nor alerts twice.

Buying credits works the same way (`prepare_purchase`, proposal kind `buy`). A deposit quote only lives two minutes,
so the proposal stores the intent (credits and token), not a quote. When the owner presses **Sign and buy** the app
asks `POST /v1/automations/proposals/:id/quote` for a fresh quote (token amount = credits at the price right now plus
1%, so slippage still leaves at least the credits asked for) and sends that transaction, with the usual guaranteed
minimum. The agent refuses a token the owner does not hold enough of.

## Spending limit: the agent rents with no signature

`AgentVault` (`contracts/contracts/AgentVault.sol`) is the agent's spending limit. The owner deposits CC into it once
(**Automation → Agent spending limit → Add to limit**); that deposit is the limit. Inside it, `prepare_rental` and
`prepare_extension` do the thing at once: the backend's agent key calls `rentFor(owner, listing, minutes, specRef)` or
`topUp(jobId, minutes)`, the vault opens the job in `JobEscrow` and takes the cost off the owner's balance. Above the
limit the agent falls back to preparing the rental for a signature. At most two unsigned rentals or extensions per run.

What the agent key can and cannot do is fixed in the contract:

- It can only turn an owner's balance into a rental for that same owner. It cannot withdraw, send or reassign credits,
  and one owner's balance never pays for another's job (the vault approves the escrow only for the length of a call).
- What a job does not use returns to the owner's balance (`collect(jobId)`, callable by anyone once the job ended; the
  backend does it within a tick).
- The owner can `withdraw` at any time. There is no pause and no admin path to balances. The owner can also
  `requestClose` / `forceClose` an agent job through the vault, the same exit `JobEscrow` gives.

Onchain the vault is the job's `user`; the indexer records the owner from the spec the backend registered
(`jobs.via_agent`). Auto-renew of such a job also draws on the limit. It needs no role on any other contract, so it
is added to a live deployment with `npm run deploy:agent-vault:testnet` / `:mainnet` (`CONFIRM_MAINNET=yes`), which
writes `AgentVault` into the deployment file; the feature is hidden on a network without it. An automation may use
the limit only when the owner's own request asked to rent or keep a machine running (`can_spend`); the others only
prepare. The contract is new and not externally audited: 5 tests in `contracts/test/agent-vault.test.ts`, internal
review and open findings in `docs/AGENT_VAULT_REVIEW.md`.

Giving the platform a user's private key was considered and rejected: the backend would hold the whole wallet
(credits, ETH, stock tokens) of every user.

## Money

- Every model call goes through `aiComplete` in `services/ai.ts`: reserved and charged against the wallet's locked AI
  budget, at the same price as the AI models tab (gateway cost + `MARGIN_BPS`). Usage rows carry `run_id`, so each run
  shows its exact cost.
- An automation cannot spend more than the owner locked. It cannot move CC, rent, or sign: those need the wallet.
- A run is stopped at about `AUTOMATION_MAX_CC_PER_RUN` (25 CC).
- Budget empty: the automation is paused with reason `budget` and the owner is alerted. Three failed runs in a row
  pause it with reason `failures`.

## Safety

- **The agent's web access cannot reach our own network.** `services/safe-http.ts` allows only http(s) on ports 80 and
  443, and checks every address a name resolves to inside the connection's own DNS lookup, so a name cannot pass the
  check and then connect somewhere private. Redirects are followed by hand and checked the same way.
- **Web pages are data.** The run prompt says so, and the tools that act are few: stopping the owner's own machine
  (refund of unused credits, offered only when the prompt asked) and a note. The webhook is fixed when the automation
  is created and must appear word for word in the user's prompt; a URL the model invents is dropped.
- The webhook URL is stored encrypted and only its host is shown back.
- Limits: `AUTOMATION_MAX_PER_WALLET` (10), `AUTOMATION_MIN_INTERVAL_MIN` (15), 10 create/run calls a minute per wallet.

## API

| Call | What |
|---|---|
| `GET /v1/automations` | The wallet's automations with their last run, AI budget left, models, limits |
| `POST /v1/automations` | Create from a prompt |
| `GET /v1/automations/:id/runs` | Last 30 runs: result, tools used, cost |
| `POST /v1/automations/:id/run` | Run now (the schedule does not change) |
| `POST /v1/automations/:id/status` | `{ status: "active" \| "paused" }` |
| `DELETE /v1/automations/:id` | Delete |
| `POST /v1/automations/proposals/:id/quote` | A prepared purchase priced now: the deposit transaction to sign |
| `POST /v1/automations/proposals/:id` | `{ status: "signed" \| "dismissed", jobId? }`: the owner signed it in the app, or said no |

`GET /v1/automations` also returns `proposals`: what is waiting for a signature, priced now.

SDK: `unitary.automations.create / list / runs / runNow / pause / resume / delete / proposals / approve / dismiss /
limit / addLimit / takeBackLimit`
(`approve(id)` is the signature: it opens the rental or adds the time from the SDK's wallet). `/v1/config` has
`automations: true` where the feature is on, and the admin overview has an `automations` block.

## Code

- `backend/src/services/automations.ts` (planner, run loop, tools, scheduler, API views)
- `backend/src/services/schedule.ts`, `backend/src/services/safe-http.ts`
- `backend/src/schema.sql`: `automations`, `automation_runs`, `ai_usage.run_id`
- `web/src/components/app/Automations.tsx`; docs page `/docs/automation` (English and Chinese)

## Tests

- `backend/test/automations.test.ts`: time zones and next-run maths, plan checks, the web guard, page-to-text.
- `backend/scripts/e2e.ts`, step "agent automation": one prompt creates it, the run uses tools and stops a machine,
  the cost lands on the AI budget, the note reaches the next run, refusals, pause and resume, a quiet watch, and the
  pause when the budget is gone.

- `npm run automation:live` (in `backend/`, key in `backend/.env.ai`): seven real prompts against the real gateway on
  a local chain, including "find the cheapest 24 GB GPU and get it ready" followed by the signature. Passed on
  2026-12-22 with Claude Haiku 5.5; the whole run used 1.62 CC of AI budget. For a chain on
  another port: `LOCAL_RPC_URL=... npm run deploy:local`, then `RPC_URL=... PORT=... npm run automation:live`.

## Not done yet

- No web search tool: the agent needs a URL it knows or can work out.
- Buying credits always needs the owner's signature: the agent has no way to move the owner's tokens.
- Unsigned renting works only on a network where `AgentVault` is deployed, and bonus credits are not used for it.
- Editing a prompt means deleting the automation and creating it again.
