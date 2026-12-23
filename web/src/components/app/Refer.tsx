"use client";
// Refer: a wallet's own link, and the bonus credits it earns when a wallet that came through it buys credits.
import { useCallback, useEffect, useState } from "react";
import { useLocale, useT } from "@/lib/i18n";
import { BRAND } from "@/lib/site";
import { api, serverText, txUrl, type Session } from "@/lib/unitary";
import { Badge, Btn, Notice, Panel, Skeleton } from "./kit";

type Row = { wallet: string; status: "waiting" | "paying" | "rewarded"; bonusCC: number; at: string; tx: string | null };
type Data = { enabled: boolean; code: string; bonusCC: number; minPurchaseUsd: number; referredBy: string | null; total: number; rewarded: number; earnedCC: number; referrals: Row[] };

const REF_KEY = "unitary.ref";

/** Keep the `?ref=` of the link this visitor arrived on, until they sign in. */
export function rememberReferral() {
  try {
    const ref = new URLSearchParams(window.location.search).get("ref");
    if (ref && /^0x[0-9a-fA-F]{40}$/.test(ref)) window.localStorage.setItem(REF_KEY, ref);
  } catch {
    // Storage can be blocked; the link then simply does not count.
  }
}

/** After sign-in: tell the backend who referred this wallet. It only counts for a wallet that has bought nothing yet. */
export async function sendReferral(address: string) {
  let ref: string | null = null;
  try {
    ref = window.localStorage.getItem(REF_KEY);
  } catch {
    return;
  }
  if (!ref) return;
  try {
    if (ref.toLowerCase() !== address.toLowerCase()) await api("/v1/referrals/accept", { body: { ref } });
    window.localStorage.removeItem(REF_KEY);
  } catch {
    // Kept for the next sign-in.
  }
}

export function ReferTab({ s }: { s: Session }) {
  const t = useT();
  const locale = useLocale();
  const [data, setData] = useState<Data>();
  const [failed, setFailed] = useState<string>();
  const [copied, setCopied] = useState(false);

  const load = useCallback(
    () =>
      api<Data>("/v1/referrals")
        .then((d) => {
          setData(d);
          setFailed(undefined);
        })
        .catch((e: Error) => setFailed(serverText(e.message, locale))),
    [locale],
  );
  useEffect(() => {
    void load();
    const timer = setInterval(load, 30_000);
    return () => clearInterval(timer);
  }, [load]);

  if (failed && !data) return <Panel title={t("Refer and earn", "邀请有奖")}><Notice kind="error">{failed}</Notice></Panel>;
  if (!data) return <Panel title={t("Refer and earn", "邀请有奖")}><Skeleton rows={4} /></Panel>;

  const link = `${window.location.origin}/app?ref=${data.code}`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };
  const share = `https://x.com/intent/post?text=${encodeURIComponent(`Rent GPUs by the minute on ${BRAND.name}.`)}&url=${encodeURIComponent(link)}`;

  return (
    <div className="grid gap-4 lg:grid-cols-2 [&>*]:min-w-0">
      <Panel
        className="lg:col-span-2"
        title={t("Refer and earn", "邀请有奖")}
        sub={t(
          `Share your link. When someone new signs in through it and buys $${data.minPurchaseUsd} or more of credits, you get ${data.bonusCC} ${BRAND.credit}.`,
          `分享你的链接。新用户通过它登录并购买满 $${data.minPurchaseUsd} 积分后，你将获得 ${data.bonusCC} ${BRAND.credit}。`,
        )}
      >
        <div className="flex flex-col gap-2 sm:flex-row">
          <input readOnly value={link} onFocus={(e) => e.target.select()} aria-label={t("Your referral link", "你的邀请链接")} className="h-11 w-full min-w-0 rounded-[12px] bg-white/[0.05] px-4 text-[13.5px] text-fg outline-none max-md:h-12" />
          <div className="flex shrink-0 gap-2">
            <Btn onClick={copy} className="max-sm:flex-1">{copied ? t("Copied", "已复制") : t("Copy link", "复制链接")}</Btn>
            <a href={share} target="_blank" rel="noreferrer" className="grid h-11 place-items-center rounded-[12px] bg-white/[0.06] px-4 text-[14px] text-fg transition hover:bg-white/[0.1] max-md:h-12 max-sm:flex-1">
              {t("Share on X", "分享到 X")}
            </a>
          </div>
        </div>
        <dl className="mt-4 grid grid-cols-3 gap-2.5">
          <Total label={t("Referred", "已邀请")} value={String(data.total)} />
          <Total label={t("Rewarded", "已奖励")} value={String(data.rewarded)} />
          <Total label={t("Earned", "已获得")} value={`${data.earnedCC.toLocaleString()} ${BRAND.credit}`} tone="text-cyan" />
        </dl>
        {!data.enabled && <div className="mt-4"><Notice kind="info">{t("Referral rewards are paused right now.", "邀请奖励目前暂停。")}</Notice></div>}
      </Panel>

      <Panel title={t("Your referrals", "你的邀请")}>
        {data.referrals.length === 0 ? (
          <p className="text-[13.5px] leading-relaxed text-muted">{t("Nobody has signed in through your link yet.", "还没有人通过你的链接登录。")}</p>
        ) : (
          <ul className="space-y-2">
            {data.referrals.map((r) => {
              const url = txUrl(s.cfg, r.tx ?? undefined);
              return (
                <li key={r.wallet + r.at} className="flex items-center justify-between gap-3 rounded-[14px] bg-white/[0.04] px-4 py-3">
                  <div className="min-w-0">
                    <div className="text-[14px] text-fg tabular-nums">{r.wallet}</div>
                    <div className="text-[12px] text-dim">{new Date(r.at).toLocaleDateString()}</div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2.5">
                    {url && (
                      <a href={url} target="_blank" rel="noreferrer" className="text-[12px] text-muted underline decoration-dotted underline-offset-4 hover:text-fg">
                        {t("View", "查看")}
                      </a>
                    )}
                    <Badge tone={r.status === "rewarded" ? "ok" : r.status === "paying" ? "info" : "dim"}>
                      {r.status === "rewarded" ? `+${r.bonusCC} ${BRAND.credit}` : r.status === "paying" ? t("Paying", "发放中") : t("Waiting for a purchase", "等待购买")}
                    </Badge>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Panel>

      <Panel title={t("How it works", "规则说明")}>
        <ul className="space-y-2 text-[13.5px] leading-relaxed text-muted">
          <li>{t("The link counts for a wallet that has never bought credits here, and once per wallet.", "链接仅对从未在此购买过积分的钱包有效，每个钱包只计一次。")}</li>
          <li>{t(`You are rewarded when that wallet has bought $${data.minPurchaseUsd} or more, with USDG, ETH, a stock token or ${"UNTR"}.`, `该钱包使用 USDG、ETH、股票代币或 UNTR 累计购买满 $${data.minPurchaseUsd} 后，你即可获得奖励。`)}</li>
          <li>{t(`The ${data.bonusCC} ${BRAND.credit} arrive as bonus credits: they pay for GPUs and AI models and are used before your own credits. They cannot be sent or cashed out.`, `${data.bonusCC} ${BRAND.credit} 以奖励积分形式到账：可用于 GPU 和 AI 模型，并优先于你自己的积分使用，不能转账或提现。`)}</li>
          <li>{t("There is no limit on how many people you can refer.", "邀请人数不设上限。")}</li>
        </ul>
        {data.referredBy && <p className="mt-3 text-[12px] text-dim">{t(`You were referred by ${data.referredBy.slice(0, 6)}…${data.referredBy.slice(-4)}.`, `你的邀请人：${data.referredBy.slice(0, 6)}…${data.referredBy.slice(-4)}。`)}</p>}
      </Panel>
    </div>
  );
}

function Total({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className="rounded-[14px] bg-white/[0.04] p-3 sm:p-3.5">
      <dt className="text-[12px] text-dim">{label}</dt>
      <dd className={`mt-1 text-[17px] font-medium tracking-[-0.02em] tabular-nums sm:text-[19px] ${tone ?? "text-fg"}`}>{value}</dd>
    </div>
  );
}
