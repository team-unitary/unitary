"use client";
// Wallet picker for /app. Privy shows only the wallet extensions that are actually installed in this
// browser (MetaMask, Rabby, Robinhood Wallet, ...), read straight from the extensions (EIP-6963).
// Privy is used for the connection only: the Unitary session is still our own one-signature sign-in,
// so no Privy login, no embedded wallet and no app secret are involved.
import { PrivyProvider, useConnectWallet, usePrivy, type ConnectedWallet } from "@privy-io/react-auth";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import type { Address, EIP1193Provider } from "viem";
import { PRIVY_APP_ID, chainFrom, connect, friendlyError, restore, signOut, type AppConfig, type Session } from "@/lib/unitary";

export type WalletCtl = {
  s?: Session;
  connecting: boolean;
  err?: string;
  connect: () => void;
  disconnect: () => void;
};

const NO_WALLET = "No wallet extension found in this browser. Install MetaMask (or Rabby / Robinhood Wallet), then reload.";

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
        setErr("Pick an Ethereum wallet to use Unitary.");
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
          setErr(friendlyError(e));
        } finally {
          setConnecting(false);
        }
      })();
    },
    onError: (code) => {
      // Closing the picker is not an error.
      if (!/exited|cancel|rejected/i.test(String(code))) setErr(`Couldn't connect the wallet (${String(code).replaceAll("_", " ")}).`);
    },
  });

  return children({
    s,
    connecting: connecting || !ready || restoring,
    err,
    connect: () => {
      setErr(undefined);
      if (!hasWallet) return setErr(NO_WALLET);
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
        },
        embeddedWallets: { ethereum: { createOnLogin: "off" } },
        supportedChains: [chain],
        defaultChain: chain,
      }}
    >
      <Controller cfg={cfg}>{children}</Controller>
    </PrivyProvider>
  );
}
