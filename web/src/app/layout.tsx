import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono, Instrument_Serif, Inter, Space_Grotesk } from "next/font/google";
import "./globals.css";
import { BRAND } from "@/lib/site";
import { SmoothScroll } from "@/components/ui/SmoothScroll";
import { Background } from "@/components/ui/Background";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });
const instrumentSerif = Instrument_Serif({
  variable: "--font-instrument-serif",
  subsets: ["latin"],
  weight: "400",
  style: ["normal", "italic"],
});

const inter = Inter({ variable: "--font-inter-face", subsets: ["latin"] });
const spaceGrotesk = Space_Grotesk({ variable: "--font-space-grotesk", subsets: ["latin"] });

const DESCRIPTION = "One onchain credit for GPUs, 24/7 AI agents and every AI workload. Buy with USDG or stock tokens on Robinhood Chain.";
const OG_IMAGE = { url: "/og.png", width: 2400, height: 1260, alt: `${BRAND.name}: ${BRAND.tagline}` };

export const metadata: Metadata = {
  metadataBase: new URL("https://unitary.cloud"),
  title: `${BRAND.name}: ${BRAND.tagline}`,
  description: DESCRIPTION,
  // The picture a shared link shows (chat apps, X, search). One image for every page.
  openGraph: { type: "website", siteName: BRAND.name, url: "/", title: `${BRAND.name}: ${BRAND.tagline}`, description: DESCRIPTION, images: [OG_IMAGE] },
  twitter: { card: "summary_large_image", site: "@UnitaryCompute", title: `${BRAND.name}: ${BRAND.tagline}`, description: DESCRIPTION, images: [OG_IMAGE.url] },
};

export const viewport: Viewport = {
  themeColor: "#07080b",
  viewportFit: "cover",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} ${instrumentSerif.variable} ${inter.variable} ${spaceGrotesk.variable} antialiased`}
    >
      <body className="min-h-dvh overflow-x-hidden">
        <SmoothScroll />
        <Background />
        <div className="grain" aria-hidden />
        {children}
      </body>
    </html>
  );
}
