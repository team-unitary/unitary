"use client";

import { AnimatePresence, motion, useInView, useReducedMotion } from "motion/react";
import clsx from "clsx";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { haptic } from "@/components/ui/Button";
import { useT } from "@/lib/i18n";
import { L, type Loc } from "@/lib/locale";
import { Badge, Icon, Pill, Reveal, Section, Title, Toggle, ease, soft, type IconName } from "./kit";
import { HubScene, PayScene } from "./Iso";
import { AppWindow } from "./Top";

/** Advances an index on a timer while the block is on screen, until the visitor takes over. */
function useAutoStep(count: number, ms: number) {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { margin: "-25% 0px -25% 0px" });
  const reduce = useReducedMotion();
  const [i, setI] = useState(0);
  const [held, setHeld] = useState(false);
  const running = inView && !held && !reduce;
  useEffect(() => {
    if (!running) return;
    const t = setTimeout(() => setI((v) => (v + 1) % count), ms);
    return () => clearTimeout(t);
  }, [running, i, count, ms]);
  const pick = (n: number) => {
    haptic(6);
    setHeld(true);
    setI(n);
  };
  return { ref, i, pick, running };
}

/* ------------------------- One credit, every workload ------------------------- */

const USES: Array<{ t: Loc; d: Loc; icon: IconName }> = [
  { t: L("GPU rentals", "GPU 租用"), d: L("H100s to 4090s by the minute, with SSH and Jupyter.", "从 H100 到 4090，按分钟计费，支持 SSH 和 Jupyter。"), icon: "gpu" },
  { t: L("AI agents, 24/7", "7×24 小时 AI 智能体"), d: L("Keep a container online with auto-renew and alerts.", "让容器持续在线，支持自动续费和提醒。"), icon: "agent" },
  { t: L("Model hosting", "模型托管"), d: L("Run open models like DeepSeek, Llama, Qwen and Mistral.", "运行 DeepSeek、Llama、Qwen、Mistral 等开源模型。"), icon: "model" },
  { t: L("Send credits", "发送积分"), d: L("Fund a teammate or an agent wallet in one transfer.", "一笔转账，就能给队友或智能体的钱包充值。"), icon: "send" },
];

function Row({ k, v, tone }: { k: ReactNode; v: ReactNode; tone?: "fg" }) {
  return (
    <div className="flex items-center justify-between gap-4 py-2.5 text-[13.5px]">
      <span className="text-lp-muted">{k}</span>
      <span className={clsx("num", tone ? "text-lp-fg" : "text-lp-muted")}>{v}</span>
    </div>
  );
}

function Meter({ pct }: { pct: number }) {
  return (
    <div className="h-1.5 overflow-hidden rounded-full bg-white/[0.08]">
      <motion.div
        className="h-full rounded-full bg-lp-blue"
        initial={{ width: 0 }}
        whileInView={{ width: `${pct}%` }}
        viewport={{ once: true }}
        transition={{ duration: 1.4, ease }}
      />
    </div>
  );
}

const MODELS: Array<[string, string, boolean]> = [
  ["DeepSeek", "RTX 4090 · 24 GB", true],
  ["Llama", "L40S · 48 GB", true],
  ["Qwen", "A100 · 80 GB", false],
  ["Mistral", "RTX 5090 · 32 GB", false],
];

function UsePanel({ i }: { i: number }) {
  const t = useT();
  if (i === 0)
    return (
      <>
        <div className="flex items-center justify-between">
          <div>
            <div className="font-display text-[20px] font-medium tracking-[-0.03em]">H100 SXM</div>
            <div className="text-[12.5px] text-lp-dim">{t("Job #48213 · US-East", "任务 #48213 · 美国东部")}</div>
          </div>
          <Pill tone="ok">{t("Running", "运行中")}</Pill>
        </div>
        <div className="mt-4 truncate rounded-xl bg-white/[0.04] px-3.5 py-3 font-mono text-[12px] text-lp-muted">
          <span className="text-lp-sky">$</span> ssh root@gpu-48213.unitary.cloud -p 22014
        </div>
        <div className="mt-4">
          <div className="mb-2 flex justify-between text-[12.5px] text-lp-dim">
            <span>{t("74 of 120 minutes used", "已用 74 / 120 分钟")}</span>
            <span className="num">{t("5 CC / min", "5 CC / 分钟")}</span>
          </div>
          <Meter pct={62} />
        </div>
        <div className="mt-3 divide-y divide-lp-line">
          <Row k={t("Burned so far", "已消耗")} v="370 CC" tone="fg" />
          <Row k={t("Back to you on stop", "停止后退还")} v="230 CC" tone="fg" />
        </div>
      </>
    );
  if (i === 1)
    return (
      <>
        <div className="flex items-center justify-between">
          <div>
            <div className="font-display text-[20px] font-medium tracking-[-0.03em]">research-agent</div>
            <div className="text-[12.5px] text-lp-dim">ghcr.io/you/agent:latest</div>
          </div>
          <Pill tone="ok">{t("Online 14d 6h", "已在线 14 天 6 小时")}</Pill>
        </div>
        <div className="mt-4 space-y-1.5 rounded-xl bg-white/[0.04] px-3.5 py-3 font-mono text-[12px] text-lp-muted">
          <div>{t("› fetching market data…", "› 正在获取市场数据…")}</div>
          <div>{t("› 3 tools called, 1 report written", "› 已调用 3 个工具，生成 1 份报告")}</div>
          <div className="text-lp-fg">
            {t("› sleeping until 09:00 UTC", "› 休眠至 09:00 UTC")}
            <span className="lp-caret text-lp-sky">▍</span>
          </div>
        </div>
        <div className="mt-3 divide-y divide-lp-line">
          <Row k={t("Auto-renew", "自动续费")} v={t("On, from wallet", "已开启，从钱包扣款")} tone="fg" />
          <Row k={t("Low-balance alert", "余额不足提醒")} v={t("Under 500 CC", "低于 500 CC")} tone="fg" />
          <Row k={t("LLM key", "LLM 密钥")} v={t("Injected at start", "启动时注入")} tone="fg" />
        </div>
      </>
    );
  if (i === 2)
    return (
      <>
        <div className="text-[12.5px] text-lp-dim">{t("Open models, on a GPU you rent", "开源模型，跑在你租用的 GPU 上")}</div>
        <ul className="mt-3 space-y-1.5">
          {MODELS.map(([m, g, serving]) => (
            <li key={m} className="flex items-center gap-3 rounded-xl bg-white/[0.04] px-3.5 py-3">
              <span className="grid size-8 place-items-center rounded-lg bg-white/[0.06] text-lp-muted">
                <Icon name="model" className="size-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[14px]">{m}</span>
                <span className="block text-[12px] text-lp-dim">{g}</span>
              </span>
              <Pill tone={serving ? "ok" : "dim"}>{serving ? t("Serving", "服务中") : t("Ready", "就绪")}</Pill>
            </li>
          ))}
        </ul>
      </>
    );
  return (
    <>
      <div className="text-[12.5px] text-lp-dim">{t("Send compute like a message", "像发消息一样发送算力")}</div>
      <div className="mt-3 flex items-center gap-3">
        <div className="flex-1 rounded-xl bg-white/[0.04] px-3.5 py-3">
          <div className="text-[11.5px] text-lp-dim">{t("From", "发送方")}</div>
          <div className="font-mono text-[13px]">0x71C4…9A3f</div>
        </div>
        <motion.span animate={{ x: [0, 4, 0] }} transition={{ duration: 1.8, repeat: Infinity, ease: "easeInOut" }} className="text-lp-sky">
          <Icon name="send" />
        </motion.span>
        <div className="flex-1 rounded-xl bg-white/[0.04] px-3.5 py-3">
          <div className="text-[11.5px] text-lp-dim">{t("To", "接收方")}</div>
          <div className="font-mono text-[13px]">0x3E9b…51d0</div>
        </div>
      </div>
      <div className="mt-5 text-center">
        <div className="num font-display text-[44px] leading-none font-medium tracking-[-0.04em]">2,000</div>
        <div className="mt-1.5 text-[13px] text-lp-muted">{t("CC · worth $20.00 of compute", "CC · 相当于 $20.00 的算力")}</div>
      </div>
      <div className="mt-5 divide-y divide-lp-line">
        <Row k={t("Arrives", "到账")} v={t("In one transaction", "一笔交易完成")} tone="fg" />
        <Row k={t("They can", "对方可以")} v={t("Rent right away", "立即租用")} tone="fg" />
      </div>
    </>
  );
}

export function Uses() {
  const t = useT();
  const { ref, i, pick } = useAutoStep(USES.length, 4200);
  return (
    <Section id="product" className="px-5 py-16 sm:px-8 sm:py-24 lg:px-[34px]">
      <div ref={ref} className="grid items-center gap-5 [&>*]:min-w-0 lg:grid-cols-[1.05fr_1fr] lg:gap-16">
        <div>
          <Title
            a={t("One credit", "一种积分")}
            b={t("every AI workload", "覆盖所有 AI 任务")}
            sub={t(
              "Unitary sells one universal compute credit, CC. It has a fixed price, lives in your wallet and pays for everything on the platform, so you never juggle a token per GPU.",
              "Unitary 只卖一种通用算力积分：CC。它价格固定，存放在你的钱包里，可以支付平台上的一切费用，不必为每种 GPU 各持一种代币。",
            )}
          />
          <div className="mt-7 grid grid-cols-2 gap-1.5 sm:mt-8">
            {USES.map((u, n) => (
              <Reveal key={u.t.en} delay={0.05 * n}>
                <button
                  type="button"
                  onClick={() => pick(n)}
                  aria-pressed={i === n}
                  className="relative block h-full w-full rounded-2xl px-3.5 py-3 text-left sm:px-[18px] sm:py-4"
                >
                  {i === n && (
                    <motion.span
                      layoutId="lp-use"
                      transition={soft}
                      className="absolute inset-0 rounded-2xl bg-white/[0.06] shadow-[inset_0_0_0_1px_rgba(255,255,255,0.07)]"
                    />
                  )}
                  <span className={clsx("relative block font-display text-[16px] font-medium sm:text-[19px] tracking-[-0.03em] transition-colors duration-500", i === n ? "text-lp-fg" : "text-lp-dim")}>
                    {t(u.t)}
                  </span>
                  <span className={clsx("relative mt-1.5 block text-[14.5px] leading-[1.45] max-sm:hidden transition-colors duration-500", i === n ? "text-lp-muted" : "text-lp-dim/80")}>
                    {t(u.d)}
                  </span>
                </button>
              </Reveal>
            ))}
          </div>
        </div>

        <Reveal delay={0.1}>
          <div className="lp-card lp-glow p-3 sm:p-6">
            <div className="lp-inset min-h-[372px] p-5 sm:p-6">
              <div className="mb-5 flex items-center gap-2.5 text-[13px] text-lp-muted">
                <span className="grid size-7 place-items-center rounded-lg bg-lp-blue text-white">
                  <Icon name={USES[i].icon} className="size-4" />
                </span>
                {t(USES[i].t)}
              </div>
              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={i}
                  initial={{ opacity: 0, y: 10, filter: "blur(6px)" }}
                  animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
                  exit={{ opacity: 0, y: -8, filter: "blur(6px)" }}
                  transition={{ duration: 0.35, ease }}
                >
                  <UsePanel i={i} />
                </motion.div>
              </AnimatePresence>
            </div>
          </div>
        </Reveal>
      </div>
    </Section>
  );
}

/* ------------------------------ The app, and its parts ------------------------------ */

function Card({
  icon,
  title,
  text,
  children,
  className,
  glow,
  delay = 0,
}: {
  icon: IconName;
  title: string;
  text: string;
  children: ReactNode;
  className?: string;
  glow?: boolean;
  delay?: number;
}) {
  return (
    <Reveal delay={delay} className={clsx("max-md:h-full", className)}>
      <div className={clsx("lp-card flex h-full flex-col p-6 sm:p-7", glow && "lp-glow")}>
        <Badge name={icon} />
        <h3 className="mt-5 font-display text-[21px] font-medium tracking-[-0.03em]">{title}</h3>
        <p className="mt-2 max-w-[440px] text-[14.5px] leading-[1.5] text-lp-muted">{text}</p>
        <div className="mt-auto pt-7">{children}</div>
      </div>
    </Reveal>
  );
}

function Countdown() {
  const reduce = useReducedMotion();
  const [s, setS] = useState(120);
  useEffect(() => {
    if (reduce) return;
    const t = setInterval(() => setS((v) => (v <= 1 ? 120 : v - 1)), 1000);
    return () => clearInterval(t);
  }, [reduce]);
  return (
    <span className="num">
      {Math.floor(s / 60)}:{String(s % 60).padStart(2, "0")}
    </span>
  );
}

/** On phones the small cards sit side by side and are swiped through. */
const DECK = "max-md:w-[84%] max-md:shrink-0 max-md:snap-center";

const STOCK = L("Stock token", "股票代币");

const TOKENS: Array<[string, Loc]> = [
  ["USDG", L("1 = 100 CC", "1 = 100 CC")],
  ["ETH", L("Swapped at checkout", "支付时自动兑换")],
  ["TSLA", STOCK],
  ["NVDA", STOCK],
  ["GOOGL", STOCK],
];

const KEYS = ["OpenAI", "Anthropic", "OpenRouter", "Google", "Groq"];

/** Job, GPU, minutes, credits, transaction. */
const RECEIPTS: Array<[string, string, number, string, string]> = [
  ["#48213", "H100 SXM", 74, "370 CC", "0x9f3a…c21e"],
  ["#48212", "RTX 4090", 31, "25 CC", "0x51b0…77ad"],
  ["#48211", "A100", 126, "353 CC", "0xe2c9…04f8"],
  ["#48210", "L40S", 58, "105 CC", "0x7a16…b9d3"],
];

const SWITCHES = [
  L("Auto-renew from wallet", "从钱包自动续费"),
  L("Low-balance alerts", "余额不足提醒"),
  L("Stop when credits run out", "积分用完时停止"),
];

const REFUNDS: Array<[Loc, Loc]> = [
  [L("Machine never starts", "机器始终未启动"), L("Full refund", "全额退还")],
  [L("You stop early", "你提前停止"), L("Unused minutes back", "退还未用分钟")],
  [L("Silent for 30 minutes", "平台 30 分钟无响应"), L("Force close", "强制关闭")],
];

function Switches() {
  const t = useT();
  const [v, setV] = useState([true, true, false]);
  return (
    <div className="lp-inset px-5 py-2">
      {SWITCHES.map((l, n) => (
        <div key={l.en} className="flex items-center justify-between gap-4 py-3 text-[14px]">
          <span>{t(l)}</span>
          <Toggle on={v[n]} label={t(l)} onChange={(x) => setV((p) => p.map((q, k) => (k === n ? x : q)))} />
        </div>
      ))}
    </div>
  );
}

export function Showcase() {
  const t = useT();
  return (
    <Section className="px-3 py-16 sm:px-8 sm:py-24 lg:px-[34px]">
      <Title
        center
        eyebrow={t("The app", "应用")}
        a={t("Everything you need,", "你需要的一切，")}
        b={t("in one wallet", "尽在一个钱包")}
        sub={t(
          "Sign in with your wallet, no email and no card. Try the rent screen below: it works the same way in the app.",
          "用钱包登录，无需邮箱，无需银行卡。试试下面的租用界面：它和应用里的操作完全一样。",
        )}
        className="max-w-[760px] px-2"
      />
      <Reveal delay={0.1} y={40} className="mt-10 sm:mt-14">
        <AppWindow />
      </Reveal>

      <div className="mt-3 grid gap-3 md:grid-cols-3">
        <Card
          glow
          className="md:col-span-2"
          icon="review"
          title={t("Review before you sign", "签名前先查看报价")}
          text={t(
            "Pick a token and an amount. You see the locked price, the credits and the guaranteed minimum before anything is signed. If the price moves too far, the transaction reverts and you keep the token.",
            "选择代币和数量。签名之前，你就能看到锁定价格、可得积分和最低保证。如果价格波动过大，交易会回滚，代币仍归你所有。",
          )}
        >
          <div className="lp-inset mx-auto max-w-[560px] p-5">
            <div className="flex items-center justify-between text-[12.5px] text-lp-dim">
              <span>{t("Quote", "报价")}</span>
              <span className="flex items-center gap-1.5">
                <span className="size-1.5 rounded-full bg-lp-ok" />
                {t(
                  <>
                    Locked for <Countdown />
                  </>,
                  <>
                    锁定剩余 <Countdown />
                  </>,
                )}
              </span>
            </div>
            <div className="mt-3 flex items-end justify-between gap-4">
              <div>
                <div className="text-[12.5px] text-lp-muted">{t("You pay", "你支付")}</div>
                <div className="num font-display text-[26px] font-medium tracking-[-0.03em]">0.5 TSLA</div>
              </div>
              <Icon name="send" className="mb-2 text-lp-sky" />
              <div className="text-right">
                <div className="text-[12.5px] text-lp-muted">{t("You get", "你获得")}</div>
                <div className="num font-display text-[26px] font-medium tracking-[-0.03em]">
                  21,430 <span className="text-[15px] text-lp-muted">CC</span>
                </div>
              </div>
            </div>
            <div className="mt-3 divide-y divide-lp-line border-t border-lp-line">
              <Row k={t("Guaranteed minimum", "最低保证")} v="21,323 CC" tone="fg" />
              <Row k={t("Price impact", "价格影响")} v="0.04%" tone="fg" />
              <Row k={t("That buys", "可购买")} v={t("71 hours of H100", "71 小时 H100")} tone="fg" />
            </div>
          </div>
        </Card>

        <div className="no-scrollbar flex snap-x snap-mandatory gap-3 overflow-x-auto max-md:-mx-3 max-md:px-3 md:contents">
        <Card
          delay={0.06}
          className={DECK}
          icon="coins"
          title={t("Pay with anything", "多种资产，随你支付")}
          text={t(
            "USDG, ETH or Robinhood stock tokens. The swap and the credits happen in one transaction.",
            "USDG、ETH 或 Robinhood 股票代币均可。兑换和发放积分在同一笔交易中完成。",
          )}
        >
          <div className="lp-inset px-5 py-2">
            {TOKENS.map(([sym, d], n) => (
              <div key={sym} className="flex items-center justify-between gap-3 py-2.5 text-[14px]">
                <span className="flex items-center gap-2.5">
                  <span className={clsx("size-2 rounded-full", n === 0 ? "bg-lp-blue" : "bg-white/30")} />
                  {sym}
                </span>
                <Pill>{t(d)}</Pill>
              </div>
            ))}
          </div>
        </Card>

        <Card
          className={DECK}
          icon="clock"
          title={t("Billed by the minute", "按分钟计费")}
          text={t("Every started minute is metered and settled onchain every 15 minutes.", "每个已开始的分钟都会计量，每 15 分钟在链上结算一次。")}
        >
          <div className="lp-inset p-5">
            <div className="mb-2.5 flex justify-between text-[12.5px] text-lp-dim">
              <span>{t("Next settlement", "下次结算")}</span>
              <span className="num">{t("9 of 15 min", "9 / 15 分钟")}</span>
            </div>
            <Meter pct={60} />
            <div className="mt-4 flex items-center justify-between text-[14px]">
              <span className="text-lp-muted">{t("This window", "本周期")}</span>
              <span className="num">45 CC</span>
            </div>
          </div>
        </Card>

        <Card
          delay={0.06}
          className={DECK}
          icon="renew"
          title={t("Runs while you sleep", "你休息，它照常运行")}
          text={t("Top up from your wallet automatically and hear about it before a balance runs low.", "自动从钱包充值，并在余额不足之前提前通知你。")}
        >
          <Switches />
        </Card>

        <Card
          delay={0.12}
          className={DECK}
          icon="key"
          title={t("Bring your LLM key", "接入你的 LLM 密钥")}
          text={t("Connect a key once. It is encrypted and only opened inside your own container.", "密钥只需连接一次。它会被加密保存，只在你自己的容器内解密。")}
        >
          <div className="lp-inset px-5 py-2">
            {KEYS.slice(0, 4).map((k, n) => (
              <div key={k} className="flex items-center justify-between gap-3 py-2.5 text-[14px]">
                <span className="flex items-center gap-2.5 text-lp-fg">
                  <Icon name="lock" className="size-4 text-lp-dim" />
                  {k}
                </span>
                {n === 0 ? <Pill tone="blue">{t("+500 CC bonus", "+500 CC 奖励")}</Pill> : <Pill>{t("Supported", "已支持")}</Pill>}
              </div>
            ))}
          </div>
        </Card>

        <Card
          className={DECK}
          icon="shield"
          title={t("Your credits stay yours", "你的积分始终归你")}
          text={t("Refund rules live in the contract, not in a support inbox.", "退还规则写在合约里，而不是客服邮箱里。")}
        >
          <div className="lp-inset space-y-1.5 p-2.5">
            {REFUNDS.map(([a, b]) => (
              <div key={a.en} className="flex items-center justify-between gap-2 rounded-xl bg-white/[0.04] px-3.5 py-3 text-[13px]">
                <span>{t(a)}</span>
                <span className="flex items-center gap-2 text-right text-lp-muted">
                  <span className="text-lp-dim">→</span>
                  {t(b)}
                </span>
              </div>
            ))}
          </div>
        </Card>

        </div>
        <Card
          glow
          delay={0.06}
          className="md:col-span-2"
          icon="receipt"
          title={t("A public receipt for every job", "每个任务都有公开收据")}
          text={t(
            "Each job ends with an onchain receipt: the GPU, the minutes and the credits burned. Anyone can check it.",
            "每个任务结束时都会生成一份链上收据：GPU、分钟数和消耗的积分。任何人都可以查验。",
          )}
        >
          <div className="lp-inset mx-auto max-w-[620px] p-2.5">
            <div className="flex items-center justify-between px-2.5 pt-1 pb-2 text-[11.5px] text-lp-dim">
              <span>{t("Receipts", "收据")}</span>
              <span>{t("Sample data", "示例数据")}</span>
            </div>
            {RECEIPTS.map((r, n) => (
              <div key={r[0]} className={clsx("flex items-center gap-3 rounded-xl px-2.5 py-2.5 text-[13px]", n === 0 && "bg-white/[0.05]")}>
                <span className="num w-[52px] text-lp-dim">{r[0]}</span>
                <span className="min-w-0 flex-1 truncate">{r[1]}</span>
                <span className="num hidden text-lp-muted sm:block">{t(`${r[2]} min`, `${r[2]} 分钟`)}</span>
                <span className="num w-[60px] text-right">{r[3]}</span>
                <span className="hidden font-mono text-[11.5px] text-lp-sky sm:block">{r[4]}</span>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </Section>
  );
}

/* ------------------------------ How a rental moves ------------------------------ */

const STEPS = [
  {
    t: L("Buy credits", "购买积分"),
    d: L(
      "Pay with USDG, ETH or a stock token. Credits land in your wallet in the same transaction, at $0.01 each.",
      "用 USDG、ETH 或股票代币支付。积分在同一笔交易中到账，每个 0.01 美元。",
    ),
  },
  {
    t: L("Lock in escrow", "锁入托管"),
    d: L(
      "Pick a GPU and the minutes to prepay. The credits are locked in the JobEscrow contract, not held by us.",
      "选择 GPU 和预付的分钟数。积分锁定在 JobEscrow 合约中，而不是由我们保管。",
    ),
  },
  {
    t: L("Machine starts", "机器启动"),
    d: L(
      "The machine boots on the provider and you get SSH and Jupyter. If it never starts, the job is cancelled and fully refunded.",
      "机器在云服务商处启动，你会拿到 SSH 和 Jupyter 访问方式。如果始终未能启动，任务会被取消并全额退还。",
    ),
  },
  {
    t: L("Metered by the minute", "按分钟计量"),
    d: L(
      "Each started minute is counted. Every 15 minutes the used credits are settled and burned onchain.",
      "每个已开始的分钟都会计入。每 15 分钟，已用积分在链上结算并销毁。",
    ),
  },
  {
    t: L("Stop and refund", "停止并退还"),
    d: L(
      "Stop whenever you like. Unused credits go straight back to your wallet and a public receipt is written.",
      "随时可以停止。未使用的积分立即退回你的钱包，并写入一份公开收据。",
    ),
  },
];

export function Flow() {
  const t = useT();
  const { ref, i, pick, running } = useAutoStep(STEPS.length, 5200);
  return (
    <Section>
      <div className="px-5 pt-16 pb-10 sm:px-8 sm:pt-24 sm:pb-12 lg:px-[34px]">
        <Title
          a={t("From wallet to GPU", "从钱包到 GPU")}
          b={t("with nothing held in between", "中间无人经手你的资金")}
          sub={t(
            "A rental is a handful of contract calls. Your credits sit in escrow while the machine runs and come back the moment you stop.",
            "一次租用只是几次合约调用。机器运行期间，积分存放在链上托管合约中，你一停止就立即退回。",
          )}
        />
      </div>
      <div ref={ref} className="grid border-t border-lp-line lg:grid-cols-[minmax(0,392px)_1fr]">
        <ol className="lg:border-r lg:border-lp-line">
          {STEPS.map((s, n) => {
            const on = i === n;
            return (
              <li key={s.t.en} className="relative border-b border-lp-line last:border-b-0 ">
                <button type="button" onClick={() => pick(n)} aria-expanded={on} className="block w-full px-5 py-[22px] text-left sm:px-8 lg:px-[34px]">
                  <span className="flex items-center gap-3">
                    <span className={clsx("num font-mono text-[12px] transition-colors duration-500", on ? "text-lp-sky" : "text-lp-dim")}>0{n + 1}</span>
                    <span className={clsx("font-display text-[21px] font-medium tracking-[-0.035em] transition-colors duration-500", on ? "text-lp-fg" : "text-lp-dim")}>
                      {t(s.t)}
                    </span>
                  </span>
                  <AnimatePresence initial={false}>
                    {on && (
                      <motion.span
                        key="d"
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: "auto", opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.5, ease }}
                        className="block overflow-hidden"
                      >
                        <span className="block pt-3 pb-1 text-[14.5px] leading-[1.5] text-lp-muted">{t(s.d)}</span>
                      </motion.span>
                    )}
                  </AnimatePresence>
                </button>
                {on && (
                  <motion.span
                    key={`${n}-${running}`}
                    aria-hidden
                    className="absolute bottom-[-1px] left-0 h-px w-full origin-left bg-lp-fg"
                    initial={{ scaleX: running ? 0 : 0.4 }}
                    animate={{ scaleX: running ? 1 : 0.4 }}
                    transition={running ? { duration: 5.2, ease: "linear" } : { duration: 0.4 }}
                  />
                )}
              </li>
            );
          })}
        </ol>
        <div className="relative flex items-center justify-center p-4 max-lg:order-first max-lg:border-b max-lg:border-lp-line sm:p-10">
          <div className="relative w-full max-w-[660px]">
            <span aria-hidden className="lp-plus -top-1 -left-1 opacity-50" />
            <span aria-hidden className="lp-plus -top-1 -right-1 opacity-50" />
            <span aria-hidden className="lp-plus -bottom-1 -left-1 opacity-50" />
            <span aria-hidden className="lp-plus -right-1 -bottom-1 opacity-50" />
            <div className="border border-lp-line/60 p-2 sm:p-6">
              <HubScene step={i} />
            </div>
          </div>
        </div>
      </div>
    </Section>
  );
}

/* ------------------------------------ Numbers ------------------------------------ */

const STATS: Array<[Loc, Loc]> = [
  [L("$0.01", "$0.01"), L("per credit, fixed", "每个积分，价格固定")],
  [L("1 min", "1 分钟"), L("billing unit", "计费单位")],
  [L("15 min", "15 分钟"), L("onchain settlement", "链上结算周期")],
  [L("30 min", "30 分钟"), L("to force close, always", "后可强制关闭，始终有效")],
];

export function Stats() {
  const t = useT();
  return (
    <>
      <Section className="px-5 py-14 text-center sm:py-[72px]">
        <h2 className="font-display text-[30px] leading-[1.1] font-medium tracking-[-0.045em] sm:text-[44px]">
          <span>{t("Numbers set in the contracts, ", "数字写在合约里，")}</span>
          <span className="text-lp-dim">{t("not in a pitch", "而不是宣传稿里")}</span>
        </h2>
      </Section>
      <Section>
        <ul className="grid grid-cols-2 lg:grid-cols-4">
          {STATS.map(([v, l], n) => (
            <li
              key={l.en}
              className={clsx(
                "border-lp-line px-4 py-9 text-center sm:py-11",
                n % 2 === 0 && "border-r",
                n < 2 && "max-lg:border-b",
                n === 1 && "lg:border-r",
              )}
            >
              <Reveal delay={0.06 * n}>
                <div className="num font-display text-[38px] leading-none font-bold tracking-[-0.03em] sm:text-[48px]">{t(v)}</div>
                <div className="mt-3 text-[14px] text-lp-muted">{t(l)}</div>
              </Reveal>
            </li>
          ))}
        </ul>
      </Section>
    </>
  );
}

/* --------------------------------- Pay and run --------------------------------- */

export function Pay() {
  const t = useT();
  return (
    <Section className="overflow-hidden px-3 pt-16 pb-6 sm:px-8 sm:pt-24">
      <Title
        center
        eyebrow={t("Payments and supply", "支付与供给")}
        a={t("Pay with what you hold,", "用你持有的资产支付，")}
        b={t("run where it is cheapest", "在最便宜的地方运行")}
        sub={t(
          "Stock tokens are swapped to USDG and turned into credits inside your own transaction, so the platform never holds them. GPUs come from Unitary datacenters and community machines.",
          "股票代币会在你自己的交易中兑换成 USDG 并转为积分，平台从不经手。GPU 来自 Unitary 数据中心和社区机器。",
        )}
        className="max-w-[820px] px-2"
      />
      <Reveal delay={0.1} y={30} className="mx-auto mt-4 max-w-[940px]">
        <div className="max-sm:-mx-[12%]">
          <PayScene />
        </div>
      </Reveal>
    </Section>
  );
}
