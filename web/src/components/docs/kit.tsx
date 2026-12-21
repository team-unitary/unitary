// Building blocks for the docs pages. Server components, except the copy button.
import clsx from "clsx";
import Link from "next/link";
import type { ReactNode } from "react";
import { CopyButton } from "./CopyButton";

export function P({ children }: { children: ReactNode }) {
  return <p className="mt-4 text-[15.5px] leading-[1.75] text-[#b9c0cc]">{children}</p>;
}

export function H3({ children }: { children: ReactNode }) {
  return <h3 className="mt-8 text-[16px] font-semibold tracking-[-0.01em] text-fg">{children}</h3>;
}

export function B({ children }: { children: ReactNode }) {
  return <strong className="font-semibold text-fg">{children}</strong>;
}

export function Mono({ children }: { children: ReactNode }) {
  return <code className="rounded-md border border-line bg-white/[0.04] px-1.5 py-0.5 font-mono text-[13px] text-fg">{children}</code>;
}

export function A({ href, children }: { href: string; children: ReactNode }) {
  const cls = "text-cyan underline decoration-cyan/30 underline-offset-4 transition-colors hover:decoration-cyan";
  return href.startsWith("/") ? (
    <Link href={href} className={cls}>
      {children}
    </Link>
  ) : (
    <a href={href} target="_blank" rel="noreferrer" className={cls}>
      {children}
    </a>
  );
}

export function UL({ items }: { items: ReactNode[] }) {
  return (
    <ul className="mt-4 space-y-2.5">
      {items.map((it, i) => (
        <li key={i} className="flex gap-3 text-[15.5px] leading-[1.7] text-[#b9c0cc]">
          <span className="mt-[11px] size-1.5 shrink-0 rounded-full bg-cyan/70" aria-hidden />
          <span className="min-w-0">{it}</span>
        </li>
      ))}
    </ul>
  );
}

export function Steps({ items }: { items: Array<{ title: string; body: ReactNode }> }) {
  return (
    <ol className="mt-6 space-y-0">
      {items.map((it, i) => (
        <li key={i} className="relative flex gap-4 pb-7 last:pb-0">
          {i < items.length - 1 && <span className="absolute top-8 bottom-0 left-[13px] w-px bg-line" aria-hidden />}
          <span className="relative grid size-7 shrink-0 place-items-center rounded-full border border-cyan/30 bg-cyan/10 font-mono text-[12px] text-cyan">{i + 1}</span>
          <div className="min-w-0 pt-0.5">
            <div className="text-[15.5px] font-semibold text-fg">{it.title}</div>
            <div className="mt-1 text-[15px] leading-[1.7] text-[#b9c0cc]">{it.body}</div>
          </div>
        </li>
      ))}
    </ol>
  );
}

export function Table({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  return (
    <div className="mt-6 overflow-x-auto rounded-2xl border border-line bg-white/[0.02]" data-lenis-prevent>
      <table className="w-full min-w-[480px] border-collapse text-left text-[14px]">
        <thead>
          <tr className="border-b border-line bg-white/[0.03]">
            {head.map((h) => (
              <th key={h} className="px-4 py-3 text-[12px] font-medium tracking-wide text-muted uppercase">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-b border-line last:border-0">
              {r.map((c, j) => (
                <td key={j} className={clsx("px-4 py-3 align-top leading-[1.6]", j === 0 ? "font-medium text-fg" : "text-[#b9c0cc]")}>
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const CALLOUT = {
  note: { label: "Note", cls: "border-cyan/25 bg-cyan/[0.05]", text: "text-cyan" },
  important: { label: "Important", cls: "border-amber-300/25 bg-amber-300/[0.05]", text: "text-amber-200" },
  tip: { label: "Tip", cls: "border-mint/25 bg-mint/[0.05]", text: "text-mint" },
};

export function Callout({ kind = "note", children }: { kind?: keyof typeof CALLOUT; children: ReactNode }) {
  const c = CALLOUT[kind];
  return (
    <aside className={clsx("mt-6 rounded-2xl border px-5 py-4", c.cls)}>
      <div className={clsx("text-[12px] font-semibold tracking-wide uppercase", c.text)}>{c.label}</div>
      <div className="mt-1.5 text-[15px] leading-[1.7] text-[#c9cfda]">{children}</div>
    </aside>
  );
}

export function Code({ title, children }: { title?: string; children: string }) {
  return (
    <div className="mt-6 overflow-hidden rounded-2xl border border-line bg-black/40">
      <div className="flex items-center justify-between border-b border-line bg-white/[0.03] px-4 py-2">
        <span className="font-mono text-[12px] text-muted">{title ?? "Code"}</span>
        <CopyButton text={children} />
      </div>
      <pre className="overflow-x-auto p-4 font-mono text-[13px] leading-[1.7] text-[#d6dbe4]" data-lenis-prevent>
        <code>{children}</code>
      </pre>
    </div>
  );
}

export function Cards({ items }: { items: Array<{ href: string; title: string; body: string }> }) {
  return (
    <div className="mt-6 grid gap-3 sm:grid-cols-2">
      {items.map((it) => (
        <Link
          key={it.href}
          href={it.href}
          className="group rounded-2xl border border-line bg-white/[0.02] p-5 transition-colors hover:border-cyan/40 hover:bg-cyan/[0.04]"
        >
          <div className="flex items-center justify-between gap-3 text-[15.5px] font-semibold text-fg">
            {it.title}
            <span className="text-dim transition-transform group-hover:translate-x-0.5 group-hover:text-cyan" aria-hidden>
              →
            </span>
          </div>
          <p className="mt-1.5 text-[14px] leading-[1.6] text-muted">{it.body}</p>
        </Link>
      ))}
    </div>
  );
}
