"use client";
// API keys dashboard: create, name and delete Unitary API keys (uni_...), and see what each one used.
import clsx from "clsx";
import { useCallback, useEffect, useState } from "react";
import { useLocale, useT } from "@/lib/i18n";
import { BRAND } from "@/lib/site";
import { API_URL, api } from "@/lib/unitary";
import { Btn, Notice, Panel, Skeleton, Stat, inputCls, useAction } from "./kit";

type Key = { id: string; name: string | null; prefix: string; last4: string; createdAt: string; lastUsedAt: string | null; requests30d: number; spent30d: string };
type Data = { enabled: boolean; prefix: string; maxKeys: number; budgetLeft: string; totals: { keys: number; requests30d: number; spent30d: string }; keys: Key[] };
type Lang = "curl" | "python" | "node";

const BASE = `${API_URL}/v1/ai`;
const MODEL = "anthropic/claude-sonnet-5.5";

function snippet(lang: Lang, key: string): string {
  if (lang === "python")
    return `from openai import OpenAI

client = OpenAI(base_url="${BASE}", api_key="${key}")
reply = client.chat.completions.create(
    model="${MODEL}",
    messages=[{"role": "user", "content": "Hello"}],
)
print(reply.choices[0].message.content)`;
  if (lang === "node")
    return `import OpenAI from "openai";

const client = new OpenAI({ baseURL: "${BASE}", apiKey: "${key}" });
const reply = await client.chat.completions.create({
  model: "${MODEL}",
  messages: [{ role: "user", content: "Hello" }],
});
console.log(reply.choices[0].message.content);`;
  return `curl ${BASE}/chat/completions \\
  -H "Authorization: Bearer ${key}" \\
  -H "Content-Type: application/json" \\
  -d '{"model":"${MODEL}","messages":[{"role":"user","content":"Hello"}]}'`;
}

function CopyBtn({ text, className }: { text: string; className?: string }) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  return (
    <button
      className={clsx("shrink-0 text-[12px] underline underline-offset-4", className)}
      onClick={() => {
        void navigator.clipboard.writeText(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 1200);
      }}
    >
      {copied ? t("Copied", "已复制") : t("Copy", "复制")}
    </button>
  );
}

export function ApiKeysDashboard({ onOpenAi }: { onOpenAi?: () => void }) {
  const t = useT();
  const locale = useLocale();
  const [data, setData] = useState<Data>();
  const [failed, setFailed] = useState(false);
  const [name, setName] = useState("");
  const [fresh, setFresh] = useState<{ key: string; name: string | null }>();
  const [lang, setLang] = useState<Lang>("curl");
  const [confirm, setConfirm] = useState<string>();
  const a = useAction();

  const load = useCallback(
    () =>
      api<Data>("/v1/api-keys")
        .then((d) => {
          setData(d);
          setFailed(false);
        })
        .catch(() => setFailed(true)),
    [],
  );
  useEffect(() => void load(), [load]);

  const create = () =>
    a.run("create", async () => {
      const r = await api<{ key: string; name: string | null }>("/v1/api-keys", { body: { name: name.trim() || undefined } });
      setFresh({ key: r.key, name: r.name });
      setName("");
      await load();
    });
  const remove = (id: string) =>
    a.run(`del${id}`, async () => {
      await api(`/v1/api-keys/${id}`, { method: "DELETE" });
      setConfirm(undefined);
      await load();
      return t("Key deleted. Programs using it stop working now.", "密钥已删除。使用它的程序将立即失效。");
    });

  const when = (iso: string | null, time = false) =>
    iso ? new Date(iso).toLocaleString(locale === "zh" ? "zh-CN" : undefined, time ? { dateStyle: "medium", timeStyle: "short" } : { dateStyle: "medium" }) : t("Never", "从未");
  const prefix = data?.prefix ?? "uni";
  const full = !!data && data.keys.length >= data.maxKeys;
  const noBudget = !!data && Number(data.budgetLeft) <= 0;

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-3">
        <Stat label={t("Active keys", "有效密钥")} value={data ? String(data.totals.keys) : "–"} unit={data ? `/ ${data.maxKeys}` : undefined} />
        <Stat label={t("Requests, last 30 days", "近 30 天请求数")} value={data ? data.totals.requests30d.toLocaleString() : "–"} accent="cyan" />
        <Stat
          label={t("Used, last 30 days", "近 30 天用量")}
          value={data ? Number(data.totals.spent30d).toLocaleString(undefined, { maximumFractionDigits: 2 }) : "–"}
          unit={BRAND.credit}
          sub={
            data
              ? t(
                  `${Number(data.budgetLeft).toLocaleString(undefined, { maximumFractionDigits: 2 })} ${BRAND.credit} left in your AI budget`,
                  `AI 预算还剩 ${Number(data.budgetLeft).toLocaleString(undefined, { maximumFractionDigits: 2 })} ${BRAND.credit}`,
                )
              : undefined
          }
        />
      </div>

      {data && !data.enabled && (
        <Notice kind="info">{t("AI models are not switched on for this network yet. You can create keys now; they start working when AI models open.", "此网络尚未开放 AI 模型。你现在可以创建密钥，AI 模型开放后即可使用。")}</Notice>
      )}
      {data?.enabled && noBudget && (
        <Notice kind="info">
          {t("A key spends from your AI budget, and you have none locked. ", "密钥从你的 AI 预算中扣费，而你目前没有锁定预算。")}
          {onOpenAi && (
            <button className="underline underline-offset-4" onClick={onOpenAi}>
              {t("Lock credits in AI models", "前往 AI 模型锁定积分")}
            </button>
          )}
        </Notice>
      )}

      <div className="grid gap-4 lg:grid-cols-2 [&>*]:min-w-0">
        <Panel
          title={t(`${BRAND.name} API keys`, `${BRAND.name} API 密钥`)}
          sub={t(
            `Keys start with ${prefix}_ and let your code and tools call the AI models. They spend from your AI budget and cannot move your funds.`,
            `密钥以 ${prefix}_ 开头，供你的代码和工具调用 AI 模型。它们只从你的 AI 预算扣费，无法转移你的资金。`,
          )}
        >
          <div className="space-y-4">
            <div className="flex gap-2 max-sm:flex-col">
              <input
                className={inputCls}
                placeholder={t("Name, e.g. my-bot (optional)", "名称，例如 my-bot（可选）")}
                maxLength={60}
                value={name}
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && !full && !a.busy && void create()}
              />
              <Btn onClick={create} busy={a.busy === "create"} disabled={full || !!a.busy} className="shrink-0">
                {t("Create key", "创建密钥")}
              </Btn>
            </div>
            {full && <p className="text-[12.5px] text-muted">{t(`You have ${data!.maxKeys} keys, the most a wallet can have. Delete one to create another.`, `你已有 ${data!.maxKeys} 个密钥，已达上限。删除一个后才能再创建。`)}</p>}

            {fresh && (
              <Notice kind="ok">
                <div className="text-[12.5px] opacity-80">{t(`Your new key${fresh.name ? ` "${fresh.name}"` : ""}. Copy it now: it is not shown again.`, `你的新密钥${fresh.name ? `“${fresh.name}”` : ""}。请立即复制，之后不会再显示。`)}</div>
                <div className="mt-2 flex items-center justify-between gap-3">
                  <code className="min-w-0 truncate font-mono text-[12.5px]">{fresh.key}</code>
                  <CopyBtn text={fresh.key} />
                </div>
              </Notice>
            )}
            {a.msg && <Notice kind={a.msg.kind}>{a.msg.text}</Notice>}

            {!data ? (
              failed ? (
                <p className="text-[14px] text-muted">{t("Could not load your keys. Reload the page to try again.", "无法加载你的密钥。请刷新页面重试。")}</p>
              ) : (
                <Skeleton rows={3} label={t("Loading", "加载中")} />
              )
            ) : data.keys.length === 0 ? (
              <p className="text-[14px] text-muted">{t("No keys yet. Create one to use the AI models from your own code.", "还没有密钥。创建一个，即可在自己的代码中使用 AI 模型。")}</p>
            ) : (
              <ul className="divide-y divide-line">
                {data.keys.map((k) => (
                  <li key={k.id} className="py-3">
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="truncate text-[14px]">{k.name ?? t("Unnamed key", "未命名密钥")}</div>
                        <div className="font-mono text-[12.5px] text-muted">
                          {k.prefix}_…{k.last4}
                        </div>
                      </div>
                      {confirm === k.id ? (
                        <span className="flex shrink-0 items-center gap-3 text-[13px]">
                          <button className="text-red-300" onClick={() => remove(k.id)} disabled={!!a.busy}>
                            {t("Delete it", "确认删除")}
                          </button>
                          <button className="text-muted" onClick={() => setConfirm(undefined)}>
                            {t("Keep", "保留")}
                          </button>
                        </span>
                      ) : (
                        <button className="shrink-0 text-[13px] text-muted hover:text-red-300" onClick={() => setConfirm(k.id)}>
                          {t("Delete", "删除")}
                        </button>
                      )}
                    </div>
                    <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-0.5 text-[12px] text-dim">
                      <span>{t(`Created ${when(k.createdAt)}`, `创建于 ${when(k.createdAt)}`)}</span>
                      <span>{t(`Last used: ${when(k.lastUsedAt, true)}`, `上次使用：${when(k.lastUsedAt, true)}`)}</span>
                      <span>
                        {t(
                          `30 days: ${k.requests30d.toLocaleString()} requests, ${Number(k.spent30d).toLocaleString(undefined, { maximumFractionDigits: 2 })} ${BRAND.credit}`,
                          `近 30 天：${k.requests30d.toLocaleString()} 次请求，${Number(k.spent30d).toLocaleString(undefined, { maximumFractionDigits: 2 })} ${BRAND.credit}`,
                        )}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Panel>

        <Panel title={t("Use your key", "使用你的密钥")} sub={t("Works with any OpenAI-compatible client: set the base URL and your key.", "适用于任何兼容 OpenAI 的客户端：设置基础 URL 和你的密钥即可。")}>
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-3 text-[12.5px] text-muted">
              <span className="min-w-0 truncate">
                {t("Base URL", "基础 URL")} <code className="font-mono text-fg">{BASE}</code>
              </span>
              <CopyBtn text={BASE} />
            </div>
            <div className="flex items-center justify-between gap-3">
              <div className="flex gap-1.5">
                {(["curl", "python", "node"] as const).map((l) => (
                  <button
                    key={l}
                    onClick={() => setLang(l)}
                    className={clsx("rounded-full px-3 py-1 text-[12.5px] transition", lang === l ? "bg-white/[0.1] text-fg" : "text-muted hover:text-fg")}
                  >
                    {l === "curl" ? "curl" : l === "python" ? "Python" : "Node.js"}
                  </button>
                ))}
              </div>
              <CopyBtn text={snippet(lang, fresh?.key ?? `${prefix}_...`)} className="text-muted" />
            </div>
            <pre className="overflow-x-auto rounded-[14px] bg-black/30 p-4 font-mono text-[12px] leading-relaxed text-fg">{snippet(lang, fresh?.key ?? `${prefix}_...`)}</pre>
            <ul className="space-y-1 text-[12.5px] leading-snug text-muted">
              <li>{t("Keep keys out of web pages and public repos. Anyone holding one can spend your AI budget.", "不要把密钥放进网页或公开仓库。任何拿到密钥的人都能花掉你的 AI 预算。")}</li>
              <li>{t("If a key leaks, delete it here. It stops working at once.", "如果密钥泄露，请在这里删除，它会立即失效。")}</li>
            </ul>
          </div>
        </Panel>
      </div>
    </div>
  );
}
