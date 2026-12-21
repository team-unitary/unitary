import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { DocsShell } from "@/components/docs/DocsShell";
import { DOCS, DOC_GROUPS, docHref } from "@/components/docs/pages";
import { NETWORK } from "@/lib/network";
import { BRAND, SOCIAL } from "@/lib/site";

// Every docs page is known at build time.
export const dynamicParams = false;
export function generateStaticParams() {
  return DOCS.map((d) => ({ slug: d.slug ? [d.slug] : [] }));
}

const find = (slug?: string[]) => (slug && slug.length > 1 ? undefined : DOCS.find((d) => d.slug === (slug?.[0] ?? "")));

export async function generateMetadata({ params }: PageProps<"/docs/[[...slug]]">): Promise<Metadata> {
  const page = find((await params).slug);
  if (!page) return {};
  return { title: `${page.slug ? page.title : "Documentation"} · ${BRAND.name} Docs`, description: page.summary };
}

export default async function DocsPage({ params }: PageProps<"/docs/[[...slug]]">) {
  const page = find((await params).slug);
  if (!page) notFound();
  const i = DOCS.indexOf(page);
  const prev = DOCS[i - 1];
  const next = DOCS[i + 1];
  const groups = DOC_GROUPS.map((g) => ({ group: g.group, pages: g.pages.map((p) => ({ href: docHref(p.slug), title: p.title })) }));

  return (
    <DocsShell groups={groups} current={docHref(page.slug)} sections={page.sections.map((s) => ({ id: s.id, title: s.title }))}>
      <article className="mx-auto max-w-[760px]">
        <div className="text-[14px] text-muted">{page.group}</div>
        <h1 className="mt-3 font-display text-[36px] leading-[1.06] font-medium tracking-[-0.045em] text-balance sm:text-[48px]">{page.title}</h1>
        <p className="mt-5 text-[17px] leading-[1.55] text-pretty text-muted">{page.summary}</p>

        {page.sections.map((s) => (
          <section key={s.id} id={s.id} className="scroll-mt-20 border-t border-line pt-10 first-of-type:mt-10 [&:not(:first-of-type)]:mt-12">
            <h2 className="font-display text-[25px] font-medium tracking-[-0.035em]">{s.title}</h2>
            {s.body}
          </section>
        ))}

        <nav aria-label="More pages" className="mt-16 grid gap-3 border-t border-line pt-8 sm:grid-cols-2">
          {prev ? (
            <Link href={docHref(prev.slug)} className="group rounded-[16px] bg-white/[0.04] p-4 shadow-[inset_0_0_0_1px_rgba(255,255,255,0.05)] transition-colors duration-300 hover:bg-white/[0.07]">
              <div className="text-[12px] text-dim">Previous</div>
              <div className="mt-1 text-[15px] font-medium text-fg">← {prev.title}</div>
            </Link>
          ) : (
            <span />
          )}
          {next && (
            <Link href={docHref(next.slug)} className="group rounded-[16px] bg-white/[0.04] p-4 shadow-[inset_0_0_0_1px_rgba(255,255,255,0.05)] text-right transition-colors duration-300 hover:bg-white/[0.07]">
              <div className="text-[12px] text-dim">Next</div>
              <div className="mt-1 text-[15px] font-medium text-fg">{next.title} →</div>
            </Link>
          )}
        </nav>

        <footer className="mt-12 flex flex-wrap items-center justify-between gap-3 pb-10 text-[13px] text-dim">
          <span>
            {BRAND.name} on {NETWORK.name}. {BRAND.credit} is prepaid compute, not an investment product.
          </span>
          <span className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <a href="/security.txt" className="hover:text-fg">
              Security
            </a>
            {SOCIAL.map((x) => (
              <a key={x.name} href={x.href} target="_blank" rel="noreferrer" className="hover:text-fg">
                {x.name}
              </a>
            ))}
            <a href={`mailto:${NETWORK.contact}`} className="hover:text-fg">
              {NETWORK.contact}
            </a>
          </span>
        </footer>
      </article>
    </DocsShell>
  );
}
