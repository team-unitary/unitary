import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { BRAND } from "@/lib/site";
import { RootShell, languageAlternates } from "@/components/RootShell";

const TITLE = `${BRAND.name}: ${BRAND.tagline.en}`;
const DESCRIPTION = "One onchain credit for GPUs, 24/7 AI agents and every AI workload. Buy with USDG or stock tokens on Robinhood Chain.";
const OG_IMAGE = { url: "/og.png", width: 2400, height: 1260, alt: TITLE };

export const metadata: Metadata = {
  metadataBase: new URL("https://unitary.cloud"),
  title: TITLE,
  description: DESCRIPTION,
  alternates: languageAlternates("/", "en"),
  // The picture a shared link shows (chat apps, X, search). One image for every page.
  openGraph: { type: "website", siteName: BRAND.name, url: "/", title: TITLE, description: DESCRIPTION, images: [OG_IMAGE] },
  twitter: { card: "summary_large_image", site: "@UnitaryCompute", title: TITLE, description: DESCRIPTION, images: [OG_IMAGE.url] },
};

export const viewport: Viewport = {
  themeColor: "#07080b",
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return <RootShell locale="en">{children}</RootShell>;
}
