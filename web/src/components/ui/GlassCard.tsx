"use client";

import { motion, useMotionValue, useReducedMotion, useSpring, useTransform } from "motion/react";
import clsx from "clsx";
import { useRef, type ReactNode, type PointerEvent } from "react";

type Props = {
  children: ReactNode;
  className?: string;
  tilt?: boolean;
  glow?: boolean;
  as?: "div" | "article" | "li";
};

/** Glass surface with a pointer-following light and optional 3D tilt (mouse only). */
export function GlassCard({ children, className, tilt = false, glow = true }: Props) {
  const reduce = useReducedMotion();
  const ref = useRef<HTMLDivElement>(null);
  const px = useMotionValue(0.5);
  const py = useMotionValue(0.5);
  const rx = useSpring(useTransform(py, [0, 1], [5, -5]), { stiffness: 200, damping: 22 });
  const ry = useSpring(useTransform(px, [0, 1], [-6, 6]), { stiffness: 200, damping: 22 });
  const gx = useTransform(px, (v) => `${v * 100}%`);
  const gy = useTransform(py, (v) => `${v * 100}%`);

  const onMove = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== "mouse" || !ref.current) return;
    const r = ref.current.getBoundingClientRect();
    px.set((e.clientX - r.left) / r.width);
    py.set((e.clientY - r.top) / r.height);
  };
  const onLeave = () => {
    px.set(0.5);
    py.set(0.5);
  };

  const doTilt = tilt && !reduce;

  return (
    <motion.div
      ref={ref}
      onPointerMove={onMove}
      onPointerLeave={onLeave}
      whileTap={reduce ? undefined : { scale: 0.985 }}
      transition={{ type: "spring", stiffness: 400, damping: 30 }}
      style={
        doTilt
          ? { rotateX: rx, rotateY: ry, transformPerspective: 1000, ["--gx" as string]: gx, ["--gy" as string]: gy }
          : { ["--gx" as string]: gx, ["--gy" as string]: gy }
      }
      className={clsx("glass group/card relative overflow-hidden rounded-[28px]", className)}
    >
      {glow && (
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-500 group-hover/card:opacity-100"
          style={{
            background:
              "radial-gradient(420px circle at var(--gx) var(--gy), rgba(103,232,249,0.12), rgba(167,139,250,0.06) 40%, transparent 70%)",
          }}
        />
      )}
      <div className="relative">{children}</div>
    </motion.div>
  );
}
