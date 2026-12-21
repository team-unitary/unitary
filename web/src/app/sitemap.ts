import type { MetadataRoute } from "next";
import { DOCS, docHref } from "@/components/docs/pages";
import { NETWORK } from "@/lib/network";

const SITE = NETWORK.appUrl.replace(/\/app$/, "");

// Every public page, so search engines find the docs without crawling for them.
export default function sitemap(): MetadataRoute.Sitemap {
  const now = new Date();
  return [
    { url: SITE, lastModified: now, changeFrequency: "weekly", priority: 1 },
    { url: `${SITE}/app`, lastModified: now, changeFrequency: "weekly", priority: 0.8 },
    ...DOCS.map((d) => ({ url: `${SITE}${docHref(d.slug)}`, lastModified: now, changeFrequency: "weekly" as const, priority: d.slug ? 0.6 : 0.8 })),
  ];
}
