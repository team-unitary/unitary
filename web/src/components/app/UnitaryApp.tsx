"use client";

import { AnimatePresence, motion } from "motion/react";
import clsx from "clsx";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { isAddress, keccak256, parseUnits, toHex, type Address, type Hex } from "viem";
import { BRAND } from "@/lib/site";
import { LogoMark } from "@/components/ui/LogoMark";
import {
  ABI,
  api,
  balances,
  ensureAllowance,
  fmt,
  friendlyError,
  jobIdFrom,
  nodeIdFrom,
  send,
  txUrl,
  type AppConfig,
  type Job,
  type Listing,
  type Me,
  type Session,
} from "@/lib/unitary";
import { Badge, Btn, Field, Notice, Panel, Stat, inputCls } from "./kit";
import { Deposit } from "./Deposit";
import type { WalletCtl } from "./PrivyWallet";

type Tab = "credits" | "rent" | "jobs" | "keys" | "earn";
const TABS: Array<{ id: Tab; label: string }> = [
  { id: "credits", label: "Credits" },
  { id: "rent", label: "Rent" },
  { id: "jobs", label: "My jobs" },
  { id: "keys", label: "API keys" },
  { id: "earn", label: "Earn" },
];

type Bal = { usdg: bigint; cc: bigint; eth: bigint };

// The wallet picker (Privy) is loaded in the browser only, once the chain config is known.
const PrivyWallet = dynamic(() => import("./PrivyWallet"), { ssr: false, loading: () => <AppBody /> });

export function UnitaryApp() {
  const [cfg, setCfg] = useState<AppConfig>();
  const [cfgErr, setCfgErr] = useState<string>();

  useEffect(() => {
    api<AppConfig>("/v1/config")
      .then(setCfg)
      .catch(() => setCfgErr("Can't reach the Unitary API right now. Try again in a minute."));
  }, []);

  if (!cfg) return <AppBody cfgErr={cfgErr} />;
  return <PrivyWallet cfg={cfg}>{(w) => <AppBody cfg={cfg} w={w} />}</PrivyWallet>;
}

function AppBody({ cfg, cfgErr, w }: { cfg?: AppConfig; cfgErr?: string; w?: WalletCtl }) {
  const s = w?.s;
  const connecting = !!w?.connecting;
  const err = w?.err;
  const doConnect = () => w?.connect();
  const [tab, setTab] = useState<Tab>("credits");
  const [me, setMe] = useState<Me>();
  const [bal, setBal] = useState<Bal>();

  const refresh = useCallback(async () => {
    if (!s) return;
    const [m, b] = await Promise.all([api<Me>("/v1/me"), balances(s)]);
    setMe(m);
    setBal(b);
  }, [s]);

  useEffect(() => {
    if (!s) return;
    const t0 = setTimeout(() => void refresh().catch(() => undefined), 0);
    const t = setInterval(() => void refresh().catch(() => undefined), 10_000);
    return () => {
      clearTimeout(t0);
      clearInterval(t);
    };
  }, [s, refresh]);

  return (
    <div className="mx-auto w-full max-w-6xl px-4 pt-6 pb-24 sm:px-6">
      <header className="flex items-center justify-between gap-3">
        <Link href="/" className="flex items-center gap-2.5" aria-label={`${BRAND.name} home`}>
          <LogoMark className="h-[22px] w-auto text-white drop-shadow-[0_0_8px_rgba(255,255,255,0.35)]" />
          <span className="text-[16px] font-medium tracking-[-0.02em]">{BRAND.name}</span>
          {cfg && <Badge tone="info">{cfg.chain.name}</Badge>}
        </Link>
        {s ? (
          <div className="flex items-center gap-2">
            <span className="glass hidden rounded-full px-3 py-2 font-mono text-[12px] text-muted sm:inline">
              {s.address.slice(0, 6)}…{s.address.slice(-4)}
            </span>
            <Btn
              variant="glass"
              onClick={() => {
                w?.disconnect();
                setMe(undefined);
                setBal(undefined);
              }}
            >
              Disconnect
            </Btn>
          </div>
        ) : (
          <Btn onClick={doConnect} busy={connecting} disabled={!w}>
            Connect wallet
          </Btn>
        )}
      </header>

      {cfgErr && <div className="mt-6"><Notice kind="error">{cfgErr}</Notice></div>}
      {err && <div className="mt-6"><Notice kind="error">{err}</Notice></div>}

      {!s ? (
        <Hero onConnect={doConnect} busy={connecting} ready={!!w} />
      ) : (
        <>
          <div className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4 [&>*]:min-w-0">
            <Stat label="Credits" value={bal ? fmt(bal.cc, 18) : "…"} unit={BRAND.credit} accent="cyan" />
            <Stat label="Bonus credits" value={me ? Number(me.bonusAvailable).toLocaleString() : "…"} unit={BRAND.credit} accent="violet" />
            <Stat label="USDG" value={bal ? fmt(bal.usdg, 6) : "…"} />
            <Stat label="Gas (ETH)" value={bal ? fmt(bal.eth, 18, 4) : "…"} />
          </div>

          <nav className="glass mt-6 flex gap-1 overflow-x-auto rounded-full p-1" aria-label="App sections">
            {TABS.map((t) => (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className={clsx("relative h-9 shrink-0 rounded-full px-4 text-[14px] transition-colors", tab === t.id ? "text-ink" : "text-muted hover:text-fg")}
              >
                {tab === t.id && <motion.span layoutId="tab" className="absolute inset-0 rounded-full bg-white" transition={{ type: "spring", stiffness: 400, damping: 32 }} />}
                <span className="relative">{t.label}</span>
              </button>
            ))}
          </nav>

          <AnimatePresence mode="wait">
            <motion.div key={tab} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.18 }} className="mt-6">
              {tab === "credits" && <CreditsTab s={s} bal={bal} onChange={refresh} />}
              {tab === "rent" && <RentTab s={s} onRented={() => { void refresh(); setTab("jobs"); }} />}
              {tab === "jobs" && <JobsTab s={s} onChange={refresh} />}
              {tab === "keys" && <KeysTab s={s} onChange={refresh} />}
              {tab === "earn" && <EarnTab s={s} onChange={refresh} />}
            </motion.div>
          </AnimatePresence>
        </>
      )}
    </div>
  );
}

function Hero({ onConnect, busy, ready }: { onConnect: () => void; busy: boolean; ready: boolean }) {
  return (
    <div className="mx-auto mt-24 max-w-xl text-center">
      <h1 className="text-[40px] leading-[1.05] font-medium tracking-[-0.04em] sm:text-[56px]">
        Your compute, <span className="font-serif italic">one credit.</span>
      </h1>
      <p className="mt-4 text-[16px] text-muted">Connect a wallet on Robinhood Chain to buy credits, rent GPUs, host agents and earn from your own GPU.</p>
      <div className="mt-8 flex justify-center">
        <Btn onClick={onConnect} busy={busy} disabled={!ready} className="h-12 px-7 text-[15px]">
          Connect wallet
        </Btn>
      </div>
      <p className="mt-4 text-[12px] text-dim">Signing in is one free signature. No gas, no email.</p>
    </div>
  );
}

function useAction() {
  const [busy, setBusy] = useState<string>();
  const [msg, setMsg] = useState<{ kind: "ok" | "error" | "info"; text: React.ReactNode }>();
  const run = async (name: string, fn: () => Promise<React.ReactNode | void>) => {
    setBusy(name);
    setMsg(undefined);
    try {
      const r = await fn();
      if (r) setMsg({ kind: "ok", text: r });
    } catch (e) {
      setMsg({ kind: "error", text: friendlyError(e) });
    } finally {
      setBusy(undefined);
    }
  };
  return { busy, msg, setMsg, run };
}

function TxLink({ cfg, hash, children = "View transaction" }: { cfg: AppConfig; hash?: string | null; children?: React.ReactNode }) {
  const url = txUrl(cfg, hash);
  return url ? (
    <a href={url} target="_blank" rel="noreferrer" className="underline decoration-dotted underline-offset-4">
      {children}
    </a>
  ) : null;
}

// ------------------------------------------------------------------ credits

function CreditsTab({ s, bal, onChange }: { s: Session; bal?: Bal; onChange: () => Promise<void> }) {
  const [to, setTo] = useState("");
  const [amt, setAmt] = useState("");
  const a = useAction();
  const c = s.cfg.contracts;
  const transfer = () =>
    a.run("send", async () => {
      if (!isAddress(to)) throw new Error("That isn't a valid wallet address.");
      const v = parseUnits(amt || "0", 18);
      if (v <= 0n) throw new Error("Enter an amount.");
      const r = await send(s, c.ComputeCredit, ABI.erc20, "transfer", [to as Address, v]);
      await onChange();
      setAmt("");
      return (
        <>
          Sent {amt} {BRAND.credit}. <TxLink cfg={s.cfg} hash={r.transactionHash} />
        </>
      );
    });

  return (
    <div className="grid gap-4 lg:grid-cols-2 [&>*]:min-w-0">
      <Deposit s={s} onDone={onChange} faucet={!!s.cfg.faucet} />

      <Panel title="Send credits" sub="Credits are a normal token. Whoever holds the wallet can rent with them. Bonus credits stay with you.">
        <div className="space-y-4">
          <Field label="To wallet">
            <input className={clsx(inputCls, "font-mono text-[13px]")} placeholder="0x…" value={to} onChange={(e) => setTo(e.target.value.trim())} />
          </Field>
          <Field label={`Amount (${BRAND.credit})`} hint={bal ? `Balance: ${fmt(bal.cc, 18)} ${BRAND.credit}` : undefined}>
            <input className={inputCls} inputMode="decimal" value={amt} onChange={(e) => setAmt(e.target.value.trim())} />
          </Field>
          <Btn onClick={transfer} busy={a.busy === "send"} variant="glass" className="w-full">
            Send
          </Btn>
        </div>
      </Panel>

      {a.msg && (
        <div className="lg:col-span-2">
          <Notice kind={a.msg.kind}>{a.msg.text}</Notice>
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ rent

function RentTab({ s, onRented }: { s: Session; onRented: () => void }) {
  const [listings, setListings] = useState<Listing[]>();
  const [sel, setSel] = useState<Listing>();
  const [kind, setKind] = useState<"gpu" | "agent">("gpu");
  const [hours, setHours] = useState("1");
  const [image, setImage] = useState("");
  const [ssh, setSsh] = useState("");
  const [keyId, setKeyId] = useState("");
  const [autoRenew, setAutoRenew] = useState(false);
  const [keys, setKeys] = useState<Array<{ id: string; provider: string; last4: string; status: string }>>([]);
  const [quote, setQuote] = useState<{ cost: string; fromBonus: string; fromCredits: string; costWei: string }>();
  const [filter, setFilter] = useState<"all" | "provider" | "community">("all");
  const a = useAction();

  useEffect(() => {
    api<Listing[]>("/v1/listings").then(setListings).catch(() => setListings([]));
    api<typeof keys>("/v1/keys").then((k) => setKeys(k.filter((x) => x.status === "valid"))).catch(() => undefined);
  }, []);

  const minutes = Math.max(1, Math.round(Number(hours || "0") * 60));
  useEffect(() => {
    if (!sel || !Number.isFinite(minutes)) return;
    const t = setTimeout(() => {
      api<typeof quote>("/v1/quote", { body: { listingId: sel.listingId, minutes, wallet: s.address } }).then(setQuote).catch(() => setQuote(undefined));
    }, 250);
    return () => clearTimeout(t);
  }, [sel, minutes, s.address]);

  const shown = useMemo(() => (listings ?? []).filter((l) => filter === "all" || l.source === filter), [listings, filter]);

  const rent = () =>
    a.run("rent", async () => {
      if (!sel) throw new Error("Pick a GPU first.");
      if (minutes > 43_200) throw new Error("Max 30 days per lock. Turn on auto-renew for longer.");
      const spec = await api<{ specRef: Hex; escrow: Address }>("/v1/specs", {
        body: {
          kind,
          listingId: sel.listingId,
          image: image || undefined,
          sshPublicKey: ssh || undefined,
          byokKeyId: keyId || undefined,
          autoRenew,
        },
      });
      const q = await api<{ costWei: string }>("/v1/quote", { body: { listingId: sel.listingId, minutes } });
      // Approve enough for this job plus auto-renew top-ups.
      const need = BigInt(q.costWei) * (autoRenew ? 4n : 1n);
      await ensureAllowance(s, s.cfg.contracts.ComputeCredit, spec.escrow, need);
      const r = await send(s, spec.escrow, ABI.escrow, "openJob", [sel.listingId, BigInt(minutes), spec.specRef]);
      const jobId = jobIdFrom(r.logs);
      onRented();
      return <>Job #{jobId} opened. Your machine is starting.</>;
    });

  return (
    <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr] [&>*]:min-w-0">
      <Panel
        title="Choose a GPU"
        sub="Live prices. Datacenter GPUs come from our providers; community GPUs are verified machines run by other users."
        right={
          <select className="glass h-9 rounded-full bg-transparent px-3 text-[13px] text-fg" value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)}>
            <option value="all">All</option>
            <option value="provider">Datacenter</option>
            <option value="community">Community</option>
          </select>
        }
      >
        {!listings ? (
          <p className="text-[14px] text-muted">Loading prices…</p>
        ) : shown.length === 0 ? (
          <p className="text-[14px] text-muted">No GPUs available right now.</p>
        ) : (
          <ul className="grid gap-2 sm:grid-cols-2">
            {shown.map((l) => (
              <li key={l.listingId}>
                <button
                  disabled={!l.available}
                  onClick={() => setSel(l)}
                  className={clsx(
                    "w-full rounded-2xl border p-4 text-left transition disabled:opacity-40",
                    sel?.listingId === l.listingId ? "border-cyan/60 bg-cyan/[0.06]" : "border-line bg-white/[0.02] hover:bg-white/[0.05]",
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-[15px] font-medium">{l.gpu}</span>
                    <Badge tone={l.source === "community" ? "info" : "dim"}>{l.source === "community" ? "Community" : l.provider}</Badge>
                  </div>
                  <div className="mt-2 flex items-baseline justify-between text-[13px] text-muted">
                    <span>
                      {l.vramGb ? `${l.vramGb} GB` : ""} {l.region && `· ${l.region}`}
                    </span>
                    <span className="text-fg tabular-nums">
                      {Number(l.ccPerHour).toLocaleString()} {BRAND.credit}/h
                    </span>
                  </div>
                  {!l.available && <div className="mt-1 text-[12px] text-amber-200">Sold out right now</div>}
                </button>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Panel title="Configure" sub={sel ? `${sel.gpu} · ${Number(sel.ccPerHour).toLocaleString()} ${BRAND.credit}/h` : "Pick a GPU on the left."}>
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-2">
            {(["gpu", "agent"] as const).map((k) => (
              <button
                key={k}
                onClick={() => setKind(k)}
                className={clsx("rounded-2xl border px-3 py-2.5 text-[14px]", kind === k ? "border-cyan/60 bg-cyan/[0.06] text-fg" : "border-line text-muted")}
              >
                {k === "gpu" ? "GPU machine" : "AI agent 24/7"}
              </button>
            ))}
          </div>
          <Field label="Hours" hint={`Credits for ${minutes.toLocaleString()} minutes are locked now. Unused minutes are refunded when you stop.`}>
            <input className={inputCls} inputMode="decimal" value={hours} onChange={(e) => setHours(e.target.value.trim())} />
          </Field>
          <Field label="Container image (optional)" hint="Leave empty for the default image (PyTorch + Jupyter, or the agent runtime).">
            <input className={clsx(inputCls, "font-mono text-[13px]")} placeholder="e.g. vllm/vllm-openai:latest" value={image} onChange={(e) => setImage(e.target.value.trim())} />
          </Field>
          {kind === "gpu" && (
            <Field label="SSH public key (optional)">
              <input className={clsx(inputCls, "font-mono text-[12px]")} placeholder="ssh-ed25519 AAAA…" value={ssh} onChange={(e) => setSsh(e.target.value)} />
            </Field>
          )}
          <Field label="Use my LLM key" hint={keys.length ? "Injected into your container only. We never see your prompts." : "Add one in API keys to use your own LLM account."}>
            <select className={inputCls} value={keyId} onChange={(e) => setKeyId(e.target.value)}>
              <option value="">None</option>
              {keys.map((k) => (
                <option key={k.id} value={k.id}>
                  {k.provider} ····{k.last4}
                </option>
              ))}
            </select>
          </Field>
          <label className="flex items-center gap-3 text-[14px] text-muted">
            <input type="checkbox" checked={autoRenew} onChange={(e) => setAutoRenew(e.target.checked)} className="size-4 accent-cyan-300" />
            Auto-renew from my credits when time runs low
          </label>

          {quote && (
            <div className="space-y-1.5 rounded-2xl bg-white/[0.03] px-4 py-3 text-[14px]">
              <Row k="Total" v={`${Number(quote.cost).toLocaleString(undefined, { maximumFractionDigits: 2 })} ${BRAND.credit}`} strong />
              <Row k="From bonus" v={`${Number(quote.fromBonus).toLocaleString(undefined, { maximumFractionDigits: 2 })}`} />
              <Row k="From credits" v={`${Number(quote.fromCredits).toLocaleString(undefined, { maximumFractionDigits: 2 })}`} />
            </div>
          )}
          <Btn onClick={rent} busy={a.busy === "rent"} disabled={!sel} className="w-full">
            Rent now
          </Btn>
          {a.msg && <Notice kind={a.msg.kind}>{a.msg.text}</Notice>}
        </div>
      </Panel>
    </div>
  );
}

function Row({ k, v, strong }: { k: string; v: string; strong?: boolean }) {
  return (
    <div className="flex justify-between">
      <span className="text-muted">{k}</span>
      <span className={clsx("tabular-nums", strong && "font-medium text-fg")}>{v}</span>
    </div>
  );
}

// ------------------------------------------------------------------ jobs

const STATUS_TONE: Record<string, "ok" | "warn" | "bad" | "info" | "dim"> = {
  running: "ok",
  opened: "info",
  provisioning: "info",
  stopping: "warn",
  closed: "dim",
  cancelled: "bad",
  failed: "bad",
};

function JobsTab({ s, onChange }: { s: Session; onChange: () => Promise<void> }) {
  const [jobs, setJobs] = useState<Job[]>();
  const [access, setAccess] = useState<Record<string, { ssh?: string; urls?: Record<string, string> }>>({});
  const a = useAction();

  const load = useCallback(() => api<Job[]>("/v1/jobs").then(setJobs).catch(() => undefined), []);
  useEffect(() => {
    void load();
    const t = setInterval(load, 4000);
    return () => clearInterval(t);
  }, [load]);

  const showAccess = (id: string) =>
    a.run(`acc${id}`, async () => {
      const r = await api<{ ssh?: string; urls?: Record<string, string> }>(`/v1/jobs/${id}/access`);
      setAccess((p) => ({ ...p, [id]: r }));
    });
  const stop = (id: string) =>
    a.run(`stop${id}`, async () => {
      await api(`/v1/jobs/${id}/stop`, { method: "POST", body: {} });
      await load();
      await onChange();
      return <>Stopping job #{id}. Unused credits come back when the receipt is written.</>;
    });

  if (!jobs) return <Panel><p className="text-[14px] text-muted">Loading…</p></Panel>;
  if (jobs.length === 0) return <Panel title="No jobs yet" sub="Rent a GPU or start an agent and it shows up here." ><span /></Panel>;

  return (
    <div className="space-y-3">
      {a.msg && <Notice kind={a.msg.kind}>{a.msg.text}</Notice>}
      {jobs.map((j) => {
        const pct = Math.min(100, (j.usedMinutes / Math.max(1, j.maxMinutes)) * 100);
        const live = ["opened", "provisioning", "running"].includes(j.status);
        const acc = access[j.jobId];
        return (
          <Panel key={j.jobId}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="font-mono text-[13px] text-muted">#{j.jobId}</span>
                <span className="text-[15px] font-medium">{j.gpu ?? "GPU"}</span>
                <Badge tone="dim">{j.kind === "agent" ? "Agent" : "GPU"}</Badge>
                <Badge tone={STATUS_TONE[j.status] ?? "dim"}>{j.status}</Badge>
              </div>
              <div className="flex gap-2">
                {j.status === "running" && (
                  <Btn variant="glass" onClick={() => showAccess(j.jobId)} busy={a.busy === `acc${j.jobId}`}>
                    Connect
                  </Btn>
                )}
                {live && (
                  <Btn variant="danger" onClick={() => stop(j.jobId)} busy={a.busy === `stop${j.jobId}`} disabled={j.status === "stopping"}>
                    Stop
                  </Btn>
                )}
              </div>
            </div>
            <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-white/5">
              <div className="h-full rounded-full bg-[linear-gradient(90deg,#67e8f9,#a78bfa)]" style={{ width: `${pct}%` }} />
            </div>
            <div className="mt-2 flex flex-wrap justify-between gap-2 text-[13px] text-muted">
              <span>
                {j.usedMinutes.toLocaleString()} / {j.maxMinutes.toLocaleString()} min · {Number(j.ccPerHour).toLocaleString()} {BRAND.credit}/h
                {j.autoRenew && " · auto-renew"}
              </span>
              {j.status === "closed" && (
                <span>
                  Burned {Number(j.ccBurned ?? 0).toLocaleString(undefined, { maximumFractionDigits: 2 })} · bonus {Number(j.bonusUsed ?? 0).toLocaleString(undefined, { maximumFractionDigits: 2 })} ·{" "}
                  <TxLink cfg={s.cfg} hash={j.closedTx}>receipt</TxLink>
                </span>
              )}
            </div>
            {j.lastError && j.status !== "running" && <p className="mt-2 text-[13px] text-red-300">{j.lastError}</p>}
            {acc && (
              <div className="mt-4 space-y-2 rounded-2xl bg-black/30 p-4 font-mono text-[12.5px]">
                {acc.ssh && <CopyLine text={acc.ssh} />}
                {Object.entries(acc.urls ?? {}).map(([port, url]) => (
                  <div key={port} className="flex justify-between gap-3">
                    <span className="text-muted">port {port}</span>
                    <a href={url} target="_blank" rel="noreferrer" className="truncate text-cyan underline underline-offset-4">
                      {url}
                    </a>
                  </div>
                ))}
              </div>
            )}
          </Panel>
        );
      })}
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

// ------------------------------------------------------------------ keys

function KeysTab({ s, onChange }: { s: Session; onChange: () => Promise<void> }) {
  const [keys, setKeys] = useState<Array<{ id: string; provider: string; last4: string; status: string }>>();
  const [provider, setProvider] = useState(s.cfg.llmProviders[0]?.id ?? "openai");
  const [key, setKey] = useState("");
  const a = useAction();
  const load = useCallback(() => api<NonNullable<typeof keys>>("/v1/keys").then(setKeys).catch(() => setKeys([])), []);
  useEffect(() => void load(), [load]);

  const add = () =>
    a.run("add", async () => {
      const r = await api<{ bonus?: { status: string; amountCC?: number; minPurchaseUsd?: number } }>("/v1/keys", { body: { provider, key } });
      setKey("");
      await load();
      await onChange();
      const b = r.bonus;
      if (b?.status === "granted") return <>Key connected. {b.amountCC} bonus {BRAND.credit} added to your wallet.</>;
      if (b?.status === "pending_purchase") return <>Key connected. Your {b.amountCC} bonus {BRAND.credit} unlock after your first ${b.minPurchaseUsd} of credits.</>;
      return <>Key connected.</>;
    });
  const del = (id: string) =>
    a.run(`del${id}`, async () => {
      await api(`/v1/keys/${id}`, { method: "DELETE" });
      await load();
    });

  return (
    <div className="grid gap-4 lg:grid-cols-2 [&>*]:min-w-0">
      <Panel title="Connect an LLM key" sub="Your agents use your own LLM account. The key is encrypted, never shown again, and only placed inside your own containers. First valid key earns bonus GPU credits.">
        <div className="space-y-4">
          <Field label="Provider">
            <select className={inputCls} value={provider} onChange={(e) => setProvider(e.target.value)}>
              {s.cfg.llmProviders.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="API key">
            <input className={clsx(inputCls, "font-mono text-[13px]")} type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value.trim())} />
          </Field>
          <Btn onClick={add} busy={a.busy === "add"} disabled={key.length < 16} className="w-full">
            Verify and connect
          </Btn>
          {a.msg && <Notice kind={a.msg.kind}>{a.msg.text}</Notice>}
        </div>
      </Panel>
      <Panel title="Your keys">
        {!keys ? (
          <p className="text-[14px] text-muted">Loading…</p>
        ) : keys.length === 0 ? (
          <p className="text-[14px] text-muted">No keys yet.</p>
        ) : (
          <ul className="divide-y divide-line">
            {keys.map((k) => (
              <li key={k.id} className="flex items-center justify-between py-3">
                <span className="text-[14px]">
                  {k.provider} <span className="font-mono text-muted">····{k.last4}</span>
                </span>
                <span className="flex items-center gap-3">
                  <Badge tone={k.status === "valid" ? "ok" : "bad"}>{k.status}</Badge>
                  <button className="text-[13px] text-muted hover:text-red-300" onClick={() => del(k.id)}>
                    Remove
                  </button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}

// ------------------------------------------------------------------ earn (suppliers)

type NodeRow = { node_id: string; gpu_model: string | null; vram_gb: number | null; onchain_status: number; reputation: number; last_heartbeat: string | null };
const NODE_STATUS = ["None", "Pending", "Active", "Paused", "Banned"];

function EarnTab({ s, onChange }: { s: Session; onChange: () => Promise<void> }) {
  const [data, setData] = useState<{ nodes: NodeRow[]; earnings: { unclaimedCC: string; claimableAsUsdgCC: string } }>();
  const [gpu, setGpu] = useState("RTX 4090");
  const [token, setToken] = useState<{ nodeId: string; token: string }>();
  const a = useAction();
  const c = s.cfg.contracts;
  const [now, setNow] = useState(0);
  const load = useCallback(
    () =>
      api<NonNullable<typeof data>>("/v1/nodes")
        .then((d) => {
          setData(d);
          setNow(Date.now());
        })
        .catch(() => undefined),
    [],
  );
  useEffect(() => {
    void load();
    const t = setInterval(load, 8000);
    return () => clearInterval(t);
  }, [load]);

  const register = () =>
    a.run("reg", async () => {
      const r = await send(s, c.SupplierRegistry, ABI.registry, "registerNode", [keccak256(toHex(gpu))]);
      const nodeId = nodeIdFrom(r.logs);
      if (!nodeId) throw new Error("Registered, but could not read the node id. Refresh in a minute.");
      // The backend needs to have indexed the node before it can enroll it.
      let enrolled: { nodeToken: string } | undefined;
      for (let i = 0; i < 15 && !enrolled; i++) {
        enrolled = await api<{ nodeToken: string }>("/v1/nodes/enroll", { body: { nodeId } }).catch(() => undefined);
        if (!enrolled) await new Promise((res) => setTimeout(res, 2000));
      }
      if (!enrolled) throw new Error(`Node #${nodeId} registered. Enrollment is still syncing: press "New token" on it in a minute.`);
      setToken({ nodeId, token: enrolled.nodeToken });
      await load();
      return <>Node #{nodeId} registered. Run the agent below on that machine to verify it.</>;
    });
  const newToken = (nodeId: string) =>
    a.run(`tok${nodeId}`, async () => {
      const r = await api<{ nodeToken: string }>("/v1/nodes/enroll", { body: { nodeId } });
      setToken({ nodeId, token: r.nodeToken });
    });
  const claim = (how: "cc" | "usdg") =>
    a.run(how, async () => {
      const r = how === "cc" ? await send(s, c.PayoutVault, ABI.payouts, "claimCC", []) : await send(s, c.PayoutVault, ABI.payouts, "claimUSDG", [200n]);
      await load();
      await onChange();
      return (
        <>
          Claimed. <TxLink cfg={s.cfg} hash={r.transactionHash} />
        </>
      );
    });

  const apiUrl = typeof window !== "undefined" ? (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8787") : "";

  return (
    <div className="grid gap-4 lg:grid-cols-2 [&>*]:min-w-0">
      <Panel title="Earnings" sub={`You get 80% of what renters pay. Take it as ${BRAND.credit} (+10% bonus, instant) or as USDG after a 7-day hold.`}>
        <div className="grid grid-cols-2 gap-3">
          <Stat label="Unclaimed" value={data ? Number(data.earnings.unclaimedCC).toLocaleString(undefined, { maximumFractionDigits: 2 }) : "…"} unit={BRAND.credit} accent="mint" />
          <Stat label="Ready as USDG" value={data ? `$${(Number(data.earnings.claimableAsUsdgCC) / 100).toLocaleString(undefined, { maximumFractionDigits: 2 })}` : "…"} />
        </div>
        <div className="mt-4 grid grid-cols-2 gap-2">
          <Btn onClick={() => claim("cc")} busy={a.busy === "cc"} disabled={!data || Number(data.earnings.unclaimedCC) === 0}>
            Claim {BRAND.credit} +10%
          </Btn>
          <Btn variant="glass" onClick={() => claim("usdg")} busy={a.busy === "usdg"} disabled={!data || Number(data.earnings.claimableAsUsdgCC) === 0}>
            Claim USDG
          </Btn>
        </div>
      </Panel>

      <Panel title="List your GPU" sub="Register the machine onchain, run our agent on it, and it goes live after a short benchmark.">
        <div className="space-y-4">
          <Field label="GPU model">
            <select className={inputCls} value={gpu} onChange={(e) => setGpu(e.target.value)}>
              {["RTX 3090", "RTX 4080", "RTX 4090", "RTX 5090", "L40S", "A100 80GB", "H100 80GB"].map((g) => (
                <option key={g}>{g}</option>
              ))}
            </select>
          </Field>
          <Btn onClick={register} busy={a.busy === "reg"} className="w-full">
            Register node
          </Btn>
        </div>
      </Panel>

      {a.msg && (
        <div className="lg:col-span-2">
          <Notice kind={a.msg.kind}>{a.msg.text}</Notice>
        </div>
      )}

      {token && (
        <Panel className="lg:col-span-2" title={`Run this on node #${token.nodeId}`} sub="Shown once. Needs Docker with the NVIDIA container toolkit. Keep the token secret.">
          <div className="rounded-2xl bg-black/30 p-4 font-mono text-[12.5px]">
            <CopyLine
              text={`docker run -d --restart unless-stopped --gpus all -v /var/run/docker.sock:/var/run/docker.sock -e UNITARY_API=${apiUrl} -e NODE_TOKEN=${token.token} -e PUBLIC_HOST=$(curl -s ifconfig.me) unitary/node-agent`}
            />
          </div>
        </Panel>
      )}

      <Panel className="lg:col-span-2" title="Your nodes">
        {!data ? (
          <p className="text-[14px] text-muted">Loading…</p>
        ) : data.nodes.length === 0 ? (
          <p className="text-[14px] text-muted">No nodes yet.</p>
        ) : (
          <ul className="divide-y divide-line">
            {data.nodes.map((n) => {
              const online = n.last_heartbeat && now - new Date(n.last_heartbeat).getTime() < 180_000;
              return (
                <li key={n.node_id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <span className="flex items-center gap-3 text-[14px]">
                    <span className="font-mono text-muted">#{n.node_id}</span>
                    {n.gpu_model ?? "Waiting for agent"}
                    <Badge tone={n.onchain_status === 2 ? "ok" : n.onchain_status === 1 ? "warn" : "bad"}>{NODE_STATUS[n.onchain_status] ?? "?"}</Badge>
                    <Badge tone={online ? "ok" : "dim"}>{online ? "online" : "offline"}</Badge>
                  </span>
                  <span className="flex items-center gap-3 text-[13px] text-muted">
                    Reputation {(n.reputation / 100).toFixed(0)}%
                    <button className="text-cyan" onClick={() => newToken(n.node_id)}>
                      New token
                    </button>
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </Panel>
    </div>
  );
}
