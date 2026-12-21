"use client";

import { motion, useReducedMotion } from "motion/react";
import { useEffect, useState } from "react";
import clsx from "clsx";
import { GlassCard } from "@/components/ui/GlassCard";
import { Reveal, SectionHeading, Serif } from "@/components/ui/Motion";
import { Carousel } from "@/components/ui/Carousel";

const rails = ["Robinhood Chain", "USDG", "Stock tokens", "Per-minute billing", "Onchain receipts", "24/7 agents"];

export function Rails() {
  return (
    <div className="mx-auto mt-16 max-w-[1200px] sm:px-8 md:mt-32">
      <div className="hairline" />
      {/* Phones: one moving line instead of a wrapped list */}
      <div className="relative overflow-hidden py-5 [mask-image:linear-gradient(90deg,transparent,#000_14%,#000_86%,transparent)] md:hidden">
        <ul className="animate-marquee flex w-max gap-8 pr-8 [animation-duration:28s]">
          {[...rails, ...rails].map((r, i) => (
            <li
              key={i}
              aria-hidden={i >= rails.length}
              className="flex items-center gap-2.5 whitespace-nowrap font-mono text-[11.5px] tracking-wide text-dim uppercase"
            >
              <span className="size-1 rounded-full bg-cyan/60" />
              {r}
            </li>
          ))}
        </ul>
      </div>
      <ul className="hidden flex-wrap items-center justify-center gap-x-8 gap-y-3 py-6 sm:gap-x-12 md:flex">
        {rails.map((r, i) => (
          <Reveal key={r} delay={i * 0.04} y={8}>
            <li className="flex items-center gap-2.5 whitespace-nowrap font-mono text-[12px] tracking-wide text-dim uppercase">
              <span className="size-1 rounded-full bg-white/30" />
              {r}
            </li>
          </Reveal>
        ))}
      </ul>
      <div className="hairline" />
    </div>
  );
}

const steps = [
  {
    n: "01",
    t: "Buy credits",
    d: "Pay with USDG or a stock token. Credits land in your wallet in one transaction at a fixed $0.01 each.",
    icon: (
      <path d="M4 7h16v10H4zM4 11h16M8 15h3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    ),
  },
  {
    n: "02",
    t: "Rent or deploy",
    d: "Spin up an H100 in seconds, or keep an AI agent running around the clock. Credits lock in escrow, billed by the minute.",
    icon: (
      <path
        d="M6 6h12v12H6zM9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4M10 10h4v4h-4z"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    ),
  },
  {
    n: "03",
    t: "Get a receipt",
    d: "Every job settles onchain with a public receipt. Stop anytime and unused credits return to your wallet instantly.",
    icon: (
      <path d="M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    ),
  },
];

function StepCard({ s }: { s: (typeof steps)[number] }) {
  return (
    <GlassCard className="h-full p-7" tilt>
      <div className="flex items-center justify-between">
        <span className="grid size-12 place-items-center rounded-2xl border border-white/10 bg-white/[0.04] text-fg">
          <svg viewBox="0 0 24 24" className="size-5" fill="none" aria-hidden>
            {s.icon}
          </svg>
        </span>
        <span className="font-mono text-[12px] text-dim">{s.n}</span>
      </div>
      <h3 className="mt-8 text-[21px] font-semibold tracking-[-0.025em]">{s.t}</h3>
      <p className="mt-2.5 text-[14.5px] leading-relaxed text-muted">{s.d}</p>
    </GlassCard>
  );
}

export function HowItWorks() {
  return (
    <section id="how" className="mx-auto max-w-[1200px] scroll-mt-24 px-5 py-[72px] sm:px-8 sm:py-32">
      <SectionHeading
        eyebrow="How it works"
        title={
          <>
            From wallet to GPU in <Serif>three</Serif> steps.
          </>
        }
        sub="No sign-up forms, no cards, no monthly plans. Your wallet is your account."
      />
      {/* Phones: swipe through the steps */}
      <Reveal delay={0.1} className="mt-9 md:hidden">
        <Carousel label="How it works">
          {steps.map((s) => (
            <StepCard key={s.n} s={s} />
          ))}
        </Carousel>
      </Reveal>
      <div className="relative mt-14 hidden gap-5 md:grid md:grid-cols-3">
        <div className="absolute top-[52px] right-[16%] left-[16%] h-px bg-gradient-to-r from-cyan/0 via-white/15 to-violet/0" />
        {steps.map((s, i) => (
          <Reveal key={s.n} delay={i * 0.1}>
            <StepCard s={s} />
          </Reveal>
        ))}
      </div>
    </section>
  );
}

function AgentLog() {
  const lines = [
    "› fetching market data…",
    "› calling llm (your key)",
    "› summary written",
    "› sleeping 60s",
    "› fetching market data…",
    "› 3 new signals found",
  ];
  const reduce = useReducedMotion();
  const [n, setN] = useState(3);
  useEffect(() => {
    if (reduce) return;
    const t = setInterval(() => setN((v) => v + 1), 1800);
    return () => clearInterval(t);
  }, [reduce]);
  const visible = Array.from({ length: 3 }, (_, i) => ({ k: n - 3 + i, text: lines[(n - 3 + i) % lines.length] }));
  return (
    <div className="mt-6 h-[84px] overflow-hidden rounded-2xl border border-white/[0.06] bg-black/30 px-4 py-3 font-mono text-[11.5px] leading-[20px] text-muted">
      {visible.map((l, i) => (
        <motion.div
          key={l.k}
          layout
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: i === 2 ? 1 : 0.55, y: 0 }}
          transition={{ type: "spring", stiffness: 300, damping: 30 }}
          className={clsx("truncate", i === 2 && "text-fg")}
        >
          {l.text}
        </motion.div>
      ))}
    </div>
  );
}

function GpuCard() {
  return (
    <GlassCard className="h-full p-6 sm:p-8">
      <div className="eyebrow">GPU rentals</div>
      <h3 className="mt-3 max-w-[420px] text-[24px] leading-tight font-semibold tracking-[-0.03em] sm:text-[28px]">
        H100s to 4090s. Billed by the minute.
      </h3>
      <p className="mt-3 max-w-[460px] text-[14.5px] leading-relaxed text-muted">
        SSH, Jupyter or your own container. If no GPU is free, nothing is charged.
      </p>
      <div className="mt-7 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        {[
          ["H100", "300"],
          ["A100", "168"],
          ["L40S", "108"],
          ["4090", "48"],
        ].map(([g, p]) => (
          <div
            key={g}
            className="rounded-2xl border border-white/[0.07] bg-white/[0.025] p-4 transition-colors duration-300 hover:border-cyan/30 hover:bg-cyan/[0.04]"
          >
            <div className="text-[13px] text-muted">{g}</div>
            <div className="mt-2 flex items-baseline gap-1">
              <span className="num text-[22px] font-semibold tracking-[-0.03em]">{p}</span>
              <span className="font-mono text-[11px] text-dim">CC/h</span>
            </div>
          </div>
        ))}
      </div>
    </GlassCard>
  );
}

function AgentCard() {
  return (
    <GlassCard className="h-full p-6 sm:p-8">
      <div className="flex items-center justify-between">
        <div className="eyebrow">AI agents</div>
        <span className="flex items-center gap-1.5 rounded-full bg-mint/10 px-2.5 py-1 font-mono text-[10.5px] text-mint">
          <span className="pulse-dot size-1.5 rounded-full bg-mint" />
          LIVE
        </span>
      </div>
      <h3 className="mt-3 text-[22px] leading-tight font-semibold tracking-[-0.03em]">Your agent, always on.</h3>
      <p className="mt-2 text-[14px] leading-relaxed text-muted">Deploy from a template or your own image. It runs 24/7.</p>
      <AgentLog />
    </GlassCard>
  );
}

function KeyCard() {
  return (
    <GlassCard className="h-full p-6 sm:p-8">
      <div className="eyebrow">Bring your key</div>
      <h3 className="mt-3 text-[22px] leading-tight font-semibold tracking-[-0.03em]">
        Connect an LLM key, get <span className="text-iridescent">bonus GPU credits</span>.
      </h3>
      <div className="mt-6 flex flex-col gap-2">
        {["OpenAI", "Anthropic", "OpenRouter"].map((p, i) => (
          <div
            key={p}
            className="flex items-center justify-between rounded-xl border border-white/[0.06] bg-white/[0.02] px-3.5 py-2.5 text-[13px]"
          >
            <span>{p}</span>
            <span className="font-mono text-[11px] text-dim">
              {i === 0 ? <span className="text-mint">✓ valid · ••••4f2a</span> : "connect"}
            </span>
          </div>
        ))}
      </div>
    </GlassCard>
  );
}

function EarnCard() {
  return (
    <GlassCard className="h-full p-6 sm:p-8">
      <div className="eyebrow">List your GPU</div>
      <h3 className="mt-3 text-[22px] leading-tight font-semibold tracking-[-0.03em]">Idle GPU? Make it earn.</h3>
      <p className="mt-2 text-[14px] leading-relaxed text-muted">
        Install the node agent and get paid in credits (+10% bonus) or USDG.
      </p>
      <div className="mt-6 flex items-end gap-1.5">
        {[30, 52, 41, 68, 59, 80, 74, 92].map((h, i) => (
          <motion.div
            key={i}
            initial={{ height: 0 }}
            whileInView={{ height: h }}
            viewport={{ once: true }}
            transition={{ type: "spring", stiffness: 120, damping: 16, delay: 0.1 + i * 0.05 }}
            className="flex-1 rounded-t-md bg-gradient-to-t from-violet/30 to-cyan/70"
          />
        ))}
      </div>
    </GlassCard>
  );
}

function TransferCard() {
  return (
    <GlassCard className="h-full p-6 sm:p-8">
      <div className="eyebrow">Transferable</div>
      <h3 className="mt-3 text-[22px] leading-tight font-semibold tracking-[-0.03em]">Send compute like a message.</h3>
      <p className="mt-2 text-[14px] leading-relaxed text-muted">
        Fund a teammate, a friend or an agent wallet. They connect and start renting.
      </p>
      <div className="mt-6 flex items-center gap-3">
        <div className="grid size-10 place-items-center rounded-full bg-cyan/15 font-mono text-[11px] text-cyan">you</div>
        <div className="relative h-px flex-1 overflow-hidden bg-white/10">
          <motion.div
            className="absolute inset-y-0 w-10 bg-gradient-to-r from-transparent via-cyan to-transparent"
            animate={{ left: ["-20%", "110%"] }}
            transition={{ duration: 2.2, repeat: Infinity, ease: "easeInOut" }}
          />
        </div>
        <div className="rounded-full border border-white/10 px-3 py-1.5 font-mono text-[11px]">2,000 CC</div>
        <div className="relative h-px flex-1 overflow-hidden bg-white/10">
          <motion.div
            className="absolute inset-y-0 w-10 bg-gradient-to-r from-transparent via-violet to-transparent"
            animate={{ left: ["-20%", "110%"] }}
            transition={{ duration: 2.2, repeat: Infinity, ease: "easeInOut", delay: 1.1 }}
          />
        </div>
        <div className="grid size-10 place-items-center rounded-full bg-violet/15 font-mono text-[11px] text-violet">agent</div>
      </div>
    </GlassCard>
  );
}

export function Bento() {
  return (
    <section id="product" className="mx-auto max-w-[1200px] scroll-mt-24 px-5 py-[72px] sm:px-8 sm:py-32">
      <SectionHeading
        eyebrow="Product"
        title={
          <>
            One credit. <Serif>Everything</Serif> AI runs on.
          </>
        }
        sub="Other platforms make you juggle a token per GPU and per expiry. Here, one credit covers it all."
      />

      {/* Phones: the headline card, then the rest as a swipe deck */}
      <div className="mt-9 md:hidden">
        <Reveal>
          <GpuCard />
        </Reveal>
        <Reveal delay={0.08} className="mt-3">
          <Carousel label="What one credit covers" itemClassName="w-[86%]">
            <AgentCard />
            <KeyCard />
            <EarnCard />
            <TransferCard />
          </Carousel>
        </Reveal>
      </div>

      <div className="mt-14 hidden grid-cols-6 gap-5 md:grid">
        <Reveal className="col-span-4">
          <GpuCard />
        </Reveal>
        <Reveal className="col-span-2" delay={0.08}>
          <AgentCard />
        </Reveal>
        <Reveal className="col-span-2" delay={0.04}>
          <KeyCard />
        </Reveal>
        <Reveal className="col-span-2" delay={0.08}>
          <EarnCard />
        </Reveal>
        <Reveal className="col-span-2" delay={0.12}>
          <TransferCard />
        </Reveal>
      </div>
    </section>
  );
}
