import type { Metadata } from "next";
import { UnitaryApp } from "@/components/app/UnitaryApp";
import { languageAlternates } from "@/components/RootShell";
import { BRAND } from "@/lib/site";

export const metadata: Metadata = { title: `应用 · ${BRAND.name}`, alternates: languageAlternates("/app", "zh") };

export default function AppPage() {
  return <UnitaryApp />;
}
