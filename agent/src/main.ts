#!/usr/bin/env node
// unitary-agent: an AI agent in your terminal that finds, rents and sets up GPUs on Unitary for you.
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { createUnitaryTools, type Chat, type Kit, type Message, type SpendRequest } from "@unitary/agent-kit";
import { UnitaryError, type AiModel } from "@unitary/sdk";
import { erc20Abi, formatEther, formatUnits, parseUnits } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { agentById, AGENTS, systemPrompt, type AgentDef } from "./agents.ts";
import { apiBase, connect, publicApi, type Client } from "./client.ts";
import { accessLines, chatWithKey, ChatError, toolSummary, toolTitle, turn, type TurnHooks } from "./engine.ts";
import { ago, listHistory, newSessionId, saveHistory, titleOf, type SavedSession } from "./history.ts";
import { openBrowser, startLogin, waitForLogin } from "./login.ts";
import { findSshKey, LOGS_COMMAND, machineTools, runSsh, sshArgs, type MachineRequest } from "./machine.ts";
import { metered, usageLines, type Price, type Usage } from "./usage.ts";
import { isApiKey, loadKey, loadSettings, normalizeKey, saveKey, saveSettings, UsageError, walletPath } from "./store.ts";
import { ask, askLine, askSecret, banner, box, c, Cancelled, confirm, isTTY, out, select, spinner, toolLine, wrap, type SlashCommand } from "./ui.ts";

declare const __VERSION__: string;
const VERSION = typeof __VERSION__ === "string" ? __VERSION__ : "dev";

const HELP = `unitary-agent ${VERSION}: an AI agent in your terminal that finds, rents and sets up GPUs on Unitary.

  unitary-agent                      start it; it walks you through the setup
  unitary-agent --resume             carry on with your last conversation
  unitary-agent -p "<task>" --yes    do one task and exit (for scripts)

Options
  --agent <id>     ${AGENTS.map((a) => a.id).join(", ")}
  --model <id>     the AI model that drives the agent (see /model inside)
  --budget <usd>   the most this session may lock for GPUs (default 5)
  --yes            approve spends inside the budget, and commands on your machines, without asking
  --resume         start from your last conversation (see /resume inside for older ones)
  --read-only      no wallet: prices and availability only
  --api <url>      another API (or UNITARY_API)
  --help  --version

Environment
  UNITARY_API_KEY       your Unitary API key (uni_…), instead of pasting it
  UNITARY_PRIVATE_KEY   the wallet key, instead of the saved wallet
  UNITARY_HOME          where the wallet and settings are kept (default ~/.unitary)

Docs: https://unitary.cloud/docs`;

const COMMANDS = `Commands
  /gpus [search]    GPUs on offer, cheapest first
  /balance          credits, USDG and gas in the wallet, and the budget left
  /buy <usd>        buy credits with USDG (1 USDG = 100 CC)
  /jobs             your rentals
  /access <job>     how to reach a running rental
  /ssh <job>        open an SSH session to it
  /logs <job>       the GPU's state and the end of the machine's newest log files
  /stop <job>       stop a rental and refund the unused minutes
  /budget [usd]     show or change this session's GPU budget
  /usage            what the agent's own thinking has cost in this session
  /login            sign in with the browser instead of pasting an API key
  /resume           go back to an earlier conversation
  /agent  /model    switch agent or model
  /clear            forget the conversation so far
  /help  /exit

  Type / to pick a command from a list.`;

/** The same commands, for the list that opens when "/" is typed. */
const SLASH: SlashCommand[] = [
  { name: "gpus", args: "[search]", hint: "GPUs on offer, cheapest first" },
  { name: "balance", hint: "credits, USDG, gas and the budget left" },
  { name: "buy", args: "<usd>", hint: "buy credits with USDG" },
  { name: "jobs", hint: "your rentals" },
  { name: "access", args: "<job>", hint: "how to reach a running rental" },
  { name: "ssh", args: "<job>", hint: "open an SSH session to it" },
  { name: "logs", args: "<job>", hint: "GPU state and the machine's newest logs" },
  { name: "stop", args: "<job>", hint: "stop a rental and refund the unused minutes" },
  { name: "budget", args: "[usd]", hint: "show or change this session's GPU budget" },
  { name: "usage", hint: "what the agent's thinking has cost so far" },
  { name: "login", hint: "sign in with the browser" },
  { name: "resume", hint: "go back to an earlier conversation" },
  { name: "agent", hint: "switch agent" },
  { name: "model", hint: "switch the AI model" },
  { name: "clear", hint: "forget the conversation so far" },
  { name: "help", hint: "all commands" },
  { name: "exit", hint: "close the agent" },
];

type Session = {
  api: string;
  client?: Client;
  apiKey?: string;
  chat: Chat;
  agent: AgentDef;
  model: string;
  budgetUsd: number;
  autoApprove: boolean;
  kit: Kit;
  messages: Message[];
  /** Jobs opened in this session, to offer stopping them on the way out. */
  started: Set<string>;
  sshKey?: string;
  /** The private key file to log in with, when it is not one ssh tries by itself. */
  sshIdentity?: string;
  stopSpin: () => void;
  oneShot: boolean;
  /** Where progress lines go: the screen, or stderr in one-shot mode so stdout carries only the answer. */
  log: (line: string) => void;
  /** Tokens the model used in this session, by model. */
  usage: Usage;
  /** The name this conversation is saved under. */
  sessionId: string;
};

const note = (s: string) => out(c.dim(s));
const fail = (s: string) => out(c.red(`✗ ${s}`));
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const money = (cc: number | string) => `${Number(cc)} CC ($${(Number(cc) * 0.01).toFixed(2)})`;

// ---------------------------------------------------------------- setup

/** Step 1: the Unitary API key. Returns undefined when the user chooses to chat through the wallet instead. */
async function setupApiKey(api: string, interactive: boolean): Promise<string | undefined> {
  const env = process.env.UNITARY_API_KEY?.trim();
  if (env) {
    if (!isApiKey(env)) throw new UsageError("UNITARY_API_KEY does not look like a Unitary API key (one starts with uni_).");
    return env;
  }
  const saved = loadSettings().apiKey;
  if (saved && isApiKey(saved)) {
    note(`  API key ${saved.slice(0, 6)}…${saved.slice(-4)} (saved)`);
    return saved;
  }
  if (!interactive) return undefined;
  const how = await select("Sign in", [
    { value: "browser", label: "Sign in with the browser", hint: "approve with your wallet at unitary.cloud; nothing to paste" },
    { value: "paste", label: "Paste an API key", hint: "uni_…, from the API keys tab" },
    { value: "wallet", label: "Use my wallet's AI budget", hint: "no API key" },
  ]);
  if (how === "wallet") return undefined;
  if (how === "browser") {
    try {
      return await loginWithBrowser(api);
    } catch (e) {
      if (e instanceof Cancelled) throw e;
      fail(e instanceof UsageError ? e.message : explain(e));
      note("  You can paste a key instead.");
    }
  }
  out(c.bold("Unitary API key"));
  note("  Paste your key (uni_…). Get one in the API keys tab at unitary.cloud/app, or with: unitary ai key");
  note("  It is saved on this computer only.");
  note("  No key yet? Press Enter and the agent runs from your wallet's AI budget instead.");
  for (;;) {
    const key = await askSecret(`  ${c.blue("›")} `);
    if (!key) return undefined;
    if (isApiKey(key)) {
      saveSettings({ apiKey: key });
      note("  Saved.");
      return key;
    }
    fail("That does not look like a Unitary API key. One starts with uni_ and is about 47 characters. Try again, or press Enter to skip.");
  }
}

/** Browser sign-in: show a code, open the page, wait for the wallet's approval there, and keep the key it returns. */
async function loginWithBrowser(api: string): Promise<string> {
  let start;
  try {
    start = await startLogin(api);
  } catch (e) {
    if (e instanceof UnitaryError && e.status === 404) throw new UsageError("Browser sign-in is not offered by this API yet.");
    throw e;
  }
  out(`  Open  ${c.sky(start.url)}`);
  out(`  Code  ${c.bold(start.code)}   ${c.dim("approve only if the page shows this same code")}`);
  if (!openBrowser(start.url)) note("  Could not open a browser here: open the link yourself, on any device.");
  const stop = spinner(() => "Waiting for you to approve in the browser");
  try {
    const r = await waitForLogin(api, start);
    stop();
    saveSettings({ apiKey: r.apiKey });
    out(`  ${c.green("✓")} Signed in as ${short(r.wallet)}. The key is saved on this computer only.`);
    return r.apiKey;
  } finally {
    stop();
  }
}

/** Step 2: the wallet that pays for GPUs. Returns undefined for a prices-only session. */
async function setupWallet(api: string, interactive: boolean, readOnly: boolean): Promise<Client | undefined> {
  if (readOnly) return undefined;
  if (!loadKey()) {
    if (!interactive) return undefined;
    out();
    const choice = await select("Wallet (it pays for the GPUs)", [
      { value: "new", label: "Create a new wallet", hint: "made on this computer" },
      { value: "import", label: "Use my private key", hint: "typed hidden, saved on this computer only" },
      { value: "none", label: "Continue without a wallet", hint: "prices and availability only" },
    ]);
    if (choice === "none") return undefined;
    if (choice === "new") {
      const key = generatePrivateKey();
      saveKey(key);
      out(`  New wallet ${c.sky(privateKeyToAccount(key).address)}`);
      note(`  Key saved at ${walletPath()} (only you can read it). Back that file up: it is the only copy.`);
      note("  Send it a little ETH for gas and some USDG on Robinhood Chain, then /buy credits.");
    } else {
      for (;;) {
        try {
          const key = normalizeKey(await askSecret(`  Private key ${c.dim("(hidden)")} ${c.blue("›")} `));
          saveKey(key);
          break;
        } catch (e) {
          if (!(e instanceof UsageError)) throw e;
          fail(e.message);
        }
      }
      note(`  Saved at ${walletPath()} (only you can read it). The key never leaves this computer and is never shown to the AI.`);
    }
  }
  const stop = spinner(() => "Signing in with the wallet");
  try {
    return await connect(api);
  } finally {
    stop();
  }
}

/** The wallet path to the model: an open AI budget on the wallet, locked now if there is none. */
async function ensureWalletBudget(client: Client, interactive: boolean) {
  const account = await client.unitary.ai.account();
  if (!account.enabled) throw new UsageError("AI models are not on offer on this API right now.");
  if (account.budgets.some((b) => Number(b.remaining) > 0)) return;
  if (!interactive) throw new UsageError("This wallet has no AI budget. Lock one with: unitary ai lock 200, or set UNITARY_API_KEY.");
  const me = await client.unitary.me();
  if (Number(me.credits) + Number(me.bonusAvailable) < 50) {
    throw new UsageError(
      `The agent's thinking is paid from an AI budget, and wallet ${client.address} holds only ${Number(me.credits)} CC.\n` +
        "  Either paste a Unitary API key when asked, or send this wallet a little ETH and some USDG on Robinhood Chain,\n" +
        "  buy credits (unitary buy 10, or at unitary.cloud/app) and start the agent again.",
    );
  }
  out();
  out(c.bold("AI budget"));
  note("  The agent's own thinking is paid from a small locked budget. What it does not use comes back when you close it.");
  const answer = (await ask(`  Dollars to lock ${c.dim("[2]")} ${c.blue("›")} `)).trim() || "2";
  const usd = Number(answer);
  if (!Number.isFinite(usd) || usd <= 0 || usd > 432) throw new UsageError("The AI budget is a dollar amount, for example 2.");
  const stop = spinner(() => "Locking the AI budget onchain");
  try {
    await client.unitary.ai.lock(Math.round(usd * 100));
  } finally {
    stop();
  }
  note(`  Locked ${money(Math.round(usd * 100))}.`);
}

async function pickAgent(flag: string | undefined, interactive: boolean): Promise<AgentDef> {
  if (flag) {
    const a = agentById(flag);
    if (!a) throw new UsageError(`No agent "${flag}". Choose one of: ${AGENTS.map((x) => x.id).join(", ")}.`);
    return a;
  }
  const saved = AGENTS.findIndex((a) => a.id === loadSettings().agent);
  if (!interactive) return AGENTS[Math.max(0, saved)];
  out();
  const a = await select("Choose your agent", AGENTS.map((x) => ({ value: x, label: x.name, hint: x.tagline })), Math.max(0, saved));
  saveSettings({ agent: a.id });
  return a;
}

async function pickModel(api: string, flag: string | undefined, interactive: boolean, always = false): Promise<string> {
  const models = (await publicApi<{ data: AiModel[] }>(api, "/v1/ai/models")).data;
  if (flag) {
    if (models.length && !models.some((m) => m.id === flag)) throw new UsageError(`No model "${flag}". Start without --model to choose from the list.`);
    return flag;
  }
  if (!models.length) throw new UsageError("AI models are not on offer on this API right now, so the agent has nothing to think with.");
  const saved = models.findIndex((m) => m.id === loadSettings().model);
  if (!interactive || (saved >= 0 && !always)) return models[Math.max(0, saved)].id;
  out();
  const price = (m: AiModel) => `$${(m.cc_per_million_input_tokens * 0.01).toFixed(2)} in / $${(m.cc_per_million_output_tokens * 0.01).toFixed(2)} out per 1M tokens`;
  const shown = models.slice(0, 9);
  const id = await select("Choose the model that drives it", shown.map((m) => ({ value: m.id, label: m.name || m.id, hint: price(m) })), Math.max(0, Math.min(saved, shown.length - 1)));
  saveSettings({ model: id });
  return id;
}

async function pickBudget(flag: string | undefined, interactive: boolean): Promise<number> {
  const parse = (v: string) => {
    const n = Number(v);
    if (!Number.isFinite(n) || n <= 0 || n > 10_000) throw new UsageError("The budget is a dollar amount, for example 5.");
    return n;
  };
  if (flag !== undefined) return parse(flag);
  const saved = loadSettings().budgetUsd ?? 5;
  if (!interactive) return saved;
  out();
  out(c.bold("GPU budget for this session"));
  note("  The agent cannot lock more than this, whatever it decides. You still approve each rental.");
  const usd = parse((await ask(`  Dollars ${c.dim(`[${saved}]`)} ${c.blue("›")} `)).trim() || String(saved));
  saveSettings({ budgetUsd: usd });
  return usd;
}

// ---------------------------------------------------------------- the session

function makeKit(s: Session): Kit {
  const kit = createUnitaryTools({
    unitary: s.client?.unitary,
    api: s.api,
    maxSpendCC: Math.round(s.budgetUsd * 100),
    sshPublicKey: s.sshKey,
    approve: (r) => approve(s, r),
  });
  const client = s.client;
  if (!client) return kit;
  // With a wallet the agent can also work on the machines it rents, over the user's own SSH.
  const extra = machineTools({ access: (id) => client.unitary.access(id), approve: (r) => approveMachine(s, r), identity: s.sshIdentity });
  const byName = new Map(extra.map((t) => [t.name, t]));
  return {
    tools: [...kit.tools, ...extra],
    get spentCC() {
      return kit.spentCC;
    },
    call: async (name, args) => {
      const tool = byName.get(name);
      if (!tool) return kit.call(name, args);
      try {
        return await tool.execute(typeof args === "string" ? (args.trim() ? JSON.parse(args) : {}) : (args ?? {}));
      } catch (e) {
        return { error: e instanceof SyntaxError ? "the arguments were not valid JSON" : (e as Error).message };
      }
    },
  };
}

/** Every command and every file bound for a rented machine stops here first. */
async function approveMachine(s: Session, r: MachineRequest): Promise<boolean> {
  if (s.autoApprove) return true;
  if (!isTTY()) return false;
  s.stopSpin();
  if (r.action === "run") {
    out(box([c.bold(`Run on job ${r.jobId}`), ...wrap(r.command, 0).split("\n").slice(0, 12)], c.yellow));
    return confirm(`${c.yellow("?")} Run it`, false).catch(() => false);
  }
  out(box([c.bold(`Send a file to job ${r.jobId}`), `${r.localPath}  ${c.dim(`(${(r.bytes / 1024).toFixed(1)} KB)`)}`, `to ${r.remotePath}`], c.yellow));
  return confirm(`${c.yellow("?")} Send it`, false).catch(() => false);
}

/** Keeps the conversation on disk after each turn, so --resume and /resume can bring it back. */
function persist(s: Session) {
  if (s.oneShot) return;
  try {
    saveHistory({ id: s.sessionId, at: Date.now(), api: s.api, agent: s.agent.id, model: s.model, budgetUsd: s.budgetUsd, title: titleOf(s.messages), messages: s.messages.slice(1), started: [...s.started], usage: s.usage });
  } catch {
    // a full disk or a read-only home must not end the session
  }
}

/** Puts a saved conversation back, under fresh instructions for the wallet and budget as they are now. */
async function restore(s: Session, saved: SavedSession) {
  s.sessionId = saved.id;
  s.messages = [...(await freshMessages(s)), ...saved.messages];
  for (const id of saved.started) s.started.add(id);
  for (const [model, row] of Object.entries(saved.usage ?? {})) s.usage[model] = { ...row };
}

/** Every spend stops here first. The user sees exactly what will be locked and says yes or no. */
async function approve(s: Session, r: SpendRequest): Promise<boolean> {
  if (s.autoApprove) return true;
  if (!isTTY()) return false; // nobody to ask: a script must pass --yes
  s.stopSpin();
  const what = r.action === "extend" ? `Add ${r.minutes} min to the job` : r.action === "host_agent" ? `Host ${r.args.image}` : `Rent ${r.gpu}`;
  out(box([`${c.bold(what)}`, `${r.gpu ?? ""} · ${r.minutes} min · ${c.yellow(money(Number(r.costCC.toFixed(2))))}`, c.dim("Locked onchain. Unused minutes are refunded when it stops.")], c.yellow));
  return confirm(`${c.yellow("?")} Approve`, false).catch(() => false);
}

function hooks(s: Session): TurnHooks {
  return {
    thinking: () => {
      s.stopSpin = spinner(() => "Thinking");
      return () => s.stopSpin();
    },
    tool: (name, args) => {
      const title = toolTitle(name, args);
      s.stopSpin = spinner(() => title);
      return (result) => {
        s.stopSpin();
        const r = result as Record<string, unknown>;
        const ok = !(r && typeof r === "object" && "error" in r);
        s.log(toolLine(title, toolSummary(name, r), ok));
        if (ok && (name === "unitary_rent_gpu" || name === "unitary_host_agent")) {
          s.started.add(String(r.job_id));
          const lines = accessLines(r);
          const hint = s.oneShot ? `It keeps running until its minutes end. Stop it in unitary-agent with /stop ${r.job_id}` : `/ssh ${r.job_id} to log in · /stop ${r.job_id} when you are done`;
          if (lines.length) s.log(box([c.bold(`Job ${r.job_id} is running on ${r.gpu}`), ...lines, c.dim(hint)], c.green));
        }
      };
    },
  };
}

async function freshMessages(s: Session): Promise<Message[]> {
  let credits: number | undefined;
  if (s.client) credits = Number((await s.client.unitary.me().catch(() => undefined))?.credits ?? NaN);
  return [{ role: "system", content: systemPrompt(s.agent, { budgetUsd: s.budgetUsd, wallet: s.client?.address, creditsCC: Number.isFinite(credits) ? credits : undefined, hasSshKey: Boolean(s.sshKey) }) }];
}

async function say(s: Session, text: string): Promise<string> {
  s.messages.push({ role: "user", content: text });
  const before = s.messages.length;
  try {
    const r = await turn({ kit: s.kit, chat: s.chat, model: s.model, messages: s.messages, hooks: hooks(s) });
    persist(s);
    return r.finished ? r.text : "I ran out of steps before finishing. Say \"continue\" and I will pick it up.";
  } catch (e) {
    s.stopSpin();
    // Leave the conversation as it was before this turn, so a retry starts clean.
    s.messages.length = before - 1;
    throw e;
  }
}

function explain(e: unknown): string {
  if (e instanceof ChatError) {
    if (e.status === 401) return "The API key was rejected. Check it, or remove it from ~/.unitary/agent.json and start again.";
    if (e.status === 402) return `The AI budget is used up: ${e.message}. Lock more with: unitary ai lock 200`;
    return e.message;
  }
  if (e instanceof UnitaryError) return `${e.message}${e.status ? ` (${e.status})` : ""}`;
  const err = e as { shortMessage?: string; message?: string };
  return err.shortMessage ?? err.message ?? String(e);
}

// ---------------------------------------------------------------- slash commands

const identityArgs = (s: Session) => (s.sshIdentity ? ["-i", s.sshIdentity] : []);
const needWallet = (s: Session): Client => {
  if (!s.client) throw new UsageError("No wallet is connected in this session. Restart without --read-only to connect one.");
  return s.client;
};
const jobArg = (v: string | undefined) => {
  if (!v || !/^\d+$/.test(v)) throw new UsageError("Give the job number, for example /stop 3. See yours with /jobs.");
  return v;
};

async function slash(s: Session, line: string): Promise<"exit" | void> {
  const [cmd, ...rest] = line.slice(1).trim().split(/\s+/);
  const arg = rest.join(" ");
  switch (cmd) {
    case "help":
      return out(COMMANDS);
    case "exit":
    case "quit":
      return "exit";
    case "clear":
      s.messages = await freshMessages(s);
      return note("Conversation cleared.");
    case "gpus": {
      const r = (await s.kit.call("unitary_list_gpus", arg ? { search: arg, limit: 12 } : { limit: 12 })) as { gpus?: Array<Record<string, unknown>>; error?: string };
      if (r.error || !r.gpus?.length) return note(r.error ?? "No free GPU matches.");
      for (const g of r.gpus) out(`  ${String(g.gpu).padEnd(22)} ${String(g.vram_gb ? `${g.vram_gb} GB` : "").padEnd(7)} ${c.sky(`$${Number(g.usd_per_hour).toFixed(2)}/h`)}  ${c.dim(String(g.source))}`);
      return;
    }
    case "balance": {
      const cl = needWallet(s);
      const [me, eth, usdg] = await Promise.all([
        cl.unitary.me(),
        cl.pub.getBalance({ address: cl.address }),
        cl.pub.readContract({ address: cl.config.contracts.USDG, abi: erc20Abi, functionName: "balanceOf", args: [cl.address] }),
      ]);
      out(`  ${c.dim("Wallet ")} ${cl.address}`);
      out(`  ${c.dim("Credits")} ${money(me.credits)}${Number(me.bonusAvailable) > 0 ? `  + bonus ${money(me.bonusAvailable)}` : ""}`);
      out(`  ${c.dim("USDG   ")} ${Number(formatUnits(usdg, 6))}    ${c.dim("ETH for gas")} ${Number(formatEther(eth)).toFixed(6)}`);
      out(`  ${c.dim("Budget ")} $${s.budgetUsd}, of which ${money(Math.round(s.budgetUsd * 100) - s.kit.spentCC)} is left`);
      if (eth === 0n) note("  This wallet has no ETH: it needs a little on Robinhood Chain to pay gas.");
      return;
    }
    case "buy": {
      const cl = needWallet(s);
      if (!/^\d+(\.\d{1,6})?$/.test(arg) || Number(arg) <= 0) throw new UsageError("How many dollars of credits? For example /buy 10.");
      if (!s.autoApprove && !(await confirm(`${c.yellow("?")} Buy ${Number(arg) * 100} CC for ${arg} USDG`, false))) return note("Cancelled.");
      const stop = spinner(() => "Buying credits onchain");
      try {
        const r = await cl.unitary.buyCredits(parseUnits(arg, 6));
        stop();
        out(`${c.green("●")} Bought ${Number(arg) * 100} CC. ${c.dim(`Tx ${r.transactionHash}`)}`);
      } finally {
        stop();
      }
      return;
    }
    case "jobs": {
      const js = await needWallet(s).unitary.jobs();
      if (!js.length) return note("No rentals yet.");
      for (const j of js.slice(0, 12)) out(`  ${String(j.jobId).padEnd(4)} ${(j.status === "running" ? c.green : c.dim)(j.status.padEnd(12))} ${String(j.kind === "ai" ? "AI budget" : (j.gpu ?? j.kind)).padEnd(22)} ${j.usedMinutes}/${j.maxMinutes} ${j.kind === "ai" ? "CC" : "min"}`);
      return;
    }
    case "access": {
      const a = await needWallet(s).unitary.access(jobArg(rest[0]));
      const lines = accessLines({ access: a });
      return lines.length ? lines.forEach((l) => out(`  ${l}`)) : note("This job has no access details yet.");
    }
    case "ssh": {
      const a = await needWallet(s).unitary.access(jobArg(rest[0]));
      if (!a.ssh) throw new UsageError("This job has no SSH access. See its links with /access.");
      const parts = a.ssh.trim().split(/\s+/);
      if (parts[0] !== "ssh" || parts.slice(1).some((p) => !/^[\w.@:\-/[\]]+$/.test(p))) throw new UsageError(`Unexpected SSH command from the API: ${a.ssh}`);
      await new Promise<void>((resolve) => spawn("ssh", [...identityArgs(s), ...parts.slice(1)], { stdio: "inherit" }).on("exit", () => resolve()).on("error", (e) => (fail(`Could not start ssh: ${e.message}`), resolve())));
      return;
    }
    case "logs": {
      const a = await needWallet(s).unitary.access(jobArg(rest[0]));
      if (!a.ssh) throw new UsageError("This job has no SSH access, so its logs cannot be read from here. See its links with /access.");
      const stop = spinner(() => "Reading the machine's logs");
      let r;
      try {
        r = await runSsh([...identityArgs(s), ...sshArgs(a.ssh), "--", LOGS_COMMAND], { timeoutMs: 45_000 });
      } finally {
        stop();
      }
      if (r.exit_code !== 0 && !r.output) return fail("Could not reach the machine over SSH.");
      for (const l of r.output.split("\n")) out(l.startsWith("== ") ? c.bold(`  ${l.slice(3)}`) : `  ${l}`);
      if (r.exit_code === 255) note("  SSH could not log in: this computer's SSH key must be on the machine when it is rented.");
      return;
    }
    case "usage": {
      const prices = (await publicApi<{ data: Price[] }>(s.api, "/v1/ai/models").catch(() => ({ data: [] as Price[] }))).data ?? [];
      const lines = usageLines(s.usage, prices);
      if (!lines.length) return note("The agent has not been asked anything yet in this session.");
      for (const l of lines) out(`  ${l}`);
      return note("  Counted from the token numbers each answer reports; the API keys tab has the exact charge.");
    }
    case "login": {
      const key = await loginWithBrowser(s.api);
      s.apiKey = key;
      s.chat = metered(chatWithKey(s.api, key), s.usage);
      return;
    }
    case "resume": {
      const saved = listHistory().filter((h) => h.api === s.api && h.id !== s.sessionId);
      if (!saved.length) return note("No earlier conversation is saved.");
      const pick = await select("Go back to", saved.slice(0, 10).map((h) => ({ value: h, label: h.title || "(no text)", hint: `${ago(h.at)} · ${h.agent}` })));
      s.agent = agentById(pick.agent) ?? s.agent;
      await restore(s, pick);
      return note(`Back in that conversation (${pick.messages.filter((m) => m.role === "user").length} messages from you). The session budget count starts again.`);
    }
    case "stop": {
      const id = jobArg(rest[0]);
      await needWallet(s).unitary.stop(id);
      s.started.delete(id);
      return out(`${c.green("●")} Job ${id} is stopping. Unused minutes go back to your wallet.`);
    }
    case "budget": {
      if (!arg) return out(`  $${s.budgetUsd} for this session; ${money(Math.round(s.budgetUsd * 100) - s.kit.spentCC)} left.`);
      s.budgetUsd = await pickBudget(arg, false);
      saveSettings({ budgetUsd: s.budgetUsd });
      s.kit = makeKit(s);
      s.messages = await freshMessages(s);
      return note(`Budget is now $${s.budgetUsd}. The count of what was locked starts again, and so does the conversation.`);
    }
    case "agent": {
      s.agent = arg ? await pickAgent(arg, false) : await select("Choose your agent", AGENTS.map((x) => ({ value: x, label: x.name, hint: x.tagline })), AGENTS.indexOf(s.agent));
      saveSettings({ agent: s.agent.id });
      s.messages = await freshMessages(s);
      return agentSays(s.agent.opener);
    }
    case "model":
      s.model = await pickModel(s.api, arg || undefined, true, true);
      if (arg) saveSettings({ model: s.model });
      return note(`Model: ${s.model}`);
    default:
      throw new UsageError(`No command /${cmd}. Type /help.`);
  }
}

const agentSays = (text: string) => out(`${c.blue("●")} ${wrap(text, 2).trimStart()}`);

/** On the way out: anything this session started and left running keeps costing, so offer to stop it. */
async function goodbye(s: Session) {
  if (s.client && s.started.size) {
    const running = (await s.client.unitary.jobs().catch(() => [])).filter((j) => s.started.has(j.jobId) && ["opened", "provisioning", "running"].includes(j.status));
    for (const j of running) {
      const stopIt = isTTY() ? await confirm(`${c.yellow("?")} Job ${j.jobId} (${j.gpu ?? j.kind}) is still running and keeps using credits. Stop it now`, false).catch(() => false) : false;
      if (stopIt) {
        await s.client.unitary.stop(j.jobId).catch((e) => fail(explain(e)));
        note(`  Job ${j.jobId} is stopping.`);
      } else note(`  Job ${j.jobId} keeps running. Stop it later with: unitary-agent, then /stop ${j.jobId}`);
    }
  }
  note("Bye.");
}

async function repl(s: Session) {
  for (;;) {
    out();
    let line: string;
    try {
      line = (await askLine(`${c.blue("❯")} `, SLASH)).trim();
    } catch (e) {
      if (e instanceof Cancelled) return;
      throw e;
    }
    if (!line) continue;
    try {
      if (line.startsWith("/")) {
        if ((await slash(s, line)) === "exit") return;
        continue;
      }
      out();
      const text = await say(s, line);
      if (text) agentSays(text);
    } catch (e) {
      if (e instanceof Cancelled) continue;
      fail(e instanceof UsageError ? e.message : explain(e));
    }
  }
}

// ---------------------------------------------------------------- entry

export async function main(argv: string[]): Promise<number> {
  try {
    const { values: f } = parseArgs({
      args: argv,
      options: {
        print: { type: "string", short: "p" },
        agent: { type: "string" },
        model: { type: "string" },
        budget: { type: "string" },
        yes: { type: "boolean", short: "y" },
        "read-only": { type: "boolean" },
        api: { type: "string" },
        resume: { type: "boolean" },
        help: { type: "boolean", short: "h" },
        version: { type: "boolean", short: "v" },
      },
      strict: true,
    });
    if (f.version) return out(VERSION), 0;
    if (f.help) return out(HELP), 0;
    const api = apiBase(f.api);
    const oneShot = f.print !== undefined;
    const interactive = !oneShot && isTTY();
    if (!oneShot && !isTTY()) throw new UsageError('unitary-agent needs a terminal. For scripts, use: unitary-agent -p "<task>" --yes');

    if (interactive) {
      await banner();
      out(box([`${c.blue("✻")} ${c.bold("Unitary Agent")} ${c.dim(`v${VERSION}`)}`, c.dim("An AI agent that finds, rents and sets up GPUs for you."), c.dim("Paid per minute in Compute Credits. 1 CC = $0.01.")]));
      out();
    }

    const apiKey = await setupApiKey(api, interactive);
    const client = await setupWallet(api, interactive, Boolean(f["read-only"]));
    if (!apiKey && !client) throw new UsageError("The agent needs a Unitary API key (UNITARY_API_KEY) or a wallet to think with. Start it again and give one of them.");
    if (!apiKey && client) await ensureWalletBudget(client, interactive);
    if (interactive && client) note(`  Wallet ${short(client.address)} on ${client.config.chain.name}`);

    // --resume: the newest saved conversation on this API, with the agent, model and budget it had.
    const resumed = f.resume ? listHistory().find((h) => h.api === api) : undefined;
    if (f.resume && !resumed && interactive) note("  No earlier conversation is saved; starting a new one.");
    const agent = await pickAgent(f.agent ?? resumed?.agent, interactive);
    const model = await pickModel(api, f.model ?? resumed?.model, interactive);
    const budgetUsd = await pickBudget(f.budget ?? (resumed ? String(resumed.budgetUsd) : undefined), interactive && Boolean(client));
    const usage: Usage = {};
    const ssh = findSshKey();

    const s = {
      api,
      client,
      apiKey,
      chat: metered(apiKey ? chatWithKey(api, apiKey) : (((r) => client!.unitary.ai.chat(r as never)) as Chat), usage),
      usage,
      sessionId: newSessionId(),
      agent,
      model,
      budgetUsd,
      autoApprove: Boolean(f.yes),
      messages: [],
      started: new Set<string>(),
      sshKey: ssh?.publicKey,
      sshIdentity: ssh?.identity,
      stopSpin: () => {},
      oneShot,
      log: oneShot ? (line: string) => void process.stderr.write(line + "\n") : out,
    } as unknown as Session;
    s.kit = makeKit(s);
    s.messages = await freshMessages(s);
    if (resumed) await restore(s, resumed);

    if (oneShot) {
      const text = await say(s, f.print!);
      out(text);
      return 0;
    }

    out();
    out(c.dim(`${agent.name} · ${model} · budget $${budgetUsd}${client ? "" : " · no wallet (prices only)"} · /help for commands`));
    if (client && ssh?.identity) note(`SSH key for your machines: ${ssh.identity}`);
    out();
    if (resumed) note(`Carrying on from ${ago(resumed.at)}: "${resumed.title}"`);
    else agentSays(agent.opener);
    await repl(s);
    await goodbye(s);
    return 0;
  } catch (e) {
    if (e instanceof Cancelled) return out(), 130;
    if (e instanceof UsageError) return fail(e.message), 2;
    const err = e as { code?: string; message?: string };
    if (err.code?.startsWith("ERR_PARSE_ARGS")) return fail(`${err.message}\nRun "unitary-agent --help".`), 2;
    return fail(explain(e)), 1;
  }
}

main(process.argv.slice(2)).then((code) => {
  process.exitCode = code;
});
