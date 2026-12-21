import type { Metadata } from "next";
import { DocsPageView, findDoc } from "@/components/docs/DocsPageView";
import { DOCS, docHref } from "@/components/docs/pages";
import { languageAlternates } from "@/components/RootShell";
import { BRAND } from "@/lib/site";

// Every docs page is known at build time.
export const dynamicParams = false;
export function generateStaticParams() {
  return DOCS.map((d) => ({ slug: d.slug ? [d.slug] : [] }));
}

export async function generateMetadata({ params }: PageProps<"/docs/[[...slug]]">): Promise<Metadata> {
  const page = findDoc((await params).slug, "en");
  if (!page) return {};
  return {
    title: `${page.slug ? page.title : "Documentation"} · ${BRAND.name} Docs`,
    description: page.summary,
    alternates: languageAlternates(docHref(page.slug), "en"),
  };
}

export default async function DocsPage({ params }: PageProps<"/docs/[[...slug]]">) {
  return <DocsPageView slug={(await params).slug} locale="en" />;
}
