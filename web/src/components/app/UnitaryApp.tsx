"use client";

import { nodeAgentCommand } from "@/lib/network";
import { AnimatePresence, motion, useInView } from "motion/react";
import clsx from "clsx";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { formatUnits, isAddress, keccak256, parseUnits, toHex, type Address, type Hex } from "viem";
import { BRAND, CC_USES, TOKEN } from "@/lib/site";
import { LangSwitch, useLocale, useLocalePath, useT } from "@/lib/i18n";
import { L, type Loc, type Translate } from "@/lib/locale";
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
  serverText,
  txUrl,
  type AppConfig,
  type Job,
  type JobAccess,
  type Listing,
  type Me,
  type RentTemplate,
  type Session,
} from "@/lib/unitary";
import { Badge, Btn, Field, Notice, Panel, Select, Skeleton, Stat, inputCls, useAction } from "./kit";
import { AiModelsTab } from "./AiModels";
import { ApiKeysDashboard } from "./ApiKeys";
import { CliLogin } from "./CliLogin";
import { AutomationsTab } from "./Automations";
import { detectGpu, matchGpu, type DetectedGpu } from "@/lib/gpu-detect";
import { CreditHistory } from "./CreditHistory";
import { PAY_LATER_ABI, PayLaterTab } from "./PayLater";
import { ReferTab, rememberReferral, sendReferral } from "./Refer";
import { TasksTab } from "./Tasks";
import { Deposit } from "./Deposit";
import { TokenLogo } from "./TokenLogo";
import { MyGpusTab } from "./MyGpus";
import { EarnGuide, RentGuide } from "./Guides";
import { CUSTOM_MODEL, LlmOptions, TemplateAccessView, TemplateNote, TemplatePicker, templateName, whyNot, type TemplateChoice } from "./Templates";
import type { WalletCtl } from "./PrivyWallet";

type Tab = "credits" | "rent" | "gpus" | "ai" | "auto" | "jobs" | "keys" | "earn" | "tasks" | "later" | "refer";
const ic = { stroke: "currentColor", strokeWidth: 1.5, strokeLinecap: "round", strokeLinejoin: "round" } as const;
// `short` and `icon` are for the phone tab bar.
const TABS: Array<{ id: Tab; label: Loc; short: Loc; icon: ReactNode }> = [
  { id: "credits", label: L("Credits", "积分"), short: L("Credits", "积分"), icon: <path d="M12 3a9 9 0 100 18 9 9 0 000-18zM14.6 9.4a3 3 0 100 5.2" {...ic} /> },
  { id: "rent", label: L("Rent", "租用"), short: L("Rent", "租用"), icon: <path d="M7 7h10v10H7zM10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4" {...ic} /> },
  { id: "gpus", label: L("My GPUs", "我的 GPU"), short: L("GPUs", "GPU"), icon: <path d="M4 5h16v6H4zM4 13h16v6H4zM7.5 8h.01M7.5 16h.01M11 8h6M11 16h6" {...ic} /> },
  { id: "ai", label: L("AI models", "AI 模型"), short: L("AI", "AI"), icon: <path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM18.5 15.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z" {...ic} /> },
  { id: "auto", label: L("Automation", "自动化"), short: L("Agent", "代理"), icon: <path d="M12 7.5V4.5M12 4.5h.01M6.5 7.5h11a2 2 0 012 2v7a2 2 0 01-2 2h-11a2 2 0 01-2-2v-7a2 2 0 012-2zM2.5 12v3M21.5 12v3M9.2 12.2v1.6M14.8 12.2v1.6M9.5 16h5" {...ic} /> },
  { id: "jobs", label: L("My jobs", "我的任务"), short: L("Jobs", "任务"), icon: <path d="M3 12h4l2.5-6 5 12 2.5-6h4" {...ic} /> },
  { id: "keys", label: L("API keys", "API 密钥"), short: L("Keys", "密钥"), icon: <path d="M8 11a4 4 0 100 8 4 4 0 000-8zM11 12.5L20 4M16.5 7.5l2.5 2.5" {...ic} /> },
  { id: "earn", label: L("Earn", "赚取收益"), short: L("Earn", "收益"), icon: <path d="M4 17l5-5 4 3 7-8M15 7h5v5" {...ic} /> },
  { id: "later", label: L("Pay later", "先用后付"), short: L("Later", "后付"), icon: <path d="M12 3a9 9 0 100 18 9 9 0 000-18zM12 7.5V12l3 2" /> },
  { id: "refer", label: L("Refer", "邀请"), short: L("Refer", "邀请"), icon: <path d="M9 11a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM3 20c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5M18 8v6M15 11h6" {...ic} /> },
  { id: "tasks", label: L("Tasks", "奖励任务"), short: L("Tasks", "奖励"), icon: <path d="M4 9h16v11H4zM3 5.5h18V9H3zM12 5.5V20M12 5.5c-1.2-2.6-4.6-2.9-4.6-.9 0 1 1.6.9 4.6.9zm0 0c1.2-2.6 4.6-2.9 4.6-.9 0 1-1.6.9-4.6.9z" {...ic} /> },
];

type Bal = { usdg: bigint; cc: bigint; eth: bigint };
type Alert = { id: number | string; kind: string; message: string; read: boolean };

// CC is fixed at $0.01, so every CC amount can be shown with its dollar value.
const num = (v: number | string, max = 2) => Number(v).toLocaleString(undefined, { maximumFractionDigits: max });
const usd = (cc: number | string) => `$${(Number(cc) * BRAND.usdPerCredit).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const hoursLabel = (t: Translate, h: number) =>
  h >= 48 ? t(`${num(h / 24, 1)} days`, `${num(h / 24, 1)} 天`) : h >= 1 ? t(`${num(h, 1)} h`, `${num(h, 1)} 小时`) : t(`${Math.floor(h * 60)} min`, `${Math.floor(h * 60)} 分钟`);
/** Chain names come from the backend in English; the network word is shown in the page language. */
const chainName = (t: Translate, name: string) => t(name, name.replace(/\s*\btestnet\b/i, " 测试网").replace(/\s*\bmainnet\b/i, " 主网"));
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
  const [cfgErr, setCfgErr] = useState(false);

  useEffect(() => {
    api<AppConfig>("/v1/config")
      .then(setCfg)
      .catch(() => setCfgErr(true));
  }, []);

  if (!cfg) return <AppBody cfgErr={cfgErr} />;
  return <PrivyWallet cfg={cfg}>{(w) => <AppBody cfg={cfg} w={w} />}</PrivyWallet>;
}

function AppBody({ cfg, cfgErr, w }: { cfg?: AppConfig; cfgErr?: boolean; w?: WalletCtl }) {
  const t = useT();
  const locale = useLocale();
  const lp = useLocalePath();
  const s = w?.s;
  const connecting = !!w?.connecting;
  const err = w?.err;
  const doConnect = () => w?.connect();
  const [tab, setTab] = useState<Tab>("credits");
  // AI models, agent automation and tasks show only where the backend has them on.
  const tabs = TABS.filter((x) => (x.id !== "ai" || cfg?.aiModels) && (x.id !== "auto" || cfg?.automations) && (x.id !== "tasks" || cfg?.tasks) && (x.id !== "later" || cfg?.payLater) && (x.id !== "refer" || cfg?.referrals));
  // A visitor who arrived on someone's referral link keeps it until they sign in; then the backend is told once.
  useEffect(() => rememberReferral(), []);
  const signedIn = s?.address;
  useEffect(() => {
    if (signedIn && cfg?.referrals) void sendReferral(signedIn);
  }, [signedIn, cfg?.referrals]);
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

  const pick = (id: Tab) => {
    setTab(id);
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
        <Link href={lp("/")} className="flex shrink-0 items-center gap-2.5" aria-label={t(`${BRAND.name} home`, `${BRAND.name} 首页`)}>
          <LogoMark className="h-[19px] w-auto text-fg" />
          <span className="font-display text-[19px] font-semibold tracking-[-0.04em]">{BRAND.name}</span>
          {cfg && (
            <span className={clsx("ml-1", s && "max-md:hidden")}>
              <Badge tone="info">{chainName(t, cfg.chain.name)}</Badge>
            </span>
          )}
        </Link>
        {s ? (
          <div className="flex min-w-0 items-center gap-2 max-md:gap-1.5">
            <Link href={lp("/docs")} className="px-3 text-[14px] tracking-[-0.03em] text-muted transition-colors hover:text-fg max-md:hidden">
              {t("Docs", "文档")}
            </Link>
            <LangSwitch className={langCls} />
            <span className="flex h-10 min-w-0 items-center gap-2 rounded-[10px] bg-white/[0.06] px-3 font-mono text-[12px] text-muted max-md:h-11 max-md:px-3.5">
              <span className="size-1.5 shrink-0 rounded-full bg-mint md:hidden" />
              <span className="truncate">{short(s.address)}</span>
            </span>
            <Btn variant="glass" onClick={disconnect} className="max-md:hidden">
              {t("Disconnect", "断开连接")}
            </Btn>
            <button
              onClick={() => {
                haptic();
                disconnect();
              }}
              aria-label={t("Disconnect wallet", "断开钱包连接")}
              className="grid size-11 shrink-0 place-items-center rounded-[10px] bg-white/[0.06] text-muted active:text-fg md:hidden"
            >
              <svg viewBox="0 0 24 24" fill="none" className="size-[18px]" aria-hidden>
                <path d="M15 4h3a2 2 0 012 2v12a2 2 0 01-2 2h-3M10 16l4-4-4-4M14 12H4" {...ic} />
              </svg>
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-2">
            <LangSwitch className={langCls} />
            <Btn onClick={doConnect} busy={connecting} disabled={!w} className="max-md:hidden">
              {t("Connect wallet", "连接钱包")}
            </Btn>
          </div>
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
      {cfgErr && <div className="mt-6"><Notice kind="error">{t("Can't reach the Unitary API right now. Try again in a minute.", "暂时无法连接 Unitary API，请一分钟后再试。")}</Notice></div>}
      {err && <div className="mt-6"><Notice kind="error">{err}</Notice></div>}
      <CliLogin wallet={s?.address} onConnect={doConnect} connecting={connecting} />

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
              label={t("Credits", "积分")}
              value={bal ? fmt(bal.cc, 18) : "…"}
              unit={BRAND.credit}
              accent="cyan"
              sub={
                cc !== undefined && (
                  <>
                    ≈ {usd(cc)}
                    {ref && spendable
                      ? t(` · about ${hoursLabel(t, spendable / Number(ref.ccPerHour))} of ${ref.gpu}`, ` · 约可租用 ${ref.gpu} ${hoursLabel(t, spendable / Number(ref.ccPerHour))}`)
                      : ""}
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
                  {t("Send", "发送")}
                </button>
              }
            />
            <Stat
              label={t("Bonus credits", "奖励积分")}
              value={bonus !== undefined ? num(bonus) : "…"}
              unit={BRAND.credit}
              accent="violet"
              sub={bonus !== undefined && t(<>≈ {usd(bonus)} · compute only, used first, can&apos;t be sent</>, <>≈ {usd(bonus)} · 仅限算力，优先使用，不可发送</>)}
            />
            <Stat label="USDG" value={bal ? fmt(bal.usdg, 6) : "…"} />
            <Stat label={t("Gas (ETH)", "Gas 费（ETH）")} value={bal ? fmt(bal.eth, 18, 4) : "…"} />
          </div>

          {alerts.length > 0 && (
            <ul className="mt-4 space-y-2" aria-label={t("Alerts", "提醒")}>
              {alerts.map((al) => (
                <li key={al.id} role="status" className="flex items-start justify-between gap-3 rounded-[14px] border border-amber-300/25 bg-amber-300/[0.06] px-4 py-3 text-[13px] text-amber-100">
                  <span>{serverText(al.message, locale)}</span>
                  <button className="shrink-0 text-amber-200/70 hover:text-amber-100" onClick={() => setAlerts((cur) => cur.filter((c) => c.id !== al.id))}>
                    {t("Dismiss", "关闭")}
                  </button>
                </li>
              ))}
            </ul>
          )}

          <nav className="mt-6 hidden w-fit max-w-full gap-1 overflow-x-auto rounded-[14px] bg-white/[0.04] p-1 shadow-[inset_0_0_0_1px_rgba(255,255,255,0.06)] md:flex" aria-label={t("App sections", "应用导航")}>
            {tabs.map((tb) => (
              <button
                key={tb.id}
                onClick={() => pick(tb.id)}
                className={clsx("relative h-9 shrink-0 rounded-[10px] px-4 text-[14px] tracking-[-0.02em] transition-colors duration-300", tab === tb.id ? "text-fg" : "text-muted hover:text-fg")}
              >
                {tab === tb.id && <motion.span layoutId="tab" className="absolute inset-0 rounded-[10px] bg-white/[0.1] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]" transition={{ type: "spring", stiffness: 320, damping: 30, mass: 0.8 }} />}
                <span className="relative">{t(tb.label)}</span>
              </button>
            ))}
          </nav>

          <AnimatePresence mode="wait">
            <motion.div key={tab} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.18 }} className="mt-4 md:mt-6">
              {tab === "credits" && <CreditsTab s={s} bal={bal} onChange={refresh} focusSend={sendFocus} onSendFocused={() => setSendFocus(false)} />}
              {tab === "rent" && <RentTab s={s} listings={listings} spendable={spendable} onRented={() => { void refresh(); setTab("gpus"); }} onPayLater={() => pick("later")} />}
              {tab === "gpus" && <MyGpusTab s={s} onChange={refresh} onRent={() => pick("rent")} />}
              {tab === "ai" && <AiModelsTab s={s} onChange={refresh} />}
              {tab === "auto" && <AutomationsTab s={s} onChange={refresh} onGoAi={() => pick("ai")} onGoGpus={() => pick("gpus")} />}
              {tab === "jobs" && <JobsTab s={s} onChange={refresh} />}
              {tab === "keys" && <KeysTab s={s} onChange={refresh} onOpenAi={cfg?.aiModels ? () => pick("ai") : undefined} />}
              {tab === "earn" && <EarnTab s={s} onChange={refresh} />}
              {tab === "refer" && <ReferTab s={s} />}
              {tab === "later" && <PayLaterTab s={s} onChange={refresh} onRent={() => pick("rent")} />}
              {tab === "tasks" && <TasksTab s={s} onChange={refresh} onGo={(to) => pick((to === "ai" && !cfg?.aiModels) || (to === "auto" && !cfg?.automations) ? "credits" : to)} />}
            </motion.div>
          </AnimatePresence>

          {/* Phones: tabs live in a bottom bar, within thumb reach */}
          <div className="pointer-events-none fixed inset-x-0 bottom-0 z-40 md:hidden">
            <div aria-hidden className="absolute inset-x-0 bottom-0 h-32 bg-gradient-to-t from-ink via-ink/80 to-transparent" />
            <nav
              aria-label={t("App sections", "应用导航")}
              className={clsx("glass glass-strong pointer-events-auto relative mb-[max(12px,env(safe-area-inset-bottom))] grid rounded-[22px]", tabs.length > 7 ? "mx-2 gap-0 p-1" : "mx-3 gap-1 p-1.5")}
              style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}
            >
              {tabs.map((tb) => {
                const on = tab === tb.id;
                return (
                  <button
                    key={tb.id}
                    onClick={() => {
                      haptic(6);
                      pick(tb.id);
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
                      {tb.icon}
                    </svg>
                    <span className={clsx("relative font-medium", tabs.length > 7 ? "text-[10px] tracking-[-0.02em]" : "text-[10.5px]")}>{t(tb.short)}</span>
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
  const t = useT();
  const dollars = bal ? Number(bal.cc / 10n ** 16n) / 10_000 : 0;
  const money = `$${dollars.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const cells: Array<[string, string]> = [
    [t("Bonus", "奖励"), me ? Number(me.bonusAvailable).toLocaleString() : "…"],
    ["USDG", bal ? fmt(bal.usdg, 6) : "…"],
    [t("Gas · ETH", "Gas 费 · ETH"), bal ? fmt(bal.eth, 18, 4) : "…"],
  ];
  return (
    <section aria-label={t("Balances", "余额")} className="glass lp-glow relative mt-4 overflow-hidden rounded-[24px] p-5 md:hidden">
      <div className="relative">
        <div className="flex items-center justify-between gap-3">
          <span className="text-[13px] text-muted">{t(`${BRAND.creditLong.en}s`, BRAND.creditLong.zh)}</span>
          <span className="flex min-w-0 items-center gap-1.5 font-mono text-[11px] text-muted">
            <span className="pulse-dot size-1.5 shrink-0 rounded-full bg-mint" />
            <span className="truncate">{chainName(t, s.cfg.chain.name)}</span>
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
            {bal ? t(`≈ ${money} of compute`, `≈ ${money} 的算力`) : t("Reading your wallet…", "正在读取钱包…")}
          </span>
          <button
            onClick={() => {
              haptic(6);
              onSend();
            }}
            className="h-9 shrink-0 rounded-[10px] bg-white/[0.1] px-4 text-[13px] font-medium text-fg shadow-[inset_0_0_0_1px_rgba(255,255,255,0.1)] active:bg-white/[0.16]"
          >
            {t("Send", "发送")}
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

// The language link in the header: same quiet look as "Docs", sized as a touch target on phones.
const langCls = "flex h-10 shrink-0 items-center rounded-[10px] px-2.5 text-[13px] tracking-[-0.02em] text-muted transition-colors hover:text-fg max-md:h-11 max-md:px-2";

const noop = () => () => undefined;

const STARTS: Array<[Loc, Loc]> = [
  [L("Buy credits", "购买积分"), L("USDG, ETH or stock tokens", "USDG、ETH 或股票代币")],
  [L("Rent a GPU", "租用 GPU"), L("Billed by the minute, refunds on stop", "按分钟计费，停止即退还")],
  [L("Earn", "赚取收益"), L("List your own GPU and get paid", "挂出你的 GPU 赚取收益")],
];

function Hero({ onConnect, busy, ready }: { onConnect: () => void; busy: boolean; ready: boolean }) {
  const t = useT();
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
        <span className="rounded-full bg-fg px-2 py-0.5 text-[12px] font-medium text-ink">{t("Live", "已上线")}</span>
        {t("On Robinhood Chain", "基于 Robinhood Chain")}
      </motion.span>
      <motion.h1 {...rise(1)} className="mt-6 font-display text-[42px] leading-[1.02] font-medium tracking-[-0.05em] text-balance sm:text-[60px]">
        {t("Your compute, ", "你的算力，")}<span className="block text-dim">{t("one credit", "一种积分")}</span>
      </motion.h1>
      <motion.p {...rise(2)} className="mt-5 max-w-[460px] text-[15.5px] leading-[1.55] text-pretty text-muted">
        {t("Connect a wallet to buy credits, rent GPUs, host agents and earn from your own GPU.", "连接钱包，即可购买积分、租用 GPU、托管智能体，还能用自己的 GPU 赚取收益。")}
      </motion.p>
      <motion.div {...rise(3)} className="mt-8 flex w-full justify-center">
        {noWallet && (
          <a
            href={`https://metamask.app.link/dapp/${window.location.host}${window.location.pathname}`}
            onClick={() => haptic()}
            className="inline-flex h-[52px] w-full max-w-[320px] items-center justify-center rounded-[10px] bg-fg px-7 text-[15px] font-medium tracking-[-0.02em] text-ink shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_1px_2px_rgba(0,0,0,0.5),0_8px_24px_-12px_rgba(125,162,255,0.55)] md:hidden"
          >
            {t("Open in MetaMask", "在 MetaMask 中打开")}
          </a>
        )}
        <Btn onClick={onConnect} busy={busy} disabled={!ready} className={clsx("h-12 px-8 text-[15px] max-md:h-[52px] max-md:w-full max-md:max-w-[320px]", noWallet && "max-md:hidden")}>
          {t("Connect wallet", "连接钱包")}
        </Btn>
      </motion.div>
      <motion.p {...rise(4)} className="mt-4 max-w-[380px] text-[12.5px] leading-relaxed text-dim">
        {noWallet && <span className="md:hidden">{t(`Phones need a wallet app: this reopens ${BRAND.name} inside MetaMask's browser. `, `手机需要钱包应用：点击后会在 MetaMask 的内置浏览器中重新打开 ${BRAND.name}。`)}</span>}
        {t("One free signature. No gas, no email.", "只需一次免费签名，无需 Gas 费，无需邮箱。")}
      </motion.p>
      <motion.ul {...rise(5)} className="mt-12 grid w-full grid-cols-3 border-t border-white/[0.07] pt-6 sm:mt-14">
        {STARTS.map(([a, b], i) => (
          <li key={a.en} className={clsx("px-2 sm:px-4", i > 0 && "border-l border-white/[0.07]")}>
            <span className="block font-mono text-[11px] tracking-[0.04em] text-lp-sky">0{i + 1}</span>
            <span className="mt-1.5 block text-[13.5px] font-medium tracking-[-0.02em] sm:text-[14.5px]">{t(a)}</span>
            <span className="mt-1 block text-[12.5px] leading-[1.45] text-dim max-sm:hidden">{t(b)}</span>
          </li>
        ))}
      </motion.ul>
      <motion.p {...rise(6)} className="mt-8 max-w-[440px] text-[12.5px] leading-relaxed text-dim">
        {t(`Did someone send you ${BRAND.credit}? Connect the wallet that received it and it is ready to spend.`, `有人给你发送了 ${BRAND.credit}？连接收款的那个钱包，即可直接使用。`)}
      </motion.p>
    </div>
  );
}

function TxLink({ cfg, hash, children }: { cfg: AppConfig; hash?: string | null; children?: React.ReactNode }) {
  const t = useT();
  const url = txUrl(cfg, hash);
  return url ? (
    <a href={url} target="_blank" rel="noreferrer" className="underline decoration-dotted underline-offset-4">
      {children ?? t("View transaction", "查看交易")}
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
  const t = useT();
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
      if (!isAddress(to)) throw new Error(t("That isn't a valid wallet address.", "这不是有效的钱包地址。"));
      if (to.toLowerCase() === s.address.toLowerCase()) throw new Error(t("That's the wallet you're connected with.", "这是你当前连接的钱包。"));
      if (!amtOk) throw new Error(t("Enter an amount.", "请输入数量。"));
      const v = parseUnits(amt, 18);
      if (bal && v > bal.cc) throw new Error(t(`You only have ${fmt(bal.cc, 18)} ${BRAND.credit} to send. Bonus credits can't be sent.`, `你只有 ${fmt(bal.cc, 18)} ${BRAND.credit} 可以发送。奖励积分无法发送。`));
      const r = await send(s, c.ComputeCredit, ABI.erc20, "transfer", [to as Address, v]);
      await onChange();
      setAmt("");
      return (
        <>
          {t(
            `Sent ${num(amt, 6)} ${BRAND.credit} (≈ ${usd(amt)}) to ${short(to)}. They can connect that wallet on ${BRAND.name} and rent with it right away.`,
            `已向 ${short(to)} 发送 ${num(amt, 6)} ${BRAND.credit}（≈ ${usd(amt)}）。对方在 ${BRAND.name} 连接该钱包后即可立即租用。`,
          )}{" "}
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
          title={t(`Send ${BRAND.credit}`, `发送 ${BRAND.credit}`)}
          sub={t(
            `${BRAND.credit} works in whatever wallet holds it. Send it to a teammate, a friend or an AI agent: they connect that wallet and can rent with it right away.`,
            `${BRAND.credit} 在哪个钱包里，就能用哪个钱包消费。把它发送给队友、朋友或 AI 智能体：对方连接该钱包后即可立即租用。`,
          )}
        >
          <div className="space-y-4">
            <Field label={t("To wallet", "收款钱包")}>
              <input ref={toRef} className={clsx(inputCls, "font-mono text-[13px]")} placeholder="0x…" value={to} onChange={(e) => setTo(e.target.value.trim())} />
            </Field>
            <Field
              label={t(`Amount (${BRAND.credit})`, `数量（${BRAND.credit}）`)}
              hint={
                <>
                  {amtOk && <>≈ {usd(amt)} · </>}
                  {bal ? t(`Balance: ${fmt(bal.cc, 18)} ${BRAND.credit}`, `余额：${fmt(bal.cc, 18)} ${BRAND.credit}`) : ""}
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
                  {t("MAX", "最大")}
                </button>
              </div>
            </Field>
            <Btn onClick={transfer} busy={a.busy === "send"} className="w-full">
              {t(`Send ${BRAND.credit}`, `发送 ${BRAND.credit}`)}
            </Btn>
            <ol className="space-y-1 text-[12px] leading-relaxed text-dim">
              <li>{t(`1. You send ${BRAND.credit} to their wallet address.`, `1. 你把 ${BRAND.credit} 发送到对方的钱包地址。`)}</li>
              <li>{t(`2. They open ${BRAND.name}, connect that wallet and sign in: one free signature, no email, no account.`, `2. 对方打开 ${BRAND.name}，连接该钱包并登录：只需一次免费签名，无需邮箱，无需注册账号。`)}</li>
              <li>{t(`3. They see the ${BRAND.credit} and can rent GPUs, run models or host agents with it.`, `3. 对方就能看到这些 ${BRAND.credit}，并用来租用 GPU、运行模型或托管智能体。`)}</li>
            </ol>
            <p className="text-[12px] text-dim">{t("Bonus credits are not sent. They stay in this wallet and are used first when you rent.", "奖励积分不会被发送。它们留在这个钱包里，租用时优先使用。")}</p>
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
  const t = useT();
  return (
    <Panel
      className={className}
      title={t(`What ${BRAND.credit} pays for`, `${BRAND.credit} 能用来做什么`)}
      sub={t(`One balance for everything compute and AI on ${BRAND.name}. 1 ${BRAND.credit} = $0.01, fixed.`, `一个余额，支付 ${BRAND.name} 上的所有算力和 AI 服务。1 ${BRAND.credit} = 0.01 美元，价格固定。`)}
    >
      <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {CC_USES.map((u) => (
          <li key={u.use.en} className="rounded-[14px] border border-transparent bg-white/[0.04] p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[14px] font-medium">{t(u.use)}</span>
              <Badge tone={u.live ? "ok" : "dim"}>{u.live ? t("Live", "已上线") : t("Planned", "计划中")}</Badge>
            </div>
            <p className="mt-1.5 text-[13px] leading-relaxed text-muted">{t(u.how)}</p>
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
const GPU_SORTS: Record<GpuSort, { label: Loc; cmp?: (x: Listing, y: Listing) => number }> = {
  default: { label: L("Sort: Default", "排序：默认") },
  priceAsc: { label: L("Price: low to high", "价格：从低到高"), cmp: (x, y) => byPrice(x, y) || byName(x, y) },
  priceDesc: { label: L("Price: high to low", "价格：从高到低"), cmp: (x, y) => byPrice(y, x) || byName(x, y) },
  name: { label: L("Name: A to Z", "名称：A 到 Z"), cmp: (x, y) => byName(x, y) || byPrice(x, y) },
  power: { label: L("Power: most memory", "性能：显存最大"), cmp: (x, y) => (y.vramGb ?? 0) - (x.vramGb ?? 0) || byPrice(y, x) || byName(x, y) },
};
const GPU_SORT_KEYS = Object.keys(GPU_SORTS) as GpuSort[];
const GPU_SOURCES = [
  ["all", L("All", "全部")],
  ["provider", L("Datacenter", "数据中心")],
  ["community", L("Community", "社区")],
] as const;

function RentTab({ s, listings, spendable, onRented, onPayLater }: { s: Session; listings?: Listing[]; spendable?: number; onRented: () => void; onPayLater: () => void }) {
  const t = useT();
  const sortOptions = GPU_SORT_KEYS.map((value) => ({ value, label: t(GPU_SORTS[value].label) }));
  const [sel, setSel] = useState<Listing>();
  const [kind, setKind] = useState<"gpu" | "agent">("gpu");
  const [hours, setHours] = useState("1");
  const [image, setImage] = useState("");
  const [ssh, setSsh] = useState("");
  const [keyId, setKeyId] = useState("");
  const [autoRenew, setAutoRenew] = useState(false);
  // Pay later: rent against a UNTR deposit, with no credits. `later` holds how many credits the deposit backs now.
  const [payLater, setPayLater] = useState(false);
  const [later, setLater] = useState<{ credits: number; staked: number }>();
  const canPayLater = !!s.cfg.payLater && !!s.cfg.contracts.PayLater;
  useEffect(() => {
    if (!canPayLater) return;
    api<{ availableCredits: string; stakedUntr: string }>("/v1/paylater")
      .then((d) => setLater({ credits: Number(d.availableCredits), staked: Number(d.stakedUntr) }))
      .catch(() => setLater(undefined));
  }, [canPayLater, s.address]);
  const [keys, setKeys] = useState<Array<{ id: string; provider: string; last4: string; status: string }>>([]);
  const [quote, setQuote] = useState<{ cost: string; fromBonus: string; fromCredits: string; costWei: string }>();
  const [filter, setFilter] = useState<"all" | "provider" | "community">("all");
  const [sort, setSort] = useState<GpuSort>("default");
  const [guideOpen, setGuideOpen] = useState(false);
  const [templates, setTemplates] = useState<RentTemplate[]>([]);
  const [tplId, setTplId] = useState<TemplateChoice>("");
  const [model, setModel] = useState("");
  const [customModel, setCustomModel] = useState("");
  const [hfToken, setHfToken] = useState("");
  const a = useAction();
  const configRef = useRef<HTMLDivElement>(null);
  const configSeen = useInView(configRef, { margin: "0px 0px -35% 0px" });

  useEffect(() => {
    api<typeof keys>("/v1/keys").then((k) => setKeys(k.filter((x) => x.status === "valid"))).catch(() => undefined);
    // An older backend has no templates: the tab then simply shows the plain machine.
    api<RentTemplate[]>("/v1/templates").then(setTemplates).catch(() => undefined);
  }, []);

  const tpl = templates.find((x) => x.id === tplId);
  const llmModel = tpl?.id === "llm" ? model || tpl.models?.[0]?.id || CUSTOM_MODEL : "";
  const pickTemplate = (id: TemplateChoice) => {
    setTplId(id);
    if (id) setKind("gpu");
  };
  // A GPU picked earlier may be too small for the template or model chosen now.
  const selBlocked = sel ? whyNot(tpl, sel, llmModel, t) : undefined;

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
      if (!sel) throw new Error(t("Pick a GPU first.", "请先选择一台 GPU。"));
      if (minutes > 43_200) throw new Error(t("Max 30 days per lock. Turn on auto-renew for longer.", "单次最多锁定 30 天。需要更久请开启自动续费。"));
      if (selBlocked) throw new Error(t(`${sel.gpu} cannot run this: ${selBlocked}. Pick another GPU.`, `${sel.gpu} 无法运行：${selBlocked}。请换一台 GPU。`));
      const llm = tpl?.id === "llm";
      if (llm && llmModel === CUSTOM_MODEL && !/^[\w.-]+\/[\w.-]+$/.test(customModel)) {
        throw new Error(t("Enter the Hugging Face model as owner/name, for example Qwen/Qwen2.5-7B-Instruct.", "请按「所有者/名称」的格式填写 Hugging Face 模型，例如 Qwen/Qwen2.5-7B-Instruct。"));
      }
      const spec = await api<{ specRef: Hex; escrow: Address }>("/v1/specs", {
        body: tpl
          ? {
              kind: "gpu",
              listingId: sel.listingId,
              template: tpl.id,
              templateParams: llm ? { model: llmModel === CUSTOM_MODEL ? customModel : llmModel, hfToken: hfToken || undefined } : undefined,
              sshPublicKey: tpl.ssh ? ssh || undefined : undefined,
              autoRenew,
            }
          : {
              kind,
              listingId: sel.listingId,
              image: image || undefined,
              sshPublicKey: ssh || undefined,
              byokKeyId: keyId || undefined,
              autoRenew,
            },
      });
      const q = await api<{ costWei: string }>("/v1/quote", { body: { listingId: sel.listingId, minutes } });
      if (payLater) {
        // No credits move: PayLater opens the job against the UNTR deposit, inside a limit the backend signs.
        const credits = Number((BigInt(q.costWei) + 10n ** 18n - 1n) / 10n ** 18n);
        const line = await api<{ args: [string, string, Hex] }>("/v1/paylater/line", { body: { credits } });
        const r = await send(s, s.cfg.contracts.PayLater, PAY_LATER_ABI, "rent", [sel.listingId, BigInt(minutes), spec.specRef, BigInt(line.args[0]), BigInt(line.args[1]), line.args[2]]);
        const jobId = jobIdFrom(r.logs);
        onRented();
        return t(<>Job #{jobId} opened on pay later. You pay only for the minutes it runs.</>, <>任务 #{jobId} 已通过先用后付创建，只需为实际使用的分钟付费。</>);
      }
      // Approve enough for this job plus auto-renew top-ups.
      const need = BigInt(q.costWei) * (autoRenew ? 4n : 1n);
      await ensureAllowance(s, s.cfg.contracts.ComputeCredit, spec.escrow, need);
      const r = await send(s, spec.escrow, ABI.escrow, "openJob", [sel.listingId, BigInt(minutes), spec.specRef]);
      const jobId = jobIdFrom(r.logs);
      onRented();
      return t(<>Job #{jobId} opened. Your machine is starting.</>, <>任务 #{jobId} 已创建，你的机器正在启动。</>);
    });

  return (
    <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr] [&>*]:min-w-0">
      {templates.length > 0 && (
        <Panel
          className="lg:col-span-2"
          title={t("What do you want to run?", "你想运行什么？")}
          sub={t("Start from a ready-made setup, or take a blank machine and set it up yourself.", "从现成的环境一键开始，或者选一台空白机器自行配置。")}
        >
          <TemplatePicker templates={templates} value={tplId} onChange={pickTemplate} />
        </Panel>
      )}
      <Panel
        title={t("Choose a GPU", "选择 GPU")}
        sub={t("Live prices. Datacenter GPUs come from our providers; community GPUs are verified machines run by other users.", "实时价格。数据中心 GPU 来自我们的云服务商；社区 GPU 是其他用户运行的已验证机器。")}
        right={
          <div className="flex shrink-0 items-center gap-2 max-md:hidden">
            <Select compact ariaLabel={t("Sort GPUs", "GPU 排序")} value={sort} onChange={(v) => setSort(v as GpuSort)} options={sortOptions} />
            <Select
              compact
              ariaLabel={t("GPU source", "GPU 来源")}
              value={filter}
              onChange={(v) => setFilter(v as typeof filter)}
              options={GPU_SOURCES.map(([value, label]) => ({ value, label: t(label) }))}
            />
          </div>
        }
      >
        {/* Phones: thumb-sized filter chips instead of a dropdown */}
        <div role="tablist" aria-label={t("GPU source", "GPU 来源")} className="mb-3 grid grid-cols-3 gap-1 rounded-[12px] bg-black/30 p-1 shadow-[inset_0_0_0_1px_rgba(255,255,255,0.06)] md:hidden">
          {GPU_SOURCES.map(([v, label]) => (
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
              <span className="relative">{t(label)}</span>
            </button>
          ))}
        </div>
        <div className="mb-3 md:hidden">
          <Select ariaLabel={t("Sort GPUs", "GPU 排序")} value={sort} onChange={(v) => setSort(v as GpuSort)} options={sortOptions} />
        </div>
        {!listings ? (
          <Skeleton rows={4} label={t("Loading prices", "正在加载价格")} />
        ) : shown.length === 0 ? (
          <p className="text-[14px] text-muted">{t("No GPUs available right now.", "目前没有可用的 GPU。")}</p>
        ) : (
          <ul className="grid gap-2 sm:grid-cols-2">
            {shown.map((l) => {
              const blocked = whyNot(tpl, l, llmModel, t);
              return (
              <li key={l.listingId}>
                <button
                  disabled={!l.available || !!blocked}
                  onClick={() => setSel(l)}
                  className={clsx(
                    "w-full rounded-[14px] border p-4 text-left transition disabled:opacity-40",
                    sel?.listingId === l.listingId ? "border-cyan/50 bg-lp-blue/[0.14]" : "border-transparent bg-white/[0.04] hover:bg-white/[0.05]",
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-[15px] font-medium">{l.gpu}</span>
                    <Badge tone={l.source === "community" ? "info" : "dim"}>{l.source === "community" ? t("Community", "社区") : "Unitary"}</Badge>
                  </div>
                  <div className="mt-2 flex items-baseline justify-between gap-2 text-[13px] text-muted">
                    <span className="truncate">
                      {l.vramGb ? `${l.vramGb} GB` : ""} {l.region && `· ${l.region === "global" ? t("global", "全球") : l.region}`}
                    </span>
                    <span className="shrink-0 text-fg tabular-nums">
                      {perMin(l)} {BRAND.credit}/{t("min", "分钟")}
                    </span>
                  </div>
                  <div className="mt-1 flex items-baseline justify-between gap-2 text-[12px] text-dim tabular-nums">
                    <span>{spendable && l.available ? t(`Balance buys ${hoursLabel(t, spendable / Number(l.ccPerHour))}`, `余额可租用 ${hoursLabel(t, spendable / Number(l.ccPerHour))}`) : ""}</span>
                    <span className="shrink-0">
                      {num(l.ccPerHour)} {BRAND.credit}/{t("h", "小时")} · ≈ {usd(l.ccPerHour)}/{t("h", "小时")}
                    </span>
                  </div>
                  {!l.available ? (
                    <div className="mt-1 text-[12px] text-amber-200">{t("Sold out right now", "暂时售罄")}</div>
                  ) : (
                    blocked && <div className="mt-1 text-[12px] text-amber-200">{tpl ? `${templateName(tpl.id, t)}: ${blocked}` : blocked}</div>
                  )}
                </button>
              </li>
              );
            })}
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
                {Number(sel.ccPerHour).toLocaleString()} {BRAND.credit}/{t("h", "小时")}
              </span>
            </span>
            <Btn onClick={() => configRef.current && scrollToTarget(configRef.current, -12)} className="shrink-0">
              {t("Set up", "去配置")}
            </Btn>
          </motion.div>
        )}
      </AnimatePresence>

      <div ref={configRef}>
      <Panel
        title={t("Configure", "配置")}
        sub={
          sel
            ? t(
                `${sel.gpu} · ${perMin(sel)} ${BRAND.credit}/min (${num(sel.ccPerHour)} ${BRAND.credit}/h, ≈ ${usd(sel.ccPerHour)}/h)`,
                `${sel.gpu} · ${perMin(sel)} ${BRAND.credit}/分钟（${num(sel.ccPerHour)} ${BRAND.credit}/小时，≈ ${usd(sel.ccPerHour)}/小时）`,
              )
            : t("Pick a GPU from the list.", "请从列表中选择一台 GPU。")
        }
      >
        <div className="space-y-4">
          {tpl && (
            <div className="flex items-center justify-between gap-3 rounded-[14px] border border-cyan/30 bg-lp-blue/[0.1] px-4 py-3 text-[14px]">
              <span className="min-w-0 truncate text-fg">{templateName(tpl.id, t)}</span>
              <button className="shrink-0 text-[13px] text-cyan" onClick={() => pickTemplate("")}>
                {t("Use a blank machine", "改用空白机器")}
              </button>
            </div>
          )}
          {tpl?.id === "llm" && <LlmOptions tpl={tpl} model={llmModel} onModel={setModel} custom={customModel} onCustom={setCustomModel} hfToken={hfToken} onHfToken={setHfToken} />}
          {!tpl && (
          <div className="grid grid-cols-2 gap-2">
            {(["gpu", "agent"] as const).map((k) => (
              <button
                key={k}
                onClick={() => setKind(k)}
                className={clsx("rounded-[14px] border px-3 py-2.5 text-[14px] max-md:py-3", kind === k ? "border-cyan/50 bg-lp-blue/[0.14] text-fg" : "border-line text-muted")}
              >
                {k === "gpu" ? t("GPU machine", "GPU 机器") : t("AI agent 24/7", "AI 智能体 7×24")}
              </button>
            ))}
          </div>
          )}
          <Field
            label={t("Hours", "时长（小时）")}
            hint={t(`Credits for ${minutes.toLocaleString()} minutes are locked now. Unused minutes are refunded when you stop.`, `现在会锁定 ${minutes.toLocaleString()} 分钟所需的积分。停止后，未使用的分钟数会退还。`)}
          >
            <input className={inputCls} inputMode="decimal" value={hours} onChange={(e) => setHours(e.target.value.trim())} />
          </Field>
          {!tpl && (
          <Field
            label={t("Container image (optional)", "容器镜像（可选）")}
            hint={t(
              "Leave empty for the default image (PyTorch + Jupyter, or the agent runtime). To run your own open LLM (DeepSeek, Llama, Qwen, Mistral), use a model server image.",
              "留空则使用默认镜像（PyTorch + Jupyter，或智能体运行环境）。想运行自己的开源大模型（DeepSeek、Llama、Qwen、Mistral），请使用模型服务镜像。",
            )}
          >
            <input className={clsx(inputCls, "font-mono text-[13px]")} placeholder={t("e.g. vllm/vllm-openai:latest", "例如 vllm/vllm-openai:latest")} value={image} onChange={(e) => setImage(e.target.value.trim())} />
          </Field>
          )}
          {(tpl ? tpl.ssh : kind === "gpu") && (
            <Field label={t("SSH public key (optional)", "SSH 公钥（可选）")}>
              <input className={clsx(inputCls, "font-mono text-[12px]")} placeholder="ssh-ed25519 AAAA…" value={ssh} onChange={(e) => setSsh(e.target.value)} />
            </Field>
          )}
          {!tpl && (
          <Field
            label={t("Use my LLM key", "使用我的 LLM 密钥")}
            hint={
              keys.length
                ? t("Injected into your container only. We never see your prompts.", "只会注入你自己的容器，我们不会看到你的提示词。")
                : t("Add one in API keys to use your own LLM account.", "在「API 密钥」页添加后，即可使用你自己的 LLM 账户。")
            }
          >
            <Select value={keyId} onChange={setKeyId} options={[{ value: "", label: t("None", "不使用") }, ...keys.map((k) => ({ value: k.id, label: `${k.provider} ····${k.last4}` }))]} />
          </Field>
          )}
          <label className="flex items-center gap-3 text-[14px] text-muted">
            <input type="checkbox" checked={autoRenew} onChange={(e) => setAutoRenew(e.target.checked)} className="size-4 shrink-0 accent-[#2a5bf2] max-md:size-5" />
            {t("Auto-renew from my credits when time runs low", "时间快用完时，自动用我的积分续费")}
          </label>

          {canPayLater && (
            <div className="grid grid-cols-2 gap-1.5 rounded-[14px] bg-white/[0.03] p-1.5" role="radiogroup" aria-label={t("How to pay", "支付方式")}>
              {([false, true] as const).map((v) => (
                <button
                  key={String(v)}
                  type="button"
                  role="radio"
                  aria-checked={payLater === v}
                  onClick={() => setPayLater(v)}
                  className={clsx("h-10 rounded-[10px] px-3 text-[13.5px] transition-colors", payLater === v ? "bg-white/[0.14] text-fg" : "text-muted hover:text-fg")}
                >
                  {v ? t(`Pay later (${TOKEN.symbol} deposit)`, `先用后付（${TOKEN.symbol} 抵押）`) : t("Pay with credits", "用积分支付")}
                </button>
              ))}
            </div>
          )}
          {quote && payLater && (
            <div className="space-y-1.5 rounded-[14px] bg-white/[0.03] px-4 py-3 text-[14px]">
              <Row k={t("Reserved against your deposit", "从抵押额度中预留")} v={`${num(quote.cost)} ${BRAND.credit} · ≈ ${usd(quote.cost)}`} strong />
              <Row k={t("You pay now", "现在支付")} v={usd(0)} />
              <Row k={t("You pay later", "之后支付")} v={t("only the minutes used", "仅实际使用的分钟")} />
              {later && <Row k={t("Your deposit backs", "你的抵押可支持")} v={`${num(later.credits)} ${BRAND.credit}`} />}
            </div>
          )}
          {payLater && later && (!quote || Number(quote.cost) > later.credits) && (
            <Notice kind="info">
              {later.staked <= 0
                ? t(`Deposit ${TOKEN.symbol} first: it backs what you rent on pay later. `, `请先存入 ${TOKEN.symbol}：它为先用后付的租用提供担保。`)
                : t(`Your ${TOKEN.symbol} deposit does not back this much right now. Pick fewer hours, deposit more, or pay what you owe. `, `你的 ${TOKEN.symbol} 抵押目前不足以支持这次租用。请减少时长、增加抵押或先还款。`)}
              <button type="button" onClick={onPayLater} className="underline decoration-dotted underline-offset-4 hover:text-fg">{t("Open Pay later", "打开先用后付")}</button>
            </Notice>
          )}
          {quote && !payLater && (
            <div className="space-y-1.5 rounded-[14px] bg-white/[0.03] px-4 py-3 text-[14px]">
              <Row k={t("Total", "合计")} v={`${num(quote.cost)} ${BRAND.credit} · ≈ ${usd(quote.cost)}`} strong />
              <Row k={t("From bonus", "使用奖励积分")} v={`${num(quote.fromBonus)} ${BRAND.credit}`} />
              <Row k={t(`From ${BRAND.credit}`, `使用 ${BRAND.credit}`)} v={`${num(quote.fromCredits)} ${BRAND.credit}`} />
              {sel && spendable !== undefined && (
                <Row k={t("Your balance covers", "你的余额可租用")} v={t(`about ${hoursLabel(t, spendable / Number(sel.ccPerHour))}`, `约 ${hoursLabel(t, spendable / Number(sel.ccPerHour))}`)} />
              )}
            </div>
          )}
          {quote && !payLater && spendable !== undefined && Number(quote.cost) > spendable && (
            <Notice kind="info">
              {t(
                `You need ${num(Number(quote.cost) - spendable)} more ${BRAND.credit} for this. Buy some in Credits, have someone send it to this wallet, or pick fewer hours.`,
                `还差 ${num(Number(quote.cost) - spendable)} ${BRAND.credit}。可以在「积分」页购买，让别人发送到这个钱包，或者减少租用时长。`,
              )}
            </Notice>
          )}
          <TemplateNote id={tpl ? tpl.id : ""} />
          {sel && selBlocked && <Notice kind="info">{t(`${sel.gpu} cannot run this: ${selBlocked}. Pick another GPU from the list.`, `${sel.gpu} 无法运行：${selBlocked}。请从列表中换一台 GPU。`)}</Notice>}
          <Btn onClick={rent} busy={a.busy === "rent"} disabled={!sel || !!selBlocked || (!!quote && (payLater ? !later || Number(quote.cost) > later.credits : spendable !== undefined && Number(quote.cost) > spendable))} className="w-full">
            {payLater ? t("Rent now, pay later", "立即租用，稍后付款") : tpl ? t(`Start ${templateName(tpl.id, t)}`, `启动 ${templateName(tpl.id, t)}`) : t("Rent now", "立即租用")}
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

/** Job status ids come from the backend; this is what the Chinese site shows for them. */
const JOB_STATUS_ZH: Record<string, string> = {
  running: "运行中",
  opened: "等待中",
  provisioning: "启动中",
  stopping: "停止中",
  closed: "已结束",
  cancelled: "已取消",
  failed: "失败",
};
const KEY_STATUS_ZH: Record<string, string> = { valid: "有效", invalid: "无效", pending: "验证中", revoked: "已撤销" };

function JobsTab({ s, onChange }: { s: Session; onChange: () => Promise<void> }) {
  const t = useT();
  const locale = useLocale();
  const [jobs, setJobs] = useState<Job[]>();
  const [access, setAccess] = useState<Record<string, JobAccess>>({});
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
      const r = await api<JobAccess>(`/v1/jobs/${id}/access`);
      setAccess((p) => ({ ...p, [id]: r }));
    });
  const stop = (id: string) =>
    a.run(`stop${id}`, async () => {
      await api(`/v1/jobs/${id}/stop`, { method: "POST", body: {} });
      await load();
      await onChange();
      return t(<>Stopping job #{id}. Unused credits come back when the receipt is written.</>, <>正在停止任务 #{id}。收据写入链上后，未使用的积分会退回。</>);
    });

  if (!jobs) return <Panel><Skeleton rows={2} label={t("Loading", "加载中")} /></Panel>;
  // New renters see the guide open; once a job has been through its whole life it folds away.
  const guide = <RentGuide open={guideOpen ?? !jobs.some((j) => j.status === "closed")} onToggle={() => setGuideOpen((o) => !(o ?? !jobs.some((j) => j.status === "closed")))} />;
  if (jobs.length === 0)
    return (
      <div className="space-y-3">
        <Panel title={t("No jobs yet", "还没有任务")} sub={t("Rent a GPU or start an agent and it shows up here.", "租用 GPU 或启动智能体后，会显示在这里。")}><span /></Panel>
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
                <Badge tone="dim">{j.kind === "agent" ? t("Agent", "智能体") : j.kind === "ai" ? t("Budget", "预算") : templateName(j.template, t) || "GPU"}</Badge>
                <Badge tone={STATUS_TONE[j.status] ?? "dim"}>{t(j.status, JOB_STATUS_ZH[j.status] ?? j.status)}</Badge>
              </div>
              <div className="flex gap-2">
                {j.status === "running" && j.kind !== "ai" && (
                  <Btn variant="glass" onClick={() => showAccess(j.jobId)} busy={a.busy === `acc${j.jobId}`}>
                    {t("Connect", "连接")}
                  </Btn>
                )}
                {live && (
                  <Btn variant="danger" onClick={() => stop(j.jobId)} busy={a.busy === `stop${j.jobId}`} disabled={j.status === "stopping"}>
                    {t("Stop", "停止")}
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
                  ? t(`${j.usedMinutes.toLocaleString()} / ${j.maxMinutes.toLocaleString()} ${BRAND.credit} used`, `已用 ${j.usedMinutes.toLocaleString()} / ${j.maxMinutes.toLocaleString()} ${BRAND.credit}`)
                  : t(
                      `${j.usedMinutes.toLocaleString()} / ${j.maxMinutes.toLocaleString()} min · ${num(Number(j.ccPerHour) / 60, 3)} ${BRAND.credit}/min (${num(j.ccPerHour)} ${BRAND.credit}/h)`,
                      `${j.usedMinutes.toLocaleString()} / ${j.maxMinutes.toLocaleString()} 分钟 · ${num(Number(j.ccPerHour) / 60, 3)} ${BRAND.credit}/分钟（${num(j.ccPerHour)} ${BRAND.credit}/小时）`,
                    )}
                {j.autoRenew && t(" · auto-renew", " · 自动续费")}
              </span>
              {j.status === "closed" && (
                <span>
                  {t(
                    `Burned ${num(j.ccBurned ?? 0)} ${BRAND.credit} (≈ ${usd(j.ccBurned ?? 0)}) · bonus ${Number(j.bonusUsed ?? 0).toLocaleString(undefined, { maximumFractionDigits: 2 })} ·`,
                    `已消耗 ${num(j.ccBurned ?? 0)} ${BRAND.credit}（≈ ${usd(j.ccBurned ?? 0)}）· 奖励积分 ${Number(j.bonusUsed ?? 0).toLocaleString(undefined, { maximumFractionDigits: 2 })} ·`,
                  )}{" "}
                  <TxLink cfg={s.cfg} hash={j.closedTx}>{t("receipt", "收据")}</TxLink>
                </span>
              )}
            </div>
            {j.lastError && j.status !== "running" && <p className="mt-2 text-[13px] text-red-300">{serverText(j.lastError, locale)}</p>}
            {acc && (
              <div className="mt-4 space-y-2 rounded-[14px] bg-black/30 p-4 font-mono text-[12.5px]">
                {acc.template && (
                  <div className="mb-3 border-b border-white/[0.07] pb-3">
                    <TemplateAccessView access={acc.template} />
                  </div>
                )}
                {acc.ssh && <CopyLine text={acc.ssh} />}
                {Object.entries(acc.urls ?? {}).map(([port, url]) => (
                  <div key={port} className="flex justify-between gap-3">
                    <span className="text-muted">{t(`port ${port}`, `端口 ${port}`)}</span>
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
      {heading(t("Rented GPUs", "已租用的 GPU"), rented.length, rented.length ? t("Running now, billed by the minute", "运行中，按分钟计费") : undefined)}
      {rented.length ? rented.map(card) : <Panel><p className="text-[13.5px] text-muted">{t("No GPU is rented right now. Pick one in the Rent tab and it shows up here.", "目前没有租用中的 GPU。在「租用」页选一台，就会显示在这里。")}</p></Panel>}
      {budgets.length > 0 && heading(t("AI model budgets", "AI 模型预算"), budgets.length)}
      {budgets.map(card)}
      {past.length > 0 && heading(t("History", "历史记录"), past.length, t("Closed and cancelled jobs", "已结束和已取消的任务"))}
      {past.map(card)}
      {guide}
    </div>
  );
}

function CopyLine({ text }: { text: string }) {
  const t = useT();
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
        {done ? t("Copied", "已复制") : t("Copy", "复制")}
      </button>
    </div>
  );
}

// ------------------------------------------------------------------ keys

function KeysTab({ s, onChange, onOpenAi }: { s: Session; onChange: () => Promise<void>; onOpenAi?: () => void }) {
  const t = useT();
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
      if (b?.status === "granted") return t(<>Key connected. {b.amountCC} bonus {BRAND.credit} added to your wallet.</>, <>密钥已连接。{b.amountCC} {BRAND.credit} 奖励积分已发放到你的钱包。</>);
      if (b?.status === "pending_purchase")
        return t(
          <>Key connected. Your {b.amountCC} bonus {BRAND.credit} unlock after your first ${b.minPurchaseUsd} of credits.</>,
          <>密钥已连接。首次购买满 ${b.minPurchaseUsd} 的积分后，你的 {b.amountCC} {BRAND.credit} 奖励积分就会解锁。</>,
        );
      return t(<>Key connected.</>, <>密钥已连接。</>);
    });
  const del = (id: string) =>
    a.run(`del${id}`, async () => {
      await api(`/v1/keys/${id}`, { method: "DELETE" });
      await load();
    });

  return (
    <div className="space-y-8">
      <ApiKeysDashboard onOpenAi={onOpenAi} />
      <div>
        <h3 className="mb-3 text-[13px] tracking-wide text-muted uppercase">{t("Your own LLM provider keys", "你自己的 LLM 服务商密钥")}</h3>
    <div className="grid gap-4 lg:grid-cols-2 [&>*]:min-w-0">
      <Panel
        title={t("Connect an LLM key", "连接 LLM 密钥")}
        sub={t(
          "Your agents use your own LLM account. The key is encrypted, never shown again, and only placed inside your own containers. First valid key earns bonus GPU credits.",
          "你的智能体使用你自己的 LLM 账户。密钥会加密保存，不会再次显示，只会放进你自己的容器。首个有效密钥可获得 GPU 奖励积分。",
        )}
      >
        <div className="space-y-4">
          <Field label={t("Provider", "服务商")}>
            <Select value={provider} onChange={setProvider} options={s.cfg.llmProviders.map((p) => ({ value: p.id, label: p.label }))} />
          </Field>
          <Field label={t("API key", "API 密钥")}>
            <input className={clsx(inputCls, "font-mono text-[13px]")} type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value.trim())} />
          </Field>
          <Btn onClick={add} busy={a.busy === "add"} disabled={key.length < 16} className="w-full">
            {t("Verify and connect", "验证并连接")}
          </Btn>
          {a.msg && <Notice kind={a.msg.kind}>{a.msg.text}</Notice>}
        </div>
      </Panel>
      <Panel title={t("Your keys", "你的密钥")}>
        {!keys ? (
          <Skeleton rows={2} label={t("Loading", "加载中")} />
        ) : keys.length === 0 ? (
          <p className="text-[14px] text-muted">{t("No keys yet.", "还没有密钥。")}</p>
        ) : (
          <ul className="divide-y divide-line">
            {keys.map((k) => (
              <li key={k.id} className="flex items-center justify-between py-3">
                <span className="text-[14px]">
                  {k.provider} <span className="font-mono text-muted">····{k.last4}</span>
                </span>
                <span className="flex items-center gap-3">
                  <Badge tone={k.status === "valid" ? "ok" : "bad"}>{t(k.status, KEY_STATUS_ZH[k.status] ?? k.status)}</Badge>
                  <button className="text-[13px] text-muted hover:text-red-300" onClick={() => del(k.id)}>
                    {t("Remove", "移除")}
                  </button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ earn (suppliers)

type UntrPayoutStatus = { available: boolean; open: boolean; convertibleUsdg: string; minUsdg: string; maxUsdg: string; untrPerUsd: string | null };
type NodeRow = { node_id: string; gpu_model: string | null; vram_gb: number | null; onchain_status: number; reputation: number; spot_failures?: number; last_heartbeat: string | null };
const NODE_STATUS = [L("None", "无"), L("Pending", "等待中"), L("Active", "已激活"), L("Paused", "已暂停"), L("Banned", "已封禁")];

function EarnTab({ s, onChange }: { s: Session; onChange: () => Promise<void> }) {
  const t = useT();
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
      if (!nodeId) throw new Error(t("Registered, but could not read the node id. Refresh in a minute.", "已注册，但没能读取节点 ID。请一分钟后刷新。"));
      // The backend needs to have indexed the node before it can enroll it.
      let enrolled: { nodeToken: string } | undefined;
      for (let i = 0; i < 15 && !enrolled; i++) {
        enrolled = await api<{ nodeToken: string }>("/v1/nodes/enroll", { body: { nodeId } }).catch(() => undefined);
        if (!enrolled) await new Promise((res) => setTimeout(res, 2000));
      }
      if (!enrolled) throw new Error(t(`Node #${nodeId} registered. Enrollment is still syncing: press "New token" on it in a minute.`, `节点 #${nodeId} 已注册。接入信息仍在同步：请一分钟后点击该节点的「新令牌」。`));
      setToken({ nodeId, token: enrolled.nodeToken });
      await load();
      return t(<>Node #{nodeId} registered. Run the agent below on that machine to verify it.</>, <>节点 #{nodeId} 已注册。请在那台机器上运行下方的节点程序完成验证。</>);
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
      return paused
        ? t(<>Node #{nodeId} paused. It is hidden from the Rent list until you resume it.</>, <>节点 #{nodeId} 已暂停。恢复之前，它不会出现在租用列表中。</>)
        : t(<>Node #{nodeId} is live again.</>, <>节点 #{nodeId} 已重新上线。</>);
    });
  const claim = (how: "cc" | "usdg") =>
    a.run(how, async () => {
      const r = how === "cc" ? await send(s, c.PayoutVault, ABI.payouts, "claimCC", []) : await send(s, c.PayoutVault, ABI.payouts, "claimUSDG", [200n]);
      await load();
      await onChange();
      return (
        <>
          {how === "cc" ? t(`Paid out in ${BRAND.credit}. It is in your wallet now, ready to spend or send.`, `已以 ${BRAND.credit} 结算，现已到账你的钱包，可以直接使用或发送。`) : t("Paid out in USDG.", "已以 USDG 结算。")} <TxLink cfg={s.cfg} hash={r.transactionHash} />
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
        if (Number(st?.convertibleUsdg ?? 0) <= before) throw new Error(t("Your USDG is in your wallet. The UNTR step is still syncing: press Claim UNTR again in a minute.", "你的 USDG 已到账钱包。UNTR 这一步仍在同步：请一分钟后再次点击「领取 UNTR」。"));
      }
      if (!st || Number(st.convertibleUsdg) <= 0) throw new Error(t("There is nothing to pay out in UNTR yet.", "目前还没有可以用 UNTR 结算的收益。"));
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
          {t(`Paid out ${num(q.untr, 0)} UNTR for $${num(q.usdg)} of earnings. It is in your wallet now.`, `已为 $${num(q.usdg)} 的收益结算 ${num(q.untr, 0)} UNTR，现已到账你的钱包。`)} <TxLink cfg={s.cfg} hash={r.transactionHash} />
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
  const holdZh = noHold ? "" : eco.usdgHoldSeconds >= 86_400 ? `${num(eco.usdgHoldSeconds / 86_400, 1)} 天` : `${num(eco.usdgHoldSeconds / 3600, 1)} 小时`;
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
      <Panel
        className="lg:col-span-2"
        title={t("Earnings", "收益")}
        sub={t(
          `You earn ${sharePct}% of what renters pay for your GPU. Choose how to be paid each time you claim: ${BRAND.credit}, USDG or UNTR.`,
          `租客为你的 GPU 支付的费用，你可获得 ${sharePct}%。每次领取时可以选择结算方式：${BRAND.credit}、USDG 或 UNTR。`,
        )}
      >
        <Stat
          label={t("Unclaimed", "待领取")}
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
                {t(`Get paid in ${BRAND.credit} (+${bonusPct}%)`, `以 ${BRAND.credit} 结算（+${bonusPct}%）`)}
              </span>
              <Badge tone="ok">{t("Instant", "即时到账")}</Badge>
            </div>
            <div className="mt-2 text-[22px] font-medium tracking-[-0.02em] tabular-nums">
              {data ? num(asCC) : "…"} <span className="text-[13px] text-muted">{BRAND.credit}</span>
            </div>
            <p className="mt-1 flex-1 text-[12px] leading-relaxed text-dim">
              {data && unclaimed > 0 ? t(`≈ ${usd(asCC)}, ${num(asCC - unclaimed)} ${BRAND.credit} more than cash. `, `≈ ${usd(asCC)}，比现金多 ${num(asCC - unclaimed)} ${BRAND.credit}。`) : ""}
              {t("Spend it on bigger GPUs, model hosting and 24/7 agents, or send it to any wallet.", "可用于租用更强的 GPU、模型托管和 7×24 小时智能体，也可以发送到任意钱包。")}
            </p>
            <Btn className="mt-3 w-full" onClick={() => claim("cc")} busy={a.busy === "cc"} disabled={!data || unclaimed === 0}>
              {t(`Claim ${BRAND.credit} +${bonusPct}%`, `领取 ${BRAND.credit} +${bonusPct}%`)}
            </Btn>
          </div>
          <div className="flex flex-col rounded-[14px] border border-transparent bg-white/[0.04] p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-2 text-[14px] font-medium">
                <TokenLogo symbol="USDG" size={22} />
                {t("Get paid in USDG", "以 USDG 结算")}
              </span>
              <Badge tone="ok">{noHold ? t("Instant", "即时到账") : t(`Live · ${holdLabel} hold`, `已上线 · 锁定 ${holdZh}`)}</Badge>
            </div>
            <div className="mt-2 text-[22px] font-medium tracking-[-0.02em] tabular-nums">
              {data ? usd(matured) : "…"} <span className="text-[13px] text-muted">{t("ready now", "现可领取")}</span>
            </div>
            <p className="mt-1 flex-1 text-[12px] leading-relaxed text-dim">
              {data && !noHold && unclaimed > matured ? t(`${usd(unclaimed - matured)} more is still in the ${holdLabel} hold. `, `另有 ${usd(unclaimed - matured)} 仍在 ${holdZh}的锁定期内。`) : ""}
              {t("Stable dollars to your wallet, no bonus.", "稳定的美元资产直接到账钱包，没有奖励。")}
              {data && !noHold && matured === 0
                ? t(` Each earning unlocks for USDG ${holdLabel.replace("-", " ")}s after you earn it, and the button turns on then.`, `每笔收益在赚到 ${holdZh}后可以用 USDG 领取，届时按钮会亮起。`)
                : ""}
            </p>
            <Btn variant="glass" className="mt-3 w-full" onClick={() => claim("usdg")} busy={a.busy === "usdg"} disabled={!data || matured === 0}>
              {t("Claim USDG", "领取 USDG")}
            </Btn>
          </div>
          <div className="flex flex-col rounded-[14px] border border-transparent bg-white/[0.04] p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-2 text-[14px] font-medium">
                <TokenLogo symbol="UNTR" size={22} />
                {t("Get paid in UNTR", "以 UNTR 结算")}
              </span>
              <Badge tone={untrLive ? "ok" : "info"}>{untrLive ? t("Market price", "市场价") : t("Opening soon", "即将开放")}</Badge>
            </div>
            <div className="mt-2 text-[22px] font-medium tracking-[-0.02em] tabular-nums">
              {!data ? "…" : untrEst !== undefined ? `≈ ${num(untrEst, 0)}` : usd(untrUsd / BRAND.usdPerCredit)} <span className="text-[13px] text-muted">{untrEst !== undefined ? "UNTR" : t("in UNTR", "以 UNTR 结算")}</span>
            </div>
            <p className="mt-1 flex-1 text-[12px] leading-relaxed text-dim">
              {untrLive
                ? t(
                    `${untrUsd > 0 ? `${usd(untrUsd / BRAND.usdPerCredit)} of earnings, swapped at the live UNTR price. ` : ""}The Unitary token, sent to your wallet. You see the exact amount before you sign.`,
                    `${untrUsd > 0 ? `${usd(untrUsd / BRAND.usdPerCredit)} 的收益，按 UNTR 实时价格兑换。` : ""}Unitary 代币，直接发送到你的钱包。签名前可以看到确切数量。`,
                  )
                : t("Take your earnings in UNTR, the Unitary token, at the live market price. Not switched on yet.", "按实时市场价，把收益换成 Unitary 代币 UNTR。暂未开放。")}
            </p>
            <Btn variant="glass" className="mt-3 w-full" onClick={claimUntr} busy={a.busy === "untr"} disabled={!data || !untrLive || untrUsd < Number(untr?.minUsdg ?? 0) || untrUsd === 0}>
              {t("Claim UNTR", "领取 UNTR")}
            </Btn>
          </div>
        </div>
        {!noHold && (
          <p className="mt-3 text-[12px] text-dim">
            {t(`Claiming as ${BRAND.credit} pays out everything unclaimed, including the part still in the USDG hold.`, `以 ${BRAND.credit} 领取会结算全部待领取收益，包括仍在 USDG 锁定期内的部分。`)}
          </p>
        )}
      </Panel>

      <Panel
        className="lg:col-span-2"
        title={t("List your GPU", "挂出你的 GPU")}
        sub={t(
          "Your GPU shows up in the Rent list next to the datacenter GPUs, and other users pay for it in credits. Needs Linux with an NVIDIA GPU and Docker.",
          "你的 GPU 会和数据中心 GPU 一起出现在租用列表中，其他用户用积分付费。需要装有 NVIDIA GPU 和 Docker 的 Linux 系统。",
        )}
      >
        <div className="space-y-4">
          {!found && (
            <div className="flex flex-col items-start gap-3 rounded-[14px] bg-white/[0.04] p-4 sm:flex-row sm:items-center sm:justify-between">
              <p className="max-w-[520px] text-[13.5px] leading-relaxed text-muted">
                {t("Open this page on the computer that has the GPU. One click checks which GPU it has, whether it can be listed and what it would earn.", "请在装有 GPU 的电脑上打开本页面。点一下，就能检测它是哪款 GPU、能否挂出以及能赚多少。")}
              </p>
              <Btn onClick={checkGpu} busy={a.busy === "check"} className="max-sm:w-full">
                {t("Check my GPU", "检测我的 GPU")}
              </Btn>
            </div>
          )}

          {found && (
            <div className={clsx("rounded-[14px] border p-4", match ? "border-mint/30 bg-mint/[0.06]" : "border-amber-300/25 bg-amber-300/[0.05]")}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="text-[15.5px] font-medium tracking-[-0.02em]">{found.name || t("GPU model hidden by the browser", "浏览器隐藏了 GPU 型号")}</span>
                  <Badge tone={match ? "ok" : "warn"}>{match ? t("Can be listed", "可以挂出") : found.nvidia ? t("Not on the list yet", "暂未支持") : t("Cannot be listed", "无法挂出")}</Badge>
                </div>
                <button className="text-[13px] text-cyan disabled:opacity-50" onClick={checkGpu} disabled={a.busy === "check"}>
                  {t("Check again", "重新检测")}
                </button>
              </div>
              {match ? (
                <>
                  <p className="mt-2 text-[13.5px] leading-relaxed text-muted">
                    {t(<>It lists as <span className="text-fg">{match.name}</span>.</>, <>将以 <span className="text-fg">{match.name}</span> 挂出。</>)}
                    {matchEarn !== undefined &&
                      t(
                        <>
                          {" "}Renters pay ${num(match.usdPerHour ?? 0, 3)}/h and you earn <span className="text-fg">${matchEarn.toFixed(matchEarn < 0.2 ? 3 : 2)}/h</span>, up to{" "}
                          <span className="text-fg">${num(matchEarn * 720, 0)} a month</span> if it is rented nonstop.
                        </>,
                        <>
                          租客支付 ${num(match.usdPerHour ?? 0, 3)}/小时，你可赚取 <span className="text-fg">${matchEarn.toFixed(matchEarn < 0.2 ? 3 : 2)}/小时</span>；如果一直有人租用，
                          <span className="text-fg">每月最多可赚 ${num(matchEarn * 720, 0)}</span>。
                        </>,
                      )}
                  </p>
                  {found.os !== "linux" && (
                    <p className="mt-2 text-[12.5px] leading-relaxed text-amber-200">
                      {t(
                        `The agent that runs rentals needs Linux with Docker. This computer runs ${found.os === "windows" ? "Windows" : found.os === "mac" ? "macOS" : "another system"}, so it needs Linux before it can go live.`,
                        `运行租用任务的节点程序需要 Linux 和 Docker。这台电脑运行的是${found.os === "windows" ? " Windows" : found.os === "mac" ? " macOS" : "其他系统"}，需要先装上 Linux 才能上线。`,
                      )}
                    </p>
                  )}
                  <div className="mt-3 flex flex-wrap items-center gap-3">
                    <Btn onClick={() => register(match.name)} busy={a.busy === "reg"} className="max-sm:w-full">
                      {t("List this GPU", "挂出这台 GPU")}
                    </Btn>
                    {!manual && (
                      <button className="text-[13px] text-cyan" onClick={() => setManual(true)}>
                        {t("Listing a different machine? Pick the model", "要挂出另一台机器？手动选择型号")}
                      </button>
                    )}
                  </div>
                </>
              ) : (
                <p className="mt-2 text-[13.5px] leading-relaxed text-muted">
                  {!found.name
                    ? t("Your browser does not share the GPU model, so pick it from the list below.", "你的浏览器没有提供 GPU 型号，请从下方列表中选择。")
                    : found.nvidia
                      ? t("This NVIDIA model is not accepted yet. If you have another GPU, pick it from the list below.", "暂不支持这款 NVIDIA 型号。如果你还有其他 GPU，请从下方列表中选择。")
                      : found.os === "phone"
                        ? t("This is a phone or tablet. Open this page on the computer that has the NVIDIA GPU, or pick its model below.", "这是手机或平板。请在装有 NVIDIA GPU 的电脑上打开本页面，或在下方选择它的型号。")
                        : t("Only NVIDIA GPUs can be listed. If your GPU is in another machine, open this page there or pick its model below.", "只能挂出 NVIDIA GPU。如果你的 GPU 在另一台机器上，请在那台机器上打开本页面，或在下方选择它的型号。")}
                </p>
              )}
            </div>
          )}

          {!found && !manual && (
            <button className="text-[13px] text-cyan" onClick={() => setManual(true)}>
              {t("The GPU is on another machine? Pick the model yourself", "GPU 在另一台机器上？自己选择型号")}
            </button>
          )}

          {manual && (
            <>
              <Field label={t("GPU model", "GPU 型号")}>
                <Select
                  value={gpu}
                  onChange={setGpu}
                  options={gpus.map((g) => ({
                    value: g.name,
                    label: g.usdPerHour
                      ? t(
                          `${g.name} · earn $${((g.usdPerHour * eco.supplierShareBps) / 10_000).toFixed(g.usdPerHour < 0.2 ? 3 : 2)}/h`,
                          `${g.name} · 可赚 $${((g.usdPerHour * eco.supplierShareBps) / 10_000).toFixed(g.usdPerHour < 0.2 ? 3 : 2)}/小时`,
                        )
                      : g.name,
                  }))}
                />
              </Field>
              <Btn variant={match ? "glass" : "primary"} onClick={() => register()} busy={a.busy === "reg"} className="w-full">
                {t("Register node", "注册节点")}
              </Btn>
            </>
          )}
          <p className="text-[12px] leading-relaxed text-dim">
            {t(
              "This check is a first look. The agent reads the real model on the machine and tests it, and that is what gets listed and priced. First time? The step-by-step guide is right below.",
              "这次检测只是初步判断。节点程序会在机器上读取真实型号并进行测试，最终按它来挂出和定价。第一次操作？分步指南就在下方。",
            )}
          </p>
        </div>
      </Panel>

      {a.msg && (
        <div className="lg:col-span-2">
          <Notice kind={a.msg.kind}>{a.msg.text}</Notice>
        </div>
      )}

      {token && (
        <Panel className="lg:col-span-2" title={t(`Run this on node #${token.nodeId}`, `在节点 #${token.nodeId} 上运行这条命令`)} sub={t("Shown once. Needs Docker with the NVIDIA container toolkit. Keep the token secret.", "只显示一次。需要装有 NVIDIA 容器工具包的 Docker。请妥善保管令牌，不要泄露。")}>
          <div className="rounded-[14px] bg-black/30 p-4 font-mono text-[12.5px]">
            <CopyLine
              text={nodeAgentCommand(window.location.origin, apiUrl, token.token)}
            />
          </div>
        </Panel>
      )}

      <EarnGuide className="lg:col-span-2" open={guideIsOpen} onToggle={() => setGuideOpen(!guideIsOpen)} sharePct={sharePct} bonusPct={bonusPct} holdLabel={holdLabel} />

      <Panel className="lg:col-span-2" title={t("Your nodes", "你的节点")}>
        {!data ? (
          <Skeleton rows={2} label={t("Loading", "加载中")} />
        ) : data.nodes.length === 0 ? (
          <p className="text-[14px] text-muted">{t("No nodes yet.", "还没有节点。")}</p>
        ) : (
          <ul className="divide-y divide-line">
            {data.nodes.map((n) => {
              const online = n.last_heartbeat && now - new Date(n.last_heartbeat).getTime() < 180_000;
              return (
                <li key={n.node_id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <span className="flex items-center gap-3 text-[14px]">
                    <span className="font-mono text-muted">#{n.node_id}</span>
                    {n.gpu_model ?? t("Waiting for agent", "等待节点程序")}
                    <Badge tone={n.onchain_status === 2 ? "ok" : n.onchain_status === 1 ? "warn" : "bad"}>{NODE_STATUS[n.onchain_status] ? t(NODE_STATUS[n.onchain_status]) : "?"}</Badge>
                    <Badge tone={online ? "ok" : "dim"}>{online ? t("online", "在线") : t("offline", "离线")}</Badge>
                  </span>
                  <span className="flex items-center gap-3 text-[13px] text-muted">
                    {t(`Reputation ${(n.reputation / 100).toFixed(0)}%`, `信誉 ${(n.reputation / 100).toFixed(0)}%`)}
                    {n.onchain_status === 3 && (n.spot_failures ?? 0) >= 3 ? (
                      <span className="text-amber-200">{t("Paused after failed checks", "多次检测未通过，已暂停")}</span>
                    ) : (n.onchain_status === 2 || n.onchain_status === 3) && (
                      <button className="text-cyan disabled:opacity-50" disabled={a.busy === `pause${n.node_id}`} onClick={() => setPaused(n.node_id, n.onchain_status === 2)}>
                        {a.busy === `pause${n.node_id}` ? t("Confirming…", "确认中…") : n.onchain_status === 2 ? t("Pause", "暂停") : t("Resume", "恢复")}
                      </button>
                    )}
                    <button className="text-cyan" onClick={() => newToken(n.node_id)}>
                      {t("New token", "新令牌")}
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
