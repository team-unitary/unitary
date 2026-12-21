"use client";
// Small UI kit for the app screens, matching the landing page's glass style.
import clsx from "clsx";
import { motion } from "motion/react";
import { useState, type ReactNode } from "react";
import { friendlyError } from "@/lib/unitary";
import { haptic } from "@/components/ui/Button";

export function Panel({ title, sub, children, className, right }: { title?: string; sub?: string; children: ReactNode; className?: string; right?: ReactNode }) {
  return (
    <section className={clsx("glass rounded-[26px] p-5 sm:p-6 md:rounded-3xl", className)}>
      {(title || right) && (
        <header className="mb-4">
          <div className="flex min-h-9 items-center justify-between gap-4">
            {title && <h2 className="text-[17px] font-medium tracking-[-0.01em] text-fg">{title}</h2>}
            {right}
          </div>
          {sub && <p className="mt-1.5 text-[13px] leading-relaxed text-muted">{sub}</p>}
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
      whileTap={disabled || busy ? undefined : { scale: 0.96 }}
      transition={{ type: "spring", stiffness: 500, damping: 30 }}
      onClick={() => {
        haptic();
        onClick?.();
      }}
      disabled={disabled || busy}
      className={clsx(
        "inline-flex h-10 items-center justify-center gap-2 rounded-full px-5 text-[14px] max-md:h-11 font-medium whitespace-nowrap transition-opacity disabled:cursor-not-allowed disabled:opacity-45",
        variant === "primary" && "bg-[linear-gradient(180deg,#ffffff,#dfe6f1)] text-ink shadow-[0_8px_24px_-10px_rgba(103,232,249,0.6)]",
        variant === "glass" && "glass text-fg",
        variant === "danger" && "border border-red-400/30 bg-red-500/10 text-red-200",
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
      <span className="mb-1.5 block text-[12px] font-medium tracking-wide text-muted uppercase">{label}</span>
      {children}
      {hint && <span className="mt-1.5 block text-[12px] text-dim">{hint}</span>}
    </label>
  );
}

export const inputCls =
  "h-11 w-full rounded-2xl border border-line max-md:h-12 bg-white/[0.03] px-4 text-[15px] text-fg placeholder:text-dim outline-none transition focus:border-cyan/50 focus:bg-white/[0.05]";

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
    <div className="glass rounded-3xl p-5">
      <div className="flex items-center justify-between gap-2">
        <div className="text-[12px] tracking-wide text-muted uppercase">{label}</div>
        {action}
      </div>
      <div className="mt-2 flex items-baseline gap-1.5">
        <span
          className={clsx(
            "text-[28px] font-medium tracking-[-0.03em] tabular-nums",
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
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[12px] font-medium whitespace-nowrap",
        tone === "dim" && "bg-white/5 text-muted",
        tone === "ok" && "bg-mint/10 text-mint",
        tone === "warn" && "bg-amber-400/10 text-amber-200",
        tone === "bad" && "bg-red-500/10 text-red-300",
        tone === "info" && "bg-cyan/10 text-cyan",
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
        "rounded-2xl border px-4 py-3 text-[13px]",
        kind === "error" && "border-red-400/25 bg-red-500/10 text-red-200",
        kind === "ok" && "border-mint/25 bg-mint/10 text-mint",
        kind === "info" && "border-cyan/20 bg-cyan/5 text-cyan",
      )}
    >
      {children}
    </div>
  );
}

/** Placeholder rows shown while a list loads. */
export function Skeleton({ rows = 3, label = "Loading" }: { rows?: number; label?: string }) {
  return (
    <div role="status" aria-label={label} className="space-y-2">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="h-14 animate-pulse rounded-2xl bg-white/[0.045]" style={{ animationDelay: `${i * 120}ms`, opacity: 1 - i * 0.22 }} />
      ))}
    </div>
  );
}

/** Runs one user action at a time and keeps its result or error to show. */
export function useAction() {
  const [busy, setBusy] = useState<string>();
  const [msg, setMsg] = useState<{ kind: "ok" | "error" | "info"; text: ReactNode }>();
  const run = async (name: string, fn: () => Promise<ReactNode | void>) => {
    setBusy(name);
    setMsg(undefined);
    try {
      const r = await fn();
      if (r) setMsg({ kind: "ok", text: r });
    } catch (e) {
      setMsg({ kind: "error", text: friendlyError(e) });
    } finally {
      setBusy(undefined);
    }
  };
  return { busy, msg, setMsg, run };
}
