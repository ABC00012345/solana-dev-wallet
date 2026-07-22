"use client";

import React, {
  FC,
  ReactNode,
  useMemo,
  useState,
  createContext,
  useContext,
  useEffect,
  useCallback,
  useRef,
} from "react";

import {
  ConnectionProvider,
  WalletProvider,
  useWallet,
} from "@solana/wallet-adapter-react";
import { WalletModalProvider } from "@solana/wallet-adapter-react-ui";
import {
  PhantomWalletAdapter,
  SolflareWalletAdapter,
  TrustWalletAdapter,
} from "@solana/wallet-adapter-wallets";
import {
  WalletError,
  WalletReadyState,
} from "@solana/wallet-adapter-base";
import { clusterApiUrl } from "@solana/web3.js";

import "@solana/wallet-adapter-react-ui/styles.css";
import { AlertTriangle, X } from "lucide-react";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

export type ClusterType = "mainnet-beta" | "devnet" | "testnet";

// The public `clusterApiUrl("mainnet-beta")` endpoint
// (api.mainnet-beta.solana.com) is unauthenticated shared infrastructure.
// It aggressively rate-limits / 403s browser traffic and frequently 503s —
// that's the "Access forbidden" / "Service unavailable" errors you'll see
// across every view once you switch to Mainnet. Devnet/testnet public
// endpoints are far more lenient, which is why only Mainnet shows this.
//
// Fix: point Mainnet at a real RPC provider (Helius, QuickNode, Alchemy,
// Triton, Ankr, etc — most have a usable free tier) via an env var. Devnet
// and Testnet are left on the public endpoints since those work fine for
// dev traffic.
export function getClusterEndpoint(cluster: ClusterType): string {
  if (cluster === "mainnet-beta") {
    return process.env.NEXT_PUBLIC_MAINNET_RPC_URL || clusterApiUrl("mainnet-beta");
  }
  return clusterApiUrl(cluster);
}

interface RpcContextType {
  endpoint: string;
  setEndpoint: (url: string) => void;
  networkName: string;
}

const RpcContext = createContext<RpcContextType>({
  endpoint: getClusterEndpoint("mainnet-beta"),
  setEndpoint: () => {},
  networkName: "Mainnet",
});

export const useRpc = () => useContext(RpcContext);

const WalletStateGuard: FC<{ children: ReactNode }> = ({ children }) => {
  const { wallet, select, connecting, connected } = useWallet();
  const prevConnecting = useRef(connecting);

  // Reset selection if the wallet isn't installed/loadable
  useEffect(() => {
    if (
      wallet &&
      wallet.readyState !== WalletReadyState.Installed &&
      wallet.readyState !== WalletReadyState.Loadable
    ) {
      select(null);
    }
  }, [wallet, select]);

  // Reset selection after failed/cancelled connection
  useEffect(() => {
    if (prevConnecting.current && !connecting && !connected && wallet) {
      select(null);
    }

    prevConnecting.current = connecting;
  }, [connecting, connected, wallet, select]);

  return <>{children}</>;
};

export const SolanaProvider: FC<{ children: ReactNode }> = ({ children }) => {
  const [endpoint, setEndpoint] = useState(getClusterEndpoint("mainnet-beta"));
  const [mounted, setMounted] = useState(false);
  const [walletError, setWalletError] = useState<WalletError | null>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  const networkName = useMemo(() => {
    if (endpoint.includes("devnet")) return "Devnet";
    if (endpoint.includes("testnet")) return "Testnet";
    if (endpoint.includes("mainnet")) return "Mainnet";
    if (
      endpoint.includes("localhost") ||
      endpoint.includes("127.0.0.1")
    ) {
      return "Localnet";
    }

    return "Custom RPC";
  }, [endpoint]);

  const wallets = useMemo(
    () => [
      new PhantomWalletAdapter(),
      new SolflareWalletAdapter(),
    ],
    []
  );

  const handleWalletError = useCallback((error: WalletError) => {
    console.warn(
      `[Wallet Error] ${error.name}: ${error.message}`
    );

    // Ignore common "not really an error" cases
    /*if (
      error.message.toLowerCase().includes("cancel") ||
      error.message.toLowerCase().includes("rejected") ||
      error.message.toLowerCase().includes("declined")
    ) {
      return;
    }*/

    setWalletError(error);
  }, []);

  return (
    <>
      {/* Error Toast */}
      {walletError && (
        <AlertDialog open={!!walletError}>
  <AlertDialogContent>
    <AlertDialogHeader>
      <AlertDialogTitle>
        Wallet Connection Error
      </AlertDialogTitle>

      <AlertDialogDescription>
        {walletError?.message}<br />
        Please make sure that the appropriate wallet extension is installed and that you have granted the necessary permissions to connect. If the issue persists, try refreshing the page or checking your wallet's settings.
      </AlertDialogDescription>
    </AlertDialogHeader>

    <AlertDialogFooter>
      <AlertDialogAction onClick={() => setWalletError(null)}>
        OK
      </AlertDialogAction>
    </AlertDialogFooter>
  </AlertDialogContent>
</AlertDialog>
      )}

      <RpcContext.Provider
        value={{
          endpoint,
          setEndpoint,
          networkName,
        }}
      >
        <ConnectionProvider
          endpoint={endpoint}
          config={{ commitment: "confirmed", disableRetryOnRateLimit: true }}
        >
          <WalletProvider
            wallets={wallets}
            autoConnect
            onError={handleWalletError}
          >
            <WalletModalProvider>
              {mounted ? (
                <WalletStateGuard>
                  {children}
                </WalletStateGuard>
              ) : (
                <div className="flex min-h-screen items-center justify-center text-slate-500">
                  Loading wallet provider...
                </div>
              )}
            </WalletModalProvider>
          </WalletProvider>
        </ConnectionProvider>
      </RpcContext.Provider>
    </>
  );
};