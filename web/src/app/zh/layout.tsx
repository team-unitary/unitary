import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { BRAND } from "@/lib/site";
import { RootShell, languageAlternates } from "@/components/RootShell";

const TITLE = `${BRAND.name}：${BRAND.tagline.zh}`;
const DESCRIPTION = "一种链上积分，通用于 GPU 租用、7×24 小时 AI 智能体和各类 AI 任务。在 Robinhood Chain 上使用 USDG 或股票代币购买。";
const OG_IMAGE = { url: "/og.png", width: 2400, height: 1260, alt: TITLE };

export const metadata: Metadata = {
  metadataBase: new URL("https://unitary.cloud"),
  title: TITLE,
  description: DESCRIPTION,
  alternates: languageAlternates("/", "zh"),
  openGraph: { type: "website", locale: "zh_CN", siteName: BRAND.name, url: "/zh", title: TITLE, description: DESCRIPTION, images: [OG_IMAGE] },
  twitter: { card: "summary_large_image", site: "@UnitaryCompute", title: TITLE, description: DESCRIPTION, images: [OG_IMAGE.url] },
};

export const viewport: Viewport = {
  themeColor: "#07080b",
  viewportFit: "cover",
};

export default function ZhRootLayout({ children }: { children: ReactNode }) {
  return <RootShell locale="zh">{children}</RootShell>;
}
