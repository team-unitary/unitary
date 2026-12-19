"use client";

import { motion, useReducedMotion, useScroll, useTransform } from "motion/react";

/** Fixed aurora light + faint grid behind the whole page. */
export function Background() {
  const reduce = useReducedMotion();
  const { scrollYProgress } = useScroll();
  const y1 = useTransform(scrollYProgress, [0, 1], ["0%", reduce ? "0%" : "-30%"]);
  const y2 = useTransform(scrollYProgress, [0, 1], ["0%", reduce ? "0%" : "25%"]);

  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 -z-10 overflow-hidden">
      <motion.div
        style={{ y: y1 }}
        className="absolute -top-[30vh] left-1/2 h-[90vh] w-[120vw] -translate-x-1/2 rounded-full opacity-60 blur-[120px]"
      >
        <div className="h-full w-full bg-[radial-gradient(closest-side,rgba(103,232,249,0.32),transparent_70%)]" />
      </motion.div>
      <motion.div
        style={{ y: y2 }}
        className="absolute top-[20vh] -right-[20vw] h-[80vh] w-[70vw] rounded-full opacity-50 blur-[120px]"
      >
        <div className="h-full w-full bg-[radial-gradient(closest-side,rgba(167,139,250,0.35),transparent_70%)]" />
      </motion.div>
      <div className="absolute bottom-[-30vh] -left-[20vw] h-[70vh] w-[70vw] rounded-full bg-[radial-gradient(closest-side,rgba(240,171,252,0.12),transparent_70%)] blur-[100px]" />
      <div
        className="absolute inset-0 opacity-[0.35]"
        style={{
          backgroundImage:
            "linear-gradient(rgba(255,255,255,0.035) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.035) 1px, transparent 1px)",
          backgroundSize: "64px 64px",
          maskImage: "radial-gradient(ellipse 80% 60% at 50% 0%, #000 30%, transparent 80%)",
          WebkitMaskImage: "radial-gradient(ellipse 80% 60% at 50% 0%, #000 30%, transparent 80%)",
        }}
      />
    </div>
  );
}
