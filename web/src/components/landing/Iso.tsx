"use client";

import { motion, useReducedMotion } from "motion/react";
import type { CSSProperties, ReactNode } from "react";
import { IMAGES, MARKS } from "@/components/app/TokenLogo";
import { useT } from "@/lib/i18n";
import { L } from "@/lib/locale";

/*
 * A tiny isometric drawing kit. Everything is placed in (x, y, z) space and projected to the screen:
 * x runs down to the right, y runs down to the left, z is up. Scenes are drawn back to front.
 */
const C = Math.cos(Math.PI / 6);
const S = 0.5;
const r = (n: number) => Math.round(n * 10) / 10;

type Pt = readonly [number, number];
export const P = (x: number, y: number, z = 0): Pt => [r((x - y) * C), r((x + y) * S - z)];
const poly = (a: Pt[]) => a.map((p) => p.join(",")).join(" ");

const LINE = "rgba(255,255,255,0.3)";
const FAINT = "rgba(255,255,255,0.12)";
const BLUE = "#2a5bf2";
const SKY = "#7da2ff";

type Tone = "ink" | "plate" | "blue" | "wire";
const TONES: Record<Tone, { top: string; left: string; right: string; stroke: string }> = {
  ink: { top: "#17181a", left: "#101112", right: "#0c0d0e", stroke: LINE },
  plate: { top: "#1d1e21", left: "#0a0a0b", right: "#060607", stroke: LINE },
  blue: { top: "#2a5bf2", left: "#1b3fb4", right: "#132f8c", stroke: "rgba(160,188,255,0.7)" },
  wire: { top: "rgba(255,255,255,0.015)", left: "rgba(255,255,255,0.03)", right: "rgba(255,255,255,0.01)", stroke: FAINT },
};

function Box({
  x,
  y,
  z = 0,
  w,
  d,
  h,
  tone = "ink",
}: {
  x: number;
  y: number;
  z?: number;
  w: number;
  d: number;
  h: number;
  tone?: Tone;
}) {
  const t = TONES[tone];
  const top = [P(x, y, z + h), P(x + w, y, z + h), P(x + w, y + d, z + h), P(x, y + d, z + h)];
  const left = [P(x, y + d, z + h), P(x + w, y + d, z + h), P(x + w, y + d, z), P(x, y + d, z)];
  const right = [P(x + w, y, z + h), P(x + w, y + d, z + h), P(x + w, y + d, z), P(x + w, y, z)];
  return (
    <g stroke={t.stroke} strokeWidth={1} strokeLinejoin="round">
      <polygon points={poly(left)} fill={t.left} />
      <polygon points={poly(right)} fill={t.right} />
      <polygon points={poly(top)} fill={t.top} />
    </g>
  );
}

/** Text lying flat on a top face, reading along the x axis. */
function TopText({ x, y, z = 0, children, size = 11, fill = "#f3f3f2", weight = 500 }: FaceText) {
  const [ex, ey] = P(x, y, z);
  return (
    <text
      transform={`matrix(${C},${S},${-C},${S},${ex},${ey})`}
      fontSize={size}
      fontWeight={weight}
      fill={fill}
      className="font-display"
      style={{ letterSpacing: "-0.02em" }}
    >
      {children}
    </text>
  );
}

/** Text on a face that looks down-left (the max-y side), reading along the x axis. */
function LeftText({ x, y, z = 0, children, size = 11, fill = "#f3f3f2", weight = 600 }: FaceText) {
  const [ex, ey] = P(x, y, z);
  return (
    <text
      transform={`matrix(${C},${S},0,1,${ex},${ey})`}
      fontSize={size}
      fontWeight={weight}
      fill={fill}
      className="font-display"
      style={{ letterSpacing: "-0.01em" }}
    >
      {children}
    </text>
  );
}

type FaceText = { x: number; y: number; z?: number; children: ReactNode; size?: number; fill?: string; weight?: number };

/** The Unitary mark laid flat on a top face, centred on (x, y). */
function FlatMark({ x, y, z = 0, s = 0.1, fill = "#fff" }: { x: number; y: number; z?: number; s?: number; fill?: string }) {
  const [ex, ey] = P(x, y, z);
  return (
    <g transform={`matrix(${C},${S},${-C},${S},${ex},${ey}) rotate(-45) scale(${s}) translate(-266,-197)`} fill={fill}>
      <path d="M151 0h152L152 261H0z" />
      <path d="M456 0l76 131-151 263H228l-76-132h153z" />
    </g>
  );
}

function Floor({ size, step = 60, id }: { size: number; step?: number; id: string }) {
  const lines: ReactNode[] = [];
  for (let i = -size; i <= size; i += step) {
    const a = P(i, -size);
    const b = P(i, size);
    const c = P(-size, i);
    const d = P(size, i);
    lines.push(<line key={`x${i}`} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} />);
    lines.push(<line key={`y${i}`} x1={c[0]} y1={c[1]} x2={d[0]} y2={d[1]} />);
  }
  return (
    <>
      <defs>
        <radialGradient id={id} cx="50%" cy="50%" r="50%">
          <stop offset="0" stopColor="#fff" stopOpacity="1" />
          <stop offset="0.55" stopColor="#fff" stopOpacity="0.5" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </radialGradient>
        <mask id={`${id}-m`}>
          <ellipse cx="0" cy="0" rx={size * 1.5} ry={size * 0.9} fill={`url(#${id})`} />
        </mask>
      </defs>
      <g stroke="rgba(255,255,255,0.055)" strokeWidth={1} mask={`url(#${id}-m)`}>
        {lines}
      </g>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Hero: tokens ride a belt into the vault, running machines come out. */
/* ------------------------------------------------------------------ */

const BELT_FROM = -560;
const BELT_RUN = 520;
const TILES = ["USDG", "ETH", "TSLA", "NVDA", "MSFT"];

/** A token's logo as a round badge on a face that looks down-left, centred on (x, y, z). `d` is its diameter. */
function FaceLogo({ symbol, x, y, z, d }: { symbol: string; x: number; y: number; z: number; d: number }) {
  const [ex, ey] = P(x, y, z);
  const mark = MARKS[symbol];
  const img = IMAGES[symbol];
  if (!mark && !img) return null;
  const clip = `tile-logo-${symbol}`;
  const px = img ? d * img.scale : 0;
  return (
    <g transform={`matrix(${C},${S},0,1,${ex},${ey})`}>
      <clipPath id={clip}>
        <circle r={d / 2} />
      </clipPath>
      <circle r={d / 2} fill={(mark ?? img).bg} />
      {mark ? (
        <path d={mark.path} fill={mark.fg} transform={`scale(${(d * 0.58) / 24}) translate(-12,-12)`} />
      ) : (
        <image href={img.src} x={-px / 2} y={-px / 2} width={px} height={px} clipPath={`url(#${clip})`} />
      )}
      <circle r={d / 2} fill="none" stroke="rgba(255,255,255,0.18)" />
    </g>
  );
}

function Tile({ label }: { label: string }) {
  // A thin slab standing on the belt, its face turned to the viewer: the token's logo, with its ticker under it.
  const x = BELT_FROM;
  const [tx, ty] = P(x + 32, 26, 25);
  return (
    <>
      <Box x={x} y={14} z={14} w={64} d={12} h={64} tone="plate" />
      <polygon
        points={poly([P(x + 5, 26, 73), P(x + 59, 26, 73), P(x + 59, 26, 19), P(x + 5, 26, 19)])}
        fill="#060607"
        stroke="rgba(255,255,255,0.16)"
      />
      <FaceLogo symbol={label} x={x + 32} y={26} z={52} d={30} />
      <text
        transform={`matrix(${C},${S},0,1,${tx},${ty})`}
        textAnchor="middle"
        fontSize={10.5}
        fontWeight={600}
        fill="#fff"
        className="font-display"
        style={{ letterSpacing: "0.02em" }}
      >
        {label}
      </text>
    </>
  );
}

export function HeroScene() {
  const t = useT();
  const reduce = useReducedMotion();
  const [tx, ty] = P(BELT_RUN, 0);
  const wire = P(190, 45);
  const wire2 = P(250, 45);
  return (
    <svg viewBox="-590 -345 1160 700" className="h-auto w-full" role="img" aria-label={t("Tokens go in, running GPUs come out", "代币进去，运行中的 GPU 出来")}>
      <defs>
        <radialGradient id="hero-light" cx="50%" cy="50%" r="50%">
          <stop offset="0" stopColor={BLUE} stopOpacity="0.5" />
          <stop offset="1" stopColor={BLUE} stopOpacity="0" />
        </radialGradient>
        <linearGradient id="hero-beam" x1="0" y1="1" x2="0" y2="0">
          <stop offset="0" stopColor={SKY} stopOpacity="0.5" />
          <stop offset="1" stopColor={SKY} stopOpacity="0" />
        </linearGradient>
      </defs>
      <ellipse cx="60" cy="150" rx="520" ry="210" fill="url(#hero-light)" opacity="0.55" />
      <Floor size={660} id="hero-floor" />

      {/* Belt */}
      <Box x={BELT_FROM - 30} y={0} w={BELT_RUN + 90} d={90} h={14} tone="ink" />
      {Array.from({ length: 9 }, (_, i) => {
        const a = P(BELT_FROM + 20 + i * 62, 90, 7);
        return <ellipse key={i} cx={a[0]} cy={a[1]} rx="2.6" ry="4.2" fill="#f3f3f2" opacity="0.75" />;
      })}
      {Array.from({ length: 8 }, (_, i) => {
        const a = P(BELT_FROM + i * 70, 0, 14);
        const b = P(BELT_FROM + i * 70, 90, 14);
        return <line key={i} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke={FAINT} />;
      })}

      {/* Tokens */}
      {TILES.map((label, i) => (
        <g
          key={label}
          className="lp-belt"
          style={
            {
              "--tx": `${tx}px`,
              "--ty": `${ty}px`,
              animationDelay: `${(-14 / TILES.length) * i}s`,
              ...(reduce ? { transform: `translate(${(tx / TILES.length) * i}px, ${(ty / TILES.length) * i}px)` } : null),
            } as CSSProperties
          }
        >
          <Tile label={label} />
        </g>
      ))}

      {/* Vault */}
      <Box x={0} y={-50} w={190} d={190} h={210} tone="ink" />
      <polygon points={poly([P(18, 140, 150), P(172, 140, 150), P(172, 140, 0), P(18, 140, 0)])} fill="#08090a" stroke={LINE} />
      {[56, 95, 134].map((x) => {
        const a = P(x, 140, 150);
        const b = P(x, 140, 0);
        return <line key={x} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke={LINE} />;
      })}
      <polygon points={poly([P(190, -20, 150), P(190, 40, 150), P(190, 40, 40), P(190, -20, 40)])} fill="none" stroke={FAINT} />
      <ellipse cx={P(40, 140, 178)[0]} cy={P(40, 140, 178)[1]} rx="7" ry="9" fill={BLUE} />
      <ellipse cx={P(70, 140, 178)[0]} cy={P(70, 140, 178)[1]} rx="7" ry="9" fill="none" stroke={LINE} />
      {/* The mint plate on top, with a column of light */}
      <Box x={50} y={0} z={210} w={90} d={90} h={12} tone="blue" />
      <FlatMark x={95} y={45} z={222} s={0.105} />
      <polygon points={poly([P(50, 90, 222), P(140, 90, 222), P(140, 90, 340), P(50, 90, 340)])} fill="url(#hero-beam)" opacity="0.3" />
      <polygon points={poly([P(140, 0, 222), P(140, 90, 222), P(140, 90, 340), P(140, 0, 340)])} fill="url(#hero-beam)" opacity="0.18" />

      {/* Out the other side */}
      <line x1={wire[0]} y1={wire[1]} x2={wire2[0]} y2={wire2[1]} stroke={LINE} />
      <circle cx={wire[0] + 18} cy={wire[1] + 10} r="4" fill="#0f1011" stroke={SKY} />
      <line x1={P(250, 45)[0]} y1={P(250, 45)[1]} x2={P(560, 45)[0]} y2={P(560, 45)[1]} stroke={SKY} className="lp-dash" opacity="0.7" />

      <g className="lp-bob" style={{ animationDelay: "-1s" }}>
        <Box x={250} y={-20} w={140} d={130} h={20} tone="plate" />
        <Done x={282} y={8} z={20} />
        <TopText x={300} y={52} z={20} size={13} weight={600}>
          {t("Running", "运行中")}
        </TopText>
        <TopText x={287} y={70} z={20} size={10} fill="#a3a29d" weight={400}>
          {t("H100 SXM · SSH ready", "H100 SXM · SSH 已就绪")}
        </TopText>
      </g>
      <g className="lp-bob" style={{ animationDelay: "-3.5s" }}>
        <Box x={420} y={-20} w={140} d={130} h={20} tone="plate" />
        <Done x={452} y={8} z={20} />
        <TopText x={470} y={52} z={20} size={13} weight={600}>
          {t("Refunded", "已退还")}
        </TopText>
        <TopText x={457} y={70} z={20} size={10} fill="#a3a29d" weight={400}>
          {t("Unused minutes back", "未使用的分钟已退回")}
        </TopText>
      </g>
      <g className="lp-bob" style={{ animationDelay: "-5s" }} opacity="0.35">
        <Box x={420} y={-190} w={140} d={130} h={20} tone="wire" />
      </g>
    </svg>
  );
}

function Done({ x, y, z }: { x: number; y: number; z: number }) {
  const [cx, cy] = P(x + 14, y + 14, z);
  return (
    <g transform={`matrix(${C},${S},${-C},${S},${cx},${cy})`}>
      <circle r="13" fill={BLUE} />
      <path transform="rotate(-45)" d="M-5.500 0.500l3.500 3.500 7-7.500" fill="none" stroke="#fff" strokeWidth="2.200" strokeLinecap="round" strokeLinejoin="round" />
    </g>
  );
}

/* ----------------------------------------------------- */
/* How a rental moves: the contracts around one platform. */
/* ----------------------------------------------------- */

const NODES = [
  { key: "wallet", label: L("Your wallet", "你的钱包"), at: [-210, 0] },
  { key: "vault", label: L("CreditVault", "CreditVault"), at: [-150, -150] },
  { key: "escrow", label: L("JobEscrow", "JobEscrow"), at: [0, -210] },
  { key: "gpu", label: L("GPU provider", "GPU 云服务商"), at: [210, 0] },
  { key: "settler", label: L("Settler", "结算方"), at: [150, 150] },
  { key: "receipt", label: L("JobReceipt", "JobReceipt"), at: [0, 210] },
] as const;

/** Which nodes light up at each step of a rental. */
export const HUB_STEPS: string[][] = [["wallet", "vault"], ["escrow"], ["gpu"], ["settler", "escrow"], ["receipt", "wallet"]];

export function HubScene({ step }: { step: number }) {
  const t = useT();
  const reduce = useReducedMotion();
  const lit = HUB_STEPS[step] ?? [];
  return (
    <svg viewBox="-330 -230 660 470" className="h-auto w-full" role="img" aria-label={t("How credits move during a rental", "租用期间积分如何流转")}>
      <Floor size={330} step={55} id="hub-floor" />
      {NODES.map((n) => {
        const on = lit.includes(n.key);
        const a = P(n.at[0], n.at[1]);
        return (
          <g key={n.key}>
            <line x1={0} y1={0} x2={a[0]} y2={a[1]} stroke={on ? SKY : FAINT} strokeWidth={on ? 1.4 : 1} style={{ transition: "stroke .6s" }} />
            {on && !reduce && (
              <motion.circle
                r="4"
                fill="#fff"
                initial={{ cx: 0, cy: 0, opacity: 0 }}
                animate={{ cx: [0, a[0]], cy: [0, a[1]], opacity: [0, 1, 1, 0] }}
                transition={{ duration: 1.6, repeat: Infinity, ease: "easeInOut", repeatDelay: 0.3 }}
              />
            )}
          </g>
        );
      })}
      {/* back to front: smaller x + y first */}
      {[...NODES]
        .sort((p, q) => p.at[0] + p.at[1] - (q.at[0] + q.at[1]))
        .map((n) => {
          const on = lit.includes(n.key);
          const [x, y] = n.at;
          const tag = P(x, y + 46, -16);
          const node = (
            <g key={n.key}>
              <Box x={x - 38} y={y - 38} w={76} d={76} h={12} tone="ink" />
              <motion.g animate={{ y: on && !reduce ? -6 : 0 }} transition={{ type: "spring", stiffness: 200, damping: 18 }}>
                <Box x={x - 24} y={y - 24} z={12} w={48} d={48} h={on ? 16 : 10} tone={on ? "blue" : "plate"} />
              </motion.g>
              <text
                x={tag[0]}
                y={tag[1] + 14}
                textAnchor="middle"
                className="text-[11.5px] max-sm:text-[17px]"
                fill={on ? "#f3f3f2" : "#85847f"}
                style={{ transition: "fill .5s", letterSpacing: "-0.01em" }}
              >
                {t(n.label)}
              </text>
            </g>
          );
          return node;
        })}
      {/* The platform sits at the centre, drawn between the back and front rows by its own depth */}
      <Box x={-62} y={-62} w={124} d={124} h={18} tone="ink" />
      <Box x={-44} y={-44} z={18} w={88} d={88} h={14} tone="blue" />
      <FlatMark x={0} y={0} z={32} s={0.1} />
    </svg>
  );
}

/* --------------------------------------------- */
/* Pay with what you hold, run where you choose. */
/* --------------------------------------------- */

const IN = [
  { key: "USDG", label: L("USDG", "USDG"), face: L("$", "$") },
  { key: "ETH", label: L("ETH", "ETH"), face: L("Ξ", "Ξ") },
  { key: "Stocks", label: L("Stocks", "股票代币"), face: L("St", "股") },
];
const OUT = [
  { key: "GPUs", label: L("GPUs", "GPU"), face: L("G", "G") },
  { key: "AI agents", label: L("AI agents", "AI 智能体"), face: L("AI", "AI") },
  { key: "Community", label: L("Community", "社区"), face: L("C", "社") },
];

function Cube({ x, y, label, face }: { x: number; y: number; label: string; face: string }) {
  const tag = P(x + 30, y + 78, 0);
  // A Chinese character is as wide as two Latin letters, so it takes the two-letter size and offset.
  const wide = face.length > 1 || /[\u4e00-\u9fff]/.test(face);
  return (
    <g>
      <Box x={x} y={y} w={60} d={60} h={60} tone="ink" />
      <polygon points={poly([P(x + 10, y + 60, 50), P(x + 50, y + 60, 50), P(x + 50, y + 60, 10), P(x + 10, y + 60, 10)])} fill="#060607" stroke={FAINT} />
      <LeftText x={x + 15 - (wide ? 4 : 0)} y={y + 60} z={23} size={wide ? 15 : 19} fill="#fff">
        {face}
      </LeftText>
      <text x={tag[0]} y={tag[1] + 16} textAnchor="middle" className="text-[12px] max-sm:text-[19px]" fill="#a3a29d">
        {label}
      </text>
    </g>
  );
}

export function PayScene() {
  const t = useT();
  const reduce = useReducedMotion();
  const xs = [-150, -30, 90];
  const dot = (from: Pt, to: Pt, i: number) =>
    reduce ? null : (
      <motion.circle
        r="3.5"
        fill="#fff"
        initial={{ cx: from[0], cy: from[1], opacity: 0 }}
        animate={{ cx: [from[0], to[0]], cy: [from[1], to[1]], opacity: [0, 1, 1, 0] }}
        transition={{ duration: 2.2, repeat: Infinity, ease: "easeInOut", delay: i * 0.5, repeatDelay: 0.6 }}
      />
    );
  return (
    <svg viewBox="-520 -285 1040 590" className="h-auto w-full" role="img" aria-label={t("Pay with USDG, ETH or stock tokens and run on any provider", "用 USDG、ETH 或股票代币支付，在任意云服务商上运行")}>
      <defs>
        <radialGradient id="pay-light" cx="50%" cy="50%" r="50%">
          <stop offset="0" stopColor={BLUE} stopOpacity="0.45" />
          <stop offset="1" stopColor={BLUE} stopOpacity="0" />
        </radialGradient>
      </defs>
      <ellipse cx="0" cy="60" rx="380" ry="170" fill="url(#pay-light)" opacity="0.6" />
      <Floor size={520} step={65} id="pay-floor" />

      {/* Providers sit behind the core */}
      {xs.map((x, i) => {
        const a = P(x + 30, -90);
        const b = P(x + 30, -250);
        return (
          <g key={`o${i}`}>
            <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke={LINE} />
            <circle cx={a[0]} cy={a[1]} r="4" fill="#f3f3f2" />
            {dot(a, b, i)}
          </g>
        );
      })}
      {xs.map((x, i) => (
        <Cube key={OUT[i].key} x={x} y={-310} label={t(OUT[i].label)} face={t(OUT[i].face)} />
      ))}

      {/* Core */}
      <Box x={-90} y={-90} w={180} d={180} h={26} tone="plate" />
      <motion.g
        animate={reduce ? undefined : { y: [0, -8, 0] }}
        transition={{ duration: 5, repeat: Infinity, ease: "easeInOut" }}
      >
        <Box x={-42} y={-42} z={50} w={84} d={84} h={84} tone="blue" />
        <FlatMark x={0} y={0} z={134} s={0.1} />
      </motion.g>
      <Box x={-90} y={-90} z={26} w={180} d={180} h={150} tone="wire" />

      {/* What you pay with comes in from the front */}
      {xs.map((x, i) => {
        const a = P(x + 30, 250);
        const b = P(x + 30, 90);
        return (
          <g key={`i${i}`}>
            <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke={LINE} />
            <circle cx={b[0]} cy={b[1]} r="4" fill="#f3f3f2" />
            {dot(a, b, i)}
          </g>
        );
      })}
      {xs.map((x, i) => (
        <Cube key={IN[i].key} x={x} y={250} label={t(IN[i].label)} face={t(IN[i].face)} />
      ))}
    </svg>
  );
}

/** The Unitary mark, large: drawn as a hairline first, then filled. Nothing behind it. */
export function BigMark() {
  const reduce = useReducedMotion();
  const paths = ["M151 0h152L152 261H0z", "M456 0l76 131-151 263H228l-76-132h153z"];
  const view = { once: true, margin: "-80px" };
  return (
    <div className="relative w-full max-w-[110px] md:max-w-[300px] lg:max-w-[360px]">
      <svg viewBox="-6 -6 544 406" className="relative h-auto w-full" aria-hidden>
        <defs>
          <linearGradient id="bigmark-fill" x1="0" y1="0" x2="0.35" y2="1">
            <stop offset="0" stopColor="#ffffff" stopOpacity="0.96" />
            <stop offset="0.55" stopColor="#dbe5ff" stopOpacity="0.9" />
            <stop offset="1" stopColor="#7da2ff" stopOpacity="0.78" />
          </linearGradient>
        </defs>
        {paths.map((d, i) => (
          <motion.path
            key={`f${i}`}
            d={d}
            fill="url(#bigmark-fill)"
            initial={{ opacity: 0, y: reduce ? 0 : 10 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={view}
            transition={{ duration: 0.9, delay: reduce ? 0 : 0.7 + i * 0.14, ease: [0.22, 1, 0.36, 1] }}
          />
        ))}
        {paths.map((d, i) => (
          <motion.path
            key={`s${i}`}
            d={d}
            fill="none"
            stroke="rgba(255,255,255,0.55)"
            strokeWidth={1.25}
            strokeLinejoin="round"
            initial={reduce ? { opacity: 0 } : { pathLength: 0, opacity: 0 }}
            whileInView={reduce ? { opacity: 1 } : { pathLength: 1, opacity: 1 }}
            viewport={view}
            transition={{ duration: 1.5, delay: i * 0.16, ease: [0.22, 1, 0.36, 1] }}
          />
        ))}
      </svg>
    </div>
  );
}
