import type { MetadataRoute } from "next";
import { DOCS, docHref } from "@/components/docs/pages";
import { NETWORK } from "@/lib/network";

const SITE = NETWORK.appUrl.replace(/\/app$/, "");

// Every public page in both languages, so search engines find the docs without crawling for them.
export default function sitemap(): MetadataRoute.Sitemap {
  const now = new Date();
  const pages = [
    { path: "", priority: 1 },
    { path: "/app", priority: 0.8 },
    { path: "/connect", priority: 0.8 },
    ...DOCS.map((d) => ({ path: docHref(d.slug), priority: d.slug ? 0.6 : 0.8 })),
  ];
  return pages.flatMap(({ path, priority }) => {
    const languages = { en: `${SITE}${path}`, "zh-CN": `${SITE}/zh${path}` };
    return [
      { url: languages.en, lastModified: now, changeFrequency: "weekly" as const, priority, alternates: { languages } },
      { url: languages["zh-CN"], lastModified: now, changeFrequency: "weekly" as const, priority, alternates: { languages } },
    ];
  });
}
