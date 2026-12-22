"use client";

import { AnimatePresence, motion } from "motion/react";
import clsx from "clsx";
import { useState, type ReactNode } from "react";
import { BRAND, FAQS, SOCIAL, SUPPLIER_RATES, TOKEN } from "@/lib/site";
import { haptic } from "@/components/ui/Button";
import { LangSwitch, useLocalePath, useT } from "@/lib/i18n";
import { L, type Loc, type Translate } from "@/lib/locale";
import { Arrow, Btn, Icon, Pill, Reveal, Section, Title, Toggle, TokenBar, UntrBurned, Words, ease, soft, type IconName } from "./kit";
import { BigMark } from "./Iso";
import { Stars } from "./Stars";
import { Logo } from "./Top";

/* ------------------------------------ Pricing ------------------------------------ */

const PLANS: Array<{ name: Loc; text: Loc; cc: number; from: string; tag?: Loc; cta: Loc; items: Loc[] }> = [
  {
    name: L("Community GPUs", "社区 GPU"),
    text: L("Verified machines listed by people like you. The lowest price per hour.", "由像你一样的用户挂出的已验证机器，每小时价格最低。"),
    cc: 40,
    from: "RTX 4090",
    cta: L("Browse community GPUs", "浏览社区 GPU"),
    items: [
      L("RTX 4090 and RTX 5090", "RTX 4090 和 RTX 5090"),
      L("Benchmarked before listing", "上架前经过性能测试"),
      L("Monitored and spot-checked", "持续监控并抽查"),
      L("Billed by the minute", "按分钟计费"),
      L("Unused minutes refunded", "未用分钟退还"),
    ],
  },
  {
    name: L("Datacenter GPUs", "数据中心 GPU"),
    text: L("Unitary datacenter hardware for work that has to stay up.", "Unitary 数据中心硬件，适合必须持续在线的任务。"),
    cc: 48,
    from: "RTX 4090",
    tag: L("Most popular", "最受欢迎"),
    cta: L("Rent a GPU", "租用 GPU"),
    items: [
      L("RTX 4090, L40S and A100", "RTX 4090、L40S 和 A100"),
      L("SSH and Jupyter access", "SSH 和 Jupyter 访问"),
      L("Auto-renew from your wallet", "从钱包自动续费"),
      L("Sensitive workloads stay on provider hardware", "敏感任务只在云服务商硬件上运行"),
      L("Full refund if a machine never starts", "机器未能启动则全额退还"),
      L("Onchain receipt for every job", "每个任务都有链上收据"),
    ],
  },
  {
    name: L("H100 class", "H100 级"),
    text: L("80 GB of VRAM for training and large models, or an agent that never sleeps.", "80 GB 显存，适合训练和大模型，或永不休眠的智能体。"),
    cc: 300,
    from: "H100 SXM",
    cta: L("Start an H100", "启动 H100"),
    items: [
      L("H100 SXM, 80 GB", "H100 SXM，80 GB"),
      L("Your own container image", "使用你自己的容器镜像"),
      L("24/7 agent hosting", "7×24 小时托管智能体"),
      L("LLM key injected at start", "启动时注入 LLM 密钥"),
      L("Low-balance alerts", "余额不足提醒"),
      L("Trustless force close after 30 minutes", "30 分钟后可无需信任地强制关闭"),
    ],
  },
];

export function Pricing() {
  const t = useT();
  const lp = useLocalePath();
  const [inCC, setInCC] = useState(false);
  return (
    <Section id="pricing">
      <div className="grid items-end gap-5 px-5 pt-16 pb-10 sm:px-8 sm:pt-24 sm:pb-14 lg:grid-cols-[1fr_auto] lg:px-[34px]">
        <Title a={t("Simple transparent", "简单透明的")} b={t("pricing", "价格")} />
        <Reveal delay={0.1}>
          <p className="max-w-[360px] text-[15px] leading-[1.5] text-lp-muted">
            {t(
              "Provider cost plus a flat 20%. Priced in credits, billed by the minute, with no plans and no monthly fee.",
              "云服务商成本加固定 20%。以积分定价，按分钟计费，没有套餐，也没有月费。",
            )}
          </p>
          <label className="mt-4 flex w-fit cursor-pointer items-center gap-3 text-[14px] text-lp-fg">
            <Toggle on={inCC} onChange={setInCC} label={t("Show prices in credits", "以积分显示价格")} />
            {t("Show prices in credits", "以积分显示价格")}
          </label>
        </Reveal>
      </div>
      <div className="grid border-t border-lp-line lg:grid-cols-3">
        {PLANS.map((p, n) => (
          <Reveal
            key={p.name.en}
            delay={0.07 * n}
            className={clsx("relative border-lp-line max-lg:border-b max-lg:last:border-b-0", n < 2 && "lg:border-r", p.tag && "bg-white/[0.025]")}
          >
            {p.tag && <div aria-hidden className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-lp-sky to-transparent" />}
            <div className="px-5 pt-7 sm:px-8 lg:px-[34px]">
              <div className="flex items-center justify-between gap-3">
                <h3 className="font-display text-[22px] font-medium tracking-[-0.03em]">{t(p.name)}</h3>
                {p.tag && <Pill tone="blue">{t(p.tag).toUpperCase()}</Pill>}
              </div>
              <p className="mt-2.5 min-h-[44px] max-w-[320px] text-[14.5px] leading-[1.5] text-lp-muted">{t(p.text)}</p>
            </div>
            <div className="mt-5 border-t border-lp-line px-5 pt-6 sm:px-8 lg:px-[34px]">
              <div className="flex items-baseline gap-2">
                <span className="text-[13px] text-lp-dim">{t("from", "低至")}</span>
                <span className="relative inline-flex h-[52px] items-center overflow-hidden font-sans text-[44px] leading-none tracking-[-0.03em]">
                  <AnimatePresence mode="popLayout" initial={false}>
                    <motion.span
                      key={String(inCC)}
                      className="num"
                      initial={{ y: 26, opacity: 0, filter: "blur(6px)" }}
                      animate={{ y: 0, opacity: 1, filter: "blur(0px)" }}
                      exit={{ y: -26, opacity: 0, filter: "blur(6px)" }}
                      transition={{ duration: 0.4, ease }}
                    >
                      {inCC ? p.cc : `$${(p.cc * BRAND.usdPerCredit).toFixed(2)}`}
                    </motion.span>
                  </AnimatePresence>
                </span>
                <span className="text-[15px] text-lp-muted">{inCC ? t("CC / hour", "CC / 小时") : t("/ hour", "/ 小时")}</span>
              </div>
              <p className="mt-3 text-[14.5px] text-lp-muted">
                {t(
                  <>
                    {p.from} · {(p.cc / 60).toFixed(2)} CC per minute
                  </>,
                  <>
                    {p.from} · 每分钟 {(p.cc / 60).toFixed(2)} CC
                  </>,
                )}
              </p>
              <Btn href={lp("/app")} variant={p.tag ? "solid" : "line"} className="mt-5 w-full">
                {t(p.cta)} <Arrow />
              </Btn>
            </div>
            <div className="px-5 pt-9 pb-9 sm:px-8 lg:px-[34px]">
              <div className="text-[17px] font-medium tracking-[-0.01em]">{t("What's included:", "包含内容：")}</div>
              <ul className="mt-3">
                {p.items.map((it) => (
                  <li key={it.en} className="flex items-center gap-3 border-b border-lp-line py-3 text-[14.5px] text-lp-muted last:border-b-0">
                    <span className="grid size-[18px] shrink-0 place-items-center rounded-full text-lp-fg shadow-[inset_0_0_0_1px_rgba(255,255,255,0.3)]">
                      <Icon name="check" className="size-3" />
                    </span>
                    {t(it)}
                  </li>
                ))}
              </ul>
            </div>
          </Reveal>
        ))}
      </div>
      <p className="border-t border-lp-line px-5 py-4 text-center text-[12.5px] text-lp-dim">
        {t(
          "Indicative rates. Live prices follow provider quotes and are locked when your job starts.",
          "参考价格。实时价格以云服务商报价为准，并在任务开始时锁定。",
        )}
      </p>
    </Section>
  );
}

/* ----------------------------------- Developers ----------------------------------- */

const slug = BRAND.name.toLowerCase();

const TABS = ["TypeScript SDK", "MCP", "cURL"];

/** The code samples. The code is the same in every language; only the comments are translated. */
const snippets = (t: Translate): Record<string, string> => ({
  "TypeScript SDK": `import { Unitary } from "@${slug}/sdk";

// ${t("Your agent holds its own wallet. We never see the key.", "你的智能体自己持有钱包，我们永远看不到私钥。")}
const ${slug} = new Unitary({ api: "https://api.${slug}.cloud", wallet });
await ${slug}.signIn();                // ${t("one signature, no gas", "一次签名，无需 Gas 费")}

const [gpu] = await ${slug}.listings();
const { jobId } = await ${slug}.rent({ listingId: gpu.listingId, minutes: 120 });

const { ssh } = await ${slug}.waitUntilRunning(jobId);
// ${t("...train, infer, run your agent...", "……训练、推理、运行你的智能体……")}

await ${slug}.stop(jobId);             // ${t("unused credits refund", "未使用的积分自动退还")}`,
  MCP: `{
  "mcpServers": {
    "${slug}": {
      "url": "https://${slug}.cloud/mcp"
    }
  }
}

// ${t("No install, no key. Then ask your agent:", "无需安装，无需密钥。然后问你的智能体：")}
// ${t('"What is the cheapest GPU with 24 GB right now?"', "「现在最便宜的 24 GB GPU 是哪款？」")}
// ${t('"How much would 8 hours on an H100 cost?"', "「在 H100 上跑 8 小时要多少钱？」")}`,
  cURL: `# ${t("Public price feed, no key needed", "公开价格数据，无需密钥")}
curl https://api.${slug}.cloud/v1/listings

# ${t("Quote a job: 60 minutes on one listing", "为任务报价：某个机型 60 分钟")}
curl -X POST https://api.${slug}.cloud/v1/quote \\
  -H "content-type: application/json" \\
  -d '{ "listingId": "0x...", "minutes": 60 }'`,
});

function highlight(code: string): ReactNode[] {
  const re =
    /(\/\/.*$|#.*$)|("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`[^`]*`)|\b(import|from|const|await|new|return|curl)\b|\b(\d+)\b/gm;
  const out: ReactNode[] = [];
  let last = 0;
  let m: RegExpExecArray | null;
  let k = 0;
  while ((m = re.exec(code))) {
    if (m.index > last) out.push(code.slice(last, m.index));
    const [full, comment, str, kw, num] = m;
    const cls = comment ? "text-lp-dim" : str ? "text-lp-ok" : kw ? "text-lp-sky" : num ? "text-[#f0b775]" : "";
    out.push(
      <span key={k++} className={cls}>
        {full}
      </span>,
    );
    last = m.index + full.length;
  }
  out.push(code.slice(last));
  return out;
}

const DEV: Array<[IconName, Loc]> = [
  ["wallet", L("Wallet sign-in: one free signature, no API keys to rotate", "钱包登录：一次免费签名，没有需要轮换的 API 密钥")],
  ["bolt", L("Quote, rent, wait until running, top up and stop from code", "用代码完成报价、租用、等待启动、充值和停止")],
  ["shield", L("Trustless force close is built into the SDK", "SDK 内置无需信任的强制关闭")],
];

export function Developers() {
  const t = useT();
  const lp = useLocalePath();
  const code = snippets(t);
  const [tab, setTab] = useState(TABS[0]);
  const [copied, setCopied] = useState(false);
  return (
    <Section id="developers" className="px-3 py-16 sm:px-8 sm:py-24 lg:px-[34px]">
      <div className="grid items-center gap-10 [&>*]:min-w-0 lg:grid-cols-[1fr_1.15fr] lg:gap-14">
        <div className="px-2 sm:px-0">
          <Title
            eyebrow={t("Developers", "开发者")}
            a={t("Built for agents that", "为智能体而生：")}
            b={t("buy their own compute", "让它自己购买算力")}
            sub={t(
              "An MCP server and a TypeScript SDK let any agent quote, rent, run and stop GPUs from its own wallet. No human in the loop.",
              "通过 MCP 服务器和 TypeScript SDK，任何智能体都能用自己的钱包报价、租用、运行和停止 GPU，全程无需人工介入。",
            )}
          />
          <ul className="mt-7 space-y-3.5">
            {DEV.map(([icon, d], n) => (
              <Reveal key={d.en} delay={0.06 * n}>
                <li className="flex items-center gap-3.5 text-[14.5px] text-lp-muted">
                  <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-white/[0.06] text-lp-fg shadow-[inset_0_0_0_1px_rgba(255,255,255,0.06)]">
                    <Icon name={icon} className="size-4" />
                  </span>
                  {t(d)}
                </li>
              </Reveal>
            ))}
          </ul>
          <Reveal delay={0.2} className="mt-8 flex flex-wrap gap-2.5">
            <Btn href={lp("/connect")}>
              {t("Connect your editor", "连接你的编辑器")} <Arrow />
            </Btn>
            <Btn href={lp("/docs/sdk")} variant="line">
              {t("SDK docs", "SDK 文档")}
            </Btn>
            <Btn href={lp("/docs/contracts")} variant="line">
              {t("Contracts", "合约")}
            </Btn>
          </Reveal>
        </div>

        <Reveal delay={0.1}>
          <div className="lp-card lp-glow p-2.5 sm:p-6">
            <div className="lp-inset overflow-hidden">
              <div className="flex items-center justify-between gap-2 border-b border-lp-line px-2.5 py-2">
                <div className="no-scrollbar flex gap-0.5 overflow-x-auto">
                  {TABS.map((name) => (
                    <button
                      key={name}
                      type="button"
                      onClick={() => {
                        haptic(6);
                        setTab(name);
                        setCopied(false);
                      }}
                      className={clsx("relative rounded-lg px-3 py-1.5 text-[13px] whitespace-nowrap transition-colors", tab === name ? "text-lp-fg" : "text-lp-muted")}
                    >
                      {tab === name && <motion.span layoutId="lp-code" transition={soft} className="absolute inset-0 rounded-lg bg-white/[0.08]" />}
                      <span className="relative">{name}</span>
                    </button>
                  ))}
                </div>
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.94 }}
                  onClick={() => {
                    haptic();
                    navigator.clipboard?.writeText(code[tab]).then(() => setCopied(true), () => {});
                    setTimeout(() => setCopied(false), 1600);
                  }}
                  className="shrink-0 rounded-lg bg-white/[0.07] px-3 py-1.5 text-[12.5px] text-lp-fg transition-colors hover:bg-white/[0.12]"
                >
                  {copied ? t("Copied", "已复制") : t("Copy", "复制")}
                </motion.button>
              </div>
              <AnimatePresence mode="wait" initial={false}>
                <motion.pre
                  key={tab}
                  data-lenis-prevent
                  initial={{ opacity: 0, filter: "blur(4px)" }}
                  animate={{ opacity: 1, filter: "blur(0px)" }}
                  exit={{ opacity: 0, filter: "blur(4px)" }}
                  transition={{ duration: 0.25 }}
                  className="no-scrollbar min-h-[330px] overflow-x-auto p-4 font-mono text-[12px] leading-[1.75] text-lp-fg/90 sm:p-5 sm:text-[12.5px]"
                >
                  <code>{highlight(code[tab])}</code>
                </motion.pre>
              </AnimatePresence>
            </div>
          </div>
        </Reveal>
      </div>
    </Section>
  );
}

/* -------------------------------------- Earn -------------------------------------- */

const UTIL = 0.6;
const SHARE = 0.8;
const RIGS = Object.keys(SUPPLIER_RATES);

const EARN: Array<[IconName, Loc]> = [
  ["code", L("One docker command installs the node agent", "一条 docker 命令即可安装节点程序")],
  ["chip", L("Benchmarked, listed and sent jobs automatically", "自动完成性能测试、上架和派单")],
  ["coins", L("Claim in credits with a 10% bonus, or in USDG", "以积分领取可多得 10% 奖励，也可领取 USDG")],
];

export function Earn() {
  const t = useT();
  const lp = useLocalePath();
  const [rig, setRig] = useState(RIGS[0]);
  const [hours, setHours] = useState(16);
  const cc = SUPPLIER_RATES[rig] * hours * 30 * UTIL * SHARE;
  const usd = Math.round(cc * BRAND.usdPerCredit);
  return (
    <Section id="earn" className="px-3 py-16 sm:px-8 sm:py-24 lg:px-[34px]">
      <div className="grid items-center gap-10 [&>*]:min-w-0 lg:grid-cols-[1.05fr_1fr] lg:gap-14">
        <Reveal className="max-lg:order-2">
          <div className="lp-card lp-glow p-2.5 sm:p-8">
            <div className="lp-inset p-5 sm:p-6">
              <div className="text-[12.5px] text-lp-dim">{t("Your GPU", "你的 GPU")}</div>
              <div className="mt-2.5 grid grid-cols-2 gap-1.5">
                {RIGS.map((g) => (
                  <button
                    key={g}
                    type="button"
                    onClick={() => {
                      haptic(6);
                      setRig(g);
                    }}
                    className={clsx("relative rounded-xl py-2.5 text-[13.5px] transition-colors", rig === g ? "text-lp-fg" : "text-lp-muted")}
                  >
                    <span className="absolute inset-0 rounded-xl bg-white/[0.04]" />
                    {rig === g && <motion.span layoutId="lp-rig" transition={soft} className="absolute inset-0 rounded-xl bg-white/[0.11] shadow-[inset_0_0_0_1px_rgba(255,255,255,0.1)]" />}
                    <span className="relative">{g}</span>
                  </button>
                ))}
              </div>
              <div className="mt-6 flex items-center justify-between text-[13.5px]">
                <label htmlFor="lp-hours" className="text-lp-muted">
                  {t("Available hours per day", "每天可用小时数")}
                </label>
                <span className="num">
                  {t(<>{hours} h</>, <>{hours} 小时</>)}
                </span>
              </div>
              <input
                id="lp-hours"
                type="range"
                min={1}
                max={24}
                value={hours}
                onChange={(e) => setHours(Number(e.target.value))}
                style={{ "--fill": `${((hours - 1) / 23) * 100}%` } as React.CSSProperties}
                className="mt-2 w-full"
              />
              <div className="mt-5 border-t border-lp-line pt-5">
                <div className="text-[13px] text-lp-muted">{t("Estimated monthly earnings", "预计月收益")}</div>
                <div className="mt-1.5 flex items-baseline gap-2.5">
                  <motion.span
                    key={usd}
                    initial={{ opacity: 0.4, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.3, ease }}
                    className="num font-display text-[44px] leading-none font-medium tracking-[-0.04em]"
                  >
                    ${usd.toLocaleString("en-US")}
                  </motion.span>
                  <span className="num text-[14px] text-lp-muted">{Math.round(cc).toLocaleString("en-US")} CC</span>
                </div>
              </div>
            </div>
            <p className="mt-3 px-2 text-[11.5px] leading-[1.5] text-white/55 sm:mt-5 sm:px-0">
              {t(
                <>
                  Estimate only. Assumes {UTIL * 100}% utilization and an {SHARE * 100}% supplier share. Real earnings depend on demand,
                  uptime and spot-check results.
                </>,
                <>
                  仅为估算。假设利用率为 {UTIL * 100}%，供应方分成为 {SHARE * 100}%。实际收益取决于需求、在线时长和抽查结果。
                </>,
              )}
            </p>
          </div>
        </Reveal>

        <div className="px-2 sm:px-0">
          <Title
            eyebrow={t("Earn", "赚取收益")}
            a={t("Your GPU sleeps.", "你的 GPU 在闲置。")}
            b={t("It could be earning", "它本可以赚取收益")}
            sub={t(
              "List your GPU with one command. Jobs run in isolated containers, and you get paid for every verified minute.",
              "一条命令即可挂出你的 GPU。任务在隔离的容器中运行，每个经过验证的分钟你都能获得报酬。",
            )}
          />
          <ul className="mt-7 space-y-3.5">
            {EARN.map(([icon, d], n) => (
              <Reveal key={d.en} delay={0.06 * n}>
                <li className="flex items-center gap-3.5 text-[14.5px] text-lp-muted">
                  <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-white/[0.06] text-lp-fg shadow-[inset_0_0_0_1px_rgba(255,255,255,0.06)]">
                    <Icon name={icon} className="size-4" />
                  </span>
                  {t(d)}
                </li>
              </Reveal>
            ))}
          </ul>
          <Reveal delay={0.2} className="mt-8 flex gap-2.5">
            <Btn href={lp("/app")}>
              {t("List your GPU", "挂出你的 GPU")} <Arrow />
            </Btn>
            <Btn href={lp("/docs/earn")} variant="line">
              {t("How payouts work", "了解结算方式")}
            </Btn>
          </Reveal>
        </div>
      </div>
    </Section>
  );
}

/* -------------------------------------- FAQ -------------------------------------- */

export function Faq() {
  const t = useT();
  const [open, setOpen] = useState<number | null>(0);
  return (
    <Section id="faq" className="px-3 py-16 sm:px-8 sm:py-24 lg:px-[34px]">
      <div className="grid gap-10 lg:grid-cols-[1fr_1.32fr] lg:gap-16">
        <Title
          a={t("Your questions", "你的问题")}
          b={t("answered", "这里有答案")}
          sub={t("Short answers about credits, payments and where the GPUs come from.", "关于积分、支付和 GPU 来源的简短解答。")}
          className="px-2 sm:px-0"
        />
        <ul className="space-y-2.5">
          {FAQS.map((f, n) => {
            const on = open === n;
            return (
              <Reveal key={f.q.en} delay={0.04 * n}>
                <li className={clsx("rounded-2xl transition-colors duration-500", on ? "bg-white/[0.06]" : "bg-white/[0.03] hover:bg-white/[0.05]")}>
                  <button
                    type="button"
                    aria-expanded={on}
                    onClick={() => {
                      haptic(6);
                      setOpen(on ? null : n);
                    }}
                    className="flex w-full items-center justify-between gap-5 px-5 py-5 text-left sm:px-6"
                  >
                    <span className="font-display text-[15px] font-medium tracking-[0.01em] uppercase sm:text-[16.5px]">{t(f.q)}</span>
                    <span className="relative grid size-5 shrink-0 place-items-center">
                      <span className="absolute h-[1.5px] w-4 rounded-full bg-lp-fg" />
                      <motion.span animate={{ rotate: on ? 0 : 90, opacity: on ? 0 : 1 }} transition={soft} className="absolute h-[1.5px] w-4 rounded-full bg-lp-fg" />
                    </span>
                  </button>
                  <AnimatePresence initial={false}>
                    {on && (
                      <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: "auto", opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.45, ease }}
                        className="overflow-hidden"
                      >
                        <p className="max-w-[600px] px-5 pb-6 text-[15px] leading-[1.55] text-lp-muted sm:px-6">{t(f.a)}</p>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </li>
              </Reveal>
            );
          })}
        </ul>
      </div>
    </Section>
  );
}

/* ----------------------------------- Closing ----------------------------------- */

export function Cta() {
  const t = useT();
  const lp = useLocalePath();
  return (
    <Section className="px-3 py-3 sm:p-6">
      <Reveal>
        <div className="lp-card lp-glow">
          <Stars className="!absolute inset-0 [mask-image:linear-gradient(180deg,#000_55%,rgba(0,0,0,0.35))]" />
          <div className="grid items-center gap-10 px-6 py-14 sm:px-12 sm:py-20 md:grid-cols-[1.25fr_1fr]">
            <div>
              <h2 className="font-display text-[36px] leading-[1.04] font-medium tracking-[-0.05em] sm:text-[48px] lg:text-[56px] lg:leading-[60px]">
                <Words text={t("Your next GPU is", "你的下一台 GPU")} className="block" />
                <Words text={t("one credit away", "只差一个积分")} delay={0.12} className="block text-white/55" />
              </h2>
              <p className="mt-5 max-w-[440px] text-[15.5px] leading-[1.5] text-white/70">
                {t(
                  "Connect a wallet, grab some credits, and run anything. Start with a bonus when you connect your LLM key.",
                  "连接钱包，买些积分，想跑什么就跑什么。连接 LLM 密钥，还能先领一份奖励。",
                )}
              </p>
              <div className="mt-8 flex flex-col gap-2.5 sm:flex-row">
                <Btn href={lp("/app")} size="lg">
                  {t("Launch app", "打开应用")} <Arrow />
                </Btn>
                <Btn href={lp("/docs")} variant="line" size="lg">
                  {t("Read the docs", "阅读文档")}
                </Btn>
              </div>
            </div>
            <div className="flex justify-center max-md:order-first max-md:justify-start">
              <BigMark />
            </div>
          </div>
        </div>
      </Reveal>
    </Section>
  );
}

const LINKS: Record<string, { label: Loc; href: string }> = {
  "GPU rentals": { label: L("GPU rentals", "GPU 租用"), href: "/docs/rent" },
  "AI agents": { label: L("AI agents", "AI 智能体"), href: "/docs/agents" },
  Credits: { label: L("Credits", "积分"), href: "/docs/cc" },
  Earn: { label: L("Earn", "赚取收益"), href: "/docs/earn" },
  Docs: { label: L("Docs", "文档"), href: "/docs" },
  SDK: { label: L("SDK", "SDK"), href: "/docs/sdk" },
  MCP: { label: L("MCP", "MCP"), href: "/docs/mcp" },
  Contracts: { label: L("Contracts", "合约"), href: "/docs/contracts" },
  Safety: { label: L("Safety", "安全保障"), href: "/docs/safety" },
  Pricing: { label: L("Pricing", "价格"), href: "#pricing" },
  FAQ: { label: L("FAQ", "常见问题"), href: "#faq" },
  "Launch app": { label: L("Launch app", "打开应用"), href: "/app" },
  Contact: { label: L("Contact", "联系我们"), href: "mailto:contact@unitary.cloud" },
  Security: { label: L("Security", "安全声明"), href: "/security.txt" },
  X: { label: L("X", "X"), href: "https://x.com/UnitaryCompute" },
  GitHub: { label: L("GitHub", "GitHub"), href: "https://github.com/team-unitary" },
};

const COLS = [
  { t: L("Product", "产品"), l: ["GPU rentals", "AI agents", "Credits", "Earn", "Pricing"] },
  { t: L("Developers", "开发者"), l: ["Docs", "SDK", "MCP", "Contracts", "Safety", "Security"] },
  { t: L("Company", "公司"), l: ["Launch app", "FAQ", "Contact", "X", "GitHub"], lang: true },
];

const FOOT_LINK = "text-[14px] text-lp-muted transition-colors duration-300 hover:text-lp-fg";
const LEGAL_LINK = "text-lp-muted underline decoration-white/20 underline-offset-4 transition-colors hover:text-lp-fg";

export function Footer() {
  const t = useT();
  const lp = useLocalePath();
  const statement = (
    <a href="/security.txt" className={LEGAL_LINK}>
      unitary.cloud/security.txt
    </a>
  );
  const report = (
    <a href="/.well-known/security.txt" className={LEGAL_LINK}>
      /.well-known/security.txt
    </a>
  );
  return (
    <footer className="relative border-t border-lp-line">
      <div className="lp-wrap px-5 pb-[max(28px,env(safe-area-inset-bottom))] sm:px-8 lg:px-[34px]">
        <span aria-hidden className="lp-plus -top-[6px] -left-[6px]" />
        <span aria-hidden className="lp-plus -top-[6px] -right-[6px]" />
        <div className="grid grid-cols-2 gap-x-6 gap-y-10 py-12 md:grid-cols-[1.6fr_repeat(3,1fr)] md:py-16">
          <div className="col-span-2 md:col-span-1">
            <Logo />
            <p className="mt-4 max-w-[280px] text-[14.5px] leading-[1.5] text-lp-muted">
              {t(
                "One onchain credit for GPUs, agents and every AI workload, on Robinhood Chain.",
                "一种链上积分，支付 GPU、智能体和所有 AI 任务，运行在 Robinhood Chain 上。",
              )}
            </p>
            <ul className="mt-5 flex items-center gap-2">
              {SOCIAL.map((x) => (
                <li key={x.name}>
                  <a
                    href={x.href}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={t(x.label)}
                    title={t(x.label)}
                    className="grid size-10 place-items-center rounded-[10px] bg-white/[0.06] text-lp-muted shadow-[inset_0_0_0_1px_rgba(255,255,255,0.06)] transition-colors duration-300 hover:bg-white/[0.1] hover:text-lp-fg"
                  >
                    <svg viewBox="0 0 24 24" className="size-[17px]" fill="currentColor" aria-hidden>
                      <path d={x.icon} />
                    </svg>
                  </a>
                </li>
              ))}
            </ul>
          </div>
          {COLS.map((c) => (
            <div key={c.t.en}>
              <div className="font-display text-[19px] font-medium tracking-[-0.03em]">{t(c.t)}</div>
              <ul className="mt-4 space-y-2.5">
                {c.l.map((l) => (
                  <li key={l}>
                    <a href={lp(LINKS[l].href)} {...(LINKS[l].href.startsWith("http") ? { target: "_blank", rel: "noreferrer" } : {})} className={FOOT_LINK}>
                      {t(LINKS[l].label)}
                    </a>
                  </li>
                ))}
                {c.lang && (
                  <li>
                    <LangSwitch className={FOOT_LINK} />
                  </li>
                )}
              </ul>
            </div>
          ))}
        </div>
        <div className="flex flex-col gap-3 border-t border-lp-line py-6 md:flex-row md:items-center md:justify-between">
          <div className="flex flex-col gap-1">
            <span className="text-[13.5px] text-lp-muted">
              {t(
                <>
                  {BRAND.name} token ({TOKEN.symbol}) contract address
                </>,
                <>
                  {BRAND.name} 代币（{TOKEN.symbol}）合约地址
                </>,
              )}
            </span>
            <UntrBurned />
          </div>
          <TokenBar />
        </div>
        <div className="flex flex-col gap-2.5 border-t border-lp-line pt-6 text-[12.5px] text-lp-dim md:flex-row md:items-center md:justify-between">
          <span>{t(<>© 2026 {BRAND.name}. All rights reserved.</>, <>© 2026 {BRAND.name}。保留所有权利。</>)}</span>
          <span className="max-w-[560px] md:text-right">
            {t(
              "Compute Credits are prepaid compute, not an investment product. Not affiliated with Robinhood.",
              "算力积分是预付算力，不是投资产品。与 Robinhood 无关联。",
            )}
          </span>
        </div>
        <p className="mt-3 text-[12.5px] leading-relaxed text-lp-dim">
          {t(
            <>
              Security statement for people and AI agents: {statement}. To report a vulnerability: {report}
            </>,
            <>
              面向用户和 AI 智能体的安全声明：{statement}。报告漏洞：{report}
            </>,
          )}
        </p>
      </div>
    </footer>
  );
}
