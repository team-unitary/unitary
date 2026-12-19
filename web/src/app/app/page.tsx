import type { Metadata } from "next";
import { UnitaryApp } from "@/components/app/UnitaryApp";
import { BRAND } from "@/lib/site";

export const metadata: Metadata = { title: `App · ${BRAND.name}` };

export default function AppPage() {
  return <UnitaryApp />;
}
