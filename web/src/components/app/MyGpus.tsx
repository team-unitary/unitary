"use client";
// My GPUs page: every machine this wallet is renting right now, with its cost, time left and access, and the machines it rented before.
import clsx from "clsx";
import { useCallback, useEffect, useState } from "react";
import { useLangTag, useLocale, useT } from "@/lib/i18n";
import { L, type Loc, type Translate } from "@/lib/locale";
import { BRAND } from "@/lib/site";
import { api, serverText, txUrl, type Job, type Session } from "@/lib/unitary";
import { Badge, Btn, Notice, Panel, Skeleton, Stat, useAction } from "./kit";

type Access = { ssh?: string; urls?: Record<string, string> };

const ACTIVE = ["opened", "provisioning", "running", "stopping"];
type Status = { label: Loc; tone: "ok" | "warn" | "bad" | "info" | "dim" };
const STATUS: Record<string, Status> = {
  opened: { label: L("Starting", "启动中"), tone: "info" },
  provisioning: { label: L("Starting", "启动中"), tone: "info" },
  running: { label: L("Running", "运行中"), tone: "ok" },
  stopping: { label: L("Stopping", "停止中"), tone: "warn" },
  closed: { label: L("Ended", "已结束"), tone: "dim" },
  cancelled: { label: L("Cancelled", "已取消"), tone: "bad" },
  failed: { label: L("Failed", "失败"), tone: "bad" },
};
/** A status this page does not know yet: shown as it is in English, as "other" in Chinese. */
const statusOf = (status: string): Status => STATUS[status] ?? { label: L(status, "其他"), tone: "dim" };

const num = (v: number | string, max = 2) => Number(v).toLocaleString(undefined, { maximumFractionDigits: max });
const usd = (cc: number | string) => `$${(Number(cc) * BRAND.usdPerCredit).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
/** Minutes as a length of time a person reads at a glance: 45 min, 3 h 20 min, 2.5 days. */
const span = (min: number, t: Translate) => {
  const m = Math.max(0, Math.floor(min));
  if (m >= 2880) return t(`${num(m / 1440, 1)} days`, `${num(m / 1440, 1)} 天`);
  if (m >= 60) return m % 60 ? t(`${Math.floor(m / 60)} h ${m % 60} min`, `${Math.floor(m / 60)} 小时 ${m % 60} 分钟`) : t(`${m / 60} h`, `${m / 60} 小时`);
  return t(`${m} min`, `${m} 分钟`);
};
/** `tag` is undefined in English (the browser's own format, as before) and "zh-CN" on the Chinese site. */
const day = (iso?: string | null, tag?: string) => (iso ? new Date(iso).toLocaleString(tag, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "");
const spent = (j: Job) => (j.usedMinutes * Number(j.ccPerHour)) / 60;

export function MyGpusTab({ s, onChange, onRent }: { s: Session; onChange: () => Promise<void>; onRent: () => void }) {
  const [jobs, setJobs] = useState<Job[]>();
  const [access, setAccess] = useState<Record<string, Access>>({});
  const a = useAction();
  const t = useT();
  const locale = useLocale();
  const langTag = useLangTag();
  const tag = locale === "zh" ? langTag : undefined;

  const load = useCallback(() => api<Job[]>("/v1/jobs").then(setJobs).catch(() => undefined), []);
  useEffect(() => {
    void load();
    const timer = setInterval(load, 4000);
    return () => clearInterval(timer);
  }, [load]);

  const connect = (id: string) =>
    a.run(`acc${id}`, async () => {
      const r = await api<Access>(`/v1/jobs/${id}/access`);
      setAccess((p) => ({ ...p, [id]: r }));
    });
  const stop = (id: string) =>
    a.run(`stop${id}`, async () => {
      await api(`/v1/jobs/${id}/stop`, { method: "POST", body: {} });
      await load();
      await onChange();
      return t(<>Stopping machine #{id}. Unused credits come back to your wallet when the receipt is written.</>, <>正在停止机器 #{id}。收据上链后，未使用的积分会退回你的钱包。</>);
    });
  const renew = (j: Job) =>
    a.run(`renew${j.jobId}`, async () => {
      await api(`/v1/jobs/${j.jobId}/auto-renew`, { method: "POST", body: { enabled: !j.autoRenew } });
      await load();
    });

  if (!jobs) return <Panel><Skeleton rows={3} /></Panel>;

  // AI model budgets are jobs too, but they are not machines: they live in the AI models tab.
  const machines = jobs.filter((j) => j.kind !== "ai");
  const rented = machines.filter((j) => ACTIVE.includes(j.status));
  const past = machines.filter((j) => !ACTIVE.includes(j.status));
  const billing = rented.filter((j) => j.status === "running");
  const perHour = billing.reduce((sum, j) => sum + Number(j.ccPerHour), 0);
  const soonest = billing.length ? Math.min(...billing.map((j) => j.maxMinutes - j.usedMinutes)) : undefined;

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Stat label={t("Rented now", "正在租用")} value={String(rented.length)} unit={t(rented.length === 1 ? "machine" : "machines", "台机器")} accent={rented.length ? "mint" : undefined} sub={t(`${past.length} rented before`, `以前租用过 ${past.length} 台`)} />
        <Stat label={t("Spending", "当前花费")} value={num(perHour)} unit={t(`${BRAND.credit}/h`, `${BRAND.credit}/小时`)} sub={perHour ? t(`≈ ${usd(perHour)} per hour while running`, `运行期间约每小时 ${usd(perHour)}`) : t("Nothing is being billed", "当前没有计费")} />
        <Stat
          label={t("Prepaid time left", "剩余预付时长")}
          value={soonest === undefined ? "–" : span(soonest, t)}
          sub={
            soonest === undefined
              ? t("Starts counting when a machine is running", "机器开始运行后计时")
              : billing.length > 1
                ? t("On the machine that ends first", "按最先到期的那台机器计算")
                : t("Unused minutes are refunded on stop", "停止后未使用的分钟数会退还")
          }
        />
      </div>

      {a.msg && <Notice kind={a.msg.kind}>{a.msg.text}</Notice>}

      {rented.length === 0 && (
        <Panel>
          <div className="flex flex-col items-start gap-4 py-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="font-display text-[19px] font-medium tracking-[-0.03em]">{t("No GPU rented right now", "当前没有租用 GPU")}</h2>
              <p className="mt-1.5 max-w-[460px] text-[13.5px] leading-relaxed text-muted">
                {t("Every machine you rent shows up here with its status, cost, time left and the command to connect.", "你租用的每台机器都会显示在这里，包括状态、费用、剩余时长和连接命令。")}
              </p>
            </div>
            <Btn onClick={onRent}>{t("Rent a GPU", "租用 GPU")}</Btn>
          </div>
        </Panel>
      )}

      {rented.map((j) => {
        const st = statusOf(j.status);
        const left = j.maxMinutes - j.usedMinutes;
        const pct = Math.min(100, (j.usedMinutes / Math.max(1, j.maxMinutes)) * 100);
        const acc = access[j.jobId];
        const starting = j.status === "opened" || j.status === "provisioning";
        const low = j.status === "running" && left <= 15 && !j.autoRenew;
        return (
          <Panel key={j.jobId}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span aria-hidden className={clsx("size-2 rounded-full", j.status === "running" ? "pulse-dot bg-mint" : j.status === "stopping" ? "bg-amber-300" : "pulse-dot bg-cyan")} />
                  <h2 className="font-display text-[19px] font-medium tracking-[-0.03em]">{j.gpu ?? "GPU"}</h2>
                  <Badge tone={st.tone}>{t(st.label)}</Badge>
                  {j.kind === "agent" && <Badge tone="dim">{t("AI agent 24/7", "7×24 小时 AI 智能体")}</Badge>}
                </div>
                <p className="mt-1.5 text-[13px] text-muted">
                  <span className="font-mono">#{j.jobId}</span>
                  {j.openedAt && <> · {t(`rented ${day(j.openedAt, tag)}`, `租用于 ${day(j.openedAt, tag)}`)}</>}
                  {txUrl(s.cfg, j.openedTx) && (
                    <>
                      {" · "}
                      <a href={txUrl(s.cfg, j.openedTx)} target="_blank" rel="noreferrer" className="underline decoration-dotted underline-offset-4">
                        {t("transaction", "交易")}
                      </a>
                    </>
                  )}
                </p>
              </div>
              <div className="flex gap-2">
                {j.status === "running" && (
                  <Btn variant="glass" onClick={() => connect(j.jobId)} busy={a.busy === `acc${j.jobId}`}>
                    {t("Connect", "连接")}
                  </Btn>
                )}
                <Btn variant="danger" onClick={() => stop(j.jobId)} busy={a.busy === `stop${j.jobId}`} disabled={j.status === "stopping"}>
                  {t("Stop", "停止")}
                </Btn>
              </div>
            </div>

            <dl className="mt-5 grid grid-cols-2 gap-x-4 gap-y-4 sm:grid-cols-4">
              <Fact label={t("Price", "价格")} value={t(`${num(j.ccPerHour)} ${BRAND.credit}/h`, `${num(j.ccPerHour)} ${BRAND.credit}/小时`)} sub={t(`≈ ${usd(j.ccPerHour)} per hour`, `约每小时 ${usd(j.ccPerHour)}`)} />
              <Fact label={t("Used", "已使用")} value={span(j.usedMinutes, t)} sub={t(`of ${span(j.maxMinutes, t)} prepaid`, `共预付 ${span(j.maxMinutes, t)}`)} />
              <Fact
                label={t("Time left", "剩余时长")}
                value={starting ? span(j.maxMinutes, t) : span(left, t)}
                sub={starting ? t("Startup is not billed", "启动阶段不计费") : j.autoRenew ? t("Tops up by itself", "会自动续费") : t("Then it stops", "到时自动停止")}
                warn={low}
              />
              <Fact label={t("Spent so far", "已花费")} value={`${num(spent(j))} ${BRAND.credit}`} sub={`≈ ${usd(spent(j))}`} />
            </dl>

            <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-white/5">
              <div className="h-full rounded-full bg-[linear-gradient(90deg,#2a5bf2,#7da2ff)]" style={{ width: `${pct}%` }} />
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[13px] text-muted">
              <label className="flex cursor-pointer items-center gap-2 select-none">
                <input type="checkbox" className="size-4 accent-[#7da2ff]" checked={j.autoRenew} disabled={a.busy === `renew${j.jobId}` || j.status === "stopping"} onChange={() => renew(j)} />
                {t("Auto-renew: add time from my wallet when it runs low", "自动续费：时长不足时，从我的钱包自动加时")}
              </label>
              {low && <span className="text-amber-200">{t(`Ends in ${span(left, t)}. Turn on auto-renew to keep it running.`, `还有 ${span(left, t)} 就会停止。开启自动续费可以让它继续运行。`)}</span>}
            </div>

            {starting && <p className="mt-3 text-[13px] text-muted">{t("The machine is starting, usually a few minutes. If it never starts you get a full refund.", "机器正在启动，通常需要几分钟。如果始终无法启动，积分会全额退还。")}</p>}
            {j.lastError && j.status !== "running" && <p className="mt-3 text-[13px] text-red-300">{serverText(j.lastError, locale, "机器意外停止，未使用的积分已退还。")}</p>}

            {acc && (
              <div className="mt-4 space-y-2 rounded-[14px] bg-black/30 p-4 font-mono text-[12.5px]">
                {acc.ssh && <CopyLine text={acc.ssh} />}
                {Object.entries(acc.urls ?? {}).map(([port, url]) => (
                  <div key={port} className="flex justify-between gap-3">
                    <span className="text-muted">{t(`port ${port}`, `端口 ${port}`)}</span>
                    <a href={url} target="_blank" rel="noreferrer" className="truncate text-cyan underline underline-offset-4">
                      {url}
                    </a>
                  </div>
                ))}
                {!acc.ssh && !Object.keys(acc.urls ?? {}).length && <span className="text-muted">{t("No access details yet. Try again in a moment.", "暂时还没有连接信息，请稍后再试。")}</span>}
              </div>
            )}
          </Panel>
        );
      })}

      {past.length > 0 && (
        <Panel title={t("Rented before", "以前租用过")} sub={t("Machines you have stopped. Each one ends with a public receipt onchain.", "你已停止的机器。每台机器结束时都会在链上留下公开收据。")}>
          <ul className="divide-y divide-white/[0.06]">
            {past.map((j) => {
              const st = statusOf(j.status);
              return (
                <li key={j.jobId} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 py-3 first:pt-0 last:pb-0">
                  <div className="flex min-w-0 flex-wrap items-center gap-2.5">
                    <span className="font-mono text-[12.5px] text-dim">#{j.jobId}</span>
                    <span className="text-[14.5px] font-medium">{j.gpu ?? "GPU"}</span>
                    <Badge tone={st.tone}>{t(st.label)}</Badge>
                    <span className="text-[13px] text-muted">{day(j.closedAt ?? j.openedAt, tag)}</span>
                  </div>
                  <div className="text-[13px] text-muted">
                    {t(
                      `${span(j.usedMinutes, t)} used · ${num(j.ccBurned ?? 0)} ${BRAND.credit} (≈ ${usd(j.ccBurned ?? 0)})`,
                      `使用了 ${span(j.usedMinutes, t)} · ${num(j.ccBurned ?? 0)} ${BRAND.credit}（≈ ${usd(j.ccBurned ?? 0)}）`,
                    )}
                    {Number(j.ccRefunded ?? 0) > 0 && <> · {t(`${num(j.ccRefunded ?? 0)} refunded`, `已退还 ${num(j.ccRefunded ?? 0)}`)}</>}
                    {txUrl(s.cfg, j.closedTx) && (
                      <>
                        {" · "}
                        <a href={txUrl(s.cfg, j.closedTx)} target="_blank" rel="noreferrer" className="underline decoration-dotted underline-offset-4">
                          {t("receipt", "收据")}
                        </a>
                      </>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </Panel>
      )}
    </div>
  );
}

function Fact({ label, value, sub, warn }: { label: string; value: string; sub?: string; warn?: boolean }) {
  return (
    <div>
      <dt className="text-[12px] text-dim">{label}</dt>
      <dd className={clsx("mt-1 text-[15.5px] font-medium tracking-[-0.02em] tabular-nums", warn ? "text-amber-200" : "text-fg")}>{value}</dd>
      {sub && <dd className="mt-0.5 text-[12px] text-muted">{sub}</dd>}
    </div>
  );
}

function CopyLine({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  const t = useT();
  return (
    <div className="flex items-center justify-between gap-3">
      <code className="truncate text-fg">{text}</code>
      <button
        className="shrink-0 text-[12px] text-cyan"
        onClick={() => {
          void navigator.clipboard.writeText(text);
          setDone(true);
          setTimeout(() => setDone(false), 1200);
        }}
      >
        {done ? t("Copied", "已复制") : t("Copy", "复制")}
      </button>
    </div>
  );
}
