"use client";
// Credit history: every credit added to, taken from or returned to the connected wallet, read from the chain.
import clsx from "clsx";
import { useCallback, useEffect, useState } from "react";
import { useLangTag, useLocale, useT } from "@/lib/i18n";
import { L } from "@/lib/locale";
import { BRAND } from "@/lib/site";
import { api, serverText, txUrl, type Session } from "@/lib/unitary";
import { Panel, Skeleton } from "./kit";

type Entry = {
  id: string;
  type: "credited" | "deducted" | "refunded";
  kind: string;
  title: string;
  detail: string | null;
  amount: string;
  bonus: boolean;
  at: string;
  tx: string;
  jobId: string | null;
};
type History = {
  entries: Entry[];
  totals: { credited: string; bonusGranted: string; deducted: string; refunded: string; usedOnCompute: string; bonusUsedOnCompute: string; count: number };
};

const FILTERS = [
  ["all", L("All", "全部")],
  ["credited", L("Credited", "入账")],
  ["deducted", L("Deducted", "扣除")],
  ["refunded", L("Refunded", "退还")],
] as const;
/** Chinese title for an entry whose English title (written by the backend) is not known to this page yet. */
const TYPE_ZH = { credited: "积分入账", deducted: "积分扣除", refunded: "积分退还" } as const;
const TONE = { credited: "text-mint", deducted: "text-fg", refunded: "text-cyan" } as const;
const DOT = { credited: "bg-mint", deducted: "bg-white/40", refunded: "bg-cyan" } as const;

const num = (v: number | string, max = 2) => Number(v).toLocaleString(undefined, { maximumFractionDigits: max });
const usd = (cc: number | string) => `$${(Math.abs(Number(cc)) * BRAND.usdPerCredit).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
/** `tag` is undefined in English (the browser's own format, as before) and "zh-CN" on the Chinese site. */
const when = (iso: string, tag?: string) => new Date(iso).toLocaleString(tag, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

/** `version` changes when the wallet did something, so the list reloads at once instead of on the next poll. */
export function CreditHistory({ s, className, version }: { s: Session; className?: string; version?: unknown }) {
  const [data, setData] = useState<History>();
  const [failed, setFailed] = useState(false);
  const [filter, setFilter] = useState<(typeof FILTERS)[number][0]>("all");
  const [shown, setShown] = useState(15);
  const t = useT();
  const locale = useLocale();
  const langTag = useLangTag();
  const tag = locale === "zh" ? langTag : undefined;

  const load = useCallback(
    () =>
      api<History>("/v1/credits/history")
        .then((d) => {
          setData(d);
          setFailed(false);
        })
        .catch(() => setFailed(true)),
    [],
  );
  useEffect(() => {
    void load();
    const timer = setInterval(load, 15_000);
    return () => clearInterval(timer);
  }, [load, version]);

  const tot = data?.totals;
  const list = (data?.entries ?? []).filter((e) => filter === "all" || e.type === filter);
  const used = Number(tot?.usedOnCompute ?? 0) + Number(tot?.bonusUsedOnCompute ?? 0);

  return (
    <Panel className={className} title={t("Credit history", "积分记录")} sub={t(`Every credit added to, taken from or returned to this wallet, read from the chain. Each line links to its transaction.`, "这个钱包每一笔积分的入账、扣除和退还，全部读取自链上。每条记录都附有对应的交易链接。")}>
      {!data ? (
        failed ? <p className="text-[13.5px] text-muted">{t("The history could not be loaded right now. It will retry by itself.", "记录暂时无法加载，稍后会自动重试。")}</p> : <Skeleton rows={3} />
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Total label={t("Credited", "入账")} value={tot!.credited} tone="text-mint" sub={Number(tot!.bonusGranted) > 0 ? t(`+ ${num(tot!.bonusGranted)} bonus`, `+ ${num(tot!.bonusGranted)} 奖励积分`) : t("Bought, received or earned", "购买、收到或赚取")} />
            <Total label={t("Deducted", "扣除")} value={tot!.deducted} sub={t("Locked for jobs or sent", "为任务锁定或已发送")} />
            <Total label={t("Refunded", "退还")} value={tot!.refunded} tone="text-cyan" sub={t("Unused time returned", "未使用的时长已退还")} />
            <Total label={t("Used on compute", "用于算力")} value={String(used)} sub={Number(tot!.bonusUsedOnCompute) > 0 ? t(`${num(tot!.bonusUsedOnCompute)} of it bonus`, `其中 ${num(tot!.bonusUsedOnCompute)} 为奖励积分`) : t("Burned by settled usage", "按已结算的用量销毁")} />
          </dl>

          <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
            <div role="tablist" aria-label={t("Filter history", "筛选记录")} className="flex gap-1 rounded-[12px] bg-white/[0.04] p-1">
              {FILTERS.map(([id, label]) => (
                <button
                  key={id}
                  role="tab"
                  aria-selected={filter === id}
                  onClick={() => {
                    setFilter(id);
                    setShown(15);
                  }}
                  className={clsx("h-8 rounded-[9px] px-3 text-[13px] transition-colors", filter === id ? "bg-white/[0.1] text-fg" : "text-muted hover:text-fg")}
                >
                  {t(label)}
                </button>
              ))}
            </div>
            <span className="text-[12.5px] text-dim">
              {t(`${list.length} ${list.length === 1 ? "entry" : "entries"}`, `${list.length} 条记录`)}
            </span>
          </div>

          {list.length === 0 ? (
            <p className="mt-4 text-[13.5px] text-muted">
              {data.entries.length === 0 ? t(`Nothing yet. Your first ${BRAND.credit} purchase shows up here.`, `暂无记录。你第一次购买 ${BRAND.credit} 后会显示在这里。`) : t("No entries of this kind yet.", "暂无这类记录。")}
            </p>
          ) : (
            <ul className="mt-3 divide-y divide-white/[0.06]">
              {list.slice(0, shown).map((e) => {
                const url = txUrl(s.cfg, e.tx);
                const plus = Number(e.amount) > 0;
                // Titles and details are written by the backend in English; the Chinese site shows its own wording.
                const title = serverText(e.title, locale, TYPE_ZH[e.type]);
                const detail = e.detail ? serverText(e.detail, locale, "") : "";
                return (
                  <li key={e.id} className="flex items-start justify-between gap-4 py-3.5">
                    <div className="flex min-w-0 items-start gap-3">
                      <span aria-hidden className={clsx("mt-[7px] size-2 shrink-0 rounded-full", DOT[e.type])} />
                      <div className="min-w-0">
                        <div className="text-[14.5px] font-medium tracking-[-0.01em]">{title}</div>
                        {detail && <div className="mt-0.5 truncate text-[12.5px] text-muted">{detail}</div>}
                        <div className="mt-0.5 text-[12px] text-dim">
                          {when(e.at, tag)}
                          {url && (
                            <>
                              {" · "}
                              <a href={url} target="_blank" rel="noreferrer" className="underline decoration-dotted underline-offset-4 hover:text-muted">
                                {t("transaction", "交易")}
                              </a>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      <div className={clsx("text-[15px] font-medium tabular-nums", TONE[e.type])}>
                        {plus ? "+" : "−"}
                        {num(Math.abs(Number(e.amount)))} <span className="text-[12px] font-normal text-muted">{e.bonus ? t("bonus", "奖励") : BRAND.credit}</span>
                      </div>
                      <div className="mt-0.5 text-[12px] text-dim">≈ {usd(e.amount)}</div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
          {list.length > shown && (
            <button className="mt-3 text-[13px] text-cyan" onClick={() => setShown((n) => n + 25)}>
              {t(`Show more (${list.length - shown} left)`, `显示更多（还有 ${list.length - shown} 条）`)}
            </button>
          )}
        </>
      )}
    </Panel>
  );
}

function Total({ label, value, sub, tone }: { label: string; value: string; sub: string; tone?: string }) {
  return (
    <div className="rounded-[14px] bg-white/[0.04] p-3.5">
      <dt className="text-[12px] text-dim">{label}</dt>
      <dd className={clsx("mt-1 text-[19px] font-medium tracking-[-0.02em] tabular-nums", tone ?? "text-fg")}>
        {num(value)} <span className="text-[12px] font-normal text-muted">{BRAND.credit}</span>
      </dd>
      <dd className="mt-0.5 text-[12px] text-muted">
        ≈ {usd(value)} · {sub}
      </dd>
    </div>
  );
}
