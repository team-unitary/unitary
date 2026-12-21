// One docs page in the given language: the shell, the article, previous/next links and the footer.
import Link from "next/link";
import { notFound } from "next/navigation";
import { DocsShell } from "@/components/docs/DocsShell";
import { docGroupsFor, docHref, docsFor } from "@/components/docs/pages";
import { makeT, type Locale } from "@/lib/locale";
import { NETWORK } from "@/lib/network";
import { BRAND, SOCIAL } from "@/lib/site";

/** The page for a route's slug segments, if there is one. */
export const findDoc = (slug: string[] | undefined, locale: Locale) =>
  slug && slug.length > 1 ? undefined : docsFor(locale).find((d) => d.slug === (slug?.[0] ?? ""));

export function DocsPageView({ slug, locale }: { slug?: string[]; locale: Locale }) {
  const t = makeT(locale);
  const docs = docsFor(locale);
  const page = findDoc(slug, locale);
  if (!page) notFound();
  const i = docs.indexOf(page);
  const prev = docs[i - 1];
  const next = docs[i + 1];
  const groups = docGroupsFor(locale).map((g) => ({ group: g.group, pages: g.pages.map((p) => ({ href: docHref(p.slug, locale), title: p.title })) }));

  return (
    <DocsShell groups={groups} current={docHref(page.slug, locale)} sections={page.sections.map((s) => ({ id: s.id, title: s.title }))}>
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

        <nav aria-label={t("More pages", "更多页面")} className="mt-16 grid gap-3 border-t border-line pt-8 sm:grid-cols-2">
          {prev ? (
            <Link href={docHref(prev.slug, locale)} className="group rounded-[16px] bg-white/[0.04] p-4 shadow-[inset_0_0_0_1px_rgba(255,255,255,0.05)] transition-colors duration-300 hover:bg-white/[0.07]">
              <div className="text-[12px] text-dim">{t("Previous", "上一页")}</div>
              <div className="mt-1 text-[15px] font-medium text-fg">← {prev.title}</div>
            </Link>
          ) : (
            <span />
          )}
          {next && (
            <Link href={docHref(next.slug, locale)} className="group rounded-[16px] bg-white/[0.04] p-4 shadow-[inset_0_0_0_1px_rgba(255,255,255,0.05)] text-right transition-colors duration-300 hover:bg-white/[0.07]">
              <div className="text-[12px] text-dim">{t("Next", "下一页")}</div>
              <div className="mt-1 text-[15px] font-medium text-fg">{next.title} →</div>
            </Link>
          )}
        </nav>

        <footer className="mt-12 flex flex-wrap items-center justify-between gap-3 pb-10 text-[13px] text-dim">
          <span>
            {t(
              `${BRAND.name} on ${NETWORK.name}. ${BRAND.credit} is prepaid compute, not an investment product.`,
              `${BRAND.name} 运行在 ${NETWORK.name} 上。${BRAND.credit} 是预付算力，不是投资产品。`,
            )}
          </span>
          <span className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <a href="/security.txt" className="hover:text-fg">
              {t("Security", "安全")}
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
