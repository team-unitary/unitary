"use client";
// Pay later: deposit UNTR, rent GPUs against it with no credits, pay what was used in USDG or UNTR, get cashback.
import clsx from "clsx";
import { useCallback, useEffect, useState } from "react";
import { formatUnits, parseAbi, parseUnits, type Address } from "viem";
import { useLocale, useT } from "@/lib/i18n";
import { BRAND, TOKEN } from "@/lib/site";
import { ABI, api, ensureAllowance, send, serverText, type Session } from "@/lib/unitary";
import { Badge, Btn, Notice, Panel, Skeleton, inputCls, useAction } from "./kit";

export const PAY_LATER_ABI = parseAbi([
  "function stake(uint256 amount)",
  "function unstake(uint256 amount)",
  "function rent(bytes32 listingId, uint64 mins, bytes32 specRef, uint256 limit, uint256 deadline, bytes signature) returns (uint256)",
  "function repay(address user, uint256 usdgAmount)",
  "function repayWithUntr(uint256 usdgAmount, uint256 untrAmount, bool fromStake, uint256 deadline, bytes signature)",
]);

type State = {
  enabled: boolean;
  contract: Address;
  untr: Address;
  stakedUntr: string;
  stakeValueUsd: string;
  limitUsd: string;
  availableUsd: string;
  availableCredits: string;
  owedUsd: string;
  owedUsdgWei: string;
  runningUsd: string;
  dueAt: number;
  seizableAt: number;
  overdue: boolean;
  blocked: boolean;
  priceNote?: string;
  cashbackPoolUsd: string;
  rules: { ltvBps: number; cashbackBps: number; lateBps: number; graceDays: number; termDays: number; maxUsd: string };
};
type RepayTerms = { owedUsd: string; untr: string; untrWei: string; args: [string, string, boolean, string, `0x${string}`] };

const money = (v: number | string) => `$${Number(v).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const whole = (v: number | string) => Number(v).toLocaleString(undefined, { maximumFractionDigits: 0 });

export function PayLaterTab({ s, onChange, onRent }: { s: Session; onChange: () => void; onRent: () => void }) {
  const t = useT();
  const locale = useLocale();
  const a = useAction();
  const [data, setData] = useState<State>();
  const [failed, setFailed] = useState<string>();
  const [wallet, setWallet] = useState<bigint>();
  const [stakeAmt, setStakeAmt] = useState("");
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
    // The deposit's value follows the UNTR price, and a stopped rental lands on the tab a moment later.
    const timer = setInterval(load, 20_000);
    return () => clearInterval(timer);
  }, [load]);
  const done = async () => {
    await load();
    onChange();
  };

  if (failed && !data) return <Panel title={t("Pay later", "先用后付")}><Notice kind="error">{failed}</Notice></Panel>;
  if (!data) return <Panel title={t("Pay later", "先用后付")}><Skeleton rows={4} /></Panel>;

  const { rules } = data;
  const staked = Number(data.stakedUntr);
  const owed = Number(data.owedUsd);
  const running = Number(data.runningUsd);
  const ltvPct = rules.ltvBps / 100;
  const cashPct = rules.cashbackBps / 100;
  const onTime = owed > 0 && !data.overdue;
  const cashback = onTime ? owed * (rules.cashbackBps / 10_000) : 0;
  const due = data.dueAt ? new Date(data.dueAt * 1000) : undefined;

  const stake = () =>
    a.run("stake", async () => {
      const amount = parseUnits(stakeAmt || "0", 18);
      if (amount <= 0n) throw new Error(t(`Enter how much ${sym} to deposit.`, `请输入要存入的 ${sym} 数量。`));
      if (wallet !== undefined && amount > wallet) throw new Error(t(`You only have ${whole(formatUnits(wallet, 18))} ${sym} in this wallet.`, `此钱包只有 ${whole(formatUnits(wallet, 18))} ${sym}。`));
      await ensureAllowance(s, data.untr, data.contract, amount);
      await send(s, data.contract, PAY_LATER_ABI, "stake", [amount]);
      setStakeAmt("");
      await done();
      return t("Deposited. You can rent a GPU on pay later now.", "存入成功，现在可以先用后付租用 GPU。");
    });
  const unstake = () =>
    a.run("unstake", async () => {
      await send(s, data.contract, PAY_LATER_ABI, "unstake", [parseUnits(data.stakedUntr, 18)]);
      await done();
      return t(`Your ${sym} is back in your wallet.`, `你的 ${sym} 已退回钱包。`);
    });
  const repayUsdg = () =>
    a.run("repay-usdg", async () => {
      const amount = BigInt(data.owedUsdgWei);
      await ensureAllowance(s, s.cfg.contracts.USDG, data.contract, amount);
      await send(s, data.contract, PAY_LATER_ABI, "repay", [s.address, amount]);
      await done();
      return onTime ? t(`Paid. Your ${money(cashback)} cashback was taken off the payment.`, `已还款。${money(cashback)} 返现已直接从付款中扣减。`) : t("Paid.", "已还款。");
    });
  const repayUntr = (fromStake: boolean) =>
    a.run(fromStake ? "repay-stake" : "repay-untr", async () => {
      const q = await api<RepayTerms>("/v1/paylater/repay-untr-quote", { body: { fromStake } });
      if (!fromStake) {
        if (wallet !== undefined && BigInt(q.untrWei) > wallet) throw new Error(t(`This needs ${whole(q.untr)} ${sym} in your wallet. Pay from your deposit or in USDG.`, `需要钱包中有 ${whole(q.untr)} ${sym}。可改用抵押或 USDG 支付。`));
        await ensureAllowance(s, data.untr, data.contract, BigInt(q.untrWei));
      }
      await send(s, data.contract, PAY_LATER_ABI, "repayWithUntr", [BigInt(q.args[0]), BigInt(q.args[1]), q.args[2], BigInt(q.args[3]), q.args[4]]);
      await done();
      return onTime && Number(data.cashbackPoolUsd) > 0
        ? t(`Paid with ${whole(q.untr)} ${sym}. Your USDG cashback was sent to your wallet.`, `已用 ${whole(q.untr)} ${sym} 还款。USDG 返现已发送到你的钱包。`)
        : t(`Paid with ${whole(q.untr)} ${sym}.`, `已用 ${whole(q.untr)} ${sym} 还款。`);
    });

  return (
    <div className="grid gap-4 lg:grid-cols-2 [&>*]:min-w-0">
      <Panel
        className="lg:col-span-2"
        title={t("Rent now, pay later", "先用后付")}
        sub={t(
          `Deposit ${sym}, rent any GPU with no credits, and pay only for the minutes you used, in USDG or ${sym}. Pay on time and get ${cashPct}% back in USDG.`,
          `存入 ${sym}，无需积分即可租用任意 GPU，只为实际使用的分钟付费，可用 USDG 或 ${sym} 支付。按时付款可获 ${cashPct}% USDG 返现。`,
        )}
      >
        <dl className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <Total label={t("Deposited", "已存入")} value={`${whole(staked)} ${sym}`} sub={`≈ ${money(data.stakeValueUsd)}`} />
          <Total label={t("Limit", "额度")} value={money(data.limitUsd)} sub={t(`${ltvPct}% of your deposit`, `抵押价值的 ${ltvPct}%`)} />
          <Total label={t("Can rent now", "当前可租")} value={money(data.availableUsd)} sub={`${whole(data.availableCredits)} ${BRAND.credit}`} tone="text-cyan" />
          <Total
            label={t("To pay", "待付")}
            value={money(owed)}
            sub={owed > 0 && due ? t(`due ${due.toLocaleDateString()}`, `${due.toLocaleDateString()} 到期`) : running > 0 ? t(`${money(running)} reserved by running GPUs`, `运行中的 GPU 预留 ${money(running)}`) : t("nothing owed", "无欠款")}
            tone={data.overdue ? "text-amber-200" : undefined}
          />
        </dl>
        {!data.enabled && <div className="mt-4"><Notice kind="info">{t("New pay-later rentals are paused right now. You can still pay and take your deposit back.", "目前暂停新的先用后付租用。你仍可还款和取回抵押。")}</Notice></div>}
        {data.blocked && <div className="mt-4"><Notice kind="error">{t("This wallet has an unpaid balance on record and cannot rent on pay later. Contact support to clear it.", "此钱包有未付记录，无法使用先用后付。请联系支持处理。")}</Notice></div>}
        {data.priceNote && <div className="mt-4"><Notice kind="info">{serverText(data.priceNote, locale)}</Notice></div>}
        <div className="mt-4">
          <Btn onClick={onRent} disabled={!!a.busy || Number(data.availableCredits) <= 0}>{t("Rent a GPU on pay later", "先用后付租用 GPU")}</Btn>
        </div>
      </Panel>

      {owed > 0 && (
        <Panel className="lg:col-span-2" title={t("Pay what you used", "支付已使用部分")} right={<Badge tone={data.overdue ? "warn" : "info"}>{data.overdue ? t("Overdue", "已逾期") : t("Open", "待付")}</Badge>}>
          <div className="space-y-1.5 rounded-[14px] bg-white/[0.03] px-4 py-3 text-[14px]">
            <Row k={t("Used on GPUs", "GPU 使用费")} v={money(owed)} strong />
            {due && <Row k={t("Due", "到期日")} v={due.toLocaleString()} />}
            <Row k={t("Cashback if you pay on time", "按时付款返现")} v={onTime ? `${money(cashback)} USDG (${cashPct}%)` : t("none: past the due date", "无：已过到期日")} />
            {onTime && <Row k={t("You pay in USDG", "USDG 实付")} v={money(owed - cashback)} strong />}
          </div>
          {data.overdue && (
            <div className="mt-3">
              <Notice kind="error">
                {t(
                  `This is past its due date, so pay-later rentals are stopped. Pay before ${new Date(data.seizableAt * 1000).toLocaleString()}, or ${sym} worth what you owe plus ${rules.lateBps / 100}% is taken from your deposit.`,
                  `已过到期日，先用后付租用已停止。请在 ${new Date(data.seizableAt * 1000).toLocaleString()} 前付款，否则将从抵押中扣除价值相当于欠款加 ${rules.lateBps / 100}% 的 ${sym}。`,
                )}
              </Notice>
            </div>
          )}
          <div className="mt-4 grid gap-2.5 sm:grid-cols-3">
            <Btn onClick={repayUsdg} busy={a.busy === "repay-usdg"} disabled={!!a.busy}>{t(`Pay ${money(owed - cashback)} in USDG`, `用 USDG 支付 ${money(owed - cashback)}`)}</Btn>
            <Btn variant="glass" onClick={() => repayUntr(false)} busy={a.busy === "repay-untr"} disabled={!!a.busy}>{t(`Pay with ${sym} from wallet`, `用钱包中的 ${sym} 支付`)}</Btn>
            <Btn variant="glass" onClick={() => repayUntr(true)} busy={a.busy === "repay-stake"} disabled={!!a.busy}>{t(`Pay with ${sym} from deposit`, `用抵押的 ${sym} 支付`)}</Btn>
          </div>
          <p className="mt-3 text-[12px] leading-relaxed text-dim">
            {t(`Paying in ${sym} uses the live ${sym} price, shown in your wallet before you sign.`, `用 ${sym} 支付时按实时价格计算，签名前会在钱包中显示。`)}
          </p>
        </Panel>
      )}

      <Panel title={t(`Deposit ${sym}`, `存入 ${sym}`)} sub={wallet !== undefined ? t(`In your wallet: ${whole(formatUnits(wallet, 18))} ${sym}`, `钱包余额：${whole(formatUnits(wallet, 18))} ${sym}`) : undefined}>
        <div className="flex gap-2">
          <input className={inputCls} inputMode="decimal" placeholder={t(`Amount of ${sym}`, `${sym} 数量`)} value={stakeAmt} onChange={(e) => setStakeAmt(e.target.value.replace(/[^\d.]/g, ""))} />
          <Btn variant="glass" onClick={() => wallet !== undefined && setStakeAmt(formatUnits(wallet, 18))} disabled={!wallet} className="shrink-0">{t("Max", "全部")}</Btn>
        </div>
        <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
          <Btn onClick={stake} busy={a.busy === "stake"} disabled={!!a.busy}>{t("Deposit", "存入")}</Btn>
          <Btn variant="glass" onClick={unstake} busy={a.busy === "unstake"} disabled={!!a.busy || staked <= 0 || owed > 0 || running > 0}>{t("Take all back", "全部取回")}</Btn>
        </div>
        <p className="mt-3 text-[12px] leading-relaxed text-dim">
          {t(`Your ${sym} stays yours. Take it back any time nothing is owed and no pay-later GPU is running. No ${sym}? `, `${sym} 始终归你所有。无欠款且没有先用后付的 GPU 在运行时可随时取回。还没有 ${sym}？`)}
          <a href={TOKEN.buyUrl} target="_blank" rel="noreferrer" className="underline decoration-dotted underline-offset-4 hover:text-fg">{t(`Buy ${sym}`, `购买 ${sym}`)}</a>
        </p>
      </Panel>

      <Panel title={t("How it works", "规则说明")}>
        <ul className="space-y-2 text-[13.5px] leading-relaxed text-muted">
          <li>{t(`Your limit is ${ltvPct}% of what your deposited ${sym} is worth, up to ${money(rules.maxUsd)}.`, `额度为抵押 ${sym} 价值的 ${ltvPct}%，最高 ${money(rules.maxUsd)}。`)}</li>
          <li>{t(`In Rent, choose "Pay later". Nothing is paid up front; when you stop the GPU, only the minutes it ran are added here.`, `在「租用」页选择「先用后付」。无需预付；停止 GPU 后，仅实际运行的分钟计入此处。`)}</li>
          <li>{t(`Pay within ${rules.termDays} days of your first rental, in USDG or ${sym}, and get ${cashPct}% back in USDG.`, `首次租用后 ${rules.termDays} 天内用 USDG 或 ${sym} 付款，可获 ${cashPct}% USDG 返现。`)}</li>
          <li>{t(`After the due date pay-later GPUs stop and you have ${rules.graceDays} more days. Then ${sym} worth what you owe plus ${rules.lateBps / 100}% is taken from your deposit; the rest stays yours.`, `到期后先用后付的 GPU 会停止，另有 ${rules.graceDays} 天宽限期。之后将从抵押中扣除价值相当于欠款加 ${rules.lateBps / 100}% 的 ${sym}，其余仍归你所有。`)}</li>
        </ul>
      </Panel>

      {a.msg && <div className="lg:col-span-2"><Notice kind={a.msg.kind}>{a.msg.text}</Notice></div>}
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
