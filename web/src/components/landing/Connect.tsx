"use client";
// /connect: add Unitary to an AI editor in one step. Pick the editor, copy one line (or press one button), and the
// assistant can read live GPU prices. Below it: a prompt to paste, what the assistant gets, and what it cannot do.
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import clsx from "clsx";
import Link from "next/link";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { haptic } from "@/components/ui/Button";
import { LogoMark } from "@/components/ui/LogoMark";
import { useLocalePath, useT } from "@/lib/i18n";
import { NETWORK } from "@/lib/network";
import { BRAND } from "@/lib/site";
import { API_URL } from "@/lib/unitary";
import { Footer } from "./Bottom";
import { Arrow, Btn, Icon, Reveal, Section, Title, ease, soft, type IconName } from "./kit";
import { EDITOR_MARKS } from "./editorMarks";

const SITE = NETWORK.appUrl.replace(/\/app$/, "");
const MCP_URL = `${SITE}/mcp`;
const ID = "unitary";

type T = ReturnType<typeof useT>;
type Client = {
  id: string;
  name: string;
  /** The one thing to do. A command is typed in a terminal, a link is pressed, a file is edited. */
  command?: string;
  link?: { href: string; label: string };
  file?: { path: string; body: string };
  /** A line under the main step. */
  note: string;
  /** What the little terminal shows as the first line. */
  demo: string;
};

const json = (v: unknown) => JSON.stringify(v, null, 2);

function clients(t: T): Client[] {
  const cursorConfig = typeof btoa === "function" ? btoa(JSON.stringify({ url: MCP_URL })) : "";
  const vscode = encodeURIComponent(JSON.stringify({ name: ID, type: "http", url: MCP_URL }));
  return [
    {
      id: "claude-code",
      name: "Claude Code",
      command: `claude mcp add --transport http ${ID} ${MCP_URL}`,
      note: t("Run it in your project. Add --scope user to have it in every project.", "在你的项目里运行。加上 --scope user 可在所有项目中使用。"),
      demo: `claude mcp add --transport http ${ID} ${MCP_URL}`,
    },
    {
      id: "cursor",
      name: "Cursor",
      link: { href: `cursor://anysphere.cursor-deeplink/mcp/install?name=${ID}&config=${encodeURIComponent(cursorConfig)}`, label: t("Add to Cursor", "添加到 Cursor") },
      file: { path: "~/.cursor/mcp.json", body: json({ mcpServers: { [ID]: { url: MCP_URL } } }) },
      note: t("The button opens Cursor and asks you to confirm. Or paste the config yourself.", "按钮会打开 Cursor 并请你确认。也可以自己粘贴配置。"),
      demo: t("Add to Cursor  ›  Install", "添加到 Cursor  ›  安装"),
    },
    {
      id: "vscode",
      name: "VS Code",
      link: { href: `vscode:mcp/install?${vscode}`, label: t("Install in VS Code", "安装到 VS Code") },
      file: { path: ".vscode/mcp.json", body: json({ servers: { [ID]: { type: "http", url: MCP_URL } } }) },
      note: t("The button opens VS Code and asks you to confirm. Works with GitHub Copilot's agent mode.", "按钮会打开 VS Code 并请你确认。可配合 GitHub Copilot 的智能体模式使用。"),
      demo: t("Install in VS Code  ›  Install", "安装到 VS Code  ›  安装"),
    },
    {
      id: "claude",
      name: "Claude",
      command: MCP_URL,
      note: t("Settings › Connectors › Add custom connector, then paste this address. Web and desktop.", "设置 › 连接器 › 添加自定义连接器，然后粘贴这个地址。网页版和桌面版均可。"),
      demo: t("Add custom connector  ›  paste the address", "添加自定义连接器  ›  粘贴地址"),
    },
    {
      id: "windsurf",
      name: "Windsurf",
      file: { path: "~/.codeium/windsurf/mcp_config.json", body: json({ mcpServers: { [ID]: { serverUrl: MCP_URL } } }) },
      note: t("Save the file, then refresh the MCP servers in Windsurf.", "保存文件，然后在 Windsurf 中刷新 MCP 服务器。"),
      demo: t("mcp_config.json  ›  save", "mcp_config.json  ›  保存"),
    },
    {
      id: "codex",
      name: "Codex CLI",
      file: { path: "~/.codex/config.toml", body: `[mcp_servers.${ID}]\nurl = "${MCP_URL}"` },
      note: t("Add these two lines to the file.", "把这两行加到文件里。"),
      demo: t("config.toml  ›  save", "config.toml  ›  保存"),
    },
    {
      id: "gemini",
      name: "Gemini CLI",
      file: { path: "~/.gemini/settings.json", body: json({ mcpServers: { [ID]: { httpUrl: MCP_URL } } }) },
      note: t("Add the entry to the file.", "把这一项加到文件里。"),
      demo: t("settings.json  ›  save", "settings.json  ›  保存"),
    },
    {
      id: "other",
      name: t("Any other", "其他"),
      command: "npx -y @useunitary/mcp",
      note: t(
        `Any client that speaks MCP works. Give it the address ${MCP_URL}, or, if it can only start a local program, this command (needs Node.js 20).`,
        `任何支持 MCP 的客户端都可以。填入地址 ${MCP_URL}；如果它只能启动本地程序，就用这条命令（需要 Node.js 20）。`,
      ),
      demo: "npx -y @useunitary/mcp",
    },
  ];
}

// ---------------------------------------------------------------- small parts

function CopyBtn({ text, label, className }: { text: string; label?: string; className?: string }) {
  const t = useT();
  const [done, setDone] = useState(false);
  return (
    <motion.button
      type="button"
      whileTap={{ scale: 0.94 }}
      onClick={() => {
        haptic();
        navigator.clipboard?.writeText(text).then(() => setDone(true), () => {});
        setTimeout(() => setDone(false), 1600);
      }}
      className={clsx("inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-white/[0.07] px-3 py-1.5 text-[12.5px] text-lp-fg transition-colors hover:bg-white/[0.12]", className)}
    >
      <AnimatePresence mode="wait" initial={false}>
        <motion.span key={done ? "done" : "copy"} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.16 }} className="inline-flex items-center gap-1.5">
          {done && <Icon name="check" className="size-3.5 text-lp-ok" />}
          {done ? t("Copied", "已复制") : (label ?? t("Copy", "复制"))}
        </motion.span>
      </AnimatePresence>
    </motion.button>
  );
}

function CodeBox({ title, text, wrap }: { title: string; text: string; wrap?: boolean }) {
  return (
    <div className="lp-inset overflow-hidden">
      <div className="flex items-center justify-between gap-3 border-b border-lp-line px-3.5 py-2">
        <span className="truncate font-mono text-[12px] text-lp-dim">{title}</span>
        <CopyBtn text={text} />
      </div>
      <pre className={clsx("px-4 py-3.5 font-mono text-[13px] leading-[1.65] text-lp-fg", wrap ? "break-words whitespace-pre-wrap" : "no-scrollbar overflow-x-auto")}>{text}</pre>
    </div>
  );
}

function Header() {
  const t = useT();
  const lp = useLocalePath();
  return (
    <header className="sticky top-0 z-30 border-b border-lp-line bg-lp-bg/80 backdrop-blur-xl">
      <div className="lp-wrap flex h-16 items-center justify-between gap-3 px-5 sm:px-8 lg:px-[34px]">
        <Link href={lp("/")} className="flex items-center gap-2.5" aria-label={t(`${BRAND.name} home`, `${BRAND.name} 首页`)}>
          <LogoMark className="h-[19px] w-auto text-lp-fg" />
          <span className="font-display text-[19px] font-semibold tracking-[-0.04em]">{BRAND.name}</span>
        </Link>
        <div className="flex items-center gap-1">
          <Link href={lp("/docs/mcp")} className="px-3 text-[14px] tracking-[-0.03em] text-lp-muted transition-colors hover:text-lp-fg max-sm:hidden">
            {t("MCP docs", "MCP 文档")}
          </Link>
          <Link href={lp("/docs")} className="px-3 text-[14px] tracking-[-0.03em] text-lp-muted transition-colors hover:text-lp-fg max-sm:hidden">
            {t("Docs", "文档")}
          </Link>
          <Btn href={lp("/app")} className="max-md:h-9 max-md:px-3.5 max-md:text-[13.5px]">
            {t("Open app", "打开应用")}
          </Btn>
        </div>
      </div>
    </header>
  );
}

// ---------------------------------------------------------------- the live demo

type Gpu = { gpu: string; vramGb: number | null; ccPerHour: string; available: boolean; region?: string };

/** The cheapest free GPU with 24 GB or more, read from the live listings. Undefined until it loads, or if it cannot. */
function useCheapest(): Gpu | undefined {
  const [g, setG] = useState<Gpu>();
  useEffect(() => {
    let live = true;
    fetch(`${API_URL}/v1/listings`)
      .then((r) => (r.ok ? (r.json() as Promise<Gpu[]>) : []))
      .then((rows) => {
        const pick = rows.filter((l) => l.available && (l.vramGb ?? 0) >= 24).sort((a, b) => Number(a.ccPerHour) - Number(b.ccPerHour))[0];
        if (live && pick) setG(pick);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
  return g;
}

/**
 * A small terminal that plays the whole story: the one step, "connected", a question, the tool call, the answer.
 * The answer uses the live price when it has loaded. With reduced motion everything is shown at once.
 */
function Demo({ first, typed, gpu }: { first: string; typed: boolean; gpu?: Gpu }) {
  const t = useT();
  const reduce = useReducedMotion();
  const question = t("What is the cheapest 24 GB GPU right now?", "现在最便宜的 24 GB GPU 是哪个？");
  // 0 the step, 1 connected, 2 the question, 3 the tool call, 4 the answer
  const [step, setStep] = useState(0);
  const [n, setN] = useState(0);

  useEffect(() => {
    if (reduce) return;
    const text = step === 0 ? (typed ? first : "") : step === 2 ? question : "";
    const next = (to: number, ms: number) => setTimeout(() => (setN(0), setStep(to)), ms);
    const id =
      n < text.length
        ? setTimeout(() => setN(n + 1), step === 0 ? 16 : 26)
        : step === 0
          ? next(1, typed ? 500 : 1100)
          : step === 1
            ? next(2, 1000)
            : step === 2
              ? next(3, 450)
              : step === 3
                ? next(4, 1200)
                : next(0, 7000);
    return () => clearTimeout(id);
  }, [step, n, first, typed, question, reduce]);

  const at = reduce ? 4 : step;
  const firstLine = reduce || !typed || at > 0 ? first : first.slice(0, n);
  const asked = reduce || at > 2 ? question : at === 2 ? question.slice(0, n) : "";
  const usd = gpu ? (Number(gpu.ccPerHour) / 100).toFixed(2) : undefined;
  const line = "min-h-[1.65em] break-all";
  const fade = { initial: { opacity: 0, y: 6 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.35, ease } };

  return (
    <div className="lp-card lp-glow p-2.5 sm:p-4">
      <div className="lp-inset overflow-hidden">
        <div className="flex items-center gap-1.5 border-b border-lp-line px-3.5 py-2.5">
          <span className="size-2.5 rounded-full bg-white/15" />
          <span className="size-2.5 rounded-full bg-white/15" />
          <span className="size-2.5 rounded-full bg-white/15" />
          <span className="ml-2 font-mono text-[12px] text-lp-dim">{t("your editor", "你的编辑器")}</span>
        </div>
        <div className="min-h-[268px] px-4 py-4 font-mono text-[12.5px] leading-[1.65] sm:min-h-[250px] sm:text-[13px]" aria-live="off">
          <p className={line}>
            <span className="text-lp-dim">{typed ? "$ " : "› "}</span>
            <span className="text-lp-fg">{firstLine}</span>
            {at === 0 && <Caret />}
          </p>
          {at >= 1 && (
            <motion.p {...fade} className={clsx(line, "text-lp-ok")}>
              ✓ {t(`${ID} connected · 5 tools`, `${ID} 已连接 · 5 个工具`)}
            </motion.p>
          )}
          {at >= 2 && (
            <p className={clsx(line, "mt-3")}>
              <span className="text-lp-sky">❯ </span>
              <span className="text-lp-fg">{asked}</span>
              {at === 2 && <Caret />}
            </p>
          )}
          {at >= 3 && (
            <motion.p {...fade} className={clsx(line, "mt-2 text-lp-muted")}>
              <span className="text-lp-sky">●</span> list_gpus <span className="text-lp-dim">{"{ minVramGb: 24, limit: 1 }"}</span>
            </motion.p>
          )}
          {at >= 4 && (
            <motion.div {...fade} transition={{ duration: 0.45, ease, delay: 0.1 }} className="mt-2 text-lp-fg">
              {gpu && usd ? (
                <>
                  <p>
                    {t("The cheapest free 24 GB GPU is the", "目前最便宜的空闲 24 GB GPU 是")} <span className="text-lp-sky">{gpu.gpu}</span>
                    {t(` at $${usd} an hour`, `，每小时 $${usd}`)}
                    <span className="text-lp-dim"> ({Number(gpu.ccPerHour)} CC)</span>.
                  </p>
                  <p className="mt-1 text-lp-muted">{t("Billed per minute. Live price, read just now.", "按分钟计费。实时价格，刚刚读取。")}</p>
                </>
              ) : (
                <p className="text-lp-muted">{t("It answers with the GPU, its memory and the live price per hour.", "它会回答 GPU 型号、显存和实时的每小时价格。")}</p>
              )}
            </motion.div>
          )}
        </div>
      </div>
    </div>
  );
}

function Caret() {
  return <motion.span aria-hidden animate={{ opacity: [1, 1, 0, 0] }} transition={{ duration: 1, repeat: Infinity, times: [0, 0.5, 0.5, 1] }} className="ml-0.5 inline-block h-[1.05em] w-[7px] translate-y-[2px] bg-lp-sky" />;
}

// ---------------------------------------------------------------- sections

/** Line drawings for the editors whose own mark is not in the open icon set. */
const PLAIN_MARKS: Record<string, string> = {
  vscode: "M9 8l-4 4 4 4M15 8l4 4-4 4",
  codex: "M4 5h16v14H4zM8 10l3 2-3 2M13 14h3",
};

function Mark({ id }: { id: string }) {
  const d = EDITOR_MARKS[id];
  return (
    <svg viewBox="0 0 24 24" className="size-4 shrink-0" aria-hidden {...(d ? { fill: "currentColor" } : { fill: "none", stroke: "currentColor", strokeWidth: 1.6, strokeLinecap: "round", strokeLinejoin: "round" })}>
      <path d={d ?? PLAIN_MARKS[id] ?? PLAIN_MARKS.vscode} />
    </svg>
  );
}

function Pick({ list, id, onPick }: { list: Client[]; id: string; onPick: (id: string) => void }) {
  return (
    <div className="no-scrollbar -mx-1 flex gap-1 overflow-x-auto px-1 pb-1" role="tablist">
      {list.map((c) => (
        <button
          key={c.id}
          type="button"
          role="tab"
          aria-selected={c.id === id}
          onClick={() => {
            haptic(6);
            onPick(c.id);
          }}
          className={clsx("relative h-10 shrink-0 rounded-[10px] px-4 text-[14px] tracking-[-0.02em] whitespace-nowrap transition-colors", c.id === id ? "text-lp-bg" : "text-lp-muted hover:text-lp-fg")}
        >
          {c.id === id && <motion.span layoutId="connect-pick" transition={soft} className="absolute inset-0 rounded-[10px] bg-lp-fg" />}
          <span className="relative flex items-center gap-2">
            <Mark id={c.id} />
            {c.name}
          </span>
        </button>
      ))}
    </div>
  );
}

function Steps({ c }: { c: Client }) {
  const t = useT();
  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div key={c.id} initial={{ opacity: 0, y: 10, filter: "blur(6px)" }} animate={{ opacity: 1, y: 0, filter: "blur(0px)" }} exit={{ opacity: 0, y: -8, filter: "blur(6px)" }} transition={{ duration: 0.3, ease }} className="space-y-3">
        {c.link && (
          <div className="flex flex-wrap items-center gap-3">
            <Btn href={c.link.href} variant="blue" size="lg">
              <Icon name="bolt" className="size-4" /> {c.link.label}
            </Btn>
            {c.file && <span className="text-[13.5px] text-lp-dim">{t("or add it by hand:", "或手动添加：")}</span>}
          </div>
        )}
        {c.command && <CodeBox title={c.id === "claude" ? t("Address", "地址") : t("Terminal", "终端")} text={c.command} wrap />}
        {c.file && <CodeBox title={c.file.path} text={c.file.body} />}
        <p className="text-[14px] leading-[1.55] text-lp-muted">{c.note}</p>
      </motion.div>
    </AnimatePresence>
  );
}

const setupPrompt = (t: T) =>
  t(
    `Add the Unitary MCP server to this editor. It is a remote server at ${MCP_URL} (Streamable HTTP, no key and no sign-in). Register it under the name "${ID}" in this editor's MCP settings, then call its list_gpus tool and show me the five cheapest GPUs with 16 GB of memory or more, with the price per hour in dollars.`,
    `把 Unitary MCP 服务器添加到这个编辑器。它是一个远程服务器，地址是 ${MCP_URL}（Streamable HTTP，不需要密钥，也不需要登录）。在编辑器的 MCP 设置里用名称 "${ID}" 注册它，然后调用它的 list_gpus 工具，列出显存 16 GB 及以上、最便宜的五个 GPU，并给出每小时的美元价格。`,
  );

const ASK: Array<{ icon: IconName; en: string; zh: string }> = [
  { icon: "search", en: "Which GPUs with 24 GB or more are free right now, cheapest first?", zh: "现在有哪些显存 24 GB 及以上的空闲 GPU？按价格从低到高。" },
  { icon: "coins", en: "What would 90 minutes on the cheapest 16 GB GPU cost me, in dollars?", zh: "在最便宜的 16 GB GPU 上跑 90 分钟要花多少美元？" },
  { icon: "model", en: "Which AI models can I call with credits, and which is cheapest per million tokens?", zh: "我可以用积分调用哪些 AI 模型？每百万 token 最便宜的是哪个？" },
  { icon: "code", en: "Write a script that rents the cheapest 24 GB GPU for an hour with @useunitary/sdk.", zh: "用 @useunitary/sdk 写一个脚本，租用最便宜的 24 GB GPU 一小时。" },
];

const TOOLS: Array<{ icon: IconName; name: string; en: string; zh: string }> = [
  { icon: "gpu", name: "list_gpus", en: "GPUs for rent right now, cheapest first, with filters for memory, price and name.", zh: "当前可租用的 GPU，按价格从低到高，可按显存、价格和名称筛选。" },
  { icon: "receipt", name: "quote_rental", en: "The exact cost of one GPU for any number of minutes.", zh: "某个 GPU 租用任意分钟数的准确费用。" },
  { icon: "model", name: "list_ai_models", en: "AI models you can call with credits, with the price per million tokens.", zh: "可用积分调用的 AI 模型，以及每百万 token 的价格。" },
  { icon: "bolt", name: "platform_stats", en: "Public usage numbers for the platform.", zh: "平台的公开使用数据。" },
  { icon: "shield", name: "network_info", en: "The chain, its explorer, the contract addresses and the fixed credit price.", zh: "所在的链、区块浏览器、合约地址和固定的积分价格。" },
];

function Fact({ k, children }: { k: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-6 border-b border-lp-line py-3 last:border-0">
      <dt className="shrink-0 text-[14px] text-lp-muted">{k}</dt>
      <dd className="min-w-0 text-right text-[14px] break-words text-lp-fg">{children}</dd>
    </div>
  );
}

export function Connect() {
  const t = useT();
  const lp = useLocalePath();
  const list = useMemo(() => clients(t), [t]);
  const [id, setId] = useState(list[0].id);
  const c = list.find((x) => x.id === id) ?? list[0];
  const gpu = useCheapest();
  const prompt = setupPrompt(t);

  return (
    <div className="lp">
      <Header />
      <main>
        {/* 1. The one step, and what happens after it */}
        <Section className="px-3 pt-14 pb-16 sm:px-8 sm:pt-20 sm:pb-24 lg:px-[34px]" outer="border-t-0">
          <Title
            center
            eyebrow={t("Connect your AI editor", "连接你的 AI 编辑器")}
            a={t("One line, and your assistant", "一行命令，让你的助手")}
            b={t("knows every GPU price", "掌握每一个 GPU 的价格")}
            sub={t(
              `Add ${BRAND.name} to Claude Code, Cursor, VS Code or any MCP client. Your assistant can then look up live GPU prices, quote a rental and list AI models while you work. No key, no sign-in, free.`,
              `把 ${BRAND.name} 添加到 Claude Code、Cursor、VS Code 或任何 MCP 客户端。之后你的助手可以在你工作时查询实时 GPU 价格、估算租用费用并列出 AI 模型。无需密钥，无需登录，免费。`,
            )}
          />
          <Reveal delay={0.2} className="mt-10 flex justify-center">
            <Pick list={list} id={id} onPick={setId} />
          </Reveal>
          <div className="mt-6 grid items-start gap-5 [&>*]:min-w-0 lg:grid-cols-2 lg:gap-6">
            <Reveal delay={0.25}>
              <div className="lp-card p-4 sm:p-6">
                <p className="mb-4 flex items-center gap-2.5 text-[14px] text-lp-muted">
                  <span className="grid size-6 place-items-center rounded-full bg-white/[0.08] font-mono text-[12px] text-lp-fg">1</span>
                  {t(`Add it to ${c.name}`, `添加到 ${c.name}`)}
                </p>
                <Steps c={c} />
                <p className="mt-6 mb-3 flex items-center gap-2.5 border-t border-lp-line pt-5 text-[14px] text-lp-muted">
                  <span className="grid size-6 place-items-center rounded-full bg-white/[0.08] font-mono text-[12px] text-lp-fg">2</span>
                  {t("Ask it something", "问它点什么")}
                </p>
                <div className="lp-inset flex items-center justify-between gap-3 px-4 py-3">
                  <span className="min-w-0 text-[14px] text-lp-fg">{t(`What is the cheapest GPU on ${BRAND.name}?`, `${BRAND.name} 上最便宜的 GPU 是哪个？`)}</span>
                  <CopyBtn text={t(`What is the cheapest GPU on ${BRAND.name}?`, `${BRAND.name} 上最便宜的 GPU 是哪个？`)} />
                </div>
              </div>
            </Reveal>
            <Reveal delay={0.32}>
              <Demo key={c.id} first={c.demo} typed={Boolean(c.command) && c.id !== "claude"} gpu={gpu} />
            </Reveal>
          </div>
        </Section>

        {/* 2. Or let the assistant do the setup */}
        <Section className="px-3 py-16 sm:px-8 sm:py-24 lg:px-[34px]">
          <div className="grid items-start gap-10 [&>*]:min-w-0 lg:grid-cols-[1fr_1.15fr] lg:gap-14">
            <Title
              eyebrow={t("Copy a prompt", "复制提示词")}
              a={t("Or let your assistant", "或者让你的助手")}
              b={t("set it up itself", "自己完成设置")}
              sub={t(
                "Paste this into any AI editor. It adds the server in that editor's own settings and shows you the first result, so you know it works.",
                "把这段话粘贴到任何 AI 编辑器里。它会在该编辑器自己的设置中添加服务器，并给你看第一条结果，让你知道它已经能用。",
              )}
            />
            <Reveal delay={0.1}>
              <div className="lp-card lp-glow p-2.5 sm:p-6">
                <div className="lp-inset overflow-hidden">
                  <div className="flex items-center justify-between gap-3 border-b border-lp-line px-3.5 py-2">
                    <span className="font-mono text-[12px] text-lp-dim">{t("Setup prompt", "设置提示词")}</span>
                    <CopyBtn text={prompt} label={t("Copy prompt", "复制提示词")} />
                  </div>
                  <p className="px-4 py-4 text-[14.5px] leading-[1.65] text-lp-fg">{prompt}</p>
                </div>
              </div>
            </Reveal>
          </div>
          <div className="mt-10 grid gap-3 [&>*]:min-w-0 sm:grid-cols-2">
            {ASK.map((a, n) => (
              <Reveal key={a.en} delay={0.05 * n}>
                <div className="lp-card flex h-full items-start gap-3.5 p-4">
                  <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-white/[0.06] text-lp-fg shadow-[inset_0_0_0_1px_rgba(255,255,255,0.06)]">
                    <Icon name={a.icon} className="size-4" />
                  </span>
                  <p className="min-w-0 flex-1 text-[14.5px] leading-[1.5] text-lp-muted">{t(a.en, a.zh)}</p>
                  <CopyBtn text={t(a.en, a.zh)} />
                </div>
              </Reveal>
            ))}
          </div>
        </Section>

        {/* 3. What it is */}
        <Section className="px-3 py-16 sm:px-8 sm:py-24 lg:px-[34px]">
          <Title
            eyebrow={t("What your assistant gets", "你的助手能得到什么")}
            a={t("Five tools,", "五个工具，")}
            b={t("all of them read-only", "全部只读")}
            sub={t(
              "Every call reads the live listings and prices. Nothing here can spend credits, start a machine or touch a wallet.",
              "每次调用都读取实时的列表和价格。这里没有任何工具能花费积分、启动机器或接触钱包。",
            )}
          />
          <div className="mt-10 grid gap-3 [&>*]:min-w-0 sm:grid-cols-2 lg:grid-cols-3">
            {TOOLS.map((x, n) => (
              <Reveal key={x.name} delay={0.05 * n}>
                <div className="lp-card h-full p-5">
                  <span className="grid size-9 place-items-center rounded-lg bg-white/[0.06] text-lp-fg shadow-[inset_0_0_0_1px_rgba(255,255,255,0.06)]">
                    <Icon name={x.icon} />
                  </span>
                  <p className="mt-4 font-mono text-[14px] text-lp-fg">{x.name}</p>
                  <p className="mt-1.5 text-[14.5px] leading-[1.5] text-lp-muted">{t(x.en, x.zh)}</p>
                </div>
              </Reveal>
            ))}
            <Reveal delay={0.25}>
              <div className="lp-card flex h-full flex-col justify-between p-5">
                <div>
                  <span className="grid size-9 place-items-center rounded-lg bg-lp-blue/20 text-lp-sky shadow-[inset_0_0_0_1px_rgba(125,162,255,0.25)]">
                    <Icon name="agent" />
                  </span>
                  <p className="mt-4 text-[15px] text-lp-fg">{t("Want it to rent too?", "想让它也能租用？")}</p>
                  <p className="mt-1.5 text-[14.5px] leading-[1.5] text-lp-muted">
                    {t(
                      "The terminal agent rents, sets up and stops GPUs from your own wallet, and asks before every spend.",
                      "终端智能体可以用你自己的钱包租用、配置和停止 GPU，每次花费前都会先问你。",
                    )}
                  </p>
                </div>
                <div className="mt-4 flex items-center justify-between gap-3 rounded-[10px] bg-black/30 px-3 py-2">
                  <code className="truncate font-mono text-[12.5px] text-lp-fg">npx @useunitary/agent@latest</code>
                  <CopyBtn text="npx @useunitary/agent@latest" />
                </div>
              </div>
            </Reveal>
          </div>

          <div className="mt-12 grid gap-8 [&>*]:min-w-0 lg:grid-cols-2 lg:gap-14">
            <Reveal>
              <h3 className="font-display text-[22px] font-medium tracking-[-0.03em]">{t("The facts", "基本信息")}</h3>
              <dl className="mt-4">
                <Fact k={t("Address", "地址")}>
                  <span className="font-mono text-[13px]">{MCP_URL}</span>
                </Fact>
                <Fact k={t("Transport", "传输方式")}>Streamable HTTP</Fact>
                <Fact k={t("Sign-in", "登录")}>{t("None: no wallet, no API key, no OAuth", "无：不需要钱包、API 密钥或 OAuth")}</Fact>
                <Fact k={t("Price", "价格")}>{t("Free", "免费")}</Fact>
                <Fact k={t("Runs locally as", "本地运行方式")}>
                  <span className="font-mono text-[13px]">npx -y @useunitary/mcp</span>
                </Fact>
                <Fact k={t("Registry name", "注册表名称")}>
                  <span className="font-mono text-[13px]">cloud.unitary/mcp</span>
                </Fact>
                <Fact k={t("Source", "源代码")}>
                  <a href="https://github.com/team-unitary/unitary-mcp" target="_blank" rel="noreferrer" className="underline decoration-white/20 underline-offset-4 transition-colors hover:decoration-white/60">
                    github.com/team-unitary/unitary-mcp
                  </a>
                </Fact>
              </dl>
            </Reveal>
            <Reveal delay={0.1}>
              <h3 className="font-display text-[22px] font-medium tracking-[-0.03em]">{t("Good to know", "需要了解")}</h3>
              <ul className="mt-5 space-y-4">
                {[
                  t("It only reads. Renting, buying credits and stopping a machine are done in the app, the terminal agent or the SDK, always from your own wallet.", "它只读取数据。租用、购买积分和停止机器需要在应用、终端智能体或 SDK 中完成，始终使用你自己的钱包。"),
                  t(`Prices are in Compute Credits (${BRAND.credit}). 1 ${BRAND.credit} is always $0.01, so the assistant can answer in dollars.`, `价格以算力积分（${BRAND.credit}）计。1 ${BRAND.credit} 始终等于 $0.01，所以助手可以直接用美元回答。`),
                  t("There is no session and nothing to keep open: every request stands on its own.", "没有会话，也不需要保持连接：每个请求都是独立的。"),
                  t("There is no account behind it. The server receives only what a tool call carries: a GPU name, a number of minutes, a filter.", "它背后没有账户。服务器只会收到工具调用本身携带的内容：GPU 名称、分钟数、筛选条件。"),
                ].map((line) => (
                  <li key={line} className="flex gap-3 text-[14.5px] leading-[1.55] text-lp-muted">
                    <Icon name="check" className="mt-0.5 size-4 shrink-0 text-lp-ok" />
                    {line}
                  </li>
                ))}
              </ul>
              <div className="mt-8 flex flex-wrap gap-2.5">
                <Btn href={lp("/docs/mcp")}>
                  {t("Full MCP docs", "完整 MCP 文档")} <Arrow />
                </Btn>
                <Btn href={lp("/docs/sdk")} variant="line">
                  {t("SDK", "SDK")}
                </Btn>
              </div>
            </Reveal>
          </div>
        </Section>
      </main>
      <Footer />
    </div>
  );
}
