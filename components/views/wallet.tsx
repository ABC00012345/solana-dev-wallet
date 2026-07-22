"use client";

import { useEffect, useState, useMemo, useRef } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { WalletMultiButton } from "@solana/wallet-adapter-react-ui";
import { LAMPORTS_PER_SOL, PublicKey } from "@solana/web3.js";
import { useRpc } from "@/providers/SolanaProvider";
import { 
  Wallet, RefreshCw, Unplug, LogOut, Copy, Check, 
  ExternalLink, History, ShieldCheck, TrendingUp, TrendingDown, 
  Activity, Clock, AlertCircle, Search, ChevronDown 
} from "lucide-react";
import {
  getBalance,
  getAccountInfo,
  getSignaturesForAddress,
  getParsedTokenAccountsByOwner,
  type RpcAccountInfo,
  type SolanaCluster,
} from "@/lib/solanaApi";

interface RecentTx {
  signature: string;
  slot: number;
  err: any;
  blockTime?: number | null;
}

type Timeframe = "24h" | "7d" | "30d" | "3m" | "6m" | "1y" | "forever";

interface TokenOption {
  symbol: string;
  name: string;
  coingeckoId?: string;
  mintAddress?: string;
}

interface OwnedTokenSummary {
  mintAddress: string; // "native" for SOL
  symbol: string;
  name: string;
  balance: number;
  decimals: number;
  isKnown: boolean;
}

const POPULAR_TOKENS: TokenOption[] = [
  { symbol: "SOL", name: "Solana", coingeckoId: "solana" },
  { symbol: "USDC", name: "USD Coin", coingeckoId: "usd-coin", mintAddress: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v" },
  { symbol: "BONK", name: "Bonk", coingeckoId: "bonk", mintAddress: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263" },
  { symbol: "JUP", name: "Jupiter", coingeckoId: "jupiter-exchange-solana", mintAddress: "JUPyiwrYJFskUPFiGDWYCwbV4yBLPVPui4548pdP37C" },
  { symbol: "RAY", name: "Raydium", coingeckoId: "raydium", mintAddress: "4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R" },
];

const TIMEFRAMES: { label: string; value: Timeframe; days: string }[] = [
  { label: "24h", value: "24h", days: "1" },
  { label: "7d", value: "7d", days: "7" },
  { label: "30d", value: "30d", days: "30" },
  { label: "3m", value: "3m", days: "90" },
  { label: "6m", value: "6m", days: "180" },
  { label: "1y", value: "1y", days: "365" },
  { label: "All", value: "forever", days: "max" },
];

const CACHE_TTL_MS = 5 * 60 * 1000;

// Dynamic precision formatter to prevent $0.00 on micro-cap tokens
const formatValue = (val: number | null, isCurrency = false) => {
  if (val === null) return "--";
  if (val === 0) return isCurrency ? "$0.00" : "0";
  
  if (isCurrency) {
    if (val < 0.01 && val > -0.01) {
      return new Intl.NumberFormat("en-US", {
        style: "currency",
        currency: "USD",
        maximumSignificantDigits: 4,
      }).format(val);
    }
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: "USD",
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(val);
  }

  // Non-currency balances (e.g. 0.0000045 tokens)
  if (val < 0.01 && val > -0.01) {
    return new Intl.NumberFormat("en-US", {
      maximumSignificantDigits: 4,
    }).format(val);
  }
  return new Intl.NumberFormat("en-US", {
    maximumFractionDigits: 4,
  }).format(val);
};

export function WalletView() {
  const { publicKey, wallet, disconnect } = useWallet();
  const { networkName } = useRpc();

  // Derived from the RPC provider's networkName — updates automatically
  // whenever NetworkSelector calls setEndpoint().
  const cluster: SolanaCluster = useMemo(() => {
    const n = networkName.toLowerCase();
    if (n.includes("devnet")) return "devnet";
    if (n.includes("testnet")) return "testnet";
    return "mainnet-beta";
  }, [networkName]);

  // Wallet Base State
  const [accountInfo, setAccountInfo] = useState<RpcAccountInfo | null>(null);
  const [recentTxs, setRecentTxs] = useState<RecentTx[]>([]);
  const [loadingBase, setLoadingBase] = useState(false);
  const [copied, setCopied] = useState(false);

  // Coin Selection & Balance
  const [selectedToken, setSelectedToken] = useState<TokenOption>(POPULAR_TOKENS[0]);
  const [customContract, setCustomContract] = useState("");
  const [activeContract, setActiveContract] = useState<string | null>(null);
  const [balance, setBalance] = useState<number | null>(null);
  const [balanceLoading, setBalanceLoading] = useState(false);
  const [balanceError, setBalanceError] = useState<string | null>(null);

  // Tokens the wallet actually holds — shown as priority in the picker
  const [ownedTokens, setOwnedTokens] = useState<OwnedTokenSummary[]>([]);
  const [loadingOwnedTokens, setLoadingOwnedTokens] = useState(false);

  // Dropdown UI State
  const [isCoinMenuOpen, setIsCoinMenuOpen] = useState(false);
  const coinMenuRef = useRef<HTMLDivElement>(null);

  // Market & Interactive Chart State
  const [timeframe, setTimeframe] = useState<Timeframe>("7d");
  const [rawPrices, setRawPrices] = useState<[number, number][]>([]);
  const [loadingChart, setLoadingChart] = useState(false);
  const [chartError, setChartError] = useState<string | null>(null);
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const priceCache = useRef<Record<string, { data: [number, number][]; timestamp: number }>>({});

  // Close dropdown on click outside
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (coinMenuRef.current && !coinMenuRef.current.contains(event.target as Node)) {
        setIsCoinMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // 1. Fetch Wallet Generic Data (via server-side RPC proxy)
  const fetchBaseWalletData = async () => {
    if (!publicKey) return;
    setLoadingBase(true);
    try {
      const pubkeyStr = publicKey.toBase58();
      const [info, signatures] = await Promise.all([
        getAccountInfo(pubkeyStr, cluster),
        getSignaturesForAddress(pubkeyStr, cluster, 8),
      ]);

      setAccountInfo(info);
      setRecentTxs(
        signatures.map((s) => ({
          signature: s.signature,
          slot: s.slot,
          err: s.err,
          blockTime: s.blockTime,
        }))
      );
    } catch (e) {
      console.error("Failed to fetch base wallet metrics:", e);
    } finally {
      setLoadingBase(false);
    }
  };

  // 1b. Fetch every token the wallet actually holds, for the "Your Tokens" picker section
  const fetchOwnedTokens = async () => {
    if (!publicKey) return;
    setLoadingOwnedTokens(true);
    try {
      const pubkeyStr = publicKey.toBase58();
      const [lamports, tokenAccounts] = await Promise.all([
        getBalance(pubkeyStr, cluster),
        getParsedTokenAccountsByOwner(pubkeyStr, cluster), // defaults to the SPL Token program
      ]);

      const solEntry: OwnedTokenSummary = {
        mintAddress: "native",
        symbol: "SOL",
        name: "Solana",
        balance: lamports / LAMPORTS_PER_SOL,
        decimals: 9,
        isKnown: true,
      };

      const splEntries: OwnedTokenSummary[] = tokenAccounts
        .map((acc) => {
          const parsed = acc.account.data.parsed.info;
          const amt = parsed.tokenAmount;
          const known = POPULAR_TOKENS.find((p) => p.mintAddress === parsed.mint);
          return {
            mintAddress: parsed.mint,
            symbol: known?.symbol || `${parsed.mint.slice(0, 4)}…${parsed.mint.slice(-4)}`,
            name: known?.name || "Unknown Token",
            balance: amt.uiAmount || 0,
            decimals: amt.decimals,
            isKnown: !!known,
          };
        })
        .filter((t) => t.balance > 0)
        .sort((a, b) => b.balance - a.balance);

      setOwnedTokens([solEntry, ...splEntries]);
    } catch (e) {
      console.error("Failed to fetch owned tokens:", e);
      // Don't leave the previous network's balances on screen — an empty
      // list plus the balance-card error above is less misleading than
      // stale Devnet amounts showing while connected to a broken Mainnet RPC.
      setOwnedTokens([]);
    } finally {
      setLoadingOwnedTokens(false);
    }
  };

  // 2. Fetch Selected Asset Balance
  const fetchTokenBalance = async () => {
    if (!publicKey) return;
    setBalanceLoading(true);
    setBalanceError(null);
    try {
      if (!activeContract && selectedToken.symbol === "SOL") {
        const lamports = await getBalance(publicKey.toBase58(), cluster);
        setBalance(lamports / LAMPORTS_PER_SOL);
      } else {
        const mintStr = activeContract || selectedToken.mintAddress;
        if (!mintStr) {
          setBalance(0);
          return;
        }

        try {
          // Validate shape before hitting the RPC proxy
          new PublicKey(mintStr);
        } catch {
          console.warn("Invalid SPL Token Mint Address.");
          setBalance(0);
          return;
        }

        try {
          const accounts = await getParsedTokenAccountsByOwner(publicKey.toBase58(), cluster, { mint: mintStr });
          if (accounts.length > 0) {
            const amount = accounts[0].account.data.parsed.info.tokenAmount.uiAmount;
            setBalance(amount || 0);
          } else {
            setBalance(0);
          }
        } catch (e: any) {
          // Gracefully handle uninitialized or mismatched network mints
          if (e.message?.includes("could not be unpacked") || e.message?.includes("Invalid param")) {
            setBalance(0); // Safely fallback to 0
          } else {
            console.error("Failed to fetch token balance:", e);
            setBalance(0);
          }
        }
      }
    } catch (e: any) {
      console.error("Failed to fetch token balance:", e);
      setBalance(null);
      setBalanceError(
        /403|forbidden/i.test(e?.message || "")
          ? "This RPC blocked the request (403). If you're on Mainnet, configure a dedicated RPC provider."
          : /503|unavailable/i.test(e?.message || "")
          ? "RPC is temporarily unavailable (503). Try refreshing."
          : "Failed to fetch balance."
      );
    } finally {
      setBalanceLoading(false);
    }
  };

  // 3. Fetch Chart Data
  const fetchMarketData = async (selectedTf: Timeframe, token: TokenOption, contractOverride?: string | null) => {
    const targetIdentifier = contractOverride || token.coingeckoId || token.symbol;
    const cacheKey = `${targetIdentifier}_${selectedTf}`;
    const cachedEntry = priceCache.current[cacheKey];

    if (cachedEntry && Date.now() - cachedEntry.timestamp < CACHE_TTL_MS) {
      setRawPrices(cachedEntry.data);
      setChartError(null);
      return;
    }

    setLoadingChart(true);
    setChartError(null);

    const tfConfig = TIMEFRAMES.find((t) => t.value === selectedTf) || TIMEFRAMES[1];
    let endpoint = "";

    if (contractOverride) {
      endpoint = `https://api.coingecko.com/api/v3/coins/solana/contract/${contractOverride}/market_chart?vs_currency=usd&days=${tfConfig.days}`;
    } else if (token.coingeckoId) {
      endpoint = `https://api.coingecko.com/api/v3/coins/${token.coingeckoId}/market_chart?vs_currency=usd&days=${tfConfig.days}`;
    } else {
      setChartError("No valid token identifier or contract address provided.");
      setLoadingChart(false);
      return;
    }

    try {
      const res = await fetch(endpoint);
      if (!res.ok) {
        if (res.status === 429) throw new Error("CoinGecko rate limit reached. Please wait a moment.");
        if (res.status === 404) throw new Error("Token data not found on CoinGecko.");
        throw new Error(`Failed to fetch price data (HTTP ${res.status}).`);
      }

      const data = await res.json();
      if (!data.prices || data.prices.length === 0) {
        throw new Error("No price history returned for this coin.");
      }

      setRawPrices(data.prices);
      priceCache.current[cacheKey] = { data: data.prices, timestamp: Date.now() };
    } catch (err: any) {
      console.error("Market data fetch error:", err);
      setChartError(err.message || "Failed to load market data.");
      setRawPrices([]);
    } finally {
      setLoadingChart(false);
    }
  };

  useEffect(() => {
    fetchMarketData(timeframe, selectedToken, activeContract);
  }, [timeframe, selectedToken, activeContract]);

  // Re-fetch wallet-level data whenever the wallet OR the active cluster changes.
  useEffect(() => {
    if (publicKey) {
      fetchBaseWalletData();
      fetchOwnedTokens();
    } else {
      setAccountInfo(null);
      setRecentTxs([]);
      setOwnedTokens([]);
    }
  }, [publicKey, cluster]);

  // Re-fetch the selected asset's balance whenever the wallet, token selection,
  // OR the active cluster changes (a token balance on Devnet is meaningless on Mainnet).
  useEffect(() => {
    setBalance(null);
    setBalanceError(null);
    if (publicKey) {
      fetchTokenBalance();
    }
  }, [publicKey, selectedToken, activeContract, cluster]);

  const handleCustomContractSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = customContract.trim();
    if (!trimmed) return;
    setActiveContract(trimmed);
    setIsCoinMenuOpen(false);
  };

  const handleSelectPopularToken = (token: TokenOption) => {
    setSelectedToken(token);
    setActiveContract(null);
    setCustomContract("");
    setIsCoinMenuOpen(false);
  };

  // Selecting from "Your Tokens": map back to a known POPULAR_TOKENS entry when
  // possible (so we get a coingeckoId for the chart), otherwise fall back to
  // treating it as a custom contract lookup.
  const handleSelectOwnedToken = (token: OwnedTokenSummary) => {
    if (token.mintAddress === "native") {
      setSelectedToken(POPULAR_TOKENS[0]);
      setActiveContract(null);
    } else {
      const known = POPULAR_TOKENS.find((p) => p.mintAddress === token.mintAddress);
      if (known) {
        setSelectedToken(known);
        setActiveContract(null);
      } else {
        setActiveContract(token.mintAddress);
      }
    }
    setCustomContract("");
    setIsCoinMenuOpen(false);
  };

  const handleRefreshAll = () => {
    fetchBaseWalletData();
    fetchTokenBalance();
    fetchOwnedTokens();
  };

  const copyAddress = () => {
    if (!publicKey) return;
    navigator.clipboard.writeText(publicKey.toBase58());
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const getExplorerUrl = (path: string, type: "account" | "tx" = "account") => {
    const clusterParam = networkName.toLowerCase().includes("devnet")
      ? "?cluster=devnet"
      : networkName.toLowerCase().includes("testnet")
      ? "?cluster=testnet"
      : "";
    return `https://solscan.io/${type}/${path}${clusterParam}`;
  };

  // Popular tokens not already covered by something the wallet holds
  const ownedSymbols = useMemo(() => new Set(ownedTokens.map((t) => t.symbol)), [ownedTokens]);
  const popularToShow = useMemo(
    () => POPULAR_TOKENS.filter((p) => !ownedSymbols.has(p.symbol)),
    [ownedSymbols]
  );

  // --- Interactive Chart Math & Coordinates ---
  const chartMetrics = useMemo(() => {
    if (rawPrices.length < 2) return null;

    const prices = rawPrices.map((p) => p[1]);
    const timestamps = rawPrices.map((p) => p[0]);

    const minPrice = Math.min(...prices);
    const maxPrice = Math.max(...prices);
    const priceRange = maxPrice - minPrice || 1;

    const startPrice = prices[0];
    const latestPrice = prices[prices.length - 1];
    const priceChange = ((latestPrice - startPrice) / startPrice) * 100;

    const width = 800;
    const height = 220;
    const padding = { top: 20, bottom: 30, left: 10, right: 75 };

    const chartW = width - padding.left - padding.right;
    const chartH = height - padding.top - padding.bottom;

    const points = rawPrices.map(([time, price], i) => {
      const x = padding.left + (i / (rawPrices.length - 1)) * chartW;
      const y = padding.top + chartH - ((price - minPrice) / priceRange) * chartH;
      return { x, y, price, time };
    });

    const pathD = `M ${points.map((p) => `${p.x},${p.y}`).join(" L ")}`;
    const areaD = `M ${padding.left},${height - padding.bottom} L ${points.map((p) => `${p.x},${p.y}`).join(" L ")} L ${width - padding.right},${height - padding.bottom} Z`;

    return {
      minPrice, maxPrice, midPrice: (maxPrice + minPrice) / 2,
      startPrice, latestPrice, priceChange,
      points, pathD, areaD,
      width, height, padding, chartW, chartH,
      startTime: timestamps[0], endTime: timestamps[timestamps.length - 1],
    };
  }, [rawPrices]);

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!svgRef.current || !chartMetrics) return;
    const rect = svgRef.current.getBoundingClientRect();
    const mouseX = e.clientX - rect.left;
    const svgX = (mouseX / rect.width) * chartMetrics.width;
    const relativeX = Math.max(0, Math.min(1, (svgX - chartMetrics.padding.left) / chartMetrics.chartW));
    const index = Math.round(relativeX * (chartMetrics.points.length - 1));
    setHoverIndex(index);
  };

  const activePoint = chartMetrics && hoverIndex !== null ? chartMetrics.points[hoverIndex] : null;
  const currentPriceDisplay = activePoint ? activePoint.price : chartMetrics?.latestPrice ?? null;
  const isPositive = (chartMetrics?.priceChange ?? 0) >= 0;

  if (!publicKey) {
    return (
      <div className="flex flex-col items-center justify-center py-20 px-4 text-center border border-slate-800 border-dashed rounded-2xl bg-slate-900/50">
        <div className="w-16 h-16 bg-slate-800 rounded-full flex items-center justify-center mb-4">
          <Unplug className="w-8 h-8 text-slate-400" />
        </div>
        <h2 className="text-xl font-bold text-slate-200 mb-2">No Wallet Connected</h2>
        <p className="text-sm text-slate-400 max-w-md mb-6">
          Connect your Solana browser extension to inspect live account metrics and transaction logs.
        </p>
        <WalletMultiButton className="!bg-purple-600 hover:!bg-purple-700 !transition-colors !rounded-lg" />
      </div>
    );
  }

  const activeCoinLabel = activeContract
    ? `Contract: ${activeContract.slice(0, 6)}...${activeContract.slice(-4)}`
    : `${selectedToken.symbol} / USD`;

  const usdBalance = balance !== null && currentPriceDisplay !== null
    ? balance * currentPriceDisplay
    : null;

  return (
    <div className="space-y-6">
      {/* Header Controls with Inline Dropdown */}
      <div className="flex items-center justify-between z-20 relative">
        <div className="flex items-center gap-3">
          {wallet?.adapter.icon && (
            <img src={wallet.adapter.icon} alt={wallet.adapter.name} className="w-7 h-7 rounded-full" />
          )}
          <div>
            <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3">
              <h2 className="text-xl font-bold flex items-center gap-2">Wallet Overview</h2>
              <div className="hidden sm:block w-px h-5 bg-slate-700"></div>
              
              {/* Coin Selector Dropdown Container */}
              <div className="relative" ref={coinMenuRef}>
                <button
                  onClick={() => setIsCoinMenuOpen(!isCoinMenuOpen)}
                  className="px-2.5 py-1.5 bg-slate-800 border border-slate-700 hover:bg-slate-700 rounded-lg text-sm font-semibold flex items-center gap-1.5 transition shadow-sm text-slate-200"
                >
                  {activeContract ? "Custom" : selectedToken.symbol}
                  <ChevronDown className={`w-3.5 h-3.5 transition-transform ${isCoinMenuOpen ? "rotate-180" : ""}`} />
                </button>

                {isCoinMenuOpen && (
                  <div className="absolute top-full left-0 mt-2 w-72 bg-slate-900 border border-slate-700 rounded-xl shadow-2xl z-50 p-4 max-h-96 overflow-y-auto">
                    <h3 className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-3">Your Tokens</h3>
                    {loadingOwnedTokens ? (
                      <div className="flex items-center gap-2 text-xs text-slate-500 mb-5">
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" /> Scanning wallet...
                      </div>
                    ) : ownedTokens.length > 0 ? (
                      <div className="space-y-1 mb-5">
                        {ownedTokens.map((t) => {
                          const isSelected = t.mintAddress === "native"
                            ? !activeContract && selectedToken.symbol === "SOL"
                            : activeContract === t.mintAddress || selectedToken.mintAddress === t.mintAddress;
                          return (
                            <button
                              key={t.mintAddress}
                              onClick={() => handleSelectOwnedToken(t)}
                              className={`w-full flex items-center justify-between px-2.5 py-1.5 text-xs rounded-lg border transition ${
                                isSelected
                                  ? "bg-purple-600 border-purple-500 text-white"
                                  : "bg-slate-950 border-slate-800 text-slate-300 hover:bg-slate-800"
                              }`}
                            >
                              <span className="flex flex-col items-start">
                                <span className="font-bold">{t.symbol}</span>
                                {!t.isKnown && <span className="text-[9px] opacity-70">{t.name}</span>}
                              </span>
                              <span className="font-mono text-[10px] opacity-80">{formatValue(t.balance, false)}</span>
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <p className="text-xs text-slate-500 mb-5">No tokens found in this wallet.</p>
                    )}

                    {popularToShow.length > 0 && (
                      <>
                        <h3 className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-3">Popular Tokens</h3>
                        <div className="flex flex-wrap gap-2 mb-5">
                          {popularToShow.map((token) => {
                            const isSelected = !activeContract && selectedToken.symbol === token.symbol;
                            return (
                              <button
                                key={token.symbol}
                                onClick={() => handleSelectPopularToken(token)}
                                className={`px-2.5 py-1 text-xs font-bold rounded-lg border transition ${
                                  isSelected
                                    ? "bg-purple-600 border-purple-500 text-white"
                                    : "bg-slate-950 border-slate-800 text-slate-300 hover:bg-slate-800"
                                }`}
                              >
                                {token.symbol}
                              </button>
                            );
                          })}
                        </div>
                      </>
                    )}

                    <h3 className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-2">Custom SPL Mint</h3>
                    <form onSubmit={handleCustomContractSubmit} className="flex gap-2">
                      <div className="relative flex-1">
                        <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          placeholder="Mint Address..."
                          value={customContract}
                          onChange={(e) => setCustomContract(e.target.value)}
                          className="w-full bg-slate-950 border border-slate-800 rounded-lg pl-8 pr-2 py-1.5 text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-purple-500 transition font-mono"
                        />
                      </div>
                      <button
                        type="submit"
                        className="px-3 py-1.5 bg-purple-600 hover:bg-purple-700 rounded-lg text-xs font-semibold text-white transition"
                      >
                        Find
                      </button>
                    </form>
                  </div>
                )}
              </div>
            </div>
            <p className="text-xs text-slate-400 mt-1 sm:mt-0">Connected via {wallet?.adapter.name || "Wallet Adapter"}</p>
          </div>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto">
          <button
            onClick={handleRefreshAll}
            disabled={loadingBase || balanceLoading}
            title="Refresh metrics"
            className="p-2 bg-slate-900 border border-slate-800 hover:bg-slate-800 rounded-lg text-slate-300 transition"
          >
            <RefreshCw className={`w-4 h-4 ${(loadingBase || balanceLoading) ? "animate-spin text-purple-400" : ""}`} />
          </button>
          <button
            onClick={disconnect}
            title="Disconnect Wallet"
            className="p-2 bg-slate-900 border border-slate-800 hover:bg-red-950/50 hover:border-red-800/80 rounded-lg text-slate-300 hover:text-red-400 transition"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Main Metrics Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Dynamic Selected Asset Card */}
        <div className="p-5 bg-slate-900 border border-slate-800 rounded-xl relative overflow-hidden">
          <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
            <Wallet className="w-4 h-4 text-purple-400" /> {activeContract ? "Custom Asset" : selectedToken.symbol} Balance
          </span>
          <div className="text-2xl font-extrabold text-slate-100 mt-2 min-h-[32px] flex items-center">
            {balanceLoading ? (
              <div className="flex items-center gap-2">
                <RefreshCw className="w-5 h-5 animate-spin text-slate-600" />
                <span className="text-sm font-medium text-slate-500">Scanning ledger...</span>
              </div>
            ) : (
              `${formatValue(balance, false)} ${activeContract ? "Tokens" : selectedToken.symbol}`
            )}
          </div>
          <p className={`text-xs font-mono mt-1 ${balanceError ? "text-red-400" : "text-slate-500"}`}>
            {balanceError
              ? balanceError
              : usdBalance !== null && !balanceLoading
              ? `≈ ${formatValue(usdBalance, true)} USD`
              : "Select price feed to convert value"}
          </p>
        </div>

        {/* On-Chain State Card */}
        <div className="p-5 bg-slate-900 border border-slate-800 rounded-xl">
          <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-emerald-400" /> On-Chain State
          </span>
          <div className="text-lg font-bold text-slate-100 mt-2 truncate">
            {accountInfo ? (accountInfo.executable ? "Smart Contract Program" : "System Account") : "Uninitialized Account"}
          </div>
          <p className="text-xs font-mono text-slate-500 mt-1 truncate">
            Owner: {accountInfo ? `${accountInfo.owner.slice(0, 10)}...` : "System Program"}
          </p>
        </div>
      </div>

      {/* Public Address Bar */}
      <div className="p-4 bg-slate-900 border border-slate-800 rounded-xl flex items-center justify-between gap-4">
        <div className="truncate">
          <span className="text-xs text-slate-500 font-medium block">Public Key (Base58)</span>
          <span className="text-xs font-mono text-slate-200 truncate">{publicKey.toBase58()}</span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={copyAddress}
            className="p-2 bg-slate-950 border border-slate-800 hover:bg-slate-800 rounded-lg text-slate-300 text-xs flex items-center gap-1.5 transition"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? "Copied" : "Copy"}
          </button>
          <a
            href={getExplorerUrl(publicKey.toBase58(), "account")}
            target="_blank"
            rel="noopener noreferrer"
            className="p-2 bg-slate-950 border border-slate-800 hover:bg-slate-800 rounded-lg text-slate-300 text-xs flex items-center gap-1.5 transition"
          >
            <ExternalLink className="w-3.5 h-3.5 text-purple-400" />
            Explorer
          </a>
        </div>
      </div>

      {/* Interactive Price Chart Section */}
      <div className="p-6 bg-slate-900 border border-slate-800 rounded-xl space-y-4 relative z-10">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider flex items-center gap-1">
                <Activity className="w-3.5 h-3.5 text-purple-400" /> {activeCoinLabel}
              </span>
              {activePoint && (
                <span className="text-[10px] font-mono bg-purple-950/80 border border-purple-800/60 text-purple-300 px-2 py-0.5 rounded">
                  {new Date(activePoint.time).toLocaleString(undefined, {
                    month: "short",
                    day: "numeric",
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </span>
              )}
            </div>
            
            <div className="flex items-baseline gap-3 mt-1">
              <span className="text-3xl font-black text-slate-100">
                {currentPriceDisplay !== null ? formatValue(currentPriceDisplay, true) : "--"}
              </span>
              {chartMetrics && (
                <span className={`text-xs font-bold px-2 py-0.5 rounded flex items-center gap-1 ${
                  isPositive 
                    ? "bg-emerald-950 text-emerald-400 border border-emerald-800/50" 
                    : "bg-red-950 text-red-400 border border-red-800/50"
                }`}>
                  {isPositive ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
                  {isPositive ? "+" : ""}{chartMetrics.priceChange.toFixed(2)}% ({timeframe})
                </span>
              )}
            </div>
          </div>

          {/* Timeframe Selector */}
          <div className="flex items-center bg-slate-950 p-1 border border-slate-800 rounded-lg self-start sm:self-auto">
            {TIMEFRAMES.map((tf) => (
              <button
                key={tf.value}
                onClick={() => setTimeframe(tf.value)}
                className={`px-2.5 py-1 text-xs font-semibold rounded-md transition ${
                  timeframe === tf.value
                    ? "bg-purple-600 text-white shadow"
                    : "text-slate-400 hover:text-slate-200 hover:bg-slate-900"
                }`}
              >
                {tf.label}
              </button>
            ))}
          </div>
        </div>

        {/* Interactive SVG Canvas / Error State */}
        <div className="relative w-full h-60 pt-2">
          {loadingChart && (
            <div className="absolute inset-0 bg-slate-900/80 backdrop-blur-xs flex items-center justify-center z-10 text-xs text-slate-400">
              <RefreshCw className="w-4 h-4 animate-spin mr-2 text-purple-400" /> Fetching market feed...
            </div>
          )}

          {chartError ? (
            <div className="w-full h-full flex flex-col items-center justify-center border border-red-900/40 bg-red-950/20 rounded-xl p-4 text-center">
              <AlertCircle className="w-8 h-8 text-red-400 mb-2" />
              <h4 className="text-sm font-semibold text-slate-200 mb-1">Unable to Load Price Feed</h4>
              <p className="text-xs text-slate-400 max-w-md">{chartError}</p>
            </div>
          ) : chartMetrics ? (
            <svg
              ref={svgRef}
              viewBox={`0 0 ${chartMetrics.width} ${chartMetrics.height}`}
              className="w-full h-full cursor-crosshair overflow-visible select-none"
              onMouseMove={handleMouseMove}
              onMouseLeave={() => setHoverIndex(null)}
            >
              <defs>
                <linearGradient id="chartGradient" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#a855f7" stopOpacity="0.3" />
                  <stop offset="100%" stopColor="#a855f7" stopOpacity="0.0" />
                </linearGradient>
              </defs>

              {/* Gridlines */}
              <line x1={chartMetrics.padding.left} y1={chartMetrics.padding.top} x2={chartMetrics.width - chartMetrics.padding.right} y2={chartMetrics.padding.top} stroke="#334155" strokeDasharray="3 3" strokeWidth="1" />
              <line x1={chartMetrics.padding.left} y1={chartMetrics.height / 2} x2={chartMetrics.width - chartMetrics.padding.right} y2={chartMetrics.height / 2} stroke="#1e293b" strokeDasharray="3 3" strokeWidth="1" />
              <line x1={chartMetrics.padding.left} y1={chartMetrics.height - chartMetrics.padding.bottom} x2={chartMetrics.width - chartMetrics.padding.right} y2={chartMetrics.height - chartMetrics.padding.bottom} stroke="#334155" strokeDasharray="3 3" strokeWidth="1" />

              {/* Y-Axis USD Labels */}
              <text x={chartMetrics.width - 5} y={chartMetrics.padding.top + 4} fill="#64748b" fontSize="10" fontFamily="monospace" textAnchor="end">
                {formatValue(chartMetrics.maxPrice, true)}
              </text>
              <text x={chartMetrics.width - 5} y={chartMetrics.height / 2 + 3} fill="#475569" fontSize="10" fontFamily="monospace" textAnchor="end">
                {formatValue(chartMetrics.midPrice, true)}
              </text>
              <text x={chartMetrics.width - 5} y={chartMetrics.height - chartMetrics.padding.bottom} fill="#64748b" fontSize="10" fontFamily="monospace" textAnchor="end">
                {formatValue(chartMetrics.minPrice, true)}
              </text>

              {/* Area & Path */}
              <path d={chartMetrics.areaD} fill="url(#chartGradient)" />
              <path d={chartMetrics.pathD} fill="none" stroke="#c084fc" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />

              {/* Hover Dot & Crosshairs */}
              {activePoint && (
                <g>
                  <line
                    x1={activePoint.x}
                    y1={chartMetrics.padding.top}
                    x2={activePoint.x}
                    y2={chartMetrics.height - chartMetrics.padding.bottom}
                    stroke="#9333ea"
                    strokeWidth="1.5"
                    strokeDasharray="4 4"
                  />
                  <line
                    x1={chartMetrics.padding.left}
                    y1={activePoint.y}
                    x2={chartMetrics.width - chartMetrics.padding.right}
                    y2={activePoint.y}
                    stroke="#9333ea"
                    strokeWidth="1"
                    strokeDasharray="2 2"
                  />
                  <circle cx={activePoint.x} cy={activePoint.y} r="7" fill="#a855f7" fillOpacity="0.4" />
                  <circle cx={activePoint.x} cy={activePoint.y} r="3.5" fill="#ffffff" stroke="#9333ea" strokeWidth="2" />
                </g>
              )}

              {/* X-Axis Date Labels */}
              <text x={chartMetrics.padding.left} y={chartMetrics.height - 8} fill="#64748b" fontSize="10" fontFamily="sans-serif">
                {new Date(chartMetrics.startTime).toLocaleDateString(undefined, { month: "short", day: "numeric" })}
              </text>
              <text x={chartMetrics.width - chartMetrics.padding.right} y={chartMetrics.height - 8} fill="#64748b" fontSize="10" fontFamily="sans-serif" textAnchor="end">
                {new Date(chartMetrics.endTime).toLocaleDateString(undefined, { month: "short", day: "numeric" })}
              </text>
            </svg>
          ) : (
            <div className="w-full h-full flex items-center justify-center text-xs text-slate-600">
              No chart data available.
            </div>
          )}
        </div>
      </div>

      {/* Transaction History */}
      <div className="p-5 bg-slate-900 border border-slate-800 rounded-xl space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-300 flex items-center gap-2">
            <History className="w-4 h-4 text-purple-400" /> Transaction History
          </h3>
          <span className="text-xs text-slate-500">Latest {recentTxs.length} activity logs</span>
        </div>

        {recentTxs.length === 0 ? (
          <p className="text-xs text-slate-500 py-4 text-center">No recent transactions found on {networkName}.</p>
        ) : (
          <div className="space-y-2.5">
            {recentTxs.map((tx) => {
              const formattedTime = tx.blockTime
                ? new Date(tx.blockTime * 1000).toLocaleString(undefined, {
                    month: "short",
                    day: "numeric",
                    hour: "2-digit",
                    minute: "2-digit",
                  })
                : "Block pending";

              return (
                <div
                  key={tx.signature}
                  className="flex flex-col sm:flex-row sm:items-center justify-between p-3 bg-slate-950 border border-slate-800/80 hover:border-slate-700/80 rounded-lg text-xs transition gap-2"
                >
                  <div className="flex items-center gap-2.5 truncate">
                    <span
                      className={`px-2 py-0.5 text-[10px] font-bold uppercase rounded ${
                        tx.err
                          ? "bg-red-950 text-red-400 border border-red-800/60"
                          : "bg-emerald-950 text-emerald-400 border border-emerald-800/60"
                      }`}
                    >
                      {tx.err ? "Failed" : "Success"}
                    </span>
                    <span className="font-mono text-slate-300 truncate max-w-[220px] sm:max-w-[320px]">
                      {tx.signature}
                    </span>
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-4 text-slate-500 shrink-0 font-mono">
                    <span className="flex items-center gap-1 text-[11px]">
                      <Clock className="w-3 h-3 text-slate-600" />
                      {formattedTime}
                    </span>
                    <span className="text-[11px] text-slate-600">Slot #{tx.slot.toLocaleString()}</span>
                    <a
                      href={getExplorerUrl(tx.signature, "tx")}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-purple-400 hover:text-purple-300 p-1 hover:bg-slate-900 rounded transition"
                      title="View on Explorer"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}