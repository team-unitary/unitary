import type { Metadata } from "next";
import { Connect } from "@/components/landing/Connect";
import { languageAlternates } from "@/components/RootShell";
import { BRAND } from "@/lib/site";

export const metadata: Metadata = {
  title: `Connect your AI editor · ${BRAND.name}`,
  description: `Add ${BRAND.name} to Claude Code, Cursor or VS Code in one line. Your assistant gets live GPU prices, rental quotes and AI models. No key, free.`,
  alternates: languageAlternates("/connect", "en"),
};

export default function ConnectPage() {
  return <Connect />;
}
