"use client";

import { AnimatePresence, motion } from "motion/react";
import clsx from "clsx";
import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import type { Address } from "viem";
import { useLocale, useT } from "@/lib/i18n";
import type { Translate } from "@/lib/locale";
import { BRAND } from "@/lib/site";
import { ABI, api, ensureAllowance, friendlyError, txUrl, type Session } from "@/lib/unitary";
import { Badge, Btn, Field, Notice, Panel, Skeleton, inputCls } from "./kit";
import { TokenLogo } from "./TokenLogo";

type Asset = { symbol: string; name: string; address: Address; decimals: number; kind: "usdg" | "eth" | "stock" | "untr"; balance: string };
type Quote = {
  asset: { symbol: string; name: string };
  amountIn: string;
  usdValue: string;
  pricePerToken: string;
  marketPrice: string;
  priceImpactPct: string;
  credits: string;
  minCredits: string;
  slippagePct: string;
  expiresAt: number;
  /** UNTR only: compute-only bonus credits on top, and the UNTR that is burned. */
  bonusCredits?: string;
  bonusPct?: string;
  burned?: string;
  spend: Array<{ label: string; hours: number }>;
  tx: { to: Address; abi: "PaymentRouter" | "CreditVault" | "UntrVault"; functionName: string; args: string[]; value: string; approve?: { token: Address; spender: Address; amount: string } };
};

export const TX_ABI = {
  PaymentRouter: [
    {
      type: "function",
      name: "buyWithToken",
      stateMutability: "nonpayable",
      inputs: [
        { type: "address" }, { type: "uint256" }, { type: "uint256" }, { type: "address" }, { type: "bytes" }, { type: "address" }, { type: "uint256" },
      ],
      outputs: [{ type: "uint256" }],
    },
    {
      type: "function",
      name: "buyWithETH",
      stateMutability: "payable",
      inputs: [{ type: "uint256" }, { type: "address" }, { type: "bytes" }, { type: "address" }, { type: "uint256" }],
      outputs: [{ type: "uint256" }],
    },
  ],
  CreditVault: ABI.vault,
  UntrVault: [
    {
      type: "function",
      name: "deposit",
      stateMutability: "nonpayable",
      inputs: [{ type: "uint256" }, { type: "uint256" }, { type: "uint256" }, { type: "bytes32" }, { type: "bytes" }],
      outputs: [{ type: "uint256" }],
    },
  ],
} as const;

const usd = (v: string | number, max = 2) => `$${Number(v).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: max })}`;
const num = (v: string | number, max = 2) => Number(v).toLocaleString(undefined, { maximumFractionDigits: max });
/** A token price in USD. Small-priced tokens (UNTR) need more than four decimals to show anything but $0.00. */
const price = (v: string) => (Number(v) > 0 && Number(v) < 0.01 ? `$${Number(v).toLocaleString(undefined, { maximumSignificantDigits: 4, maximumFractionDigits: 12 })}` : usd(v, 4));
const hoursLabel = (h: number, t: Translate) => (h >= 48 ? t(`${num(h / 24, 1)} days`, `${num(h / 24, 1)} 天`) : t(`${num(h, 1)} h`, `${num(h, 1)} 小时`));
/** Token names come from the backend in English. Company and product names stay; only Ether has a Chinese name. */
const ASSET_NAME_ZH: Record<string, string> = { ETH: "以太币" };

export function Deposit({ s, onDone, faucet }: { s: Session; onDone: () => Promise<void>; faucet: boolean }) {
  const [assets, setAssets] = useState<Asset[]>();
  const [sel, setSel] = useState<Asset>();
  const [amount, setAmount] = useState("");
  const [quote, setQuote] = useState<Quote>();
  const [reviewing, setReviewing] = useState(false);
  const [busy, setBusy] = useState<string>();
  const [err, setErr] = useState<string>();
  const [done, setDone] = useState<{ credits: string; bonus?: string; hash: string }>();
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  const t = useT();
  const locale = useLocale();

  const loadAssets = useCallback(async () => {
    const a = await api<Asset[]>(`/v1/payments/assets?wallet=${s.address}`);
    setAssets(a);
    setSel((cur) => (cur ? a.find((x) => x.symbol === cur.symbol) : a.find((x) => x.kind === "stock" && Number(x.balance) > 0) ?? a[0]));
  }, [s.address]);
  useEffect(() => {
    const timer = setTimeout(() => void loadAssets().catch(() => setAssets([])), 0);
    return () => clearTimeout(timer);
  }, [loadAssets]);

  useEffect(() => {
    if (!quote) return;
    const timer = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(timer);
  }, [quote]);
  const secondsLeft = quote ? Math.max(0, quote.expiresAt - now) : 0;

  const review = async () => {
    if (!sel) return;
    setErr(undefined);
    setDone(undefined);
    if (!amount || Number(amount) <= 0) return setErr(t("Enter an amount.", "请输入数量。"));
    if (Number(amount) > Number(sel.balance)) return setErr(t(`You only have ${num(sel.balance, 6)} ${sel.symbol}.`, `你只有 ${num(sel.balance, 6)} ${sel.symbol}。`));
    setBusy("review");
    try {
      const q = await api<Quote>("/v1/payments/quote", { body: { token: sel.symbol, amount, recipient: s.address } });
      setQuote(q);
      setNow(Math.floor(Date.now() / 1000));
      setReviewing(true);
    } catch (e) {
      setErr(friendlyError(e, locale));
    } finally {
      setBusy(undefined);
    }
  };

  const confirm = async () => {
    if (!quote) return;
    setErr(undefined);
    setBusy("confirm");
    try {
      const tx = quote.tx;
      if (tx.approve) await ensureAllowance(s, tx.approve.token, tx.approve.spender, BigInt(tx.approve.amount));
      const args = tx.args.map((a) => (/^\d+$/.test(a) ? BigInt(a) : a));
      const hash = await s.wallet.writeContract({
        address: tx.to,
        abi: TX_ABI[tx.abi] as never,
        functionName: tx.functionName as never,
        args: args as never,
        value: BigInt(tx.value),
        account: s.address,
        chain: s.chain,
      });
      const r = await s.pub.waitForTransactionReceipt({ hash });
      if (r.status !== "success") {
        throw new Error(
          tx.abi === "UntrVault"
            ? t("The deposit did not go through, so nothing was burned. Review again.", "充值未成功，没有销毁任何代币。请重新查看报价。")
            : t("The price moved past your guaranteed minimum, so nothing was charged. Review again.", "价格变动超出了最低保证，未扣款。请重新查看报价。"),
        );
      }
      setDone({ credits: quote.credits, bonus: quote.bonusCredits, hash });
      setReviewing(false);
      setQuote(undefined);
      setAmount("");
      await Promise.all([onDone(), loadAssets()]);
    } catch (e) {
      setErr(friendlyError(e, locale));
    } finally {
      setBusy(undefined);
    }
  };

  const claimFaucet = async () => {
    setBusy("faucet");
    setErr(undefined);
    try {
      await api("/v1/faucet", { body: {} });
      await loadAssets();
    } catch (e) {
      setErr(friendlyError(e, locale));
    } finally {
      setBusy(undefined);
    }
  };

  return (
    <Panel
      title={t("Deposit", "充值")}
      sub={t(
        `Pay with USDG, ETH${assets?.some((a) => a.kind === "untr") ? ", UNTR" : ""} or stock tokens. You see the exact credits before you sign, and they land in the same transaction. 1 ${BRAND.credit} = $0.01.`,
        `可用 USDG、ETH${assets?.some((a) => a.kind === "untr") ? "、UNTR" : ""} 或股票代币支付。签名前就能看到确切的积分数量，积分在同一笔交易中到账。1 ${BRAND.credit} = $0.01。`,
      )}
      right={
        faucet ? (
          <Btn variant="glass" onClick={claimFaucet} busy={busy === "faucet"} className="h-9 px-4 text-[13px]">
            {t("Get test tokens", "领取测试代币")}
          </Btn>
        ) : undefined
      }
    >
      {!assets ? (
        <Skeleton rows={3} label={t("Loading your tokens", "正在加载你的代币")} />
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
            {assets.map((a) => (
              <button
                key={a.symbol}
                onClick={() => {
                  setSel(a);
                  setQuote(undefined);
                }}
                className={clsx(
                  "rounded-[14px] border px-2 py-2.5 text-left transition",
                  sel?.symbol === a.symbol ? "border-cyan/50 bg-lp-blue/[0.14]" : "border-transparent bg-white/[0.04] hover:bg-white/[0.07]",
                )}
              >
                <div className="flex items-center gap-1.5">
                  <TokenLogo symbol={a.symbol} size={20} />
                  <span className="truncate text-[14px] font-medium">{a.symbol}</span>
                </div>
                <div className="mt-1 truncate text-[11px] text-dim">{Number(a.balance) > 0 ? num(a.balance, 4) : t(a.name, ASSET_NAME_ZH[a.symbol] ?? a.name)}</div>
              </button>
            ))}
          </div>

          {sel && (
            <Field label={t(`Amount of ${sel.symbol}`, `${sel.symbol} 数量`)} hint={t(`Balance: ${num(sel.balance, 6)} ${sel.symbol}`, `余额：${num(sel.balance, 6)} ${sel.symbol}`)}>
              <div className="relative">
                <input
                  className={clsx(inputCls, "pr-16")}
                  inputMode="decimal"
                  placeholder="0.0"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value.replace(",", ".").trim())}
                  onKeyDown={(e) => e.key === "Enter" && void review()}
                />
                <button
                  className="absolute top-1/2 right-3 -translate-y-1/2 rounded-md px-2 py-1 text-[12px] font-medium text-cyan"
                  onClick={() => {
                    // Keep a little ETH for gas.
                    const max = sel.kind === "eth" ? Math.max(0, Number(sel.balance) - 0.002) : Number(sel.balance);
                    setAmount(String(Math.floor(max * 1e6) / 1e6));
                  }}
                >
                  {t("MAX", "最大")}
                </button>
              </div>
            </Field>
          )}

          <Btn onClick={review} busy={busy === "review"} disabled={!sel} className="w-full">
            {t("Review", "查看报价")}
          </Btn>
          {err && !reviewing && <Notice kind="error">{err}</Notice>}
          {done && (
            <Notice kind="ok">
              {t(
                `${num(done.credits)} ${BRAND.credit} added to your wallet${done.bonus && Number(done.bonus) > 0 ? `, plus ${num(done.bonus)} bonus credits` : ""}.`,
                `${num(done.credits)} ${BRAND.credit} 已到账${done.bonus && Number(done.bonus) > 0 ? `，另有 ${num(done.bonus)} 奖励积分` : ""}。`,
              )}{" "}
              {txUrl(s.cfg, done.hash) && (
                <a className="underline underline-offset-4" href={txUrl(s.cfg, done.hash)} target="_blank" rel="noreferrer">
                  {t("View transaction", "查看交易")}
                </a>
              )}
            </Notice>
          )}
        </div>
      )}

      {typeof document !== "undefined" &&
        createPortal(
      <AnimatePresence>
          {reviewing && quote && (
            <motion.div
              className="fixed inset-0 z-50 grid place-items-end bg-black/60 p-3 pb-[max(12px,env(safe-area-inset-bottom))] backdrop-blur-sm sm:place-items-center"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => busy !== "confirm" && setReviewing(false)}
            >
              <motion.div
                role="dialog"
                aria-modal="true"
                aria-label={t("Review deposit", "查看充值报价")}
                data-lenis-prevent
                className="app-theme glass-strong no-scrollbar max-h-[calc(100dvh-24px-env(safe-area-inset-bottom))] w-full max-w-md overflow-y-auto overscroll-contain rounded-[28px] p-6"
                initial={{ y: 40, opacity: 0, scale: 0.98 }}
                animate={{ y: 0, opacity: 1, scale: 1 }}
                exit={{ y: 30, opacity: 0 }}
                transition={{ type: "spring", stiffness: 380, damping: 32 }}
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-center justify-between">
                  <h3 className="font-display text-[19px] font-medium tracking-[-0.03em]">{t("Review deposit", "查看充值报价")}</h3>
                  <Badge tone={secondsLeft > 15 ? "info" : "warn"}>{secondsLeft > 0 ? t(`Price held ${secondsLeft}s`, `价格锁定 ${secondsLeft} 秒`) : t("Quote expired", "报价已过期")}</Badge>
                </div>
  
                <div className="mt-5 text-center">
                  <div className="flex items-center justify-center gap-2 text-[13px] text-muted">
                    <TokenLogo symbol={quote.asset.symbol} size={20} />
                    {t(`You pay ${num(quote.amountIn, 6)} ${quote.asset.symbol}`, `你支付 ${num(quote.amountIn, 6)} ${quote.asset.symbol}`)}
                  </div>
                  <div className="mt-2 font-display text-[44px] leading-none font-medium tracking-[-0.05em] text-fg tabular-nums">{num(quote.credits)}</div>
                  <div className="mt-1 text-[13px] text-muted">
                    {t(`${BRAND.credit} · worth ${usd(quote.usdValue)}`, `${BRAND.credit} · 价值 ${usd(quote.usdValue)}`)}
                  </div>
                </div>
  
                <dl className="mt-5 space-y-2 rounded-[14px] bg-white/[0.03] p-4 text-[13.5px]">
                  {quote.asset.symbol !== "USDG" && (
                    <>
                      <Line k={`1 ${quote.asset.symbol}`} v={price(quote.pricePerToken)} />
                      <Line k={quote.burned ? t("Below market price", "低于市场价") : t("Price impact", "价格影响")} v={`${quote.priceImpactPct}%`} />
                    </>
                  )}
                  {quote.burned ? (
                    <>
                      <Line k={t(`Bonus (+${quote.bonusPct}%, compute only)`, `奖励（+${quote.bonusPct}%，仅限算力）`)} v={`${num(quote.bonusCredits ?? "0")} ${BRAND.credit}`} />
                      <Line k={t("You receive, exactly", "你将确切收到")} v={`${num(Number(quote.credits) + Number(quote.bonusCredits ?? 0))} ${BRAND.credit}`} />
                      <Line k={t("Burned", "销毁")} v={`${num(quote.burned, 6)} ${quote.asset.symbol}`} />
                    </>
                  ) : (
                    <Line k={t("Guaranteed minimum", "最低保证")} v={`${num(quote.minCredits)} ${BRAND.credit}`} />
                  )}
                  <Line k={t("Fees", "手续费")} v={quote.asset.symbol === "USDG" || quote.burned ? t("None", "无") : t("Uniswap pool fee only", "仅 Uniswap 池手续费")} />
                </dl>
  
                {quote.spend.length > 0 && (
                  <div className="mt-4">
                    <div className="mb-2 text-[13px] text-muted">{t("What this buys", "这些积分能用多久")}</div>
                    <ul className="grid grid-cols-2 gap-2">
                      {quote.spend.map((x) => (
                        <li key={x.label} className="rounded-[14px] border border-line px-3 py-2.5">
                          <div className="truncate text-[12px] text-muted">{x.label}</div>
                          <div className="text-[15px] font-medium tabular-nums">{hoursLabel(x.hours, t)}</div>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
  
                <p className="mt-4 text-[12px] leading-relaxed text-dim">
                  {quote.burned
                    ? t(
                        <>
                          Your {quote.asset.symbol} is burned straight from your wallet, which lowers its total supply for good, and the credits are minted in the same
                          transaction. The number above is exact. Bonus credits can only be spent on compute and are used first. If the quote expires, nothing happens and
                          you keep your tokens.
                        </>,
                        <>
                          你的 {quote.asset.symbol} 会直接从钱包中销毁，总供应量随之永久减少，积分在同一笔交易中铸造。上面的数字就是确切到账的数量。奖励积分只能用于算力，并会优先使用。如果报价过期，交易不会执行，代币仍在你手中。
                        </>,
                      )
                    : quote.asset.symbol === "USDG"
                      ? t(
                          <>Your USDG goes to the vault and credits are minted at the fixed price in one transaction. No swap, no slippage.</>,
                          <>你的 USDG 会转入金库，积分按固定价格在同一笔交易中铸造。无需兑换，没有滑点。</>,
                        )
                      : t(
                          <>
                            Your {quote.asset.symbol} is swapped to USDG on Uniswap and credits are minted in one transaction. If the price drops more than {quote.slippagePct}% before it
                            confirms, it cancels and you keep your tokens.
                          </>,
                          <>
                            你的 {quote.asset.symbol} 会在 Uniswap 上兑换成 USDG，并在同一笔交易中铸造积分。如果交易确认前价格下跌超过 {quote.slippagePct}%，交易会自动取消，代币仍在你手中。
                          </>,
                        )}
                </p>
  
                {err && (
                  <div className="mt-3">
                    <Notice kind="error">{err}</Notice>
                  </div>
                )}
  
                <div className="mt-5 grid grid-cols-2 gap-2">
                  <Btn variant="glass" onClick={() => setReviewing(false)} disabled={busy === "confirm"}>
                    {t("Cancel", "取消")}
                  </Btn>
                  {secondsLeft > 0 ? (
                    <Btn onClick={confirm} busy={busy === "confirm"}>
                      {quote.burned ? t("Approve & burn", "授权并销毁") : quote.tx.approve ? t("Approve & deposit", "授权并充值") : t("Deposit", "充值")}
                    </Btn>
                  ) : (
                    <Btn onClick={review} busy={busy === "review"}>
                      {t("Refresh price", "刷新价格")}
                    </Btn>
                  )}
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>,
          document.body,
        )}
    </Panel>
  );
}

function Line({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-muted">{k}</dt>
      <dd className="tabular-nums">{v}</dd>
    </div>
  );
}
