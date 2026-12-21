import type { Metadata } from "next";
import { DocsPageView, findDoc } from "@/components/docs/DocsPageView";
import { DOCS, docHref } from "@/components/docs/pages";
import { languageAlternates } from "@/components/RootShell";
import { BRAND } from "@/lib/site";

type Props = { params: Promise<{ slug?: string[] }> };

// The same pages as the English docs, in Chinese. Every docs page is known at build time.
export const dynamicParams = false;
export function generateStaticParams() {
  return DOCS.map((d) => ({ slug: d.slug ? [d.slug] : [] }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const page = findDoc((await params).slug, "zh");
  if (!page) return {};
  return {
    title: page.slug ? `${page.title} · ${BRAND.name} 文档` : `${BRAND.name} 文档`,
    description: page.summary,
    alternates: languageAlternates(docHref(page.slug), "zh"),
  };
}

export default async function ZhDocsPage({ params }: Props) {
  return <DocsPageView slug={(await params).slug} locale="zh" />;
}
