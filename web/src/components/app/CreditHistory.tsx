"use client";
// Credit history: every credit added to, taken from or returned to the connected wallet, read from the chain.
import clsx from "clsx";
import { useCallback, useEffect, useState } from "react";
import { BRAND } from "@/lib/site";
import { api, txUrl, type Session } from "@/lib/unitary";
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
  ["all", "All"],
  ["credited", "Credited"],
  ["deducted", "Deducted"],
  ["refunded", "Refunded"],
] as const;
const TONE = { credited: "text-mint", deducted: "text-fg", refunded: "text-cyan" } as const;
const DOT = { credited: "bg-mint", deducted: "bg-white/40", refunded: "bg-cyan" } as const;

const num = (v: number | string, max = 2) => Number(v).toLocaleString(undefined, { maximumFractionDigits: max });
const usd = (cc: number | string) => `$${(Math.abs(Number(cc)) * BRAND.usdPerCredit).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const when = (iso: string) => new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

/** `version` changes when the wallet did something, so the list reloads at once instead of on the next poll. */
export function CreditHistory({ s, className, version }: { s: Session; className?: string; version?: unknown }) {
  const [data, setData] = useState<History>();
  const [failed, setFailed] = useState(false);
  const [filter, setFilter] = useState<(typeof FILTERS)[number][0]>("all");
  const [shown, setShown] = useState(15);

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
    const t = setInterval(load, 15_000);
    return () => clearInterval(t);
  }, [load, version]);

  const t = data?.totals;
  const list = (data?.entries ?? []).filter((e) => filter === "all" || e.type === filter);
  const used = Number(t?.usedOnCompute ?? 0) + Number(t?.bonusUsedOnCompute ?? 0);

  return (
    <Panel className={className} title="Credit history" sub={`Every credit added to, taken from or returned to this wallet, read from the chain. Each line links to its transaction.`}>
      {!data ? (
        failed ? <p className="text-[13.5px] text-muted">The history could not be loaded right now. It will retry by itself.</p> : <Skeleton rows={3} />
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Total label="Credited" value={t!.credited} tone="text-mint" sub={Number(t!.bonusGranted) > 0 ? `+ ${num(t!.bonusGranted)} bonus` : "Bought, received or earned"} />
            <Total label="Deducted" value={t!.deducted} sub="Locked for jobs or sent" />
            <Total label="Refunded" value={t!.refunded} tone="text-cyan" sub="Unused time returned" />
            <Total label="Used on compute" value={String(used)} sub={Number(t!.bonusUsedOnCompute) > 0 ? `${num(t!.bonusUsedOnCompute)} of it bonus` : "Burned by settled usage"} />
          </dl>

          <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
            <div role="tablist" aria-label="Filter history" className="flex gap-1 rounded-[12px] bg-white/[0.04] p-1">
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
                  {label}
                </button>
              ))}
            </div>
            <span className="text-[12.5px] text-dim">
              {list.length} {list.length === 1 ? "entry" : "entries"}
            </span>
          </div>

          {list.length === 0 ? (
            <p className="mt-4 text-[13.5px] text-muted">
              {data.entries.length === 0 ? `Nothing yet. Your first ${BRAND.credit} purchase shows up here.` : "No entries of this kind yet."}
            </p>
          ) : (
            <ul className="mt-3 divide-y divide-white/[0.06]">
              {list.slice(0, shown).map((e) => {
                const url = txUrl(s.cfg, e.tx);
                const plus = Number(e.amount) > 0;
                return (
                  <li key={e.id} className="flex items-start justify-between gap-4 py-3.5">
                    <div className="flex min-w-0 items-start gap-3">
                      <span aria-hidden className={clsx("mt-[7px] size-2 shrink-0 rounded-full", DOT[e.type])} />
                      <div className="min-w-0">
                        <div className="text-[14.5px] font-medium tracking-[-0.01em]">{e.title}</div>
                        {e.detail && <div className="mt-0.5 truncate text-[12.5px] text-muted">{e.detail}</div>}
                        <div className="mt-0.5 text-[12px] text-dim">
                          {when(e.at)}
                          {url && (
                            <>
                              {" · "}
                              <a href={url} target="_blank" rel="noreferrer" className="underline decoration-dotted underline-offset-4 hover:text-muted">
                                transaction
                              </a>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      <div className={clsx("text-[15px] font-medium tabular-nums", TONE[e.type])}>
                        {plus ? "+" : "−"}
                        {num(Math.abs(Number(e.amount)))} <span className="text-[12px] font-normal text-muted">{e.bonus ? "bonus" : BRAND.credit}</span>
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
              Show more ({list.length - shown} left)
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
