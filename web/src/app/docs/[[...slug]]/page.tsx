import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { DocsShell } from "@/components/docs/DocsShell";
import { DOCS, DOC_GROUPS, docHref } from "@/components/docs/pages";
import { NETWORK } from "@/lib/network";
import { BRAND } from "@/lib/site";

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
        <div className="text-[13px] font-medium text-cyan">{page.group}</div>
        <h1 className="mt-2 text-[34px] leading-[1.1] font-semibold tracking-[-0.035em] sm:text-[42px]">{page.title}</h1>
        <p className="mt-4 text-[18px] leading-[1.6] text-muted">{page.summary}</p>

        {page.sections.map((s) => (
          <section key={s.id} id={s.id} className="scroll-mt-20 border-t border-line pt-10 first-of-type:mt-10 [&:not(:first-of-type)]:mt-12">
            <h2 className="text-[23px] font-semibold tracking-[-0.025em]">{s.title}</h2>
            {s.body}
          </section>
        ))}

        <nav aria-label="More pages" className="mt-16 grid gap-3 border-t border-line pt-8 sm:grid-cols-2">
          {prev ? (
            <Link href={docHref(prev.slug)} className="group rounded-2xl border border-line p-4 transition-colors hover:border-cyan/40">
              <div className="text-[12px] text-dim">Previous</div>
              <div className="mt-1 text-[15px] font-medium text-fg group-hover:text-cyan">← {prev.title}</div>
            </Link>
          ) : (
            <span />
          )}
          {next && (
            <Link href={docHref(next.slug)} className="group rounded-2xl border border-line p-4 text-right transition-colors hover:border-cyan/40">
              <div className="text-[12px] text-dim">Next</div>
              <div className="mt-1 text-[15px] font-medium text-fg group-hover:text-cyan">{next.title} →</div>
            </Link>
          )}
        </nav>

        <footer className="mt-12 flex flex-wrap items-center justify-between gap-3 pb-10 text-[13px] text-dim">
          <span>
            {BRAND.name} on {NETWORK.name}. {BRAND.credit} is prepaid compute, not an investment product.
          </span>
          <a href={`mailto:${NETWORK.contact}`} className="hover:text-fg">
            {NETWORK.contact}
          </a>
        </footer>
      </article>
    </DocsShell>
  );
}
