"use client";
// My GPUs page: every machine this wallet is renting right now, with its cost, time left and access, and the machines it rented before.
import clsx from "clsx";
import { useCallback, useEffect, useState } from "react";
import { BRAND } from "@/lib/site";
import { api, txUrl, type Job, type Session } from "@/lib/unitary";
import { Badge, Btn, Notice, Panel, Skeleton, Stat, useAction } from "./kit";

type Access = { ssh?: string; urls?: Record<string, string> };

const ACTIVE = ["opened", "provisioning", "running", "stopping"];
const STATUS: Record<string, { label: string; tone: "ok" | "warn" | "bad" | "info" | "dim" }> = {
  opened: { label: "Starting", tone: "info" },
  provisioning: { label: "Starting", tone: "info" },
  running: { label: "Running", tone: "ok" },
  stopping: { label: "Stopping", tone: "warn" },
  closed: { label: "Ended", tone: "dim" },
  cancelled: { label: "Cancelled", tone: "bad" },
  failed: { label: "Failed", tone: "bad" },
};

const num = (v: number | string, max = 2) => Number(v).toLocaleString(undefined, { maximumFractionDigits: max });
const usd = (cc: number | string) => `$${(Number(cc) * BRAND.usdPerCredit).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
/** Minutes as a length of time a person reads at a glance: 45 min, 3 h 20 min, 2.5 days. */
const span = (min: number) => {
  const m = Math.max(0, Math.floor(min));
  if (m >= 2880) return `${num(m / 1440, 1)} days`;
  if (m >= 60) return m % 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m / 60} h`;
  return `${m} min`;
};
const day = (iso?: string | null) => (iso ? new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "");
const spent = (j: Job) => (j.usedMinutes * Number(j.ccPerHour)) / 60;

export function MyGpusTab({ s, onChange, onRent }: { s: Session; onChange: () => Promise<void>; onRent: () => void }) {
  const [jobs, setJobs] = useState<Job[]>();
  const [access, setAccess] = useState<Record<string, Access>>({});
  const a = useAction();

  const load = useCallback(() => api<Job[]>("/v1/jobs").then(setJobs).catch(() => undefined), []);
  useEffect(() => {
    void load();
    const t = setInterval(load, 4000);
    return () => clearInterval(t);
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
      return <>Stopping machine #{id}. Unused credits come back to your wallet when the receipt is written.</>;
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
  const perHour = billing.reduce((t, j) => t + Number(j.ccPerHour), 0);
  const soonest = billing.length ? Math.min(...billing.map((j) => j.maxMinutes - j.usedMinutes)) : undefined;

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Stat label="Rented now" value={String(rented.length)} unit={rented.length === 1 ? "machine" : "machines"} accent={rented.length ? "mint" : undefined} sub={`${past.length} rented before`} />
        <Stat label="Spending" value={num(perHour)} unit={`${BRAND.credit}/h`} sub={perHour ? `≈ ${usd(perHour)} per hour while running` : "Nothing is being billed"} />
        <Stat
          label="Prepaid time left"
          value={soonest === undefined ? "–" : span(soonest)}
          sub={soonest === undefined ? "Starts counting when a machine is running" : billing.length > 1 ? "On the machine that ends first" : "Unused minutes are refunded on stop"}
        />
      </div>

      {a.msg && <Notice kind={a.msg.kind}>{a.msg.text}</Notice>}

      {rented.length === 0 && (
        <Panel>
          <div className="flex flex-col items-start gap-4 py-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="font-display text-[19px] font-medium tracking-[-0.03em]">No GPU rented right now</h2>
              <p className="mt-1.5 max-w-[460px] text-[13.5px] leading-relaxed text-muted">
                Every machine you rent shows up here with its status, cost, time left and the command to connect.
              </p>
            </div>
            <Btn onClick={onRent}>Rent a GPU</Btn>
          </div>
        </Panel>
      )}

      {rented.map((j) => {
        const st = STATUS[j.status] ?? { label: j.status, tone: "dim" as const };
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
                  <Badge tone={st.tone}>{st.label}</Badge>
                  {j.kind === "agent" && <Badge tone="dim">AI agent 24/7</Badge>}
                </div>
                <p className="mt-1.5 text-[13px] text-muted">
                  <span className="font-mono">#{j.jobId}</span>
                  {j.openedAt && <> · rented {day(j.openedAt)}</>}
                  {txUrl(s.cfg, j.openedTx) && (
                    <>
                      {" · "}
                      <a href={txUrl(s.cfg, j.openedTx)} target="_blank" rel="noreferrer" className="underline decoration-dotted underline-offset-4">
                        transaction
                      </a>
                    </>
                  )}
                </p>
              </div>
              <div className="flex gap-2">
                {j.status === "running" && (
                  <Btn variant="glass" onClick={() => connect(j.jobId)} busy={a.busy === `acc${j.jobId}`}>
                    Connect
                  </Btn>
                )}
                <Btn variant="danger" onClick={() => stop(j.jobId)} busy={a.busy === `stop${j.jobId}`} disabled={j.status === "stopping"}>
                  Stop
                </Btn>
              </div>
            </div>

            <dl className="mt-5 grid grid-cols-2 gap-x-4 gap-y-4 sm:grid-cols-4">
              <Fact label="Price" value={`${num(j.ccPerHour)} ${BRAND.credit}/h`} sub={`≈ ${usd(j.ccPerHour)} per hour`} />
              <Fact label="Used" value={span(j.usedMinutes)} sub={`of ${span(j.maxMinutes)} prepaid`} />
              <Fact label="Time left" value={starting ? span(j.maxMinutes) : span(left)} sub={starting ? "Startup is not billed" : j.autoRenew ? "Tops up by itself" : "Then it stops"} warn={low} />
              <Fact label="Spent so far" value={`${num(spent(j))} ${BRAND.credit}`} sub={`≈ ${usd(spent(j))}`} />
            </dl>

            <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-white/5">
              <div className="h-full rounded-full bg-[linear-gradient(90deg,#2a5bf2,#7da2ff)]" style={{ width: `${pct}%` }} />
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[13px] text-muted">
              <label className="flex cursor-pointer items-center gap-2 select-none">
                <input type="checkbox" className="size-4 accent-[#7da2ff]" checked={j.autoRenew} disabled={a.busy === `renew${j.jobId}` || j.status === "stopping"} onChange={() => renew(j)} />
                Auto-renew: add time from my wallet when it runs low
              </label>
              {low && <span className="text-amber-200">Ends in {span(left)}. Turn on auto-renew to keep it running.</span>}
            </div>

            {starting && <p className="mt-3 text-[13px] text-muted">The machine is starting, usually a few minutes. If it never starts you get a full refund.</p>}
            {j.lastError && j.status !== "running" && <p className="mt-3 text-[13px] text-red-300">{j.lastError}</p>}

            {acc && (
              <div className="mt-4 space-y-2 rounded-[14px] bg-black/30 p-4 font-mono text-[12.5px]">
                {acc.ssh && <CopyLine text={acc.ssh} />}
                {Object.entries(acc.urls ?? {}).map(([port, url]) => (
                  <div key={port} className="flex justify-between gap-3">
                    <span className="text-muted">port {port}</span>
                    <a href={url} target="_blank" rel="noreferrer" className="truncate text-cyan underline underline-offset-4">
                      {url}
                    </a>
                  </div>
                ))}
                {!acc.ssh && !Object.keys(acc.urls ?? {}).length && <span className="text-muted">No access details yet. Try again in a moment.</span>}
              </div>
            )}
          </Panel>
        );
      })}

      {past.length > 0 && (
        <Panel title="Rented before" sub="Machines you have stopped. Each one ends with a public receipt onchain.">
          <ul className="divide-y divide-white/[0.06]">
            {past.map((j) => {
              const st = STATUS[j.status] ?? { label: j.status, tone: "dim" as const };
              return (
                <li key={j.jobId} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 py-3 first:pt-0 last:pb-0">
                  <div className="flex min-w-0 flex-wrap items-center gap-2.5">
                    <span className="font-mono text-[12.5px] text-dim">#{j.jobId}</span>
                    <span className="text-[14.5px] font-medium">{j.gpu ?? "GPU"}</span>
                    <Badge tone={st.tone}>{st.label}</Badge>
                    <span className="text-[13px] text-muted">{day(j.closedAt ?? j.openedAt)}</span>
                  </div>
                  <div className="text-[13px] text-muted">
                    {span(j.usedMinutes)} used · {num(j.ccBurned ?? 0)} {BRAND.credit} (≈ {usd(j.ccBurned ?? 0)})
                    {Number(j.ccRefunded ?? 0) > 0 && <> · {num(j.ccRefunded ?? 0)} refunded</>}
                    {txUrl(s.cfg, j.closedTx) && (
                      <>
                        {" · "}
                        <a href={txUrl(s.cfg, j.closedTx)} target="_blank" rel="noreferrer" className="underline decoration-dotted underline-offset-4">
                          receipt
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
        {done ? "Copied" : "Copy"}
      </button>
    </div>
  );
}
