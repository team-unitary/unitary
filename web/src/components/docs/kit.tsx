// Building blocks for the docs pages. Server components, except the copy button and the built-in labels (KitText).
import clsx from "clsx";
import Link from "next/link";
import type { ReactNode } from "react";
import { CopyButton, KitText } from "./CopyButton";
import { L } from "@/lib/locale";

export function P({ children }: { children: ReactNode }) {
  return <p className="mt-4 text-[15.5px] leading-[1.75] text-[#bdbcb7]">{children}</p>;
}

export function H3({ children }: { children: ReactNode }) {
  return <h3 className="mt-8 font-display text-[17px] font-medium tracking-[-0.02em] text-fg">{children}</h3>;
}

export function B({ children }: { children: ReactNode }) {
  return <strong className="font-semibold text-fg">{children}</strong>;
}

export function Mono({ children }: { children: ReactNode }) {
  return <code className="rounded-md bg-white/[0.07] px-1.5 py-0.5 font-mono text-[13px] text-fg">{children}</code>;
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
        <li key={i} className="flex gap-3 text-[15.5px] leading-[1.7] text-[#bdbcb7]">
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
          <span className="relative grid size-7 shrink-0 place-items-center rounded-lg bg-lp-blue font-display text-[12px] font-medium text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.3),0_6px_18px_-6px_rgba(42,91,242,0.9)]">{i + 1}</span>
          <div className="min-w-0 pt-0.5">
            <div className="text-[15.5px] font-medium text-fg">{it.title}</div>
            <div className="mt-1 text-[15px] leading-[1.7] text-[#bdbcb7]">{it.body}</div>
          </div>
        </li>
      ))}
    </ol>
  );
}

export function Table({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  return (
    <div className="mt-6 overflow-x-auto rounded-[16px] bg-white/[0.04] shadow-[inset_0_0_0_1px_rgba(255,255,255,0.06)]" data-lenis-prevent>
      <table className="w-full min-w-[480px] border-collapse text-left text-[14px]">
        <thead>
          <tr className="border-b border-line bg-white/[0.03]">
            {head.map((h) => (
              <th key={h} className="px-4 py-3 text-[13px] font-normal text-muted">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-b border-line last:border-0">
              {r.map((c, j) => (
                <td key={j} className={clsx("px-4 py-3 align-top leading-[1.6]", j === 0 ? "font-medium text-fg" : "text-[#bdbcb7]")}>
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
  note: { label: L("Note", "说明"), cls: "border-cyan/25 bg-lp-blue/[0.12]", text: "text-cyan" },
  important: { label: L("Important", "重要"), cls: "border-amber-300/25 bg-amber-300/[0.05]", text: "text-amber-200" },
  tip: { label: L("Tip", "提示"), cls: "border-mint/25 bg-mint/[0.05]", text: "text-mint" },
};

export function Callout({ kind = "note", children }: { kind?: keyof typeof CALLOUT; children: ReactNode }) {
  const c = CALLOUT[kind];
  return (
    <aside className={clsx("mt-6 rounded-[14px] border px-5 py-4", c.cls)}>
      <div className={clsx("text-[13px] font-medium", c.text)}><KitText {...c.label} /></div>
      <div className="mt-1.5 text-[15px] leading-[1.7] text-[#cfcec9]">{children}</div>
    </aside>
  );
}

export function Code({ title, children }: { title?: string; children: string }) {
  return (
    <div className="mt-6 overflow-hidden rounded-[16px] bg-lp-inset shadow-[inset_0_0_0_1px_rgba(255,255,255,0.07)]">
      <div className="flex items-center justify-between border-b border-line bg-white/[0.03] px-4 py-2">
        <span className="font-mono text-[12px] text-muted">{title ?? <KitText en="Code" zh="代码" />}</span>
        <CopyButton text={children} />
      </div>
      <pre className="overflow-x-auto p-4 font-mono text-[13px] leading-[1.7] text-[#dcdbd6]" data-lenis-prevent>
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
          className="group rounded-[20px] bg-white/[0.05] p-5 shadow-[inset_0_0_0_1px_rgba(255,255,255,0.04)] transition-[background-color,box-shadow] duration-500 hover:bg-white/[0.07] hover:shadow-[inset_0_0_0_1px_rgba(255,255,255,0.1)]"
        >
          <div className="flex items-center justify-between gap-3 font-display text-[16.5px] font-medium tracking-[-0.02em] text-fg">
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
