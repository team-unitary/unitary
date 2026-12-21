# @unitary/mcp

An MCP server for Unitary. It lets an AI agent (Claude, Cursor, any MCP client) browse the GPUs, prices and AI models on Unitary.

**Status: step 1, read-only.** These tools need no wallet and cannot spend anything. Renting, buying credits and stopping jobs come next (wallet mode).

## Tools

| Tool | What it does |
|---|---|
| `list_gpus` | GPUs for rent right now, cheapest first, priced in CC and dollars. Filters: `search`, `minVramGb`, `maxCcPerHour`, `source`, `includeUnavailable`, `limit`. |
| `quote_rental` | Exact cost of one GPU for N minutes. Pass a `wallet` to see what its bonus credits cover. |
| `list_ai_models` | AI models callable with credits, with the price per million tokens. |
| `platform_stats` | Public usage numbers. |
| `network_info` | Chain, RPC, explorer, contract addresses, the fixed credit price. |

1 CC is always $0.01.

## Use it

**Hosted (no install):** the same tools are served at `https://unitary.cloud/mcp` (Streamable HTTP) by the web app, from `web/src/app/mcp/route.ts`.

```bash
claude mcp add --transport http unitary https://unitary.cloud/mcp
```

**Local (stdio):** needs Node 24 or newer. Until the package is on npm, point your MCP client at this folder:

```json
{
  "mcpServers": {
    "unitary": {
      "command": "node",
      "args": ["/absolute/path/to/compute/mcp/src/index.ts"]
    }
  }
}
```

With Claude Code:

```bash
claude mcp add unitary -- node /absolute/path/to/compute/mcp/src/index.ts
```

## Settings

| Variable | Default | Meaning |
|---|---|---|
| `UNITARY_API` | `https://api.unitary.cloud` | The Unitary backend to read from. Set it to a testnet or local backend (`http://localhost:8787`) to test. |

## Develop

```bash
npm run typecheck
npm test            # 10 tests, in-memory client against a fake API
npm run smoke       # starts the real stdio server and calls every tool against UNITARY_API
node scripts/smoke-http.ts https://unitary.cloud/mcp   # the same checks against the hosted endpoint
```

Layout: `src/api.ts` (public API client), `src/server.ts` (the tools), `src/index.ts` (stdio entry point).
