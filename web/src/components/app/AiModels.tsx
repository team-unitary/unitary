"use client";
// AI models tab: lock a credit budget, then use any listed model from the playground or with an API key.
import clsx from "clsx";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { formatUnits, parseUnits, type Address, type Hex } from "viem";
import { BRAND } from "@/lib/site";
import { ABI, API_URL, api, authHeader, balances, ensureAllowance, send, type Me, type Session } from "@/lib/unitary";
import { Badge, Btn, Field, Notice, Panel, Select, inputCls, useAction } from "./kit";

type Model = { id: string; owned_by: string; name: string; context_window: number; cc_per_million_input_tokens: number; cc_per_million_output_tokens: number };
type Account = {
  enabled: boolean;
  allowed: boolean;
  listingId: Hex;
  autoRenewCC: number;
  budgets: Array<{ jobId: string; budget: string; spent: string; remaining: string; autoRenew: boolean }>;
  totals: { requests: number; spent: string };
  usage: Array<{ jobId: string; model: string; inputTokens: number; outputTokens: number; cost: string; at: string }>;
  keys: Array<{ id: string; last4: string; label: string | null; created_at: string }>;
};
type Msg = { role: "user" | "assistant"; content: string };

const MAKERS: Record<string, string> = { openai: "OpenAI", anthropic: "Claude", google: "Gemini", xai: "Grok" };
const num = (v: number | string, max = 2) => Number(v).toLocaleString(undefined, { maximumFractionDigits: max });

export function AiModelsTab({ s, onChange }: { s: Session; onChange: () => Promise<void> }) {
  const [models, setModels] = useState<Model[]>();
  const [acct, setAcct] = useState<Account>();
  const [maker, setMaker] = useState("all");
  const [model, setModel] = useState("");
  const a = useAction();

  const load = useCallback(() => api<Account>("/v1/ai/account").then(setAcct).catch(() => undefined), []);
  useEffect(() => {
    api<{ data: Model[] }>("/v1/ai/models")
      .then((r) => {
        setModels(r.data);
        setModel((m) => m || (r.data.find((x) => x.id.includes("sonnet")) ?? r.data[0])?.id || "");
      })
      .catch(() => setModels([]));
    void load();
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, [load]);

  const makers = useMemo(() => [...new Set((models ?? []).map((m) => m.owned_by))], [models]);
  const shown = useMemo(() => (models ?? []).filter((m) => maker === "all" || m.owned_by === maker), [models, maker]);
  const budget = acct?.budgets[0];

  if (models && models.length === 0) {
    return (
      <Panel title="AI models" sub="Not available on this network yet.">
        <span />
      </Panel>
    );
  }

  return (
    <div className="space-y-4">
      {acct && !acct.allowed && <Notice kind="info">AI models are limited to approved testers for now. You can browse prices; locking a budget is not open to this wallet yet.</Notice>}
      {a.msg && <Notice kind={a.msg.kind}>{a.msg.text}</Notice>}
      <div className="grid gap-4 lg:grid-cols-[1fr_1.25fr] [&>*]:min-w-0">
        <div className="space-y-4 [&>*]:min-w-0">
          <BudgetPanel s={s} acct={acct} a={a} reload={async () => void (await Promise.all([load(), onChange()]))} />
          <KeysPanel acct={acct} a={a} reload={load} model={model} />
        </div>
        <Playground models={models ?? []} model={model} setModel={setModel} ready={!!budget} onDone={load} />
      </div>

      <Panel
        title="Models and prices"
        sub={`${BRAND.credit} per 1M tokens (1 ${BRAND.credit} = $0.01). You pay only for the tokens you use.`}
        right={
          <Select compact ariaLabel="Filter by maker" value={maker} onChange={setMaker} options={[{ value: "all", label: "All" }, ...makers.map((m) => ({ value: m, label: MAKERS[m] ?? m }))]} />
        }
      >
        {!models ? (
          <p className="text-[14px] text-muted">Loading prices…</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[520px] text-left text-[13.5px]">
              <thead className="text-[12.5px] text-muted">
                <tr>
                  <th className="pb-2 font-medium">Model</th>
                  <th className="pb-2 text-right font-medium">Input</th>
                  <th className="pb-2 text-right font-medium">Output</th>
                  <th className="pb-2 text-right font-medium">Context</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((m) => (
                  <tr key={m.id} onClick={() => setModel(m.id)} className={clsx("cursor-pointer border-t border-line transition-colors hover:bg-white/[0.03]", model === m.id && "bg-cyan/[0.05]")}>
                    <td className="py-2.5 pr-3">
                      <div className="text-fg">{m.name}</div>
                      <div className="font-mono text-[12px] text-dim">{m.id}</div>
                    </td>
                    <td className="py-2.5 text-right tabular-nums">{num(m.cc_per_million_input_tokens)}</td>
                    <td className="py-2.5 text-right tabular-nums">{num(m.cc_per_million_output_tokens)}</td>
                    <td className="py-2.5 text-right text-muted tabular-nums">{m.context_window ? `${num(m.context_window / 1000, 0)}k` : "–"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <Panel title="Recent usage" sub={acct ? `${num(acct.totals.requests, 0)} requests · ${num(acct.totals.spent, 4)} ${BRAND.credit} in total` : undefined}>
        {!acct ? (
          <p className="text-[14px] text-muted">Loading…</p>
        ) : acct.usage.length === 0 ? (
          <p className="text-[14px] text-muted">Nothing yet. Every request you make shows up here with its cost.</p>
        ) : (
          <ul className="divide-y divide-line text-[13px]">
            {acct.usage.slice(0, 12).map((u, i) => (
              <li key={i} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="font-mono text-[12.5px] text-fg">{u.model}</span>
                <span className="text-muted tabular-nums">
                  {num(u.inputTokens, 0)} in · {num(u.outputTokens, 0)} out · <span className="text-fg">{num(u.cost, 4)} {BRAND.credit}</span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}

type Action = ReturnType<typeof useAction>;

function BudgetPanel({ s, acct, a, reload }: { s: Session; acct?: Account; a: Action; reload: () => Promise<void> }) {
  const [amount, setAmount] = useState("");
  const [autoRenew, setAutoRenew] = useState(false);
  const [avail, setAvail] = useState<number>();
  const cc = Math.floor(Number(amount || "0"));
  const escrow = s.cfg.contracts.JobEscrow as Address;
  const budget = acct?.budgets[0];

  // What this wallet can lock right now: its CC read from the chain plus its own bonus credits. Whole credits only.
  const readAvail = useCallback(async () => {
    const [b, me] = await Promise.all([balances(s), api<Me>("/v1/me").catch(() => undefined)]);
    const n = Math.floor(Number(formatUnits(b.cc, 18)) + Number(me?.bonusAvailable ?? 0));
    setAvail(n);
    return n;
  }, [s]);
  useEffect(() => {
    const go = () => void readAvail().catch(() => undefined);
    const t0 = setTimeout(go, 0);
    const t = setInterval(go, 5000);
    return () => {
      clearTimeout(t0);
      clearInterval(t);
    };
  }, [readAvail]);
  const max = avail === undefined ? undefined : Math.min(avail, 43_200);
  const over = avail !== undefined && cc > avail;
  /** Read the balance again at the moment of the click, so a stale number never sends the wallet a doomed transaction. */
  const check = async () => {
    if (!(cc >= 1) || cc > 43_200) throw new Error(`Enter between 1 and 43,200 ${BRAND.credit}.`);
    const now = await readAvail();
    if (cc > now) throw new Error(`You have ${num(now, 0)} ${BRAND.credit} available. Enter ${num(now, 0)} or less, or buy more in Credits.`);
  };

  const lock = () =>
    a.run("ai-lock", async () => {
      if (!acct) throw new Error("Still loading, try again in a moment.");
      await check();
      const spec = await api<{ specRef: Hex }>("/v1/specs", { body: { kind: "ai", listingId: acct.listingId, autoRenew } });
      // Approve this budget, plus room for a few automatic top-ups if they are on.
      await ensureAllowance(s, s.cfg.contracts.ComputeCredit, escrow, parseUnits(String(cc + (autoRenew ? acct.autoRenewCC * 3 : 0)), 18));
      await send(s, escrow, ABI.escrow, "openJob", [acct.listingId, BigInt(cc), spec.specRef]);
      for (let i = 0; i < 30; i++) {
        await new Promise((r) => setTimeout(r, 1500));
        const fresh = await api<Account>("/v1/ai/account").catch(() => undefined);
        if (fresh?.budgets.length) break;
      }
      await reload();
      return <>{num(cc, 0)} {BRAND.credit} locked. You can use any model now.</>;
    });
  const add = (jobId: string) =>
    a.run("ai-add", async () => {
      await check();
      await ensureAllowance(s, s.cfg.contracts.ComputeCredit, escrow, parseUnits(String(cc), 18));
      await send(s, escrow, ABI.escrow, "topUp", [BigInt(jobId), BigInt(cc)]);
      await new Promise((r) => setTimeout(r, 2500));
      await reload();
      return <>Added {num(cc, 0)} {BRAND.credit} to your budget.</>;
    });
  const close = (jobId: string) =>
    a.run("ai-close", async () => {
      await api(`/v1/jobs/${jobId}/stop`, { method: "POST", body: {} });
      await reload();
      return <>Closing your budget. Unused credits come back to your wallet when the receipt is written.</>;
    });

  const pct = budget ? Math.min(100, (Number(budget.spent) / Math.max(1, Number(budget.budget))) * 100) : 0;
  return (
    <Panel title="Your AI budget" sub="Lock credits once, spend them on any model. Stop any time and the unused part comes back.">
      {!acct ? (
        <p className="text-[14px] text-muted">Loading…</p>
      ) : (
        <div className="space-y-4">
          {budget && (
            <div>
              <div className="flex items-baseline justify-between gap-3">
                <span className="font-display text-[30px] font-medium tracking-[-0.04em] text-cyan tabular-nums">
                  {num(budget.remaining)} <span className="text-[13px] font-normal text-muted">{BRAND.credit} left</span>
                </span>
                <span className="flex items-center gap-2">
                  {budget.autoRenew && <Badge tone="info">auto top-up</Badge>}
                  <Badge tone="ok">active</Badge>
                </span>
              </div>
              <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/5">
                <div className="h-full rounded-full bg-[linear-gradient(90deg,#2a5bf2,#7da2ff)]" style={{ width: `${pct}%` }} />
              </div>
              <p className="mt-2 text-[13px] text-muted">
                {num(budget.spent, 4)} of {num(budget.budget, 0)} {BRAND.credit} used · budget #{budget.jobId}
              </p>
            </div>
          )}
          <Field
            label={budget ? `Add ${BRAND.credit}` : `${BRAND.credit} to lock`}
            hint={
              over
                ? undefined
                : cc > 0
                  ? `${num(cc, 0)} ${BRAND.credit} = $${(cc / 100).toFixed(2)}. Bonus credits are used first.`
                  : max === undefined
                    ? "Reading your balance…"
                    : max >= 1
                      ? `Enter how many ${BRAND.credit} to ${budget ? "add" : "lock"}, up to ${num(max, 0)}.`
                      : undefined
            }
          >
            <div className="mb-2 flex items-center justify-between gap-3 text-[13px] text-muted">
              <span>
                Available in your wallet:{" "}
                <span className="text-fg tabular-nums">{avail === undefined ? "…" : `${num(avail, 0)} ${BRAND.credit}`}</span>
              </span>
              <button
                type="button"
                className="rounded-md bg-white/[0.07] px-2 py-0.5 text-[12px] font-medium text-fg hover:bg-white/[0.12] disabled:opacity-40"
                disabled={!max || max < 1}
                onClick={() => setAmount(String(max))}
              >
                MAX
              </button>
            </div>
            <input
              className={clsx(inputCls, over && "!border-red-400/60")}
              inputMode="numeric"
              value={amount}
              onChange={(e) => setAmount(e.target.value.replace(/[^\d]/g, ""))}
              placeholder={max && max >= 1 ? `Up to ${num(max, 0)}` : "0"}
              aria-invalid={over}
            />
          </Field>
          {over && (
            <Notice kind="error">
              You have {num(avail!, 0)} {BRAND.credit} available, so {num(cc, 0)} is too much. Enter {num(avail!, 0)} or less, or buy more in Credits.
            </Notice>
          )}
          {avail !== undefined && avail < 1 && <Notice kind="info">No {BRAND.credit} in this wallet yet. Buy some in the Credits tab first.</Notice>}
          {!budget && (
            <label className="flex items-start gap-2.5 text-[13px] text-muted">
              <input type="checkbox" className="mt-0.5 accent-[#2a5bf2]" checked={autoRenew} onChange={(e) => setAutoRenew(e.target.checked)} />
              <span>
                Auto top-up: add {num(acct.autoRenewCC, 0)} {BRAND.credit} from my wallet when the budget runs low.
              </span>
            </label>
          )}
          <div className="flex flex-wrap gap-2">
            {budget ? (
              <>
                <Btn onClick={() => add(budget.jobId)} busy={a.busy === "ai-add"} disabled={!!a.busy || over || cc < 1}>
                  Add credits
                </Btn>
                <Btn variant="danger" onClick={() => close(budget.jobId)} busy={a.busy === "ai-close"} disabled={!!a.busy}>
                  Close and refund
                </Btn>
              </>
            ) : (
              <Btn onClick={lock} busy={a.busy === "ai-lock"} disabled={!acct.allowed || !!a.busy || over || cc < 1}>
                Lock credits
              </Btn>
            )}
          </div>
        </div>
      )}
    </Panel>
  );
}

function KeysPanel({ acct, a, reload, model }: { acct?: Account; a: Action; reload: () => Promise<unknown>; model: string }) {
  const [fresh, setFresh] = useState<string>();
  const [copied, setCopied] = useState(false);
  const base = `${API_URL}/v1/ai`;
  const create = () =>
    a.run("ai-key", async () => {
      const r = await api<{ key: string }>("/v1/ai/keys", { body: {} });
      setFresh(r.key);
      await reload();
    });
  const remove = (id: string) =>
    a.run(`ai-del${id}`, async () => {
      await api(`/v1/ai/keys/${id}`, { method: "DELETE" });
      await reload();
    });
  const snippet = `curl ${base}/chat/completions \\\n  -H "Authorization: Bearer ${fresh ?? "uk_..."}" \\\n  -H "Content-Type: application/json" \\\n  -d '{"model":"${model || "anthropic/claude-sonnet-5.5"}","messages":[{"role":"user","content":"Hello"}]}'`;

  return (
    <Panel
      title="Use it from your code"
      sub="Works with any OpenAI-compatible client: set the base URL and your Unitary key."
      right={
        <Btn variant="glass" onClick={create} busy={a.busy === "ai-key"}>
          New key
        </Btn>
      }
    >
      <div className="space-y-3">
        {fresh && (
          <Notice kind="ok">
            <div className="flex items-center justify-between gap-3">
              <code className="truncate font-mono text-[12.5px]">{fresh}</code>
              <button
                className="shrink-0 text-[12px] underline underline-offset-4"
                onClick={() => {
                  void navigator.clipboard.writeText(fresh);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1200);
                }}
              >
                {copied ? "Copied" : "Copy"}
              </button>
            </div>
            <div className="mt-1 text-[12px] opacity-80">Copy it now. It is not shown again.</div>
          </Notice>
        )}
        {acct && acct.keys.length > 0 && (
          <ul className="space-y-1.5 text-[13px]">
            {acct.keys.map((k) => (
              <li key={k.id} className="flex items-center justify-between gap-3">
                <span className="font-mono text-muted">uk_…{k.last4}</span>
                <button className="text-[12px] text-red-300" onClick={() => remove(k.id)} disabled={a.busy === `ai-del${k.id}`}>
                  Delete
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="text-[12px] text-muted">
          Base URL <code className="font-mono text-fg">{base}</code>
        </div>
        <pre className="overflow-x-auto rounded-[14px] bg-black/30 p-4 font-mono text-[12px] leading-relaxed text-fg">{snippet}</pre>
      </div>
    </Panel>
  );
}

function Playground({ models, model, setModel, ready, onDone }: { models: Model[]; model: string; setModel: (m: string) => void; ready: boolean; onDone: () => Promise<unknown> }) {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string>();
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    box.current?.scrollTo({ top: box.current.scrollHeight });
  }, [msgs]);

  const ask = async () => {
    const q = text.trim();
    if (!q || busy || !model) return;
    const history: Msg[] = [...msgs, { role: "user", content: q }];
    setMsgs([...history, { role: "assistant", content: "" }]);
    setText("");
    setErr(undefined);
    setBusy(true);
    try {
      const res = await fetch(`${API_URL}/v1/ai/chat/completions`, {
        method: "POST",
        headers: { "content-type": "application/json", ...authHeader() },
        body: JSON.stringify({ model, stream: true, messages: history }),
      });
      if (!res.ok || !res.body) {
        const j = (await res.json().catch(() => ({}))) as { error?: { message?: string } | string };
        throw new Error((typeof j.error === "object" ? j.error?.message : j.error) ?? "The request failed.");
      }
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = "";
      let out = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let i: number;
        while ((i = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, i).trim();
          buf = buf.slice(i + 1);
          if (!line.startsWith("data:") || line.endsWith("[DONE]")) continue;
          try {
            const d = (JSON.parse(line.slice(5)) as { choices?: Array<{ delta?: { content?: string } }> }).choices?.[0]?.delta?.content;
            if (d) {
              out += d;
              setMsgs([...history, { role: "assistant", content: out }]);
            }
          } catch {
            /* keep-alive or partial line */
          }
        }
      }
    } catch (e) {
      setErr((e as Error).message);
      setMsgs(history);
    } finally {
      setBusy(false);
      setTimeout(() => void onDone(), 1500);
    }
  };

  return (
    <Panel
      title="Playground"
      sub="Try a model. Each message is charged to your budget."
      right={
        <Select compact ariaLabel="Model" className="max-w-[52%]" value={model} onChange={setModel} options={models.map((m) => ({ value: m.id, label: m.name }))} />
      }
      className="flex flex-col"
    >
      <div ref={box} className="h-[340px] space-y-3 overflow-y-auto rounded-[14px] bg-black/25 p-4 text-[14px]">
        {msgs.length === 0 ? (
          <p className="text-muted">{ready ? "Ask anything to get started." : "Lock a budget first, then ask anything here."}</p>
        ) : (
          msgs.map((m, i) => (
            <div key={i} className={clsx("max-w-[92%] rounded-[14px] px-3.5 py-2.5 whitespace-pre-wrap", m.role === "user" ? "ml-auto bg-white/10 text-fg" : "bg-lp-blue/[0.16] text-fg")}>
              {m.content || <span className="text-muted">…</span>}
            </div>
          ))
        )}
      </div>
      {err && <div className="mt-3"><Notice kind="error">{err}</Notice></div>}
      <form
        className="mt-3 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void ask();
        }}
      >
        <input className={inputCls} value={text} onChange={(e) => setText(e.target.value)} placeholder="Type a message" aria-label="Message" />
        <Btn type="submit" busy={busy} disabled={!ready || !text.trim()}>
          Send
        </Btn>
        {msgs.length > 0 && !busy && (
          <Btn variant="glass" onClick={() => setMsgs([])}>
            Clear
          </Btn>
        )}
      </form>
    </Panel>
  );
}
