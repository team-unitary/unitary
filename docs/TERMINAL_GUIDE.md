# Unitary from the terminal

How to install and use everything Unitary offers without opening the web app: the terminal agent, the CLI, the
AI models API, the SDK and the agent kit. Written 2026-12-22 for these versions:

| Package | Version | What it is |
|---|---|---|
| `@useunitary/agent` | 0.1.5 | An AI agent in your terminal that finds, rents and sets up GPUs for you |
| `@useunitary/cli` | 0.1.1 | The `unitary` command: wallet, credits, rentals, AI models |
| `@useunitary/sdk` | 0.1.1 | The same actions from your own TypeScript or JavaScript code |
| `@useunitary/agent-kit` | 0.1.3 | Ready-made tools that let your own AI agent rent GPUs |

All of them need **Node.js 20 or newer** and talk to `https://api.unitary.cloud` (Robinhood Chain mainnet, chain
4663). Everything is paid in Compute Credits: **1 CC is always $0.01**.

## The short version

```bash
npx @useunitary/cli@latest wallet new        # 1. a wallet on this computer
#    send it USDG and a little ETH (for gas) on Robinhood Chain
npx @useunitary/cli@latest buy 10            # 2. 10 USDG becomes 1,000 CC
npx @useunitary/cli@latest ai lock 200       # 3. 200 CC for the agent's own thinking
npx @useunitary/agent@latest                 # 4. start the agent and say what you want
```

## What pays for what

Two different things cost credits, and they come from two different places.

| What | Paid from | How to fund it |
|---|---|---|
| The GPU machines you rent | Credits (CC) in your **wallet**, locked per rental | `unitary buy <usd>` |
| The agent's own thinking (AI model calls) | Your **AI budget**, a small amount of CC you lock once | `unitary ai lock <cc>`, or the AI models tab in the app |

A rental also needs a little **ETH** in the wallet for gas. Unused credits always come back: stop a rental and the
unused minutes are refunded, close the AI budget and what is left returns to the wallet.

## 1. The terminal agent

```bash
npm install -g @useunitary/agent      # installs the unitary-agent command
unitary-agent
```

Or without installing: `npx @useunitary/agent@latest`. Always write `@latest` with `npx`, otherwise it may run an
older copy from its cache.

### First run

The agent asks five things, then remembers them.

1. **Sign in.** Pick "Sign in with the browser": the agent shows a short code and opens `unitary.cloud`, where you
   approve it with your wallet. Nothing to paste. You can also paste a key that starts with `uni_` (each character
   shows as a dot), or run from your wallet's AI budget.
2. **Wallet.** Create a new one, type a private key (hidden), or continue without one (prices only).
3. **Agent.** Pick one with the arrow keys.
4. **Model.** The AI model that drives the agent, with its price.
5. **Budget.** The most this session may lock for GPUs, in dollars. Default 5.

Then say what you want in plain words, for example "start a Jupyter notebook on a 24 GB GPU for one hour".

### Getting an API key

1. Open `https://unitary.cloud/app` and connect your wallet.
2. Open the **API keys** tab, type a name and press **Create key**.
3. Copy the key (`uni_…`). It is shown once.

From the terminal instead: `unitary ai key my-laptop`. Keys made before 2026-12-22 start with `uk_` and still work.
A key can only call the AI models and spend from your AI budget. It cannot rent, stop or move funds.

### The six agents

| Agent | `--agent` | What it does |
|---|---|---|
| GPU Scout | `scout` | Finds the strongest GPU your budget can pay for and gets it running |
| Notebook | `notebook` | Starts JupyterLab with PyTorch |
| Image Studio | `studio` | Starts ComfyUI for image generation and gives you the link |
| Model Server | `llm` | Starts your own OpenAI-compatible API serving an open model |
| Agent Host | `host` | Keeps your container image running nonstop |
| Open Chat | `chat` | Answers questions about GPUs and prices |

### Commands inside the agent

Type `/` and a list opens under the line. It narrows as you type, the arrow keys move in it, **Tab** fills in the
highlighted command, **Enter** runs it and **Esc** closes the list.

| Command | What it does |
|---|---|
| `/gpus [search]` | GPUs on offer, cheapest first |
| `/balance` | Credits, USDG and gas in the wallet, and the budget left |
| `/buy <usd>` | Buy credits with USDG |
| `/jobs` | Your rentals |
| `/access <job>` | How to reach a running rental |
| `/ssh <job>` | Open an SSH session to it |
| `/logs <job>` | The GPU's state and the end of the machine's newest log files |
| `/stop <job>` | Stop a rental and refund the unused minutes |
| `/usage` | What the agent's own thinking has cost in this session |
| `/login` | Sign in with the browser |
| `/resume` | Go back to an earlier conversation |
| `/budget [usd]` | Show or change this session's GPU budget. Setting it starts the count again |
| `/agent`, `/model` | Switch agent or model |
| `/clear` | Forget the conversation so far |
| `/help`, `/exit` | |

### Working on the machine

The agent does not stop at renting. On a running rental it can run a shell command and send a file from your
computer, over your own SSH: "send train.py to the notebook, install the requirements and start it". Each command
and each file is shown first, and nothing runs without your yes. It needs an SSH key on your computer when the
machine is rented.

### Carry on later

`unitary-agent --resume` starts from your last conversation; `/resume` lists the last ten.

### One task, no questions (scripts and CI)

```bash
export UNITARY_API_KEY=uni_…
export UNITARY_PRIVATE_KEY=0x…

unitary-agent -p "Start a Jupyter notebook on the best GPU for one hour" --agent notebook --budget 2 --yes
```

The answer goes to stdout and the steps to stderr. Without `--yes` nothing is rented. `--read-only` runs with no
wallet at all (prices and availability only).

### The session budget

The budget is a ceiling on what the agent may lock for GPUs in one session. It is separate from your wallet balance:
adding credits does not raise it. A rental that never started is cancelled, refunded in full, and no longer counts.
To raise or reset it, type `/budget 10`.

## 2. The CLI

```bash
npm install -g @useunitary/cli        # installs the unitary command
unitary --help
```

### Look around (no wallet needed)

```bash
unitary gpus                    # everything on offer, cheapest first
unitary gpus 4090 --max-price 1.5
unitary quote a4000 --hours 2   # what a rental costs
unitary templates               # one-click setups: jupyter, comfyui, llm
unitary models                  # AI models and their price per 1M tokens
```

### Wallet and credits

```bash
unitary wallet new              # create a wallet on this computer
unitary wallet import           # or use an existing key (typed hidden)
unitary wallet show             # the address to send USDG and ETH to
unitary balance                 # credits, bonus credits, ETH for gas, USDG
unitary buy 10                  # 10 USDG -> 1,000 CC
unitary send 0xabc… 50          # send 50 CC to another wallet
```

### Rent a GPU

```bash
unitary rent a4000 --hours 1                    # the cheapest free GPU that matches
unitary rent 4090 --minutes 30 --template jupyter
unitary rent l4 --hours 2 --template llm --model <hugging face model id>
unitary jobs                                    # your rentals
unitary access 12                               # SSH command and links
unitary ssh 12                                  # open an SSH session
unitary topup 12 --hours 1                      # add time
unitary renew 12 on                             # top up by itself when time runs low
unitary stop 12                                 # stop, and refund the unused minutes
```

Billing is per started minute. If a machine never starts, the rental is cancelled and everything is refunded.

### Host an AI agent 24/7

```bash
unitary keys add openai                         # connect your own LLM key (optional)
unitary agent deploy ghcr.io/you/bot:latest --days 7 --env MODE=prod
```

### AI models

```bash
unitary ai lock 200             # lock 200 CC as your AI budget
unitary ai chat "Say hello" --model anthropic/claude-haiku-5.5
unitary ai key my-laptop        # a new API key (uni_…), shown once
unitary ai account              # budgets, usage and keys
```

Add `--json` to any command for machine-readable output, and `--yes` to skip the confirmation.

## 3. The AI models API

Any OpenAI-compatible client works. Two settings:

| Setting | Value |
|---|---|
| Base URL | `https://api.unitary.cloud/v1/ai` |
| API key | your `uni_…` key |

```bash
curl https://api.unitary.cloud/v1/ai/chat/completions \
  -H "Authorization: Bearer uni_…" \
  -H "Content-Type: application/json" \
  -d '{"model":"anthropic/claude-haiku-5.5","messages":[{"role":"user","content":"Hello"}]}'
```

```python
from openai import OpenAI

client = OpenAI(base_url="https://api.unitary.cloud/v1/ai", api_key="uni_…")
reply = client.chat.completions.create(
    model="anthropic/claude-haiku-5.5",
    messages=[{"role": "user", "content": "Hello"}],
)
print(reply.choices[0].message.content)
```

Streaming works (`"stream": true`). `GET /v1/ai/models` lists every model with its price in CC per million tokens.
Each request is charged to your AI budget; the API keys tab shows requests and credits used per key.

| Answer | Meaning |
|---|---|
| 401 `invalid_api_key` | The key is wrong or was deleted |
| 402 `no_budget` | No AI budget is locked, or it is used up: `unitary ai lock 200` |
| 404 `model_not_found` | Not a model id from `GET /v1/ai/models` |

## 4. The SDK

```bash
npm install @useunitary/sdk viem
```

```ts
import { Unitary } from "@useunitary/sdk";
import { createWalletClient, defineChain, http, parseUnits } from "viem";
import { privateKeyToAccount } from "viem/accounts";

const robinhoodChain = defineChain({
  id: 4663,
  name: "Robinhood Chain",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: { default: { http: ["https://rpc.mainnet.chain.robinhood.com"] } },
});

const u = new Unitary({
  api: "https://api.unitary.cloud",
  wallet: createWalletClient({
    account: privateKeyToAccount(process.env.UNITARY_PRIVATE_KEY as `0x${string}`),
    chain: robinhoodChain,
    transport: http(),
  }),
});
await u.signIn();                                   // one free signature, no gas

await u.buyCredits(parseUnits("10", 6));            // 10 USDG -> 1,000 CC
const gpus = await u.listings();
const job = await u.rent({ listingId: gpus[0].listingId, minutes: 60, kind: "gpu" });
const access = await u.waitUntilRunning(job.jobId); // SSH command and links
await u.stop(job.jobId);                            // unused minutes are refunded

const budget = await u.ai.lock(200);                // AI budget
const r = await u.ai.chat({ model: "anthropic/claude-haiku-5.5", messages: [{ role: "user", content: "hi" }] });
const key = await u.ai.createKey("my-app");         // uni_…, shown once
await u.stop(budget.jobId);                         // what is left comes back
```

## 5. The agent kit (for your own AI agent)

```bash
npm install @useunitary/agent-kit @useunitary/sdk viem
```

```ts
import { createUnitaryTools } from "@useunitary/agent-kit";

const kit = createUnitaryTools({ unitary: u, maxSpendCC: 500 });   // u: the signed-in SDK client from above
// kit.tools: 12 tools in the usual function-calling shape (list GPUs, best GPU for a budget, quote, rent,
// host an agent, job status, extend, stop, balance, templates, AI models). Hand them to your model, and run
// the calls it makes with:
const result = await kit.call("unitary_list_gpus", { min_vram_gb: 16 });
```

`maxSpendCC` is enforced in code before any transaction is sent, so the limit does not depend on the model
behaving. Without a wallet (`createUnitaryTools({})`) the kit offers prices and availability only.

## 6. The MCP server (Claude Code and other MCP clients)

No install: the tools are served at `https://unitary.cloud/mcp`.

```bash
claude mcp add --transport http unitary https://unitary.cloud/mcp
```

They read public data only (GPUs, prices, quotes, AI models, stats). They cannot spend credits or start a machine.

## Where things are saved

Everything is in `~/.unitary`, readable by your user only.

| File | Holds |
|---|---|
| `wallet.json` | The wallet's private key. **Back it up**: it is the only copy. The agent and the CLI share it |
| `agent.json` | Your API key and your last agent, model and budget |
| `session.json` | The sign-in session, so you are not asked to sign again for 6 days |

## When something goes wrong

| What you see | What it means | What to do |
|---|---|---|
| `That does not look like a Unitary API key` | The key does not start with `uni_` (or `uk_`) | Copy it again from the API keys tab. On agent 0.1.1, update: `npx @useunitary/agent@latest` |
| `The API key was rejected` | Wrong or deleted key | Make a new key, or delete `~/.unitary/agent.json` and start again |
| `The AI budget is used up: No active AI budget` | Nothing is locked for AI models | `unitary ai lock 200` |
| `this would lock … and only … of this agent's … limit is left` | The session budget is reached | `/budget <usd>` |
| A rental "could not start" | The provider had no machine. Everything was refunded | The agent tries up to two other GPUs with the same memory by itself, asking you each time |
| Still shows an old version | `npx` used its cache | `npx clear-npx-cache`, then `npx @useunitary/agent@latest` |
| A transaction fails with no gas | The wallet has no ETH | Send a little ETH on Robinhood Chain to `unitary wallet show` |

## Limits worth knowing

- RunPod and Shadeform machines are offered up to 24 GB of GPU memory. Community GPUs have no such limit.
- A wallet can have 10 API keys.
- An API key reaches the AI models only. Rentals, purchases and transfers always need the wallet.
