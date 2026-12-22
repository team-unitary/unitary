# Connect your AI editor to Unitary

Page: https://unitary.cloud/connect (Chinese: https://unitary.cloud/zh/connect)

This guide covers what the page does, the exact setup for every editor, what was tested on 2026-12-22, and what is left to check before the page is announced.

## 1. What it is

Unitary runs a public MCP server. Once an AI editor is connected to it, the assistant can look up live GPU prices, quote a rental and list AI models while you work.

| Fact | Value |
|---|---|
| Address | `https://unitary.cloud/mcp` |
| Transport | Streamable HTTP |
| Sign-in | None: no wallet, no API key, no OAuth |
| Price | Free |
| Local command | `npx -y @useunitary/mcp` (needs Node.js 20) |
| Registry name | `cloud.unitary/mcp` |
| Source | https://github.com/team-unitary/unitary-mcp |

The server is read-only. It cannot spend credits, start a machine or touch a wallet. Renting is done in the app, with the terminal agent (`npx @useunitary/agent@latest`) or with the SDK.

### The five tools

| Tool | What it returns |
|---|---|
| `list_gpus` | GPUs for rent right now, cheapest first, with filters for memory, price and name |
| `quote_rental` | The exact cost of one GPU for any number of minutes |
| `list_ai_models` | AI models you can call with credits, with the price per million tokens |
| `platform_stats` | Public usage numbers |
| `network_info` | The chain, its explorer, the contract addresses and the fixed credit price |

Prices are in Compute Credits (CC). 1 CC is always $0.01.

## 2. Setup for each editor

### Claude Code

```bash
claude mcp add --transport http unitary https://unitary.cloud/mcp
```

Run it inside your project. Add `--scope user` to have it in every project. Check with `claude mcp list`.

### Cursor

Press **Add to Cursor** on the page and confirm in Cursor. Or put this in `~/.cursor/mcp.json` (every project) or `.cursor/mcp.json` (one project):

```json
{
  "mcpServers": {
    "unitary": {
      "url": "https://unitary.cloud/mcp"
    }
  }
}
```

The button's link is `cursor://anysphere.cursor-deeplink/mcp/install?name=unitary&config=<base64 of {"url":"https://unitary.cloud/mcp"}, URL-encoded>`.

### VS Code

Press **Install in VS Code** on the page and confirm. Or run:

```bash
code --add-mcp '{"name":"unitary","type":"http","url":"https://unitary.cloud/mcp"}'
```

Or put this in `.vscode/mcp.json`:

```json
{
  "servers": {
    "unitary": {
      "type": "http",
      "url": "https://unitary.cloud/mcp"
    }
  }
}
```

It works with GitHub Copilot's agent mode.

### Claude (web and desktop)

Settings, then Connectors, then **Add custom connector**. Paste `https://unitary.cloud/mcp`.

### Windsurf

`~/.codeium/windsurf/mcp_config.json`:

```json
{
  "mcpServers": {
    "unitary": {
      "serverUrl": "https://unitary.cloud/mcp"
    }
  }
}
```

Save, then refresh the MCP servers in Windsurf.

### Codex CLI

`~/.codex/config.toml`:

```toml
[mcp_servers.unitary]
url = "https://unitary.cloud/mcp"
```

Check with `codex mcp list`. The "Auth: Unsupported" column is expected: the server has no sign-in.

### Gemini CLI

`~/.gemini/settings.json`:

```json
{
  "mcpServers": {
    "unitary": {
      "httpUrl": "https://unitary.cloud/mcp"
    }
  }
}
```

Check with `gemini mcp list`. In a folder Gemini does not trust yet, the server shows as "Disabled" until you trust the folder.

### Any other MCP client

Give it the address `https://unitary.cloud/mcp`. If it can only start a local program, use:

```bash
npx -y @useunitary/mcp
```

## 3. The setup prompt

Paste this into any AI editor and it adds the server itself:

> Add the Unitary MCP server to this editor. It is a remote server at https://unitary.cloud/mcp (Streamable HTTP, no key and no sign-in). Register it under the name "unitary" in this editor's MCP settings, then call its list_gpus tool and show me the five cheapest GPUs with 16 GB of memory or more, with the price per hour in dollars.

## 4. Check it works

Ask the assistant: **"What is the cheapest GPU on Unitary?"** It should call `list_gpus` and answer with a GPU and a price.

More questions to try:

- Which GPUs with 24 GB or more are free right now, cheapest first?
- What would 90 minutes on the cheapest 16 GB GPU cost me, in dollars?
- Which AI models can I call with credits, and which is cheapest per million tokens?
- Write a script that rents the cheapest 24 GB GPU for an hour with `@useunitary/sdk`.

## 5. Test results (2026-12-22)

All command-line tests ran against the live server, each in a throwaway settings folder.

| Client | What was tested | Result |
|---|---|---|
| MCP server | Handshake and tool list over HTTP | Pass: 5 tools |
| Claude Code | The page's command, then `claude mcp list` | Pass: "Connected" |
| Gemini CLI | The page's `settings.json`, then `gemini mcp list` | Pass: "Connected" (after trusting the folder) |
| Codex CLI 0.147 | The page's `config.toml`, then `codex mcp list` and `codex mcp get` | Config read correctly (streamable HTTP, enabled). No tool call was run. |
| VS Code 1.119 | `code --add-mcp` with the same JSON the button sends | Pass: VS Code wrote the same `mcp.json` as the page shows |
| `npx -y @useunitary/mcp` | Started locally, called `list_gpus` | Pass: live GPU data |
| Cursor button | Link opened, Cursor launched | Not confirmed: the install prompt was not seen |
| VS Code button | Not opened | Not tested |
| Claude connector | Not tested | Needs a signed-in Claude account |
| Windsurf | Not tested | Not installed on the test machine |

## 6. Before making it public

- [ ] Press **Add to Cursor**, confirm, and see "unitary" with 5 tools in Cursor Settings, MCP.
- [ ] Press **Install in VS Code**, confirm, and ask Copilot the test question.
- [ ] Add the address as a custom connector in Claude and ask the test question.
- [ ] Have someone with Windsurf try the config, or hide that tab until it is checked.
- [ ] Open the page on a phone and watch the terminal animation show a live price.

## 7. Where the code is

| What | File |
|---|---|
| The page | `web/src/components/landing/Connect.tsx` |
| Editor logos (Simple Icons, CC0) | `web/src/components/landing/editorMarks.ts` |
| Routes | `web/src/app/(en)/connect/page.tsx`, `web/src/app/zh/connect/page.tsx` |
| Hosted MCP server | `web/src/app/mcp` |
| Full MCP docs page | `/docs/mcp` (`web/src/components/docs/pages.tsx`) |

VS Code and Codex CLI use a plain line icon in the picker, because their logos are not in the open icon set. Drop in official SVG paths in `editorMarks.ts` under the keys `vscode` and `codex` to replace them.
