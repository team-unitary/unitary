"use client";
// Approves a terminal sign-in. The terminal agent opens /app?cli=ABCD-EFGH; the signed-in wallet says yes here
// and the terminal receives an API key. Nothing is typed or pasted.
import { useEffect, useState } from "react";
import { useT } from "@/lib/i18n";
import { BRAND } from "@/lib/site";
import { ApiError, api } from "@/lib/unitary";
import { Btn, Notice, Panel, useAction } from "./kit";

type Info = { code: string; client: string; expiresIn: number };

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

export function CliLogin({ wallet, onConnect, connecting }: { wallet?: string; onConnect: () => void; connecting: boolean }) {
  const t = useT();
  const a = useAction();
  const [code, setCode] = useState("");
  const [info, setInfo] = useState<Info | "gone">();
  const [done, setDone] = useState(false);

  // The code comes from the address the terminal opened.
  useEffect(() => {
    const t0 = setTimeout(() => {
      const raw = new URLSearchParams(window.location.search).get("cli") ?? "";
      if (/^[A-Za-z0-9-]{8,9}$/.test(raw)) setCode(raw.toUpperCase());
    }, 0);
    return () => clearTimeout(t0);
  }, []);

  // Once a wallet is signed in, check that the code is still waiting.
  useEffect(() => {
    if (!code || !wallet || done) return;
    let live = true;
    api<Info>(`/v1/cli/login/${encodeURIComponent(code)}`)
      .then((r) => live && setInfo(r))
      .catch((e) => live && setInfo(e instanceof ApiError && e.status === 404 ? "gone" : undefined));
    return () => {
      live = false;
    };
  }, [code, wallet, done]);

  if (!code) return null;

  const close = () => {
    const url = new URL(window.location.href);
    url.searchParams.delete("cli");
    window.history.replaceState(null, "", url.toString());
    setCode("");
  };
  const approve = () =>
    a.run("approve", async () => {
      await api("/v1/cli/login/approve", { body: { code } });
      setDone(true);
    });

  return (
    <Panel title={t("Sign in to your terminal", "登录你的终端")} className="mt-6">
      {done ? (
        <div className="space-y-4">
          <Notice kind="ok">{t("Approved. Go back to your terminal: it is signed in now.", "已批准。回到终端即可，它现在已登录。")}</Notice>
          <Btn variant="glass" onClick={close}>
            {t("Close", "关闭")}
          </Btn>
        </div>
      ) : (
        <div className="space-y-4">
          <p className="text-[14px] leading-relaxed text-muted">
            {t(
              `${BRAND.name} Agent in your terminal is asking to sign in. Check that it shows this same code:`,
              `你终端里的 ${BRAND.name} Agent 正在请求登录。请确认它显示的是同一个代码：`,
            )}
          </p>
          <div className="font-mono text-[28px] font-semibold tracking-[0.12em] text-fg">{code}</div>
          {!wallet ? (
            <>
              <p className="text-[14px] text-muted">{t("Connect your wallet to approve it.", "连接钱包以批准。")}</p>
              <Btn onClick={onConnect} busy={connecting}>
                {t("Connect wallet", "连接钱包")}
              </Btn>
            </>
          ) : info === "gone" ? (
            <>
              <Notice kind="error">{t("This code expired or was already used. Run /login in the terminal again.", "此代码已过期或已被使用。请在终端里重新运行 /login。")}</Notice>
              <Btn variant="glass" onClick={close}>
                {t("Close", "关闭")}
              </Btn>
            </>
          ) : (
            <>
              <p className="text-[14px] leading-relaxed text-muted">
                {t(
                  `Approving makes an API key for ${short(wallet)} and gives it to that terminal. The key can use AI models from your AI budget. It cannot rent, send or move anything. Approve only if you started this sign-in yourself.`,
                  `批准后会为 ${short(wallet)} 创建一个 API 密钥并交给该终端。该密钥可以使用你 AI 预算内的 AI 模型，不能租用、转账或移动任何资产。只有在你自己发起登录时才批准。`,
                )}
              </p>
              <div className="flex flex-wrap gap-2">
                <Btn onClick={approve} busy={a.busy === "approve"} disabled={!info || !!a.busy}>
                  {t("Approve", "批准")}
                </Btn>
                <Btn variant="glass" onClick={close} disabled={!!a.busy}>
                  {t("Cancel", "取消")}
                </Btn>
              </div>
              {a.msg && <Notice kind={a.msg.kind}>{a.msg.text}</Notice>}
            </>
          )}
        </div>
      )}
    </Panel>
  );
}
