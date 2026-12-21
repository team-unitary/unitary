// Languages of the site. English lives at /, Simplified Chinese at /zh.
// Copy is written in place as a pair: t("Rent a GPU", "租用 GPU"). Shared data (site.ts) uses L(en, zh).
import type { ReactNode } from "react";

export type Locale = "en" | "zh";
export const LOCALES: Locale[] = ["en", "zh"];
/** BCP 47 tags, for <html lang>, hreflang and number/date formatting. */
export const LANG_TAG: Record<Locale, string> = { en: "en", zh: "zh-CN" };
/** Where the visitor's own language choice is kept (set by the language switch). */
export const LANG_KEY = "unitary.lang";

/** One piece of copy in every language. */
export type Loc<V = string> = { readonly en: V; readonly zh: V };
export const L = <V,>(en: V, zh: V): Loc<V> => ({ en, zh });

export type Translate = {
  (en: string, zh: string): string;
  (en: ReactNode, zh: ReactNode): ReactNode;
  <V>(copy: Loc<V>): V;
};

/** t(en, zh) or t(L(en, zh)) picks the copy for one language. Server components call this directly. */
export function makeT(locale: Locale): Translate {
  return ((...a: unknown[]) => (a.length === 1 ? (a[0] as Loc<unknown>)[locale] : a[locale === "zh" ? 1 : 0])) as Translate;
}

// Only pages have a /zh twin. Files (/og.png, /security.txt), /mcp and anchors stay as they are.
const PAGE = /^\/(?:(?:app|docs)(?=[/?#]|$)|(?=[?#]|$))/;

/** The same page in the given language: localePath("zh", "/docs/pricing") is "/zh/docs/pricing". */
export function localePath(locale: Locale, path: string): string {
  if (locale === "en" || !PAGE.test(path)) return path;
  return path === "/" ? "/zh" : `/zh${path.startsWith("/?") || path.startsWith("/#") ? path.slice(1) : path}`;
}

/** Splits a pathname into its language and the English path. */
export function splitLocale(pathname: string): { locale: Locale; path: string } {
  const m = /^\/zh(?=\/|$)(.*)$/.exec(pathname);
  return m ? { locale: "zh", path: m[1] || "/" } : { locale: "en", path: pathname || "/" };
}
