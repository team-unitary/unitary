"use client";
// AI models tab: lock a credit budget, then use any listed model from the playground or with an API key.
import clsx from "clsx";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { formatUnits, parseUnits, type Address, type Hex } from "viem";
import { useLocale, useT } from "@/lib/i18n";
import { BRAND } from "@/lib/site";
import { ABI, API_URL, api, authHeader, balances, ensureAllowance, friendlyError, send, type Me, type Session } from "@/lib/unitary";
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
  keys: Array<{ id: string; prefix?: string; last4: string; label: string | null; created_at: string }>;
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
  const t = useT();

  const load = useCallback(() => api<Account>("/v1/ai/account").then(setAcct).catch(() => undefined), []);
  useEffect(() => {
    api<{ data: Model[] }>("/v1/ai/models")
      .then((r) => {
        setModels(r.data);
        setModel((m) => m || (r.data.find((x) => x.id.includes("sonnet")) ?? r.data[0])?.id || "");
      })
      .catch(() => setModels([]));
    void load();
    const timer = setInterval(load, 5000);
    return () => clearInterval(timer);
  }, [load]);

  const makers = useMemo(() => [...new Set((models ?? []).map((m) => m.owned_by))], [models]);
  const shown = useMemo(() => (models ?? []).filter((m) => maker === "all" || m.owned_by === maker), [models, maker]);
  const budget = acct?.budgets[0];

  if (models && models.length === 0) {
    return (
      <Panel title={t("AI models", "AI 模型")} sub={t("Not available on this network yet.", "当前网络暂未开放。")}>
        <span />
      </Panel>
    );
  }

  return (
    <div className="space-y-4">
      {acct && !acct.allowed && <Notice kind="info">{t("AI models are limited to approved testers for now. You can browse prices; locking a budget is not open to this wallet yet.", "AI 模型目前仅对已获批准的测试用户开放。你可以先查看价格；此钱包暂时还不能锁定预算。")}</Notice>}
      {a.msg && <Notice kind={a.msg.kind}>{a.msg.text}</Notice>}
      <div className="grid gap-4 lg:grid-cols-[1fr_1.25fr] [&>*]:min-w-0">
        <div className="space-y-4 [&>*]:min-w-0">
          <BudgetPanel s={s} acct={acct} a={a} reload={async () => void (await Promise.all([load(), onChange()]))} />
          <KeysPanel acct={acct} a={a} reload={load} model={model} />
        </div>
        <Playground models={models ?? []} model={model} setModel={setModel} ready={!!budget} onDone={load} />
      </div>

      <Panel
        title={t("Models and prices", "模型与价格")}
        sub={t(`${BRAND.credit} per 1M tokens (1 ${BRAND.credit} = $0.01). You pay only for the tokens you use.`, `每 100 万 token 的 ${BRAND.credit} 价格（1 ${BRAND.credit} = $0.01）。只为实际使用的 token 付费。`)}
        right={
          <Select compact ariaLabel={t("Filter by maker", "按厂商筛选")} value={maker} onChange={setMaker} options={[{ value: "all", label: t("All", "全部") }, ...makers.map((m) => ({ value: m, label: MAKERS[m] ?? m }))]} />
        }
      >
        {!models ? (
          <p className="text-[14px] text-muted">{t("Loading prices…", "正在加载价格…")}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[520px] text-left text-[13.5px]">
              <thead className="text-[12.5px] text-muted">
                <tr>
                  <th className="pb-2 font-medium">{t("Model", "模型")}</th>
                  <th className="pb-2 text-right font-medium">{t("Input", "输入")}</th>
                  <th className="pb-2 text-right font-medium">{t("Output", "输出")}</th>
                  <th className="pb-2 text-right font-medium">{t("Context", "上下文")}</th>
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

      <Panel
        title={t("Recent usage", "最近使用")}
        sub={acct ? t(`${num(acct.totals.requests, 0)} requests · ${num(acct.totals.spent, 4)} ${BRAND.credit} in total`, `共 ${num(acct.totals.requests, 0)} 次请求 · 合计 ${num(acct.totals.spent, 4)} ${BRAND.credit}`) : undefined}
      >
        {!acct ? (
          <p className="text-[14px] text-muted">{t("Loading…", "加载中…")}</p>
        ) : acct.usage.length === 0 ? (
          <p className="text-[14px] text-muted">{t("Nothing yet. Every request you make shows up here with its cost.", "暂无记录。你发出的每次请求及其费用都会显示在这里。")}</p>
        ) : (
          <ul className="divide-y divide-line text-[13px]">
            {acct.usage.slice(0, 12).map((u, i) => (
              <li key={i} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="font-mono text-[12.5px] text-fg">{u.model}</span>
                <span className="text-muted tabular-nums">
                  {t(`${num(u.inputTokens, 0)} in · ${num(u.outputTokens, 0)} out`, `输入 ${num(u.inputTokens, 0)} · 输出 ${num(u.outputTokens, 0)}`)} · <span className="text-fg">{num(u.cost, 4)} {BRAND.credit}</span>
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
  const t = useT();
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
    const first = setTimeout(go, 0);
    const timer = setInterval(go, 5000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [readAvail]);
  const max = avail === undefined ? undefined : Math.min(avail, 43_200);
  const over = avail !== undefined && cc > avail;
  /** Read the balance again at the moment of the click, so a stale number never sends the wallet a doomed transaction. */
  const check = async () => {
    if (!(cc >= 1) || cc > 43_200) throw new Error(t(`Enter between 1 and 43,200 ${BRAND.credit}.`, `请输入 1 到 43,200 之间的 ${BRAND.credit} 数量。`));
    const now = await readAvail();
    if (cc > now) throw new Error(
        t(
          `You have ${num(now, 0)} ${BRAND.credit} available. Enter ${num(now, 0)} or less, or buy more in Credits.`,
          `你有 ${num(now, 0)} ${BRAND.credit} 可用。请输入不超过 ${num(now, 0)} 的数量，或到「积分」页购买更多。`,
        ),
      );
  };

  const lock = () =>
    a.run("ai-lock", async () => {
      if (!acct) throw new Error(t("Still loading, try again in a moment.", "仍在加载，请稍后再试。"));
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
      return t(<>{num(cc, 0)} {BRAND.credit} locked. You can use any model now.</>, <>已锁定 {num(cc, 0)} {BRAND.credit}，现在可以使用任意模型了。</>);
    });
  const add = (jobId: string) =>
    a.run("ai-add", async () => {
      await check();
      await ensureAllowance(s, s.cfg.contracts.ComputeCredit, escrow, parseUnits(String(cc), 18));
      await send(s, escrow, ABI.escrow, "topUp", [BigInt(jobId), BigInt(cc)]);
      await new Promise((r) => setTimeout(r, 2500));
      await reload();
      return t(<>Added {num(cc, 0)} {BRAND.credit} to your budget.</>, <>已向预算添加 {num(cc, 0)} {BRAND.credit}。</>);
    });
  const close = (jobId: string) =>
    a.run("ai-close", async () => {
      await api(`/v1/jobs/${jobId}/stop`, { method: "POST", body: {} });
      await reload();
      return t(<>Closing your budget. Unused credits come back to your wallet when the receipt is written.</>, <>正在关闭预算。收据上链后，未使用的积分会退回你的钱包。</>);
    });

  const pct = budget ? Math.min(100, (Number(budget.spent) / Math.max(1, Number(budget.budget))) * 100) : 0;
  return (
    <Panel title={t("Your AI budget", "你的 AI 预算")} sub={t("Lock credits once, spend them on any model. Stop any time and the unused part comes back.", "一次锁定积分，可用于任意模型。随时可以停止，未使用的部分会退还。")}>
      {!acct ? (
        <p className="text-[14px] text-muted">{t("Loading…", "加载中…")}</p>
      ) : (
        <div className="space-y-4">
          {budget && (
            <div>
              <div className="flex items-baseline justify-between gap-3">
                <span className="font-display text-[30px] font-medium tracking-[-0.04em] text-cyan tabular-nums">
                  {num(budget.remaining)} <span className="text-[13px] font-normal text-muted">{t(`${BRAND.credit} left`, `${BRAND.credit} 剩余`)}</span>
                </span>
                <span className="flex items-center gap-2">
                  {budget.autoRenew && <Badge tone="info">{t("auto top-up", "自动充值")}</Badge>}
                  <Badge tone="ok">{t("active", "生效中")}</Badge>
                </span>
              </div>
              <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/5">
                <div className="h-full rounded-full bg-[linear-gradient(90deg,#2a5bf2,#7da2ff)]" style={{ width: `${pct}%` }} />
              </div>
              <p className="mt-2 text-[13px] text-muted">
                {t(
                  `${num(budget.spent, 4)} of ${num(budget.budget, 0)} ${BRAND.credit} used · budget #${budget.jobId}`,
                  `已使用 ${num(budget.spent, 4)} / ${num(budget.budget, 0)} ${BRAND.credit} · 预算 #${budget.jobId}`,
                )}
              </p>
            </div>
          )}
          <Field
            label={budget ? t(`Add ${BRAND.credit}`, `添加 ${BRAND.credit}`) : t(`${BRAND.credit} to lock`, `要锁定的 ${BRAND.credit}`)}
            hint={
              over
                ? undefined
                : cc > 0
                  ? t(`${num(cc, 0)} ${BRAND.credit} = $${(cc / 100).toFixed(2)}. Bonus credits are used first.`, `${num(cc, 0)} ${BRAND.credit} = $${(cc / 100).toFixed(2)}。优先使用奖励积分。`)
                  : max === undefined
                    ? t("Reading your balance…", "正在读取余额…")
                    : max >= 1
                      ? t(`Enter how many ${BRAND.credit} to ${budget ? "add" : "lock"}, up to ${num(max, 0)}.`, `输入要${budget ? "添加" : "锁定"}的 ${BRAND.credit} 数量，最多 ${num(max, 0)}。`)
                      : undefined
            }
          >
            <div className="mb-2 flex items-center justify-between gap-3 text-[13px] text-muted">
              <span>
                {t("Available in your wallet:", "钱包可用：")}{" "}
                <span className="text-fg tabular-nums">{avail === undefined ? "…" : `${num(avail, 0)} ${BRAND.credit}`}</span>
              </span>
              <button
                type="button"
                className="rounded-md bg-white/[0.07] px-2 py-0.5 text-[12px] font-medium text-fg hover:bg-white/[0.12] disabled:opacity-40"
                disabled={!max || max < 1}
                onClick={() => setAmount(String(max))}
              >
                {t("MAX", "最大")}
              </button>
            </div>
            <input
              className={clsx(inputCls, over && "!border-red-400/60")}
              inputMode="numeric"
              value={amount}
              onChange={(e) => setAmount(e.target.value.replace(/[^\d]/g, ""))}
              placeholder={max && max >= 1 ? t(`Up to ${num(max, 0)}`, `最多 ${num(max, 0)}`) : "0"}
              aria-invalid={over}
            />
          </Field>
          {over && (
            <Notice kind="error">
              {t(
                `You have ${num(avail!, 0)} ${BRAND.credit} available, so ${num(cc, 0)} is too much. Enter ${num(avail!, 0)} or less, or buy more in Credits.`,
                `你有 ${num(avail!, 0)} ${BRAND.credit} 可用，${num(cc, 0)} 超出了余额。请输入不超过 ${num(avail!, 0)} 的数量，或到「积分」页购买更多。`,
              )}
            </Notice>
          )}
          {avail !== undefined && avail < 1 && <Notice kind="info">{t(`No ${BRAND.credit} in this wallet yet. Buy some in the Credits tab first.`, `这个钱包里还没有 ${BRAND.credit}。请先到「积分」页购买。`)}</Notice>}
          {!budget && (
            <label className="flex items-start gap-2.5 text-[13px] text-muted">
              <input type="checkbox" className="mt-0.5 accent-[#2a5bf2]" checked={autoRenew} onChange={(e) => setAutoRenew(e.target.checked)} />
              <span>
                {t(
                  `Auto top-up: add ${num(acct.autoRenewCC, 0)} ${BRAND.credit} from my wallet when the budget runs low.`,
                  `自动充值：预算不足时，从我的钱包自动添加 ${num(acct.autoRenewCC, 0)} ${BRAND.credit}。`,
                )}
              </span>
            </label>
          )}
          <div className="flex flex-wrap gap-2">
            {budget ? (
              <>
                <Btn onClick={() => add(budget.jobId)} busy={a.busy === "ai-add"} disabled={!!a.busy || over || cc < 1}>
                  {t("Add credits", "添加积分")}
                </Btn>
                <Btn variant="danger" onClick={() => close(budget.jobId)} busy={a.busy === "ai-close"} disabled={!!a.busy}>
                  {t("Close and refund", "关闭并退还")}
                </Btn>
              </>
            ) : (
              <Btn onClick={lock} busy={a.busy === "ai-lock"} disabled={!acct.allowed || !!a.busy || over || cc < 1}>
                {t("Lock credits", "锁定积分")}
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
  const t = useT();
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
  const snippet = `curl ${base}/chat/completions \\\n  -H "Authorization: Bearer ${fresh ?? "uni_..."}" \\\n  -H "Content-Type: application/json" \\\n  -d '{"model":"${model || "anthropic/claude-sonnet-5.5"}","messages":[{"role":"user","content":"Hello"}]}'`;

  return (
    <Panel
      title={t("Use it from your code", "在代码中使用")}
      sub={t("Works with any OpenAI-compatible client: set the base URL and your Unitary key.", "适用于任何兼容 OpenAI 的客户端：设置基础 URL 和你的 Unitary 密钥即可。")}
      right={
        <Btn variant="glass" onClick={create} busy={a.busy === "ai-key"}>
          {t("New key", "新建密钥")}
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
                {copied ? t("Copied", "已复制") : t("Copy", "复制")}
              </button>
            </div>
            <div className="mt-1 text-[12px] opacity-80">{t("Copy it now. It is not shown again.", "请立即复制，之后不会再显示。")}</div>
          </Notice>
        )}
        {acct && acct.keys.length > 0 && (
          <ul className="space-y-1.5 text-[13px]">
            {acct.keys.map((k) => (
              <li key={k.id} className="flex items-center justify-between gap-3">
                <span className="font-mono text-muted">{k.prefix ?? "uk"}_…{k.last4}</span>
                <button className="text-[12px] text-red-300" onClick={() => remove(k.id)} disabled={a.busy === `ai-del${k.id}`}>
                  {t("Delete", "删除")}
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="text-[12px] text-muted">
          {t("Base URL", "基础 URL")} <code className="font-mono text-fg">{base}</code>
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
  const t = useT();
  const locale = useLocale();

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
        throw new Error((typeof j.error === "object" ? j.error?.message : j.error) ?? t("The request failed.", "请求失败。"));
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
      setErr(locale === "zh" ? friendlyError(e, locale) : (e as Error).message);
      setMsgs(history);
    } finally {
      setBusy(false);
      setTimeout(() => void onDone(), 1500);
    }
  };

  return (
    <Panel
      title={t("Playground", "在线试用")}
      sub={t("Try a model. Each message is charged to your budget.", "选个模型试一试。每条消息都会从你的预算中扣费。")}
      right={
        <Select compact ariaLabel={t("Model", "模型")} className="max-w-[52%]" value={model} onChange={setModel} options={models.map((m) => ({ value: m.id, label: m.name }))} />
      }
      className="flex flex-col"
    >
      <div ref={box} className="h-[340px] space-y-3 overflow-y-auto rounded-[14px] bg-black/25 p-4 text-[14px]">
        {msgs.length === 0 ? (
          <p className="text-muted">{ready ? t("Ask anything to get started.", "随便问点什么，开始体验吧。") : t("Lock a budget first, then ask anything here.", "请先锁定预算，然后就可以在这里提问。")}</p>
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
        <input className={inputCls} value={text} onChange={(e) => setText(e.target.value)} placeholder={t("Type a message", "输入消息")} aria-label={t("Message", "消息")} />
        <Btn type="submit" busy={busy} disabled={!ready || !text.trim()}>
          {t("Send", "发送")}
        </Btn>
        {msgs.length > 0 && !busy && (
          <Btn variant="glass" onClick={() => setMsgs([])}>
            {t("Clear", "清空")}
          </Btn>
        )}
      </form>
    </Panel>
  );
}
