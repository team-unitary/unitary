"use client";

import clsx from "clsx";
import { Children, useRef, useState, type ReactNode } from "react";
import { haptic } from "./Button";

/**
 * Phone-only swipe deck: one card in focus, the next one peeking in, with a position indicator.
 * Bleeds to the screen edges, so place it inside a `px-5` section.
 */
export function Carousel({
  children,
  label,
  className,
  itemClassName = "w-[84%]",
}: {
  children: ReactNode;
  label: string;
  className?: string;
  itemClassName?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [idx, setIdx] = useState(0);
  const items = Children.toArray(children);

  const onScroll = () => {
    const el = ref.current;
    if (!el) return;
    const mid = el.scrollLeft + el.clientWidth / 2;
    let best = 0;
    let dist = Infinity;
    Array.from(el.children).forEach((c, i) => {
      const h = c as HTMLElement;
      const d = Math.abs(h.offsetLeft + h.offsetWidth / 2 - mid);
      if (d < dist) {
        dist = d;
        best = i;
      }
    });
    setIdx(best);
  };

  const go = (i: number) => {
    const el = ref.current;
    const c = el?.children[i] as HTMLElement | undefined;
    if (!el || !c) return;
    haptic(6);
    el.scrollTo({ left: c.offsetLeft - (el.clientWidth - c.offsetWidth) / 2, behavior: "smooth" });
  };

  const pad = (n: number) => String(n).padStart(2, "0");

  return (
    <div className={className}>
      <div
        ref={ref}
        onScroll={onScroll}
        role="group"
        aria-roledescription="carousel"
        aria-label={label}
        className="no-scrollbar relative -mx-5 flex snap-x snap-mandatory gap-3 overflow-x-auto overscroll-x-contain px-5 pt-1 pb-8"
      >
        {items.map((c, i) => (
          <div key={i} className={clsx("flex shrink-0 snap-center [&>*]:w-full", itemClassName)}>
            {c}
          </div>
        ))}
      </div>
      {items.length > 1 && (
        <div className="-mt-2 flex items-center justify-between">
          <div className="flex items-center">
            {items.map((_, i) => (
              <button key={i} onClick={() => go(i)} aria-label={`Show ${i + 1} of ${items.length}`} className="grid h-8 place-items-center px-[3px]">
                <span
                  className={clsx(
                    "block h-[5px] rounded-full transition-all duration-500 ease-[cubic-bezier(0.16,1,0.3,1)]",
                    i === idx ? "w-6 bg-[linear-gradient(90deg,#67e8f9,#a78bfa)]" : "w-[5px] bg-white/20",
                  )}
                />
              </button>
            ))}
          </div>
          <span className="num font-mono text-[11px] tracking-wider text-dim">
            <span className="text-fg">{pad(idx + 1)}</span> / {pad(items.length)}
          </span>
        </div>
      )}
    </div>
  );
}
