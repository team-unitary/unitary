"use client";

import clsx from "clsx";
import { useEffect, useState } from "react";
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

function span(ms: number) {
  const m = Math.max(0, Math.floor(ms / 60_000));
  if (m < 1) return "under a minute";
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  if (h < 48) return m % 60 ? `${h} h ${m % 60} min` : `${h} h`;
  return `${Math.floor(h / 24)} days`;
}

function when(r: Rental, now: number) {
  if (r.status === "starting") return "starting up";
  if (r.status === "running") return `for ${span(now - new Date(r.since).getTime())}`;
  const ago = r.endedAt ? `${span(now - new Date(r.endedAt).getTime())} ago` : "";
  return `${r.minutes} min used${ago ? `, ended ${ago}` : ""}`;
}

/**
 * Who is renting GPUs: live rentals first, then the latest that ended, read from the public API every 30 seconds.
 * Renders nothing if the API cannot be reached, so the page never shows a broken or made-up list.
 */
export function Rentals() {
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
    const t = setInterval(load, REFRESH_MS);
    return () => {
      off = true;
      clearInterval(t);
    };
  }, []);

  if (!rows) return null;
  const live = rows.filter((r) => r.status !== "ended").length;

  return (
    <Section id="rentals" className="px-3 py-16 sm:px-8 sm:py-24">
      <Title
        center
        a="Who is renting right now"
        b="Live from the chain"
        sub="Every rental is a transaction on Robinhood Chain, so anyone can check it. You see a wallet address and a GPU, nothing else about the renter."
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
                <span className="font-medium text-lp-fg tabular-nums">{live}</span> {live === 1 ? "GPU" : "GPUs"} rented now
              </span>
            </span>
            <span className="text-[12.5px] text-lp-dim">Updates every 30 seconds</span>
          </div>

          {rows.length === 0 ? (
            <div className="px-6 py-14 text-center">
              <p className="font-display text-[20px] font-medium tracking-[-0.03em]">No GPU is rented right now</p>
              <p className="mx-auto mt-2 max-w-[420px] text-[14.5px] leading-[1.55] text-lp-muted">
                A rental shows up here the moment it starts, with the wallet that opened it and the GPU it runs on.
              </p>
              <div className="mt-6 flex justify-center">
                <Btn href="/app">
                  Rent a GPU <Arrow />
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
                      <span className="text-[13.5px] text-lp-muted">{r.status === "ended" ? "rented" : "is renting"}</span>
                      <span className="text-[14px] font-medium text-lp-fg">{r.gpu ?? "a GPU"}</span>
                      {r.source === "community" && <Pill>Community</Pill>}
                    </div>
                    <div className="mt-1 text-[12.5px] text-lp-dim">{when(r, now)}</div>
                  </div>
                  <Pill tone={r.status === "running" ? "ok" : r.status === "starting" ? "blue" : "dim"}>
                    {r.status === "running" ? "Running" : r.status === "starting" ? "Starting" : "Ended"}
                  </Pill>
                  <a
                    href={`${NETWORK.explorer}/tx/${r.tx}`}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={`Transaction that opened rental ${r.jobId}`}
                    className="hidden text-[12.5px] text-lp-muted transition-colors hover:text-lp-fg sm:block"
                  >
                    Tx ↗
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
