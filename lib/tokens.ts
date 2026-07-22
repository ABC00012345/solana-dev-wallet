import type { SolanaCluster } from "./solanaApi";

// Wrapped SOL mint — used by Jupiter and by anything that needs a real mint
// address for SOL (e.g. quote/swap APIs). Views that track native SOL as a
// wallet balance (not an SPL token account) still represent it internally
// with a "native" sentinel — see WalletView/SendView — since most wallets
// don't hold an actual wSOL token account.
export const WRAPPED_SOL_MINT = "So11111111111111111111111111111111111111112";

export interface KnownToken {
  symbol: string;
  name: string;
  mintAddress: string; // always the real mint — never "native"
  decimals: number;
  coingeckoId?: string;
}

// Single source of truth for token metadata, shared by WalletView, SendView,
// and SwapView (previously duplicated three times with drift risk).
export const KNOWN_TOKENS: KnownToken[] = [
  { symbol: "SOL", name: "Solana", mintAddress: WRAPPED_SOL_MINT, decimals: 9, coingeckoId: "solana" },
  { symbol: "USDC", name: "USD Coin", mintAddress: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", decimals: 6, coingeckoId: "usd-coin" },
  { symbol: "BONK", name: "Bonk", mintAddress: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263", decimals: 5, coingeckoId: "bonk" },
  { symbol: "JUP", name: "Jupiter", mintAddress: "JUPyiwrYJFskUPFiGDWYCwbV4yBLPVPui4548pdP37C", decimals: 6, coingeckoId: "jupiter-exchange-solana" },
  { symbol: "RAY", name: "Raydium", mintAddress: "4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R", decimals: 6, coingeckoId: "raydium" },
];

export function findKnownToken(mintAddress: string): KnownToken | undefined {
  return KNOWN_TOKENS.find((t) => t.mintAddress === mintAddress);
}

export function resolveCluster(networkName: string): SolanaCluster {
  const n = networkName.toLowerCase();
  if (n.includes("devnet")) return "devnet";
  if (n.includes("testnet")) return "testnet";
  return "mainnet-beta";
}

function explorerClusterParam(networkName: string): string {
  const n = networkName.toLowerCase();
  if (n.includes("devnet")) return "?cluster=devnet";
  if (n.includes("testnet")) return "?cluster=testnet";
  return "";
}

export function getExplorerUrl(
  networkName: string,
  path: string,
  type: "account" | "tx" = "account"
): string {
  return `https://solscan.io/${type}/${path}${explorerClusterParam(networkName)}`;
}

/**
 * Converts a human-entered decimal amount into base units (lamports/atoms)
 * without floating-point rounding drift. `Math.round(amount * 10**decimals)`
 * can misround amounts like 1.005 because 1.005 isn't exactly representable
 * as a float — risky for a wallet where this determines how much gets sent.
 * Works from the fixed decimal string instead.
 */
export function toBaseUnits(amount: number, decimals: number): bigint {
  const fixed = amount.toFixed(decimals);
  const negative = fixed.startsWith("-");
  const unsigned = negative ? fixed.slice(1) : fixed;
  const [whole, frac = ""] = unsigned.split(".");
  const paddedFrac = frac.padEnd(decimals, "0").slice(0, decimals);
  const digits = `${whole}${paddedFrac}`.replace(/^0+(?=\d)/, "");
  const value = BigInt(digits || "0");
  return negative ? -value : value;
}