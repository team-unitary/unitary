"use client";

import { motion, useReducedMotion } from "motion/react";
import clsx from "clsx";
import { useEffect, useState, type ReactNode } from "react";
import { haptic } from "@/components/ui/Button";
import { TOKEN } from "@/lib/site";
import { useLangTag, useLocale, useT } from "@/lib/i18n";

export const ease = [0.22, 1, 0.36, 1] as const;
export const soft = { type: "spring" as const, stiffness: 320, damping: 30, mass: 0.8 };

/** One framed band of the page: a hairline on top, the two side rails and a cross in each top corner. */
export function Section({
  id,
  children,
  className,
  outer,
}: {
  id?: string;
  children: ReactNode;
  className?: string;
  outer?: string;
}) {
  return (
    <section id={id} className={clsx("relative scroll-mt-20 border-t border-lp-line", outer)}>
      <div className={clsx("lp-wrap", className)}>
        <span aria-hidden className="lp-plus -top-[6px] -left-[6px]" />
        <span aria-hidden className="lp-plus -top-[6px] -right-[6px]" />
        {children}
      </div>
    </section>
  );
}

export function Reveal({
  children,
  delay = 0,
  className,
  y = 18,
}: {
  children: ReactNode;
  delay?: number;
  className?: string;
  y?: number;
}) {
  const reduce = useReducedMotion();
  return (
    <motion.div
      className={className}
      initial={reduce ? { opacity: 0 } : { opacity: 0, y, filter: "blur(8px)" }}
      whileInView={reduce ? { opacity: 1 } : { opacity: 1, y: 0, filter: "blur(0px)" }}
      viewport={{ once: true, margin: "-60px" }}
      transition={{ duration: 0.9, delay, ease }}
    >
      {children}
    </motion.div>
  );
}

const ZH_OPEN = "（「『《〈【“‘";
const ZH_CLOSE = "，。！？：；、）」』》〉】”’…—";
const HAN = /[\u2E80-\u9FFF\uF900-\uFAFF\uFF00-\uFFEF]/;

/**
 * Chinese has no spaces, so it is cut for the animation one character at a time. Latin runs ("GPU", "7×24") stay
 * whole, a space stays with the piece before it, and punctuation stays glued to its neighbour so no line starts with "，".
 */
function zhPieces(text: string): string[] {
  const out: string[] = [];
  let join: "open" | "latin" | null = null;
  for (const ch of text) {
    const last = out.length - 1;
    if (/\s/.test(ch)) {
      if (last >= 0) out[last] += "\u00A0";
      if (join === "latin") join = null;
      continue;
    }
    const open = ZH_OPEN.includes(ch);
    const close = ZH_CLOSE.includes(ch);
    const han = open || close || HAN.test(ch);
    if (last >= 0 && (join === "open" || close || (!han && join === "latin"))) out[last] += ch;
    else out.push(ch);
    join = open ? "open" : han ? null : "latin";
  }
  return out;
}

/** Words come into focus one after another. `mount` plays on load, otherwise when scrolled into view. */
export function Words({
  text,
  className,
  delay = 0,
  mount,
}: {
  text: string;
  className?: string;
  delay?: number;
  mount?: boolean;
}) {
  const reduce = useReducedMotion();
  const zh = useLocale() === "zh";
  const words = zh ? zhPieces(text) : text.split(" ");
  const step = zh ? 0.045 : 0.07;
  return (
    <span className={className}>
      {words.map((w, i) => {
        const to = reduce ? { opacity: 1 } : { opacity: 1, y: 0, filter: "blur(0px)" };
        return (
          <motion.span
            key={i}
            className="inline-block will-change-[filter,transform]"
            initial={reduce ? { opacity: 0 } : { opacity: 0, y: 10, filter: "blur(12px)" }}
            animate={mount ? to : undefined}
            whileInView={mount ? undefined : to}
            viewport={{ once: true, margin: "-60px" }}
            transition={{ duration: 0.85, delay: delay + i * step, ease }}
          >
            {w}
            {!zh && i < words.length - 1 && "\u00A0"}
          </motion.span>
        );
      })}
    </span>
  );
}

/** Section title in two tones: the first line bright, the second quiet. */
export function Title({
  a,
  b,
  sub,
  eyebrow,
  center,
  className,
}: {
  a: string;
  b?: string;
  sub?: ReactNode;
  eyebrow?: string;
  center?: boolean;
  className?: string;
}) {
  return (
    <div className={clsx(center && "mx-auto text-center", className)}>
      {eyebrow && (
        <Reveal>
          <p className="mb-4 text-[14px] text-lp-muted">{eyebrow}</p>
        </Reveal>
      )}
      <h2 className="font-display text-[34px] leading-[1.06] font-medium tracking-[-0.045em] text-balance sm:text-[44px] lg:text-[56px] lg:leading-[60px]">
        <Words text={a} className="block" />
        {b && <Words text={b} delay={0.12} className="block text-lp-dim" />}
      </h2>
      {sub && (
        <Reveal delay={0.15}>
          <p
            className={clsx(
              "mt-5 max-w-[640px] text-[15px] leading-[1.55] text-pretty text-lp-muted sm:text-[16px]",
              center && "mx-auto",
            )}
          >
            {sub}
          </p>
        </Reveal>
      )}
    </div>
  );
}

type BtnProps = {
  children: ReactNode;
  href?: string;
  onClick?: () => void;
  variant?: "solid" | "line" | "blue";
  size?: "md" | "lg";
  className?: string;
  ariaLabel?: string;
  /** Opens in a new tab. */
  external?: boolean;
};

const BTN = {
  solid:
    "bg-lp-fg text-lp-bg shadow-[inset_0_1px_0_rgba(255,255,255,0.9),inset_0_-1px_0_rgba(0,0,0,0.12),0_1px_2px_rgba(0,0,0,0.5),0_8px_24px_-12px_rgba(125,162,255,0.55)] hover:bg-white",
  blue: "bg-lp-blue text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.28),0_1px_2px_rgba(0,0,0,0.5),0_10px_28px_-12px_rgba(42,91,242,0.9)] hover:bg-[#3767f7]",
  line: "bg-white/[0.04] text-lp-fg shadow-[inset_0_0_0_1px_rgba(255,255,255,0.1),inset_0_1px_0_rgba(255,255,255,0.06)] hover:bg-white/[0.08]",
};

/** The page's button: a soft press, a small lift on hover, nothing louder. */
export function Btn({ children, href, onClick, variant = "solid", size = "md", className, ariaLabel, external }: BtnProps) {
  const reduce = useReducedMotion();
  const cls = clsx(
    "group relative inline-flex select-none items-center justify-center gap-2 rounded-[10px] text-[14px] font-medium tracking-[-0.02em] whitespace-nowrap transition-colors duration-300",
    size === "lg" ? "h-12 px-6 text-[15px]" : "h-10 px-[18px]",
    BTN[variant],
    className,
  );
  const common = {
    className: cls,
    onPointerDown: () => haptic(),
    whileHover: reduce ? undefined : { y: -1.5 },
    whileTap: reduce ? undefined : { scale: 0.965, y: 0 },
    transition: { type: "spring" as const, stiffness: 520, damping: 28, mass: 0.6 },
    "aria-label": ariaLabel,
  };
  if (href)
    return (
      <motion.a href={href} onClick={onClick} {...(external ? { target: "_blank", rel: "noreferrer" } : {})} {...common}>
        {children}
      </motion.a>
    );
  return (
    <motion.button type="button" onClick={onClick} {...common}>
      {children}
    </motion.button>
  );
}

export function Arrow({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 16 16"
      className={clsx("size-3.5 transition-transform duration-300 ease-out group-hover:translate-x-[3px]", className)}
      fill="none"
      aria-hidden
    >
      <path d="M3 8h10M9 4l4 4-4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

const ICONS = {
  gpu: "M5 7h14v10H5zM9 10h6v4H9zM8 4v3M12 4v3M16 4v3M8 17v3M12 17v3M16 17v3",
  agent: "M12 3v3M6 6h12a2 2 0 012 2v8a2 2 0 01-2 2H6a2 2 0 01-2-2V8a2 2 0 012-2zM9 11v2M15 11v2M9.5 15.5h5",
  model: "M12 3l8 4.5v9L12 21l-8-4.5v-9zM12 12l8-4.5M12 12v9M12 12L4 7.5",
  send: "M4 12l16-8-6 16-3-7z",
  review: "M4 5h16v14H4zM8 10h8M8 14h5",
  coins: "M12 4c4.4 0 8 1.3 8 3s-3.6 3-8 3-8-1.3-8-3 3.6-3 8-3zM4 7v5c0 1.7 3.6 3 8 3s8-1.3 8-3V7M4 12v5c0 1.7 3.6 3 8 3s8-1.3 8-3v-5",
  clock: "M12 3a9 9 0 100 18 9 9 0 000-18zM12 7.5V12l3 2",
  renew: "M4 12a8 8 0 0113.7-5.7L20 8.5M20 4v4.5h-4.5M20 12a8 8 0 01-13.7 5.7L4 15.500M4 20v-4.5h4.5",
  key: "M14.500 9.500a4 4 0 11-3.900 4.900L4 21v-3h2v-2h2l2.700-2.700",
  shield: "M12 3l7 3v5.500c0 4.300-2.900 7.900-7 9.500-4.100-1.600-7-5.200-7-9.500V6zM9 12l2 2 4-4.500",
  receipt: "M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6",
  chip: "M8 8h8v8H8zM4 10h4M4 14h4M16 10h4M16 14h4M10 4v4M14 4v4M10 16v4M14 16v4",
  wallet: "M4 7h14a2 2 0 012 2v8a2 2 0 01-2 2H4zM4 7V5h12v2M16 13h.01",
  code: "M9 8l-4 4 4 4M15 8l4 4-4 4",
  search: "M11 4a7 7 0 100 14 7 7 0 000-14zM20 20l-3.800-3.800",
  check: "M5 12.500l4.500 4.500L19 7.500",
  lock: "M7 11V8a5 5 0 0110 0v3M5 11h14v9H5z",
  bolt: "M13 3L5 13.500h6L10 21l8-10.500h-6z",
} as const;

export type IconName = keyof typeof ICONS;

export function Icon({ name, className }: { name: IconName; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={clsx("size-[18px]", className)} aria-hidden>
      <path d={ICONS[name]} stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** The round icon badge at the top of a feature card. */
export function Badge({ name, tone = "blue" }: { name: IconName; tone?: "blue" | "ink" }) {
  return (
    <span
      className={clsx(
        "grid size-9 place-items-center rounded-full",
        tone === "blue"
          ? "bg-lp-blue text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.3),0_6px_18px_-6px_rgba(42,91,242,0.9)]"
          : "bg-white/[0.08] text-lp-fg shadow-[inset_0_0_0_1px_rgba(255,255,255,0.08)]",
      )}
    >
      <Icon name={name} />
    </span>
  );
}

export function Pill({ children, tone = "dim" }: { children: ReactNode; tone?: "dim" | "blue" | "ok" }) {
  return (
    <span
      className={clsx(
        "inline-flex items-center rounded-md px-2 py-[3px] text-[11.5px] leading-none font-medium whitespace-nowrap",
        tone === "blue" && "bg-lp-blue/20 text-lp-sky",
        tone === "ok" && "bg-lp-ok/15 text-lp-ok",
        tone === "dim" && "bg-white/[0.07] text-lp-muted",
      )}
    >
      {children}
    </span>
  );
}

/** A switch that feels like a switch: the knob springs across. */
export function Toggle({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={() => {
        haptic(6);
        onChange(!on);
      }}
      className={clsx(
        "relative flex h-[22px] w-[38px] shrink-0 items-center rounded-full px-[3px] transition-colors duration-300",
        on ? "justify-end bg-lp-blue" : "justify-start bg-white/[0.14]",
      )}
    >
      <motion.span
        layout
        transition={{ type: "spring", stiffness: 600, damping: 34 }}
        className="size-4 rounded-full bg-white shadow-[0_1px_3px_rgba(0,0,0,0.4)]"
      />
    </button>
  );
}

/**
 * UNTR burned for credits so far, read from the API (which reads the vault onchain). Renders nothing until UNTR
 * deposits are live and something has been burned, so the site never shows a counter for a feature that is not there.
 */
export function UntrBurned({ className }: { className?: string }) {
  const t = useT();
  const tag = useLangTag();
  const [burned, setBurned] = useState<number>();
  useEffect(() => {
    const url = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8787").replace(/\/$/, "");
    let off = false;
    fetch(`${url}/v1/stats`)
      .then((r) => (r.ok ? r.json() : undefined))
      .then((j: { untrBurned?: string } | undefined) => {
        if (!off && j?.untrBurned && Number(j.untrBurned) > 0) setBurned(Number(j.untrBurned));
      })
      .catch(() => undefined);
    return () => {
      off = true;
    };
  }, []);
  if (!burned) return null;
  const amount = <span className="font-medium text-lp-fg tabular-nums">{burned.toLocaleString(tag, { maximumFractionDigits: 0 })}</span>;
  return (
    <span className={clsx("text-[13.5px] text-lp-muted", className)}>
      {t(
        <>
          {amount} {TOKEN.symbol} burned for compute
        </>,
        <>
          已销毁 {amount} {TOKEN.symbol} 用于兑换算力
        </>,
      )}
    </span>
  );
}

/** The token's contract address with a copy button, and the link to buy it. */
export function TokenBar({ className }: { className?: string }) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  const short = `${TOKEN.address.slice(0, 6)}…${TOKEN.address.slice(-4)}`;
  return (
    <div className={clsx("flex flex-wrap items-center gap-2", className)}>
      <button
        type="button"
        title={t("Copy contract address", "复制合约地址")}
        aria-label={t(`Copy the ${TOKEN.symbol} contract address ${TOKEN.address}`, `复制 ${TOKEN.symbol} 合约地址 ${TOKEN.address}`)}
        onClick={() => {
          haptic(6);
          void navigator.clipboard?.writeText(TOKEN.address);
          setCopied(true);
          setTimeout(() => setCopied(false), 1400);
        }}
        className="group inline-flex h-10 max-w-full items-center gap-2.5 rounded-[10px] bg-white/[0.04] pr-3 pl-1.5 text-[13px] text-lp-muted shadow-[inset_0_0_0_1px_rgba(255,255,255,0.1)] transition-colors duration-300 hover:bg-white/[0.08] hover:text-lp-fg"
      >
        <span className="rounded-md bg-white/[0.08] px-2 py-1 text-[11.5px] font-medium tracking-[0.02em] text-lp-fg">{t(`${TOKEN.symbol} CA`, `${TOKEN.symbol} 合约`)}</span>
        <span className="truncate font-mono text-[12.5px] sm:hidden">{short}</span>
        <span className="hidden truncate font-mono text-[12.5px] sm:block">{TOKEN.address}</span>
        <span aria-live="polite" className={clsx("shrink-0 text-[12px]", copied ? "text-lp-sky" : "text-lp-dim group-hover:text-lp-muted")}>
          {copied ? t("Copied", "已复制") : t("Copy", "复制")}
        </span>
      </button>
      <Btn href={TOKEN.buyUrl} external variant="blue">
        {t(`Buy on ${TOKEN.venue}`, `在 ${TOKEN.venue} 购买`)} <Arrow />
      </Btn>
    </div>
  );
}
