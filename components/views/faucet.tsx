"use client";

import { useState, useEffect } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { LAMPORTS_PER_SOL } from "@solana/web3.js";
import { useRpc } from "@/providers/SolanaProvider";
import {
  Droplet,
  Wallet,
  Server,
  RefreshCw,
  AlertCircle,
  CheckCircle2,
  Clock,
  ExternalLink,
  Loader2,
  Info,
  Ban,
  History,
} from "lucide-react";

type Status = "idle" | "requesting" | "confirming" | "success" | "error";

interface AirdropRecord {
  signature: string;
  amountSol: number;
  timestamp: number;
  status: "confirmed" | "failed";
  slot: number | null;
  errorMessage?: string;
}

const PRESET_AMOUNTS = [0.5, 1, 2, 5];

export function FaucetView() {
  const { connection } = useConnection();
  const { publicKey } = useWallet();
  const { networkName } = useRpc();

  const [balance, setBalance] = useState<number | null>(null);
  const [balanceLoading, setBalanceLoading] = useState(false);

  const [amount, setAmount] = useState("1");
  const [status, setStatus] = useState<Status>("idle");
  const [errorMessage, setErrorMessage] = useState("");
  const [lastResult, setLastResult] = useState<AirdropRecord | null>(null);
  const [history, setHistory] = useState<AirdropRecord[]>([]);

  const isMainnet = networkName.toLowerCase().includes("mainnet");

  const fetchBalance = async () => {
    if (!publicKey) return;
    setBalanceLoading(true);
    try {
      const lamports = await connection.getBalance(publicKey);
      setBalance(lamports / LAMPORTS_PER_SOL);
    } catch (e) {
      console.error("Failed to fetch balance:", e);
    } finally {
      setBalanceLoading(false);
    }
  };

  useEffect(() => {
    if (publicKey) {
      fetchBalance();
    } else {
      setBalance(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [publicKey, connection]);

  const getExplorerUrl = (signature: string) => {
    const clusterParam = networkName.toLowerCase().includes("devnet")
      ? "?cluster=devnet"
      : networkName.toLowerCase().includes("testnet")
      ? "?cluster=testnet"
      : "";
    return `https://solscan.io/tx/${signature}${clusterParam}`;
  };

  const handleRequestAirdrop = async () => {
    if (!publicKey || isMainnet) return;
    setErrorMessage("");

    const parsedAmount = parseFloat(amount);
    if (isNaN(parsedAmount) || parsedAmount <= 0) {
      setErrorMessage("Enter a valid amount greater than 0.");
      setStatus("error");
      return;
    }

    setStatus("requesting");
    const lamports = Math.round(parsedAmount * LAMPORTS_PER_SOL);

    try {
      const signature = await connection.requestAirdrop(publicKey, lamports);
      setStatus("confirming");

      const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash();
      const confirmation = await connection.confirmTransaction(
        { signature, blockhash, lastValidBlockHeight },
        "confirmed"
      );

      if (confirmation.value.err) {
        throw new Error("Airdrop transaction landed but failed to confirm.");
      }

      const record: AirdropRecord = {
        signature,
        amountSol: parsedAmount,
        timestamp: Date.now(),
        status: "confirmed",
        slot: confirmation.context.slot,
      };

      setLastResult(record);
      setHistory((prev) => [record, ...prev]);
      setStatus("success");
      fetchBalance();
    } catch (error: any) {
      console.error("Airdrop failed:", error);
      // Public devnet RPCs are IP-rate-limited — surface that distinctly when we can tell.
      const raw = error?.message || "Airdrop request failed.";
      const isRateLimited = /429|rate.?limit|limit reached|too many requests/i.test(raw);
      const friendly = isRateLimited
        ? "This RPC's faucet has rate-limited your IP. Try again later, request a smaller amount, or use https://faucet.solana.com directly."
        : raw;

      setErrorMessage(friendly);
      setHistory((prev) => [
        { signature: "", amountSol: parsedAmount, timestamp: Date.now(), status: "failed", slot: null, errorMessage: friendly },
        ...prev,
      ]);
      setStatus("error");
    }
  };

  if (!publicKey) {
    return (
      <div className="flex flex-col items-center justify-center py-20 px-4 text-center border border-slate-800 border-dashed rounded-2xl bg-slate-900/50">
        <Wallet className="w-12 h-12 text-slate-500 mb-4" />
        <h2 className="text-xl font-bold text-slate-200 mb-2">Wallet Disconnected</h2>
        <p className="text-sm text-slate-400">Connect your wallet to request devnet SOL.</p>
      </div>
    );
  }

  return (
    <div className="max-w-xl mx-auto space-y-6">
      <div>
        <h2 className="text-2xl font-bold text-slate-100 flex items-center gap-2">
          <Droplet className="w-6 h-6 text-purple-400" />
          Devnet Faucet
        </h2>
        <p className="text-sm text-slate-400 mt-1">Request free test SOL for development.</p>
      </div>

      {/* Always-visible connection banner */}
      <div className="p-3 bg-slate-900 border border-slate-800 rounded-lg flex items-center gap-2.5 text-xs text-slate-400 font-mono">
        <Server className="w-3.5 h-3.5 text-purple-400 shrink-0" />
        <span className="truncate">{connection.rpcEndpoint}</span>
        <span className="ml-auto shrink-0 px-2 py-0.5 rounded bg-slate-800 text-slate-300 uppercase text-[10px] font-bold">
          {networkName}
        </span>
      </div>

      {isMainnet && (
        <div className="p-4 bg-red-950/40 border border-red-900/50 rounded-xl flex items-start gap-3">
          <Ban className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
          <div>
            <h4 className="text-sm font-bold text-red-300">Faucet unavailable on Mainnet</h4>
            <p className="text-xs text-red-400/80 mt-1">
              Airdrops only work on Devnet and Testnet. Switch your RPC connection to request test SOL.
            </p>
          </div>
        </div>
      )}

      {/* Balance Card */}
      <div className="p-5 bg-slate-900 border border-slate-800 rounded-xl flex items-center justify-between">
        <div>
          <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Current Balance</span>
          <div className="text-2xl font-extrabold text-slate-100 mt-1">
            {balanceLoading ? (
              <span className="text-sm font-medium text-slate-500 flex items-center gap-2">
                <RefreshCw className="w-4 h-4 animate-spin" /> Loading...
              </span>
            ) : (
              `${balance !== null ? balance.toFixed(4) : "--"} SOL`
            )}
          </div>
        </div>
        <button
          onClick={fetchBalance}
          disabled={balanceLoading}
          title="Refresh balance"
          className="p-2.5 bg-slate-950 border border-slate-800 hover:bg-slate-800 rounded-lg text-slate-300 transition"
        >
          <RefreshCw className={`w-4 h-4 ${balanceLoading ? "animate-spin text-purple-400" : ""}`} />
        </button>
      </div>

      {/* Request Card */}
      <div className={`p-6 bg-slate-900 border border-slate-800 rounded-xl space-y-5 ${isMainnet ? "opacity-50 pointer-events-none" : ""}`}>
        <div className="space-y-2">
          <label className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Amount (SOL)</label>
          <div className="flex gap-2">
            {PRESET_AMOUNTS.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setAmount(preset.toString())}
                className={`flex-1 py-2 text-sm font-bold rounded-lg border transition ${
                  amount === preset.toString()
                    ? "bg-purple-600 border-purple-500 text-white"
                    : "bg-slate-950 border-slate-800 text-slate-300 hover:bg-slate-800"
                }`}
              >
                {preset}
              </button>
            ))}
          </div>
          <input
            type="number"
            step="any"
            min="0"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="Custom amount"
            className="w-full bg-slate-950 border border-slate-800 rounded-lg px-4 py-3 text-sm text-slate-200 placeholder-slate-600 focus:outline-none focus:border-purple-500 transition font-mono"
          />
          <p className="text-[10px] text-slate-500 flex items-start gap-1">
            <Info className="w-3 h-3 shrink-0 mt-0.5" />
            Most public devnet RPCs cap a single airdrop around 1–2 SOL and rate-limit by IP —
            larger requests are more likely to be rejected.
          </p>
        </div>

        <button
          type="button"
          onClick={handleRequestAirdrop}
          disabled={status === "requesting" || status === "confirming" || !amount}
          className={`w-full py-3.5 rounded-lg font-bold flex items-center justify-center gap-2 transition ${
            status === "requesting" || status === "confirming" || !amount
              ? "bg-slate-800 text-slate-500 cursor-not-allowed"
              : "bg-purple-600 hover:bg-purple-700 text-white shadow-lg shadow-purple-900/20"
          }`}
        >
          {status === "requesting" || status === "confirming" ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              {status === "requesting" ? "Requesting airdrop..." : "Confirming..."}
            </>
          ) : (
            <>
              <Droplet className="w-4 h-4" /> Request Airdrop
            </>
          )}
        </button>

        {status === "error" && errorMessage && (
          <div className="p-3 bg-red-950/50 border border-red-900/50 rounded-lg flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
            <p className="text-xs text-red-300">{errorMessage}</p>
          </div>
        )}

        {status === "success" && lastResult && (
          <div className="p-4 bg-emerald-950/30 border border-emerald-900/50 rounded-lg space-y-2">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
              <h4 className="text-sm font-bold text-emerald-400">
                {lastResult.amountSol} SOL received
              </h4>
            </div>
            <dl className="text-xs font-mono space-y-1.5 pl-6">
              <Row label="Signature" value={lastResult.signature} />
              <Row label="Slot" value={String(lastResult.slot ?? "unknown")} />
            </dl>
            <a
              href={getExplorerUrl(lastResult.signature)}
              target="_blank"
              rel="noopener noreferrer"
              className="ml-6 inline-flex items-center gap-1.5 text-xs text-emerald-400 hover:text-emerald-300 bg-emerald-950/50 px-3 py-1.5 rounded-md mt-1 transition"
            >
              View on Explorer <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        )}
      </div>

      {/* Request History */}
      {history.length > 0 && (
        <div className="p-5 bg-slate-900 border border-slate-800 rounded-xl space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-300 flex items-center gap-2">
              <History className="w-4 h-4 text-purple-400" /> Airdrop History
            </h3>
            <span className="text-xs text-slate-500">This session</span>
          </div>

          <div className="space-y-2.5">
            {history.map((record, i) => {
              const formattedTime = new Date(record.timestamp).toLocaleString(undefined, {
                month: "short",
                day: "numeric",
                hour: "2-digit",
                minute: "2-digit",
              });

              return (
                <div
                  key={`${record.signature || "failed"}-${i}`}
                  className="flex flex-col sm:flex-row sm:items-center justify-between p-3 bg-slate-950 border border-slate-800/80 hover:border-slate-700/80 rounded-lg text-xs transition gap-2"
                >
                  <div className="flex items-center gap-2.5 truncate">
                    <span
                      className={`px-2 py-0.5 text-[10px] font-bold uppercase rounded ${
                        record.status === "confirmed"
                          ? "bg-emerald-950 text-emerald-400 border border-emerald-800/60"
                          : "bg-red-950 text-red-400 border border-red-800/60"
                      }`}
                    >
                      {record.status === "confirmed" ? "Confirmed" : "Failed"}
                    </span>
                    <span className="font-semibold text-slate-300">{record.amountSol} SOL</span>
                    {record.signature && (
                      <span className="font-mono text-slate-500 truncate max-w-[140px] sm:max-w-[220px]">
                        {record.signature}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-4 text-slate-500 shrink-0 font-mono">
                    <span className="flex items-center gap-1 text-[11px]">
                      <Clock className="w-3 h-3 text-slate-600" />
                      {formattedTime}
                    </span>
                    {record.signature && (
                      <a
                        href={getExplorerUrl(record.signature)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-purple-400 hover:text-purple-300 p-1 hover:bg-slate-900 rounded transition"
                        title="View on Explorer"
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

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex gap-2">
      <dt className="text-slate-500 uppercase text-[10px] tracking-wider shrink-0">{label}:</dt>
      <dd className="text-slate-300 break-all">{value}</dd>
    </div>
  );
}