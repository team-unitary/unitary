# @useunitary/agent-kit

Give an AI agent GPUs.

Ready-made tools that let any LLM agent browse, rent, use and stop GPU machines on [Unitary](https://unitary.cloud), paid per minute from the agent's own wallet. Works with OpenAI, Anthropic, the Vercel AI SDK and anything else that speaks tool calling. Spending limits are built in, so the model can never lock more than you allow.

```ts
import { createUnitaryTools, toOpenAI, runOpenAIToolCalls } from "@useunitary/agent-kit";

const kit = createUnitaryTools({ unitary, maxSpendCC: 500 });      // at most $5, ever

const res = await openai.chat.completions.create({
  model: "gpt-…",
  messages,
  tools: toOpenAI(kit),
});
messages.push(res.choices[0].message, ...(await runOpenAIToolCalls(kit, res.choices[0].message.tool_calls)));
```

- **12 tools**: list GPUs, best GPU for a budget, quote, rent, host an agent, job status, extend, stop, balance, templates, AI models.
- **Hard limits**: a total budget, a cap per rental, an optional approval callback, and an allow-list of tools.
- **Read-only mode**: with no wallet, the kit only offers prices and availability. Nothing can be spent.
- **No dependencies.** It talks to a [`@useunitary/sdk`](https://github.com/team-unitary/sdk) client you pass in.
- **Errors go to the model, not to your process**: a failed call returns `{ error }`, so the agent can read it and adjust.

## Install

Needs Node.js 20 or newer.

```bash
npm install @useunitary/agent-kit @useunitary/sdk viem
```

## Set up

The agent needs a wallet with some credits (CC) and a little ETH for gas on Robinhood Chain. 1 CC is always $0.01. The quickest way to create and fund one is [`@useunitary/cli`](https://github.com/team-unitary/cli): `unitary wallet new`, then `unitary buy 10`.

```ts
import { Unitary } from "@useunitary/sdk";
import { createUnitaryTools } from "@useunitary/agent-kit";
import { createWalletClient, defineChain, http } from "viem";
import { privateKeyToAccount } from "viem/accounts";

const robinhoodChain = defineChain({
  id: 4663,
  name: "Robinhood Chain",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: { default: { http: ["https://rpc.mainnet.chain.robinhood.com"] } },
});

const unitary = new Unitary({
  api: "https://api.unitary.cloud",
  wallet: createWalletClient({
    account: privateKeyToAccount(process.env.UNITARY_PRIVATE_KEY as `0x${string}`),
    chain: robinhoodChain,
    transport: http(),
  }),
});
await unitary.signIn();                                   // one free signature

const kit = createUnitaryTools({
  unitary,
  maxSpendCC: 500,                                        // total budget: $5
  maxMinutes: 120,                                        // no rental longer than 2 hours
  sshPublicKey: process.env.SSH_PUBLIC_KEY,               // put on every machine it rents
});
```

Only want prices? Leave the wallet out. This kit cannot spend anything:

```ts
const kit = createUnitaryTools();                         // 5 read-only tools
```

## Use it with your model

### OpenAI and compatible APIs

Chat Completions, and anything that copies its format (OpenRouter, Groq, vLLM, Ollama, Unitary's own AI models):

```ts
import { toOpenAI, runOpenAIToolCalls } from "@useunitary/agent-kit";

const messages = [{ role: "user", content: "Rent the cheapest GPU with 24 GB for 30 minutes and give me the SSH command." }];

for (;;) {
  const res = await openai.chat.completions.create({ model, messages, tools: toOpenAI(kit) });
  const msg = res.choices[0].message;
  messages.push(msg);
  if (!msg.tool_calls?.length) break;                     // the model answered
  messages.push(...(await runOpenAIToolCalls(kit, msg.tool_calls)));
}
```

For the Responses API, use `toOpenAIResponses(kit)` and run each call with `kit.call(name, arguments)`.

### Anthropic

```ts
import { toAnthropic, runAnthropicToolUses } from "@useunitary/agent-kit";

const messages = [{ role: "user", content: "What does an H100 cost for 3 hours?" }];

for (;;) {
  const res = await anthropic.messages.create({ model, max_tokens: 1024, messages, tools: toAnthropic(kit) });
  messages.push({ role: "assistant", content: res.content });
  if (res.stop_reason !== "tool_use") break;
  messages.push({ role: "user", content: await runAnthropicToolUses(kit, res.content) });
}
```

### Vercel AI SDK

```ts
import { generateText, tool, jsonSchema, stepCountIs } from "ai";
import { toAiSdk } from "@useunitary/agent-kit";

const { text } = await generateText({
  model,
  tools: toAiSdk(kit, { tool, jsonSchema }),
  stopWhen: stepCountIs(10),
  prompt: "Start a Jupyter notebook on a 4090 for one hour.",
});
```

You pass the AI SDK's own `tool` and `jsonSchema`, so this package does not depend on it.

### Anything else

Every tool is plain data plus a function:

```ts
for (const t of kit.tools) console.log(t.name, t.description, t.parameters);   // JSON Schema
const result = await kit.call("unitary_quote", { gpu: "4090", minutes: 60 });  // never throws
```

## Or use the built-in agent loop

`runAgent` does the loop for you. Give it any OpenAI-style chat function; Unitary's own AI models fit directly, paid from the same wallet:

```ts
import { runAgent } from "@useunitary/agent-kit";

await unitary.ai.lock(300);                               // a $3 budget for the model itself

const result = await runAgent({
  kit,
  chat: (request) => unitary.ai.chat(request),
  model: (await unitary.ai.models())[0].id,
  prompt: "Find the cheapest GPU with at least 24 GB, rent it for 20 minutes with the jupyter template, and give me the link.",
  onStep: (step) => console.log(step.tool, step.result),
});

console.log(result.text);                                 // the model's answer
console.log(kit.spentCC);                                 // what it locked
```

| Option | Meaning |
|---|---|
| `kit` | From `createUnitaryTools`. |
| `chat` | `(request) => Promise<response>` in the Chat Completions format. |
| `model`, `prompt` | The model id and the task. |
| `system` | Replaces the default instructions (`DEFAULT_SYSTEM`), which tell the model to check prices first and to stop what it starts. |
| `history` | Earlier messages to continue from. |
| `maxSteps` | Most rounds of tool calls. Default 12. |
| `onStep` | Called after every tool call. |

It returns `{ text, steps, messages, finished }`. `finished` is `false` when the step limit was reached first.

## Tools

| Tool | Needs a wallet | What it does |
|---|---|---|
| `unitary_list_gpus` | no | GPUs on offer with live prices, cheapest first. Filters: search words, least memory, highest price. |
| `unitary_best_gpu_for_budget` | no | The strongest GPUs a budget can pay for, for a given time: most memory first, then cheapest. |
| `unitary_quote` | no | Exact cost of a rental, before spending anything. |
| `unitary_list_templates` | no | One-click setups: `jupyter`, `comfyui`, `llm`. |
| `unitary_list_ai_models` | no | Hosted AI models and their price per 1M tokens. |
| `unitary_balance` | yes | Credits in the wallet, and how much of the kit's limit is left. |
| `unitary_rent_gpu` | yes, **spends** | Rents a machine, waits until it runs, returns the job id and how to reach it (SSH, links). |
| `unitary_host_agent` | yes, **spends** | Runs a container image nonstop, for example a bot or another agent. |
| `unitary_list_jobs` | yes | The wallet's rentals and their status. |
| `unitary_job_status` | yes | One rental, with its access details while it runs. |
| `unitary_extend_job` | yes, **spends** | Adds prepaid minutes to a running rental. |
| `unitary_stop_job` | yes | Stops a rental. The unused minutes are refunded. |

The model picks a machine by words from its name (`"4090"`, `"h100"`), and the cheapest free match is used. Every tool has `readOnly` set, so you can filter on it.

## Keeping the agent inside its budget

A model that can spend money needs limits that do not depend on the model behaving. The kit enforces these in code, before any transaction is sent:

| Option | Default | What it does |
|---|---|---|
| `maxSpendCC` | `1000` ($10) | The most CC this kit may lock in total, across rentals and extensions. Once it is used up, spending tools return an error. |
| `maxMinutes` | `1440` (1 day) | The longest single rental or extension. |
| `approve(request)` | none | Called before every spend with the tool, GPU, minutes and exact cost. Return `false` to refuse. Ask a person here, or apply your own rule. |
| `allow` | all | Only these tools are offered. For example, leave out `unitary_host_agent`. |

```ts
const kit = createUnitaryTools({
  unitary,
  maxSpendCC: 200,
  approve: async ({ gpu, minutes, costUsd }) => (await askHuman(`Rent ${gpu} for ${minutes} min ($${costUsd})?`)) === "yes",
  allow: ["unitary_list_gpus", "unitary_quote", "unitary_rent_gpu", "unitary_job_status", "unitary_stop_job"],
});
```

Good to know:

- When a rented machine cannot start, it is refunded in full and `unitary_rent_gpu` tries up to two other free GPUs with at least the same memory and at most twice the price. Each try passes the same limit and the same `approve` callback. Pass `retry_other_gpus: false` to turn this off.
- `kit.spentCC` is what the kit has locked so far. Refunds for unused minutes are not subtracted, so the limit is a ceiling on what the agent can ever lock, not on the net cost. The one exception is a rental that never started: it is cancelled and refunded in full, and the kit gives its room back as soon as it sees that (in the rent call itself, or in `unitary_job_status`).
- The limit is counted per kit, in memory. A new process starts at zero, so keep only what you are willing to spend in the agent's wallet. That wallet balance is the outer limit.
- Credits for a rental are locked in an onchain escrow, not held by Unitary. A machine that never starts is refunded in full.
- If the agent crashes with a machine running, the machine stops by itself when its prepaid minutes run out, unless auto-renew was turned on. `unitary_rent_gpu` leaves auto-renew off unless the model asks for it; `unitary_host_agent` turns it on, because an agent is meant to stay up.

## Options

`createUnitaryTools(options)`:

| Option | Meaning |
|---|---|
| `unitary` | A signed-in `@useunitary/sdk` client. Leave it out for a read-only kit. |
| `api` | API address for the read-only tools. Default: the client's own, or `https://api.unitary.cloud`. |
| `maxSpendCC`, `maxMinutes`, `approve`, `allow` | The limits above. |
| `sshPublicKey` | Put on rented machines when the model does not give one. |
| `waitMs` | How long a rent waits for the machine. Default 10 minutes. `0` returns right after the payment. |
| `fetch` | Your own `fetch`, for tests or proxies. |

It returns `{ tools, spentCC, call(name, args) }`. `call` takes the arguments as an object or as the JSON string a model produces, checks them, and never throws.

## Related

- [`@useunitary/sdk`](https://github.com/team-unitary/sdk): the client this kit drives.
- [`@useunitary/cli`](https://github.com/team-unitary/cli): the same features from the terminal, and the quickest way to create and fund the agent's wallet.
- [`@useunitary/agent`](https://github.com/team-unitary/agent): a ready-made terminal agent built on this kit.
- [`unitary-mcp`](https://github.com/team-unitary/unitary-mcp): read-only GPU and price tools for MCP clients.
- Docs: https://unitary.cloud/docs

## Develop

```bash
npm install
npm run typecheck
npm test          # 17 tests
npm run build
```

## License

MIT. See [LICENSE](LICENSE).
