"use client";

import { motion, useMotionValue, useReducedMotion, useSpring } from "motion/react";
import clsx from "clsx";
import { useRef, type ReactNode, type PointerEvent } from "react";

type Props = {
  children: ReactNode;
  href?: string;
  onClick?: () => void;
  variant?: "primary" | "glass" | "ghost";
  size?: "sm" | "md" | "lg";
  className?: string;
  magnetic?: boolean;
  type?: "button" | "submit";
  ariaLabel?: string;
};

const sizes = {
  sm: "h-9 px-4 text-[13px]",
  md: "h-11 px-5 text-[14px]",
  lg: "h-13 px-7 text-[15px]",
};

const variants = {
  primary:
    "text-ink bg-[linear-gradient(180deg,#ffffff,#dfe6f1)] shadow-[inset_0_1px_0_rgba(255,255,255,0.9),inset_0_-2px_6px_rgba(0,0,0,0.08),0_10px_30px_-10px_rgba(103,232,249,0.55),0_2px_6px_rgba(0,0,0,0.4)]",
  glass: "glass text-fg",
  ghost: "text-muted hover:text-fg",
};

export function haptic(ms = 8) {
  if (typeof navigator !== "undefined" && "vibrate" in navigator) {
    try {
      navigator.vibrate(ms);
    } catch {}
  }
}

export function Button({
  children,
  href,
  onClick,
  variant = "primary",
  size = "md",
  className,
  magnetic = true,
  type = "button",
  ariaLabel,
}: Props) {
  const reduce = useReducedMotion();
  const ref = useRef<HTMLElement | null>(null);
  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const sx = useSpring(x, { stiffness: 300, damping: 20, mass: 0.4 });
  const sy = useSpring(y, { stiffness: 300, damping: 20, mass: 0.4 });

  const onMove = (e: PointerEvent<HTMLElement>) => {
    if (!magnetic || reduce || e.pointerType !== "mouse" || !ref.current) return;
    const r = ref.current.getBoundingClientRect();
    x.set((e.clientX - (r.left + r.width / 2)) * 0.22);
    y.set((e.clientY - (r.top + r.height / 2)) * 0.3);
  };
  const onLeave = () => {
    x.set(0);
    y.set(0);
  };

  const cls = clsx(
    "group relative inline-flex select-none items-center justify-center gap-2 overflow-hidden rounded-full font-medium tracking-[-0.01em] whitespace-nowrap transition-colors duration-300",
    sizes[size],
    variants[variant],
    className,
  );

  const inner = (
    <>
      {variant !== "ghost" && (
        <span
          aria-hidden
          className="pointer-events-none absolute inset-y-0 -left-1/2 w-1/2 -skew-x-12 bg-gradient-to-r from-transparent via-white/40 to-transparent opacity-0 transition-all duration-700 ease-out group-hover:left-[120%] group-hover:opacity-100"
        />
      )}
      <span className="relative z-10 inline-flex items-center gap-2">{children}</span>
    </>
  );

  const common = {
    className: cls,
    style: { x: sx, y: sy },
    onPointerMove: onMove,
    onPointerLeave: onLeave,
    onPointerDown: () => haptic(),
    whileTap: reduce ? undefined : { scale: 0.955 },
    whileHover: reduce ? undefined : { scale: 1.02 },
    transition: { type: "spring" as const, stiffness: 420, damping: 26 },
    "aria-label": ariaLabel,
  };

  if (href) {
    return (
      <motion.a
        ref={(el) => {
          ref.current = el;
        }}
        href={href}
        onClick={onClick}
        {...common}
      >
        {inner}
      </motion.a>
    );
  }
  return (
    <motion.button
      ref={(el) => {
        ref.current = el;
      }}
      type={type}
      onClick={onClick}
      {...common}
    >
      {inner}
    </motion.button>
  );
}

export function Arrow({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 16 16"
      className={clsx("size-3.5 transition-transform duration-300 group-hover:translate-x-0.5", className)}
      fill="none"
      aria-hidden
    >
      <path d="M3 8h10M9 4l4 4-4 4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
