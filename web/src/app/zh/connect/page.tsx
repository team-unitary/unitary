import type { Metadata } from "next";
import { Connect } from "@/components/landing/Connect";
import { languageAlternates } from "@/components/RootShell";
import { BRAND } from "@/lib/site";

export const metadata: Metadata = {
  title: `连接你的 AI 编辑器 · ${BRAND.name}`,
  description: `一行命令把 ${BRAND.name} 添加到 Claude Code、Cursor 或 VS Code。你的助手可以查询实时 GPU 价格、租用报价和 AI 模型。无需密钥，免费。`,
  alternates: languageAlternates("/connect", "zh"),
};

export default function ConnectPage() {
  return <Connect />;
}
