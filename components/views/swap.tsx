"use client";

import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { LAMPORTS_PER_SOL, VersionedTransaction } from "@solana/web3.js";
import { useRpc } from "@/providers/SolanaProvider";
import {
  Repeat,
  ArrowUpDown,
  Wallet,
  Server,
  ChevronDown,
  ChevronUp,
  Settings2,
  RefreshCw,
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  Loader2,
  Info,
  Ban,
  ListChecks,
  Code2,
  History,
  Clock,
} from "lucide-react";
import { getBalance, getParsedTokenAccountsByOwner } from "@/lib/solanaApi";
import {
  KNOWN_TOKENS,
  findKnownToken,
  resolveCluster,
  getExplorerUrl as buildExplorerUrl,
  toBaseUnits,
} from "@/lib/tokens";

// Jupiter's free tier — no API key needed, rate-limited by IP.
// For higher limits, get a key at https://portal.jup.ag and switch to
// https://api.jup.ag/swap/v1 with an `Authorization` header.
const JUP_BASE = "https://lite-api.jup.ag/swap/v1";

interface TokenEntry {
  mintAddress: string;
  symbol: string;
  name: string;
  decimals: number;
  balance: number;
}

interface RoutePlanStep {
  swapInfo: {
    ammKey: string;
    label: string;
    inputMint: string;
    outputMint: string;
    inAmount: string;
    outAmount: string;
    feeAmount: string;
    feeMint: string;
  };
  percent: number;
}

interface QuoteResponse {
  inputMint: string;
  inAmount: string;
  outputMint: string;
  outAmount: string;
  otherAmountThreshold: string;
  slippageBps: number;
  priceImpactPct: string;
  routePlan: RoutePlanStep[];
  contextSlot?: number;
  timeTaken?: number;
}

type SwapStep = "idle" | "swapping" | "confirming" | "success" | "error";

interface SwapLogEntry {
  signature: string;
  inputSymbol: string;
  outputSymbol: string;
  inAmount: string;
  outAmount: string;
  priceImpactPct: string;
  timestamp: number;
  status: "confirmed" | "failed";
  slot: number | null;
}

const SLIPPAGE_PRESETS_BPS = [10, 50, 100, 300]; // 0.1%, 0.5%, 1%, 3%
const PRIORITY_LEVELS = ["medium", "high", "veryHigh"] as const;

export function SwapView() {
  const { connection } = useConnection();
  const { publicKey, sendTransaction } = useWallet();
  const { networkName } = useRpc();

  const cluster = useMemo(() => resolveCluster(networkName), [networkName]);
  const isMainnet = networkName.toLowerCase().includes("mainnet");

  const [ownedTokens, setOwnedTokens] = useState<TokenEntry[]>([]);
  const [loadingTokens, setLoadingTokens] = useState(false);
  const [tokensError, setTokensError] = useState<string | null>(null);

  const [inputToken, setInputToken] = useState<TokenEntry>({ ...KNOWN_TOKENS[0], balance: 0 });
  const [outputToken, setOutputToken] = useState<TokenEntry>({ ...KNOWN_TOKENS[2], balance: 0 }); // BONK by default
  const [inputMenuOpen, setInputMenuOpen] = useState(false);
  const [outputMenuOpen, setOutputMenuOpen] = useState(false);
  const inputMenuRef = useRef<HTMLDivElement>(null);
  const outputMenuRef = useRef<HTMLDivElement>(null);

  const [amount, setAmount] = useState("");

  // Options
  const [showOptions, setShowOptions] = useState(false);
  const [slippageBps, setSlippageBps] = useState(50);
  const [customSlippage, setCustomSlippage] = useState("");
  const [onlyDirectRoutes, setOnlyDirectRoutes] = useState(false);
  const [restrictIntermediateTokens, setRestrictIntermediateTokens] = useState(true);
  const [priorityLevel, setPriorityLevel] = useState<(typeof PRIORITY_LEVELS)[number]>("medium");

  // Quote
  const [quote, setQuote] = useState<QuoteResponse | null>(null);
  const [loadingQuote, setLoadingQuote] = useState(false);
  const [quoteError, setQuoteError] = useState("");
  const [showRaw, setShowRaw] = useState(false);

  // Execution
  const [step, setStep] = useState<SwapStep>("idle");
  const [errorMessage, setErrorMessage] = useState("");
  const [simulation, setSimulation] = useState<{ err: any; logs: string[] | null } | null>(null);
  const [lastResult, setLastResult] = useState<SwapLogEntry | null>(null);
  const [swapLog, setSwapLog] = useState<SwapLogEntry[]>([]);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (inputMenuRef.current && !inputMenuRef.current.contains(e.target as Node)) setInputMenuOpen(false);
      if (outputMenuRef.current && !outputMenuRef.current.contains(e.target as Node)) setOutputMenuOpen(false);
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const fetchOwnedTokens = useCallback(async () => {
    if (!publicKey) return;
    setLoadingTokens(true);
    setTokensError(null);
    try {
      const pubkeyStr = publicKey.toBase58();
      const [lamports, tokenAccounts] = await Promise.all([
        getBalance(pubkeyStr, cluster),
        getParsedTokenAccountsByOwner(pubkeyStr, cluster),
      ]);

      const sol: TokenEntry = { ...KNOWN_TOKENS[0], balance: lamports / LAMPORTS_PER_SOL };

      const splEntries: TokenEntry[] = tokenAccounts
        .map((acc) => {
          const parsed = acc.account.data.parsed.info;
          const amt = parsed.tokenAmount;
          const known = findKnownToken(parsed.mint);
          return {
            mintAddress: parsed.mint,
            symbol: known?.symbol || `${parsed.mint.slice(0, 4)}…${parsed.mint.slice(-4)}`,
            name: known?.name || "Unknown Token",
            decimals: amt.decimals,
            balance: amt.uiAmount || 0,
          };
        })
        .filter((t) => t.balance > 0);

      const owned = [sol, ...splEntries];
      setOwnedTokens(owned);

      // refresh balances on currently selected tokens
      setInputToken((prev) => {
        const match = owned.find((t) => t.mintAddress === prev.mintAddress);
        return match ? { ...prev, balance: match.balance } : prev;
      });
      setOutputToken((prev) => {
        const match = owned.find((t) => t.mintAddress === prev.mintAddress);
        return match ? { ...prev, balance: match.balance } : prev;
      });
    } catch (e: any) {
      console.error("Failed to fetch owned tokens:", e);
      setOwnedTokens([]);
      setInputToken((prev) => ({ ...prev, balance: 0 }));
      setOutputToken((prev) => ({ ...prev, balance: 0 }));
      setTokensError(
        /403|forbidden/i.test(e?.message || "")
          ? "RPC blocked this request (403) — balances may be stale. Configure a dedicated RPC for Mainnet."
          : /503|unavailable/i.test(e?.message || "")
          ? "RPC temporarily unavailable (503) — balances may be stale."
          : "Failed to refresh balances."
      );
    } finally {
      setLoadingTokens(false);
    }
  }, [publicKey, cluster]);

  useEffect(() => {
    if (publicKey) fetchOwnedTokens();
    else setOwnedTokens([]);
  }, [publicKey, fetchOwnedTokens]);

  // Picker list: what you own (with real balances) first, then any known
  // token you don't currently hold (balance 0) so you can still select it —
  // e.g. as a swap destination.
  const pickerTokens: TokenEntry[] = [
    ...ownedTokens,
    ...KNOWN_TOKENS.filter((k) => !ownedTokens.some((o) => o.mintAddress === k.mintAddress)).map((k) => ({
      ...k,
      balance: 0,
    })),
  ];

  const effectiveSlippageBps = customSlippage.trim() ? Math.round(parseFloat(customSlippage) * 100) : slippageBps;

  const fetchQuote = useCallback(async () => {
    if (!isMainnet) return;
    const parsedAmount = parseFloat(amount);
    if (!amount || isNaN(parsedAmount) || parsedAmount <= 0) {
      setQuote(null);
      setQuoteError("");
      return;
    }
    if (inputToken.mintAddress === outputToken.mintAddress) {
      setQuote(null);
      setQuoteError("Input and output tokens must be different.");
      return;
    }
    if (!effectiveSlippageBps || isNaN(effectiveSlippageBps) || effectiveSlippageBps <= 0) {
      setQuoteError("Enter a valid slippage.");
      return;
    }

    setLoadingQuote(true);
    setQuoteError("");
    try {
      const rawAmount = toBaseUnits(parsedAmount, inputToken.decimals);
      const params = new URLSearchParams({
        inputMint: inputToken.mintAddress,
        outputMint: outputToken.mintAddress,
        amount: rawAmount.toString(),
        slippageBps: String(effectiveSlippageBps),
        onlyDirectRoutes: String(onlyDirectRoutes),
        restrictIntermediateTokens: String(restrictIntermediateTokens),
      });

      const res = await fetch(`${JUP_BASE}/quote?${params.toString()}`);
      if (!res.ok) {
        const body = await res.text();
        throw new Error(`Quote request failed (HTTP ${res.status}): ${body.slice(0, 200)}`);
      }
      const data = await res.json();
      if (data.error) throw new Error(data.error);
      setQuote(data);
    } catch (e: any) {
      console.error("Quote fetch failed:", e);
      setQuoteError(e.message || "Failed to fetch quote.");
      setQuote(null);
    } finally {
      setLoadingQuote(false);
    }
  }, [amount, inputToken, outputToken, effectiveSlippageBps, onlyDirectRoutes, restrictIntermediateTokens, isMainnet]);

  // Debounced auto-quote whenever inputs change
  useEffect(() => {
    const t = setTimeout(fetchQuote, 500);
    return () => clearTimeout(t);
  }, [fetchQuote]);

  const handleFlip = () => {
    setInputToken(outputToken);
    setOutputToken(inputToken);
    setAmount("");
    setQuote(null);
  };

  const handleSetMax = () => {
    const reserve = inputToken.mintAddress === KNOWN_TOKENS[0].mintAddress ? 0.005 : 0;
    setAmount(Math.max(0, inputToken.balance - reserve).toString());
  };

  // Include the cluster in explorer links — previously this always linked to
  // Mainnet Solscan even when connected to Devnet/Testnet.
  const getExplorerUrl = (signature: string) => buildExplorerUrl(networkName, signature, "tx");

  const handleSwap = async () => {
    if (!publicKey || !quote || !isMainnet) return;
    setStep("swapping");
    setErrorMessage("");
    setSimulation(null);

    try {
      const swapRes = await fetch(`${JUP_BASE}/swap`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          quoteResponse: quote,
          userPublicKey: publicKey.toBase58(),
          wrapAndUnwrapSol: true,
          dynamicComputeUnitLimit: true,
          prioritizationFeeLamports: {
            priorityLevelWithMaxLamports: { priorityLevel, maxLamports: 1_000_000 },
          },
        }),
      });

      if (!swapRes.ok) {
        const body = await swapRes.text();
        throw new Error(`Swap build failed (HTTP ${swapRes.status}): ${body.slice(0, 300)}`);
      }

      const { swapTransaction, lastValidBlockHeight } = await swapRes.json();
      const txBuffer = Buffer.from(swapTransaction, "base64");
      const transaction = VersionedTransaction.deserialize(txBuffer);

      // Simulate before asking the wallet to sign, so failures show up with logs
      try {
        const sim = await connection.simulateTransaction(transaction, { sigVerify: false });
        setSimulation({ err: sim.value.err, logs: sim.value.logs });
      } catch (simErr: any) {
        setSimulation({ err: simErr.message || "Simulation unavailable", logs: null });
      }

      const signature = await sendTransaction(transaction, connection);
      setStep("confirming");

      const confirmation = await connection.confirmTransaction(
        {
          signature,
          blockhash: transaction.message.recentBlockhash,
          lastValidBlockHeight: lastValidBlockHeight ?? (await connection.getBlockHeight()) + 150,
        },
        "confirmed"
      );

      if (confirmation.value.err) {
        throw new Error("Swap transaction landed but failed to confirm.");
      }

      const record: SwapLogEntry = {
        signature,
        inputSymbol: inputToken.symbol,
        outputSymbol: outputToken.symbol,
        inAmount: (parseFloat(quote.inAmount) / 10 ** inputToken.decimals).toString(),
        outAmount: (parseFloat(quote.outAmount) / 10 ** outputToken.decimals).toString(),
        priceImpactPct: quote.priceImpactPct,
        timestamp: Date.now(),
        status: "confirmed",
        slot: confirmation.context.slot,
      };

      setLastResult(record);
      setSwapLog((prev) => [record, ...prev]);
      setStep("success");
      setAmount("");
      setQuote(null);
      fetchOwnedTokens();
    } catch (error: any) {
      console.error("Swap failed:", error);
      const logs = error?.logs || error?.transactionLogs || null;
      const msg = [error.message, logs ? `Logs:\n${logs.join("\n")}` : null].filter(Boolean).join("\n\n");
      setErrorMessage(msg || "Swap failed. Please try again.");
      setSwapLog((prev) => [
        {
          signature: "",
          inputSymbol: inputToken.symbol,
          outputSymbol: outputToken.symbol,
          inAmount: amount,
          outAmount: "--",
          priceImpactPct: "--",
          timestamp: Date.now(),
          status: "failed",
          slot: null,
        },
        ...prev,
      ]);
      setStep("error");
    }
  };

  if (!publicKey) {
    return (
      <div className="flex flex-col items-center justify-center py-20 px-4 text-center border border-slate-800 border-dashed rounded-2xl bg-slate-900/50">
        <Wallet className="w-12 h-12 text-slate-500 mb-4" />
        <h2 className="text-xl font-bold text-slate-200 mb-2">Wallet Disconnected</h2>
        <p className="text-sm text-slate-400">Connect your wallet to swap tokens.</p>
      </div>
    );
  }

  const outAmountDisplay = quote ? parseFloat(quote.outAmount) / 10 ** outputToken.decimals : null;
  const minReceivedDisplay = quote ? parseFloat(quote.otherAmountThreshold) / 10 ** outputToken.decimals : null;
  const priceImpact = quote ? parseFloat(quote.priceImpactPct) : null;

  return (
    <div className="max-w-xl mx-auto space-y-6">
      <div>
        <h2 className="text-2xl font-bold text-slate-100 flex items-center gap-2">
          <Repeat className="w-6 h-6 text-purple-400" />
          Swap
        </h2>
        <p className="text-sm text-slate-400 mt-1">
          Swap between SOL and SPL tokens using Jupiter's aggregated liquidity.
        </p>
      </div>

      {/* Always-visible connection banner */}
      <div className="p-3 bg-slate-900 border border-slate-800 rounded-lg flex items-center gap-2.5 text-xs text-slate-400 font-mono">
        <Server className="w-3.5 h-3.5 text-purple-400 shrink-0" />
        <span className="truncate">{connection.rpcEndpoint}</span>
        <span className="ml-auto shrink-0 px-2 py-0.5 rounded bg-slate-800 text-slate-300 uppercase text-[10px] font-bold">
          {networkName}
        </span>
      </div>

      {tokensError && (
        <div className="p-3 bg-red-950/50 border border-red-900/50 rounded-lg flex items-start gap-2.5 text-xs text-red-300">
          <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
          {tokensError}
        </div>
      )}

      {!isMainnet && (
        <div className="p-4 bg-red-950/40 border border-red-900/50 rounded-xl flex items-start gap-3">
          <Ban className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
          <div>
            <h4 className="text-sm font-bold text-red-300">Swaps only work on Mainnet</h4>
            <p className="text-xs text-red-400/80 mt-1">
              Jupiter aggregates liquidity from mainnet DEXs only — there's no real liquidity to
              route through on {networkName}. Switch your RPC connection to Mainnet to swap.
            </p>
          </div>
        </div>
      )}

      {/* Swap Card */}
      <div className={`p-6 bg-slate-900 border border-slate-800 rounded-xl space-y-2 ${!isMainnet ? "opacity-50 pointer-events-none" : ""}`}>
        {/* Input Token */}
        <div className="p-4 bg-slate-950 border border-slate-800 rounded-xl space-y-2">
          <div className="flex justify-between items-center">
            <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider">You Pay</span>
            <span className="text-xs text-slate-500 font-mono flex items-center gap-1">
              {loadingTokens && <RefreshCw className="w-3 h-3 animate-spin" />}
              Balance: {inputToken.balance.toFixed(Math.min(4, inputToken.decimals))}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="number"
              step="any"
              min="0"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0.00"
              className="flex-1 bg-transparent text-2xl font-bold text-slate-100 placeholder-slate-700 focus:outline-none font-mono min-w-0"
            />
            <button
              type="button"
              onClick={handleSetMax}
              className="px-2 py-1 text-[10px] font-bold uppercase bg-slate-800 hover:bg-slate-700 text-purple-400 rounded transition shrink-0"
            >
              Max
            </button>
            <TokenPicker
              token={inputToken}
              tokens={pickerTokens}
              isOpen={inputMenuOpen}
              setIsOpen={setInputMenuOpen}
              menuRef={inputMenuRef}
              onSelect={(t) => {
                setInputToken(t);
                setInputMenuOpen(false);
              }}
            />
          </div>
        </div>

        {/* Flip */}
        <div className="flex justify-center -my-1 relative z-10">
          <button
            type="button"
            onClick={handleFlip}
            className="p-2 bg-slate-800 border-4 border-slate-900 hover:bg-slate-700 rounded-lg text-purple-400 transition"
          >
            <ArrowUpDown className="w-4 h-4" />
          </button>
        </div>

        {/* Output Token */}
        <div className="p-4 bg-slate-950 border border-slate-800 rounded-xl space-y-2">
          <div className="flex justify-between items-center">
            <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider">You Receive</span>
            <span className="text-xs text-slate-500 font-mono">
              Balance: {outputToken.balance.toFixed(Math.min(4, outputToken.decimals))}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex-1 text-2xl font-bold text-slate-100 font-mono min-w-0 truncate">
              {loadingQuote ? (
                <Loader2 className="w-5 h-5 animate-spin text-slate-600" />
              ) : outAmountDisplay !== null ? (
                outAmountDisplay.toLocaleString(undefined, { maximumFractionDigits: 6 })
              ) : (
                <span className="text-slate-700">0.00</span>
              )}
            </div>
            <TokenPicker
              token={outputToken}
              tokens={pickerTokens}
              isOpen={outputMenuOpen}
              setIsOpen={setOutputMenuOpen}
              menuRef={outputMenuRef}
              onSelect={(t) => {
                setOutputToken(t);
                setOutputMenuOpen(false);
              }}
            />
          </div>
        </div>

        {quoteError && (
          <div className="p-3 bg-red-950/50 border border-red-900/50 rounded-lg flex items-start gap-2.5 mt-2">
            <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
            <p className="text-xs text-red-300">{quoteError}</p>
          </div>
        )}

        {/* Options */}
        <div className="pt-2">
          <button
            type="button"
            onClick={() => setShowOptions((v) => !v)}
            className="flex items-center gap-1.5 text-xs text-slate-400 hover:text-slate-200 transition"
          >
            <Settings2 className="w-3.5 h-3.5" />
            Options
            {showOptions ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>

          {showOptions && (
            <div className="mt-3 space-y-4 p-4 bg-slate-950 border border-slate-800 rounded-lg">
              <div className="space-y-2">
                <label className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">
                  Slippage Tolerance
                </label>
                <div className="flex gap-2">
                  {SLIPPAGE_PRESETS_BPS.map((bps) => (
                    <button
                      key={bps}
                      type="button"
                      onClick={() => {
                        setSlippageBps(bps);
                        setCustomSlippage("");
                      }}
                      className={`flex-1 py-1.5 text-xs font-bold rounded-lg border transition ${
                        !customSlippage && slippageBps === bps
                          ? "bg-purple-600 border-purple-500 text-white"
                          : "bg-slate-900 border-slate-800 text-slate-300 hover:bg-slate-800"
                      }`}
                    >
                      {(bps / 100).toFixed(bps % 100 === 0 ? 0 : 1)}%
                    </button>
                  ))}
                  <input
                    type="number"
                    step="any"
                    min="0"
                    value={customSlippage}
                    onChange={(e) => setCustomSlippage(e.target.value)}
                    placeholder="Custom %"
                    className="w-20 bg-slate-900 border border-slate-800 rounded-lg px-2 text-xs text-slate-200 placeholder-slate-600 focus:outline-none focus:border-purple-500 transition font-mono"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <label className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">
                  Priority Fee Level
                </label>
                <div className="flex gap-2">
                  {PRIORITY_LEVELS.map((level) => (
                    <button
                      key={level}
                      type="button"
                      onClick={() => setPriorityLevel(level)}
                      className={`flex-1 py-1.5 text-xs font-bold rounded-lg border transition capitalize ${
                        priorityLevel === level
                          ? "bg-purple-600 border-purple-500 text-white"
                          : "bg-slate-900 border-slate-800 text-slate-300 hover:bg-slate-800"
                      }`}
                    >
                      {level}
                    </button>
                  ))}
                </div>
              </div>

              <label className="flex items-center justify-between text-xs text-slate-300 cursor-pointer">
                <span>Only direct routes (no multi-hop)</span>
                <input
                  type="checkbox"
                  checked={onlyDirectRoutes}
                  onChange={(e) => setOnlyDirectRoutes(e.target.checked)}
                  className="w-3.5 h-3.5 accent-purple-600"
                />
              </label>
              <label className="flex items-center justify-between text-xs text-slate-300 cursor-pointer">
                <span>Restrict to liquid intermediate tokens</span>
                <input
                  type="checkbox"
                  checked={restrictIntermediateTokens}
                  onChange={(e) => setRestrictIntermediateTokens(e.target.checked)}
                  className="w-3.5 h-3.5 accent-purple-600"
                />
              </label>
            </div>
          )}
        </div>

        {/* Quote Details */}
        {quote && (
          <div className="mt-3 p-4 bg-slate-950 border border-slate-800 rounded-lg space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-bold text-slate-300 flex items-center gap-1.5">
                <ListChecks className="w-3.5 h-3.5 text-purple-400" /> Quote Details
              </h4>
              <button type="button" onClick={fetchQuote} className="text-slate-500 hover:text-slate-300 transition">
                <RefreshCw className={`w-3.5 h-3.5 ${loadingQuote ? "animate-spin" : ""}`} />
              </button>
            </div>
            <dl className="text-xs font-mono space-y-1.5">
              <Row
                label="Rate"
                value={`1 ${inputToken.symbol} ≈ ${(
                  (parseFloat(quote.outAmount) / 10 ** outputToken.decimals) /
                  (parseFloat(quote.inAmount) / 10 ** inputToken.decimals)
                ).toLocaleString(undefined, { maximumFractionDigits: 6 })} ${outputToken.symbol}`}
              />
              <Row
                label="Minimum Received"
                value={`${minReceivedDisplay?.toLocaleString(undefined, { maximumFractionDigits: 6 })} ${outputToken.symbol}`}
              />
              <Row
                label="Price Impact"
                value={`${priceImpact !== null ? (priceImpact * 100).toFixed(4) : "--"}%`}
              />
              <Row label="Slippage" value={`${(effectiveSlippageBps / 100).toFixed(2)}%`} />
              {quote.contextSlot && <Row label="Context Slot" value={String(quote.contextSlot)} />}
            </dl>

            {priceImpact !== null && priceImpact > 0.01 && (
              <div className="p-2.5 bg-amber-950/30 border border-amber-900/50 rounded-lg text-[11px] text-amber-300 flex items-start gap-2">
                <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                High price impact ({(priceImpact * 100).toFixed(2)}%) — this trade will noticeably move the price.
              </div>
            )}

            <div>
              <span className="text-[10px] text-slate-500 uppercase tracking-wider font-semibold">Route</span>
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                {quote.routePlan.map((step, i) => (
                  <div key={i} className="flex items-center gap-1.5">
                    <span className="px-2 py-1 bg-slate-900 border border-slate-800 rounded text-[10px] text-slate-300">
                      {step.swapInfo.label} <span className="text-slate-500">({step.percent}%)</span>
                    </span>
                    {i < quote.routePlan.length - 1 && <ArrowUpDown className="w-3 h-3 text-slate-700 rotate-90" />}
                  </div>
                ))}
              </div>
            </div>

            <button
              type="button"
              onClick={() => setShowRaw((v) => !v)}
              className="flex items-center gap-1.5 text-[11px] text-slate-500 hover:text-slate-300 transition"
            >
              <Code2 className="w-3 h-3" />
              {showRaw ? "Hide raw quote JSON" : "Show raw quote JSON"}
            </button>
            {showRaw && (
              <pre className="p-2.5 bg-slate-900 border border-slate-800 rounded-lg text-[10px] text-slate-500 whitespace-pre-wrap break-all max-h-40 overflow-y-auto">
                {JSON.stringify(quote, null, 2)}
              </pre>
            )}
          </div>
        )}

        {simulation && (
          <div
            className={`mt-2 p-3 rounded-lg border text-xs ${
              simulation.err
                ? "bg-red-950/40 border-red-900/50 text-red-300"
                : "bg-emerald-950/30 border-emerald-900/50 text-emerald-300"
            }`}
          >
            <p className="font-semibold mb-1">Simulation: {simulation.err ? "would fail" : "would succeed"}</p>
            {simulation.logs && (
              <pre className="whitespace-pre-wrap break-all text-[10px] text-slate-400 max-h-28 overflow-y-auto">
                {simulation.logs.join("\n")}
              </pre>
            )}
          </div>
        )}

        {step === "error" && errorMessage && (
          <div className="p-3 bg-red-950/50 border border-red-900/50 rounded-lg flex items-start gap-2.5 mt-2">
            <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
            <pre className="text-xs text-red-300 whitespace-pre-wrap break-all">{errorMessage}</pre>
          </div>
        )}

        {step === "success" && lastResult && (
          <div className="p-4 bg-emerald-950/30 border border-emerald-900/50 rounded-lg space-y-2 mt-2">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
              <h4 className="text-sm font-bold text-emerald-400">
                Swapped {lastResult.inAmount} {lastResult.inputSymbol} → {lastResult.outAmount} {lastResult.outputSymbol}
              </h4>
            </div>
            <a
              href={getExplorerUrl(lastResult.signature)}
              target="_blank"
              rel="noopener noreferrer"
              className="ml-6 inline-flex items-center gap-1.5 text-xs text-emerald-400 hover:text-emerald-300 bg-emerald-950/50 px-3 py-1.5 rounded-md transition"
            >
              View on Explorer <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        )}

        <button
          type="button"
          onClick={handleSwap}
          disabled={!quote || step === "swapping" || step === "confirming" || !isMainnet}
          className={`w-full mt-3 py-3.5 rounded-lg font-bold flex items-center justify-center gap-2 transition ${
            !quote || step === "swapping" || step === "confirming" || !isMainnet
              ? "bg-slate-800 text-slate-500 cursor-not-allowed"
              : "bg-purple-600 hover:bg-purple-700 text-white shadow-lg shadow-purple-900/20"
          }`}
        >
          {step === "swapping" || step === "confirming" ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              {step === "swapping" ? "Building & signing..." : "Confirming..."}
            </>
          ) : (
            <>
              <Repeat className="w-4 h-4" /> Swap
            </>
          )}
        </button>

        <p className="text-[10px] text-slate-500 flex items-start gap-1 pt-1">
          <Info className="w-3 h-3 shrink-0 mt-0.5" />
          Quotes come from Jupiter's free public API and are indicative until you confirm — the
          actual output can differ slightly by the time the transaction lands, bounded by your
          slippage setting.
        </p>
      </div>

      {/* Swap Log */}
      {swapLog.length > 0 && (
        <div className="p-5 bg-slate-900 border border-slate-800 rounded-xl space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-300 flex items-center gap-2">
              <History className="w-4 h-4 text-purple-400" /> Swap Log
            </h3>
            <span className="text-xs text-slate-500">This session</span>
          </div>
          <div className="space-y-2.5">
            {swapLog.map((entry, i) => {
              const formattedTime = new Date(entry.timestamp).toLocaleString(undefined, {
                month: "short",
                day: "numeric",
                hour: "2-digit",
                minute: "2-digit",
              });
              return (
                <div
                  key={`${entry.signature || "failed"}-${i}`}
                  className="flex flex-col sm:flex-row sm:items-center justify-between p-3 bg-slate-950 border border-slate-800/80 hover:border-slate-700/80 rounded-lg text-xs transition gap-2"
                >
                  <div className="flex items-center gap-2.5 truncate">
                    <span
                      className={`px-2 py-0.5 text-[10px] font-bold uppercase rounded ${
                        entry.status === "confirmed"
                          ? "bg-emerald-950 text-emerald-400 border border-emerald-800/60"
                          : "bg-red-950 text-red-400 border border-red-800/60"
                      }`}
                    >
                      {entry.status === "confirmed" ? "Confirmed" : "Failed"}
                    </span>
                    <span className="font-semibold text-slate-300">
                      {entry.inAmount} {entry.inputSymbol} → {entry.outAmount} {entry.outputSymbol}
                    </span>
                  </div>
                  <div className="flex items-center justify-between sm:justify-end gap-4 text-slate-500 shrink-0 font-mono">
                    <span className="flex items-center gap-1 text-[11px]">
                      <Clock className="w-3 h-3 text-slate-600" />
                      {formattedTime}
                    </span>
                    {entry.signature && (
                      <a
                        href={getExplorerUrl(entry.signature)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-purple-400 hover:text-purple-300 p-1 hover:bg-slate-900 rounded transition"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

function TokenPicker({
  token,
  tokens,
  isOpen,
  setIsOpen,
  menuRef,
  onSelect,
}: {
  token: TokenEntry;
  tokens: TokenEntry[];
  isOpen: boolean;
  setIsOpen: (v: boolean) => void;
  menuRef: React.RefObject<HTMLDivElement | null>;
  onSelect: (t: TokenEntry) => void;
}) {
  return (
    <div className="relative shrink-0" ref={menuRef}>
      <button
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        className="px-3 py-2 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg text-sm font-bold text-slate-100 flex items-center gap-1.5 transition"
      >
        {token.symbol}
        <ChevronDown className={`w-3.5 h-3.5 transition-transform ${isOpen ? "rotate-180" : ""}`} />
      </button>
      {isOpen && (
        <div className="absolute top-full right-0 mt-2 w-56 bg-slate-900 border border-slate-700 rounded-xl shadow-2xl z-50 p-2 max-h-64 overflow-y-auto">
          {tokens.map((t) => (
            <button
              key={t.mintAddress}
              type="button"
              onClick={() => onSelect(t)}
              className={`w-full flex items-center justify-between px-3 py-2 text-sm rounded-lg transition ${
                token.mintAddress === t.mintAddress ? "bg-purple-600 text-white" : "text-slate-300 hover:bg-slate-800"
              }`}
            >
              <span className="flex flex-col items-start">
                <span className="font-semibold">{t.symbol}</span>
                <span className="text-[10px] opacity-70">{t.name}</span>
              </span>
              <span className="font-mono text-xs">{t.balance > 0 ? t.balance.toFixed(Math.min(4, t.decimals)) : ""}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-2">
      <dt className="text-slate-500 uppercase text-[10px] tracking-wider shrink-0">{label}</dt>
      <dd className="text-slate-300 text-right break-all">{value}</dd>
    </div>
  );
}