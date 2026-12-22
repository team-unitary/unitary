"use client";
// Tasks: things to do on Unitary once, each with a small USDG reward the wallet claims itself.
import clsx from "clsx";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { useLocale, useT } from "@/lib/i18n";
import { L, type Loc } from "@/lib/locale";
import { BRAND } from "@/lib/site";
import type { Hex } from "viem";
import { ABI, api, send, serverText, txUrl, type Session } from "@/lib/unitary";
import { Badge, Btn, Notice, Panel, Skeleton, useAction } from "./kit";

type TaskId =
  | "first-purchase"
  | "send-credits"
  | "connect-key"
  | "use-ai"
  | "create-ai-key"
  | "buy-with-token"
  | "first-rental"
  | "use-template"
  | "host-agent"
  | "create-automation"
  | "earn-gpu";
type Status = "locked" | "todo" | "claimable" | "claimed";
type Task = { id: TaskId; rewardUsdg: string; status: Status; progress?: { current: number; target: number }; claimTx?: string };
type TasksData = { open: boolean; closedReason: string | null; minPurchaseUsd: number; rentalMinMinutes: number; earnedUsdg: string; tasks: Task[] };
type Claim = { rewardUsdg: string; tx: { to: `0x${string}`; args: string[] } };
/** Tabs of the app a task sends the user to. */
export type TaskTarget = "credits" | "rent" | "keys" | "ai" | "auto" | "earn";

const money = (v: number | string) => `$${Number(v).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** What each task says on screen. Tasks come from the backend by id; one this page does not know is left out. */
const COPY: Record<TaskId, { title: Loc; what: (d: TasksData) => Loc; go: Loc; target: TaskTarget; unit?: (n: number) => Loc }> = {
  "first-purchase": {
    title: L("Buy your first credits", "首次购买积分"),
    what: (d) => L(`Buy at least ${money(d.minPurchaseUsd)} of ${BRAND.credit} with USDG, ETH or a stock token. This also unlocks every other reward.`, `用 USDG、ETH 或股票代币购买至少 ${money(d.minPurchaseUsd)} 的 ${BRAND.credit}。完成后其他奖励也会解锁。`),
    go: L("Buy credits", "购买积分"),
    target: "credits",
    unit: (n) => L(money(n), money(n)),
  },
  "first-rental": {
    title: L("Rent a GPU", "租用一台 GPU"),
    what: (d) => L(`Rent a GPU or host an agent, let it run for ${d.rentalMinMinutes} minutes, then stop it.`, `租用一台 GPU 或托管一个智能体，运行 ${d.rentalMinMinutes} 分钟后停止。`),
    go: L("Rent a GPU", "去租用"),
    target: "rent",
    unit: (n) => L(`${n} min`, `${n} 分钟`),
  },
  "connect-key": {
    title: L("Connect an LLM key", "连接 LLM 密钥"),
    what: () => L("Connect a working key from OpenAI, Anthropic, OpenRouter, Google or Groq, so your agents can use it.", "连接一个可用的 OpenAI、Anthropic、OpenRouter、Google 或 Groq 密钥，供你的智能体使用。"),
    go: L("Add a key", "添加密钥"),
    target: "keys",
  },
  "use-ai": {
    title: L("Use an AI model", "使用 AI 模型"),
    what: () => L("Lock a small budget and send one message to any AI model.", "锁定一小笔预算，向任意 AI 模型发送一条消息。"),
    go: L("Open AI models", "打开 AI 模型"),
    target: "ai",
  },
  "send-credits": {
    title: L("Send credits to a wallet", "向钱包发送积分"),
    what: () => L(`Send any amount of ${BRAND.credit} to another wallet.`, `向另一个钱包发送任意数量的 ${BRAND.credit}。`),
    go: L("Send credits", "发送积分"),
    target: "credits",
  },
  "create-ai-key": {
    title: L("Create an AI API key", "创建 AI API 密钥"),
    what: () => L("Create a key for the AI models, so your own code and tools can call them.", "为 AI 模型创建一个密钥，供你自己的代码和工具调用。"),
    go: L("Open AI models", "打开 AI 模型"),
    target: "ai",
  },
  "buy-with-token": {
    title: L("Buy credits with ETH or a stock token", "用 ETH 或股票代币购买积分"),
    what: () => L(`Buy ${BRAND.credit} of any amount with ETH or a stock token such as TSLA or NVDA.`, `用 ETH 或 TSLA、NVDA 等股票代币购买任意数量的 ${BRAND.credit}。`),
    go: L("Buy credits", "购买积分"),
    target: "credits",
  },
  "use-template": {
    title: L("Start a one-click template", "启动一键模板"),
    what: () => L("Rent a GPU from a one-click template and wait until it is running.", "用一键模板租用一台 GPU，并等待它开始运行。"),
    go: L("Pick a template", "选择模板"),
    target: "rent",
  },
  "host-agent": {
    title: L("Host an AI agent", "托管一个 AI 智能体"),
    what: () => L("Start an AI agent that runs 24/7 and wait until it is running.", "启动一个全天候运行的 AI 智能体，并等待它开始运行。"),
    go: L("Host an agent", "托管智能体"),
    target: "rent",
  },
  "create-automation": {
    title: L("Create an automation", "创建一个自动化"),
    what: () => L("Describe a job in one sentence and let an agent plan and schedule it.", "用一句话描述一项工作，让智能体为你规划并安排。"),
    go: L("Open Automation", "打开自动化"),
    target: "auto",
  },
  "earn-gpu": {
    title: L("Earn with your own GPU", "用自己的 GPU 赚取收益"),
    what: () => L("List your GPU and have it earn from its first rental.", "上架你的 GPU，并从第一次出租中获得收益。"),
    go: L("List a GPU", "上架 GPU"),
    target: "earn",
  },
};

export function TasksTab({ s, onChange, onGo }: { s: Session; onChange: () => Promise<void> | void; onGo: (tab: TaskTarget) => void }) {
  const t = useT();
  const locale = useLocale();
  const a = useAction();
  const [data, setData] = useState<TasksData>();
  const [failed, setFailed] = useState<string>();
  // Rewards claimed in this visit. The backend learns of a claim a few seconds after the chain does, so until its
  // list shows the claim, these keep the task and the total right on screen.
  const [claimed, setClaimed] = useState<Record<string, { usdg: string; tx: string }>>({});

  const load = useCallback(
    () =>
      api<TasksData>("/v1/tasks")
        .then((d) => {
          setData(d);
          setFailed(undefined);
          return d;
        })
        .catch((e: Error) => {
          setFailed(e.message);
          return undefined;
        }),
    [],
  );
  useEffect(() => {
    void load();
    // Progress moves when a purchase or rental is seen onchain, so keep it fresh while the tab is open.
    const timer = setInterval(load, 15_000);
    return () => clearInterval(timer);
  }, [load]);

  const claim = (task: Task) =>
    a.run(task.id, async () => {
      const c = await api<Claim>(`/v1/tasks/${task.id}/claim`, { body: {} });
      const [taskId, amount, deadline, signature] = c.tx.args;
      const r = await send(s, c.tx.to, ABI.taskRewards, "claim", [taskId as Hex, BigInt(amount), BigInt(deadline), signature as Hex]);
      // The reward is in the wallet now. Show it as claimed at once; the backend catches up within seconds.
      setClaimed((m) => ({ ...m, [task.id]: { usdg: c.rewardUsdg, tx: r.transactionHash } }));
      await onChange();
      const url = txUrl(s.cfg, r.transactionHash);
      return (
        <>
          {t(`${money(c.rewardUsdg)} USDG is in your wallet now.`, `${money(c.rewardUsdg)} USDG 已到账你的钱包。`)}{" "}
          {url && (
            <a href={url} target="_blank" rel="noreferrer" className="underline decoration-dotted underline-offset-4">
              {t("View transaction", "查看交易")}
            </a>
          )}
        </>
      );
    });

  const pending = Object.entries(claimed).filter(([id]) => !data?.tasks.find((x) => x.id === id)?.claimTx);
  const earned = Number(data?.earnedUsdg ?? 0) + (data ? pending.reduce((n, [, c]) => n + Number(c.usdg), 0) : 0);
  const tasks = (data?.tasks ?? [])
    .filter((x) => COPY[x.id])
    .map((x): Task => (claimed[x.id] && !x.claimTx ? { ...x, status: "claimed", rewardUsdg: claimed[x.id].usdg, claimTx: claimed[x.id].tx } : x));
  const waiting = tasks.filter((x) => x.status === "claimable").reduce((n, x) => n + Number(x.rewardUsdg), 0);
  const left = tasks.filter((x) => x.status !== "claimed").reduce((n, x) => n + Number(x.rewardUsdg), 0);
  const done = tasks.filter((x) => x.status === "claimed").length;
  const gated = tasks.some((x) => x.status === "locked");

  return (
    <Panel
      title={t("Tasks", "奖励任务")}
      sub={t(
        "Do each of these once and claim a USDG reward. It is paid onchain, straight to your wallet, and it is yours to keep or spend.",
        "每个任务完成一次即可领取 USDG 奖励。奖励在链上直接发放到你的钱包，可自由保留或使用。",
      )}
    >
      {!data ? (
        failed ? <p className="text-[13.5px] text-muted">{serverText(failed, locale, t("Tasks could not be loaded right now. They will retry by themselves.", "任务暂时无法加载，稍后会自动重试。"))}</p> : <Skeleton rows={4} />
      ) : tasks.length === 0 ? (
        <p className="text-[13.5px] text-muted">{t("There are no tasks right now. Check back soon.", "目前没有任务，请稍后再来看看。")}</p>
      ) : (
        <>
          <dl className="grid grid-cols-3 gap-2 sm:gap-3">
            <Total label={t("Earned", "已获得")} value={money(earned)} tone="text-mint" />
            <Total label={t("Ready to claim", "可领取")} value={money(waiting)} tone={waiting > 0 ? "text-cyan" : undefined} />
            <Total label={t("Done", "已完成")} value={`${done} / ${tasks.length}`} sub={left > 0 ? t(`${money(left)} still to earn`, `还可获得 ${money(left)}`) : t("All rewards claimed", "奖励已全部领取")} />
          </dl>

          {!data.open && data.closedReason && (
            <div className="mt-4">
              <Notice kind="info">{serverText(data.closedReason, locale, t("Rewards cannot be claimed right now. Your progress is kept.", "暂时无法领取奖励，你的进度会保留。"))}</Notice>
            </div>
          )}
          {gated && (
            <div className="mt-4">
              <Notice kind="info">
                {t(
                  `You finished a task already. Buy at least ${money(data.minPurchaseUsd)} of ${BRAND.credit} to unlock its reward.`,
                  `你已经完成了任务。购买至少 ${money(data.minPurchaseUsd)} 的 ${BRAND.credit} 即可解锁奖励。`,
                )}
              </Notice>
            </div>
          )}

          <ul className="mt-4 space-y-2.5">
            {tasks.map((task) => {
              const copy = COPY[task.id];
              const p = task.progress;
              const pct = p && p.target > 0 ? Math.min(100, Math.round((p.current / p.target) * 100)) : 0;
              const url = txUrl(s.cfg, task.claimTx);
              let action: ReactNode;
              if (task.status === "claimed") {
                action = url ? (
                  <a href={url} target="_blank" rel="noreferrer" className="text-[12.5px] text-muted underline decoration-dotted underline-offset-4 hover:text-fg">
                    {t("View transaction", "查看交易")}
                  </a>
                ) : null;
              } else if (task.status === "claimable") {
                action = (
                  <Btn onClick={() => claim(task)} busy={a.busy === task.id} disabled={!!a.busy || !data.open} className="max-sm:w-full">
                    {t(`Claim ${money(task.rewardUsdg)}`, `领取 ${money(task.rewardUsdg)}`)}
                  </Btn>
                );
              } else {
                const to = task.status === "locked" ? COPY["first-purchase"] : copy;
                action = (
                  <Btn variant="glass" onClick={() => onGo(to.target)} disabled={!!a.busy} className="max-sm:w-full">
                    {t(to.go)}
                  </Btn>
                );
              }
              return (
                <li key={task.id} className={clsx("rounded-[16px] bg-white/[0.04] p-4 shadow-[inset_0_0_0_1px_rgba(255,255,255,0.05)]", task.status === "claimed" && "opacity-70")}>
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-5">
                    <div className="flex min-w-0 items-start gap-3">
                      <Mark status={task.status} />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                          <span className="text-[15px] font-medium tracking-[-0.01em] text-fg">{t(copy.title)}</span>
                          <Badge tone={task.status === "claimed" ? "ok" : task.status === "claimable" ? "info" : task.status === "locked" ? "warn" : "dim"}>
                            {task.status === "claimed"
                              ? t(`${money(task.rewardUsdg)} claimed`, `已领取 ${money(task.rewardUsdg)}`)
                              : task.status === "locked"
                                ? t(`${money(task.rewardUsdg)} locked`, `${money(task.rewardUsdg)} 待解锁`)
                                : t(`+${money(task.rewardUsdg)} USDG`, `+${money(task.rewardUsdg)} USDG`)}
                          </Badge>
                        </div>
                        <p className="mt-1 text-[13px] leading-relaxed text-muted">{t(copy.what(data))}</p>
                        {p && copy.unit && task.status === "todo" && (
                          <div className="mt-2.5 flex items-center gap-2.5">
                            <div className="h-1.5 w-full max-w-[220px] overflow-hidden rounded-full bg-white/[0.08]" role="progressbar" aria-valuemin={0} aria-valuemax={p.target} aria-valuenow={p.current} aria-label={t(copy.title)}>
                              <div className="h-full rounded-full bg-cyan transition-[width] duration-500" style={{ width: `${pct}%` }} />
                            </div>
                            <span className="shrink-0 text-[12px] text-dim tabular-nums">
                              {t(copy.unit(p.current))} / {t(copy.unit(p.target))}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>
                    {action && <div className="shrink-0 sm:text-right">{action}</div>}
                  </div>
                </li>
              );
            })}
          </ul>

          {a.msg && (
            <div className="mt-4">
              <Notice kind={a.msg.kind}>{a.msg.text}</Notice>
            </div>
          )}
          <p className="mt-4 text-[12px] leading-relaxed text-dim">
            {t(
              "Each wallet can claim each reward once. Claiming is one transaction from your wallet, so it needs a little ETH for gas. Rewards are paid while the reward pool lasts.",
              "每个钱包每项奖励只能领取一次。领取需要你的钱包发送一笔交易，因此需要少量 ETH 作为 Gas 费。奖励发完即止。",
            )}
          </p>
        </>
      )}
    </Panel>
  );
}

function Mark({ status }: { status: Status }) {
  const done = status === "claimed" || status === "claimable";
  return (
    <span
      aria-hidden
      className={clsx(
        "mt-0.5 grid size-6 shrink-0 place-items-center rounded-full",
        status === "claimed" && "bg-mint/15 text-mint",
        status === "claimable" && "bg-lp-blue/25 text-cyan",
        !done && "shadow-[inset_0_0_0_1.5px_rgba(255,255,255,0.18)]",
      )}
    >
      {done && (
        <svg viewBox="0 0 24 24" fill="none" className="size-3.5">
          <path d="M5 12.5l4.5 4.5L19 7.5" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      )}
    </span>
  );
}

function Total({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: string }) {
  return (
    <div className="rounded-[14px] bg-white/[0.04] p-3 sm:p-3.5">
      <dt className="text-[12px] text-dim">{label}</dt>
      <dd className={clsx("mt-1 text-[18px] font-medium tracking-[-0.02em] tabular-nums sm:text-[19px]", tone ?? "text-fg")}>{value}</dd>
      {sub && <dd className="mt-0.5 text-[12px] text-muted">{sub}</dd>}
    </div>
  );
}
