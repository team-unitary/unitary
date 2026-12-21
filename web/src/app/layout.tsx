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

export const metadata: Metadata = {
  title: `${BRAND.name}: ${BRAND.tagline}`,
  description: "One onchain credit for GPUs, 24/7 AI agents and every AI workload. Buy with USDG or stock tokens on Robinhood Chain.",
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
