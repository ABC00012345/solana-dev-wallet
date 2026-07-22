"use client";

import { useState, useEffect, useRef } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { PublicKey, Keypair } from "@solana/web3.js";
import { QRCodeCanvas } from "qrcode.react";
import { useRpc } from "@/providers/SolanaProvider";
import {
  QrCode,
  Copy,
  Check,
  ExternalLink,
  Wallet,
  Server,
  ChevronDown,
  SlidersHorizontal,
  Download,
  Shuffle,
  X,
  Info,
} from "lucide-react";
import {
  KNOWN_TOKENS,
  findKnownToken,
  resolveCluster,
  getExplorerUrl as buildExplorerUrl,
  toBaseUnits,
} from "@/lib/tokens";


interface TokenOption {
  symbol: string;
  name: string;
  mintAddress?: string; // undefined = native SOL
}

function buildSolanaPayUri(params: {
  recipient: string;
  amount?: string;
  splToken?: string;
  reference?: string;
  label?: string;
  message?: string;
  memo?: string;
}) {
  const query = new URLSearchParams();
  if (params.amount) query.set("amount", params.amount);
  if (params.splToken) query.set("spl-token", params.splToken);
  if (params.reference) query.set("reference", params.reference);
  if (params.label) query.set("label", params.label);
  if (params.message) query.set("message", params.message);
  if (params.memo) query.set("memo", params.memo);
  const qs = query.toString();
  return `solana:${params.recipient}${qs ? `?${qs}` : ""}`;
}

export function ReceiveView() {
  const { connection } = useConnection();
  const { publicKey, wallet } = useWallet();
  const { networkName } = useRpc();

  const [copiedAddress, setCopiedAddress] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  // Payment request builder (off by default = plain address QR)
  const [requestMode, setRequestMode] = useState(false);
  const [selectedToken, setSelectedToken] = useState<TokenOption>(KNOWN_TOKENS[0]);
  const [customMint, setCustomMint] = useState("");
  const [isTokenMenuOpen, setIsTokenMenuOpen] = useState(false);
  const tokenMenuRef = useRef<HTMLDivElement>(null);

  const [amount, setAmount] = useState("");
  const [label, setLabel] = useState("");
  const [message, setMessage] = useState("");
  const [memo, setMemo] = useState("");
  const [reference, setReference] = useState("");

  const qrCanvasRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (tokenMenuRef.current && !tokenMenuRef.current.contains(event.target as Node)) {
        setIsTokenMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  if (!publicKey) {
    return (
      <div className="flex flex-col items-center justify-center py-20 px-4 text-center border border-slate-800 border-dashed rounded-2xl bg-slate-900/50">
        <Wallet className="w-12 h-12 text-slate-500 mb-4" />
        <h2 className="text-xl font-bold text-slate-200 mb-2">Wallet Disconnected</h2>
        <p className="text-sm text-slate-400">Connect your wallet to view your receive address.</p>
      </div>
    );
  }

  const address = publicKey.toBase58();
  const mintForUri = customMint.trim() || selectedToken.mintAddress;
  const tokenLabel = customMint.trim()
    ? `Custom (${customMint.trim().slice(0, 4)}...${customMint.trim().slice(-4)})`
    : selectedToken.symbol;

  const uri = requestMode
    ? buildSolanaPayUri({
        recipient: address,
        amount: amount.trim() || undefined,
        splToken: mintForUri,
        reference: reference.trim() || undefined,
        label: label.trim() || undefined,
        message: message.trim() || undefined,
        memo: memo.trim() || undefined,
      })
    : `solana:${address}`;

  const getExplorerUrl = (path: string) => {
    const clusterParam = networkName.toLowerCase().includes("devnet")
      ? "?cluster=devnet"
      : networkName.toLowerCase().includes("testnet")
      ? "?cluster=testnet"
      : "";
    return `https://solscan.io/account/${path}${clusterParam}`;
  };

  const copyToClipboard = async (text: string, which: "address" | "link") => {
    await navigator.clipboard.writeText(text);
    if (which === "address") {
      setCopiedAddress(true);
      setTimeout(() => setCopiedAddress(false), 2000);
    } else {
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    }
  };

  const generateReference = () => {
    // A reference key is just a public key embedded in the payment URI
    // good for later looking up the resulting transaction with getSignaturesForAddress.
    // No private key is needed or kept — it's discarded immediately.
    const kp = Keypair.generate();
    setReference(kp.publicKey.toBase58());
  };

  const downloadQr = () => {
    const canvas = qrCanvasRef.current?.querySelector("canvas");
    if (!canvas) return;
    const url = canvas.toDataURL("image/png");
    const link = document.createElement("a");
    link.href = url;
    link.download = `solana-receive-${address.slice(0, 8)}.png`;
    link.click();
  };

  return (
    <div className="max-w-xl mx-auto space-y-6">
      <div>
        <h2 className="text-2xl font-bold text-slate-100 flex items-center gap-2">
          <QrCode className="w-6 h-6 text-purple-400" />
          Receive Funds
        </h2>
        <p className="text-sm text-slate-400 mt-1">
          Share your address or generate a payment request for others to scan.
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

      {/* QR + Address Card */}
      <div className="p-6 bg-slate-900 border border-slate-800 rounded-xl space-y-5">
        <div className="flex flex-col items-center">
          <div ref={qrCanvasRef} className="p-4 bg-white rounded-xl">
            <QRCodeCanvas value={uri} size={220} level="M" includeMargin={false} />
          </div>
          {wallet?.adapter.icon && (
            <img
              src={wallet.adapter.icon}
              alt={wallet.adapter.name}
              className="w-8 h-8 rounded-full -mt-6 ring-4 ring-slate-900 bg-slate-900"
            />
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={downloadQr}
            className="flex-1 py-2.5 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 transition"
          >
            <Download className="w-3.5 h-3.5" /> Save QR
          </button>
          <button
            type="button"
            onClick={() => copyToClipboard(uri, "link")}
            className="flex-1 py-2.5 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 transition"
          >
            {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            {copiedLink ? "Copied" : "Copy Link"}
          </button>
        </div>

        <div className="p-4 bg-slate-950 border border-slate-800 rounded-lg flex items-center justify-between gap-4">
          <div className="truncate">
            <span className="text-xs text-slate-500 font-medium block">Your Address</span>
            <span className="text-xs font-mono text-slate-200 truncate">{address}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => copyToClipboard(address, "address")}
              className="p-2 bg-slate-900 border border-slate-800 hover:bg-slate-800 rounded-lg text-slate-300 text-xs flex items-center gap-1.5 transition"
            >
              {copiedAddress ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            </button>
            <a
              href={getExplorerUrl(address)}
              target="_blank"
              rel="noopener noreferrer"
              className="p-2 bg-slate-900 border border-slate-800 hover:bg-slate-800 rounded-lg text-slate-300 text-xs flex items-center gap-1.5 transition"
            >
              <ExternalLink className="w-3.5 h-3.5 text-purple-400" />
            </a>
          </div>
        </div>
      </div>

      {/* Payment Request Builder Toggle */}
      <div className="p-5 bg-slate-900 border border-slate-800 rounded-xl space-y-4">
        <button
          type="button"
          onClick={() => setRequestMode((v) => !v)}
          className="w-full flex items-center justify-between"
        >
          <span className="text-sm font-bold text-slate-200 flex items-center gap-2">
            <SlidersHorizontal className="w-4 h-4 text-purple-400" /> Request a specific payment
          </span>
          <ChevronDown className={`w-4 h-4 text-slate-400 transition-transform ${requestMode ? "rotate-180" : ""}`} />
        </button>

        {requestMode && (
          <div className="space-y-4 pt-2 border-t border-slate-800">
            {/* Token Selector */}
            <div className="space-y-2">
              <label className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Token</label>
              <div className="relative" ref={tokenMenuRef}>
                <button
                  type="button"
                  onClick={() => setIsTokenMenuOpen((v) => !v)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg px-4 py-2.5 text-sm text-slate-200 flex items-center justify-between hover:border-slate-700 transition"
                >
                  <span className="font-semibold">{tokenLabel}</span>
                  <ChevronDown className={`w-4 h-4 text-slate-500 transition-transform ${isTokenMenuOpen ? "rotate-180" : ""}`} />
                </button>
                {isTokenMenuOpen && (
                  <div className="absolute top-full left-0 right-0 mt-2 bg-slate-900 border border-slate-700 rounded-xl shadow-2xl z-50 p-2">
                    {KNOWN_TOKENS.map((t) => (
                      <button
                        key={t.symbol}
                        type="button"
                        onClick={() => {
                          setSelectedToken(t);
                          setCustomMint("");
                          setIsTokenMenuOpen(false);
                        }}
                        className={`w-full flex items-center justify-between px-3 py-2 text-sm rounded-lg transition ${
                          !customMint && selectedToken.symbol === t.symbol
                            ? "bg-purple-600 text-white"
                            : "text-slate-300 hover:bg-slate-800"
                        }`}
                      >
                        <span className="font-semibold">{t.symbol}</span>
                        <span className="text-[10px] opacity-70">{t.name}</span>
                      </button>
                    ))}
                    <div className="p-2 pt-3 border-t border-slate-800 mt-1">
                      <input
                        type="text"
                        placeholder="Or paste a custom mint address..."
                        value={customMint}
                        onChange={(e) => setCustomMint(e.target.value)}
                        className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-200 placeholder-slate-600 focus:outline-none focus:border-purple-500 transition font-mono"
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Amount */}
            <div className="space-y-2">
              <label className="text-xs font-semibold text-slate-400 uppercase tracking-wider">
                Amount <span className="normal-case text-slate-600">(optional)</span>
              </label>
              <input
                type="number"
                step="any"
                min="0"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="Leave blank to let the sender choose"
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-4 py-2.5 text-sm text-slate-200 placeholder-slate-600 focus:outline-none focus:border-purple-500 transition font-mono"
              />
            </div>

            {/* Label */}
            <div className="space-y-2">
              <label className="text-xs font-semibold text-slate-400 uppercase tracking-wider">
                Label <span className="normal-case text-slate-600">(who's requesting)</span>
              </label>
              <input
                type="text"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="e.g. Coffee Shop"
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-4 py-2.5 text-sm text-slate-200 placeholder-slate-600 focus:outline-none focus:border-purple-500 transition"
              />
            </div>

            {/* Message */}
            <div className="space-y-2">
              <label className="text-xs font-semibold text-slate-400 uppercase tracking-wider">
                Message <span className="normal-case text-slate-600">(shown to the sender)</span>
              </label>
              <input
                type="text"
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="e.g. Thanks for your order #1234"
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-4 py-2.5 text-sm text-slate-200 placeholder-slate-600 focus:outline-none focus:border-purple-500 transition"
              />
            </div>

            {/* Memo */}
            <div className="space-y-2">
              <label className="text-xs font-semibold text-slate-400 uppercase tracking-wider">
                Memo <span className="normal-case text-slate-600">(recorded on-chain)</span>
              </label>
              <input
                type="text"
                value={memo}
                onChange={(e) => setMemo(e.target.value)}
                placeholder="e.g. invoice-1234"
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-4 py-2.5 text-sm text-slate-200 placeholder-slate-600 focus:outline-none focus:border-purple-500 transition font-mono"
              />
            </div>

            {/* Reference */}
            <div className="space-y-2">
              <label className="text-xs font-semibold text-slate-400 uppercase tracking-wider">
                Reference Key <span className="normal-case text-slate-600">(for tracking payment)</span>
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={reference}
                  onChange={(e) => setReference(e.target.value)}
                  placeholder="Generate a key to look up this payment later"
                  className="flex-1 bg-slate-950 border border-slate-800 rounded-lg px-4 py-2.5 text-xs text-slate-200 placeholder-slate-600 focus:outline-none focus:border-purple-500 transition font-mono"
                />
                <button
                  type="button"
                  onClick={generateReference}
                  title="Generate a random reference key"
                  className="px-3 bg-slate-800 hover:bg-slate-700 rounded-lg text-slate-300 transition"
                >
                  <Shuffle className="w-3.5 h-3.5" />
                </button>
                {reference && (
                  <button
                    type="button"
                    onClick={() => setReference("")}
                    title="Clear"
                    className="px-3 bg-slate-800 hover:bg-slate-700 rounded-lg text-slate-300 transition"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              <p className="text-[10px] text-slate-500 flex items-start gap-1">
                <Info className="w-3 h-3 shrink-0 mt-0.5" />
                No private key involved — this is a throwaway public key embedded in the
                transaction so you can later find it via getSignaturesForAddress.
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Decoded Request Info */}
      <div className="p-5 bg-slate-900 border border-slate-800 rounded-xl space-y-3">
        <h3 className="text-sm font-bold text-slate-200 flex items-center gap-2">
          <Info className="w-4 h-4 text-purple-400" /> What this QR encodes
        </h3>
        <dl className="text-xs font-mono space-y-2">
          <Row label="Recipient" value={address} />
          <Row label="Network" value={networkName} />
          <Row label="Token" value={requestMode ? tokenLabel : "SOL (default)"} />
          {requestMode && amount.trim() && <Row label="Requested Amount" value={amount.trim()} />}
          {requestMode && label.trim() && <Row label="Label" value={label.trim()} />}
          {requestMode && message.trim() && <Row label="Message" value={message.trim()} />}
          {requestMode && memo.trim() && <Row label="Memo" value={memo.trim()} />}
          {requestMode && reference.trim() && <Row label="Reference" value={reference.trim()} />}
        </dl>
        <div className="pt-2 border-t border-slate-800">
          <span className="text-[10px] text-slate-500 uppercase tracking-wider font-semibold">Raw URI</span>
          <pre className="mt-1 p-3 bg-slate-950 border border-slate-800 rounded-lg text-[10px] text-slate-400 whitespace-pre-wrap break-all">
            {uri}
          </pre>
        </div>
        <p className="text-[10px] text-slate-500">
          Not every wallet app supports Solana Pay request parameters (amount, label, memo, etc.) or
          non-mainnet clusters — a plain address QR works everywhere as a fallback.
        </p>
      </div>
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