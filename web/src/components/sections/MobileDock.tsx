"use client";

import { AnimatePresence, motion, useMotionValueEvent, useScroll } from "motion/react";
import clsx from "clsx";
import { useState, type ReactNode } from "react";
import { Arrow, haptic } from "@/components/ui/Button";
import { useActiveSection } from "@/components/ui/hooks";

const stroke = { stroke: "currentColor", strokeWidth: 1.5, strokeLinecap: "round", strokeLinejoin: "round" } as const;

const ITEMS: Array<{ id: string; label: string; icon: ReactNode }> = [
  { id: "product", label: "Product", icon: <path d="M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z" {...stroke} /> },
  { id: "pricing", label: "Pricing", icon: <path d="M12 3a9 9 0 100 18 9 9 0 000-18zM14.6 9.4a3 3 0 100 5.2" {...stroke} /> },
  { id: "earn", label: "Earn", icon: <path d="M4 17l5-5 4 3 7-8M15 7h5v5" {...stroke} /> },
  { id: "developers", label: "Build", icon: <path d="M9 8l-4 4 4 4M15 8l4 4-4 4" {...stroke} /> },
];
const IDS = ITEMS.map((i) => i.id);

/** Phone-only bottom bar: section tabs plus the main action, shown once the hero buttons scroll away. */
export function MobileDock() {
  const { scrollY } = useScroll();
  const [shown, setShown] = useState(false);
  const active = useActiveSection(IDS);

  useMotionValueEvent(scrollY, "change", (v) => setShown(v > 420));

  return (
    <AnimatePresence>
      {shown && (
        <motion.div
          key="dock"
          initial={{ y: 110, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: 110, opacity: 0 }}
          transition={{ type: "spring", stiffness: 300, damping: 30 }}
          className="pointer-events-none fixed inset-x-0 bottom-0 z-30 md:hidden"
        >
          <div aria-hidden className="absolute inset-x-0 bottom-0 h-32 bg-gradient-to-t from-ink via-ink/75 to-transparent" />
          <nav
            aria-label="Sections"
            className="glass glass-strong pointer-events-auto relative mx-3 mb-[max(12px,env(safe-area-inset-bottom))] flex items-center gap-1 rounded-[26px] p-1.5"
          >
            {ITEMS.map((it) => {
              const on = active === it.id;
              return (
                <a
                  key={it.id}
                  href={`#${it.id}`}
                  onClick={() => haptic(6)}
                  aria-current={on ? "true" : undefined}
                  className={clsx(
                    "relative flex min-w-0 flex-1 flex-col items-center gap-1 rounded-[20px] py-2 transition-colors duration-300",
                    on ? "text-fg" : "text-dim",
                  )}
                >
                  {on && (
                    <motion.span
                      layoutId="dock-pill"
                      className="absolute inset-0 rounded-[20px] bg-white/[0.08] shadow-[inset_0_1px_0_rgba(255,255,255,0.1)]"
                      transition={{ type: "spring", stiffness: 380, damping: 32 }}
                    />
                  )}
                  <svg viewBox="0 0 24 24" fill="none" aria-hidden className={clsx("relative size-[21px]", on && "text-cyan")}>
                    {it.icon}
                  </svg>
                  <span className="relative text-[10.5px] font-medium tracking-[-0.01em]">{it.label}</span>
                </a>
              );
            })}
            <motion.a
              href="/app"
              onClick={() => haptic()}
              whileTap={{ scale: 0.94 }}
              transition={{ type: "spring", stiffness: 420, damping: 26 }}
              className="group ml-1 inline-flex h-[54px] shrink-0 items-center gap-1.5 rounded-[20px] bg-[linear-gradient(180deg,#ffffff,#dfe6f1)] px-4 text-[14px] font-semibold tracking-[-0.01em] text-ink shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_10px_26px_-10px_rgba(103,232,249,0.7)]"
            >
              Launch <Arrow />
            </motion.a>
          </nav>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
