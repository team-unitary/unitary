"use client";

import { AnimatePresence, motion, useInView, useReducedMotion } from "motion/react";
import clsx from "clsx";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { haptic } from "@/components/ui/Button";
import { Badge, Icon, Pill, Reveal, Section, Title, Toggle, ease, soft, type IconName } from "./kit";
import { HubScene, PayScene } from "./Iso";
import { AppWindow } from "./Top";

/** Advances an index on a timer while the block is on screen, until the visitor takes over. */
function useAutoStep(count: number, ms: number) {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { margin: "-25% 0px -25% 0px" });
  const reduce = useReducedMotion();
  const [i, setI] = useState(0);
  const [held, setHeld] = useState(false);
  const running = inView && !held && !reduce;
  useEffect(() => {
    if (!running) return;
    const t = setTimeout(() => setI((v) => (v + 1) % count), ms);
    return () => clearTimeout(t);
  }, [running, i, count, ms]);
  const pick = (n: number) => {
    haptic(6);
    setHeld(true);
    setI(n);
  };
  return { ref, i, pick, running };
}

/* ------------------------- One credit, every workload ------------------------- */

const USES: Array<{ t: string; d: string; icon: IconName }> = [
  { t: "GPU rentals", d: "H100s to 4090s by the minute, with SSH and Jupyter.", icon: "gpu" },
  { t: "AI agents, 24/7", d: "Keep a container online with auto-renew and alerts.", icon: "agent" },
  { t: "Model hosting", d: "Run open models like DeepSeek, Llama, Qwen and Mistral.", icon: "model" },
  { t: "Send credits", d: "Fund a teammate or an agent wallet in one transfer.", icon: "send" },
];

function Row({ k, v, tone }: { k: ReactNode; v: ReactNode; tone?: "fg" }) {
  return (
    <div className="flex items-center justify-between gap-4 py-2.5 text-[13.5px]">
      <span className="text-lp-muted">{k}</span>
      <span className={clsx("num", tone ? "text-lp-fg" : "text-lp-muted")}>{v}</span>
    </div>
  );
}

function Meter({ pct }: { pct: number }) {
  return (
    <div className="h-1.5 overflow-hidden rounded-full bg-white/[0.08]">
      <motion.div
        className="h-full rounded-full bg-lp-blue"
        initial={{ width: 0 }}
        whileInView={{ width: `${pct}%` }}
        viewport={{ once: true }}
        transition={{ duration: 1.4, ease }}
      />
    </div>
  );
}

function UsePanel({ i }: { i: number }) {
  if (i === 0)
    return (
      <>
        <div className="flex items-center justify-between">
          <div>
            <div className="font-display text-[20px] font-medium tracking-[-0.03em]">H100 SXM</div>
            <div className="text-[12.5px] text-lp-dim">Job #48213 · US-East</div>
          </div>
          <Pill tone="ok">Running</Pill>
        </div>
        <div className="mt-4 truncate rounded-xl bg-white/[0.04] px-3.5 py-3 font-mono text-[12px] text-lp-muted">
          <span className="text-lp-sky">$</span> ssh root@gpu-48213.unitary.cloud -p 22014
        </div>
        <div className="mt-4">
          <div className="mb-2 flex justify-between text-[12.5px] text-lp-dim">
            <span>74 of 120 minutes used</span>
            <span className="num">5 CC / min</span>
          </div>
          <Meter pct={62} />
        </div>
        <div className="mt-3 divide-y divide-lp-line">
          <Row k="Burned so far" v="370 CC" tone="fg" />
          <Row k="Back to you on stop" v="230 CC" tone="fg" />
        </div>
      </>
    );
  if (i === 1)
    return (
      <>
        <div className="flex items-center justify-between">
          <div>
            <div className="font-display text-[20px] font-medium tracking-[-0.03em]">research-agent</div>
            <div className="text-[12.5px] text-lp-dim">ghcr.io/you/agent:latest</div>
          </div>
          <Pill tone="ok">Online 14d 6h</Pill>
        </div>
        <div className="mt-4 space-y-1.5 rounded-xl bg-white/[0.04] px-3.5 py-3 font-mono text-[12px] text-lp-muted">
          <div>› fetching market data…</div>
          <div>› 3 tools called, 1 report written</div>
          <div className="text-lp-fg">
            › sleeping until 09:00 UTC<span className="lp-caret text-lp-sky">▍</span>
          </div>
        </div>
        <div className="mt-3 divide-y divide-lp-line">
          <Row k="Auto-renew" v="On, from wallet" tone="fg" />
          <Row k="Low-balance alert" v="Under 500 CC" tone="fg" />
          <Row k="LLM key" v="Injected at start" tone="fg" />
        </div>
      </>
    );
  if (i === 2)
    return (
      <>
        <div className="text-[12.5px] text-lp-dim">Open models, on a GPU you rent</div>
        <ul className="mt-3 space-y-1.5">
          {[
            ["DeepSeek", "RTX 4090 · 24 GB", "Serving"],
            ["Llama", "L40S · 48 GB", "Serving"],
            ["Qwen", "A100 · 80 GB", "Ready"],
            ["Mistral", "RTX 5090 · 32 GB", "Ready"],
          ].map(([m, g, s]) => (
            <li key={m} className="flex items-center gap-3 rounded-xl bg-white/[0.04] px-3.5 py-3">
              <span className="grid size-8 place-items-center rounded-lg bg-white/[0.06] text-lp-muted">
                <Icon name="model" className="size-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[14px]">{m}</span>
                <span className="block text-[12px] text-lp-dim">{g}</span>
              </span>
              <Pill tone={s === "Serving" ? "ok" : "dim"}>{s}</Pill>
            </li>
          ))}
        </ul>
      </>
    );
  return (
    <>
      <div className="text-[12.5px] text-lp-dim">Send compute like a message</div>
      <div className="mt-3 flex items-center gap-3">
        <div className="flex-1 rounded-xl bg-white/[0.04] px-3.5 py-3">
          <div className="text-[11.5px] text-lp-dim">From</div>
          <div className="font-mono text-[13px]">0x71C4…9A3f</div>
        </div>
        <motion.span animate={{ x: [0, 4, 0] }} transition={{ duration: 1.8, repeat: Infinity, ease: "easeInOut" }} className="text-lp-sky">
          <Icon name="send" />
        </motion.span>
        <div className="flex-1 rounded-xl bg-white/[0.04] px-3.5 py-3">
          <div className="text-[11.5px] text-lp-dim">To</div>
          <div className="font-mono text-[13px]">0x3E9b…51d0</div>
        </div>
      </div>
      <div className="mt-5 text-center">
        <div className="num font-display text-[44px] leading-none font-medium tracking-[-0.04em]">2,000</div>
        <div className="mt-1.5 text-[13px] text-lp-muted">CC · worth $20.00 of compute</div>
      </div>
      <div className="mt-5 divide-y divide-lp-line">
        <Row k="Arrives" v="In one transaction" tone="fg" />
        <Row k="They can" v="Rent right away" tone="fg" />
      </div>
    </>
  );
}

export function Uses() {
  const { ref, i, pick } = useAutoStep(USES.length, 4200);
  return (
    <Section id="product" className="px-5 py-16 sm:px-8 sm:py-24 lg:px-[34px]">
      <div ref={ref} className="grid items-center gap-5 [&>*]:min-w-0 lg:grid-cols-[1.05fr_1fr] lg:gap-16">
        <div>
          <Title
            a="One credit"
            b="every AI workload"
            sub="Unitary sells one universal compute credit, CC. It has a fixed price, lives in your wallet and pays for everything on the platform, so you never juggle a token per GPU."
          />
          <div className="mt-7 grid grid-cols-2 gap-1.5 sm:mt-8">
            {USES.map((u, n) => (
              <Reveal key={u.t} delay={0.05 * n}>
                <button
                  type="button"
                  onClick={() => pick(n)}
                  aria-pressed={i === n}
                  className="relative block h-full w-full rounded-2xl px-3.5 py-3 text-left sm:px-[18px] sm:py-4"
                >
                  {i === n && (
                    <motion.span
                      layoutId="lp-use"
                      transition={soft}
                      className="absolute inset-0 rounded-2xl bg-white/[0.06] shadow-[inset_0_0_0_1px_rgba(255,255,255,0.07)]"
                    />
                  )}
                  <span className={clsx("relative block font-display text-[16px] font-medium sm:text-[19px] tracking-[-0.03em] transition-colors duration-500", i === n ? "text-lp-fg" : "text-lp-dim")}>
                    {u.t}
                  </span>
                  <span className={clsx("relative mt-1.5 block text-[14.5px] leading-[1.45] max-sm:hidden transition-colors duration-500", i === n ? "text-lp-muted" : "text-lp-dim/80")}>
                    {u.d}
                  </span>
                </button>
              </Reveal>
            ))}
          </div>
        </div>

        <Reveal delay={0.1}>
          <div className="lp-card lp-glow p-3 sm:p-6">
            <div className="lp-inset min-h-[372px] p-5 sm:p-6">
              <div className="mb-5 flex items-center gap-2.5 text-[13px] text-lp-muted">
                <span className="grid size-7 place-items-center rounded-lg bg-lp-blue text-white">
                  <Icon name={USES[i].icon} className="size-4" />
                </span>
                {USES[i].t}
              </div>
              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={i}
                  initial={{ opacity: 0, y: 10, filter: "blur(6px)" }}
                  animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
                  exit={{ opacity: 0, y: -8, filter: "blur(6px)" }}
                  transition={{ duration: 0.35, ease }}
                >
                  <UsePanel i={i} />
                </motion.div>
              </AnimatePresence>
            </div>
          </div>
        </Reveal>
      </div>
    </Section>
  );
}

/* ------------------------------ The app, and its parts ------------------------------ */

function Card({
  icon,
  title,
  text,
  children,
  className,
  glow,
  delay = 0,
}: {
  icon: IconName;
  title: string;
  text: string;
  children: ReactNode;
  className?: string;
  glow?: boolean;
  delay?: number;
}) {
  return (
    <Reveal delay={delay} className={clsx("max-md:h-full", className)}>
      <div className={clsx("lp-card flex h-full flex-col p-6 sm:p-7", glow && "lp-glow")}>
        <Badge name={icon} />
        <h3 className="mt-5 font-display text-[21px] font-medium tracking-[-0.03em]">{title}</h3>
        <p className="mt-2 max-w-[440px] text-[14.5px] leading-[1.5] text-lp-muted">{text}</p>
        <div className="mt-auto pt-7">{children}</div>
      </div>
    </Reveal>
  );
}

function Countdown() {
  const reduce = useReducedMotion();
  const [s, setS] = useState(120);
  useEffect(() => {
    if (reduce) return;
    const t = setInterval(() => setS((v) => (v <= 1 ? 120 : v - 1)), 1000);
    return () => clearInterval(t);
  }, [reduce]);
  return (
    <span className="num">
      {Math.floor(s / 60)}:{String(s % 60).padStart(2, "0")}
    </span>
  );
}

/** On phones the small cards sit side by side and are swiped through. */
const DECK = "max-md:w-[84%] max-md:shrink-0 max-md:snap-center";

const TOKENS: Array<[string, string]> = [
  ["USDG", "1 = 100 CC"],
  ["ETH", "Swapped at checkout"],
  ["TSLA", "Stock token"],
  ["NVDA", "Stock token"],
  ["GOOGL", "Stock token"],
];

const KEYS = ["OpenAI", "Anthropic", "OpenRouter", "Google", "Groq"];

const RECEIPTS = [
  ["#48213", "H100 SXM", "74 min", "370 CC", "0x9f3a…c21e"],
  ["#48212", "RTX 4090", "31 min", "25 CC", "0x51b0…77ad"],
  ["#48211", "A100", "126 min", "353 CC", "0xe2c9…04f8"],
  ["#48210", "L40S", "58 min", "105 CC", "0x7a16…b9d3"],
];

function Switches() {
  const [v, setV] = useState([true, true, false]);
  const labels = ["Auto-renew from wallet", "Low-balance alerts", "Stop when credits run out"];
  return (
    <div className="lp-inset px-5 py-2">
      {labels.map((l, n) => (
        <div key={l} className="flex items-center justify-between gap-4 py-3 text-[14px]">
          <span>{l}</span>
          <Toggle on={v[n]} label={l} onChange={(x) => setV((p) => p.map((q, k) => (k === n ? x : q)))} />
        </div>
      ))}
    </div>
  );
}

export function Showcase() {
  return (
    <Section className="px-3 py-16 sm:px-8 sm:py-24 lg:px-[34px]">
      <Title
        center
        eyebrow="The app"
        a="Everything you need,"
        b="in one wallet"
        sub="Sign in with your wallet, no email and no card. Try the rent screen below: it works the same way in the app."
        className="max-w-[760px] px-2"
      />
      <Reveal delay={0.1} y={40} className="mt-10 sm:mt-14">
        <AppWindow />
      </Reveal>

      <div className="mt-3 grid gap-3 md:grid-cols-3">
        <Card
          glow
          className="md:col-span-2"
          icon="review"
          title="Review before you sign"
          text="Pick a token and an amount. You see the locked price, the credits and the guaranteed minimum before anything is signed. If the price moves too far, the transaction reverts and you keep the token."
        >
          <div className="lp-inset mx-auto max-w-[560px] p-5">
            <div className="flex items-center justify-between text-[12.5px] text-lp-dim">
              <span>Quote</span>
              <span className="flex items-center gap-1.5">
                <span className="size-1.5 rounded-full bg-lp-ok" />
                Locked for <Countdown />
              </span>
            </div>
            <div className="mt-3 flex items-end justify-between gap-4">
              <div>
                <div className="text-[12.5px] text-lp-muted">You pay</div>
                <div className="num font-display text-[26px] font-medium tracking-[-0.03em]">0.5 TSLA</div>
              </div>
              <Icon name="send" className="mb-2 text-lp-sky" />
              <div className="text-right">
                <div className="text-[12.5px] text-lp-muted">You get</div>
                <div className="num font-display text-[26px] font-medium tracking-[-0.03em]">
                  21,430 <span className="text-[15px] text-lp-muted">CC</span>
                </div>
              </div>
            </div>
            <div className="mt-3 divide-y divide-lp-line border-t border-lp-line">
              <Row k="Guaranteed minimum" v="21,323 CC" tone="fg" />
              <Row k="Price impact" v="0.04%" tone="fg" />
              <Row k="That buys" v="71 hours of H100" tone="fg" />
            </div>
          </div>
        </Card>

        <div className="no-scrollbar flex snap-x snap-mandatory gap-3 overflow-x-auto max-md:-mx-3 max-md:px-3 md:contents">
        <Card delay={0.06} className={DECK} icon="coins" title="Pay with anything" text="USDG, ETH or Robinhood stock tokens. The swap and the credits happen in one transaction.">
          <div className="lp-inset px-5 py-2">
            {TOKENS.map(([t, d], n) => (
              <div key={t} className="flex items-center justify-between gap-3 py-2.5 text-[14px]">
                <span className="flex items-center gap-2.5">
                  <span className={clsx("size-2 rounded-full", n === 0 ? "bg-lp-blue" : "bg-white/30")} />
                  {t}
                </span>
                <Pill>{d}</Pill>
              </div>
            ))}
          </div>
        </Card>

        <Card className={DECK} icon="clock" title="Billed by the minute" text="Every started minute is metered and settled onchain every 15 minutes.">
          <div className="lp-inset p-5">
            <div className="mb-2.5 flex justify-between text-[12.5px] text-lp-dim">
              <span>Next settlement</span>
              <span className="num">9 of 15 min</span>
            </div>
            <Meter pct={60} />
            <div className="mt-4 flex items-center justify-between text-[14px]">
              <span className="text-lp-muted">This window</span>
              <span className="num">45 CC</span>
            </div>
          </div>
        </Card>

        <Card delay={0.06} className={DECK} icon="renew" title="Runs while you sleep" text="Top up from your wallet automatically and hear about it before a balance runs low.">
          <Switches />
        </Card>

        <Card delay={0.12} className={DECK} icon="key" title="Bring your LLM key" text="Connect a key once. It is encrypted and only opened inside your own container.">
          <div className="lp-inset px-5 py-2">
            {KEYS.slice(0, 4).map((k, n) => (
              <div key={k} className="flex items-center justify-between gap-3 py-2.5 text-[14px]">
                <span className="flex items-center gap-2.5 text-lp-fg">
                  <Icon name="lock" className="size-4 text-lp-dim" />
                  {k}
                </span>
                {n === 0 ? <Pill tone="blue">+500 CC bonus</Pill> : <Pill>Supported</Pill>}
              </div>
            ))}
          </div>
        </Card>

        <Card className={DECK} icon="shield" title="Your credits stay yours" text="Refund rules live in the contract, not in a support inbox.">
          <div className="lp-inset space-y-1.5 p-2.5">
            {[
              ["Machine never starts", "Full refund"],
              ["You stop early", "Unused minutes back"],
              ["Silent for 30 minutes", "Force close"],
            ].map(([a, b]) => (
              <div key={a} className="flex items-center justify-between gap-2 rounded-xl bg-white/[0.04] px-3.5 py-3 text-[13px]">
                <span>{a}</span>
                <span className="flex items-center gap-2 text-right text-lp-muted">
                  <span className="text-lp-dim">→</span>
                  {b}
                </span>
              </div>
            ))}
          </div>
        </Card>

        </div>
        <Card
          glow
          delay={0.06}
          className="md:col-span-2"
          icon="receipt"
          title="A public receipt for every job"
          text="Each job ends with an onchain receipt: the GPU, the minutes and the credits burned. Anyone can check it."
        >
          <div className="lp-inset mx-auto max-w-[620px] p-2.5">
            <div className="flex items-center justify-between px-2.5 pt-1 pb-2 text-[11.5px] text-lp-dim">
              <span>Receipts</span>
              <span>Sample data</span>
            </div>
            {RECEIPTS.map((r, n) => (
              <div key={r[0]} className={clsx("flex items-center gap-3 rounded-xl px-2.5 py-2.5 text-[13px]", n === 0 && "bg-white/[0.05]")}>
                <span className="num w-[52px] text-lp-dim">{r[0]}</span>
                <span className="min-w-0 flex-1 truncate">{r[1]}</span>
                <span className="num hidden text-lp-muted sm:block">{r[2]}</span>
                <span className="num w-[60px] text-right">{r[3]}</span>
                <span className="hidden font-mono text-[11.5px] text-lp-sky sm:block">{r[4]}</span>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </Section>
  );
}

/* ------------------------------ How a rental moves ------------------------------ */

const STEPS = [
  { t: "Buy credits", d: "Pay with USDG, ETH or a stock token. Credits land in your wallet in the same transaction, at $0.01 each." },
  { t: "Lock in escrow", d: "Pick a GPU and the minutes to prepay. The credits are locked in the JobEscrow contract, not held by us." },
  { t: "Machine starts", d: "The machine boots on the provider and you get SSH and Jupyter. If it never starts, the job is cancelled and fully refunded." },
  { t: "Metered by the minute", d: "Each started minute is counted. Every 15 minutes the used credits are settled and burned onchain." },
  { t: "Stop and refund", d: "Stop whenever you like. Unused credits go straight back to your wallet and a public receipt is written." },
];

export function Flow() {
  const { ref, i, pick, running } = useAutoStep(STEPS.length, 5200);
  return (
    <Section>
      <div className="px-5 pt-16 pb-10 sm:px-8 sm:pt-24 sm:pb-12 lg:px-[34px]">
        <Title
          a="From wallet to GPU"
          b="with nothing held in between"
          sub="A rental is a handful of contract calls. Your credits sit in escrow while the machine runs and come back the moment you stop."
        />
      </div>
      <div ref={ref} className="grid border-t border-lp-line lg:grid-cols-[minmax(0,392px)_1fr]">
        <ol className="lg:border-r lg:border-lp-line">
          {STEPS.map((s, n) => {
            const on = i === n;
            return (
              <li key={s.t} className="relative border-b border-lp-line last:border-b-0 ">
                <button type="button" onClick={() => pick(n)} aria-expanded={on} className="block w-full px-5 py-[22px] text-left sm:px-8 lg:px-[34px]">
                  <span className="flex items-center gap-3">
                    <span className={clsx("num font-mono text-[12px] transition-colors duration-500", on ? "text-lp-sky" : "text-lp-dim")}>0{n + 1}</span>
                    <span className={clsx("font-display text-[21px] font-medium tracking-[-0.035em] transition-colors duration-500", on ? "text-lp-fg" : "text-lp-dim")}>
                      {s.t}
                    </span>
                  </span>
                  <AnimatePresence initial={false}>
                    {on && (
                      <motion.span
                        key="d"
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: "auto", opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.5, ease }}
                        className="block overflow-hidden"
                      >
                        <span className="block pt-3 pb-1 text-[14.5px] leading-[1.5] text-lp-muted">{s.d}</span>
                      </motion.span>
                    )}
                  </AnimatePresence>
                </button>
                {on && (
                  <motion.span
                    key={`${n}-${running}`}
                    aria-hidden
                    className="absolute bottom-[-1px] left-0 h-px w-full origin-left bg-lp-fg"
                    initial={{ scaleX: running ? 0 : 0.4 }}
                    animate={{ scaleX: running ? 1 : 0.4 }}
                    transition={running ? { duration: 5.2, ease: "linear" } : { duration: 0.4 }}
                  />
                )}
              </li>
            );
          })}
        </ol>
        <div className="relative flex items-center justify-center p-4 max-lg:order-first max-lg:border-b max-lg:border-lp-line sm:p-10">
          <div className="relative w-full max-w-[660px]">
            <span aria-hidden className="lp-plus -top-1 -left-1 opacity-50" />
            <span aria-hidden className="lp-plus -top-1 -right-1 opacity-50" />
            <span aria-hidden className="lp-plus -bottom-1 -left-1 opacity-50" />
            <span aria-hidden className="lp-plus -right-1 -bottom-1 opacity-50" />
            <div className="border border-lp-line/60 p-2 sm:p-6">
              <HubScene step={i} />
            </div>
          </div>
        </div>
      </div>
    </Section>
  );
}

/* ------------------------------------ Numbers ------------------------------------ */

const STATS = [
  ["$0.01", "per credit, fixed"],
  ["1 min", "billing unit"],
  ["15 min", "onchain settlement"],
  ["30 min", "to force close, always"],
];

export function Stats() {
  return (
    <>
      <Section className="px-5 py-14 text-center sm:py-[72px]">
        <h2 className="font-display text-[30px] leading-[1.1] font-medium tracking-[-0.045em] sm:text-[44px]">
          <span>Numbers set in the contracts, </span>
          <span className="text-lp-dim">not in a pitch</span>
        </h2>
      </Section>
      <Section>
        <ul className="grid grid-cols-2 lg:grid-cols-4">
          {STATS.map(([v, l], n) => (
            <li
              key={l}
              className={clsx(
                "border-lp-line px-4 py-9 text-center sm:py-11",
                n % 2 === 0 && "border-r",
                n < 2 && "max-lg:border-b",
                n === 1 && "lg:border-r",
              )}
            >
              <Reveal delay={0.06 * n}>
                <div className="num font-display text-[38px] leading-none font-bold tracking-[-0.03em] sm:text-[48px]">{v}</div>
                <div className="mt-3 text-[14px] text-lp-muted">{l}</div>
              </Reveal>
            </li>
          ))}
        </ul>
      </Section>
    </>
  );
}

/* --------------------------------- Pay and run --------------------------------- */

export function Pay() {
  return (
    <Section className="overflow-hidden px-3 pt-16 pb-6 sm:px-8 sm:pt-24">
      <Title
        center
        eyebrow="Payments and supply"
        a="Pay with what you hold,"
        b="run where it is cheapest"
        sub="Stock tokens are swapped to USDG and turned into credits inside your own transaction, so the platform never holds them. GPUs come from Unitary datacenters and community machines."
        className="max-w-[820px] px-2"
      />
      <Reveal delay={0.1} y={30} className="mx-auto mt-4 max-w-[940px]">
        <div className="max-sm:-mx-[12%]">
          <PayScene />
        </div>
      </Reveal>
    </Section>
  );
}
