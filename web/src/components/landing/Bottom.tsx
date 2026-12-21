"use client";

import { AnimatePresence, motion } from "motion/react";
import clsx from "clsx";
import { useState, type ReactNode } from "react";
import { BRAND, FAQS, SOCIAL, SUPPLIER_RATES, TOKEN } from "@/lib/site";
import { haptic } from "@/components/ui/Button";
import { Arrow, Btn, Icon, Pill, Reveal, Section, Title, Toggle, TokenBar, UntrBurned, Words, ease, soft, type IconName } from "./kit";
import { BigMark } from "./Iso";
import { Stars } from "./Stars";
import { Logo } from "./Top";

/* ------------------------------------ Pricing ------------------------------------ */

const PLANS = [
  {
    name: "Community GPUs",
    text: "Verified machines listed by people like you. The lowest price per hour.",
    cc: 40,
    from: "RTX 4090",
    cta: "Browse community GPUs",
    items: ["RTX 4090 and RTX 5090", "Benchmarked before listing", "Monitored and spot-checked", "Billed by the minute", "Unused minutes refunded"],
  },
  {
    name: "Datacenter GPUs",
    text: "Provider hardware from RunPod and Shadeform for work that has to stay up.",
    cc: 48,
    from: "RTX 4090",
    tag: "Most popular",
    cta: "Rent a GPU",
    items: ["RTX 4090, L40S and A100", "SSH and Jupyter access", "Auto-renew from your wallet", "Sensitive workloads stay on provider hardware", "Full refund if a machine never starts", "Onchain receipt for every job"],
  },
  {
    name: "H100 class",
    text: "80 GB of VRAM for training and large models, or an agent that never sleeps.",
    cc: 300,
    from: "H100 SXM",
    cta: "Start an H100",
    items: ["H100 SXM, 80 GB", "Your own container image", "24/7 agent hosting", "LLM key injected at start", "Low-balance alerts", "Trustless force close after 30 minutes"],
  },
];

export function Pricing() {
  const [inCC, setInCC] = useState(false);
  return (
    <Section id="pricing">
      <div className="grid items-end gap-5 px-5 pt-16 pb-10 sm:px-8 sm:pt-24 sm:pb-14 lg:grid-cols-[1fr_auto] lg:px-[34px]">
        <Title a="Simple transparent" b="pricing" />
        <Reveal delay={0.1}>
          <p className="max-w-[360px] text-[15px] leading-[1.5] text-lp-muted">
            Provider cost plus a flat 20%. Priced in credits, billed by the minute, with no plans and no monthly fee.
          </p>
          <label className="mt-4 flex w-fit cursor-pointer items-center gap-3 text-[14px] text-lp-fg">
            <Toggle on={inCC} onChange={setInCC} label="Show prices in credits" />
            Show prices in credits
          </label>
        </Reveal>
      </div>
      <div className="grid border-t border-lp-line lg:grid-cols-3">
        {PLANS.map((p, n) => (
          <Reveal
            key={p.name}
            delay={0.07 * n}
            className={clsx("relative border-lp-line max-lg:border-b max-lg:last:border-b-0", n < 2 && "lg:border-r", p.tag && "bg-white/[0.025]")}
          >
            {p.tag && <div aria-hidden className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-lp-sky to-transparent" />}
            <div className="px-5 pt-7 sm:px-8 lg:px-[34px]">
              <div className="flex items-center justify-between gap-3">
                <h3 className="font-display text-[22px] font-medium tracking-[-0.03em]">{p.name}</h3>
                {p.tag && <Pill tone="blue">{p.tag.toUpperCase()}</Pill>}
              </div>
              <p className="mt-2.5 min-h-[44px] max-w-[320px] text-[14.5px] leading-[1.5] text-lp-muted">{p.text}</p>
            </div>
            <div className="mt-5 border-t border-lp-line px-5 pt-6 sm:px-8 lg:px-[34px]">
              <div className="flex items-baseline gap-2">
                <span className="text-[13px] text-lp-dim">from</span>
                <span className="relative inline-flex h-[52px] items-center overflow-hidden font-sans text-[44px] leading-none tracking-[-0.03em]">
                  <AnimatePresence mode="popLayout" initial={false}>
                    <motion.span
                      key={String(inCC)}
                      className="num"
                      initial={{ y: 26, opacity: 0, filter: "blur(6px)" }}
                      animate={{ y: 0, opacity: 1, filter: "blur(0px)" }}
                      exit={{ y: -26, opacity: 0, filter: "blur(6px)" }}
                      transition={{ duration: 0.4, ease }}
                    >
                      {inCC ? p.cc : `$${(p.cc * BRAND.usdPerCredit).toFixed(2)}`}
                    </motion.span>
                  </AnimatePresence>
                </span>
                <span className="text-[15px] text-lp-muted">{inCC ? "CC / hour" : "/ hour"}</span>
              </div>
              <p className="mt-3 text-[14.5px] text-lp-muted">
                {p.from} · {(p.cc / 60).toFixed(2)} CC per minute
              </p>
              <Btn href="/app" variant={p.tag ? "solid" : "line"} className="mt-5 w-full">
                {p.cta} <Arrow />
              </Btn>
            </div>
            <div className="px-5 pt-9 pb-9 sm:px-8 lg:px-[34px]">
              <div className="text-[17px] font-medium tracking-[-0.01em]">What&apos;s included:</div>
              <ul className="mt-3">
                {p.items.map((it) => (
                  <li key={it} className="flex items-center gap-3 border-b border-lp-line py-3 text-[14.5px] text-lp-muted last:border-b-0">
                    <span className="grid size-[18px] shrink-0 place-items-center rounded-full text-lp-fg shadow-[inset_0_0_0_1px_rgba(255,255,255,0.3)]">
                      <Icon name="check" className="size-3" />
                    </span>
                    {it}
                  </li>
                ))}
              </ul>
            </div>
          </Reveal>
        ))}
      </div>
      <p className="border-t border-lp-line px-5 py-4 text-center text-[12.5px] text-lp-dim">
        Indicative rates. Live prices follow provider quotes and are locked when your job starts.
      </p>
    </Section>
  );
}

/* ----------------------------------- Developers ----------------------------------- */

const slug = BRAND.name.toLowerCase();

const SNIPPETS: Record<string, string> = {
  "TypeScript SDK": `import { Unitary } from "@${slug}/sdk";

// Your agent holds its own wallet. We never see the key.
const ${slug} = new Unitary({ api: "https://api.${slug}.cloud", wallet });
await ${slug}.signIn();                // one signature, no gas

const [gpu] = await ${slug}.listings();
const { jobId } = await ${slug}.rent({ listingId: gpu.listingId, minutes: 120 });

const { ssh } = await ${slug}.waitUntilRunning(jobId);
// ...train, infer, run your agent...

await ${slug}.stop(jobId);             // unused credits refund`,
  MCP: `{
  "mcpServers": {
    "${slug}": {
      "url": "https://${slug}.cloud/mcp"
    }
  }
}

// No install, no key. Then ask your agent:
// "What is the cheapest GPU with 24 GB right now?"
// "How much would 8 hours on an H100 cost?"`,
  cURL: `# Public price feed, no key needed
curl https://api.${slug}.cloud/v1/listings

# Quote a job: 60 minutes on one listing
curl -X POST https://api.${slug}.cloud/v1/quote \\
  -H "content-type: application/json" \\
  -d '{ "listingId": "0x...", "minutes": 60 }'`,
};

function highlight(code: string): ReactNode[] {
  const re =
    /(\/\/.*$|#.*$)|("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`[^`]*`)|\b(import|from|const|await|new|return|curl)\b|\b(\d+)\b/gm;
  const out: ReactNode[] = [];
  let last = 0;
  let m: RegExpExecArray | null;
  let k = 0;
  while ((m = re.exec(code))) {
    if (m.index > last) out.push(code.slice(last, m.index));
    const [full, comment, str, kw, num] = m;
    const cls = comment ? "text-lp-dim" : str ? "text-lp-ok" : kw ? "text-lp-sky" : num ? "text-[#f0b775]" : "";
    out.push(
      <span key={k++} className={cls}>
        {full}
      </span>,
    );
    last = m.index + full.length;
  }
  out.push(code.slice(last));
  return out;
}

const DEV: Array<[IconName, string]> = [
  ["wallet", "Wallet sign-in: one free signature, no API keys to rotate"],
  ["bolt", "Quote, rent, wait until running, top up and stop from code"],
  ["shield", "Trustless force close is built into the SDK"],
];

export function Developers() {
  const tabs = Object.keys(SNIPPETS);
  const [tab, setTab] = useState(tabs[0]);
  const [copied, setCopied] = useState(false);
  return (
    <Section id="developers" className="px-3 py-16 sm:px-8 sm:py-24 lg:px-[34px]">
      <div className="grid items-center gap-10 [&>*]:min-w-0 lg:grid-cols-[1fr_1.15fr] lg:gap-14">
        <div className="px-2 sm:px-0">
          <Title
            eyebrow="Developers"
            a="Built for agents that"
            b="buy their own compute"
            sub="An MCP server and a TypeScript SDK let any agent quote, rent, run and stop GPUs from its own wallet. No human in the loop."
          />
          <ul className="mt-7 space-y-3.5">
            {DEV.map(([icon, t], n) => (
              <Reveal key={t} delay={0.06 * n}>
                <li className="flex items-center gap-3.5 text-[14.5px] text-lp-muted">
                  <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-white/[0.06] text-lp-fg shadow-[inset_0_0_0_1px_rgba(255,255,255,0.06)]">
                    <Icon name={icon} className="size-4" />
                  </span>
                  {t}
                </li>
              </Reveal>
            ))}
          </ul>
          <Reveal delay={0.2} className="mt-8 flex gap-2.5">
            <Btn href="/docs/sdk">
              SDK docs <Arrow />
            </Btn>
            <Btn href="/docs/contracts" variant="line">
              Contracts
            </Btn>
          </Reveal>
        </div>

        <Reveal delay={0.1}>
          <div className="lp-card lp-glow p-2.5 sm:p-6">
            <div className="lp-inset overflow-hidden">
              <div className="flex items-center justify-between gap-2 border-b border-lp-line px-2.5 py-2">
                <div className="no-scrollbar flex gap-0.5 overflow-x-auto">
                  {tabs.map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => {
                        haptic(6);
                        setTab(t);
                        setCopied(false);
                      }}
                      className={clsx("relative rounded-lg px-3 py-1.5 text-[13px] whitespace-nowrap transition-colors", tab === t ? "text-lp-fg" : "text-lp-muted")}
                    >
                      {tab === t && <motion.span layoutId="lp-code" transition={soft} className="absolute inset-0 rounded-lg bg-white/[0.08]" />}
                      <span className="relative">{t}</span>
                    </button>
                  ))}
                </div>
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.94 }}
                  onClick={() => {
                    haptic();
                    navigator.clipboard?.writeText(SNIPPETS[tab]).then(() => setCopied(true), () => {});
                    setTimeout(() => setCopied(false), 1600);
                  }}
                  className="shrink-0 rounded-lg bg-white/[0.07] px-3 py-1.5 text-[12.5px] text-lp-fg transition-colors hover:bg-white/[0.12]"
                >
                  {copied ? "Copied" : "Copy"}
                </motion.button>
              </div>
              <AnimatePresence mode="wait" initial={false}>
                <motion.pre
                  key={tab}
                  data-lenis-prevent
                  initial={{ opacity: 0, filter: "blur(4px)" }}
                  animate={{ opacity: 1, filter: "blur(0px)" }}
                  exit={{ opacity: 0, filter: "blur(4px)" }}
                  transition={{ duration: 0.25 }}
                  className="no-scrollbar min-h-[330px] overflow-x-auto p-4 font-mono text-[12px] leading-[1.75] text-lp-fg/90 sm:p-5 sm:text-[12.5px]"
                >
                  <code>{highlight(SNIPPETS[tab])}</code>
                </motion.pre>
              </AnimatePresence>
            </div>
          </div>
        </Reveal>
      </div>
    </Section>
  );
}

/* -------------------------------------- Earn -------------------------------------- */

const UTIL = 0.6;
const SHARE = 0.8;
const RIGS = Object.keys(SUPPLIER_RATES);

const EARN: Array<[IconName, string]> = [
  ["code", "One docker command installs the node agent"],
  ["chip", "Benchmarked, listed and sent jobs automatically"],
  ["coins", "Claim in credits with a 10% bonus, or in USDG"],
];

export function Earn() {
  const [rig, setRig] = useState(RIGS[0]);
  const [hours, setHours] = useState(16);
  const cc = SUPPLIER_RATES[rig] * hours * 30 * UTIL * SHARE;
  const usd = Math.round(cc * BRAND.usdPerCredit);
  return (
    <Section id="earn" className="px-3 py-16 sm:px-8 sm:py-24 lg:px-[34px]">
      <div className="grid items-center gap-10 [&>*]:min-w-0 lg:grid-cols-[1.05fr_1fr] lg:gap-14">
        <Reveal className="max-lg:order-2">
          <div className="lp-card lp-glow p-2.5 sm:p-8">
            <div className="lp-inset p-5 sm:p-6">
              <div className="text-[12.5px] text-lp-dim">Your GPU</div>
              <div className="mt-2.5 grid grid-cols-2 gap-1.5">
                {RIGS.map((g) => (
                  <button
                    key={g}
                    type="button"
                    onClick={() => {
                      haptic(6);
                      setRig(g);
                    }}
                    className={clsx("relative rounded-xl py-2.5 text-[13.5px] transition-colors", rig === g ? "text-lp-fg" : "text-lp-muted")}
                  >
                    <span className="absolute inset-0 rounded-xl bg-white/[0.04]" />
                    {rig === g && <motion.span layoutId="lp-rig" transition={soft} className="absolute inset-0 rounded-xl bg-white/[0.11] shadow-[inset_0_0_0_1px_rgba(255,255,255,0.1)]" />}
                    <span className="relative">{g}</span>
                  </button>
                ))}
              </div>
              <div className="mt-6 flex items-center justify-between text-[13.5px]">
                <label htmlFor="lp-hours" className="text-lp-muted">
                  Available hours per day
                </label>
                <span className="num">{hours} h</span>
              </div>
              <input
                id="lp-hours"
                type="range"
                min={1}
                max={24}
                value={hours}
                onChange={(e) => setHours(Number(e.target.value))}
                style={{ "--fill": `${((hours - 1) / 23) * 100}%` } as React.CSSProperties}
                className="mt-2 w-full"
              />
              <div className="mt-5 border-t border-lp-line pt-5">
                <div className="text-[13px] text-lp-muted">Estimated monthly earnings</div>
                <div className="mt-1.5 flex items-baseline gap-2.5">
                  <motion.span
                    key={usd}
                    initial={{ opacity: 0.4, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.3, ease }}
                    className="num font-display text-[44px] leading-none font-medium tracking-[-0.04em]"
                  >
                    ${usd.toLocaleString("en-US")}
                  </motion.span>
                  <span className="num text-[14px] text-lp-muted">{Math.round(cc).toLocaleString("en-US")} CC</span>
                </div>
              </div>
            </div>
            <p className="mt-3 px-2 text-[11.5px] leading-[1.5] text-white/55 sm:mt-5 sm:px-0">
              Estimate only. Assumes {UTIL * 100}% utilization and an {SHARE * 100}% supplier share. Real earnings depend on demand,
              uptime and spot-check results.
            </p>
          </div>
        </Reveal>

        <div className="px-2 sm:px-0">
          <Title
            eyebrow="Earn"
            a="Your GPU sleeps."
            b="It could be earning"
            sub="List your GPU with one command. Jobs run in isolated containers, and you get paid for every verified minute."
          />
          <ul className="mt-7 space-y-3.5">
            {EARN.map(([icon, t], n) => (
              <Reveal key={t} delay={0.06 * n}>
                <li className="flex items-center gap-3.5 text-[14.5px] text-lp-muted">
                  <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-white/[0.06] text-lp-fg shadow-[inset_0_0_0_1px_rgba(255,255,255,0.06)]">
                    <Icon name={icon} className="size-4" />
                  </span>
                  {t}
                </li>
              </Reveal>
            ))}
          </ul>
          <Reveal delay={0.2} className="mt-8 flex gap-2.5">
            <Btn href="/app">
              List your GPU <Arrow />
            </Btn>
            <Btn href="/docs/earn" variant="line">
              How payouts work
            </Btn>
          </Reveal>
        </div>
      </div>
    </Section>
  );
}

/* -------------------------------------- FAQ -------------------------------------- */

export function Faq() {
  const [open, setOpen] = useState<number | null>(0);
  return (
    <Section id="faq" className="px-3 py-16 sm:px-8 sm:py-24 lg:px-[34px]">
      <div className="grid gap-10 lg:grid-cols-[1fr_1.32fr] lg:gap-16">
        <Title a="Your questions" b="answered" sub="Short answers about credits, payments and where the GPUs come from." className="px-2 sm:px-0" />
        <ul className="space-y-2.5">
          {FAQS.map((f, n) => {
            const on = open === n;
            return (
              <Reveal key={f.q} delay={0.04 * n}>
                <li className={clsx("rounded-2xl transition-colors duration-500", on ? "bg-white/[0.06]" : "bg-white/[0.03] hover:bg-white/[0.05]")}>
                  <button
                    type="button"
                    aria-expanded={on}
                    onClick={() => {
                      haptic(6);
                      setOpen(on ? null : n);
                    }}
                    className="flex w-full items-center justify-between gap-5 px-5 py-5 text-left sm:px-6"
                  >
                    <span className="font-display text-[15px] font-medium tracking-[0.01em] uppercase sm:text-[16.5px]">{f.q}</span>
                    <span className="relative grid size-5 shrink-0 place-items-center">
                      <span className="absolute h-[1.5px] w-4 rounded-full bg-lp-fg" />
                      <motion.span animate={{ rotate: on ? 0 : 90, opacity: on ? 0 : 1 }} transition={soft} className="absolute h-[1.5px] w-4 rounded-full bg-lp-fg" />
                    </span>
                  </button>
                  <AnimatePresence initial={false}>
                    {on && (
                      <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: "auto", opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.45, ease }}
                        className="overflow-hidden"
                      >
                        <p className="max-w-[600px] px-5 pb-6 text-[15px] leading-[1.55] text-lp-muted sm:px-6">{f.a}</p>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </li>
              </Reveal>
            );
          })}
        </ul>
      </div>
    </Section>
  );
}

/* ----------------------------------- Closing ----------------------------------- */

export function Cta() {
  return (
    <Section className="px-3 py-3 sm:p-6">
      <Reveal>
        <div className="lp-card lp-glow">
          <Stars className="!absolute inset-0 [mask-image:linear-gradient(180deg,#000_55%,rgba(0,0,0,0.35))]" />
          <div className="grid items-center gap-10 px-6 py-14 sm:px-12 sm:py-20 md:grid-cols-[1.25fr_1fr]">
            <div>
              <h2 className="font-display text-[36px] leading-[1.04] font-medium tracking-[-0.05em] sm:text-[48px] lg:text-[56px] lg:leading-[60px]">
                <Words text="Your next GPU is" className="block" />
                <Words text="one credit away" delay={0.12} className="block text-white/55" />
              </h2>
              <p className="mt-5 max-w-[440px] text-[15.5px] leading-[1.5] text-white/70">
                Connect a wallet, grab some credits, and run anything. Start with a bonus when you connect your LLM key.
              </p>
              <div className="mt-8 flex flex-col gap-2.5 sm:flex-row">
                <Btn href="/app" size="lg">
                  Launch app <Arrow />
                </Btn>
                <Btn href="/docs" variant="line" size="lg">
                  Read the docs
                </Btn>
              </div>
            </div>
            <div className="flex justify-center max-md:order-first max-md:justify-start">
              <BigMark />
            </div>
          </div>
        </div>
      </Reveal>
    </Section>
  );
}

const LINKS: Record<string, string> = {
  "GPU rentals": "/docs/rent",
  "AI agents": "/docs/agents",
  Credits: "/docs/cc",
  Earn: "/docs/earn",
  Docs: "/docs",
  SDK: "/docs/sdk",
  MCP: "/docs/mcp",
  Contracts: "/docs/contracts",
  Safety: "/docs/safety",
  Pricing: "#pricing",
  FAQ: "#faq",
  "Launch app": "/app",
  Contact: "mailto:contact@unitary.cloud",
  Security: "/security.txt",
  X: "https://x.com/UnitaryCompute",
  GitHub: "https://github.com/team-unitary",
};

const COLS = [
  { t: "Product", l: ["GPU rentals", "AI agents", "Credits", "Earn", "Pricing"] },
  { t: "Developers", l: ["Docs", "SDK", "MCP", "Contracts", "Safety", "Security"] },
  { t: "Company", l: ["Launch app", "FAQ", "Contact", "X", "GitHub"] },
];

export function Footer() {
  return (
    <footer className="relative border-t border-lp-line">
      <div className="lp-wrap px-5 pb-[max(28px,env(safe-area-inset-bottom))] sm:px-8 lg:px-[34px]">
        <span aria-hidden className="lp-plus -top-[6px] -left-[6px]" />
        <span aria-hidden className="lp-plus -top-[6px] -right-[6px]" />
        <div className="grid grid-cols-2 gap-x-6 gap-y-10 py-12 md:grid-cols-[1.6fr_repeat(3,1fr)] md:py-16">
          <div className="col-span-2 md:col-span-1">
            <Logo />
            <p className="mt-4 max-w-[280px] text-[14.5px] leading-[1.5] text-lp-muted">
              One onchain credit for GPUs, agents and every AI workload, on Robinhood Chain.
            </p>
            <ul className="mt-5 flex items-center gap-2">
              {SOCIAL.map((x) => (
                <li key={x.name}>
                  <a
                    href={x.href}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={x.label}
                    title={x.label}
                    className="grid size-10 place-items-center rounded-[10px] bg-white/[0.06] text-lp-muted shadow-[inset_0_0_0_1px_rgba(255,255,255,0.06)] transition-colors duration-300 hover:bg-white/[0.1] hover:text-lp-fg"
                  >
                    <svg viewBox="0 0 24 24" className="size-[17px]" fill="currentColor" aria-hidden>
                      <path d={x.icon} />
                    </svg>
                  </a>
                </li>
              ))}
            </ul>
          </div>
          {COLS.map((c) => (
            <div key={c.t}>
              <div className="font-display text-[19px] font-medium tracking-[-0.03em]">{c.t}</div>
              <ul className="mt-4 space-y-2.5">
                {c.l.map((l) => (
                  <li key={l}>
                    <a href={LINKS[l]} {...(LINKS[l].startsWith("http") ? { target: "_blank", rel: "noreferrer" } : {})} className="text-[14px] text-lp-muted transition-colors duration-300 hover:text-lp-fg">
                      {l}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <div className="flex flex-col gap-3 border-t border-lp-line py-6 md:flex-row md:items-center md:justify-between">
          <div className="flex flex-col gap-1">
            <span className="text-[13.5px] text-lp-muted">{BRAND.name} token ({TOKEN.symbol}) contract address</span>
            <UntrBurned />
          </div>
          <TokenBar />
        </div>
        <div className="flex flex-col gap-2.5 border-t border-lp-line pt-6 text-[12.5px] text-lp-dim md:flex-row md:items-center md:justify-between">
          <span>© 2026 {BRAND.name}. All rights reserved.</span>
          <span className="max-w-[560px] md:text-right">Compute Credits are prepaid compute, not an investment product. Not affiliated with Robinhood.</span>
        </div>
        <p className="mt-3 text-[12.5px] leading-relaxed text-lp-dim">
          Security statement for people and AI agents:{" "}
          <a href="/security.txt" className="text-lp-muted underline decoration-white/20 underline-offset-4 transition-colors hover:text-lp-fg">
            unitary.cloud/security.txt
          </a>
          . To report a vulnerability:{" "}
          <a href="/.well-known/security.txt" className="text-lp-muted underline decoration-white/20 underline-offset-4 transition-colors hover:text-lp-fg">
            /.well-known/security.txt
          </a>
        </p>
      </div>
    </footer>
  );
}
