"use client";
// Agent automation tab: the user writes one prompt; the agent names it, schedules it, and runs it on its own.
import clsx from "clsx";
import { useCallback, useEffect, useState } from "react";
import { useLangTag, useT } from "@/lib/i18n";
import type { Translate } from "@/lib/locale";
import { BRAND } from "@/lib/site";
import type { Address, Hex } from "viem";
import { ABI, api, ensureAllowance, jobIdFrom, send, type Session } from "@/lib/unitary";
import { Badge, Btn, Notice, Panel, Select, Skeleton, inputCls, useAction } from "./kit";
import { parseUnits } from "viem";
import { TX_ABI } from "./Deposit";

type Schedule =
  | { kind: "once"; at: string }
  | { kind: "interval"; everyMinutes: number }
  | { kind: "daily"; times: string[]; weekdays?: number[]; monthDays?: number[] };
type Step = { tool: string; detail?: string; ok: boolean };
type Run = { id: string; startedBy: "schedule" | "manual"; status: "running" | "ok" | "quiet" | "failed"; output: string | null; error: string | null; steps: Step[]; startedAt: string; finishedAt: string | null; cost: string };
type Automation = {
  id: string;
  name: string;
  summary: string;
  prompt: string;
  task: string;
  schedule: Schedule;
  timezone: string;
  model: string;
  status: "active" | "paused" | "done";
  pausedReason: "user" | "budget" | "failures" | null;
  canStopMachines: boolean;
  webhookHost: string | null;
  running: boolean;
  nextRunAt: string | null;
  lastRunAt: string | null;
  runCount: number;
  lastRun: Run | null;
};
type Proposal = {
  id: string;
  automationName: string;
  kind: "rent" | "extend" | "buy";
  credits: string | null;
  payToken: string | null;
  payAmount: string | null;
  listingId: Hex | null;
  jobId: string | null;
  gpu: string | null;
  vramGb: number | null;
  minutes: number;
  template: string | null;
  reason: string | null;
  ccPerHour: string | null;
  cost: string | null;
  ready: boolean;
  expiresAt: string;
};
type BuyQuote = {
  asset: { symbol: string };
  amountIn: string;
  credits: string;
  tx: { to: Address; functionName: string; args: string[]; value: string; abi: keyof typeof TX_ABI; approve?: { token: Address; spender: Address; amount: string } };
};
type Overview = {
  proposals?: Proposal[];
  agentLimit?: { vault: Address; balance: string } | null;
  enabled: boolean;
  allowed: boolean;
  budgetLeft: string;
  spent: string;
  models: Array<{ id: string; name: string }>;
  defaultModel: string | null;
  limits: { max: number; minIntervalMinutes: number; maxCreditsPerRun: number };
  items: Automation[];
};

const num = (v: number | string, max = 2) => Number(v).toLocaleString(undefined, { maximumFractionDigits: max });

const EXAMPLES: Array<[string, string]> = [
  ["Every morning at 9, tell me the three cheapest GPUs with at least 24 GB.", "每天早上 9 点，告诉我显存不低于 24 GB 的三款最便宜的 GPU。"],
  ["Every hour, check my machines and stop any that has less than 10 minutes left.", "每小时检查一次我的机器，剩余不足 10 分钟的就停掉。"],
  ["Watch https://news.ycombinator.com and tell me when a post about GPUs reaches the front page.", "关注 https://news.ycombinator.com ，有关于 GPU 的帖子上首页时告诉我。"],
  ["Find the cheapest GPU with at least 24 GB and get it ready to rent for 2 hours with Jupyter.", "找出显存不低于 24 GB 的最便宜的 GPU，并准备好租用 2 小时（带 Jupyter）。"],
  ["Every 30 minutes, if any of my machines has less than 15 minutes left, prepare 60 more minutes for it.", "每 30 分钟检查一次：如果我的某台机器剩余不足 15 分钟，就为它准备续时 60 分钟。"],
];

const DAYS_EN = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const DAYS_ZH = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];

/** "Every day at 09:00", "Every 2 hours", "Once" in the page language. */
function scheduleText(s: Schedule, t: Translate, when: (iso: string) => string): string {
  if (s.kind === "once") return t(`Once, ${when(s.at)}`, `一次，${when(s.at)}`);
  if (s.kind === "interval") {
    const m = s.everyMinutes;
    if (m % 1440 === 0) return m === 1440 ? t("Every day", "每天") : t(`Every ${m / 1440} days`, `每 ${m / 1440} 天`);
    if (m % 60 === 0) return m === 60 ? t("Every hour", "每小时") : t(`Every ${m / 60} hours`, `每 ${m / 60} 小时`);
    return t(`Every ${m} minutes`, `每 ${m} 分钟`);
  }
  const times = [...s.times].sort().join(", ");
  const days = [...(s.weekdays ?? [])].sort();
  if (s.monthDays?.length) {
    const d = [...s.monthDays].sort((a, b) => a - b).join(", ");
    return t(`Day ${d} of each month at ${times}`, `每月 ${d} 日 ${times}`);
  }
  if (days.length && days.length < 7) {
    if (days.join() === "1,2,3,4,5") return t(`Weekdays at ${times}`, `工作日 ${times}`);
    if (days.join() === "0,6") return t(`Weekends at ${times}`, `周末 ${times}`);
    return t(`${days.map((d) => DAYS_EN[d]).join(", ")} at ${times}`, `${days.map((d) => DAYS_ZH[d]).join("、")} ${times}`);
  }
  return t(`Every day at ${times}`, `每天 ${times}`);
}

const TOOL: Record<string, [string, string]> = {
  fetch_url: ["Read", "读取"],
  gpu_prices: ["GPU prices", "GPU 价格"],
  my_account: ["Your account", "你的账户"],
  stop_machine: ["Stopped machine", "停止机器"],
  remember: ["Saved a note", "保存备注"],
  prepare_rental: ["Rental", "租用"],
  prepare_purchase: ["Prepared purchase", "已准备购买"],
  prepare_extension: ["Prepared more time", "已准备续时"],
};

const duration = (m: number, t: Translate) =>
  m % 1440 === 0 ? t(`${m / 1440} ${m === 1440 ? "day" : "days"}`, `${m / 1440} 天`) : m >= 60 ? t(`${Number((m / 60).toFixed(1))} ${m === 60 ? "hour" : "hours"}`, `${Number((m / 60).toFixed(1))} 小时`) : t(`${m} minutes`, `${m} 分钟`);

export function AutomationsTab({ s, onChange, onGoAi, onGoGpus }: { s: Session; onChange: () => Promise<void>; onGoAi: () => void; onGoGpus: () => void }) {
  const [data, setData] = useState<Overview>();
  const [prompt, setPrompt] = useState("");
  const [model, setModel] = useState("");
  const a = useAction();
  const t = useT();
  const langTag = useLangTag();

  const load = useCallback(
    () =>
      api<Overview>("/v1/automations")
        .then((d) => {
          setData(d);
          setModel((m) => m || d.defaultModel || "");
        })
        .catch(() => undefined),
    [],
  );
  useEffect(() => {
    const first = setTimeout(() => void load(), 0);
    const timer = setInterval(() => void load(), 4000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [load]);

  const when = useCallback((iso: string) => new Date(iso).toLocaleString(langTag, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }), [langTag]);
  const noBudget = !!data && Number(data.budgetLeft) <= 0;
  const text = prompt.trim();

  /** The one thing the agent cannot do: sign. Open (or extend) the job with the owner's wallet, as the agent prepared it. */
  const sign = (p: Proposal) =>
    a.run(`auto-sign${p.id}`, async () => {
      const escrow = s.cfg.contracts.JobEscrow as Address;
      if (p.kind === "buy") {
        // Priced at this moment: the quote is good for two minutes and guarantees a minimum, like a deposit you review yourself.
        const q = await api<BuyQuote>(`/v1/automations/proposals/${p.id}/quote`, { body: {} });
        if (q.tx.approve) await ensureAllowance(s, q.tx.approve.token, q.tx.approve.spender, BigInt(q.tx.approve.amount));
        const hash = await s.wallet.writeContract({
          address: q.tx.to,
          abi: TX_ABI[q.tx.abi] as never,
          functionName: q.tx.functionName as never,
          args: q.tx.args.map((x) => (/^\d+$/.test(x) ? BigInt(x) : x)) as never,
          value: BigInt(q.tx.value),
          account: s.address,
          chain: s.chain,
        });
        const r = await s.pub.waitForTransactionReceipt({ hash });
        if (r.status !== "success") throw new Error(t("The price moved past your guaranteed minimum, so nothing was charged. Sign again.", "价格变动超出了最低保证，未扣款。请重新签名。"));
        await api(`/v1/automations/proposals/${p.id}`, { body: { status: "signed" } }).catch(() => undefined);
        await Promise.all([load(), onChange()]);
        return t(<>Bought about {num(q.credits)} {BRAND.credit} with {q.amountIn} {q.asset.symbol}.</>, <>已用 {q.amountIn} {q.asset.symbol} 购买约 {num(q.credits)} {BRAND.credit}。</>);
      }
      if (p.kind === "rent") {
        const spec = await api<{ specRef: Hex; escrow: Address }>("/v1/specs", { body: { kind: "gpu", listingId: p.listingId, template: p.template ?? undefined } });
        const q = await api<{ costWei: string }>("/v1/quote", { body: { listingId: p.listingId, minutes: p.minutes } });
        await ensureAllowance(s, s.cfg.contracts.ComputeCredit, spec.escrow, BigInt(q.costWei));
        const r = await send(s, spec.escrow, ABI.escrow, "openJob", [p.listingId, BigInt(p.minutes), spec.specRef]);
        const jobId = jobIdFrom(r.logs);
        await api(`/v1/automations/proposals/${p.id}`, { body: { status: "signed", jobId } }).catch(() => undefined);
        await Promise.all([load(), onChange()]);
        onGoGpus();
        return t(<>Job #{jobId} opened. Your {p.gpu} is starting.</>, <>任务 #{jobId} 已创建，你的 {p.gpu} 正在启动。</>);
      }
      const cost = BigInt(Math.ceil(Number(p.cost ?? "0") * 1e6)) * 10n ** 12n;
      await ensureAllowance(s, s.cfg.contracts.ComputeCredit, escrow, cost);
      await send(s, escrow, ABI.escrow, "topUp", [BigInt(p.jobId!), BigInt(p.minutes)]);
      await api(`/v1/automations/proposals/${p.id}`, { body: { status: "signed", jobId: p.jobId } }).catch(() => undefined);
      await Promise.all([load(), onChange()]);
      return t(<>Added {duration(p.minutes, t)} to machine #{p.jobId}.</>, <>已为机器 #{p.jobId} 增加 {duration(p.minutes, t)}。</>);
    });
  const dismiss = (p: Proposal) =>
    a.run(`auto-dismiss${p.id}`, async () => {
      await api(`/v1/automations/proposals/${p.id}`, { body: { status: "dismissed" } });
      await load();
    });
  const proposals = data?.proposals ?? [];
  const limit = data?.agentLimit ?? null;
  const [limitCc, setLimitCc] = useState("");
  const limitOk = /^\d+(\.\d{1,2})?$/.test(limitCc) && Number(limitCc) > 0;
  // The limit is a deposit in AgentVault: the agent can only turn it into rentals for this wallet, and it can be taken back at any time.
  const changeLimit = (add: boolean) =>
    a.run(add ? "auto-limit-add" : "auto-limit-take", async () => {
      const wei = parseUnits(limitCc, 18);
      if (add) await ensureAllowance(s, s.cfg.contracts.ComputeCredit, limit!.vault, wei);
      await send(s, limit!.vault, ABI.agentVault, add ? "deposit" : "withdraw", [wei]);
      setLimitCc("");
      await Promise.all([load(), onChange()]);
      return add
        ? t(<>Your agent can now spend {num(limitCc)} {BRAND.credit} more without asking.</>, <>你的智能体现在可以再自行花费 {num(limitCc)} {BRAND.credit}。</>)
        : t(<>{num(limitCc)} {BRAND.credit} are back in your wallet.</>, <>{num(limitCc)} {BRAND.credit} 已回到你的钱包。</>);
    });

  const create = () =>
    a.run("auto-create", async () => {
      const made = await api<Automation>("/v1/automations", { body: { prompt: text, model: model || undefined, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone } });
      setPrompt("");
      await load();
      return t(<>“{made.name}” is set up. {made.summary}</>, <>「{made.name}」已创建。{made.summary}</>);
    });

  if (data && !data.enabled) {
    return (
      <Panel title={t("Agent automation", "智能体自动化")} sub={t("Not available on this network yet.", "当前网络暂未开放。")}>
        <span />
      </Panel>
    );
  }

  return (
    <div className="space-y-4">
      {proposals.length > 0 && (
        <Panel
          title={t("Waiting for your signature", "等待你的签名")}
          sub={t(
            "Your agent prepared this. It picked the machine, the time and the cost; signing with your wallet is the only step left. Nothing is spent until you sign.",
            "这是你的智能体准备好的：机器、时长和费用都已选定，只差你用钱包签名。签名之前不会花费任何积分。",
          )}
          className="shadow-[inset_0_0_0_1px_rgba(125,162,255,0.35)]"
        >
          <ul className="space-y-3">
            {proposals.map((p) => (
              <li key={p.id} className="rounded-[18px] bg-lp-blue/[0.08] p-4 sm:p-5">
                <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-display text-[16.5px] font-medium tracking-[-0.02em] text-fg">
                        {p.kind === "buy"
                          ? t(`Buy ${num(p.credits ?? "0")} ${BRAND.credit} with ${p.payToken}`, `用 ${p.payToken} 购买 ${num(p.credits ?? "0")} ${BRAND.credit}`)
                          : p.kind === "rent"
                          ? t(`Rent ${p.gpu ?? "a GPU"} for ${duration(p.minutes, t)}`, `租用 ${p.gpu ?? "GPU"} ${duration(p.minutes, t)}`)
                          : t(`Add ${duration(p.minutes, t)} to ${p.gpu ?? "machine"} #${p.jobId}`, `为 ${p.gpu ?? "机器"} #${p.jobId} 增加 ${duration(p.minutes, t)}`)}
                      </h3>
                      {p.template && <Badge tone="info">{p.template === "jupyter" ? "Jupyter + PyTorch" : "ComfyUI"}</Badge>}
                      {!p.ready && <Badge tone="warn">{p.kind === "rent" ? t("out of stock now", "暂时无货") : t("machine has stopped", "机器已停止")}</Badge>}
                    </div>
                    {p.reason && <p className="mt-1 text-[13.5px] leading-relaxed text-muted">{p.reason}</p>}
                    <p className="mt-1.5 text-[12.5px] text-dim">
                      {t(`Prepared by “${p.automationName}” · valid until ${when(p.expiresAt)}`, `由「${p.automationName}」准备 · 有效期至 ${when(p.expiresAt)}`)}
                    </p>
                  </div>
                  <div className="text-right">
                    <div className="font-display text-[24px] leading-none font-medium tracking-[-0.03em] text-cyan tabular-nums">
                      {p.kind === "buy" ? `+${num(p.credits ?? "0")}` : p.cost ? num(p.cost) : "–"} <span className="text-[13px] font-normal text-muted">{BRAND.credit}</span>
                    </div>
                    {p.kind === "buy" && (
                      <div className="mt-1 text-[12px] text-dim">
                        ≈ {p.payAmount} {p.payToken} · ${(Number(p.credits ?? 0) / 100).toFixed(2)}
                      </div>
                    )}
                    {p.cost && p.ccPerHour && (
                      <div className="mt-1 text-[12px] text-dim">
                        ${(Number(p.cost) / 100).toFixed(2)} · {num(p.ccPerHour)} {BRAND.credit}/{t("hour", "小时")}
                      </div>
                    )}
                  </div>
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <Btn onClick={() => sign(p)} busy={a.busy === `auto-sign${p.id}`} disabled={!!a.busy || !p.ready}>
                    {a.busy === `auto-sign${p.id}` ? t("Confirm in your wallet…", "请在钱包中确认…") : p.kind === "buy" ? t("Sign and buy", "签名并购买") : p.kind === "rent" ? t("Sign and rent", "签名并租用") : t("Sign and add time", "签名并续时")}
                  </Btn>
                  <Btn variant="glass" onClick={() => dismiss(p)} busy={a.busy === `auto-dismiss${p.id}`} disabled={!!a.busy}>
                    {t("Not now", "暂不")}
                  </Btn>
                  <span className="text-[12px] text-dim">
                    {p.kind === "buy"
                      ? t("The exact price is fixed when you sign, with a guaranteed minimum.", "签名时锁定确切价格，并保证最低到账数量。")
                      : t("Billed per minute. Unused minutes are refunded when you stop.", "按分钟计费，停止后未使用的分钟会退还。")}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </Panel>
      )}
      {limit && (
        <Panel
          title={t("Agent spending limit", "智能体花费额度")}
          sub={t(
            `Set how many ${BRAND.credit} your agent may spend by itself. Inside this limit it rents GPUs and adds time without asking you, even while you sleep. Above it, it prepares everything and waits for your signature.`,
            `设定智能体可以自行花费多少 ${BRAND.credit}。在额度内，它会直接租用 GPU 和续时，无需你确认，你睡觉时也一样。超出额度时，它会准备好一切并等待你签名。`,
          )}
          right={
            <Badge tone={Number(limit.balance) > 0 ? "ok" : "dim"}>
              {t(`Limit left: ${num(limit.balance)} ${BRAND.credit}`, `剩余额度：${num(limit.balance)} ${BRAND.credit}`)}
            </Badge>
          }
        >
          <div className="flex flex-wrap items-center gap-2">
            <input
              className={clsx(inputCls, "w-40")}
              inputMode="decimal"
              placeholder={t("Amount in CC", "CC 数量")}
              value={limitCc}
              onChange={(e) => setLimitCc(e.target.value.trim())}
            />
            <Btn onClick={() => changeLimit(true)} busy={a.busy === "auto-limit-add"} disabled={!!a.busy || !limitOk}>
              {t("Add to limit", "增加额度")}
            </Btn>
            <Btn variant="glass" onClick={() => changeLimit(false)} busy={a.busy === "auto-limit-take"} disabled={!!a.busy || !limitOk || Number(limitCc) > Number(limit.balance)}>
              {t("Take back", "取回")}
            </Btn>
          </div>
          <p className="mt-3 text-[12.5px] leading-relaxed text-dim">
            {t(
              `These credits sit in a contract, not with us. The agent can only use them to rent machines for your wallet; it cannot send them anywhere. What a machine does not use returns to the limit, and you can take the rest back at any time.`,
              `这些积分存放在合约中，而不是由我们保管。智能体只能用它们为你的钱包租用机器，无法转到别处。机器未用完的部分会回到额度中，你随时可以取回剩余部分。`,
            )}
          </p>
        </Panel>
      )}
      <Panel
        title={t("Agent automation", "智能体自动化")}
        sub={t(
          "Write what you want done, once. The agent names it, decides when it runs, writes its own steps and then does it for you on schedule.",
          "只需写一次你想做的事。智能体会给它命名、决定运行时间、写好自己的步骤，然后按计划替你完成。",
        )}
        right={data && <Badge tone={noBudget ? "warn" : "info"}>{t(`AI budget: ${num(data.budgetLeft)} ${BRAND.credit}`, `AI 预算：${num(data.budgetLeft)} ${BRAND.credit}`)}</Badge>}
      >
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (text.length >= 8 && !a.busy) void create();
          }}
        >
          <textarea
            value={prompt}
            onChange={(e) => setPrompt(e.target.value.slice(0, 2000))}
            rows={4}
            aria-label={t("What should the agent do?", "想让智能体做什么？")}
            placeholder={t("For example: every morning at 9, tell me the three cheapest GPUs with at least 24 GB.", "例如：每天早上 9 点，告诉我显存不低于 24 GB 的三款最便宜的 GPU。")}
            className="w-full resize-y rounded-[14px] border border-transparent bg-white/[0.05] px-4 py-3.5 text-[15px] leading-relaxed text-fg outline-none transition placeholder:text-dim focus:border-cyan/60 focus:bg-white/[0.07]"
          />
          <div className="flex flex-wrap gap-2">
            {EXAMPLES.map((ex) => (
              <button
                key={ex[0]}
                type="button"
                onClick={() => setPrompt(t(ex[0], ex[1]))}
                className="max-w-full truncate rounded-full bg-white/[0.05] px-3 py-1.5 text-left text-[12.5px] text-muted transition-colors hover:bg-white/[0.09] hover:text-fg"
              >
                {t(ex[0], ex[1])}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex min-w-0 items-center gap-2 text-[13px] text-muted">
              <span className="shrink-0">{t("Agent model", "智能体模型")}</span>
              {data && data.models.length > 0 && (
                <Select compact ariaLabel={t("Agent model", "智能体模型")} className="max-w-[230px]" value={model} onChange={setModel} options={data.models.map((m) => ({ value: m.id, label: m.name }))} />
              )}
            </div>
            <Btn type="submit" busy={a.busy === "auto-create"} disabled={!data || !data.allowed || noBudget || text.length < 8 || !!a.busy}>
              {a.busy === "auto-create" ? t("The agent is planning…", "智能体正在规划…") : t("Create automation", "创建自动化")}
            </Btn>
          </div>
        </form>
        <div className="mt-4 space-y-3">
          {data && !data.allowed && <Notice kind="info">{t("Agent automation is limited to approved testers for now.", "智能体自动化目前仅对已获批准的测试用户开放。")}</Notice>}
          {data?.allowed && noBudget && (
            <Notice kind="info">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span>{t(`The agent pays for its own thinking from your AI budget. Lock some ${BRAND.credit} first; a typical run costs well under 1 ${BRAND.credit}.`, `智能体的思考费用从你的 AI 预算中扣除。请先锁定一些 ${BRAND.credit}；一次运行通常远低于 1 ${BRAND.credit}。`)}</span>
                <button type="button" className="shrink-0 underline underline-offset-4" onClick={onGoAi}>
                  {t("Open AI models", "前往 AI 模型")}
                </button>
              </div>
            </Notice>
          )}
          {a.msg && <Notice kind={a.msg.kind}>{a.msg.text}</Notice>}
        </div>
      </Panel>

      <div className="grid gap-3 sm:grid-cols-3">
        {(
          [
            [t("1. One prompt", "1. 一句话"), t("Say what you want and when, in plain words. No forms, no cron.", "用平常的话说出想做什么、什么时候做。不用填表，不用写 cron。")],
            [t("2. The agent sets it up", "2. 智能体来安排"), t("It picks the schedule in your time zone and writes its own instructions. You can read them below.", "它会按你的时区选定计划，并写好自己的执行说明，下面可以查看。")],
            [t("3. It runs on its own", "3. 自动运行"), t("It reads the web, GPU prices and your account and reports here. When it needs a GPU it prepares the rental; you only sign.", "它会读取网页、GPU 价格和你的账户并在这里汇报。需要 GPU 时它会准备好租用，你只需签名。")],
          ] as const
        ).map(([title, body]) => (
          <div key={title} className="glass rounded-[18px] p-4">
            <div className="text-[13.5px] font-medium text-fg">{title}</div>
            <p className="mt-1 text-[12.5px] leading-relaxed text-muted">{body}</p>
          </div>
        ))}
      </div>

      <Panel
        title={t("Your automations", "你的自动化")}
        sub={data ? t(`${data.items.length} of ${data.limits.max} · ${num(data.spent, 4)} ${BRAND.credit} spent by agents so far`, `${data.items.length} / ${data.limits.max} · 智能体累计花费 ${num(data.spent, 4)} ${BRAND.credit}`) : undefined}
      >
        {!data ? (
          <Skeleton rows={2} />
        ) : data.items.length === 0 ? (
          <p className="text-[14px] text-muted">{t("Nothing yet. Write a prompt above, or tap an example, and your first agent starts working.", "还没有自动化。在上面写一句话，或点一个示例，你的第一个智能体就会开始工作。")}</p>
        ) : (
          <ul className="space-y-3">
            {data.items.map((it) => (
              <Card key={it.id} it={it} a={a} reload={load} when={when} noBudget={noBudget} />
            ))}
          </ul>
        )}
      </Panel>

      <p className="px-1 text-[12.5px] leading-relaxed text-dim">
        {data &&
          t(
            `The agent can read public web pages, GPU prices and your account, stop your machines when your prompt asks for it, and prepare a rental, more time or a purchase of credits for you to sign. Without a spending limit it cannot spend your ${BRAND.credit}: your wallet signature is the last step. It can never send tokens or sign for you. A run stops at ${num(data.limits.maxCreditsPerRun, 0)} ${BRAND.credit}, and a schedule can repeat at most every ${data.limits.minIntervalMinutes} minutes.`,
            `智能体可以读取公开网页、GPU 价格和你的账户，在你的指令要求时停止你的机器，并为你准备好租用、续时或购买积分，等你签名。未设置花费额度时，它不能花费你的 ${BRAND.credit}：最后一步是你的钱包签名。它永远不能转账，也不能替你签名。单次运行上限为 ${num(data.limits.maxCreditsPerRun, 0)} ${BRAND.credit}，计划最快每 ${data.limits.minIntervalMinutes} 分钟重复一次。`,
          )}
      </p>
    </div>
  );
}

function Card({ it, a, reload, when, noBudget }: { it: Automation; a: ReturnType<typeof useAction>; reload: () => Promise<unknown>; when: (iso: string) => string; noBudget: boolean }) {
  const [open, setOpen] = useState(false);
  const [runs, setRuns] = useState<Run[]>();
  const [sure, setSure] = useState(false);
  const t = useT();
  const last = it.lastRun;
  const working = it.running || last?.status === "running";

  const loadRuns = useCallback(() => api<Run[]>(`/v1/automations/${it.id}/runs`).then(setRuns).catch(() => undefined), [it.id]);
  // Keep the history in step while it is open: a new run changes lastRun.
  const lastKey = `${last?.id}:${last?.status}`;
  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => void loadRuns(), 0);
    return () => clearTimeout(timer);
  }, [open, lastKey, loadRuns]);

  const act = (name: string, fn: () => Promise<unknown>, done?: string) =>
    a.run(`${name}${it.id}`, async () => {
      await fn();
      await reload();
      return done;
    });
  const runNow = () => act("auto-run", () => api(`/v1/automations/${it.id}/run`, { method: "POST", body: {} }), t(`“${it.name}” is running now.`, `「${it.name}」正在运行。`));
  const setStatus = (status: "active" | "paused") => act("auto-status", () => api(`/v1/automations/${it.id}/status`, { body: { status } }));
  const remove = () => act("auto-del", () => api(`/v1/automations/${it.id}`, { method: "DELETE" }));

  const badge = working ? (
    <Badge tone="info">
      <span className="size-1.5 animate-pulse rounded-full bg-current" />
      {t("running", "运行中")}
    </Badge>
  ) : it.status === "active" ? (
    <Badge tone="ok">{t("active", "生效中")}</Badge>
  ) : it.status === "done" ? (
    <Badge tone="dim">{t("finished", "已完成")}</Badge>
  ) : (
    <Badge tone="warn">{it.pausedReason === "budget" ? t("paused: budget empty", "已暂停：预算用尽") : it.pausedReason === "failures" ? t("paused: kept failing", "已暂停：连续失败") : t("paused", "已暂停")}</Badge>
  );

  return (
    <li className="rounded-[18px] bg-white/[0.035] p-4 shadow-[inset_0_0_0_1px_rgba(255,255,255,0.06)] sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-display text-[16.5px] font-medium tracking-[-0.02em] text-fg">{it.name}</h3>
            {badge}
          </div>
          <p className="mt-1 text-[13.5px] leading-relaxed text-muted">{it.summary}</p>
        </div>
        <div className="text-[12.5px] leading-relaxed text-muted sm:text-right">
          <div className="text-fg">{scheduleText(it.schedule, t, when)}</div>
          {it.nextRunAt && <div>{t(`Next run ${when(it.nextRunAt)}`, `下次运行 ${when(it.nextRunAt)}`)}</div>}
          {it.schedule.kind === "daily" && <div className="text-dim">{it.timezone}</div>}
        </div>
      </div>

      <div className="mt-3 rounded-[14px] bg-black/25 p-3.5 text-[13.5px] leading-relaxed">
        {!last ? (
          <span className="text-muted">{it.nextRunAt ? t(`No run yet. The first one is ${when(it.nextRunAt)}.`, `尚未运行。首次运行时间：${when(it.nextRunAt)}。`) : t("No run yet.", "尚未运行。")}</span>
        ) : last.status === "running" ? (
          <span className="text-cyan">{t("The agent is working on it…", "智能体正在处理…")}</span>
        ) : (
          <>
            <div className="mb-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-dim">
              <span>{t(`Last run ${when(last.startedAt)}`, `上次运行 ${when(last.startedAt)}`)}</span>
              <span>{num(last.cost, 4)} {BRAND.credit}</span>
            </div>
            <RunBody run={last} clamp={!open} />
          </>
        )}
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Btn variant="glass" onClick={runNow} busy={a.busy === `auto-run${it.id}`} disabled={!!a.busy || working || noBudget}>
          {t("Run now", "立即运行")}
        </Btn>
        {it.status === "active" && (
          <Btn variant="glass" onClick={() => setStatus("paused")} busy={a.busy === `auto-status${it.id}`} disabled={!!a.busy}>
            {t("Pause", "暂停")}
          </Btn>
        )}
        {it.status === "paused" && (
          <Btn variant="glass" onClick={() => setStatus("active")} busy={a.busy === `auto-status${it.id}`} disabled={!!a.busy}>
            {t("Resume", "恢复")}
          </Btn>
        )}
        <Btn variant="glass" onClick={() => setOpen((v) => !v)}>
          {open ? t("Hide details", "收起详情") : t(`Details · ${it.runCount} ${it.runCount === 1 ? "run" : "runs"}`, `详情 · ${it.runCount} 次运行`)}
        </Btn>
        <span className="grow" />
        {sure ? (
          <>
            <Btn variant="danger" onClick={remove} busy={a.busy === `auto-del${it.id}`} disabled={!!a.busy}>
              {t("Delete it", "确认删除")}
            </Btn>
            <Btn variant="glass" onClick={() => setSure(false)}>
              {t("Keep", "保留")}
            </Btn>
          </>
        ) : (
          <button type="button" className="px-2 text-[12.5px] text-dim hover:text-red-300" onClick={() => setSure(true)}>
            {t("Delete", "删除")}
          </button>
        )}
      </div>

      {open && (
        <div className="mt-4 space-y-4 border-t border-line pt-4 text-[13px]">
          <Detail label={t("Your prompt", "你的指令")}>{it.prompt}</Detail>
          <Detail label={t("What the agent wrote for itself", "智能体为自己写的说明")}>{it.task}</Detail>
          <div className="flex flex-wrap gap-2">
            <Badge>{it.model}</Badge>
            {it.canStopMachines && <Badge tone="warn">{t("may stop your machines", "可停止你的机器")}</Badge>}
            {it.webhookHost && <Badge tone="info">{t(`also posts to ${it.webhookHost}`, `同时发送到 ${it.webhookHost}`)}</Badge>}
          </div>
          <div>
            <div className="mb-2 text-[12px] text-dim">{t("Runs", "运行记录")}</div>
            {!runs ? (
              <Skeleton rows={1} />
            ) : runs.length === 0 ? (
              <p className="text-muted">{t("No runs yet.", "暂无运行记录。")}</p>
            ) : (
              <ul className="divide-y divide-line">
                {runs.map((r) => (
                  <li key={r.id} className="py-2.5">
                    <div className="mb-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-dim">
                      <span className="text-muted">{when(r.startedAt)}</span>
                      <span>{r.startedBy === "manual" ? t("run by you", "手动运行") : t("on schedule", "按计划")}</span>
                      <span>{num(r.cost, 4)} {BRAND.credit}</span>
                    </div>
                    {r.status === "running" ? <span className="text-cyan">{t("Working…", "处理中…")}</span> : <RunBody run={r} clamp />}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </li>
  );
}

function Detail({ label, children }: { label: string; children: string }) {
  return (
    <div>
      <div className="mb-1 text-[12px] text-dim">{label}</div>
      <p className="whitespace-pre-wrap break-words leading-relaxed text-muted">{children}</p>
    </div>
  );
}

function RunBody({ run, clamp }: { run: Run; clamp: boolean }) {
  const t = useT();
  return (
    <div>
      {run.status === "failed" ? (
        <p className="text-red-300">{run.error ?? t("The run failed.", "运行失败。")}</p>
      ) : run.status === "quiet" ? (
        <p className="text-muted">{t("Checked. Nothing to report this time.", "已检查，这次没有需要汇报的内容。")}</p>
      ) : (
        <p className={clsx("whitespace-pre-wrap break-words text-fg", clamp && "line-clamp-6")}>{run.output}</p>
      )}
      {run.steps.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {run.steps.map((s, i) => (
            <span key={i} className={clsx("max-w-full truncate rounded-md px-1.5 py-0.5 text-[11.5px]", s.ok ? "bg-white/[0.06] text-muted" : "bg-red-500/10 text-red-300")}>
              {TOOL[s.tool] ? t(TOOL[s.tool][0], TOOL[s.tool][1]) : s.tool}
              {s.detail ? ` ${s.detail}` : ""}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
