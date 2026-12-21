"use client";
// Language for client components: useT() for copy, useLocalePath() for links, LangSwitch to change it.
import { createContext, useCallback, useContext, useMemo, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { LANG_KEY, LANG_TAG, localePath, makeT, splitLocale, type Locale, type Translate } from "./locale";

const Ctx = createContext<Locale>("en");

export function LocaleProvider({ locale, children }: { locale: Locale; children: ReactNode }) {
  return <Ctx.Provider value={locale}>{children}</Ctx.Provider>;
}

export const useLocale = () => useContext(Ctx);

/** const t = useT(); t("Rent a GPU", "租用 GPU") */
export function useT(): Translate {
  const locale = useContext(Ctx);
  return useMemo(() => makeT(locale), [locale]);
}

/** const lp = useLocalePath(); <Link href={lp("/docs")}> keeps the visitor in their language. */
export function useLocalePath() {
  const locale = useContext(Ctx);
  return useCallback((path: string) => localePath(locale, path), [locale]);
}

/** The tag to hand to toLocaleString / Intl so numbers and dates follow the page language. */
export const useLangTag = () => LANG_TAG[useContext(Ctx)];

/** Link to this same page in the other language. Remembers the choice so it is not auto-switched back. */
export function LangSwitch({ className }: { className?: string }) {
  const locale = useContext(Ctx);
  const { path } = splitLocale(usePathname() ?? "/");
  const other: Locale = locale === "zh" ? "en" : "zh";
  return (
    <a
      href={localePath(other, path)}
      hrefLang={LANG_TAG[other]}
      lang={LANG_TAG[other]}
      aria-label={locale === "zh" ? "切换到英文版" : "Switch to Chinese (中文)"}
      className={className}
      onClick={() => {
        try {
          localStorage.setItem(LANG_KEY, other);
        } catch {}
      }}
    >
      {other === "zh" ? "中文" : "EN"}
    </a>
  );
}
