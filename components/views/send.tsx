"use client";

import { useState, useEffect, useRef, useMemo } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import {
  PublicKey,
  SystemProgram,
  Transaction,
  TransactionInstruction,
  LAMPORTS_PER_SOL,
} from "@solana/web3.js";
import {
  getAssociatedTokenAddress,
  createTransferInstruction,
  createAssociatedTokenAccountInstruction,
} from "@solana/spl-token";
import { useRpc } from "@/providers/SolanaProvider";
import {
  Send,
  AlertCircle,
  CheckCircle2,
  ArrowRight,
  ArrowLeft,
  Wallet,
  Loader2,
  ExternalLink,
  Server,
  Code2,
  ChevronDown,
  ChevronUp,
  ListChecks,
  MessageSquare,
  RefreshCw,
} from "lucide-react";
import {
  getBalance,
  getAccountInfo,
  getParsedTokenAccountsByOwner,
} from "@/lib/solanaApi";
import {
  KNOWN_TOKENS,
  findKnownToken,
  resolveCluster,
  getExplorerUrl as buildExplorerUrl,
  toBaseUnits,
} from "@/lib/tokens";

type Step = "form" | "review" | "sending" | "success" | "error";

// SPL mints only — SOL is represented separately below since it's a native
// balance, not an SPL token account.
const KNOWN_MINTS = KNOWN_TOKENS.filter((t) => t.symbol !== "SOL").map((t) => ({
  mintAddress: t.mintAddress,
  symbol: t.symbol,
  name: t.name,
}));

interface TokenEntry {
  mintAddress: string; // "native" for SOL
  symbol: string;
  name: string;
  decimals: number;
  balance: number;
}

const NATIVE_SOL: TokenEntry = {
  mintAddress: "native",
  symbol: "SOL",
  name: "Solana",
  decimals: 9,
  balance: 0,
};

interface PreflightInfo {
  rpcEndpoint: string;
  network: string;
  fromPubkey: string;
  toPubkey: string;
  tokenSymbol: string;
  amountDisplay: number;
  rawAmount: string; // base units, as string (could exceed Number precision for large amounts)
  recentBlockhash: string;
  lastValidBlockHeight: number;
  estimatedFeeLamports: number | null;
  willCreateRecipientAccount: boolean;
  recipientAccountRentLamports: number | null;
  memo: string | null;
  serializedTxBase64: string;
  instructions: {
    programId: string;
    keys: { pubkey: string; isSigner: boolean; isWritable: boolean }[];
    dataBase64: string;
  }[];
  simulation: {
    err: any;
    logs: string[] | null;
    unitsConsumed?: number;
  } | null;
}

interface ResultInfo {
  signature: string;
  slot: number | null;
  err: any;
  confirmationStatus: string | null;
  feeLamports: number | null;
  logs: string[] | null;
  blockTime: number | null;
}

export function SendView() {
  const { connection } = useConnection();
  const { publicKey, sendTransaction } = useWallet();
  const { networkName } = useRpc();

  const cluster = useMemo(() => resolveCluster(networkName), [networkName]);

  // Token the user is sending, and everything they hold (owned first in the picker)
  const [selectedToken, setSelectedToken] = useState<TokenEntry>(NATIVE_SOL);
  const [ownedTokens, setOwnedTokens] = useState<TokenEntry[]>([NATIVE_SOL]);
  const [loadingTokens, setLoadingTokens] = useState(false);
  const [tokensError, setTokensError] = useState<string | null>(null);
  const [isTokenMenuOpen, setIsTokenMenuOpen] = useState(false);
  const tokenMenuRef = useRef<HTMLDivElement>(null);

  const [recipient, setRecipient] = useState("");
  const [amount, setAmount] = useState("");

  const [memoEnabled, setMemoEnabled] = useState(false);
  const [memoText, setMemoText] = useState("");

  const [step, setStep] = useState<Step>("form");
  const [errorMessage, setErrorMessage] = useState("");
  const [preflight, setPreflight] = useState<PreflightInfo | null>(null);
  const [result, setResult] = useState<ResultInfo | null>(null);
  const [showRawTx, setShowRawTx] = useState(false);

  // Close token dropdown on click outside
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (tokenMenuRef.current && !tokenMenuRef.current.contains(event.target as Node)) {
        setIsTokenMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const fetchOwnedTokens = async () => {
    if (!publicKey) return;
    setLoadingTokens(true);
    setTokensError(null);
    try {
      const pubkeyStr = publicKey.toBase58();
      const [lamports, tokenAccounts] = await Promise.all([
        getBalance(pubkeyStr, cluster),
        getParsedTokenAccountsByOwner(pubkeyStr, cluster),
      ]);

      const sol: TokenEntry = { ...NATIVE_SOL, balance: lamports / LAMPORTS_PER_SOL };

      const splEntries: TokenEntry[] = tokenAccounts
        .map((acc) => {
          const parsed = acc.account.data.parsed.info;
          const amt = parsed.tokenAmount;
          const known = KNOWN_MINTS.find((k) => k.mintAddress === parsed.mint);
          return {
            mintAddress: parsed.mint,
            symbol: known?.symbol || `${parsed.mint.slice(0, 4)}…${parsed.mint.slice(-4)}`,
            name: known?.name || "Unknown Token",
            decimals: amt.decimals,
            balance: amt.uiAmount || 0,
          };
        })
        .filter((t) => t.balance > 0)
        .sort((a, b) => b.balance - a.balance);

      const nextOwned = [sol, ...splEntries];
      setOwnedTokens(nextOwned);

      // Keep selection in sync with fresh balance for whichever token is selected
      setSelectedToken((prev) => nextOwned.find((t) => t.mintAddress === prev.mintAddress) || prev);
    } catch (e: any) {
      console.error("Failed to fetch owned tokens:", e);
      // Don't leave the previous network's balance sitting on the selected
      // token — that's what was making Send look "stuck" after switching
      // networks when the new RPC rejected the request.
      setOwnedTokens((prev) => prev.map((t) => ({ ...t, balance: 0 })));
      setSelectedToken((prev) => ({ ...prev, balance: 0 }));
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
  };

  useEffect(() => {
    if (publicKey) {
      fetchOwnedTokens();
    } else {
      setOwnedTokens([NATIVE_SOL]);
      setSelectedToken(NATIVE_SOL);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [publicKey, cluster]);

  const handleSelectToken = (token: TokenEntry) => {
    setSelectedToken(token);
    setAmount("");
    setIsTokenMenuOpen(false);
  };

  const handleSetMax = () => {
    if (selectedToken.mintAddress === "native") {
      // Leave a little headroom for the network fee (~0.000005 SOL) plus,
      // if this were a token send, potential ATA rent — but for a native
      // send we only need to cover the signature fee.
      setAmount(Math.max(0, selectedToken.balance - 0.001).toString());
    } else {
      setAmount(selectedToken.balance.toString());
    }
  };

  const getExplorerUrl = (signature: string) => buildExplorerUrl(networkName, signature, "tx");

  // Step 1: validate inputs, build + simulate the tx, and show the review screen
  const handleReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!publicKey) return;
    setErrorMessage("");

    try {
      let toPubkey: PublicKey;
      try {
        toPubkey = new PublicKey(recipient);
        if (!PublicKey.isOnCurve(toPubkey.toBytes())) {
          throw new Error("Invalid address curve");
        }
      } catch {
        throw new Error("Invalid recipient Solana address.");
      }

      const parsedAmount = parseFloat(amount);
      if (isNaN(parsedAmount) || parsedAmount <= 0) {
        throw new Error("Please enter a valid amount greater than 0.");
      }
      if (parsedAmount > selectedToken.balance) {
        throw new Error(`Insufficient ${selectedToken.symbol} balance.`);
      }
      if (memoEnabled && memoText.trim().length > 0) {
        const memoBytes = new TextEncoder().encode(memoText.trim()).length;
        if (memoBytes > 566) {
          throw new Error("Memo is too long — keep it under ~566 bytes so the transaction still fits.");
        }
      }

      const instructions: TransactionInstruction[] = [];
      let willCreateRecipientAccount = false;
      let recipientAccountRentLamports: number | null = null;

      // String-safe base-units conversion — avoids float rounding drift on
      // amounts like 1.005 that Math.round(amount * 10**decimals) can mishandle.
      const rawAmount = toBaseUnits(parsedAmount, selectedToken.decimals);

      if (selectedToken.mintAddress === "native") {
        instructions.push(
          SystemProgram.transfer({
            fromPubkey: publicKey,
            toPubkey,
            lamports: Number(rawAmount),
          })
        );
      } else {
        const mintPubkey = new PublicKey(selectedToken.mintAddress);
        const fromAta = await getAssociatedTokenAddress(mintPubkey, publicKey);
        const toAta = await getAssociatedTokenAddress(mintPubkey, toPubkey);

        // Routed through the RPC proxy — a direct connection.getAccountInfo
        // call here was hitting the same 403s as the balance fetches.
        const toAtaInfo = await getAccountInfo(toAta.toBase58(), cluster);
        if (!toAtaInfo) {
          willCreateRecipientAccount = true;
          recipientAccountRentLamports = await connection.getMinimumBalanceForRentExemption(165);
          instructions.push(
            createAssociatedTokenAccountInstruction(publicKey, toAta, toPubkey, mintPubkey)
          );
        }

        instructions.push(
          createTransferInstruction(fromAta, toAta, publicKey, rawAmount)
        );
      }

      const memo = memoEnabled ? memoText.trim() : "";
      if (memo) {
        instructions.push(
          new TransactionInstruction({
            keys: [],
            programId: new PublicKey("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr"),
            data: Buffer.from(memo, "utf-8"),
          })
        );
      }

      const transaction = new Transaction().add(...instructions);

      const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash();
      transaction.recentBlockhash = blockhash;
      transaction.feePayer = publicKey;

      let estimatedFeeLamports: number | null = null;
      try {
        const message = transaction.compileMessage();
        const feeResp = await connection.getFeeForMessage(message);
        estimatedFeeLamports = feeResp?.value ?? null;
      } catch {
        estimatedFeeLamports = null;
      }

      let simulation: PreflightInfo["simulation"] = null;
      try {
        const sim = await connection.simulateTransaction(transaction);
        simulation = {
          err: sim.value.err,
          logs: sim.value.logs,
          unitsConsumed: sim.value.unitsConsumed,
        };
      } catch (simErr: any) {
        simulation = { err: simErr.message || "Simulation unavailable", logs: null };
      }

      const serializedTxBase64 = transaction
        .serialize({ requireAllSignatures: false, verifySignatures: false })
        .toString("base64");

      const decodedInstructions = transaction.instructions.map((ix) => ({
        programId: ix.programId.toBase58(),
        keys: ix.keys.map((k) => ({
          pubkey: k.pubkey.toBase58(),
          isSigner: k.isSigner,
          isWritable: k.isWritable,
        })),
        dataBase64: ix.data.toString("base64"),
      }));

      setPreflight({
        rpcEndpoint: connection.rpcEndpoint,
        network: networkName,
        fromPubkey: publicKey.toBase58(),
        toPubkey: toPubkey.toBase58(),
        tokenSymbol: selectedToken.symbol,
        amountDisplay: parsedAmount,
        rawAmount: rawAmount.toString(),
        recentBlockhash: blockhash,
        lastValidBlockHeight,
        estimatedFeeLamports,
        willCreateRecipientAccount,
        recipientAccountRentLamports,
        memo: memo || null,
        serializedTxBase64,
        instructions: decodedInstructions,
        simulation,
      });

      setStep("review");
    } catch (error: any) {
      setErrorMessage(error.message || "Failed to build transaction.");
      setStep("error");
    }
  };

  // Step 2: rebuild the same instructions from the reviewed preflight and send
  const handleConfirmSend = async () => {
    if (!publicKey || !preflight) return;
    setStep("sending");
    setErrorMessage("");

    try {
      const toPubkey = new PublicKey(preflight.toPubkey);
      const instructions: TransactionInstruction[] = [];
      const rawAmount = BigInt(preflight.rawAmount);

      if (selectedToken.mintAddress === "native") {
        instructions.push(
          SystemProgram.transfer({
            fromPubkey: publicKey,
            toPubkey,
            lamports: Number(rawAmount),
          })
        );
      } else {
        const mintPubkey = new PublicKey(selectedToken.mintAddress);
        const fromAta = await getAssociatedTokenAddress(mintPubkey, publicKey);
        const toAta = await getAssociatedTokenAddress(mintPubkey, toPubkey);

        if (preflight.willCreateRecipientAccount) {
          instructions.push(
            createAssociatedTokenAccountInstruction(publicKey, toAta, toPubkey, mintPubkey)
          );
        }
        instructions.push(createTransferInstruction(fromAta, toAta, publicKey, rawAmount));
      }

      if (preflight.memo) {
        instructions.push(
          new TransactionInstruction({
            keys: [],
            programId: new PublicKey("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr"),
            data: Buffer.from(preflight.memo, "utf-8"),
          })
        );
      }

      const transaction = new Transaction().add(...instructions);

      // Refresh blockhash right before sending in case review sat open a while
      const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash();
      transaction.recentBlockhash = blockhash;
      transaction.feePayer = publicKey;

      const signature = await sendTransaction(transaction, connection);

      const confirmation = await connection.confirmTransaction(
        { blockhash, lastValidBlockHeight, signature },
        "confirmed"
      );

      let feeLamports: number | null = null;
      let logs: string[] | null = null;
      let blockTime: number | null = null;
      try {
        const landed = await connection.getTransaction(signature, {
          commitment: "confirmed",
          maxSupportedTransactionVersion: 0,
        });
        feeLamports = landed?.meta?.fee ?? null;
        logs = landed?.meta?.logMessages ?? null;
        blockTime = landed?.blockTime ?? null;
      } catch {
        // non-fatal — the landed tx lookup can lag slightly behind confirmation
      }

      setResult({
        signature,
        slot: confirmation.context.slot,
        err: confirmation.value.err,
        confirmationStatus: confirmation.value.err ? "failed" : "confirmed",
        feeLamports,
        logs,
        blockTime,
      });

      setStep("success");
      setRecipient("");
      setAmount("");
      setMemoText("");
      setMemoEnabled(false);
      fetchOwnedTokens();
    } catch (error: any) {
      console.error("Transaction failed:", error);
      const logs = error?.logs || error?.transactionLogs || null;
      setErrorMessage(
        [error.message, logs ? `Logs:\n${logs.join("\n")}` : null]
          .filter(Boolean)
          .join("\n\n") || "Transaction failed. Please try again."
      );
      setStep("error");
    }
  };

  const reset = () => {
    setStep("form");
    setPreflight(null);
    setResult(null);
    setErrorMessage("");
  };

  if (!publicKey) {
    return (
      <div className="flex flex-col items-center justify-center py-20 px-4 text-center border border-slate-800 border-dashed rounded-2xl bg-slate-900/50">
        <Wallet className="w-12 h-12 text-slate-500 mb-4" />
        <h2 className="text-xl font-bold text-slate-200 mb-2">Wallet Disconnected</h2>
        <p className="text-sm text-slate-400">Please connect your wallet to send transactions.</p>
      </div>
    );
  }

  return (
    <div className="max-w-xl mx-auto space-y-6">
      <div>
        <h2 className="text-2xl font-bold text-slate-100 flex items-center gap-2">
          <Send className="w-6 h-6 text-purple-400" />
          Send Funds
        </h2>
        <p className="text-sm text-slate-400 mt-1">
          Transfer SOL or SPL tokens to another Solana wallet address.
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

      {/* FORM STEP */}
      {step === "form" && (
        <div className="p-6 bg-slate-900 border border-slate-800 rounded-xl">
          <form onSubmit={handleReview} className="space-y-5">
            {/* Token Selector */}
            <div className="space-y-2">
              <label className="text-xs font-semibold text-slate-400 uppercase tracking-wider">
                Asset
              </label>
              <div className="relative" ref={tokenMenuRef}>
                <button
                  type="button"
                  onClick={() => setIsTokenMenuOpen((v) => !v)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg px-4 py-3 text-sm text-slate-200 flex items-center justify-between hover:border-slate-700 transition"
                >
                  <span className="font-semibold">{selectedToken.symbol}</span>
                  <span className="flex items-center gap-2 text-slate-500 text-xs font-mono">
                    {loadingTokens ? (
                      <RefreshCw className="w-3 h-3 animate-spin" />
                    ) : (
                      `Bal: ${selectedToken.balance.toFixed(Math.min(4, selectedToken.decimals))}`
                    )}
                    <ChevronDown className={`w-4 h-4 transition-transform ${isTokenMenuOpen ? "rotate-180" : ""}`} />
                  </span>
                </button>

                {isTokenMenuOpen && (
                  <div className="absolute top-full left-0 right-0 mt-2 bg-slate-900 border border-slate-700 rounded-xl shadow-2xl z-50 p-2 max-h-64 overflow-y-auto">
                    {ownedTokens.length === 0 && (
                      <p className="text-xs text-slate-500 p-3 text-center">No tokens found in this wallet.</p>
                    )}
                    {ownedTokens.map((t) => (
                      <button
                        key={t.mintAddress}
                        type="button"
                        onClick={() => handleSelectToken(t)}
                        className={`w-full flex items-center justify-between px-3 py-2 text-sm rounded-lg transition ${
                          selectedToken.mintAddress === t.mintAddress
                            ? "bg-purple-600 text-white"
                            : "text-slate-300 hover:bg-slate-800"
                        }`}
                      >
                        <span className="flex flex-col items-start">
                          <span className="font-semibold">{t.symbol}</span>
                          <span className="text-[10px] opacity-70">{t.name}</span>
                        </span>
                        <span className="font-mono text-xs">{t.balance.toFixed(Math.min(4, t.decimals))}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Recipient Input */}
            <div className="space-y-2">
              <label className="text-xs font-semibold text-slate-400 uppercase tracking-wider">
                Recipient Address
              </label>
              <input
                type="text"
                value={recipient}
                onChange={(e) => setRecipient(e.target.value)}
                placeholder="Paste Solana address (e.g., vV12...)"
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-4 py-3 text-sm text-slate-200 placeholder-slate-600 focus:outline-none focus:border-purple-500 transition font-mono"
              />
            </div>

            {/* Amount Input */}
            <div className="space-y-2">
              <div className="flex justify-between items-center">
                <label className="text-xs font-semibold text-slate-400 uppercase tracking-wider">
                  Amount ({selectedToken.symbol})
                </label>
                <span className="text-xs text-slate-500 font-mono">
                  Balance: {selectedToken.balance.toFixed(Math.min(4, selectedToken.decimals))} {selectedToken.symbol}
                </span>
              </div>
              <div className="relative">
                <input
                  type="number"
                  step="any"
                  min="0"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder="0.00"
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg pl-4 pr-16 py-3 text-sm text-slate-200 placeholder-slate-600 focus:outline-none focus:border-purple-500 transition font-mono"
                />
                <button
                  type="button"
                  onClick={handleSetMax}
                  className="absolute right-2 top-1/2 -translate-y-1/2 px-2 py-1 text-[10px] font-bold uppercase bg-slate-800 hover:bg-slate-700 text-purple-400 rounded transition"
                >
                  Max
                </button>
              </div>
            </div>

            {/* Optional Memo */}
            <div className="space-y-2 pt-1">
              <label className="flex items-center gap-2 text-xs font-semibold text-slate-400 uppercase tracking-wider cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={memoEnabled}
                  onChange={(e) => setMemoEnabled(e.target.checked)}
                  className="w-3.5 h-3.5 accent-purple-600"
                />
                <MessageSquare className="w-3.5 h-3.5" />
                Attach a message (memo)
              </label>
              {memoEnabled && (
                <div className="space-y-1">
                  <textarea
                    value={memoText}
                    onChange={(e) => setMemoText(e.target.value)}
                    placeholder="This message is recorded on-chain and publicly visible"
                    rows={2}
                    className="w-full bg-slate-950 border border-slate-800 rounded-lg px-4 py-3 text-sm text-slate-200 placeholder-slate-600 focus:outline-none focus:border-purple-500 transition resize-none"
                  />
                  <p className="text-[10px] text-slate-500">
                    Memos are permanent and public on the Solana ledger — don't include private info.
                  </p>
                </div>
              )}
            </div>

            <button
              type="submit"
              disabled={!recipient || !amount}
              className={`w-full py-3.5 rounded-lg font-bold flex items-center justify-center gap-2 transition ${
                !recipient || !amount
                  ? "bg-slate-800 text-slate-500 cursor-not-allowed"
                  : "bg-purple-600 hover:bg-purple-700 text-white shadow-lg shadow-purple-900/20"
              }`}
            >
              Review Transaction <ArrowRight className="w-4 h-4" />
            </button>
          </form>
        </div>
      )}

      {/* REVIEW STEP */}
      {step === "review" && preflight && (
        <div className="p-6 bg-slate-900 border border-slate-800 rounded-xl space-y-4">
          <h3 className="text-sm font-bold text-slate-200 flex items-center gap-2">
            <ListChecks className="w-4 h-4 text-purple-400" /> Review before sending
          </h3>

          <dl className="text-xs font-mono space-y-2">
            <Row label="RPC Endpoint" value={preflight.rpcEndpoint} />
            <Row label="Network" value={preflight.network} />
            <Row label="From" value={preflight.fromPubkey} />
            <Row label="To" value={preflight.toPubkey} />
            <Row label="Amount" value={`${preflight.amountDisplay} ${preflight.tokenSymbol} (${preflight.rawAmount} base units)`} />
            <Row
              label="Est. Network Fee"
              value={preflight.estimatedFeeLamports !== null ? `${preflight.estimatedFeeLamports} lamports` : "unavailable"}
            />
            {preflight.willCreateRecipientAccount && (
              <Row
                label="Recipient Account Rent"
                value={`${preflight.recipientAccountRentLamports ?? "unknown"} lamports (one-time, new token account)`}
              />
            )}
            {preflight.memo && <Row label="Memo" value={preflight.memo} />}
            <Row label="Recent Blockhash" value={preflight.recentBlockhash} />
            <Row label="Valid Until Block" value={String(preflight.lastValidBlockHeight)} />
          </dl>

          {preflight.simulation && (
            <div
              className={`p-3 rounded-lg border text-xs ${
                preflight.simulation.err
                  ? "bg-red-950/40 border-red-900/50 text-red-300"
                  : "bg-emerald-950/30 border-emerald-900/50 text-emerald-300"
              }`}
            >
              <p className="font-semibold mb-1">
                Simulation: {preflight.simulation.err ? "would fail" : "would succeed"}
              </p>
              {preflight.simulation.logs && (
                <pre className="whitespace-pre-wrap break-all text-[10px] text-slate-400 max-h-32 overflow-y-auto">
                  {preflight.simulation.logs.join("\n")}
                </pre>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={() => setShowRawTx((v) => !v)}
            className="flex items-center gap-1.5 text-xs text-slate-400 hover:text-slate-200 transition"
          >
            <Code2 className="w-3.5 h-3.5" />
            {showRawTx ? "Hide raw transaction" : "Show raw transaction"}
            {showRawTx ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>

          {showRawTx && (
            <div className="space-y-3">
              <pre className="p-3 bg-slate-950 border border-slate-800 rounded-lg text-[10px] text-slate-400 whitespace-pre-wrap break-all max-h-40 overflow-y-auto">
                {preflight.serializedTxBase64}
              </pre>
              {preflight.instructions.map((ix, i) => (
                <div key={i} className="p-3 bg-slate-950 border border-slate-800 rounded-lg text-[10px] text-slate-400 space-y-1">
                  <p className="text-slate-300 font-semibold">Instruction {i}: {ix.programId}</p>
                  {ix.keys.map((k, j) => (
                    <p key={j} className="break-all">
                      {k.pubkey} {k.isSigner ? "[signer]" : ""} {k.isWritable ? "[writable]" : ""}
                    </p>
                  ))}
                  <p className="break-all">data: {ix.dataBase64}</p>
                </div>
              ))}
            </div>
          )}

          <div className="flex gap-3 pt-2">
            <button
              type="button"
              onClick={reset}
              className="flex-1 py-3 rounded-lg font-bold flex items-center justify-center gap-2 bg-slate-800 hover:bg-slate-700 text-slate-300 transition"
            >
              <ArrowLeft className="w-4 h-4" /> Back
            </button>
            <button
              type="button"
              onClick={handleConfirmSend}
              className="flex-1 py-3 rounded-lg font-bold flex items-center justify-center gap-2 bg-purple-600 hover:bg-purple-700 text-white transition"
            >
              Confirm & Send <Send className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* SENDING STEP */}
      {step === "sending" && (
        <div className="p-6 bg-slate-900 border border-slate-800 rounded-xl flex items-center justify-center gap-2 text-slate-300">
          <Loader2 className="w-4 h-4 animate-spin" /> Waiting for wallet & confirmation...
        </div>
      )}

      {/* ERROR STEP */}
      {step === "error" && (
        <div className="p-6 bg-slate-900 border border-slate-800 rounded-xl space-y-4">
          <div className="p-3 bg-red-950/50 border border-red-900/50 rounded-lg flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
            <pre className="text-xs text-red-300 whitespace-pre-wrap break-all">{errorMessage}</pre>
          </div>
          <button
            type="button"
            onClick={reset}
            className="w-full py-3 rounded-lg font-bold bg-slate-800 hover:bg-slate-700 text-slate-300 transition"
          >
            Try again
          </button>
        </div>
      )}

      {/* SUCCESS STEP */}
      {step === "success" && result && (
        <div className="p-6 bg-slate-900 border border-slate-800 rounded-xl space-y-4">
          <div className="flex flex-col items-center text-center space-y-2">
            <CheckCircle2 className="w-8 h-8 text-emerald-400" />
            <h4 className="text-sm font-bold text-emerald-400">Transaction {result.confirmationStatus}</h4>
          </div>

          <dl className="text-xs font-mono space-y-2">
            <Row label="Signature" value={result.signature} />
            <Row label="Slot" value={String(result.slot ?? "unknown")} />
            <Row label="Fee Charged" value={result.feeLamports !== null ? `${result.feeLamports} lamports` : "unknown"} />
            <Row label="Block Time" value={result.blockTime ? new Date(result.blockTime * 1000).toLocaleString() : "unknown"} />
          </dl>

          {result.logs && (
            <details className="text-xs">
              <summary className="cursor-pointer text-slate-400 hover:text-slate-200">Program logs</summary>
              <pre className="mt-2 p-3 bg-slate-950 border border-slate-800 rounded-lg text-[10px] text-slate-400 whitespace-pre-wrap break-all max-h-40 overflow-y-auto">
                {result.logs.join("\n")}
              </pre>
            </details>
          )}

          <a
            href={getExplorerUrl(result.signature)}
            target="_blank"
            rel="noopener noreferrer"
            className="w-full inline-flex items-center justify-center gap-1.5 text-xs text-emerald-400 hover:text-emerald-300 bg-emerald-950/50 px-3 py-2.5 rounded-md transition"
          >
            View on Explorer <ExternalLink className="w-3 h-3" />
          </a>
          <button
            type="button"
            onClick={reset}
            className="w-full text-xs text-slate-500 hover:text-slate-300 underline transition"
          >
            Send another
          </button>
        </div>
      )}
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-slate-500 uppercase text-[10px] tracking-wider">{label}</dt>
      <dd className="text-slate-300 break-all">{value}</dd>
    </div>
  );
}