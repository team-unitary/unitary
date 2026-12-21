"use client";
// Docs chrome: top bar, page navigation (sidebar on desktop, sheet on mobile) and the "On this page" list.
import clsx from "clsx";
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { BRAND } from "@/lib/site";
import { LogoMark } from "@/components/ui/LogoMark";

export type NavGroup = { group: string; pages: Array<{ href: string; title: string }> };

function PageNav({ groups, current, onPick }: { groups: NavGroup[]; current: string; onPick?: () => void }) {
  return (
    <nav aria-label="Documentation" className="space-y-7">
      {groups.map((g) => (
        <div key={g.group}>
          <div className="px-3 text-[11px] font-semibold tracking-[0.14em] text-dim uppercase">{g.group}</div>
          <ul className="mt-2 space-y-0.5">
            {g.pages.map((p) => (
              <li key={p.href}>
                <Link
                  href={p.href}
                  onClick={onPick}
                  aria-current={p.href === current ? "page" : undefined}
                  className={clsx(
                    "block rounded-lg px-3 py-1.5 text-[14px] transition-colors",
                    p.href === current ? "bg-cyan/10 font-medium text-cyan" : "text-muted hover:bg-white/[0.04] hover:text-fg",
                  )}
                >
                  {p.title}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );
}

function OnThisPage({ sections }: { sections: Array<{ id: string; title: string }> }) {
  const [active, setActive] = useState(sections[0]?.id);
  useEffect(() => {
    const els = sections.map((s) => document.getElementById(s.id)).filter(Boolean) as HTMLElement[];
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((e) => {
          if (e.isIntersecting) setActive(e.target.id);
        });
      },
      { rootMargin: "-15% 0px -70% 0px" },
    );
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [sections]);

  return (
    <nav aria-label="On this page">
      <div className="text-[11px] font-semibold tracking-[0.14em] text-dim uppercase">On this page</div>
      <ul className="mt-3 border-l border-line">
        {sections.map((s) => (
          <li key={s.id}>
            <a
              href={`#${s.id}`}
              className={clsx(
                "-ml-px block border-l py-1.5 pl-4 text-[13px] leading-snug transition-colors",
                active === s.id ? "border-cyan text-fg" : "border-transparent text-muted hover:text-fg",
              )}
            >
              {s.title}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export function DocsShell({
  groups,
  current,
  sections,
  children,
}: {
  groups: NavGroup[];
  current: string;
  sections: Array<{ id: string; title: string }>;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);

  // Lock the page behind the mobile sheet.
  useEffect(() => {
    document.documentElement.style.overflow = open ? "hidden" : "";
    if (open) window.__lenis?.stop();
    else window.__lenis?.start();
    return () => {
      document.documentElement.style.overflow = "";
      window.__lenis?.start();
    };
  }, [open]);

  return (
    <div className="min-h-dvh">
      <header className="glass-strong sticky top-0 z-40 border-b border-line backdrop-blur-xl">
        <div className="mx-auto flex h-14 max-w-[1360px] items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              aria-label={open ? "Close navigation" : "Open navigation"}
              aria-expanded={open}
              onClick={() => setOpen((o) => !o)}
              className="grid size-9 place-items-center rounded-lg text-muted hover:bg-white/[0.06] hover:text-fg lg:hidden"
            >
              <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden>
                {open ? <path d="M4 4l10 10M14 4L4 14" /> : <path d="M3 5h12M3 9h12M3 13h12" />}
              </svg>
            </button>
            <Link href="/" className="flex items-center gap-2.5" aria-label={`${BRAND.name} home`}>
              <LogoMark className="h-[18px] w-auto text-white" />
              <span className="text-[16px] font-semibold tracking-[-0.03em]">{BRAND.name}</span>
            </Link>
            <span className="h-4 w-px bg-line" aria-hidden />
            <Link href="/docs" className="text-[14px] text-muted hover:text-fg">
              Docs
            </Link>
          </div>
          <Link
            href="/app"
            className="inline-flex h-9 items-center rounded-full bg-[linear-gradient(180deg,#ffffff,#dfe6f1)] px-4 text-[13px] font-medium text-ink"
          >
            Launch app
          </Link>
        </div>
      </header>

      {open && (
        <div className="fixed inset-0 top-14 z-30 lg:hidden">
          <div className="absolute inset-0 bg-ink/70 backdrop-blur-sm" onClick={() => setOpen(false)} />
          <div className="absolute inset-y-0 left-0 w-[min(320px,86vw)] overflow-y-auto border-r border-line bg-ink-2 p-4 pb-10" data-lenis-prevent>
            <PageNav groups={groups} current={current} onPick={() => setOpen(false)} />
          </div>
        </div>
      )}

      <div className="mx-auto flex max-w-[1360px] px-4 sm:px-6">
        <aside className="hidden w-[240px] shrink-0 lg:block">
          <div className="sticky top-14 max-h-[calc(100dvh-56px)] overflow-y-auto py-8 pr-4" data-lenis-prevent>
            <PageNav groups={groups} current={current} />
          </div>
        </aside>

        <main className="min-w-0 flex-1 py-8 lg:px-12 lg:py-10">{children}</main>

        <aside className="hidden w-[220px] shrink-0 xl:block">
          <div className="sticky top-14 max-h-[calc(100dvh-56px)] overflow-y-auto py-10" data-lenis-prevent>
            <OnThisPage sections={sections} />
          </div>
        </aside>
      </div>
    </div>
  );
}
