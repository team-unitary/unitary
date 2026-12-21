"use client";

import { AnimatePresence, LayoutGroup, motion } from "motion/react";
import clsx from "clsx";
import { useState } from "react";
import { BRAND, GPUS, STOCK_TOKENS, type Gpu } from "@/lib/site";
import { Carousel } from "@/components/ui/Carousel";
import { GlassCard } from "@/components/ui/GlassCard";
import { AnimatedNumber, Reveal, SectionHeading, Serif } from "@/components/ui/Motion";
import { Arrow, Button, haptic } from "@/components/ui/Button";

function Segmented<T extends string>({
  options,
  value,
  onChange,
  id,
}: {
  options: readonly T[];
  value: T;
  onChange: (v: T) => void;
  id: string;
}) {
  return (
    <div role="tablist" className="inline-flex rounded-full border border-white/[0.07] bg-black/30 p-1">
      {options.map((o) => (
        <button
          key={o}
          role="tab"
          aria-selected={value === o}
          onClick={() => {
            haptic(6);
            onChange(o);
          }}
          className={clsx(
            "relative rounded-full px-4 py-2 text-[13px] font-medium transition-colors duration-300",
            value === o ? "text-ink" : "text-muted hover:text-fg",
          )}
        >
          {value === o && (
            <motion.span
              layoutId={`seg-${id}`}
              className="absolute inset-0 rounded-full bg-[linear-gradient(180deg,#fff,#dfe6f1)] shadow-[0_4px_14px_-4px_rgba(103,232,249,0.5)]"
              transition={{ type: "spring", stiffness: 420, damping: 34 }}
            />
          )}
          <span className="relative">{o}</span>
        </button>
      ))}
    </div>
  );
}

const PRESETS = [10, 50, 250, 1000];

function Checkout() {
  const [mode, setMode] = useState<"USDG" | "Stock token">("USDG");
  const [usd, setUsd] = useState(50);
  const [token, setToken] = useState(STOCK_TOKENS[0]);
  const credits = Math.round(usd / BRAND.usdPerCredit);
  const h100Hours = credits / 300;

  return (
    <GlassCard className="p-5 sm:p-7" glow={false}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segmented id="pay" options={["USDG", "Stock token"] as const} value={mode} onChange={setMode} />
        <span className="font-mono text-[10.5px] tracking-wider text-dim uppercase">Preview · no funds move</span>
      </div>

      <label className="mt-6 block text-[12.5px] text-muted" htmlFor="amount">
        You pay
      </label>
      <div className="mt-2 flex items-center gap-3 rounded-2xl border border-white/[0.08] bg-black/30 px-4 py-3.5 transition-colors focus-within:border-cyan/40">
        <span className="text-[26px] text-dim">$</span>
        <input
          id="amount"
          inputMode="decimal"
          value={usd === 0 ? "" : usd}
          onChange={(e) => {
            const v = Number(e.target.value.replace(/[^0-9.]/g, ""));
            setUsd(Number.isFinite(v) ? Math.min(v, 100000) : 0);
          }}
          className="num w-full bg-transparent text-[30px] font-semibold tracking-[-0.03em] outline-none placeholder:text-dim"
          placeholder="0"
        />
        <span className="shrink-0 rounded-full bg-white/[0.06] px-3 py-1.5 font-mono text-[12px]">
          {mode === "USDG" ? "USDG" : token}
        </span>
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        {PRESETS.map((p) => (
          <motion.button
            key={p}
            whileTap={{ scale: 0.94 }}
            onClick={() => {
              haptic(6);
              setUsd(p);
            }}
            className={clsx(
              "rounded-full border px-3.5 py-1.5 font-mono text-[12px] transition-colors",
              usd === p ? "border-cyan/40 bg-cyan/10 text-fg" : "border-white/[0.08] text-muted hover:text-fg",
            )}
          >
            ${p.toLocaleString()}
          </motion.button>
        ))}
      </div>

      <AnimatePresence initial={false}>
        {mode === "Stock token" && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ type: "spring", stiffness: 300, damping: 32 }}
            className="overflow-hidden"
          >
            <div className="pt-5">
              <div className="text-[12.5px] text-muted">Pay with</div>
              <LayoutGroup>
                <div className="mt-2 flex flex-wrap gap-2">
                  {STOCK_TOKENS.map((t) => (
                    <button
                      key={t}
                      onClick={() => {
                        haptic(6);
                        setToken(t);
                      }}
                      className={clsx(
                        "relative rounded-xl px-3.5 py-2 font-mono text-[12.5px] transition-colors",
                        token === t ? "text-fg" : "text-muted hover:text-fg",
                      )}
                    >
                      {token === t && (
                        <motion.span
                          layoutId="tok"
                          className="absolute inset-0 rounded-xl border border-violet/40 bg-violet/10"
                          transition={{ type: "spring", stiffness: 420, damping: 34 }}
                        />
                      )}
                      <span className="relative">{t}</span>
                    </button>
                  ))}
                </div>
              </LayoutGroup>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="mt-6 rounded-2xl border border-white/[0.06] bg-white/[0.02] p-4">
        <ol className="space-y-3 text-[13px]">
          {mode === "Stock token" && (
            <li className="flex items-center justify-between">
              <span className="text-muted">1 · Swap {token} → USDG</span>
              <span className="font-mono text-[11.5px] text-dim">atomic · slippage-capped</span>
            </li>
          )}
          <li className="flex items-center justify-between">
            <span className="text-muted">{mode === "Stock token" ? "2" : "1"} · Mint credits</span>
            <span className="font-mono text-[11.5px] text-dim">1 CC = $0.01</span>
          </li>
        </ol>
        <div className="hairline my-4" />
        <div className="flex items-end justify-between">
          <div>
            <div className="text-[12.5px] text-muted">You receive</div>
            <div className="mt-1 flex items-baseline gap-2">
              <AnimatedNumber value={credits} className="text-[34px] font-semibold tracking-[-0.04em]" />
              <span className="font-mono text-[13px] text-muted">CC</span>
            </div>
          </div>
          <div className="text-right">
            <div className="text-[12.5px] text-muted">≈ H100 time</div>
            <div className="mt-1 font-mono text-[15px]">
              <AnimatedNumber value={h100Hours} decimals={1} /> h
            </div>
          </div>
        </div>
      </div>

      <Button href="/app" size="lg" className="mt-5 w-full">
        Buy credits <Arrow />
      </Button>
    </GlassCard>
  );
}

export function PayWithAnything() {
  return (
    <section id="pricing" className="mx-auto max-w-[1200px] scroll-mt-24 px-5 py-[72px] sm:px-8 sm:py-32">
      <div className="grid items-center gap-12 [&>*]:min-w-0 lg:grid-cols-2 lg:gap-16">
        <div>
          <SectionHeading
            align="left"
            eyebrow="Pricing"
            title={
              <>
                Pay with <Serif>anything</Serif> you hold.
              </>
            }
            sub="USDG or your stock tokens, 24/7. Stock tokens are swapped to USDG at checkout in a single transaction, so the price you see is the credits you get."
          />
          <Reveal delay={0.15}>
            <ul className="mt-8 space-y-3.5 text-[14.5px]">
              {[
                "Fixed price: 1 CC is always $0.01",
                "Unused credits return when a job stops",
                "Platform token holders get discounts + bonus credits (soon)",
              ].map((t) => (
                <li key={t} className="flex items-start gap-3 text-muted">
                  <span className="mt-[7px] size-1.5 shrink-0 rounded-full bg-cyan" />
                  {t}
                </li>
              ))}
            </ul>
          </Reveal>
        </div>
        <Reveal delay={0.1}>
          <Checkout />
        </Reveal>
      </div>
    </section>
  );
}

function GpuCard({ g }: { g: Gpu }) {
  return (
    <GlassCard className="h-full p-5" tilt>
      <div className="flex items-start justify-between">
        <div>
          <div className="text-[17px] font-semibold tracking-[-0.02em]">{g.name}</div>
          <div className="mt-1 font-mono text-[11.5px] text-dim">
            {g.vram} · {g.region}
          </div>
        </div>
        <span
          className={clsx(
            "rounded-full px-2.5 py-1 font-mono text-[10.5px]",
            g.source === "Provider" ? "bg-cyan/10 text-cyan" : "bg-violet/10 text-violet",
          )}
        >
          {g.source}
        </span>
      </div>
      <div className="mt-6 flex items-end justify-between">
        <div className="flex items-baseline gap-1.5">
          <span className="num text-[30px] font-semibold tracking-[-0.04em]">{g.ccPerHour}</span>
          <span className="font-mono text-[12px] text-dim">CC / hour</span>
        </div>
        <span className="text-[12px] text-muted">≈ ${(g.ccPerHour * BRAND.usdPerCredit).toFixed(2)}/h</span>
      </div>
      <div className="mt-4 flex items-center justify-between border-t border-white/[0.06] pt-4 text-[12.5px]">
        <span className="text-muted">{g.tier}</span>
        <span className="group/rent inline-flex items-center gap-1 font-medium text-fg">
          Rent <Arrow className="group-hover/card:translate-x-0.5" />
        </span>
      </div>
    </GlassCard>
  );
}

export function Marketplace() {
  const [filter, setFilter] = useState<"All" | "Provider" | "Community">("All");
  const list = GPUS.filter((g) => filter === "All" || g.source === filter);

  return (
    <section className="mx-auto max-w-[1200px] px-5 pb-[72px] sm:px-8 sm:pb-32">
      <div className="flex flex-col items-start justify-between gap-6 sm:flex-row sm:items-end">
        <div>
          <Reveal>
            <div className="eyebrow">Marketplace</div>
          </Reveal>
          <Reveal delay={0.05}>
            <h3 className="mt-3 text-[30px] leading-tight font-semibold tracking-[-0.035em] sm:text-[38px]">
              Pick a GPU. Start in seconds.
            </h3>
          </Reveal>
        </div>
        <Reveal delay={0.1}>
          <Segmented id="mk" options={["All", "Provider", "Community"] as const} value={filter} onChange={setFilter} />
        </Reveal>
      </div>

      {/* Phones: swipe through the listings */}
      <Reveal delay={0.12} className="mt-7 md:hidden">
        <Carousel key={filter} label="GPU marketplace" itemClassName="w-[80%]">
          {list.map((g) => (
            <GpuCard key={g.name + g.source} g={g} />
          ))}
        </Carousel>
      </Reveal>

      <motion.ul layout className="mt-10 hidden grid-cols-2 gap-3 md:grid lg:grid-cols-3">
        <AnimatePresence mode="popLayout">
          {list.map((g) => (
            <motion.li
              key={g.name + g.source}
              layout
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              transition={{ type: "spring", stiffness: 320, damping: 30 }}
            >
              <GpuCard g={g} />
            </motion.li>
          ))}
        </AnimatePresence>
      </motion.ul>
      <p className="mt-5 font-mono text-[11px] leading-relaxed text-dim md:text-center">
        Indicative rates. Live prices follow provider quotes and are locked when your job starts.
      </p>
    </section>
  );
}
