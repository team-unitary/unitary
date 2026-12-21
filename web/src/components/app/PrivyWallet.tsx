"use client";
// Wallet picker for /app. Privy shows only the wallet extensions that are actually installed in this
// browser (MetaMask, Rabby, Robinhood Wallet, ...), read straight from the extensions (EIP-6963).
// Privy is used for the connection only: the Unitary session is still our own one-signature sign-in,
// so no Privy login, no embedded wallet and no app secret are involved.
import { PrivyProvider, useConnectWallet, usePrivy, type ConnectedWallet } from "@privy-io/react-auth";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import type { Address, EIP1193Provider } from "viem";
import { useLocale, useT } from "@/lib/i18n";
import { L } from "@/lib/locale";
import { PRIVY_APP_ID, chainFrom, connect, friendlyError, restore, signOut, type AppConfig, type Session } from "@/lib/unitary";

export type WalletCtl = {
  s?: Session;
  connecting: boolean;
  err?: string;
  connect: () => void;
  disconnect: () => void;
};

const NO_WALLET = L(
  "No wallet extension found in this browser. Install MetaMask (or Rabby / Robinhood Wallet), then reload.",
  "这个浏览器里没有找到钱包插件。请先安装 MetaMask（或 Rabby / Robinhood Wallet），然后刷新页面。",
);

// Chinese text for Privy's wallet-picker modal (its `intl.textLocalization` option; English is Privy's own default).
const PRIVY_ZH = {
  "connectWallet.connectYourWallet": "连接钱包",
  "connectWallet.selectYourWallet": "选择你的钱包",
  "connectWallet.selectNetwork": "选择网络",
  "connectWallet.waitingForWallet": "正在等待 {walletName}",
  "connectWallet.connectToAccount": "将钱包连接到你的 {appName} 账户",
  "connectWallet.installAndConnect": "要连接 {walletName}，请先安装并打开它，然后在弹出的提示中确认连接。",
  "connectWallet.tryConnectingAgain": "请重新连接一次。",
  "connectWallet.openInApp": "在应用中打开",
  "connectWallet.copyLink": "复制链接",
  "connectWallet.retry": "重试",
  "connectWallet.searchPlaceholder": "在 {count} 个钱包中搜索",
  "connectWallet.noWalletsFound": "没有找到钱包，换个关键词试试。",
  "connectWallet.lastUsed": "上次使用",
  "connectWallet.goToWallet": "请前往 {walletName} 继续操作",
  "connectWallet.scanToConnect": "扫码连接 {walletName}",
  "connectWallet.openOrInstall": "打开或安装 {walletName}",
  "connectionStatus.successfullyConnected": "已成功连接 {walletName}",
  "connectionStatus.connecting": "正在连接",
  "connectionStatus.connectOneWallet": "为获得最佳体验，请一次只连接一个钱包。",
  "connectionStatus.checkOtherWindows": "没看到钱包弹窗？看看其他浏览器窗口。",
  "connectionStatus.stillHere": "还在吗？",
  "connectionStatus.tryConnectingAgain": "重新连接",
  "connectionStatus.or": "或",
  "connectionStatus.useDifferentLink": "使用另一个链接",
  "coinbaseWallet.connectingSubtitle": "这里连接的是 Coinbase Wallet，不是你的 Coinbase.com 账户。",
  "coinbaseWallet.connectingSubtitleReset": "这里连接的是 Coinbase Wallet，不是你的 Coinbase.com 账户。钱包不对？可在下方重置连接。",
  "coinbaseWallet.successSubtitle": "这个 Coinbase Wallet 地址不是你的 Coinbase.com 充值地址。",
} as const;

/** True once any wallet extension has announced itself (EIP-6963) or injected window.ethereum. */
function useHasWallet() {
  const [found, setFound] = useState(false);
  useEffect(() => {
    const seen = () => setFound(true);
    window.addEventListener("eip6963:announceProvider", seen);
    window.dispatchEvent(new Event("eip6963:requestProvider"));
    if ((window as { ethereum?: unknown }).ethereum) seen();
    return () => window.removeEventListener("eip6963:announceProvider", seen);
  }, []);
  return found;
}

/** Every wallet extension in this browser (EIP-6963 announcements, plus a legacy window.ethereum). */
async function installedProviders(): Promise<EIP1193Provider[]> {
  const found = new Set<EIP1193Provider>();
  const seen = (e: Event) => {
    const p = (e as CustomEvent<{ provider?: EIP1193Provider }>).detail?.provider;
    if (p) found.add(p);
  };
  window.addEventListener("eip6963:announceProvider", seen);
  window.dispatchEvent(new Event("eip6963:requestProvider"));
  // Extensions answer at once when already injected; the short wait covers ones still loading.
  await new Promise((r) => setTimeout(r, 300));
  window.removeEventListener("eip6963:announceProvider", seen);
  const legacy = (window as { ethereum?: EIP1193Provider }).ethereum;
  if (legacy) found.add(legacy);
  return [...found];
}

function Controller({ cfg, children }: { cfg: AppConfig; children: (w: WalletCtl) => ReactNode }) {
  const { ready } = usePrivy();
  const hasWallet = useHasWallet();
  const [s, setS] = useState<Session>();
  const [connecting, setConnecting] = useState(false);
  const [err, setErr] = useState<string>();
  const [picked, setPicked] = useState<ConnectedWallet>();
  const [restoring, setRestoring] = useState(true);
  const t = useT();
  const locale = useLocale();

  // After a reload, bring the previous sign-in back silently so the user doesn't connect again.
  useEffect(() => {
    let live = true;
    void installedProviders()
      .then((providers) => restore(cfg, providers))
      .then((prev) => {
        // A wallet the user connected by hand in the meantime wins.
        if (live && prev) setS((cur) => cur ?? prev);
      })
      .catch(() => undefined)
      .finally(() => {
        if (live) setRestoring(false);
      });
    return () => {
      live = false;
    };
  }, [cfg]);

  const { connectWallet } = useConnectWallet({
    onSuccess: ({ wallet }) => {
      if (wallet.type !== "ethereum") {
        setErr(t("Pick an Ethereum wallet to use Unitary.", "请选择一个以太坊钱包来使用 Unitary。"));
        return;
      }
      setConnecting(true);
      void (async () => {
        try {
          // Privy adds/switches the chain; if the wallet refuses here, connect() retries it directly.
          await wallet.switchChain(cfg.chain.id).catch(() => undefined);
          const provider = (await wallet.getEthereumProvider()) as EIP1193Provider;
          setS(await connect(cfg, provider, wallet.address as Address));
          setPicked(wallet as ConnectedWallet);
        } catch (e) {
          setErr(friendlyError(e, locale));
        } finally {
          setConnecting(false);
        }
      })();
    },
    onError: (code) => {
      // Closing the picker is not an error.
      if (!/exited|cancel|rejected/i.test(String(code))) setErr(t(`Couldn't connect the wallet (${String(code).replaceAll("_", " ")}).`, "钱包连接失败，请重试。"));
    },
  });

  return children({
    s,
    connecting: connecting || !ready || restoring,
    err,
    connect: () => {
      setErr(undefined);
      if (!hasWallet) return setErr(t(NO_WALLET));
      connectWallet();
    },
    disconnect: () => {
      signOut();
      try {
        picked?.disconnect();
      } catch {
        // Injected wallets may not support programmatic disconnect; the session is cleared either way.
      }
      setPicked(undefined);
      setS(undefined);
    },
  });
}

export default function PrivyWallet({ cfg, children }: { cfg: AppConfig; children: (w: WalletCtl) => ReactNode }) {
  const chain = useMemo(() => chainFrom(cfg), [cfg]);
  const locale = useLocale();
  return (
    <PrivyProvider
      appId={PRIVY_APP_ID}
      config={{
        loginMethods: ["wallet"],
        appearance: {
          theme: "dark",
          accentColor: "#2a5bf2",
          walletChainType: "ethereum-only",
          // Only wallets installed in this browser; no QR codes, no "install X" suggestions.
          walletList: ["detected_ethereum_wallets"],
          showWalletLoginFirst: true,
          ...(locale === "zh" ? { landingHeader: "连接钱包" } : {}),
        },
        ...(locale === "zh" ? { intl: { defaultCountry: "US" as const, textLocalization: PRIVY_ZH } } : {}),
        embeddedWallets: { ethereum: { createOnLogin: "off" } },
        supportedChains: [chain],
        defaultChain: chain,
      }}
    >
      <Controller cfg={cfg}>{children}</Controller>
    </PrivyProvider>
  );
}
