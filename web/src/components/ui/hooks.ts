"use client";

import { useEffect, useState, useSyncExternalStore } from "react";

const PHONE = "(max-width: 767px)";

/** True below the `md` breakpoint. False on the server and during hydration. */
export function useIsMobile() {
  return useSyncExternalStore(
    (cb) => {
      const m = window.matchMedia(PHONE);
      m.addEventListener("change", cb);
      return () => m.removeEventListener("change", cb);
    },
    () => window.matchMedia(PHONE).matches,
    () => false,
  );
}

export const isPhone = () => typeof window !== "undefined" && window.matchMedia(PHONE).matches;

/** Id of the section currently crossing the middle of the screen. */
export function useActiveSection(ids: readonly string[]) {
  const [active, setActive] = useState<string | null>(null);
  const key = ids.join(",");
  useEffect(() => {
    const els = key
      .split(",")
      .map((id) => document.getElementById(id))
      .filter(Boolean) as HTMLElement[];
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((e) => {
          if (e.isIntersecting) setActive(e.target.id);
          else setActive((cur) => (cur === e.target.id ? null : cur));
        });
      },
      { rootMargin: "-45% 0px -50% 0px" },
    );
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [key]);
  return active;
}

/** Scroll the page to an element (or the top), through Lenis when it is running. */
export function scrollToTarget(target: HTMLElement | 0, offset = -16) {
  const lenis = window.__lenis;
  if (lenis) lenis.scrollTo(target, { offset: target === 0 ? 0 : offset, duration: target === 0 ? 0.01 : 0.9, force: true });
  else if (target === 0) window.scrollTo(0, 0);
  else window.scrollTo({ top: target.getBoundingClientRect().top + window.scrollY + offset, behavior: "smooth" });
}
