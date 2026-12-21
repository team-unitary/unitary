"use client";
// Small UI kit for the app screens, in the landing page's style: flat dark cards, warm white type, one blue accent.
import clsx from "clsx";
import { motion } from "motion/react";
import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { friendlyError } from "@/lib/unitary";
import { useLocale, useT } from "@/lib/i18n";
import { haptic } from "@/components/ui/Button";

export function Panel({ title, sub, children, className, right }: { title?: string; sub?: string; children: ReactNode; className?: string; right?: ReactNode }) {
  return (
    <section className={clsx("glass rounded-[22px] p-5 sm:p-6 md:rounded-[28px]", className)}>
      {(title || right) && (
        <header className="mb-4">
          <div className="flex min-h-9 items-center justify-between gap-4">
            {title && <h2 className="font-display text-[19px] font-medium tracking-[-0.03em] text-fg">{title}</h2>}
            {right}
          </div>
          {sub && <p className="mt-1.5 text-[13.5px] leading-relaxed text-muted">{sub}</p>}
        </header>
      )}
      {children}
    </section>
  );
}

export function Btn({
  children,
  onClick,
  disabled,
  busy,
  variant = "primary",
  className,
  type = "button",
}: {
  children: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  busy?: boolean;
  variant?: "primary" | "glass" | "danger";
  className?: string;
  type?: "button" | "submit";
}) {
  return (
    <motion.button
      type={type}
      whileHover={disabled || busy ? undefined : { y: -1.5 }}
      whileTap={disabled || busy ? undefined : { scale: 0.965, y: 0 }}
      transition={{ type: "spring", stiffness: 520, damping: 28, mass: 0.6 }}
      onClick={() => {
        haptic();
        onClick?.();
      }}
      disabled={disabled || busy}
      className={clsx(
        "inline-flex h-10 items-center justify-center gap-2 rounded-[10px] px-[18px] text-[14px] max-md:h-11 font-medium tracking-[-0.02em] whitespace-nowrap transition-[background-color,opacity] duration-300 select-none disabled:cursor-not-allowed disabled:opacity-45",
        variant === "primary" &&
          "bg-fg text-ink shadow-[inset_0_1px_0_rgba(255,255,255,0.9),inset_0_-1px_0_rgba(0,0,0,0.12),0_1px_2px_rgba(0,0,0,0.5),0_8px_24px_-12px_rgba(125,162,255,0.55)] enabled:hover:bg-white",
        variant === "glass" && "bg-white/[0.04] text-fg shadow-[inset_0_0_0_1px_rgba(255,255,255,0.1),inset_0_1px_0_rgba(255,255,255,0.06)] enabled:hover:bg-white/[0.08]",
        variant === "danger" && "bg-red-500/10 text-red-200 shadow-[inset_0_0_0_1px_rgba(248,113,113,0.3)] enabled:hover:bg-red-500/[0.16]",
        className,
      )}
    >
      {busy && <span className="size-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden />}
      {children}
    </motion.button>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-[13px] text-muted">{label}</span>
      {children}
      {hint && <span className="mt-1.5 block text-[12px] text-dim">{hint}</span>}
    </label>
  );
}

export const inputCls =
  "h-11 w-full rounded-[12px] border border-transparent max-md:h-12 bg-white/[0.05] px-4 text-[15px] text-fg placeholder:text-dim outline-none transition focus:border-cyan/60 focus:bg-white/[0.07]";

export type SelectOption = { value: string; label: string };

type MenuPos = { left: number; top: number; width: number; maxH: number };

/**
 * Dropdown in the app's own style. The list is drawn by us (not the browser), always opens below the field,
 * stays inside the screen and scrolls when it is long. If the field sits too low, the page moves up first to make room.
 */
export function Select({
  value,
  onChange,
  options,
  className,
  ariaLabel,
  compact,
}: {
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
  className?: string;
  ariaLabel?: string;
  /** Small pill used for filters in panel headers. */
  compact?: boolean;
}) {
  const [pos, setPos] = useState<MenuPos>();
  const [active, setActive] = useState(0);
  const btn = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const typed = useRef({ text: "", at: 0 });
  const id = useId();
  const open = !!pos;
  const current = options.find((o) => o.value === value);

  const place = useCallback(() => {
    const r = btn.current?.getBoundingClientRect();
    if (!r) return;
    const gap = 6;
    const pad = 12;
    const below = window.innerHeight - r.bottom - gap - pad;
    const width = Math.min(Math.max(r.width, 200), window.innerWidth - pad * 2);
    setPos({
      left: Math.max(pad, Math.min(r.left, window.innerWidth - width - pad)),
      top: r.bottom + gap,
      width,
      maxH: Math.max(96, Math.min(336, below)),
    });
  }, []);

  const show = () => {
    setActive(Math.max(0, options.findIndex((o) => o.value === value)));
    // The list always opens downwards: when the field is near the bottom of the screen, move the page up to make room.
    const r = btn.current?.getBoundingClientRect();
    const short = r ? Math.min(336, options.length * 40 + 12) + 24 - (window.innerHeight - r.bottom) : 0;
    if (short > 0) {
      if (window.__lenis) window.__lenis.scrollTo(window.scrollY + short, { immediate: true, force: true });
      else window.scrollBy(0, short);
    }
    place();
  };
  const hide = () => setPos(undefined);
  const pick = (i: number) => {
    const o = options[i];
    hide();
    if (o && o.value !== value) onChange(o.value);
  };

  // While open: close on an outside press, and follow the field when the page scrolls or resizes.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!btn.current?.contains(t) && !list.current?.contains(t)) setPos(undefined);
    };
    const onScroll = (e: Event) => {
      if (!list.current?.contains(e.target as Node)) place();
    };
    document.addEventListener("pointerdown", onDown);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [open, place]);

  // Keep the highlighted row in view (also brings the current choice into view on open).
  useEffect(() => {
    if (open) list.current?.querySelector<HTMLElement>(`[data-i="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [open, active]);

  const onKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    const last = options.length - 1;
    if (!open) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        show();
      }
      return;
    }
    if (e.key === "Escape" || e.key === "Tab") return hide();
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      return pick(active);
    }
    if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Home" || e.key === "End") {
      e.preventDefault();
      setActive(e.key === "Home" ? 0 : e.key === "End" ? last : Math.max(0, Math.min(last, active + (e.key === "ArrowDown" ? 1 : -1))));
      return;
    }
    // Type a few letters to jump to a matching row.
    if (e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey) {
      const now = Date.now();
      const text = (now - typed.current.at > 700 ? "" : typed.current.text) + e.key.toLowerCase();
      typed.current = { text, at: now };
      const hit = options.findIndex((o) => o.label.toLowerCase().startsWith(text));
      const loose = hit >= 0 ? hit : options.findIndex((o) => o.label.toLowerCase().includes(text));
      if (loose >= 0) setActive(loose);
    }
  };

  return (
    <>
      <button
        ref={btn}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-activedescendant={open ? `${id}-${active}` : undefined}
        aria-label={ariaLabel}
        onClick={() => (open ? hide() : show())}
        onKeyDown={onKey}
        className={clsx(
          "flex cursor-pointer items-center justify-between gap-2 text-left text-fg outline-none transition",
          compact
            ? "h-9 rounded-[10px] bg-white/[0.06] px-3 text-[13px] shadow-[inset_0_0_0_1px_rgba(255,255,255,0.08)] hover:bg-white/[0.09] focus-visible:shadow-[inset_0_0_0_1px_rgba(125,162,255,0.6)]"
            : "h-11 w-full rounded-[12px] border border-transparent bg-white/[0.05] px-4 text-[15px] hover:bg-white/[0.07] focus-visible:border-cyan/60 max-md:h-12",
          !compact && open && "border-cyan/60 bg-white/[0.07]",
          className,
        )}
      >
        <span className="min-w-0 truncate">{current?.label ?? ""}</span>
        <svg viewBox="0 0 16 16" aria-hidden className={clsx("size-3.5 shrink-0 text-muted transition-transform duration-200", open && "rotate-180")}>
          <path d="M3.5 6l4.5 4.5L12.5 6" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {pos &&
        createPortal(
          <div
            ref={list}
            id={id}
            role="listbox"
            aria-label={ariaLabel}
            data-lenis-prevent
            style={{ left: pos.left, top: pos.top, width: pos.width, maxHeight: pos.maxH }}
            className="app-theme fixed z-[70] overflow-y-auto overscroll-contain rounded-[14px] bg-[#17181b] p-1.5 text-fg shadow-[inset_0_0_0_1px_rgba(255,255,255,0.1),0_18px_48px_-12px_rgba(0,0,0,0.8)]"
          >
            {options.map((o, i) => {
              const chosen = o.value === value;
              return (
                <div
                  key={o.value}
                  id={`${id}-${i}`}
                  data-i={i}
                  role="option"
                  aria-selected={chosen}
                  // Keep focus on the field so the keyboard keeps working after a press.
                  onPointerDown={(e) => e.preventDefault()}
                  onPointerMove={() => i !== active && setActive(i)}
                  onClick={() => pick(i)}
                  className={clsx(
                    "flex min-h-9 cursor-pointer items-center justify-between gap-3 rounded-[9px] px-3 py-2 leading-snug select-none max-md:min-h-11",
                    compact ? "text-[13px]" : "text-[14px]",
                    i === active && "bg-white/[0.08]",
                    chosen ? "text-fg" : "text-muted",
                  )}
                >
                  <span className="min-w-0 break-words">{o.label}</span>
                  {chosen && (
                    <svg viewBox="0 0 16 16" aria-hidden className="size-3.5 shrink-0 text-cyan">
                      <path d="M3 8.5l3.2 3.2L13 4.8" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  )}
                </div>
              );
            })}
          </div>,
          document.body,
        )}
    </>
  );
}

export function Stat({
  label,
  value,
  unit,
  accent,
  sub,
  action,
}: {
  label: string;
  value: string;
  unit?: string;
  accent?: "cyan" | "violet" | "mint";
  sub?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="glass rounded-[22px] p-5">
      <div className="flex items-center justify-between gap-2">
        <div className="text-[13px] text-muted">{label}</div>
        {action}
      </div>
      <div className="mt-2 flex items-baseline gap-1.5">
        <span
          className={clsx(
            "font-display text-[30px] leading-none font-medium tracking-[-0.04em] tabular-nums",
            accent === "cyan" && "text-cyan",
            accent === "violet" && "text-violet",
            accent === "mint" && "text-mint",
            !accent && "text-fg",
          )}
        >
          {value}
        </span>
        {unit && <span className="text-[13px] text-muted">{unit}</span>}
      </div>
      {sub && <div className="mt-1.5 text-[12px] leading-snug text-dim">{sub}</div>}
    </div>
  );
}

export function Badge({ children, tone = "dim" }: { children: ReactNode; tone?: "dim" | "ok" | "warn" | "bad" | "info" }) {
  return (
    <span
      className={clsx(
        "inline-flex items-center gap-1.5 rounded-md px-2 py-[3px] text-[11.5px] leading-[1.3] font-medium whitespace-nowrap",
        tone === "dim" && "bg-white/[0.07] text-muted",
        tone === "ok" && "bg-mint/15 text-mint",
        tone === "warn" && "bg-amber-400/10 text-amber-200",
        tone === "bad" && "bg-red-500/10 text-red-300",
        tone === "info" && "bg-lp-blue/20 text-cyan",
      )}
    >
      {children}
    </span>
  );
}

export function Notice({ kind, children }: { kind: "error" | "ok" | "info"; children: ReactNode }) {
  return (
    <div
      role={kind === "error" ? "alert" : "status"}
      className={clsx(
        "rounded-[12px] border px-4 py-3 text-[13px] leading-relaxed",
        kind === "error" && "border-red-400/25 bg-red-500/10 text-red-200",
        kind === "ok" && "border-mint/25 bg-mint/10 text-mint",
        kind === "info" && "border-cyan/20 bg-lp-blue/10 text-cyan",
      )}
    >
      {children}
    </div>
  );
}

/** Placeholder rows shown while a list loads. */
export function Skeleton({ rows = 3, label }: { rows?: number; label?: string }) {
  const t = useT();
  return (
    <div role="status" aria-label={label ?? t("Loading", "加载中")} className="space-y-2">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="h-14 animate-pulse rounded-[14px] bg-white/[0.045]" style={{ animationDelay: `${i * 120}ms`, opacity: 1 - i * 0.22 }} />
      ))}
    </div>
  );
}

/** Runs one user action at a time and keeps its result or error to show. */
export function useAction() {
  const locale = useLocale();
  const [busy, setBusy] = useState<string>();
  const [msg, setMsg] = useState<{ kind: "ok" | "error" | "info"; text: ReactNode }>();
  const run = async (name: string, fn: () => Promise<ReactNode | void>) => {
    setBusy(name);
    setMsg(undefined);
    try {
      const r = await fn();
      if (r) setMsg({ kind: "ok", text: r });
    } catch (e) {
      setMsg({ kind: "error", text: friendlyError(e, locale) });
    } finally {
      setBusy(undefined);
    }
  };
  return { busy, msg, setMsg, run };
}
