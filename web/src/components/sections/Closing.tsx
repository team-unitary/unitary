"use client";

import { AnimatePresence, motion } from "motion/react";
import clsx from "clsx";
import { useState } from "react";
import { BRAND, FAQS } from "@/lib/site";
import { GlassCard } from "@/components/ui/GlassCard";
import { Reveal, SectionHeading, Serif } from "@/components/ui/Motion";
import { Arrow, Button, haptic } from "@/components/ui/Button";
import { Logo } from "./Navbar";

const ROWS: [string, string, string][] = [
  ["What you hold", "A token per GPU and per expiry", "One credit for everything"],
  ["Pay with", "Stablecoin only", "USDG + stock tokens"],
  ["AI agents", "Short sessions", "24/7 hosting"],
  ["GPU supply", "One provider", "Providers + community GPUs"],
  ["Bring your LLM key", "—", "Supported, with bonus credits"],
  ["Earn from your GPU", "—", "Credits +10% or USDG"],
];

function Check() {
  return (
    <svg viewBox="0 0 16 16" className="size-3.5 shrink-0 text-mint" fill="none" aria-hidden>
      <path d="M3 8.5l3 3 7-7" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function Compare() {
  return (
    <section className="mx-auto max-w-[1200px] px-5 py-[72px] sm:px-8 sm:py-32">
      <SectionHeading
        eyebrow="Why us"
        title={
          <>
            Tokenized compute, <Serif>done right.</Serif>
          </>
        }
      />
      <Reveal delay={0.1} className="mt-10 md:mt-14">
        <GlassCard className="p-2 sm:p-3" glow={false}>
          <div className="hidden grid-cols-[1.1fr_1fr_1fr] gap-4 px-5 py-4 font-mono text-[11px] tracking-wider text-dim uppercase md:grid">
            <span />
            <span>Typical tokenized compute</span>
            <span className="text-iridescent">{BRAND.name}</span>
          </div>
          <ul>
            {ROWS.map(([k, them, us], i) => (
              <motion.li
                key={k}
                initial={{ opacity: 0, y: 8 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ delay: i * 0.05, type: "spring", stiffness: 260, damping: 30 }}
                className="rounded-2xl px-3.5 py-4 odd:bg-white/[0.025] md:grid md:grid-cols-[1.1fr_1fr_1fr] md:items-center md:gap-4 md:px-5"
              >
                <span className="block px-0.5 text-[14.5px] font-medium md:px-0">{k}</span>
                {/* Phones: the two answers side by side, ours lit up */}
                <div className="mt-2.5 grid grid-cols-2 gap-2 md:hidden">
                  <div className="rounded-xl border border-white/[0.06] px-3 py-2.5">
                    <div className="font-mono text-[9.5px] tracking-[0.14em] text-dim uppercase">Others</div>
                    <div className="mt-1.5 text-[13px] leading-snug text-dim">{them}</div>
                  </div>
                  <div className="rounded-xl border border-cyan/25 bg-cyan/[0.06] px-3 py-2.5 shadow-[0_0_24px_-10px_rgba(103,232,249,0.6)]">
                    <div className="flex items-center gap-1.5 font-mono text-[9.5px] tracking-[0.14em] text-cyan uppercase">
                      <Check />
                      {BRAND.name}
                    </div>
                    <div className="mt-1.5 text-[13px] leading-snug text-fg">{us}</div>
                  </div>
                </div>
                <span className="text-[13.5px] text-dim max-md:hidden">{them}</span>
                <span className="flex items-center gap-2 text-[13.5px] text-fg max-md:hidden">
                  <Check />
                  {us}
                </span>
              </motion.li>
            ))}
          </ul>
        </GlassCard>
      </Reveal>
    </section>
  );
}

export function FAQ() {
  const [open, setOpen] = useState<number | null>(0);
  return (
    <section id="faq" className="mx-auto max-w-[860px] scroll-mt-24 px-5 py-[72px] sm:px-8 sm:py-32">
      <SectionHeading eyebrow="FAQ" title={<>Questions, <Serif>answered.</Serif></>} />
      <Reveal delay={0.1} className="mt-9 md:mt-12">
        <ul className="space-y-2.5">
          {FAQS.map((f, i) => {
            const isOpen = open === i;
            return (
              <li key={f.q}>
                <div className={clsx("glass rounded-[22px] transition-colors duration-300", isOpen && "glass-strong")}>
                  <button
                    onClick={() => {
                      haptic(6);
                      setOpen(isOpen ? null : i);
                    }}
                    aria-expanded={isOpen}
                    className="flex w-full items-center justify-between gap-6 px-5 py-5 text-left sm:px-6"
                  >
                    <span className="text-[15.5px] font-medium tracking-[-0.015em] sm:text-[16.5px]">{f.q}</span>
                    <motion.span
                      animate={{ rotate: isOpen ? 45 : 0 }}
                      transition={{ type: "spring", stiffness: 400, damping: 26 }}
                      className="grid size-8 shrink-0 place-items-center rounded-full bg-white/[0.06]"
                    >
                      <svg viewBox="0 0 16 16" className="size-3.5" fill="none" aria-hidden>
                        <path d="M8 3v10M3 8h10" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                      </svg>
                    </motion.span>
                  </button>
                  <AnimatePresence initial={false}>
                    {isOpen && (
                      <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: "auto", opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ type: "spring", stiffness: 300, damping: 34 }}
                        className="overflow-hidden"
                      >
                        <p className="px-5 pb-6 text-[14.5px] leading-relaxed text-muted sm:px-6">{f.a}</p>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              </li>
            );
          })}
        </ul>
      </Reveal>
    </section>
  );
}

export function FinalCTA() {
  return (
    <section id="get-started" className="mx-auto max-w-[1200px] scroll-mt-24 px-5 pb-16 sm:px-8 sm:pb-28">
      <Reveal>
        <div className="glass relative overflow-hidden rounded-[32px] px-6 py-14 text-center sm:px-12 sm:py-24 md:rounded-[36px]">
          <div className="animate-spin-slow absolute top-1/2 left-1/2 size-[700px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[conic-gradient(from_0deg,transparent,rgba(103,232,249,0.25),rgba(167,139,250,0.25),transparent_70%)] blur-3xl" />
          <div className="relative">
            <h2 className="mx-auto max-w-[720px] text-[38px] leading-[1.02] font-semibold tracking-[-0.045em] text-balance sm:text-[60px]">
              Your next GPU is <Serif>one credit</Serif> away.
            </h2>
            <p className="mx-auto mt-5 max-w-[460px] text-[16px] leading-relaxed text-muted">
              Connect a wallet, grab some credits, and run anything. Start with a bonus when you connect your LLM key.
            </p>
            <div className="mt-9 flex flex-col items-center justify-center gap-3 sm:flex-row">
              <Button href="/app" size="lg" className="w-full sm:w-auto">
                Launch app <Arrow />
              </Button>
              <Button href="/docs" variant="glass" size="lg" className="w-full sm:w-auto">
                Read the docs
              </Button>
            </div>
          </div>
        </div>
      </Reveal>
    </section>
  );
}

// Footer links that have a real page. The rest stay on this page until their pages exist.
const LINKS: Record<string, string> = {
  "GPU rentals": "/docs/rent",
  "AI agents": "/docs/agents",
  Credits: "/docs/cc",
  Earn: "/docs/earn",
  Docs: "/docs",
  SDK: "/docs/sdk",
  Contracts: "/docs/contracts",
  Contact: "mailto:contact@unitary.cloud",
  Risk: "/docs/safety",
};

const COLS = [
  { t: "Product", l: ["GPU rentals", "AI agents", "Credits", "Earn"] },
  { t: "Developers", l: ["Docs", "SDK", "MCP server", "Contracts"] },
  { t: "Company", l: ["About", "Blog", "Careers", "Contact"] },
  { t: "Legal", l: ["Terms", "Privacy", "Acceptable use", "Risk"] },
];

export function Footer() {
  return (
    <footer className="mx-auto max-w-[1200px] px-5 pb-[calc(env(safe-area-inset-bottom)+104px)] sm:px-8 md:pb-[max(32px,env(safe-area-inset-bottom))]">
      <div className="hairline" />
      <div className="grid grid-cols-2 gap-x-6 gap-y-10 py-12 md:grid-cols-[1.4fr_repeat(4,1fr)] md:gap-y-12 md:py-14">
        <div className="col-span-2 md:col-span-1">
          <Logo />
          <p className="mt-4 max-w-[260px] text-[13.5px] leading-relaxed text-dim">
            One onchain credit for GPUs, agents and every AI workload.
          </p>
          <div className="mt-6 flex gap-2">
            {["X", "Discord", "GitHub"].map((s) => (
              <motion.a
                key={s}
                href="#top"
                whileTap={{ scale: 0.92 }}
                className="glass rounded-full px-3.5 py-2 text-[12px] text-muted transition-colors hover:text-fg"
              >
                {s}
              </motion.a>
            ))}
          </div>
        </div>
        {COLS.map((c) => (
          <div key={c.t}>
            <div className="text-[13px] font-medium">{c.t}</div>
            <ul className="mt-4 space-y-3">
              {c.l.map((l) => (
                <li key={l}>
                  <a href={LINKS[l] ?? "#top"} className="text-[13.5px] text-dim transition-colors hover:text-fg">
                    {l}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="hairline" />
      <div className="flex flex-col gap-3 py-7 text-[12px] text-dim md:flex-row md:items-center md:justify-between">
        <span>© 2026 {BRAND.name}. All rights reserved.</span>
        <span className="max-w-[560px] md:text-right">
          Compute Credits are prepaid compute, not an investment product. Not affiliated with Robinhood.
        </span>
      </div>
    </footer>
  );
}
