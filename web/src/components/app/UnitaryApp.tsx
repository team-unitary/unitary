"use client";

import { nodeAgentCommand } from "@/lib/network";
import { AnimatePresence, motion, useInView } from "motion/react";
import clsx from "clsx";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { formatUnits, isAddress, keccak256, parseUnits, toHex, type Address, type Hex } from "viem";
import { BRAND, CC_USES } from "@/lib/site";
import { haptic } from "@/components/ui/Button";
import { isPhone, scrollToTarget } from "@/components/ui/hooks";
import { LogoMark } from "@/components/ui/LogoMark";
import {
  ABI,
  api,
  balances,
  economics,
  ensureAllowance,
  fmt,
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
import { Badge, Btn, Field, Notice, Panel, Select, Skeleton, Stat, inputCls, useAction } from "./kit";
import { AiModelsTab } from "./AiModels";
import { detectGpu, matchGpu, type DetectedGpu } from "@/lib/gpu-detect";
import { CreditHistory } from "./CreditHistory";
import { Deposit } from "./Deposit";
import { TokenLogo } from "./TokenLogo";
import { MyGpusTab } from "./MyGpus";
import { EarnGuide, RentGuide } from "./Guides";
import type { WalletCtl } from "./PrivyWallet";

type Tab = "credits" | "rent" | "gpus" | "ai" | "jobs" | "keys" | "earn";
const ic = { stroke: "currentColor", strokeWidth: 1.5, strokeLinecap: "round", strokeLinejoin: "round" } as const;
// `short` and `icon` are for the phone tab bar.
const TABS: Array<{ id: Tab; label: string; short: string; icon: ReactNode }> = [
  { id: "credits", label: "Credits", short: "Credits", icon: <path d="M12 3a9 9 0 100 18 9 9 0 000-18zM14.6 9.4a3 3 0 100 5.2" {...ic} /> },
  { id: "rent", label: "Rent", short: "Rent", icon: <path d="M7 7h10v10H7zM10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4" {...ic} /> },
  { id: "gpus", label: "My GPUs", short: "GPUs", icon: <path d="M4 5h16v6H4zM4 13h16v6H4zM7.5 8h.01M7.5 16h.01M11 8h6M11 16h6" {...ic} /> },
  { id: "ai", label: "AI models", short: "AI", icon: <path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM18.5 15.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z" {...ic} /> },
  { id: "jobs", label: "My jobs", short: "Jobs", icon: <path d="M3 12h4l2.5-6 5 12 2.5-6h4" {...ic} /> },
  { id: "keys", label: "API keys", short: "Keys", icon: <path d="M8 11a4 4 0 100 8 4 4 0 000-8zM11 12.5L20 4M16.5 7.5l2.5 2.5" {...ic} /> },
  { id: "earn", label: "Earn", short: "Earn", icon: <path d="M4 17l5-5 4 3 7-8M15 7h5v5" {...ic} /> },
];

type Bal = { usdg: bigint; cc: bigint; eth: bigint };
type Alert = { id: number | string; kind: string; message: string; read: boolean };

// CC is fixed at $0.01, so every CC amount can be shown with its dollar value.
const num = (v: number | string, max = 2) => Number(v).toLocaleString(undefined, { maximumFractionDigits: max });
const usd = (cc: number | string) => `$${(Number(cc) * BRAND.usdPerCredit).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const hoursLabel = (h: number) => (h >= 48 ? `${num(h / 24, 1)} days` : h >= 1 ? `${num(h, 1)} h` : `${Math.floor(h * 60)} min`);
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
/** The cheapest GPU that can be rented right now (any machine if no GPU is free): the reference for "how long does my balance last". */
const cheapest = (ls?: Listing[]) => {
  const open = (ls ?? []).filter((l) => l.available && Number(l.ccPerHour) > 0).sort((a, b) => Number(a.ccPerHour) - Number(b.ccPerHour));
  return open.find((l) => l.vramGb) ?? open[0];
};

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
  // AI models show only where the backend has them on.
  const tabs = TABS.filter((t) => t.id !== "ai" || cfg?.aiModels);
  const [me, setMe] = useState<Me>();
  const [bal, setBal] = useState<Bal>();
  const [listings, setListings] = useState<Listing[]>();
  const [sendFocus, setSendFocus] = useState(false);
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const unread = me?.unreadNotifications ?? 0;

  // Alerts from the backend (low balance, node paused, ...). Reading them marks them as read, so keep
  // them on screen until the user dismisses them.
  useEffect(() => {
    if (!unread) return;
    api<Alert[]>("/v1/notifications")
      .then((rows) => setAlerts((cur) => [...rows.filter((r) => !r.read && !cur.some((c) => c.id === r.id)), ...cur]))
      .catch(() => undefined);
  }, [unread]);

  // Listing prices are public. They drive the Rent tab and the "your balance buys" estimates.
  useEffect(() => {
    if (!s) return;
    const load = () => api<Listing[]>("/v1/listings").then(setListings).catch(() => setListings((cur) => cur ?? []));
    const t0 = setTimeout(load, 0);
    const t = setInterval(load, 60_000);
    return () => {
      clearTimeout(t0);
      clearInterval(t);
    };
  }, [s]);

  const cc = bal ? Number(formatUnits(bal.cc, 18)) : undefined;
  const bonus = me ? Number(me.bonusAvailable) : undefined;
  // What this wallet can spend on compute: its CC plus its own bonus credits.
  const spendable = cc !== undefined ? cc + (bonus ?? 0) : undefined;
  const ref = cheapest(listings);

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

  const pick = (t: Tab) => {
    setTab(t);
    // Phones: each tab is its own screen, so start it from the top.
    if (isPhone()) scrollToTarget(0);
  };
  const disconnect = () => {
    w?.disconnect();
    setAlerts([]);
    setMe(undefined);
    setBal(undefined);
  };

  return (
    <div className="app-theme app-shell">
      <header className="sticky top-0 z-30 border-b border-line bg-ink/80 pt-[env(safe-area-inset-top)] backdrop-blur-xl backdrop-saturate-150">
        <div className="mx-auto flex h-16 max-w-[1224px] items-center justify-between gap-3 px-4 md:h-[72px] md:w-[calc(100%-48px)]">
        <Link href="/" className="flex items-center gap-2.5" aria-label={`${BRAND.name} home`}>
          <LogoMark className="h-[19px] w-auto text-fg" />
          <span className="font-display text-[19px] font-semibold tracking-[-0.04em]">{BRAND.name}</span>
          {cfg && (
            <span className={clsx("ml-1", s && "max-md:hidden")}>
              <Badge tone="info">{cfg.chain.name}</Badge>
            </span>
          )}
        </Link>
        {s ? (
          <div className="flex items-center gap-2">
            <Link href="/docs" className="px-3 text-[14px] tracking-[-0.03em] text-muted transition-colors hover:text-fg max-md:hidden">
              Docs
            </Link>
            <span className="flex h-10 items-center gap-2 rounded-[10px] bg-white/[0.06] px-3 font-mono text-[12px] text-muted max-md:h-11 max-md:px-3.5">
              <span className="size-1.5 rounded-full bg-mint md:hidden" />
              {short(s.address)}
            </span>
            <Btn variant="glass" onClick={disconnect} className="max-md:hidden">
              Disconnect
            </Btn>
            <button
              onClick={() => {
                haptic();
                disconnect();
              }}
              aria-label="Disconnect wallet"
              className="grid size-11 place-items-center rounded-[10px] bg-white/[0.06] text-muted active:text-fg md:hidden"
            >
              <svg viewBox="0 0 24 24" fill="none" className="size-[18px]" aria-hidden>
                <path d="M15 4h3a2 2 0 012 2v12a2 2 0 01-2 2h-3M10 16l4-4-4-4M14 12H4" {...ic} />
              </svg>
            </button>
          </div>
        ) : (
          <Btn onClick={doConnect} busy={connecting} disabled={!w} className="max-md:hidden">
            Connect wallet
          </Btn>
        )}
        </div>
      </header>

      <main
        className={clsx(
          "lp-wrap px-4 sm:px-6 md:min-h-[calc(100dvh-73px)] md:px-8",
          // Signed out there is one thing on the page: it sits in the middle of the window, whatever its height.
          s ? "pt-2 pb-[calc(env(safe-area-inset-bottom)+112px)] md:pt-4 md:pb-24" : "flex min-h-[calc(100dvh-65px)] flex-col pb-[env(safe-area-inset-bottom)]",
        )}
      >
        <span aria-hidden className="lp-plus -top-[6px] -left-[6px]" />
        <span aria-hidden className="lp-plus -top-[6px] -right-[6px]" />
      {cfgErr && <div className="mt-6"><Notice kind="error">{cfgErr}</Notice></div>}
      {err && <div className="mt-6"><Notice kind="error">{err}</Notice></div>}

      {!s ? (
        <Hero onConnect={doConnect} busy={connecting} ready={!!w} />
      ) : (
        <>
          <BalanceCard
            s={s}
            bal={bal}
            me={me}
            onSend={() => {
              setSendFocus(true);
              pick("credits");
            }}
          />

          <div className="mt-6 hidden grid-cols-2 gap-3 md:grid lg:grid-cols-4 [&>*]:min-w-0">
            <Stat
              label="Credits"
              value={bal ? fmt(bal.cc, 18) : "…"}
              unit={BRAND.credit}
              accent="cyan"
              sub={
                cc !== undefined && (
                  <>
                    ≈ {usd(cc)}
                    {ref && spendable ? ` · about ${hoursLabel(spendable / Number(ref.ccPerHour))} of ${ref.gpu}` : ""}
                  </>
                )
              }
              action={
                <button
                  className="rounded-md bg-lp-blue/20 px-2.5 py-1 text-[12px] leading-none font-medium text-cyan transition-colors hover:bg-lp-blue/35"
                  onClick={() => {
                    setSendFocus(true);
                    setTab("credits");
                  }}
                >
                  Send
                </button>
              }
            />
            <Stat
              label="Bonus credits"
              value={bonus !== undefined ? num(bonus) : "…"}
              unit={BRAND.credit}
              accent="violet"
              sub={bonus !== undefined && <>≈ {usd(bonus)} · compute only, used first, can&apos;t be sent</>}
            />
            <Stat label="USDG" value={bal ? fmt(bal.usdg, 6) : "…"} />
            <Stat label="Gas (ETH)" value={bal ? fmt(bal.eth, 18, 4) : "…"} />
          </div>

          {alerts.length > 0 && (
            <ul className="mt-4 space-y-2" aria-label="Alerts">
              {alerts.map((al) => (
                <li key={al.id} role="status" className="flex items-start justify-between gap-3 rounded-[14px] border border-amber-300/25 bg-amber-300/[0.06] px-4 py-3 text-[13px] text-amber-100">
                  <span>{al.message}</span>
                  <button className="shrink-0 text-amber-200/70 hover:text-amber-100" onClick={() => setAlerts((cur) => cur.filter((c) => c.id !== al.id))}>
                    Dismiss
                  </button>
                </li>
              ))}
            </ul>
          )}

          <nav className="mt-6 hidden w-fit max-w-full gap-1 overflow-x-auto rounded-[14px] bg-white/[0.04] p-1 shadow-[inset_0_0_0_1px_rgba(255,255,255,0.06)] md:flex" aria-label="App sections">
            {tabs.map((t) => (
              <button
                key={t.id}
                onClick={() => pick(t.id)}
                className={clsx("relative h-9 shrink-0 rounded-[10px] px-4 text-[14px] tracking-[-0.02em] transition-colors duration-300", tab === t.id ? "text-fg" : "text-muted hover:text-fg")}
              >
                {tab === t.id && <motion.span layoutId="tab" className="absolute inset-0 rounded-[10px] bg-white/[0.1] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]" transition={{ type: "spring", stiffness: 320, damping: 30, mass: 0.8 }} />}
                <span className="relative">{t.label}</span>
              </button>
            ))}
          </nav>

          <AnimatePresence mode="wait">
            <motion.div key={tab} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.18 }} className="mt-4 md:mt-6">
              {tab === "credits" && <CreditsTab s={s} bal={bal} onChange={refresh} focusSend={sendFocus} onSendFocused={() => setSendFocus(false)} />}
              {tab === "rent" && <RentTab s={s} listings={listings} spendable={spendable} onRented={() => { void refresh(); setTab("gpus"); }} />}
              {tab === "gpus" && <MyGpusTab s={s} onChange={refresh} onRent={() => pick("rent")} />}
              {tab === "ai" && <AiModelsTab s={s} onChange={refresh} />}
              {tab === "jobs" && <JobsTab s={s} onChange={refresh} />}
              {tab === "keys" && <KeysTab s={s} onChange={refresh} />}
              {tab === "earn" && <EarnTab s={s} onChange={refresh} />}
            </motion.div>
          </AnimatePresence>

          {/* Phones: tabs live in a bottom bar, within thumb reach */}
          <div className="pointer-events-none fixed inset-x-0 bottom-0 z-40 md:hidden">
            <div aria-hidden className="absolute inset-x-0 bottom-0 h-32 bg-gradient-to-t from-ink via-ink/80 to-transparent" />
            <nav
              aria-label="App sections"
              className="glass glass-strong pointer-events-auto relative mx-3 mb-[max(12px,env(safe-area-inset-bottom))] grid gap-1 rounded-[22px] p-1.5"
              style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}
            >
              {tabs.map((t) => {
                const on = tab === t.id;
                return (
                  <button
                    key={t.id}
                    onClick={() => {
                      haptic(6);
                      pick(t.id);
                    }}
                    aria-current={on ? "page" : undefined}
                    className={clsx("relative flex flex-col items-center gap-1 rounded-[16px] py-2 transition-colors duration-300", on ? "text-fg" : "text-dim")}
                  >
                    {on && (
                      <motion.span
                        layoutId="tab-phone"
                        className="absolute inset-0 rounded-[16px] bg-white/[0.08] shadow-[inset_0_1px_0_rgba(255,255,255,0.1)]"
                        transition={{ type: "spring", stiffness: 400, damping: 32 }}
                      />
                    )}
                    <svg viewBox="0 0 24 24" fill="none" aria-hidden className={clsx("relative size-[21px]", on && "text-cyan")}>
                      {t.icon}
                    </svg>
                    <span className="relative text-[10.5px] font-medium">{t.short}</span>
                  </button>
                );
              })}
            </nav>
          </div>
        </>
      )}
      </main>
    </div>
  );
}

/** Phone dashboard header: the credit balance as one card instead of four tiles. */
function BalanceCard({ s, bal, me, onSend }: { s: Session; bal?: Bal; me?: Me; onSend: () => void }) {
  const dollars = bal ? Number(bal.cc / 10n ** 16n) / 10_000 : 0;
  const cells: Array<[string, string]> = [
    ["Bonus", me ? Number(me.bonusAvailable).toLocaleString() : "…"],
    ["USDG", bal ? fmt(bal.usdg, 6) : "…"],
    ["Gas · ETH", bal ? fmt(bal.eth, 18, 4) : "…"],
  ];
  return (
    <section aria-label="Balances" className="glass lp-glow relative mt-4 overflow-hidden rounded-[24px] p-5 md:hidden">
      <div className="relative">
        <div className="flex items-center justify-between gap-3">
          <span className="text-[13px] text-muted">{BRAND.creditLong}s</span>
          <span className="flex min-w-0 items-center gap-1.5 font-mono text-[11px] text-muted">
            <span className="pulse-dot size-1.5 shrink-0 rounded-full bg-mint" />
            <span className="truncate">{s.cfg.chain.name}</span>
          </span>
        </div>
        <div className="mt-5 flex min-w-0 items-baseline gap-2">
          {bal ? (
            <span className="truncate font-display text-[44px] leading-none font-medium tracking-[-0.05em] tabular-nums">{fmt(bal.cc, 18)}</span>
          ) : (
            <span className="h-[42px] w-40 animate-pulse rounded-xl bg-white/[0.08]" />
          )}
          <span className="font-mono text-[13px] text-muted">{BRAND.credit}</span>
        </div>
        <div className="mt-2 flex items-center justify-between gap-3">
          <span className="text-[13px] text-muted">
            {bal ? `≈ $${dollars.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} of compute` : "Reading your wallet…"}
          </span>
          <button
            onClick={() => {
              haptic(6);
              onSend();
            }}
            className="h-9 shrink-0 rounded-[10px] bg-white/[0.1] px-4 text-[13px] font-medium text-fg shadow-[inset_0_0_0_1px_rgba(255,255,255,0.1)] active:bg-white/[0.16]"
          >
            Send
          </button>
        </div>
        <dl className="mt-5 grid grid-cols-3 divide-x divide-white/[0.08] border-t border-white/[0.08] pt-4">
          {cells.map(([k, v], i) => (
            <div key={k} className={clsx("min-w-0", i > 0 && "pl-3.5")}>
              <dt className="text-[12px] text-muted">{k}</dt>
              <dd className={clsx("mt-1 truncate text-[16px] font-medium tabular-nums", i === 0 && "text-violet")}>{v}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}

const noop = () => () => undefined;

const STARTS: Array<[string, string]> = [
  ["Buy credits", "USDG, ETH or stock tokens"],
  ["Rent a GPU", "Billed by the minute, refunds on stop"],
  ["Earn", "List your own GPU and get paid"],
];

function Hero({ onConnect, busy, ready }: { onConnect: () => void; busy: boolean; ready: boolean }) {
  // Phone browsers have no wallet built in: offer to reopen the page inside the wallet app.
  const noWallet = useSyncExternalStore(
    noop,
    () => !(globalThis as { ethereum?: unknown }).ethereum,
    () => false,
  );
  const rise = (i: number) => ({
    initial: { opacity: 0, y: 14 },
    animate: { opacity: 1, y: 0 },
    transition: { duration: 0.8, delay: 0.08 * i, ease: [0.22, 1, 0.36, 1] as const },
  });
  return (
    <div className="mx-auto flex w-full max-w-[620px] flex-1 flex-col items-center justify-center py-10 text-center">
      <motion.span
        {...rise(0)}
        className="inline-flex items-center gap-2.5 rounded-full bg-white/[0.05] py-1 pr-3.5 pl-1 text-[13px] text-muted shadow-[inset_0_0_0_1px_rgba(255,255,255,0.07)]"
      >
        <span className="rounded-full bg-fg px-2 py-0.5 text-[12px] font-medium text-ink">Live</span>
        On Robinhood Chain
      </motion.span>
      <motion.h1 {...rise(1)} className="mt-6 font-display text-[42px] leading-[1.02] font-medium tracking-[-0.05em] text-balance sm:text-[60px]">
        Your compute, <span className="block text-dim">one credit</span>
      </motion.h1>
      <motion.p {...rise(2)} className="mt-5 max-w-[460px] text-[15.5px] leading-[1.55] text-pretty text-muted">
        Connect a wallet to buy credits, rent GPUs, host agents and earn from your own GPU.
      </motion.p>
      <motion.div {...rise(3)} className="mt-8 flex w-full justify-center">
        {noWallet && (
          <a
            href={`https://metamask.app.link/dapp/${window.location.host}${window.location.pathname}`}
            onClick={() => haptic()}
            className="inline-flex h-[52px] w-full max-w-[320px] items-center justify-center rounded-[10px] bg-fg px-7 text-[15px] font-medium tracking-[-0.02em] text-ink shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_1px_2px_rgba(0,0,0,0.5),0_8px_24px_-12px_rgba(125,162,255,0.55)] md:hidden"
          >
            Open in MetaMask
          </a>
        )}
        <Btn onClick={onConnect} busy={busy} disabled={!ready} className={clsx("h-12 px-8 text-[15px] max-md:h-[52px] max-md:w-full max-md:max-w-[320px]", noWallet && "max-md:hidden")}>
          Connect wallet
        </Btn>
      </motion.div>
      <motion.p {...rise(4)} className="mt-4 max-w-[380px] text-[12.5px] leading-relaxed text-dim">
        {noWallet && <span className="md:hidden">Phones need a wallet app: this reopens {BRAND.name} inside MetaMask&apos;s browser. </span>}
        One free signature. No gas, no email.
      </motion.p>
      <motion.ul {...rise(5)} className="mt-12 grid w-full grid-cols-3 border-t border-white/[0.07] pt-6 sm:mt-14">
        {STARTS.map(([a, b], i) => (
          <li key={a} className={clsx("px-2 sm:px-4", i > 0 && "border-l border-white/[0.07]")}>
            <span className="block font-mono text-[11px] tracking-[0.04em] text-lp-sky">0{i + 1}</span>
            <span className="mt-1.5 block text-[13.5px] font-medium tracking-[-0.02em] sm:text-[14.5px]">{a}</span>
            <span className="mt-1 block text-[12.5px] leading-[1.45] text-dim max-sm:hidden">{b}</span>
          </li>
        ))}
      </motion.ul>
      <motion.p {...rise(6)} className="mt-8 max-w-[440px] text-[12.5px] leading-relaxed text-dim">
        Did someone send you {BRAND.credit}? Connect the wallet that received it and it is ready to spend.
      </motion.p>
    </div>
  );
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

function CreditsTab({
  s,
  bal,
  onChange,
  focusSend,
  onSendFocused,
}: {
  s: Session;
  bal?: Bal;
  onChange: () => Promise<void>;
  focusSend: boolean;
  onSendFocused: () => void;
}) {
  const [to, setTo] = useState("");
  const [amt, setAmt] = useState("");
  const a = useAction();
  const c = s.cfg.contracts;
  const toRef = useRef<HTMLInputElement>(null);
  const sendRef = useRef<HTMLDivElement>(null);

  // "Send" next to the balance lands here with the address field ready.
  useEffect(() => {
    if (!focusSend) return;
    sendRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    toRef.current?.focus({ preventScroll: true });
    onSendFocused();
  }, [focusSend, onSendFocused]);

  const amtOk = /^\d*\.?\d{0,18}$/.test(amt) && Number(amt) > 0;
  const transfer = () =>
    a.run("send", async () => {
      if (!isAddress(to)) throw new Error("That isn't a valid wallet address.");
      if (to.toLowerCase() === s.address.toLowerCase()) throw new Error("That's the wallet you're connected with.");
      if (!amtOk) throw new Error("Enter an amount.");
      const v = parseUnits(amt, 18);
      if (bal && v > bal.cc) throw new Error(`You only have ${fmt(bal.cc, 18)} ${BRAND.credit} to send. Bonus credits can't be sent.`);
      const r = await send(s, c.ComputeCredit, ABI.erc20, "transfer", [to as Address, v]);
      await onChange();
      setAmt("");
      return (
        <>
          Sent {num(amt, 6)} {BRAND.credit} (≈ {usd(amt)}) to {short(to)}. They can connect that wallet on {BRAND.name} and rent with it right away.{" "}
          <TxLink cfg={s.cfg} hash={r.transactionHash} />
        </>
      );
    });

  return (
    <div className="grid gap-4 lg:grid-cols-2 [&>*]:min-w-0">
      <Deposit s={s} onDone={onChange} faucet={!!s.cfg.faucet} />

      <div ref={sendRef}>
        <Panel
          className="h-full"
          title={`Send ${BRAND.credit}`}
          sub={`${BRAND.credit} works in whatever wallet holds it. Send it to a teammate, a friend or an AI agent: they connect that wallet and can rent with it right away.`}
        >
          <div className="space-y-4">
            <Field label="To wallet">
              <input ref={toRef} className={clsx(inputCls, "font-mono text-[13px]")} placeholder="0x…" value={to} onChange={(e) => setTo(e.target.value.trim())} />
            </Field>
            <Field
              label={`Amount (${BRAND.credit})`}
              hint={
                <>
                  {amtOk && <>≈ {usd(amt)} · </>}
                  {bal ? `Balance: ${fmt(bal.cc, 18)} ${BRAND.credit}` : ""}
                </>
              }
            >
              <div className="relative">
                <input
                  className={clsx(inputCls, "pr-16")}
                  inputMode="decimal"
                  placeholder="0"
                  value={amt}
                  onChange={(e) => setAmt(e.target.value.replace(",", ".").trim())}
                  onKeyDown={(e) => e.key === "Enter" && void transfer()}
                />
                <button
                  type="button"
                  className="absolute top-1/2 right-3 -translate-y-1/2 rounded-md px-2 py-1 text-[12px] font-medium text-cyan"
                  onClick={() => bal && setAmt(formatUnits(bal.cc, 18))}
                >
                  MAX
                </button>
              </div>
            </Field>
            <Btn onClick={transfer} busy={a.busy === "send"} className="w-full">
              Send {BRAND.credit}
            </Btn>
            <ol className="space-y-1 text-[12px] leading-relaxed text-dim">
              <li>1. You send {BRAND.credit} to their wallet address.</li>
              <li>2. They open {BRAND.name}, connect that wallet and sign in: one free signature, no email, no account.</li>
              <li>3. They see the {BRAND.credit} and can rent GPUs, run models or host agents with it.</li>
            </ol>
            <p className="text-[12px] text-dim">Bonus credits are not sent. They stay in this wallet and are used first when you rent.</p>
          </div>
        </Panel>
      </div>

      {a.msg && (
        <div className="lg:col-span-2">
          <Notice kind={a.msg.kind}>{a.msg.text}</Notice>
        </div>
      )}

      <CreditHistory className="lg:col-span-2" s={s} version={bal?.cc} />

      <UsesPanel className="lg:col-span-2" />
    </div>
  );
}

/** One credit, many uses: what a CC balance pays for. */
function UsesPanel({ className }: { className?: string }) {
  return (
    <Panel className={className} title={`What ${BRAND.credit} pays for`} sub={`One balance for everything compute and AI on ${BRAND.name}. 1 ${BRAND.credit} = $0.01, fixed.`}>
      <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {CC_USES.map((u) => (
          <li key={u.use} className="rounded-[14px] border border-transparent bg-white/[0.04] p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[14px] font-medium">{u.use}</span>
              <Badge tone={u.live ? "ok" : "dim"}>{u.live ? "Live" : "Planned"}</Badge>
            </div>
            <p className="mt-1.5 text-[13px] leading-relaxed text-muted">{u.how}</p>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

// ------------------------------------------------------------------ rent

type GpuSort = "default" | "priceAsc" | "priceDesc" | "name" | "power";
const byPrice = (x: Listing, y: Listing) => Number(x.ccPerHour) - Number(y.ccPerHour);
const byName = (x: Listing, y: Listing) => x.gpu.localeCompare(y.gpu, undefined, { numeric: true, sensitivity: "base" });
/** "Default" keeps the order the API sends. Power is GPU memory, the one capacity number every listing has. */
const GPU_SORTS: Record<GpuSort, { label: string; cmp?: (x: Listing, y: Listing) => number }> = {
  default: { label: "Sort: Default" },
  priceAsc: { label: "Price: low to high", cmp: (x, y) => byPrice(x, y) || byName(x, y) },
  priceDesc: { label: "Price: high to low", cmp: (x, y) => byPrice(y, x) || byName(x, y) },
  name: { label: "Name: A to Z", cmp: (x, y) => byName(x, y) || byPrice(x, y) },
  power: { label: "Power: most memory", cmp: (x, y) => (y.vramGb ?? 0) - (x.vramGb ?? 0) || byPrice(y, x) || byName(x, y) },
};
const GPU_SORT_OPTIONS = (Object.keys(GPU_SORTS) as GpuSort[]).map((value) => ({ value, label: GPU_SORTS[value].label }));

function RentTab({ s, listings, spendable, onRented }: { s: Session; listings?: Listing[]; spendable?: number; onRented: () => void }) {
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
  const [sort, setSort] = useState<GpuSort>("default");
  const [guideOpen, setGuideOpen] = useState(false);
  const a = useAction();
  const configRef = useRef<HTMLDivElement>(null);
  const configSeen = useInView(configRef, { margin: "0px 0px -35% 0px" });

  useEffect(() => {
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

  const shown = useMemo(() => {
    const rows = (listings ?? []).filter((l) => filter === "all" || l.source === filter);
    const by = GPU_SORTS[sort].cmp;
    // A chosen sort keeps sold-out machines at the end, so the top of the list is always rentable.
    return by ? rows.sort((x, y) => Number(y.available) - Number(x.available) || by(x, y)) : rows;
  }, [listings, filter, sort]);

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
          <div className="flex shrink-0 items-center gap-2 max-md:hidden">
            <Select compact ariaLabel="Sort GPUs" value={sort} onChange={(v) => setSort(v as GpuSort)} options={GPU_SORT_OPTIONS} />
            <Select
              compact
              ariaLabel="GPU source"
              value={filter}
              onChange={(v) => setFilter(v as typeof filter)}
              options={[
                { value: "all", label: "All" },
                { value: "provider", label: "Datacenter" },
                { value: "community", label: "Community" },
              ]}
            />
          </div>
        }
      >
        {/* Phones: thumb-sized filter chips instead of a dropdown */}
        <div role="tablist" aria-label="GPU source" className="mb-3 grid grid-cols-3 gap-1 rounded-[12px] bg-black/30 p-1 shadow-[inset_0_0_0_1px_rgba(255,255,255,0.06)] md:hidden">
          {(
            [
              ["all", "All"],
              ["provider", "Datacenter"],
              ["community", "Community"],
            ] as const
          ).map(([v, label]) => (
            <button
              key={v}
              role="tab"
              aria-selected={filter === v}
              onClick={() => {
                haptic(6);
                setFilter(v);
              }}
              className={clsx("relative h-9 rounded-[9px] text-[13px] font-medium transition-colors", filter === v ? "text-fg" : "text-muted")}
            >
              {filter === v && <motion.span layoutId="rent-filter" className="absolute inset-0 rounded-[9px] bg-white/[0.1]" transition={{ type: "spring", stiffness: 420, damping: 34 }} />}
              <span className="relative">{label}</span>
            </button>
          ))}
        </div>
        <div className="mb-3 md:hidden">
          <Select ariaLabel="Sort GPUs" value={sort} onChange={(v) => setSort(v as GpuSort)} options={GPU_SORT_OPTIONS} />
        </div>
        {!listings ? (
          <Skeleton rows={4} label="Loading prices" />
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
                    "w-full rounded-[14px] border p-4 text-left transition disabled:opacity-40",
                    sel?.listingId === l.listingId ? "border-cyan/50 bg-lp-blue/[0.14]" : "border-transparent bg-white/[0.04] hover:bg-white/[0.05]",
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-[15px] font-medium">{l.gpu}</span>
                    <Badge tone={l.source === "community" ? "info" : "dim"}>{l.source === "community" ? "Community" : "Unitary"}</Badge>
                  </div>
                  <div className="mt-2 flex items-baseline justify-between gap-2 text-[13px] text-muted">
                    <span className="truncate">
                      {l.vramGb ? `${l.vramGb} GB` : ""} {l.region && `· ${l.region}`}
                    </span>
                    <span className="shrink-0 text-fg tabular-nums">
                      {perMin(l)} {BRAND.credit}/min
                    </span>
                  </div>
                  <div className="mt-1 flex items-baseline justify-between gap-2 text-[12px] text-dim tabular-nums">
                    <span>{spendable && l.available ? `Balance buys ${hoursLabel(spendable / Number(l.ccPerHour))}` : ""}</span>
                    <span className="shrink-0">
                      {num(l.ccPerHour)} {BRAND.credit}/h · ≈ {usd(l.ccPerHour)}/h
                    </span>
                  </div>
                  {!l.available && <div className="mt-1 text-[12px] text-amber-200">Sold out right now</div>}
                </button>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      {/* Phones: the setup form is below the list, so a pinned bar carries the choice down to it */}
      <AnimatePresence>
        {sel && !configSeen && (
          <motion.div
            initial={{ y: 24, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 24, opacity: 0 }}
            transition={{ type: "spring", stiffness: 360, damping: 30 }}
            className="glass glass-strong fixed inset-x-3 bottom-[calc(max(12px,env(safe-area-inset-bottom))+84px)] z-40 flex items-center justify-between gap-3 rounded-[22px] py-2 pr-2 pl-4 md:hidden"
          >
            <span className="min-w-0">
              <span className="block truncate text-[14.5px] font-medium">{sel.gpu}</span>
              <span className="block font-mono text-[11.5px] text-muted">
                {Number(sel.ccPerHour).toLocaleString()} {BRAND.credit}/h
              </span>
            </span>
            <Btn onClick={() => configRef.current && scrollToTarget(configRef.current, -12)} className="shrink-0">
              Set up
            </Btn>
          </motion.div>
        )}
      </AnimatePresence>

      <div ref={configRef}>
      <Panel title="Configure" sub={sel ? `${sel.gpu} · ${perMin(sel)} ${BRAND.credit}/min (${num(sel.ccPerHour)} ${BRAND.credit}/h, ≈ ${usd(sel.ccPerHour)}/h)` : "Pick a GPU from the list."}>
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-2">
            {(["gpu", "agent"] as const).map((k) => (
              <button
                key={k}
                onClick={() => setKind(k)}
                className={clsx("rounded-[14px] border px-3 py-2.5 text-[14px] max-md:py-3", kind === k ? "border-cyan/50 bg-lp-blue/[0.14] text-fg" : "border-line text-muted")}
              >
                {k === "gpu" ? "GPU machine" : "AI agent 24/7"}
              </button>
            ))}
          </div>
          <Field label="Hours" hint={`Credits for ${minutes.toLocaleString()} minutes are locked now. Unused minutes are refunded when you stop.`}>
            <input className={inputCls} inputMode="decimal" value={hours} onChange={(e) => setHours(e.target.value.trim())} />
          </Field>
          <Field label="Container image (optional)" hint="Leave empty for the default image (PyTorch + Jupyter, or the agent runtime). To run your own open LLM (DeepSeek, Llama, Qwen, Mistral), use a model server image.">
            <input className={clsx(inputCls, "font-mono text-[13px]")} placeholder="e.g. vllm/vllm-openai:latest" value={image} onChange={(e) => setImage(e.target.value.trim())} />
          </Field>
          {kind === "gpu" && (
            <Field label="SSH public key (optional)">
              <input className={clsx(inputCls, "font-mono text-[12px]")} placeholder="ssh-ed25519 AAAA…" value={ssh} onChange={(e) => setSsh(e.target.value)} />
            </Field>
          )}
          <Field label="Use my LLM key" hint={keys.length ? "Injected into your container only. We never see your prompts." : "Add one in API keys to use your own LLM account."}>
            <Select value={keyId} onChange={setKeyId} options={[{ value: "", label: "None" }, ...keys.map((k) => ({ value: k.id, label: `${k.provider} ····${k.last4}` }))]} />
          </Field>
          <label className="flex items-center gap-3 text-[14px] text-muted">
            <input type="checkbox" checked={autoRenew} onChange={(e) => setAutoRenew(e.target.checked)} className="size-4 shrink-0 accent-[#2a5bf2] max-md:size-5" />
            Auto-renew from my credits when time runs low
          </label>

          {quote && (
            <div className="space-y-1.5 rounded-[14px] bg-white/[0.03] px-4 py-3 text-[14px]">
              <Row k="Total" v={`${num(quote.cost)} ${BRAND.credit} · ≈ ${usd(quote.cost)}`} strong />
              <Row k="From bonus" v={`${num(quote.fromBonus)} ${BRAND.credit}`} />
              <Row k={`From ${BRAND.credit}`} v={`${num(quote.fromCredits)} ${BRAND.credit}`} />
              {sel && spendable !== undefined && <Row k="Your balance covers" v={`about ${hoursLabel(spendable / Number(sel.ccPerHour))}`} />}
            </div>
          )}
          {quote && spendable !== undefined && Number(quote.cost) > spendable && (
            <Notice kind="info">
              You need {num(Number(quote.cost) - spendable)} more {BRAND.credit} for this. Buy some in Credits, have someone send it to this wallet, or pick fewer hours.
            </Notice>
          )}
          <Btn onClick={rent} busy={a.busy === "rent"} disabled={!sel || (!!quote && spendable !== undefined && Number(quote.cost) > spendable)} className="w-full">
            Rent now
          </Btn>
          {a.msg && <Notice kind={a.msg.kind}>{a.msg.text}</Notice>}
        </div>
      </Panel>
      </div>

      <RentGuide className="lg:col-span-2" open={guideOpen} onToggle={() => setGuideOpen((o) => !o)} />
    </div>
  );
}

/** Price per minute as written onchain (PricingConfig), trimmed for display. */
const perMin = (l: Listing) => num(l.ccPerMinute ?? Number(l.ccPerHour) / 60, 3);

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
  const [guideOpen, setGuideOpen] = useState<boolean>();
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

  if (!jobs) return <Panel><Skeleton rows={2} /></Panel>;
  // New renters see the guide open; once a job has been through its whole life it folds away.
  const guide = <RentGuide open={guideOpen ?? !jobs.some((j) => j.status === "closed")} onToggle={() => setGuideOpen((o) => !(o ?? !jobs.some((j) => j.status === "closed")))} />;
  if (jobs.length === 0)
    return (
      <div className="space-y-3">
        <Panel title="No jobs yet" sub="Rent a GPU or start an agent and it shows up here."><span /></Panel>
        {guide}
      </div>
    );

  const card = (j: Job) => {
        const pct = Math.min(100, (j.usedMinutes / Math.max(1, j.maxMinutes)) * 100);
        const live = ["opened", "provisioning", "running"].includes(j.status);
        const acc = access[j.jobId];
        return (
          <Panel key={j.jobId}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="font-mono text-[13px] text-muted">#{j.jobId}</span>
                <span className="text-[15px] font-medium">{j.gpu ?? "GPU"}</span>
                <Badge tone="dim">{j.kind === "agent" ? "Agent" : j.kind === "ai" ? "Budget" : "GPU"}</Badge>
                <Badge tone={STATUS_TONE[j.status] ?? "dim"}>{j.status}</Badge>
              </div>
              <div className="flex gap-2">
                {j.status === "running" && j.kind !== "ai" && (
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
              <div className="h-full rounded-full bg-[linear-gradient(90deg,#2a5bf2,#7da2ff)]" style={{ width: `${pct}%` }} />
            </div>
            <div className="mt-2 flex flex-wrap justify-between gap-2 text-[13px] text-muted">
              <span>
                {j.kind === "ai"
                  ? `${j.usedMinutes.toLocaleString()} / ${j.maxMinutes.toLocaleString()} ${BRAND.credit} used`
                  : `${j.usedMinutes.toLocaleString()} / ${j.maxMinutes.toLocaleString()} min · ${num(Number(j.ccPerHour) / 60, 3)} ${BRAND.credit}/min (${num(j.ccPerHour)} ${BRAND.credit}/h)`}
                {j.autoRenew && " · auto-renew"}
              </span>
              {j.status === "closed" && (
                <span>
                  Burned {num(j.ccBurned ?? 0)} {BRAND.credit} (≈ {usd(j.ccBurned ?? 0)}) · bonus {Number(j.bonusUsed ?? 0).toLocaleString(undefined, { maximumFractionDigits: 2 })} ·{" "}
                  <TxLink cfg={s.cfg} hash={j.closedTx}>receipt</TxLink>
                </span>
              )}
            </div>
            {j.lastError && j.status !== "running" && <p className="mt-2 text-[13px] text-red-300">{j.lastError}</p>}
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
              </div>
            )}
          </Panel>
        );
  };

  // Machines the user is renting right now get their own section, so they are never lost among budgets and old jobs.
  const active = (j: Job) => ["opened", "provisioning", "running", "stopping"].includes(j.status);
  const budgets = jobs.filter((j) => j.kind === "ai" && active(j));
  const past = jobs.filter((j) => !active(j));
  const rented = jobs.filter((j) => j.kind !== "ai" && active(j));
  const heading = (title: string, count: number, sub?: string) => (
    <div className="flex flex-wrap items-baseline justify-between gap-2 px-1 pt-2">
      <h3 className="text-[15px] font-medium">
        {title} <span className="ml-1 font-mono text-[13px] text-muted">{count}</span>
      </h3>
      {sub && <span className="text-[13px] text-muted">{sub}</span>}
    </div>
  );

  return (
    <div className="space-y-3">
      {a.msg && <Notice kind={a.msg.kind}>{a.msg.text}</Notice>}
      {heading("Rented GPUs", rented.length, rented.length ? "Running now, billed by the minute" : undefined)}
      {rented.length ? rented.map(card) : <Panel><p className="text-[13.5px] text-muted">No GPU is rented right now. Pick one in the Rent tab and it shows up here.</p></Panel>}
      {budgets.length > 0 && heading("AI model budgets", budgets.length)}
      {budgets.map(card)}
      {past.length > 0 && heading("History", past.length, "Closed and cancelled jobs")}
      {past.map(card)}
      {guide}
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
            <Select value={provider} onChange={setProvider} options={s.cfg.llmProviders.map((p) => ({ value: p.id, label: p.label }))} />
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
          <Skeleton rows={2} />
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

type UntrPayoutStatus = { available: boolean; open: boolean; convertibleUsdg: string; minUsdg: string; maxUsdg: string; untrPerUsd: string | null };
type NodeRow = { node_id: string; gpu_model: string | null; vram_gb: number | null; onchain_status: number; reputation: number; spot_failures?: number; last_heartbeat: string | null };
const NODE_STATUS = ["None", "Pending", "Active", "Paused", "Banned"];

function EarnTab({ s, onChange }: { s: Session; onChange: () => Promise<void> }) {
  const [data, setData] = useState<{ nodes: NodeRow[]; earnings: { unclaimedCC: string; claimableAsUsdgCC: string; untr?: UntrPayoutStatus } }>();
  const [gpu, setGpu] = useState("RTX 4090 24GB");
  // The GPU check: what this computer has, once the user asks. `manual` shows the model list instead.
  const [found, setFound] = useState<DetectedGpu>();
  const [manual, setManual] = useState(false);
  const [token, setToken] = useState<{ nodeId: string; token: string }>();
  const [guideOpen, setGuideOpen] = useState<boolean>();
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

  const register = (model = gpu) =>
    a.run("reg", async () => {
      const r = await send(s, c.SupplierRegistry, ABI.registry, "registerNode", [keccak256(toHex(model))]);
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
  const setPaused = (nodeId: string, paused: boolean) =>
    a.run(`pause${nodeId}`, async () => {
      await send(s, c.SupplierRegistry, ABI.registry, "setPausedByOwner", [BigInt(nodeId), paused]);
      // The list follows the chain, so show the new state as soon as the backend has indexed it.
      for (let i = 0; i < 8; i++) {
        const d = await api<NonNullable<typeof data>>("/v1/nodes").catch(() => undefined);
        if (d) setData(d);
        if (d?.nodes.find((n) => n.node_id === nodeId)?.onchain_status === (paused ? 3 : 2)) break;
        await new Promise((res) => setTimeout(res, 1500));
      }
      return paused ? <>Node #{nodeId} paused. It is hidden from the Rent list until you resume it.</> : <>Node #{nodeId} is live again.</>;
    });
  const claim = (how: "cc" | "usdg") =>
    a.run(how, async () => {
      const r = how === "cc" ? await send(s, c.PayoutVault, ABI.payouts, "claimCC", []) : await send(s, c.PayoutVault, ABI.payouts, "claimUSDG", [200n]);
      await load();
      await onChange();
      return (
        <>
          {how === "cc" ? `Paid out in ${BRAND.credit}. It is in your wallet now, ready to spend or send.` : "Paid out in USDG."} <TxLink cfg={s.cfg} hash={r.transactionHash} />
        </>
      );
    });

  // UNTR is a second step after USDG: claim the USDG that is ready, then swap it for UNTR at the signed price.
  const claimUntr = () =>
    a.run("untr", async () => {
      let st = data?.earnings.untr;
      const before = Number(st?.convertibleUsdg ?? 0);
      if (Number(data?.earnings.claimableAsUsdgCC ?? 0) > 0) {
        await send(s, c.PayoutVault, ABI.payouts, "claimUSDG", [200n]);
        // The backend has to see the claim onchain before it prices the UNTR for it.
        for (let i = 0; i < 30 && Number(st?.convertibleUsdg ?? 0) <= before; i++) {
          await new Promise((res) => setTimeout(res, 2000));
          const d = await api<NonNullable<typeof data>>("/v1/nodes").catch(() => undefined);
          if (d) {
            setData(d);
            st = d.earnings.untr;
          }
        }
        if (Number(st?.convertibleUsdg ?? 0) <= before) throw new Error("Your USDG is in your wallet. The UNTR step is still syncing: press Claim UNTR again in a minute.");
      }
      if (!st || Number(st.convertibleUsdg) <= 0) throw new Error("There is nothing to pay out in UNTR yet.");
      // One payout has a size limit; anything above it stays claimable in the next one.
      const usdg = Number(st.convertibleUsdg) > Number(st.maxUsdg) ? st.maxUsdg : st.convertibleUsdg;
      await ensureAllowance(s, c.USDG, c.UntrPayout, parseUnits(usdg, 6));
      const q = await api<{ usdg: string; untr: string; tx: { to: Address; args: string[] } }>("/v1/payouts/untr/quote", { body: { usdg } });
      const [usdgIn, untrOut, deadline, nonce, signature] = q.tx.args;
      const r = await send(s, q.tx.to, ABI.untrPayout, "convert", [BigInt(usdgIn), BigInt(untrOut), BigInt(deadline), nonce as Hex, signature as Hex]);
      await load();
      await onChange();
      return (
        <>
          Paid out {num(q.untr, 0)} UNTR for ${num(q.usdg)} of earnings. It is in your wallet now. <TxLink cfg={s.cfg} hash={r.transactionHash} />
        </>
      );
    });
  const checkGpu = () =>
    a.run("check", async () => {
      const d = await detectGpu();
      const hit = d.nvidia ? matchGpu(d.name, gpus) : undefined;
      if (hit) setGpu(hit.name);
      setFound(d);
      setManual(!hit);
    });

  const eco = economics(s.cfg);
  const sharePct = num(eco.supplierShareBps / 100);
  const gpus: Array<{ name: string; usdPerHour?: number }> = s.cfg.communityGpus?.length
    ? s.cfg.communityGpus
    : ["H100 80GB", "A100 80GB", "L40S 48GB", "RTX 5090 32GB", "RTX 4090 24GB", "RTX 4080 16GB", "RTX 3090 24GB"].map((name) => ({ name }));
  const bonusPct = num(eco.ccPayoutBonusBps / 100);
  // The USDG hold is an onchain setting (PricingConfig.usdgHoldPeriod). Zero means USDG is paid out at once.
  const noHold = eco.usdgHoldSeconds === 0;
  const holdLabel = noHold ? "" : eco.usdgHoldSeconds >= 86_400 ? `${num(eco.usdgHoldSeconds / 86_400, 1)}-day` : `${num(eco.usdgHoldSeconds / 3600, 1)}-hour`;
  const unclaimed = Number(data?.earnings.unclaimedCC ?? 0);
  const matured = Number(data?.earnings.claimableAsUsdgCC ?? 0);
  const asCC = unclaimed * (1 + eco.ccPayoutBonusBps / 10_000);
  const untr = data?.earnings.untr;
  const untrLive = !!untr?.open;
  // What can go out as UNTR now: USDG that is ready to claim, plus USDG already claimed and not yet swapped.
  const untrUsd = matured * BRAND.usdPerCredit + Number(untr?.convertibleUsdg ?? 0);
  const untrEst = untr?.untrPerUsd ? untrUsd * Number(untr.untrPerUsd) : undefined;
  const earnPerHour = (g?: { usdPerHour?: number }) => (g?.usdPerHour ? (g.usdPerHour * eco.supplierShareBps) / 10_000 : undefined);
  const match = found?.nvidia ? matchGpu(found.name, gpus) : undefined;
  const matchEarn = earnPerHour(match);

  // Open until this wallet has a node that is live; after that it folds away.
  const guideIsOpen = guideOpen ?? !data?.nodes.some((n) => n.onchain_status === 2);

  const apiUrl = typeof window !== "undefined" ? (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8787") : "";

  return (
    <div className="grid gap-4 lg:grid-cols-2 [&>*]:min-w-0">
      <Panel className="lg:col-span-2" title="Earnings" sub={`You earn ${sharePct}% of what renters pay for your GPU. Choose how to be paid each time you claim: ${BRAND.credit}, USDG or UNTR.`}>
        <Stat
          label="Unclaimed"
          value={data ? num(unclaimed) : "…"}
          unit={BRAND.credit}
          accent="mint"
          sub={data && <>≈ {usd(unclaimed)}</>}
        />
        <div className="mt-3 grid gap-3 md:grid-cols-3">
          <div className="flex flex-col rounded-[14px] border border-cyan/40 bg-lp-blue/[0.12] p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-2 text-[14px] font-medium">
                <span className="inline-grid size-[22px] shrink-0 place-items-center rounded-full bg-lp-blue ring-1 ring-white/10">
                  <LogoMark className="h-[9px] w-auto text-white" />
                </span>
                Get paid in {BRAND.credit} (+{bonusPct}%)
              </span>
              <Badge tone="ok">Instant</Badge>
            </div>
            <div className="mt-2 text-[22px] font-medium tracking-[-0.02em] tabular-nums">
              {data ? num(asCC) : "…"} <span className="text-[13px] text-muted">{BRAND.credit}</span>
            </div>
            <p className="mt-1 flex-1 text-[12px] leading-relaxed text-dim">
              {data && unclaimed > 0 ? `≈ ${usd(asCC)}, ${num(asCC - unclaimed)} ${BRAND.credit} more than cash. ` : ""}
              Spend it on bigger GPUs, model hosting and 24/7 agents, or send it to any wallet.
            </p>
            <Btn className="mt-3 w-full" onClick={() => claim("cc")} busy={a.busy === "cc"} disabled={!data || unclaimed === 0}>
              Claim {BRAND.credit} +{bonusPct}%
            </Btn>
          </div>
          <div className="flex flex-col rounded-[14px] border border-transparent bg-white/[0.04] p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-2 text-[14px] font-medium">
                <TokenLogo symbol="USDG" size={22} />
                Get paid in USDG
              </span>
              <Badge tone="ok">{noHold ? "Instant" : `Live · ${holdLabel} hold`}</Badge>
            </div>
            <div className="mt-2 text-[22px] font-medium tracking-[-0.02em] tabular-nums">
              {data ? usd(matured) : "…"} <span className="text-[13px] text-muted">ready now</span>
            </div>
            <p className="mt-1 flex-1 text-[12px] leading-relaxed text-dim">
              {data && !noHold && unclaimed > matured ? `${usd(unclaimed - matured)} more is still in the ${holdLabel} hold. ` : ""}
              Stable dollars to your wallet, no bonus.
              {data && !noHold && matured === 0 ? ` Each earning unlocks for USDG ${holdLabel.replace("-", " ")}s after you earn it, and the button turns on then.` : ""}
            </p>
            <Btn variant="glass" className="mt-3 w-full" onClick={() => claim("usdg")} busy={a.busy === "usdg"} disabled={!data || matured === 0}>
              Claim USDG
            </Btn>
          </div>
          <div className="flex flex-col rounded-[14px] border border-transparent bg-white/[0.04] p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-2 text-[14px] font-medium">
                <TokenLogo symbol="UNTR" size={22} />
                Get paid in UNTR
              </span>
              <Badge tone={untrLive ? "ok" : "info"}>{untrLive ? "Market price" : "Opening soon"}</Badge>
            </div>
            <div className="mt-2 text-[22px] font-medium tracking-[-0.02em] tabular-nums">
              {!data ? "…" : untrEst !== undefined ? `≈ ${num(untrEst, 0)}` : usd(untrUsd / BRAND.usdPerCredit)} <span className="text-[13px] text-muted">{untrEst !== undefined ? "UNTR" : "in UNTR"}</span>
            </div>
            <p className="mt-1 flex-1 text-[12px] leading-relaxed text-dim">
              {untrLive
                ? `${untrUsd > 0 ? `${usd(untrUsd / BRAND.usdPerCredit)} of earnings, swapped at the live UNTR price. ` : ""}The Unitary token, sent to your wallet. You see the exact amount before you sign.`
                : "Take your earnings in UNTR, the Unitary token, at the live market price. Not switched on yet."}
            </p>
            <Btn variant="glass" className="mt-3 w-full" onClick={claimUntr} busy={a.busy === "untr"} disabled={!data || !untrLive || untrUsd < Number(untr?.minUsdg ?? 0) || untrUsd === 0}>
              Claim UNTR
            </Btn>
          </div>
        </div>
        {!noHold && <p className="mt-3 text-[12px] text-dim">Claiming as {BRAND.credit} pays out everything unclaimed, including the part still in the USDG hold.</p>}
      </Panel>

      <Panel
        className="lg:col-span-2"
        title="List your GPU"
        sub="Your GPU shows up in the Rent list next to the datacenter GPUs, and other users pay for it in credits. Needs Linux with an NVIDIA GPU and Docker."
      >
        <div className="space-y-4">
          {!found && (
            <div className="flex flex-col items-start gap-3 rounded-[14px] bg-white/[0.04] p-4 sm:flex-row sm:items-center sm:justify-between">
              <p className="max-w-[520px] text-[13.5px] leading-relaxed text-muted">
                Open this page on the computer that has the GPU. One click checks which GPU it has, whether it can be listed and what it would earn.
              </p>
              <Btn onClick={checkGpu} busy={a.busy === "check"} className="max-sm:w-full">
                Check my GPU
              </Btn>
            </div>
          )}

          {found && (
            <div className={clsx("rounded-[14px] border p-4", match ? "border-mint/30 bg-mint/[0.06]" : "border-amber-300/25 bg-amber-300/[0.05]")}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="text-[15.5px] font-medium tracking-[-0.02em]">{found.name || "GPU model hidden by the browser"}</span>
                  <Badge tone={match ? "ok" : "warn"}>{match ? "Can be listed" : found.nvidia ? "Not on the list yet" : "Cannot be listed"}</Badge>
                </div>
                <button className="text-[13px] text-cyan disabled:opacity-50" onClick={checkGpu} disabled={a.busy === "check"}>
                  Check again
                </button>
              </div>
              {match ? (
                <>
                  <p className="mt-2 text-[13.5px] leading-relaxed text-muted">
                    It lists as <span className="text-fg">{match.name}</span>.
                    {matchEarn !== undefined && (
                      <>
                        {" "}Renters pay ${num(match.usdPerHour ?? 0, 3)}/h and you earn <span className="text-fg">${matchEarn.toFixed(matchEarn < 0.2 ? 3 : 2)}/h</span>, up to{" "}
                        <span className="text-fg">${num(matchEarn * 720, 0)} a month</span> if it is rented nonstop.
                      </>
                    )}
                  </p>
                  {found.os !== "linux" && (
                    <p className="mt-2 text-[12.5px] leading-relaxed text-amber-200">
                      The agent that runs rentals needs Linux with Docker. This computer runs {found.os === "windows" ? "Windows" : found.os === "mac" ? "macOS" : "another system"}, so it needs Linux before it can go live.
                    </p>
                  )}
                  <div className="mt-3 flex flex-wrap items-center gap-3">
                    <Btn onClick={() => register(match.name)} busy={a.busy === "reg"} className="max-sm:w-full">
                      List this GPU
                    </Btn>
                    {!manual && (
                      <button className="text-[13px] text-cyan" onClick={() => setManual(true)}>
                        Listing a different machine? Pick the model
                      </button>
                    )}
                  </div>
                </>
              ) : (
                <p className="mt-2 text-[13.5px] leading-relaxed text-muted">
                  {!found.name
                    ? "Your browser does not share the GPU model, so pick it from the list below."
                    : found.nvidia
                      ? "This NVIDIA model is not accepted: it is older or smaller than what renters need. The list starts at RTX 20-series and 30-series cards and datacenter GPUs. If you have another GPU, pick it below."
                      : found.os === "phone"
                        ? "This is a phone or tablet. Open this page on the computer that has the NVIDIA GPU, or pick its model below."
                        : "Only NVIDIA GPUs can be listed. If your GPU is in another machine, open this page there or pick its model below."}
                </p>
              )}
            </div>
          )}

          {!found && !manual && (
            <button className="text-[13px] text-cyan" onClick={() => setManual(true)}>
              The GPU is on another machine? Pick the model yourself
            </button>
          )}

          {manual && (
            <>
              <Field label="GPU model">
                <Select
                  value={gpu}
                  onChange={setGpu}
                  options={gpus.map((g) => ({
                    value: g.name,
                    label: g.usdPerHour ? `${g.name} · earn $${((g.usdPerHour * eco.supplierShareBps) / 10_000).toFixed(g.usdPerHour < 0.2 ? 3 : 2)}/h` : g.name,
                  }))}
                />
              </Field>
              <Btn variant={match ? "glass" : "primary"} onClick={() => register()} busy={a.busy === "reg"} className="w-full">
                Register node
              </Btn>
            </>
          )}
          <p className="text-[12px] leading-relaxed text-dim">
            This check is a first look. The agent reads the real model on the machine and tests it, and that is what gets listed and priced. First time? The
            step-by-step guide is right below.
          </p>
        </div>
      </Panel>

      {a.msg && (
        <div className="lg:col-span-2">
          <Notice kind={a.msg.kind}>{a.msg.text}</Notice>
        </div>
      )}

      {token && (
        <Panel className="lg:col-span-2" title={`Run this on node #${token.nodeId}`} sub="Shown once. Needs Docker with the NVIDIA container toolkit. Keep the token secret.">
          <div className="rounded-[14px] bg-black/30 p-4 font-mono text-[12.5px]">
            <CopyLine
              text={nodeAgentCommand(window.location.origin, apiUrl, token.token)}
            />
          </div>
        </Panel>
      )}

      <EarnGuide className="lg:col-span-2" open={guideIsOpen} onToggle={() => setGuideOpen(!guideIsOpen)} sharePct={sharePct} bonusPct={bonusPct} holdLabel={holdLabel} />

      <Panel className="lg:col-span-2" title="Your nodes">
        {!data ? (
          <Skeleton rows={2} />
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
                    {n.onchain_status === 3 && (n.spot_failures ?? 0) >= 3 ? (
                      <span className="text-amber-200">Paused after failed checks</span>
                    ) : (n.onchain_status === 2 || n.onchain_status === 3) && (
                      <button className="text-cyan disabled:opacity-50" disabled={a.busy === `pause${n.node_id}`} onClick={() => setPaused(n.node_id, n.onchain_status === 2)}>
                        {a.busy === `pause${n.node_id}` ? "Confirming…" : n.onchain_status === 2 ? "Pause" : "Resume"}
                      </button>
                    )}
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
