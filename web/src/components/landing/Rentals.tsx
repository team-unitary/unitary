"use client";

import clsx from "clsx";
import { useEffect, useState } from "react";
import { useLocalePath, useT } from "@/lib/i18n";
import type { Translate } from "@/lib/locale";
import { NETWORK, addressUrl } from "@/lib/network";
import { Arrow, Btn, Pill, Reveal, Section, Title } from "./kit";

type Rental = {
  jobId: string;
  wallet: string;
  gpu: string | null;
  vramGb: number | null;
  source: string | null;
  status: "starting" | "running" | "ended";
  minutes: number;
  since: string;
  endedAt: string | null;
  tx: string;
};

const API = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8787").replace(/\/$/, "");
const REFRESH_MS = 30_000;

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
/** A steady color per wallet, so the same renter is easy to spot across rows. */
const hue = (a: string) => parseInt(a.slice(2, 8), 16) % 360;

function span(ms: number, t: Translate) {
  const m = Math.max(0, Math.floor(ms / 60_000));
  if (m < 1) return t("under a minute", "不到 1 分钟");
  if (m < 60) return t(`${m} min`, `${m} 分钟`);
  const h = Math.floor(m / 60);
  if (h < 48) return m % 60 ? t(`${h} h ${m % 60} min`, `${h} 小时 ${m % 60} 分钟`) : t(`${h} h`, `${h} 小时`);
  return t(`${Math.floor(h / 24)} days`, `${Math.floor(h / 24)} 天`);
}

function when(r: Rental, now: number, t: Translate) {
  if (r.status === "starting") return t("starting up", "正在启动");
  if (r.status === "running") {
    const s = span(now - new Date(r.since).getTime(), t);
    return t(`for ${s}`, `已运行 ${s}`);
  }
  const s = r.endedAt ? span(now - new Date(r.endedAt).getTime(), t) : "";
  return t(`${r.minutes} min used${s ? `, ended ${s} ago` : ""}`, `已用 ${r.minutes} 分钟${s ? `，${s}前结束` : ""}`);
}

/**
 * Who is renting GPUs: live rentals first, then the latest that ended, read from the public API every 30 seconds.
 * Renders nothing if the API cannot be reached, so the page never shows a broken or made-up list.
 */
export function Rentals() {
  const t = useT();
  const lp = useLocalePath();
  const [rows, setRows] = useState<Rental[]>();
  const [now, setNow] = useState(0);

  useEffect(() => {
    let off = false;
    const load = () =>
      fetch(`${API}/v1/rentals?limit=8`)
        .then((r) => (r.ok ? r.json() : undefined))
        .then((j: Rental[] | undefined) => {
          if (off || !Array.isArray(j)) return;
          setRows(j);
          setNow(Date.now());
        })
        .catch(() => undefined);
    load();
    const timer = setInterval(load, REFRESH_MS);
    return () => {
      off = true;
      clearInterval(timer);
    };
  }, []);

  if (!rows) return null;
  const live = rows.filter((r) => r.status !== "ended").length;
  const count = <span className="font-medium text-lp-fg tabular-nums">{live}</span>;

  return (
    <Section id="rentals" className="px-3 py-16 sm:px-8 sm:py-24">
      <Title
        center
        a={t("Who is renting right now", "此刻谁在租用")}
        b={t("Live from the chain", "链上实时数据")}
        sub={t(
          "Every rental is a transaction on Robinhood Chain, so anyone can check it. You see a wallet address and a GPU, nothing else about the renter.",
          "每一次租用都是 Robinhood Chain 上的一笔交易，任何人都可以查验。你只能看到钱包地址和 GPU，看不到租用者的其他任何信息。",
        )}
      />
      <Reveal delay={0.1}>
        <div className="mx-auto mt-10 max-w-[860px] overflow-hidden rounded-[20px] bg-lp-inset shadow-[inset_0_0_0_1px_rgba(255,255,255,0.07)] sm:mt-14">
          <div className="flex items-center justify-between border-b border-lp-line px-4 py-3 sm:px-6">
            <span className="flex items-center gap-2.5 text-[13.5px] text-lp-muted">
              <span className="relative flex size-2">
                {live > 0 && <span className="absolute inline-flex size-full animate-ping rounded-full bg-lp-ok opacity-60" />}
                <span className={clsx("relative inline-flex size-2 rounded-full", live > 0 ? "bg-lp-ok" : "bg-white/25")} />
              </span>
              <span>
                {t(
                  <>
                    {count} {live === 1 ? "GPU" : "GPUs"} rented now
                  </>,
                  <>当前有 {count} 台 GPU 正在被租用</>,
                )}
              </span>
            </span>
            <span className="text-[12.5px] text-lp-dim">{t("Updates every 30 seconds", "每 30 秒更新一次")}</span>
          </div>

          {rows.length === 0 ? (
            <div className="px-6 py-14 text-center">
              <p className="font-display text-[20px] font-medium tracking-[-0.03em]">{t("No GPU is rented right now", "当前没有 GPU 被租用")}</p>
              <p className="mx-auto mt-2 max-w-[420px] text-[14.5px] leading-[1.55] text-lp-muted">
                {t(
                  "A rental shows up here the moment it starts, with the wallet that opened it and the GPU it runs on.",
                  "租用一开始就会显示在这里，包括发起租用的钱包和所用的 GPU。",
                )}
              </p>
              <div className="mt-6 flex justify-center">
                <Btn href={lp("/app")}>
                  {t("Rent a GPU", "租用 GPU")} <Arrow />
                </Btn>
              </div>
            </div>
          ) : (
            <ul>
              {rows.map((r) => (
                <li key={r.jobId} className="flex items-center gap-3 border-b border-lp-line px-4 py-3.5 last:border-b-0 sm:gap-4 sm:px-6">
                  <span
                    aria-hidden
                    className="size-7 shrink-0 rounded-full"
                    style={{ background: `linear-gradient(135deg, hsl(${hue(r.wallet)} 70% 62%), hsl(${(hue(r.wallet) + 60) % 360} 70% 42%))` }}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                      <a
                        href={addressUrl(r.wallet)}
                        target="_blank"
                        rel="noreferrer"
                        title={r.wallet}
                        className="font-mono text-[13.5px] text-lp-fg underline decoration-white/15 underline-offset-4 transition-colors hover:decoration-lp-sky"
                      >
                        {short(r.wallet)}
                      </a>
                      <span className="text-[13.5px] text-lp-muted">{r.status === "ended" ? t("rented", "租用了") : t("is renting", "正在租用")}</span>
                      <span className="text-[14px] font-medium text-lp-fg">{r.gpu ?? t("a GPU", "一台 GPU")}</span>
                      {r.source === "community" && <Pill>{t("Community", "社区")}</Pill>}
                    </div>
                    <div className="mt-1 text-[12.5px] text-lp-dim">{when(r, now, t)}</div>
                  </div>
                  <Pill tone={r.status === "running" ? "ok" : r.status === "starting" ? "blue" : "dim"}>
                    {r.status === "running" ? t("Running", "运行中") : r.status === "starting" ? t("Starting", "启动中") : t("Ended", "已结束")}
                  </Pill>
                  <a
                    href={`${NETWORK.explorer}/tx/${r.tx}`}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={t(`Transaction that opened rental ${r.jobId}`, `发起租用 ${r.jobId} 的交易`)}
                    className="hidden text-[12.5px] text-lp-muted transition-colors hover:text-lp-fg sm:block"
                  >
                    {t("Tx ↗", "交易 ↗")}
                  </a>
                </li>
              ))}
            </ul>
          )}
        </div>
      </Reveal>
    </Section>
  );
}
