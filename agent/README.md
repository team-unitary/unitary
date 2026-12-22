# @useunitary/agent

An AI agent in your terminal that finds, rents and sets up GPUs for you on [Unitary](https://unitary.cloud).

Paste your Unitary API key, pick an agent, set a budget, and say what you want to run. The agent finds the strongest GPU your budget covers, asks you to approve the price, rents it and hands you the login.

```
 ██╗   ██╗███╗   ██╗██╗████████╗ █████╗ ██████╗ ██╗   ██╗
 ██║   ██║████╗  ██║██║╚══██╔══╝██╔══██╗██╔══██╗╚██╗ ██╔╝
 ██║   ██║██╔██╗ ██║██║   ██║   ███████║██████╔╝ ╚████╔╝
 ██║   ██║██║╚██╗██║██║   ██║   ██╔══██║██╔══██╗  ╚██╔╝
 ╚██████╔╝██║ ╚████║██║   ██║   ██║  ██║██║  ██║   ██║
  ╚═════╝ ╚═╝  ╚═══╝╚═╝   ╚═╝   ╚═╝  ╚═╝╚═╝  ╚═╝   ╚═╝
╭─────────────────────────────────────────────────────────╮
│ ✻ Unitary Agent v0.1.5                                  │
│ An AI agent that finds, rents and sets up GPUs for you. │
│ Paid per minute in Compute Credits. 1 CC = $0.01.       │
╰─────────────────────────────────────────────────────────╯

GPU Scout · anthropic/claude-fable-5.2 · budget $1 · /help for commands

● Tell me what you want to run and for how long. I will find the strongest GPU
  your budget covers, rent it and hand you the login.

❯ I want a notebook to fine-tune a small model for 30 minutes

● Find the best GPU for $1, 30 min, jupyter
  ⎿ 4 options; top: A100 80GB 80 GB at $1.68/h ($0.84 total)
╭────────────────────────────────────────────────────────────╮
│ Rent A100 80GB                                             │
│ A100 80GB · 30 min · 84 CC ($0.84)                         │
│ Locked onchain. Unused minutes are refunded when it stops. │
╰────────────────────────────────────────────────────────────╯
? Approve [y/N] y
● Rent the chosen GPU for 30 min with jupyter
  ⎿ job 3 running on A100 80GB, 84 CC ($0.84) locked
╭──────────────────────────────────────────────────────────╮
│ Job 3 is running on A100 80GB                            │
│ SSH      ssh root@203.0.113.7 -p 21085                   │
│ Jupyter  https://…/lab?token=…                           │
│ /ssh 3 to log in · /stop 3 when you are done             │
╰──────────────────────────────────────────────────────────╯
● Done. Job 3 is running on A100 80GB for 30 minutes (84 CC). Open the Jupyter
  link above; stop it with /stop 3 when you are finished.

❯ /stop 3
● Job 3 is stopping. Unused minutes go back to your wallet.
```

- **You set the ceiling.** The agent cannot lock more than the session budget, whatever it decides. That limit is enforced in code, not by asking the model nicely.
- **You approve every spend.** Each rental shows the machine, the minutes and the exact price first.
- **Your keys stay yours.** The private key is typed hidden, saved on your computer only, and never shown to the AI.
- **Per-minute billing.** Stop any time and the unused minutes are refunded.

## Install

Needs Node.js 20 or newer.

```bash
npm install -g @useunitary/agent
unitary-agent
```

Or run it once without installing:

```bash
npx @useunitary/agent
```

## What you need

| | What | Where it comes from |
|---|---|---|
| 1 | A **Unitary API key** (`uni_…`). It pays for the agent's own thinking from your AI budget. | The API keys tab at [unitary.cloud/app](https://unitary.cloud/app), or `unitary ai key` with [`@useunitary/cli`](https://github.com/team-unitary/cli). |
| 2 | A **wallet** with credits (CC) and a little ETH for gas on Robinhood Chain. It pays for the GPUs. | Create one in the agent, or use your own private key. Buy credits with `/buy` inside the agent. |

No API key? Press Enter at that step and the agent runs from your wallet's AI budget instead; it offers to lock one for you.

No wallet? Choose "Continue without a wallet" and the agent can still look up prices and availability. It cannot rent.

## First run

The agent walks you through five short steps, then remembers your answers for next time.

1. **Sign in.** Pick "Sign in with the browser": the agent shows a short code and opens unitary.cloud, you approve it there with your wallet, and the agent is signed in. Nothing to paste. Or paste an API key (each character shows as a dot), or use your wallet's AI budget.
2. **Wallet.** Create a new one, type your private key (hidden), or continue without one.
3. **Agent.** Pick one with the arrow keys.
4. **Model.** The AI model that drives the agent, with its price.
5. **Budget.** The most this session may lock for GPUs, in dollars.

Then just say what you want.

## Agents

| Agent | What it does |
|---|---|
| **GPU Scout** | Finds the strongest GPU your budget can pay for and gets it running. |
| **Notebook** | Starts JupyterLab with PyTorch on a GPU that fits your work. |
| **Image Studio** | Starts ComfyUI for image generation and gives you the link. |
| **Model Server** | Starts your own OpenAI-compatible API serving an open model. |
| **Agent Host** | Keeps your container image running nonstop, for a bot or another agent. |
| **Open Chat** | Answers questions about GPUs and prices, or follows your own instructions. |

Switch any time with `/agent`.

"Best GPU in your budget" means: every free machine whose full cost for the time you asked fits the budget, most GPU memory first, then cheapest. The agent then picks from that list to suit the work.

## Commands

Type `/` on the chat line and a list of commands opens under it. It narrows as you type, the arrow keys move in it, **Tab** fills in the highlighted command, **Enter** runs it and **Esc** closes the list.

Type these at the prompt. They run straight away and cost nothing.

| Command | What it does |
|---|---|
| `/gpus [search]` | GPUs on offer, cheapest first. |
| `/balance` | Credits, USDG and gas in the wallet, and how much of the budget is left. |
| `/buy <usd>` | Buys credits with USDG. 1 USDG is 100 CC. |
| `/jobs` | Your rentals. |
| `/access <job>` | SSH command and links of a running rental. |
| `/ssh <job>` | Opens an SSH session to it. |
| `/logs <job>` | The GPU's state and the end of the machine's newest log files, read over SSH. |
| `/stop <job>` | Stops a rental and refunds the unused minutes. |
| `/budget [usd]` | Shows or changes the session budget. |
| `/usage` | What the agent's own thinking has cost in this session, by model. |
| `/login` | Signs in with the browser instead of pasting an API key. |
| `/resume` | Goes back to an earlier conversation. |
| `/agent`, `/model` | Switch agent or model. |
| `/clear` | Forgets the conversation so far. |
| `/help`, `/exit` | |

When you leave, the agent tells you about anything it started that is still running and offers to stop it.

## One task, no questions

For scripts and CI, give the task with `-p`. The answer goes to stdout and the steps go to stderr.

```bash
export UNITARY_API_KEY=uni_…
export UNITARY_PRIVATE_KEY=0x…

unitary-agent -p "Start a Jupyter notebook on the best GPU for one hour" --agent notebook --budget 2 --yes
```

Without `--yes` nothing is rented: with nobody to ask, every spend is refused.

| Option | Meaning |
|---|---|
| `-p, --print "<task>"` | Do one task and exit. |
| `--agent <id>` | `scout`, `notebook`, `studio`, `llm`, `host` or `chat`. |
| `--model <id>` | The AI model that drives the agent. |
| `--budget <usd>` | The most this session may lock for GPUs. Default 5. |
| `--yes` | Approve spends inside the budget, and commands on your machines, without asking. |
| `--resume` | Start from your last conversation. |
| `--read-only` | No wallet: prices and availability only. |
| `--api <url>` | Another API address. |

| Variable | Meaning |
|---|---|
| `UNITARY_API_KEY` | Your API key, instead of pasting it. |
| `UNITARY_PRIVATE_KEY` | The wallet key, instead of the saved wallet. |
| `UNITARY_API` | Another API address. Default `https://api.unitary.cloud`. |
| `UNITARY_HOME` | Where the wallet and settings are kept. Default `~/.unitary`. |

## What the agent can and cannot do

**It can:** list GPUs and prices, find the best machine for a budget, rent a machine (with a Jupyter, ComfyUI or LLM setup), host a container, check, extend and stop your rentals, and read your balance.

**It can work on the machine too.** On a running rental the agent can run a shell command and send a file from your computer, over your own SSH. Say "install the requirements and start train.py" and it does it, one step at a time. You see every command and every file first, and nothing runs without your yes. This needs an SSH key on your computer when the machine is rented: `~/.ssh/id_ed25519`, `id_ecdsa` or `id_rsa`, or failing those any other key pair in `~/.ssh` (the agent says which one it uses). Files from `~/.unitary`, `~/.ssh`, `~/.aws`, `~/.gnupg` and `.env` files are never sent.

## Carry on later

Each conversation is saved on your computer as you go. `unitary-agent --resume` starts from the last one, and `/resume` inside lists the last ten. The saved conversation remembers the rentals it started, so the agent still offers to stop them when you leave. The count of what the session budget has locked starts again.

**It cannot:**

- lock more than the session budget in total, or rent for longer than one day at a time;
- spend without your approval (or without `--yes` in a script);
- see your private key or your API key. Signing happens on your computer; the model only ever sees tool results;
- move your credits to another wallet. There is no tool for that.

Credits for a rental are locked in an onchain escrow, not held by Unitary. A machine that never starts is refunded in full.

## Where things are saved

Everything is in `~/.unitary`, readable by your user only (mode `600`):

| File | Holds |
|---|---|
| `wallet.json` | The wallet's private key. **Back this up**: it is the only copy. It is the same wallet [`@useunitary/cli`](https://github.com/team-unitary/cli) uses. |
| `agent.json` | Your API key, and your last agent, model and budget. |
| `session.json` | The sign-in session, so you are not asked to sign again for 6 days. |
| `sessions/` | Your last 20 conversations, for `--resume`. A conversation can hold a machine's login link, so the files are private to your user. |

To sign out, delete the file. Keep only what you plan to spend in this wallet: it is a hot wallet on your disk.

## Troubleshooting

| Message | What to do |
|---|---|
| `The API key was rejected` | Check the key. To enter a new one, delete `~/.unitary/agent.json` and start again. |
| `The AI budget is used up` | Lock more: `unitary ai lock 200` with the CLI, or in the app. |
| `The agent's thinking is paid from an AI budget, and wallet … holds only 0 CC` | Paste an API key instead, or fund the wallet and buy credits first. |
| `the spend was not approved` | You answered no, or ran a script without `--yes`. |
| `this would lock … and only … of this agent's … limit is left` | Raise the budget with `/budget <usd>`. |
| `This wallet has no ETH` | Send the wallet a little ETH on Robinhood Chain for gas. |
| `unitary-agent needs a terminal` | It was started from a pipe. Use `-p "<task>"` for scripts. |

## Related

- [`@useunitary/cli`](https://github.com/team-unitary/cli): the same platform as plain commands (`unitary rent 4090 --hours 2`).
- [`@useunitary/agent-kit`](https://github.com/team-unitary/agent-kit): the tools this agent uses, for building your own.
- [`@useunitary/sdk`](https://github.com/team-unitary/sdk): the TypeScript client underneath.
- Docs: https://unitary.cloud/docs

## Develop

```bash
npm install
npm run typecheck
npm test          # 11 tests
npm run build     # writes dist/main.js
```

## License

MIT. See [LICENSE](LICENSE).
