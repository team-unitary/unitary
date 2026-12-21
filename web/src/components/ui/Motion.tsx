"use client";

import { animate, motion, useInView, useReducedMotion } from "motion/react";
import clsx from "clsx";
import { useEffect, useRef, useState, type ReactNode } from "react";

export const spring = { type: "spring" as const, stiffness: 260, damping: 30, mass: 0.9 };

export function Reveal({
  children,
  delay = 0,
  className,
  y = 22,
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
      viewport={{ once: true, margin: "-70px" }}
      transition={{ duration: 0.9, delay, ease: [0.16, 1, 0.3, 1] }}
    >
      {children}
    </motion.div>
  );
}

export function CountUp({
  to,
  decimals = 0,
  className,
  prefix = "",
  suffix = "",
}: {
  to: number;
  decimals?: number;
  className?: string;
  prefix?: string;
  suffix?: string;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true, margin: "-40px" });
  const reduce = useReducedMotion();
  const [val, setVal] = useState(reduce ? to : 0);

  useEffect(() => {
    if (!inView || reduce) return;
    const c = animate(0, to, { duration: 1.6, ease: [0.16, 1, 0.3, 1], onUpdate: setVal });
    return () => c.stop();
  }, [inView, to, reduce]);

  return (
    <span ref={ref} className={clsx("num", className)}>
      {prefix}
      {(reduce ? to : val).toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}
      {suffix}
    </span>
  );
}

/** Animates smoothly between numeric values whenever `value` changes. */
export function AnimatedNumber({ value, decimals = 0, className }: { value: number; decimals?: number; className?: string }) {
  const [display, setDisplay] = useState(value);
  const prev = useRef(value);
  useEffect(() => {
    const c = animate(prev.current, value, {
      duration: 0.6,
      ease: [0.16, 1, 0.3, 1],
      onUpdate: setDisplay,
    });
    prev.current = value;
    return () => c.stop();
  }, [value]);
  return (
    <span className={clsx("num", className)}>
      {display.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}
    </span>
  );
}

export function SectionHeading({
  eyebrow,
  title,
  sub,
  align = "center",
}: {
  eyebrow: string;
  title: ReactNode;
  sub?: ReactNode;
  align?: "center" | "left";
}) {
  return (
    <div className={clsx("mx-auto max-w-[720px]", align === "center" ? "text-left md:text-center" : "mx-0 text-left")}>
      <Reveal>
        <div className={clsx("flex items-center gap-3", align === "center" && "md:justify-center")}>
          <span className="h-px w-6 bg-gradient-to-r from-transparent to-cyan/70 max-md:hidden" />
          <span className="eyebrow">{eyebrow}</span>
          <span className="h-px w-6 bg-gradient-to-l from-transparent to-violet/70" />
        </div>
      </Reveal>
      <Reveal delay={0.06}>
        <h2
          className={clsx(
            "mt-4 text-[36px] leading-[1.02] font-semibold tracking-[-0.04em] text-balance sm:text-[46px] md:mt-5 md:leading-[1.05] md:tracking-[-0.035em]",
            align === "center" ? "lg:text-[54px]" : "lg:text-[48px]",
          )}
        >
          {title}
        </h2>
      </Reveal>
      {sub && (
        <Reveal delay={0.12}>
          <p className="mt-4 text-[16px] leading-relaxed text-pretty text-muted sm:text-[17px] md:mt-5">{sub}</p>
        </Reveal>
      )}
    </div>
  );
}

export function Serif({ children }: { children: ReactNode }) {
  return <span className="font-serif font-normal italic tracking-[-0.01em]">{children}</span>;
}
