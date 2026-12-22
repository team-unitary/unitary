"use client";
// Pay later: stake UNTR as collateral, borrow compute credits against it, pay back in USDG or UNTR.
import clsx from "clsx";
import { useCallback, useEffect, useState } from "react";
import { formatUnits, parseAbi, parseUnits, type Address } from "viem";
import { useLocale, useT } from "@/lib/i18n";
import { BRAND, TOKEN } from "@/lib/site";
import { ABI, api, ensureAllowance, send, serverText, type Session } from "@/lib/unitary";
import { Badge, Btn, Notice, Panel, Skeleton, inputCls, useAction } from "./kit";

const PL_ABI = parseAbi([
  "function stake(uint256 amount)",
  "function unstake(uint256 amount)",
  "function borrow(uint256 principal, uint256 fee, uint256 minStake, uint64 dueAt, uint256 deadline, bytes signature)",
  "function repay(address user)",
  "function repayWithUntr(uint256 untrAmount, bool fromStake, uint256 deadline, bytes signature)",
]);

type Loan = { principalUsd: string; feeUsd: string; owedUsd: string; owedUsdgWei: string; credits: string; borrowedAt: number; dueAt: number; seizableAt: number; overdue: boolean };
type State = {
  enabled: boolean;
  contract: Address;
  untr: Address;
  stakedUntr: string;
  stakeValueUsd: string;
  lineUsd: string;
  availableUsd: string;
  availableCredits: string;
  blocked: boolean;
  priceNote?: string;
  loan: Loan | null;
  rules: { ltvBps: number; feeBpsPer30Days: number; lateBps: number; graceDays: number; minUsd: string; maxUsd: string; maxDays: number };
};
type Terms = { credits: string; principalUsd: string; feeUsd: string; owedUsd: string; dueAt: number; args: [string, string, string, string, string, `0x${string}`] };
type RepayTerms = { owedUsd: string; untr: string; untrWei: string; args: [string, boolean, string, `0x${string}`] };

const money = (v: number | string) => `$${Number(v).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const whole = (v: number | string) => Number(v).toLocaleString(undefined, { maximumFractionDigits: 0 });
const DAYS = [3, 7, 14, 30];

export function PayLaterTab({ s, onChange, onRent }: { s: Session; onChange: () => void; onRent: () => void }) {
  const t = useT();
  const locale = useLocale();
  const a = useAction();
  const [data, setData] = useState<State>();
  const [failed, setFailed] = useState<string>();
  const [wallet, setWallet] = useState<bigint>();
  const [stakeAmt, setStakeAmt] = useState("");
  const [credits, setCredits] = useState("");
  const [days, setDays] = useState(7);
  const sym = TOKEN.symbol;

  const load = useCallback(
    () =>
      api<State>("/v1/paylater")
        .then(async (d) => {
          setData(d);
          setFailed(undefined);
          setWallet((await s.pub.readContract({ address: d.untr, abi: ABI.erc20, functionName: "balanceOf", args: [s.address] })) as bigint);
        })
        .catch((e: Error) => setFailed(serverText(e.message, locale))),
    [s, locale],
  );
  useEffect(() => {
    void load();
    // The stake's value follows the UNTR price, so keep the line fresh while the tab is open.
    const timer = setInterval(load, 30_000);
    return () => clearInterval(timer);
  }, [load]);
  const done = async () => {
    await load();
    onChange();
  };

  if (failed && !data) return <Panel title={t("Pay later", "先用后付")}><Notice kind="error">{failed}</Notice></Panel>;
  if (!data) return <Panel title={t("Pay later", "先用后付")}><Skeleton rows={4} /></Panel>;

  const { rules, loan } = data;
  const staked = Number(data.stakedUntr);
  const maxCredits = Number(data.availableCredits);
  const days_ = DAYS.filter((d) => d <= rules.maxDays);
  const want = Math.floor(Number(credits || "0"));
  const feeUsd = (want / 100) * (rules.feeBpsPer30Days / 10_000) * (days / 30);
  const ltvPct = rules.ltvBps / 100;

  const stake = () =>
    a.run("stake", async () => {
      const amount = parseUnits(stakeAmt || "0", 18);
      if (amount <= 0n) throw new Error(t(`Enter how much ${sym} to stake.`, `请输入要质押的 ${sym} 数量。`));
      if (wallet !== undefined && amount > wallet) throw new Error(t(`You only have ${whole(formatUnits(wallet, 18))} ${sym} in this wallet.`, `此钱包只有 ${whole(formatUnits(wallet, 18))} ${sym}。`));
      await ensureAllowance(s, data.untr, data.contract, amount);
      await send(s, data.contract, PL_ABI, "stake", [amount]);
      setStakeAmt("");
      await done();
      return t(`Staked. Your credit line is updated.`, `质押成功，额度已更新。`);
    });
  const unstake = () =>
    a.run("unstake", async () => {
      await send(s, data.contract, PL_ABI, "unstake", [parseUnits(data.stakedUntr, 18)]);
      await done();
      return t(`Your ${sym} is back in your wallet.`, `你的 ${sym} 已退回钱包。`);
    });
  const borrow = () =>
    a.run("borrow", async () => {
      if (want <= 0) throw new Error(t("Enter how many credits to borrow.", "请输入要借用的积分数量。"));
      const q = await api<Terms>("/v1/paylater/borrow-quote", { body: { credits: want, days } });
      await send(s, data.contract, PL_ABI, "borrow", [BigInt(q.args[0]), BigInt(q.args[1]), BigInt(q.args[2]), BigInt(q.args[3]), BigInt(q.args[4]), q.args[5]]);
      setCredits("");
      await done();
      return t(`${whole(q.credits)} credits added. Pay ${money(q.owedUsd)} by ${new Date(q.dueAt * 1000).toLocaleDateString()}.`, `已到账 ${whole(q.credits)} 积分。请在 ${new Date(q.dueAt * 1000).toLocaleDateString()} 前偿还 ${money(q.owedUsd)}。`);
    });
  const repayUsdg = () =>
    a.run("repay-usdg", async () => {
      if (!loan) return;
      await ensureAllowance(s, s.cfg.contracts.USDG, data.contract, BigInt(loan.owedUsdgWei));
      await send(s, data.contract, PL_ABI, "repay", [s.address]);
      await done();
      return t("Loan paid. Your stake is free again.", "贷款已还清，质押已解锁。");
    });
  const repayUntr = (fromStake: boolean) =>
    a.run(fromStake ? "repay-stake" : "repay-untr", async () => {
      const q = await api<RepayTerms>("/v1/paylater/repay-untr-quote", { body: { fromStake } });
      if (!fromStake) {
        if (wallet !== undefined && BigInt(q.untrWei) > wallet) throw new Error(t(`This needs ${whole(q.untr)} ${sym} in your wallet. Pay from your stake or in USDG.`, `需要钱包中有 ${whole(q.untr)} ${sym}。可改用质押或 USDG 偿还。`));
        await ensureAllowance(s, data.untr, data.contract, BigInt(q.untrWei));
      }
      await send(s, data.contract, PL_ABI, "repayWithUntr", [BigInt(q.args[0]), q.args[1], BigInt(q.args[2]), q.args[3]]);
      await done();
      return t(`Loan paid with ${whole(q.untr)} ${sym}.`, `已用 ${whole(q.untr)} ${sym} 还清贷款。`);
    });

  return (
    <div className="grid gap-4 lg:grid-cols-2 [&>*]:min-w-0">
      <Panel
        className="lg:col-span-2"
        title={t("Rent now, pay later", "先用后付")}
        sub={t(
          `Stake ${sym} as collateral and borrow compute credits against it. Use them on any GPU or AI model, then pay back in USDG or ${sym}. Your ${sym} stays yours.`,
          `质押 ${sym} 作为抵押，借出算力积分，用于任意 GPU 或 AI 模型，之后用 USDG 或 ${sym} 偿还。你的 ${sym} 始终归你所有。`,
        )}
      >
        <dl className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <Total label={t("Staked", "已质押")} value={`${whole(staked)} ${sym}`} sub={`≈ ${money(data.stakeValueUsd)}`} />
          <Total label={t("Credit line", "信用额度")} value={money(data.lineUsd)} sub={t(`${ltvPct}% of your stake`, `质押价值的 ${ltvPct}%`)} />
          <Total label={t("Can borrow now", "当前可借")} value={`${whole(maxCredits)} ${BRAND.credit}`} sub={`≈ ${money(data.availableUsd)}`} tone="text-cyan" />
          <Total
            label={t("Owed", "待还")}
            value={loan ? money(loan.owedUsd) : money(0)}
            sub={loan ? t(`due ${new Date(loan.dueAt * 1000).toLocaleDateString()}`, `${new Date(loan.dueAt * 1000).toLocaleDateString()} 到期`) : t("no loan", "无贷款")}
            tone={loan?.overdue ? "text-amber-200" : undefined}
          />
        </dl>
        {!data.enabled && <div className="mt-4"><Notice kind="info">{t("Borrowing is paused right now. You can still pay back and unstake.", "目前暂停借款。你仍可还款和取回质押。")}</Notice></div>}
        {data.blocked && <div className="mt-4"><Notice kind="error">{t("This wallet has an unpaid loan on record and cannot borrow. Contact support to clear it.", "此钱包有未还贷款记录，无法再借款。请联系支持处理。")}</Notice></div>}
        {data.priceNote && <div className="mt-4"><Notice kind="info">{serverText(data.priceNote, locale)}</Notice></div>}
      </Panel>

      {loan ? (
        <Panel
          className="lg:col-span-2"
          title={t("Your loan", "你的贷款")}
          right={<Badge tone={loan.overdue ? "warn" : "info"}>{loan.overdue ? t("Overdue", "已逾期") : t("Open", "进行中")}</Badge>}
        >
          <div className="space-y-1.5 rounded-[14px] bg-white/[0.03] px-4 py-3 text-[14px]">
            <Row k={t("Borrowed", "借入")} v={`${whole(loan.credits)} ${BRAND.credit} · ${money(loan.principalUsd)}`} />
            <Row k={t("Fee", "费用")} v={money(loan.feeUsd)} />
            <Row k={t("To pay", "应还")} v={money(loan.owedUsd)} strong />
            <Row k={t("Due", "到期日")} v={new Date(loan.dueAt * 1000).toLocaleString()} />
            <Row k={t(`${sym} is taken from your stake after`, `此后将从质押中扣除 ${sym}`)} v={new Date(loan.seizableAt * 1000).toLocaleString()} />
          </div>
          {loan.overdue && (
            <div className="mt-3">
              <Notice kind="error">
                {t(
                  `This loan is past its due date. Pay it before ${new Date(loan.seizableAt * 1000).toLocaleString()}, or ${sym} worth what you owe plus ${rules.lateBps / 100}% is taken from your stake.`,
                  `此贷款已逾期。请在 ${new Date(loan.seizableAt * 1000).toLocaleString()} 前还款，否则将从质押中扣除价值相当于欠款加 ${rules.lateBps / 100}% 的 ${sym}。`,
                )}
              </Notice>
            </div>
          )}
          <div className="mt-4 grid gap-2.5 sm:grid-cols-3">
            <Btn onClick={repayUsdg} busy={a.busy === "repay-usdg"} disabled={!!a.busy}>{t(`Pay ${money(loan.owedUsd)} in USDG`, `用 USDG 支付 ${money(loan.owedUsd)}`)}</Btn>
            <Btn variant="glass" onClick={() => repayUntr(false)} busy={a.busy === "repay-untr"} disabled={!!a.busy}>{t(`Pay with ${sym} from wallet`, `用钱包中的 ${sym} 支付`)}</Btn>
            <Btn variant="glass" onClick={() => repayUntr(true)} busy={a.busy === "repay-stake"} disabled={!!a.busy}>{t(`Pay with ${sym} from stake`, `用质押的 ${sym} 支付`)}</Btn>
          </div>
          <p className="mt-3 text-[12px] leading-relaxed text-dim">
            {t(
              `Paying in ${sym} uses the live ${sym} price, shown in your wallet before you sign. The fee is fixed, so paying early costs the same.`,
              `用 ${sym} 支付时按实时价格计算，签名前会在钱包中显示。费用固定，提前还款金额不变。`,
            )}
          </p>
          <div className="mt-4"><Btn variant="glass" onClick={onRent} disabled={!!a.busy}>{t("Rent a GPU with your credits", "用积分租用 GPU")}</Btn></div>
        </Panel>
      ) : (
        <>
          <Panel title={t(`1. Stake ${sym}`, `1. 质押 ${sym}`)} sub={wallet !== undefined ? t(`In your wallet: ${whole(formatUnits(wallet, 18))} ${sym}`, `钱包余额：${whole(formatUnits(wallet, 18))} ${sym}`) : undefined}>
            <div className="flex gap-2">
              <input className={inputCls} inputMode="decimal" placeholder={t(`Amount of ${sym}`, `${sym} 数量`)} value={stakeAmt} onChange={(e) => setStakeAmt(e.target.value.replace(/[^\d.]/g, ""))} />
              <Btn variant="glass" onClick={() => wallet !== undefined && setStakeAmt(formatUnits(wallet, 18))} disabled={!wallet} className="shrink-0">{t("Max", "全部")}</Btn>
            </div>
            <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
              <Btn onClick={stake} busy={a.busy === "stake"} disabled={!!a.busy}>{t("Stake", "质押")}</Btn>
              <Btn variant="glass" onClick={unstake} busy={a.busy === "unstake"} disabled={!!a.busy || staked <= 0}>{t("Unstake all", "全部取回")}</Btn>
            </div>
            <p className="mt-3 text-[12px] leading-relaxed text-dim">
              {t(
                `You can unstake any time you have no loan. No ${sym}? `,
                `没有贷款时可随时取回。还没有 ${sym}？`,
              )}
              <a href={TOKEN.buyUrl} target="_blank" rel="noreferrer" className="underline decoration-dotted underline-offset-4 hover:text-fg">{t(`Buy ${sym}`, `购买 ${sym}`)}</a>
            </p>
          </Panel>

          <Panel title={t("2. Borrow credits", "2. 借入积分")} sub={t(`Up to ${whole(maxCredits)} ${BRAND.credit} (${money(data.availableUsd)}) right now`, `当前最多可借 ${whole(maxCredits)} ${BRAND.credit}（${money(data.availableUsd)}）`)}>
            <div className="flex gap-2">
              <input className={inputCls} inputMode="numeric" placeholder={t(`Credits (${BRAND.credit})`, `积分（${BRAND.credit}）`)} value={credits} onChange={(e) => setCredits(e.target.value.replace(/\D/g, ""))} />
              <Btn variant="glass" onClick={() => setCredits(String(maxCredits))} disabled={maxCredits <= 0} className="shrink-0">{t("Max", "全部")}</Btn>
            </div>
            <div className="mt-3 flex flex-wrap gap-1.5" role="radiogroup" aria-label={t("Pay back in", "还款期限")}>
              {days_.map((d) => (
                <button
                  key={d}
                  type="button"
                  role="radio"
                  aria-checked={days === d}
                  onClick={() => setDays(d)}
                  className={clsx("h-9 rounded-[10px] px-3.5 text-[13.5px] transition-colors", days === d ? "bg-white/[0.14] text-fg" : "bg-white/[0.04] text-muted hover:text-fg")}
                >
                  {t(`${d} days`, `${d} 天`)}
                </button>
              ))}
            </div>
            {want > 0 && (
              <div className="mt-3 space-y-1.5 rounded-[14px] bg-white/[0.03] px-4 py-3 text-[14px]">
                <Row k={t("You get", "到账")} v={`${whole(want)} ${BRAND.credit} · ${money(want / 100)}`} />
                <Row k={t("Fee", "费用")} v={`≈ ${money(feeUsd)}`} />
                <Row k={t("To pay back", "应还")} v={`≈ ${money(want / 100 + feeUsd)}`} strong />
                <Row k={t("Due", "到期日")} v={t(`in ${days} days`, `${days} 天后`)} />
              </div>
            )}
            <div className="mt-3">
              <Btn onClick={borrow} busy={a.busy === "borrow"} disabled={!!a.busy || !data.enabled || data.blocked || maxCredits <= 0 || want <= 0 || want > maxCredits} className="w-full">
                {maxCredits <= 0 && staked <= 0 ? t(`Stake ${sym} first`, `请先质押 ${sym}`) : t("Borrow", "借入")}
              </Btn>
            </div>
          </Panel>
        </>
      )}

      {a.msg && <div className="lg:col-span-2"><Notice kind={a.msg.kind}>{a.msg.text}</Notice></div>}

      <Panel className="lg:col-span-2" title={t("How it works", "规则说明")}>
        <ul className="space-y-2 text-[13.5px] leading-relaxed text-muted">
          <li>{t(`Your line is ${ltvPct}% of what your staked ${sym} is worth. Loans are from ${money(rules.minUsd)} to ${money(rules.maxUsd)}, for up to ${rules.maxDays} days, one at a time.`, `额度为质押 ${sym} 价值的 ${ltvPct}%。单笔贷款 ${money(rules.minUsd)} 至 ${money(rules.maxUsd)}，最长 ${rules.maxDays} 天，同时只能有一笔。`)}</li>
          <li>{t(`What you borrow is bonus credits: they pay for GPUs and AI models and cannot be sent or cashed out.`, `借入的是奖励积分：可用于 GPU 和 AI 模型，不能转账或提现。`)}</li>
          <li>{t(`The fee is ${rules.feeBpsPer30Days / 100}% per 30 days, fixed when you borrow.`, `费用为每 30 天 ${rules.feeBpsPer30Days / 100}%，借款时固定。`)}</li>
          <li>{t(`Pay back in USDG or ${sym}. Your stake is locked while a loan is open and free again once it is paid.`, `可用 USDG 或 ${sym} 还款。贷款期间质押被锁定，还清后即可取回。`)}</li>
          <li>{t(`After the due date you have ${rules.graceDays} more days. After that, ${sym} worth what you owe plus ${rules.lateBps / 100}% is taken from your stake and the rest stays yours.`, `到期后还有 ${rules.graceDays} 天宽限期。之后将从质押中扣除价值相当于欠款加 ${rules.lateBps / 100}% 的 ${sym}，其余仍归你所有。`)}</li>
        </ul>
      </Panel>
    </div>
  );
}

function Row({ k, v, strong }: { k: string; v: string; strong?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <span className="text-muted">{k}</span>
      <span className={clsx("text-right tabular-nums", strong ? "font-medium text-fg" : "text-fg/90")}>{v}</span>
    </div>
  );
}

function Total({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: string }) {
  return (
    <div className="rounded-[14px] bg-white/[0.04] p-3 sm:p-3.5">
      <dt className="text-[12px] text-dim">{label}</dt>
      <dd className={clsx("mt-1 text-[17px] font-medium tracking-[-0.02em] tabular-nums sm:text-[19px]", tone ?? "text-fg")}>{value}</dd>
      {sub && <dd className="mt-0.5 text-[12px] text-muted">{sub}</dd>}
    </div>
  );
}
