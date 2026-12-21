"use client";

import { AnimatePresence, motion, useMotionValueEvent, useScroll } from "motion/react";
import clsx from "clsx";
import { useEffect, useState } from "react";
import { BRAND, NAV } from "@/lib/site";
import { Arrow, Button, haptic } from "@/components/ui/Button";
import { useActiveSection, useIsMobile } from "@/components/ui/hooks";

const NAV_IDS = NAV.map((n) => n.id);

export function Logo({ className }: { className?: string }) {
  return (
    <a href="#top" className={clsx("group flex items-center gap-2.5", className)} aria-label={`${BRAND.name} home`}>
      <span className="relative grid size-8 place-items-center">
        <span className="absolute inset-0 rounded-[10px] bg-[conic-gradient(from_200deg,#67e8f9,#a78bfa,#f0abfc,#67e8f9)] opacity-90 blur-[0.5px] transition-transform duration-700 group-hover:rotate-180" />
        <span className="absolute inset-[1.5px] rounded-[8.5px] bg-ink" />
        <span className="relative size-2.5 rounded-full bg-[radial-gradient(circle_at_30%_30%,#fff,#67e8f9_60%,#a78bfa)] shadow-[0_0_12px_rgba(103,232,249,0.8)]" />
      </span>
      <span className="text-[17px] font-semibold tracking-[-0.03em]">{BRAND.name}</span>
    </a>
  );
}

export function Navbar() {
  const { scrollY } = useScroll();
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
  const [hovered, setHovered] = useState<string | null>(null);
  const [away, setAway] = useState(false);
  const active = useActiveSection(NAV_IDS);
  const mobile = useIsMobile();

  useMotionValueEvent(scrollY, "change", (v) => {
    setScrolled(v > 24);
    // Phones: the bar steps aside while reading down and returns on the way back up.
    const d = v - (scrollY.getPrevious() ?? 0);
    if (v < 320 || d < -6) setAway(false);
    else if (d > 6) setAway(true);
  });

  // Lock scroll while the mobile sheet is open
  useEffect(() => {
    const l = window.__lenis;
    if (open) {
      l?.stop();
      document.documentElement.style.overflow = "hidden";
    } else {
      l?.start();
      document.documentElement.style.overflow = "";
    }
  }, [open]);

  const highlight = hovered ?? active;

  return (
    <>
      <motion.header
        initial={{ y: -40, opacity: 0 }}
        animate={{ y: mobile && away && !open ? -110 : 0, opacity: 1 }}
        transition={{ duration: scrolled ? 0.5 : 1, ease: [0.16, 1, 0.3, 1], delay: scrolled ? 0 : 0.1 }}
        className="fixed inset-x-0 top-0 z-50 flex justify-center px-3 pt-[max(12px,env(safe-area-inset-top))] sm:px-5 sm:pt-4"
      >
        <motion.nav
          aria-label="Main"
          animate={{
            maxWidth: scrolled ? 920 : 1160,
            paddingTop: scrolled ? 8 : 10,
            paddingBottom: scrolled ? 8 : 10,
          }}
          transition={{ type: "spring", stiffness: 260, damping: 32 }}
          className={clsx(
            "glass flex w-full items-center justify-between rounded-full pr-2 pl-4 transition-[background] duration-500 sm:pl-5",
            scrolled && "glass-strong",
          )}
        >
          <Logo />

          <ul className="hidden items-center md:flex" onMouseLeave={() => setHovered(null)}>
            {NAV.map((n) => (
              <li key={n.id}>
                <a
                  href={`#${n.id}`}
                  onMouseEnter={() => setHovered(n.id)}
                  className={clsx(
                    "relative block rounded-full px-3.5 py-2 text-[13.5px] transition-colors duration-300",
                    highlight === n.id ? "text-fg" : "text-muted",
                  )}
                >
                  {highlight === n.id && (
                    <motion.span
                      layoutId="nav-pill"
                      className="absolute inset-0 rounded-full bg-white/[0.07] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]"
                      transition={{ type: "spring", stiffness: 380, damping: 32 }}
                    />
                  )}
                  <span className="relative">{n.label}</span>
                </a>
              </li>
            ))}
          </ul>

          <div className="flex items-center gap-1.5">
            <span className="hidden lg:block">
              <Button href="#developers" variant="ghost" size="sm" magnetic={false}>
                Docs
              </Button>
            </span>
            <span className="hidden sm:block">
              <Button href="/app" size="sm">
                Launch app <Arrow />
              </Button>
            </span>
            <motion.button
              type="button"
              aria-label={open ? "Close menu" : "Open menu"}
              aria-expanded={open}
              onClick={() => {
                haptic();
                setOpen((o) => !o);
              }}
              whileTap={{ scale: 0.9 }}
              className="relative grid size-10 place-items-center rounded-full bg-white/[0.06] md:hidden"
            >
              <motion.span
                animate={open ? { rotate: 45, y: 0 } : { rotate: 0, y: -3.5 }}
                transition={{ type: "spring", stiffness: 400, damping: 28 }}
                className="absolute h-[1.5px] w-4 rounded-full bg-fg"
              />
              <motion.span
                animate={open ? { rotate: -45, y: 0 } : { rotate: 0, y: 3.5 }}
                transition={{ type: "spring", stiffness: 400, damping: 28 }}
                className="absolute h-[1.5px] w-4 rounded-full bg-fg"
              />
            </motion.button>
          </div>
        </motion.nav>
      </motion.header>

      <AnimatePresence>
        {open && (
          <motion.div
            className="fixed inset-0 z-40 md:hidden"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.3 }}
          >
            <div className="absolute inset-0 bg-ink/60 backdrop-blur-xl" onClick={() => setOpen(false)} />
            <motion.div
              initial={{ y: -16, opacity: 0, scale: 0.98 }}
              animate={{ y: 0, opacity: 1, scale: 1 }}
              exit={{ y: -10, opacity: 0, scale: 0.98 }}
              transition={{ type: "spring", stiffness: 320, damping: 30 }}
              className="glass glass-strong absolute inset-x-3 top-[calc(max(12px,env(safe-area-inset-top))+64px)] rounded-[28px] p-3"
            >
              <ul>
                {NAV.map((n, i) => (
                  <motion.li
                    key={n.id}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.04 * i + 0.05, type: "spring", stiffness: 300, damping: 28 }}
                  >
                    <a
                      href={`#${n.id}`}
                      onClick={() => {
                        haptic();
                        setOpen(false);
                      }}
                      className="flex items-center justify-between rounded-2xl px-4 py-4 text-[17px] font-medium tracking-[-0.02em] active:bg-white/[0.06]"
                    >
                      {n.label}
                      <Arrow className="text-dim" />
                    </a>
                  </motion.li>
                ))}
              </ul>
              <div className="mt-2 grid grid-cols-2 gap-2 p-1">
                <Button
                  href="#developers"
                  variant="glass"
                  size="lg"
                  className="w-full"
                  magnetic={false}
                  onClick={() => setOpen(false)}
                >
                  Docs
                </Button>
                <Button
                  href="/app"
                  size="lg"
                  className="w-full"
                  magnetic={false}
                  onClick={() => setOpen(false)}
                >
                  Launch app
                </Button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
