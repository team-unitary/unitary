import type { CSSProperties } from "react";

// A night sky for a card or a page: small stars that twinkle. Nothing moves across it.
// Positions come from a fixed seed, so the server and the browser draw the same sky.
function seeded(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

const rnd = seeded(20261221);
const STARS = Array.from({ length: 90 }, () => {
  const big = rnd() > 0.86;
  return {
    left: `${(rnd() * 100).toFixed(2)}%`,
    top: `${(rnd() * 100).toFixed(2)}%`,
    size: big ? 2.2 : rnd() > 0.5 ? 1.4 : 1,
    glow: big,
    min: (0.12 + rnd() * 0.2).toFixed(2),
    max: (big ? 0.95 : 0.45 + rnd() * 0.4).toFixed(2),
    dur: `${(2.4 + rnd() * 4.2).toFixed(2)}s`,
    delay: `${(-rnd() * 6).toFixed(2)}s`,
  };
});

export function Stars({ className }: { className?: string }) {
  return (
    <div aria-hidden className={`lp-stars ${className ?? ""}`}>
      {STARS.map((s, i) => (
        <span
          key={i}
          className={s.glow ? "lp-star lp-star-glow" : "lp-star"}
          style={{ left: s.left, top: s.top, width: s.size, height: s.size, animationDuration: s.dur, animationDelay: s.delay, "--lo": s.min, "--hi": s.max } as CSSProperties}
        />
      ))}
    </div>
  );
}
