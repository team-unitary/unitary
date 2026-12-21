import type { ReactNode } from "react";
import { Geist, Geist_Mono, Instrument_Serif, Inter, Space_Grotesk } from "next/font/google";
import "@/app/globals.css";
import { SmoothScroll } from "@/components/ui/SmoothScroll";
import { Background } from "@/components/ui/Background";
import { LocaleProvider } from "@/lib/i18n";
import { LANG_KEY, LANG_TAG, type Locale } from "@/lib/locale";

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

// A first visit from a Chinese-language browser opens the Chinese site. Once the visitor picks a
// language with the switch, that choice wins. Runs before paint, so the English page never flashes.
const AUTO_ZH = `try{if(!localStorage.getItem(${JSON.stringify(LANG_KEY)})&&/^zh\\b/i.test(navigator.language||"")){var l=location;l.replace("/zh"+(l.pathname==="/"?"":l.pathname)+l.search+l.hash)}}catch(e){}`;

/** The <html> shell shared by the English and the Chinese site. */
export function RootShell({ locale, children }: { locale: Locale; children: ReactNode }) {
  return (
    <html
      lang={LANG_TAG[locale]}
      className={`${geistSans.variable} ${geistMono.variable} ${instrumentSerif.variable} ${inter.variable} ${spaceGrotesk.variable} antialiased`}
    >
      {/* A root layout owns <head> in the app router; next/head is for the pages router. */}
      {/* eslint-disable-next-line @next/next/no-head-element */}
      <head>{locale === "en" && <script dangerouslySetInnerHTML={{ __html: AUTO_ZH }} />}</head>
      <body className="min-h-dvh overflow-x-hidden">
        <SmoothScroll />
        <Background />
        <div className="grain" aria-hidden />
        <LocaleProvider locale={locale}>{children}</LocaleProvider>
      </body>
    </html>
  );
}

const SITE = "https://unitary.cloud";
/** hreflang links for one page, given its English path. */
export function languageAlternates(path: string, locale: Locale) {
  const zh = path === "/" ? "/zh" : `/zh${path}`;
  return { canonical: locale === "zh" ? zh : path, languages: { en: `${SITE}${path}`, "zh-CN": `${SITE}${zh}`, "x-default": `${SITE}${path}` } };
}
