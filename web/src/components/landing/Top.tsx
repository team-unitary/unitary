"use client";

import { AnimatePresence, motion, useMotionValueEvent, useReducedMotion, useScroll } from "motion/react";
import clsx from "clsx";
import Link from "next/link";
import { useEffect, useState } from "react";
import { BRAND, GPUS, NAV, TOKEN } from "@/lib/site";
import { LangSwitch, useLangTag, useLocalePath, useT } from "@/lib/i18n";
import { L, type Loc } from "@/lib/locale";
import { haptic } from "@/components/ui/Button";
import { LogoMark } from "@/components/ui/LogoMark";
import { useActiveSection } from "@/components/ui/hooks";
import { Arrow, Btn, Icon, Pill, Reveal, Section, Toggle, TokenBar, Words, ease, soft } from "./kit";
import { HeroScene } from "./Iso";
import { TokenLogo } from "@/components/app/TokenLogo";

const NAV_IDS = NAV.map((n) => n.id);

export function Logo() {
  const t = useT();
  return (
    <a href="#top" className="flex items-center gap-2.5" aria-label={t(`${BRAND.name} home`, `${BRAND.name} 首页`)}>
      <LogoMark className="h-[19px] w-auto text-lp-fg" />
      <span className="font-display text-[19px] font-semibold tracking-[-0.04em]">{BRAND.name}</span>
    </a>
  );
}

export function Nav() {
  const t = useT();
  const lp = useLocalePath();
  const { scrollY } = useScroll();
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
  const [hovered, setHovered] = useState<string | null>(null);
  const active = useActiveSection(NAV_IDS);
  useMotionValueEvent(scrollY, "change", (v) => setScrolled(v > 12));

  useEffect(() => {
    const l = window.__lenis;
    if (open) l?.stop();
    else l?.start();
    document.documentElement.style.overflow = open ? "hidden" : "";
    return () => {
      document.documentElement.style.overflow = "";
    };
  }, [open]);

  const lit = hovered ?? active;

  return (
    <>
      <motion.header
        initial={{ y: -24, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ duration: 0.9, ease }}
        className={clsx(
          "fixed inset-x-0 top-0 z-50 border-b pt-[env(safe-area-inset-top)] transition-[background-color,border-color,backdrop-filter] duration-500",
          scrolled || open ? "border-lp-line bg-lp-bg/80 backdrop-blur-xl backdrop-saturate-150" : "border-transparent bg-transparent",
        )}
      >
        <nav aria-label={t("Main", "主导航")} className="mx-auto flex h-16 max-w-[1224px] items-center justify-between px-5 md:h-[72px] md:w-[calc(100%-48px)] md:px-4">
          <Logo />
          <ul className="absolute left-1/2 hidden -translate-x-1/2 items-center md:flex" onMouseLeave={() => setHovered(null)}>
            {NAV.map((n) => (
              <li key={n.id}>
                <a
                  href={`#${n.id}`}
                  onMouseEnter={() => setHovered(n.id)}
                  className={clsx(
                    "relative block px-3.5 py-2 text-[14px] tracking-[-0.03em] transition-colors duration-300",
                    lit === n.id ? "text-lp-fg" : "text-lp-muted",
                  )}
                >
                  {lit === n.id && (
                    <motion.span layoutId="lp-nav" transition={soft} className="absolute inset-0 rounded-lg bg-white/[0.06]" />
                  )}
                  <span className="relative">{t(n.label)}</span>
                </a>
              </li>
            ))}
            {/* Docs and MCP sit in the same centred row, so the whole menu is balanced around the middle. */}
            {[
              { id: "docs", href: lp("/docs"), label: t("Docs", "文档") },
              { id: "mcp", href: lp("/connect"), label: "MCP" },
            ].map((n) => (
              <li key={n.id} className="hidden lg:block">
                <Link
                  href={n.href}
                  onMouseEnter={() => setHovered(n.id)}
                  className={clsx(
                    "relative block px-3.5 py-2 text-[14px] tracking-[-0.03em] transition-colors duration-300",
                    hovered === n.id ? "text-lp-fg" : "text-lp-muted",
                  )}
                >
                  {hovered === n.id && <motion.span layoutId="lp-nav" transition={soft} className="absolute inset-0 rounded-lg bg-white/[0.06]" />}
                  <span className="relative">{n.label}</span>
                </Link>
              </li>
            ))}
          </ul>
          <div className="flex items-center gap-2">
            <a
              href={TOKEN.buyUrl}
              target="_blank"
              rel="noreferrer"
              className="hidden px-3 text-[14px] tracking-[-0.03em] text-lp-sky transition-colors hover:text-lp-fg min-[1120px]:block"
            >
              {t(`Buy ${TOKEN.symbol}`, `购买 ${TOKEN.symbol}`)}
            </a>
            <LangSwitch className="hidden px-2 text-[14px] tracking-[-0.03em] text-lp-muted transition-colors hover:text-lp-fg md:block lg:px-3" />
            <Btn href={lp("/app")} className="max-md:h-9 max-md:px-3.5 max-md:text-[13.5px]">
              {t("Launch app", "打开应用")}
            </Btn>
            <motion.button
              type="button"
              aria-label={open ? t("Close menu", "关闭菜单") : t("Open menu", "打开菜单")}
              aria-expanded={open}
              whileTap={{ scale: 0.92 }}
              onClick={() => {
                haptic();
                setOpen((o) => !o);
              }}
              className="relative grid size-9 place-items-center rounded-[10px] bg-white/[0.06] md:hidden"
            >
              <motion.span animate={open ? { rotate: 45, y: 0 } : { rotate: 0, y: -3 }} transition={soft} className="absolute h-[1.5px] w-4 rounded-full bg-lp-fg" />
              <motion.span animate={open ? { rotate: -45, y: 0 } : { rotate: 0, y: 3 }} transition={soft} className="absolute h-[1.5px] w-4 rounded-full bg-lp-fg" />
            </motion.button>
          </div>
        </nav>
      </motion.header>

      <AnimatePresence>
        {open && (
          <motion.div
            className="fixed inset-0 z-40 overflow-y-auto overscroll-contain bg-lp-bg/95 pb-[max(28px,env(safe-area-inset-bottom))] backdrop-blur-xl md:hidden"
            data-lenis-prevent
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.3 }}
          >
            <ul className="px-5 pt-[calc(env(safe-area-inset-top)+88px)]">
              {NAV.map((n, i) => (
                <motion.li
                  key={n.id}
                  initial={{ opacity: 0, y: 14, filter: "blur(8px)" }}
                  animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
                  transition={{ delay: 0.05 * i + 0.05, duration: 0.6, ease }}
                  className="border-b border-lp-line"
                >
                  <a
                    href={`#${n.id}`}
                    onClick={() => {
                      haptic();
                      setOpen(false);
                    }}
                    className="group flex items-center justify-between py-5 font-display text-[28px] font-medium tracking-[-0.04em] active:text-lp-sky"
                  >
                    {t(n.label)}
                    <Arrow className="size-4 text-lp-dim" />
                  </a>
                </motion.li>
              ))}
              {[
                { label: t("Docs", "文档"), href: lp("/docs") },
                { label: "MCP", href: lp("/docs/mcp") },
              ].map((l, i) => (
                <motion.li
                  key={l.href}
                  initial={{ opacity: 0, y: 14, filter: "blur(8px)" }}
                  animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
                  transition={{ delay: 0.05 * (NAV.length + i) + 0.05, duration: 0.6, ease }}
                  className="border-b border-lp-line"
                >
                  <Link
                    href={l.href}
                    onClick={() => {
                      haptic();
                      setOpen(false);
                    }}
                    className="group flex items-center justify-between py-5 font-display text-[28px] font-medium tracking-[-0.04em] active:text-lp-sky"
                  >
                    {l.label}
                    <Arrow className="size-4 text-lp-dim" />
                  </Link>
                </motion.li>
              ))}
            </ul>
            <motion.div
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.32, duration: 0.6, ease }}
              className="mt-8 grid gap-2.5 px-5"
            >
              <Btn href={lp("/app")} size="lg" onClick={() => setOpen(false)}>
                {t("Launch app", "打开应用")}
              </Btn>
              <Btn href={TOKEN.buyUrl} external variant="line" size="lg" onClick={() => setOpen(false)}>
                {t(`Buy ${TOKEN.symbol} on ${TOKEN.venue}`, `在 ${TOKEN.venue} 购买 ${TOKEN.symbol}`)} <Arrow />
              </Btn>
              <LangSwitch className="mx-auto mt-1 px-4 py-2.5 text-[15px] tracking-[-0.03em] text-lp-muted transition-colors active:text-lp-fg" />
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}

const FACTS = [
  L("1 CC = $0.01, fixed", "1 CC = $0.01，价格固定"),
  L("Billed by the minute", "按分钟计费"),
  L("Unused credits refunded", "未使用的积分会退还"),
];

export function Hero() {
  const t = useT();
  const lp = useLocalePath();
  return (
    <header id="top" className="relative overflow-hidden">
      <div aria-hidden className="lp-dots absolute inset-x-0 top-0 h-[520px] [mask-image:radial-gradient(60%_70%_at_50%_30%,#000,transparent)]" />
      <div className="lp-wrap pt-[calc(env(safe-area-inset-top)+64px)] md:pt-[72px]">
        <div className="px-5 pt-14 text-center sm:pt-20 md:pt-24">
          <motion.a
            href={lp("/app")}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.8, ease }}
            className="group mx-auto inline-flex items-center gap-2.5 rounded-full bg-white/[0.05] py-1 pr-3.5 pl-1 text-[13px] text-lp-muted shadow-[inset_0_0_0_1px_rgba(255,255,255,0.07)] transition-colors hover:bg-white/[0.08]"
          >
            <span className="rounded-full bg-lp-fg px-2 py-0.5 text-[12px] font-medium text-lp-bg">{t("Live", "已上线")}</span>
            {t("Now on Robinhood Chain", "现已登陆 Robinhood Chain")}
            <Arrow className="size-3 text-lp-dim" />
          </motion.a>

          <h1 className="mx-auto mt-6 max-w-[820px] font-display text-[42px] leading-[1.02] font-medium tracking-[-0.05em] sm:text-[56px] lg:text-[64px]">
            <Words mount text={t("Universal cloud compute,", "通用云算力，")} delay={0.1} className="block" />
            <Words mount text={t("tokenized.", "代币化。")} delay={0.34} className="block text-lp-blue [text-shadow:0_0_60px_rgba(42,91,242,0.55)]" />
          </h1>

          <motion.p
            initial={{ opacity: 0, y: 12, filter: "blur(8px)" }}
            animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
            transition={{ duration: 0.9, delay: 0.5, ease }}
            className="mx-auto mt-5 max-w-[560px] text-[15.5px] leading-[1.5] text-pretty text-lp-muted sm:text-[16px]"
          >
            {t(
              "One onchain credit for GPUs, 24/7 AI agents and every AI workload. Buy it with USDG, ETH or stock tokens, spend it by the minute, and get back whatever you don't use.",
              "一种链上积分，通用于 GPU、7×24 小时 AI 智能体和各类 AI 任务。用 USDG、ETH 或股票代币购买，按分钟使用，没用完的部分全部退还。",
            )}
          </motion.p>

          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.9, delay: 0.62, ease }}
            className="mt-8 flex flex-col items-stretch justify-center gap-2.5 sm:flex-row sm:items-center"
          >
            <Btn href={lp("/app")} size="lg">
              {t("Launch app", "打开应用")} <Arrow />
            </Btn>
            <Btn href={lp("/docs")} variant="line" size="lg">
              {t("Read the docs", "阅读文档")}
            </Btn>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.9, delay: 0.72, ease }}
            className="mt-4 flex justify-center"
          >
            <TokenBar className="justify-center" />
          </motion.div>

          <motion.ul
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 1, delay: 0.85 }}
            className="mt-6 flex flex-wrap items-center justify-center gap-x-5 gap-y-1.5 text-[12.5px] text-lp-dim"
          >
            {FACTS.map((f) => (
              <li key={f.en} className="flex items-center gap-2">
                <span className="size-1 rounded-full bg-lp-blue" />
                {t(f)}
              </li>
            ))}
          </motion.ul>
        </div>

        <motion.div
          initial={{ opacity: 0, y: 30 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 1.4, delay: 0.5, ease }}
          className="relative mx-auto -mt-2 max-w-[1080px] px-2 pb-6 sm:-mt-6 sm:px-6"
        >
          <div className="max-sm:-mr-[12%] max-sm:-ml-[36%]">
            <HeroScene />
          </div>
        </motion.div>
      </div>
    </header>
  );
}

const ASSETS = ["USDG", "ETH", "TSLA", "NVDA", "AMZN", "MSFT", "GOOGL", "META", "INTC", "ANT"];

export function Assets() {
  const t = useT();
  const row = [...ASSETS, ...ASSETS];
  return (
    <Section className="py-10 sm:py-12">
      <Reveal>
        <p className="text-center text-[15px] text-lp-muted">{t("Buy credits with what you already hold", "用你已持有的资产购买积分")}</p>
      </Reveal>
      <div className="lp-marquee-mask mt-7 overflow-hidden">
        <ul className="lp-marquee flex w-max items-center">
          {row.map((a, i) => (
            <li key={i} aria-hidden={i >= ASSETS.length} className="flex items-center gap-2.5 px-7 text-lp-muted">
              <TokenLogo symbol={a} size={26} />
              <span className="font-display text-[19px] font-medium tracking-[-0.03em]">{a}</span>
            </li>
          ))}
        </ul>
      </div>
    </Section>
  );
}

/* ---------------------------------------------------------------- */
/* The product, working: a small copy of the Rent screen you can use. */
/* ---------------------------------------------------------------- */

const FILTERS = ["All", "Datacenter", "Community"] as const;
const MINUTES = [60, 120, 240, 480];
const FILTER_LABEL: Record<(typeof FILTERS)[number], Loc> = {
  All: L("All", "全部"),
  Datacenter: L("Datacenter", "数据中心"),
  Community: L("Community", "社区"),
};
const MENU = [
  L("Credits", "积分"),
  L("Rent", "租用"),
  L("My GPUs", "我的 GPU"),
  L("API keys", "API 密钥"),
  L("Earn", "赚取收益"),
];

export function AppWindow() {
  const t = useT();
  const lp = useLocalePath();
  const tag = useLangTag();
  const reduce = useReducedMotion();
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>("All");
  const [sel, setSel] = useState(0);
  const [mins, setMins] = useState(120);
  const [renew, setRenew] = useState(true);
  const [touched, setTouched] = useState(false);

  const list = GPUS.map((g, i) => ({ ...g, i })).filter(
    (g) =>
      (filter === "All" || (filter === "Community" ? g.source === "Community" : g.source === "Provider")) &&
      `${g.name} ${g.vram} ${t(g.region)}`.toLowerCase().includes(q.trim().toLowerCase()),
  );
  const current = list.find((g) => g.i === sel) ?? list[0];

  // Until someone touches it, the selection walks down the list on its own.
  useEffect(() => {
    if (touched || reduce) return;
    const timer = setInterval(() => setSel((s) => (s + 1) % GPUS.length), 2800);
    return () => clearInterval(timer);
  }, [touched, reduce]);

  const touch = () => setTouched(true);
  const lock = current ? Math.ceil((current.ccPerHour * mins) / 60) : 0;

  return (
    <div className="relative rounded-[22px] bg-white/[0.04] p-1.5 shadow-[inset_0_0_0_1px_rgba(255,255,255,0.1),0_60px_120px_-40px_rgba(0,0,0,0.9)] sm:rounded-[30px] sm:p-2.5">
      <div className="relative overflow-hidden rounded-[17px] bg-[#0a0b0d] sm:rounded-[22px]">
        {/* Light behind the panel, the brand banner's blue */}
        <div aria-hidden className="absolute inset-0 bg-[radial-gradient(90%_85%_at_50%_108%,rgba(42,91,242,0.75),rgba(16,36,110,0.3)_50%,transparent_78%)]" />
        <div aria-hidden className="absolute inset-0 bg-[radial-gradient(50%_40%_at_12%_0%,rgba(125,162,255,0.16),transparent_70%)]" />

        <div className="relative flex h-10 items-center justify-between px-3.5 text-[12.5px] sm:px-5">
          <div className="flex items-center gap-4">
            <span className="flex items-center gap-2 font-semibold text-white">
              <LogoMark className="h-3 w-auto" />
              {BRAND.name}
            </span>
            {MENU.map((m) => (
              <span key={m.en} className={clsx("hidden sm:block", m.en === "Rent" ? "text-white" : "text-white/55")}>
                {t(m)}
              </span>
            ))}
          </div>
          <div className="flex items-center gap-3 text-white/80">
            <span className="num">12,480 CC</span>
            <span className="hidden rounded-md bg-white/10 px-2 py-0.5 font-mono text-[11px] sm:block">0x71C4…9A3f</span>
          </div>
        </div>

        <div className="relative px-2 pb-2 sm:px-10 sm:pt-8 sm:pb-12 lg:px-28">
          <div className="rounded-[18px] bg-[#101114]/85 p-2 shadow-[inset_0_0_0_1px_rgba(255,255,255,0.08),0_40px_80px_-30px_rgba(0,0,0,0.8)] backdrop-blur-2xl sm:rounded-[26px] sm:p-3">
            <label className="flex h-12 items-center gap-3 rounded-[12px] bg-white/[0.05] px-3.5 sm:h-14 sm:rounded-[16px] sm:px-4">
              <Icon name="search" className="text-lp-dim" />
              <input
                value={q}
                onChange={(e) => {
                  touch();
                  setQ(e.target.value);
                }}
                placeholder={t("Search GPUs, try “4090”", "搜索 GPU，试试「4090」")}
                aria-label={t("Search GPUs", "搜索 GPU")}
                className="min-w-0 flex-1 bg-transparent text-[16px] text-lp-fg outline-none placeholder:text-lp-dim"
              />
              <kbd className="hidden rounded-md bg-white/[0.07] px-2 py-1 font-sans text-[11.5px] text-lp-muted sm:block">⌘ K</kbd>
            </label>

            <div className="no-scrollbar mt-2.5 flex gap-1 overflow-x-auto px-0.5">
              {FILTERS.map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => {
                    haptic(6);
                    touch();
                    setFilter(f);
                  }}
                  className={clsx("relative rounded-lg px-3 py-1.5 text-[13.5px] transition-colors", filter === f ? "text-lp-fg" : "text-lp-muted")}
                >
                  {filter === f && <motion.span layoutId="lp-filter" transition={soft} className="absolute inset-0 rounded-lg bg-white/[0.09]" />}
                  <span className="relative">{t(FILTER_LABEL[f])}</span>
                </button>
              ))}
            </div>

            <div className="mt-2.5 grid gap-2 md:grid-cols-[0.82fr_1fr]">
              <ul className="rounded-[14px] bg-black/25 p-1.5 md:min-h-[348px]">
                {list.length === 0 && <li className="px-3 py-10 text-center text-[13.5px] text-lp-dim">{t("No GPU matches that search.", "没有符合搜索条件的 GPU。")}</li>}
                {list.map((g) => {
                  const on = current?.i === g.i;
                  return (
                    <li key={g.i}>
                      <button
                        type="button"
                        onClick={() => {
                          haptic(6);
                          touch();
                          setSel(g.i);
                        }}
                        className="relative flex w-full items-center gap-3 rounded-[10px] px-2.5 py-2.5 text-left"
                      >
                        {on && <motion.span layoutId="lp-row" transition={soft} className="absolute inset-0 rounded-[10px] bg-white/[0.07]" />}
                        <span className="relative grid size-8 shrink-0 place-items-center rounded-lg bg-white/[0.06] text-lp-muted">
                          <Icon name={g.source === "Community" ? "chip" : "gpu"} className="size-4" />
                        </span>
                        <span className="relative min-w-0 flex-1">
                          <span className="block truncate text-[14px] text-lp-fg">
                            {g.name} <span className="text-lp-dim">· {g.vram}</span>
                          </span>
                          <span className="block text-[12px] text-lp-dim">
                            {t(g.tier)} · {t(g.region)}
                          </span>
                        </span>
                        <span className="num relative text-[12.5px] text-lp-muted">{t(`${g.ccPerHour} CC/h`, `${g.ccPerHour} CC/小时`)}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>

              <div className="flex flex-col rounded-[14px] bg-black/25 p-4 sm:p-5">
                {current ? (
                  <AnimatePresence mode="wait" initial={false}>
                    <motion.div
                      key={current.i}
                      initial={{ opacity: 0, y: 6, filter: "blur(4px)" }}
                      animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
                      exit={{ opacity: 0, y: -4, filter: "blur(4px)" }}
                      transition={{ duration: 0.28, ease }}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <div className="font-display text-[22px] font-medium tracking-[-0.03em]">{current.name}</div>
                          <div className="mt-0.5 text-[13px] text-lp-muted">
                            {current.vram} · {t(current.region)}
                          </div>
                        </div>
                        <Pill tone={current.source === "Community" ? "dim" : "blue"}>{t(current.tier)}</Pill>
                      </div>
                      <dl className="mt-4 space-y-2 text-[13.5px]">
                        {[
                          [t("Rate", "费率"), t(`${(current.ccPerHour / 60).toFixed(2)} CC per minute`, `每分钟 ${(current.ccPerHour / 60).toFixed(2)} CC`)],
                          [t("In dollars", "折合美元"), t(`$${(current.ccPerHour * BRAND.usdPerCredit).toFixed(2)} per hour`, `每小时 $${(current.ccPerHour * BRAND.usdPerCredit).toFixed(2)}`)],
                          [t("Access", "访问方式"), t("SSH and Jupyter", "SSH 和 Jupyter")],
                        ].map(([k, v]) => (
                          <div key={k} className="flex justify-between gap-4">
                            <dt className="text-lp-dim">{k}</dt>
                            <dd className="num text-lp-fg">{v}</dd>
                          </div>
                        ))}
                      </dl>
                    </motion.div>
                  </AnimatePresence>
                ) : (
                  <div className="py-10 text-center text-[13.5px] text-lp-dim">{t("Pick a GPU to see its price.", "选择一台 GPU 查看价格。")}</div>
                )}

                <div className="mt-4 text-[12px] text-lp-dim">{t("Minutes to prepay", "预付分钟数")}</div>
                <div className="mt-2 grid grid-cols-4 gap-1.5">
                  {MINUTES.map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => {
                        haptic(6);
                        touch();
                        setMins(m);
                      }}
                      className={clsx("relative rounded-lg py-2 text-[13px] transition-colors", mins === m ? "text-lp-fg" : "text-lp-muted")}
                    >
                      <span className="absolute inset-0 rounded-lg bg-white/[0.04]" />
                      {mins === m && <motion.span layoutId="lp-min" transition={soft} className="absolute inset-0 rounded-lg bg-white/[0.12] shadow-[inset_0_0_0_1px_rgba(255,255,255,0.1)]" />}
                      <span className="num relative">{m}</span>
                    </button>
                  ))}
                </div>

                <div className="mt-3 flex items-center justify-between text-[13.5px]">
                  <span className="text-lp-muted">{t("Auto-renew from wallet", "从钱包自动续费")}</span>
                  <Toggle on={renew} onChange={(v) => { touch(); setRenew(v); }} label={t("Auto-renew", "自动续费")} />
                </div>

                <div className="mt-auto flex items-end justify-between gap-3 pt-5">
                  <div>
                    <div className="text-[12px] text-lp-dim">{t("Locked in escrow", "锁定在托管合约中")}</div>
                    <div className="num font-display text-[24px] font-medium tracking-[-0.03em]">
                      {lock.toLocaleString(tag)} <span className="text-[14px] text-lp-muted">CC</span>
                    </div>
                  </div>
                  <Btn href={lp("/app")} variant="blue">
                    {t("Rent now", "立即租用")} <Arrow />
                  </Btn>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between px-2 pt-2.5 pb-0.5 text-[11.5px] text-lp-dim">
              <span>{t("Indicative rates · unused minutes refunded", "参考价格 · 未使用的分钟数会退还")}</span>
              <span className="hidden sm:block">{t("Settled onchain every 15 minutes", "每 15 分钟链上结算一次")}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
