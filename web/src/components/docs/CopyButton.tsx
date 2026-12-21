"use client";

import { useState } from "react";
import { useT } from "@/lib/i18n";

export function CopyButton({ text }: { text: string }) {
  const t = useT();
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className="rounded-md px-2 py-0.5 text-[12px] text-muted transition-colors hover:text-fg"
      onClick={() => {
        void navigator.clipboard.writeText(text);
        setDone(true);
        setTimeout(() => setDone(false), 1400);
      }}
    >
      {done ? t("Copied", "已复制") : t("Copy", "复制")}
    </button>
  );
}

/** Built-in text of the docs kit (callout labels, the default code caption) in the visitor's language. */
export function KitText({ en, zh }: { en: string; zh: string }) {
  return useT()(en, zh);
}
