"use client";

import {
  motion,
  useMotionValue,
  useReducedMotion,
  useScroll,
  useSpring,
  useTransform,
  type MotionValue,
} from "motion/react";
import { useRef, type PointerEvent } from "react";
import { BRAND, GPUS } from "@/lib/site";
import { Arrow, Button } from "@/components/ui/Button";
import { Serif } from "@/components/ui/Motion";
import { useIsMobile } from "@/components/ui/hooks";

const ease = [0.16, 1, 0.3, 1] as const;

const FACTS = [
  ["1 CC", "= $0.01, fixed"],
  ["Per-minute", "billing"],
  ["Onchain", "receipt per job"],
] as const;

function Word({ children, i }: { children: React.ReactNode; i: number }) {
  const reduce = useReducedMotion();
  return (
    <span className="inline-block overflow-hidden pb-[0.12em] align-bottom">
      <motion.span
        className="inline-block"
        initial={reduce ? { opacity: 0 } : { y: "105%", rotate: 4 }}
        animate={reduce ? { opacity: 1 } : { y: "0%", rotate: 0 }}
        transition={{ duration: 1.1, ease, delay: 0.25 + i * 0.08 }}
      >
        {children}
      </motion.span>
    </span>
  );
}

function Float({
  children,
  className,
  depth,
  mx,
  my,
  delay,
}: {
  children: React.ReactNode;
  className: string;
  depth: number;
  mx: MotionValue<number>;
  my: MotionValue<number>;
  delay: number;
}) {
  const x = useTransform(mx, (v) => v * depth);
  const y = useTransform(my, (v) => v * depth);
  return (
    <motion.div style={{ x, y }} className={className}>
      <motion.div
        initial={{ opacity: 0, scale: 0.9, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ type: "spring", stiffness: 160, damping: 20, delay }}
      >
        {children}
      </motion.div>
    </motion.div>
  );
}

function CreditVisual() {
  const reduce = useReducedMotion();
  const ref = useRef<HTMLDivElement>(null);
  const mx = useMotionValue(0);
  const my = useMotionValue(0);
  const smx = useSpring(mx, { stiffness: 120, damping: 18 });
  const smy = useSpring(my, { stiffness: 120, damping: 18 });
  const rotY = useTransform(smx, [-1, 1], [-14, 14]);
  const rotX = useTransform(smy, [-1, 1], [10, -10]);
  const shineX = useTransform(smx, [-1, 1], ["20%", "80%"]);

  const onMove = (e: PointerEvent<HTMLDivElement>) => {
    if (reduce || e.pointerType !== "mouse" || !ref.current) return;
    const r = ref.current.getBoundingClientRect();
    mx.set(((e.clientX - r.left) / r.width) * 2 - 1);
    my.set(((e.clientY - r.top) / r.height) * 2 - 1);
  };
  const onLeave = () => {
    mx.set(0);
    my.set(0);
  };

  return (
    <div
      ref={ref}
      onPointerMove={onMove}
      onPointerLeave={onLeave}
      className="relative mx-auto aspect-square w-full max-w-[520px] [perspective:1200px]"
    >
      {/* halo */}
      <div className="animate-spin-slow absolute inset-[8%] rounded-full bg-[conic-gradient(from_0deg,rgba(103,232,249,0.0),rgba(103,232,249,0.35),rgba(167,139,250,0.35),rgba(240,171,252,0.25),rgba(103,232,249,0.0))] blur-3xl" />
      <div className="absolute inset-[22%] rounded-full border border-white/[0.06]" />
      <div className="absolute inset-[10%] rounded-full border border-dashed border-white/[0.05]" />

      {/* card */}
      <motion.div
        initial={{ opacity: 0, y: 30, rotateX: 25, scale: 0.92 }}
        animate={{ opacity: 1, y: 0, rotateX: 0, scale: 1 }}
        transition={{ duration: 1.4, ease, delay: 0.5 }}
        className="absolute top-1/2 left-1/2 w-[78%] -translate-x-1/2 -translate-y-1/2"
      >
        <motion.div
          style={{ rotateX: rotX, rotateY: rotY, transformStyle: "preserve-3d" }}
          animate={reduce ? undefined : { y: [0, -8, 0] }}
          transition={{ y: { duration: 6, repeat: Infinity, ease: "easeInOut" } }}
          className="glass relative aspect-[1.586] overflow-hidden rounded-[26px] p-5 sm:p-6"
        >
          <div className="absolute inset-0 bg-[radial-gradient(120%_80%_at_0%_0%,rgba(103,232,249,0.22),transparent_55%),radial-gradient(120%_90%_at_100%_100%,rgba(167,139,250,0.28),transparent_55%)]" />
          <motion.div
            style={{ left: shineX }}
            className="absolute -top-1/2 h-[200%] w-24 -translate-x-1/2 rotate-[20deg] bg-gradient-to-r from-transparent via-white/15 to-transparent"
          />
          <div className="relative flex h-full flex-col justify-between">
            <div className="flex items-start justify-between">
              <div>
                <div className="eyebrow text-[10px]">{BRAND.creditLong}</div>
                <div className="mt-1 text-[13px] text-muted">Robinhood Chain</div>
              </div>
              <div className="h-7 w-10 rounded-md bg-[linear-gradient(135deg,#f5f5f5,#9ca3af_40%,#e5e7eb_60%,#6b7280)] opacity-80 shadow-inner" />
            </div>
            <div>
              <div className="flex items-baseline gap-2">
                <span className="num text-[34px] font-semibold tracking-[-0.04em] sm:text-[44px]">12,480</span>
                <span className="font-mono text-[13px] text-muted">{BRAND.credit}</span>
              </div>
              <div className="mt-1 flex items-center justify-between font-mono text-[11px] text-dim">
                <span>≈ 41.6 H100 hours</span>
                <span>0x8f3…a91c</span>
              </div>
            </div>
          </div>
        </motion.div>
      </motion.div>

      {/* floating chips */}
      <Float mx={smx} my={smy} depth={-18} delay={1.0} className="absolute top-[9%] left-[2%] sm:left-[0%]">
        <div className="glass flex items-center gap-2.5 rounded-2xl px-3.5 py-2.5">
          <span className="grid size-7 place-items-center rounded-lg bg-cyan/15 font-mono text-[10px] text-cyan">GPU</span>
          <div className="leading-tight">
            <div className="text-[12.5px] font-medium">H100 · 80 GB</div>
            <div className="font-mono text-[11px] text-muted">300 CC / hour</div>
          </div>
        </div>
      </Float>
      <Float mx={smx} my={smy} depth={22} delay={1.15} className="absolute right-[0%] bottom-[14%]">
        <div className="glass flex items-center gap-2.5 rounded-2xl px-3.5 py-2.5">
          <span className="pulse-dot size-2 rounded-full bg-mint" />
          <div className="leading-tight">
            <div className="text-[12.5px] font-medium">research-agent</div>
            <div className="font-mono text-[11px] text-muted">running · 24/7</div>
          </div>
        </div>
      </Float>
      <Float mx={smx} my={smy} depth={-12} delay={1.3} className="absolute bottom-[6%] left-[6%]">
        <div className="glass rounded-full px-3.5 py-2 font-mono text-[11.5px]">
          <span className="text-iridescent font-semibold">+500 bonus CC</span>
          <span className="text-dim"> · key connected</span>
        </div>
      </Float>
    </div>
  );
}

function Ticker() {
  const items = [...GPUS, ...GPUS];
  return (
    <div className="relative overflow-hidden [mask-image:linear-gradient(90deg,transparent,#000_12%,#000_88%,transparent)]">
      <div className="animate-marquee flex w-max gap-2.5 py-1 hover:[animation-play-state:paused]">
        {items.map((g, i) => (
          <div
            key={i}
            className="flex items-center gap-3 rounded-full border border-white/[0.07] bg-white/[0.03] px-4 py-2 font-mono text-[12px]"
          >
            <span className="text-fg">{g.name}</span>
            <span className="text-dim">{g.vram}</span>
            <span className="text-cyan num">{g.ccPerHour} CC/h</span>
            <span className={g.source === "Community" ? "text-violet" : "text-dim"}>{g.source}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function Hero() {
  const ref = useRef<HTMLElement>(null);
  const reduce = useReducedMotion();
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start start", "end start"] });
  // The drift and fade are a desktop effect: on phones the hero is taller than the screen and must stay readable.
  const mobile = useIsMobile();
  const still = reduce || mobile;
  const y = useTransform(scrollYProgress, [0, 1], [0, still ? 0 : 120]);
  const opacity = useTransform(scrollYProgress, [0, 0.8], [1, mobile ? 1 : 0]);

  const words1 = ["Compute,"];
  return (
    <section ref={ref} id="top" className="relative overflow-hidden pt-[calc(env(safe-area-inset-top)+108px)] md:pt-36">
      <motion.div style={{ y, opacity }} className="mx-auto grid max-w-[1200px] items-center gap-10 px-5 sm:px-8 lg:grid-cols-[1.05fr_1fr] lg:gap-6">
        <div className="text-left md:text-center lg:text-left">
          <motion.a
            href="#product"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.8, ease, delay: 0.15 }}
            className="glass inline-flex items-center gap-2 rounded-full py-1.5 pr-3 pl-1.5 text-[12.5px] text-muted transition-colors hover:text-fg"
          >
            <span className="rounded-full bg-white/10 px-2 py-0.5 font-mono text-[10.5px] tracking-wider text-fg">NEW</span>
            Live on Robinhood Chain
            <Arrow />
          </motion.a>

          <h1 className="mt-6 text-[clamp(52px,16vw,72px)] leading-[0.92] font-semibold tracking-[-0.055em] md:mt-7 md:text-[76px] md:leading-[0.95] md:tracking-[-0.05em] lg:text-[88px]">
            {words1.map((w, i) => (
              <Word key={w} i={i}>
                {w}
              </Word>
            ))}{" "}
            <br />
            <Word i={1}>
              <span className="text-iridescent pr-2">
                <Serif>tokenized.</Serif>
              </span>
            </Word>
          </h1>

          <motion.p
            initial={{ opacity: 0, y: 14, filter: "blur(6px)" }}
            animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
            transition={{ duration: 1, ease, delay: 0.55 }}
            className="mt-5 max-w-[520px] text-[16.5px] leading-relaxed text-pretty text-muted md:mx-auto md:mt-6 md:text-[18px] lg:mx-0"
          >
            One onchain credit for GPUs, 24/7 AI agents and every AI workload. Buy it with USDG or stock tokens, spend it by the
            minute, and get back whatever you don&apos;t use.
          </motion.p>

          <motion.div
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 1, ease, delay: 0.7 }}
            className="mt-8 flex items-center gap-2.5 md:mt-9 md:justify-center md:gap-3 lg:justify-start"
          >
            <Button href="/app" size="lg" className="max-md:flex-1 max-md:px-5">
              Launch app <Arrow />
            </Button>
            <Button href="#how" variant="glass" size="lg" className="max-md:px-5">
              How it works
            </Button>
          </motion.div>

          <motion.dl
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 1.2, delay: 0.95 }}
            className="mx-auto mt-12 hidden max-w-[520px] grid-cols-3 gap-4 border-t border-white/[0.07] pt-6 md:grid lg:mx-0"
          >
            {FACTS.map(([a, b]) => (
              <div key={a} className="text-center lg:text-left">
                <dt className="text-[15px] font-semibold tracking-[-0.02em] sm:text-[17px]">{a}</dt>
                <dd className="mt-0.5 text-[12px] text-dim sm:text-[13px]">{b}</dd>
              </div>
            ))}
          </motion.dl>
        </div>

        <div className="relative -mx-2 max-md:-mt-4 sm:mx-0">
          <CreditVisual />
        </div>

        {/* Phones: the three facts sit under the card as one glass strip */}
        <motion.dl
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 1, ease, delay: 1.1 }}
          className="glass -mt-4 grid grid-cols-3 divide-x divide-white/[0.07] rounded-[22px] md:hidden"
        >
          {FACTS.map(([a, b]) => (
            <div key={a} className="px-2 py-4 text-center">
              <dt className="text-[14.5px] font-semibold tracking-[-0.02em]">{a}</dt>
              <dd className="mt-0.5 text-[11px] text-dim">{b}</dd>
            </div>
          ))}
        </motion.dl>
      </motion.div>

      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 1.2, delay: 1.2 }}
        className="mx-auto mt-9 max-w-[1200px] px-0 sm:mt-14 sm:px-8"
      >
        <div className="mb-3 flex items-center gap-2 px-5 font-mono md:justify-center md:px-0 text-[10.5px] tracking-[0.18em] text-dim uppercase">
          Indicative GPU rates
        </div>
        <Ticker />
      </motion.div>
    </section>
  );
}
