"use client";

import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import clsx from "clsx";
import { useEffect, useState } from "react";
import { BRAND, SUPPLIER_RATES } from "@/lib/site";
import { GlassCard } from "@/components/ui/GlassCard";
import { AnimatedNumber, Reveal, SectionHeading, Serif } from "@/components/ui/Motion";
import { haptic } from "@/components/ui/Button";

const UTIL = 0.6;
const SHARE = 0.8;

export function Earn() {
  const gpus = Object.keys(SUPPLIER_RATES);
  const [gpu, setGpu] = useState(gpus[0]);
  const [hours, setHours] = useState(16);
  const [payout, setPayout] = useState<"CC" | "USDG">("CC");

  const base = SUPPLIER_RATES[gpu] * hours * 30 * UTIL * SHARE;
  const cc = payout === "CC" ? base * 1.1 : base;
  const usd = cc * BRAND.usdPerCredit;
  const fill = `${((hours - 1) / 23) * 100}%`;

  return (
    <section id="earn" className="mx-auto max-w-[1200px] scroll-mt-24 px-5 py-[72px] sm:px-8 sm:py-32">
      <SectionHeading
        eyebrow="Earn"
        title={
          <>
            Your GPU sleeps. <Serif>It could be earning.</Serif>
          </>
        }
        sub="List your GPU with one command. Jobs run in isolated containers, and you get paid for every verified minute."
      />

      <Reveal delay={0.1} className="mt-10 md:mt-14">
        <GlassCard className="p-5 sm:p-8" glow={false}>
          <div className="grid gap-8 [&>*]:min-w-0 lg:grid-cols-[1.1fr_1fr] lg:gap-12">
            <div>
              <div className="text-[13px] text-muted">Your GPU</div>
              <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                {gpus.map((g) => (
                  <motion.button
                    key={g}
                    whileTap={{ scale: 0.95 }}
                    onClick={() => {
                      haptic(6);
                      setGpu(g);
                    }}
                    className={clsx(
                      "relative rounded-2xl border px-3 py-3.5 text-left text-[13px] transition-colors",
                      gpu === g ? "border-transparent text-fg" : "border-white/[0.07] text-muted hover:text-fg",
                    )}
                  >
                    {gpu === g && (
                      <motion.span
                        layoutId="earn-gpu"
                        className="absolute inset-0 rounded-2xl border border-cyan/40 bg-cyan/[0.08] shadow-[0_0_24px_-6px_rgba(103,232,249,0.5)]"
                        transition={{ type: "spring", stiffness: 420, damping: 34 }}
                      />
                    )}
                    <span className="relative block font-medium">{g}</span>
                    <span className="relative mt-0.5 block font-mono text-[11px] text-dim">{SUPPLIER_RATES[g]} CC/h</span>
                  </motion.button>
                ))}
              </div>

              <div className="mt-8 flex items-center justify-between text-[13px]">
                <label htmlFor="hours" className="text-muted">
                  Available hours per day
                </label>
                <span className="num font-mono text-fg">{hours} h</span>
              </div>
              <input
                id="hours"
                type="range"
                min={1}
                max={24}
                value={hours}
                onChange={(e) => setHours(Number(e.target.value))}
                style={{ ["--fill" as string]: fill }}
                className="mt-2 w-full"
              />

              <div className="mt-7 flex flex-wrap items-center gap-3">
                <span className="text-[13px] text-muted">Get paid in</span>
                <div className="inline-flex rounded-full border border-white/[0.07] bg-black/30 p-1">
                  {(["CC", "USDG"] as const).map((p) => (
                    <button
                      key={p}
                      onClick={() => {
                        haptic(6);
                        setPayout(p);
                      }}
                      className={clsx(
                        "relative rounded-full px-4 py-1.5 text-[12.5px] font-medium transition-colors",
                        payout === p ? "text-ink" : "text-muted",
                      )}
                    >
                      {payout === p && (
                        <motion.span
                          layoutId="payout"
                          className="absolute inset-0 rounded-full bg-[linear-gradient(180deg,#fff,#dfe6f1)]"
                          transition={{ type: "spring", stiffness: 420, damping: 34 }}
                        />
                      )}
                      <span className="relative">{p === "CC" ? "Credits +10%" : "USDG"}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex flex-col justify-between rounded-[22px] border border-white/[0.06] bg-black/25 p-6">
              <div>
                <div className="text-[13px] text-muted">Estimated monthly earnings</div>
                <div className="mt-3 flex items-baseline gap-2">
                  <AnimatedNumber value={cc} className="text-[44px] leading-none font-semibold tracking-[-0.045em] sm:text-[52px]" />
                  <span className="font-mono text-[14px] text-muted">CC</span>
                </div>
                <div className="mt-2 font-mono text-[14px] text-cyan">
                  ≈ $<AnimatedNumber value={usd} decimals={2} />
                  <span className="text-dim"> / month</span>
                </div>
                <AnimatePresence>
                  {payout === "CC" && (
                    <motion.div
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: 6 }}
                      className="mt-4 inline-flex rounded-full bg-violet/10 px-3 py-1 font-mono text-[11px] text-violet"
                    >
                      includes +10% credit bonus
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
              <p className="mt-8 text-[11.5px] leading-relaxed text-dim">
                Estimate only. Assumes {UTIL * 100}% utilization and an {SHARE * 100}% supplier share. Real earnings depend on
                demand, uptime and spot-check results. USDG payouts are released after a 7-day hold.
              </p>
            </div>
          </div>
        </GlassCard>
      </Reveal>
    </section>
  );
}

const GPUS_R = ["H100", "A100", "RTX 4090", "L40S", "RTX 5090"];
function makeReceipt(i: number) {
  const g = GPUS_R[(i * 7) % GPUS_R.length];
  const mins = 12 + ((i * 37) % 170);
  const rate = { H100: 5, A100: 2.8, "RTX 4090": 0.8, L40S: 1.8, "RTX 5090": 1 }[g] ?? 1;
  const hex = ((i * 2654435761) >>> 0).toString(16).padStart(8, "0");
  return { id: i, job: `#${(48120 + i).toString()}`, gpu: g, mins, cc: Math.round(mins * rate), tx: `0x${hex.slice(0, 4)}…${hex.slice(4, 8)}` };
}

export function Receipts() {
  const reduce = useReducedMotion();
  const [start, setStart] = useState(0);
  useEffect(() => {
    if (reduce) return;
    const t = setInterval(() => setStart((s) => s + 1), 2600);
    return () => clearInterval(t);
  }, [reduce]);
  const rows = Array.from({ length: 5 }, (_, k) => makeReceipt(start + 4 - k));

  return (
    <section className="mx-auto max-w-[1200px] px-5 pb-[72px] sm:px-8 sm:pb-32">
      <div className="grid items-center gap-12 [&>*]:min-w-0 lg:grid-cols-[1fr_1.1fr] lg:gap-16">
        <SectionHeading
          align="left"
          eyebrow="Transparency"
          title={
            <>
              Every minute, <Serif>on the record.</Serif>
            </>
          }
          sub="Each job settles onchain with a receipt: GPU, minutes, credits burned. Anyone can check the work the network really did."
        />
        <Reveal delay={0.1}>
          <GlassCard className="p-2 sm:p-3" glow={false}>
            <div className="flex items-center justify-between px-3 pt-2 pb-3">
              <span className="flex items-center gap-2 text-[13px] font-medium">
                <span className="pulse-dot size-1.5 rounded-full bg-mint" />
                Receipts
              </span>
              <span className="font-mono text-[10.5px] tracking-wider text-dim uppercase">Sample data · preview</span>
            </div>
            <ul className="relative">
              <AnimatePresence initial={false}>
                {rows.map((r) => (
                  <motion.li
                    key={r.id}
                    layout
                    initial={{ opacity: 0, y: -14, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, transition: { duration: 0.2 } }}
                    transition={{ type: "spring", stiffness: 300, damping: 30 }}
                    className="grid grid-cols-[1fr_auto] items-center gap-3 rounded-2xl px-3 py-3 font-mono text-[12px] odd:bg-white/[0.025] sm:grid-cols-[64px_minmax(90px,1fr)_64px_80px_96px] whitespace-nowrap"
                  >
                    <span className="hidden text-dim sm:block">{r.job}</span>
                    <span className="text-fg">
                      {r.gpu}
                      <span className="text-dim sm:hidden"> · {r.mins}m</span>
                    </span>
                    <span className="hidden text-muted sm:block">{r.mins} min</span>
                    <span className="text-right text-cyan">−{r.cc} CC</span>
                    <span className="hidden text-right text-dim sm:block">{r.tx}</span>
                  </motion.li>
                ))}
              </AnimatePresence>
            </ul>
          </GlassCard>
        </Reveal>
      </div>
    </section>
  );
}
