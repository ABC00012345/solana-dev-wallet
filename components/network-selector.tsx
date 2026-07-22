"use client";

import { useRpc, getClusterEndpoint, ClusterType } from "@/providers/SolanaProvider";
import { Globe, ChevronDown } from "lucide-react";
import { useState, useRef, useEffect } from "react";

const NETWORKS: { id: ClusterType; label: string; badgeColor: string }[] = [
  { id: "mainnet-beta", label: "Mainnet", badgeColor: "bg-emerald-500" },
  { id: "devnet", label: "Devnet", badgeColor: "bg-purple-500" },
  { id: "testnet", label: "Testnet", badgeColor: "bg-amber-500" },
];

export function NetworkSelector() {
  const { endpoint, setEndpoint, networkName } = useRpc();
  const [isOpen, setIsOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const handleSelectNetwork = (cluster: ClusterType) => {
    const newEndpoint = getClusterEndpoint(cluster);
    setEndpoint(newEndpoint);
    setIsOpen(false);
  };

  const currentNetwork = NETWORKS.find(
    (n) => n.label.toLowerCase() === networkName.toLowerCase()
  ) || {
    id: "devnet" as ClusterType,
    label: networkName,
    badgeColor: "bg-purple-500",
  };

  return (
    <div className="relative" ref={menuRef}>
      <button
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        className="w-full flex items-center justify-between gap-2 px-3 py-2 bg-slate-900 border border-slate-800 hover:border-slate-700 rounded-lg text-xs font-semibold text-slate-200 transition"
      >
        <div className="flex items-center gap-2 truncate">
          <Globe className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          <span className="flex items-center gap-1.5 truncate">
            <span className={`w-2 h-2 rounded-full shrink-0 ${currentNetwork.badgeColor}`} />
            <span className="truncate">{networkName}</span>
          </span>
        </div>
        <ChevronDown className={`w-3.5 h-3.5 text-slate-400 shrink-0 transition-transform ${isOpen ? "rotate-180" : ""}`} />
      </button>

      {isOpen && (
        <div className="absolute bottom-full mb-2 left-0 w-full bg-slate-900 border border-slate-800 rounded-lg shadow-xl z-50 p-1 space-y-1">
          {NETWORKS.map((net) => {
            const targetUrl = getClusterEndpoint(net.id);
            const isSelected = endpoint === targetUrl || networkName.toLowerCase() === net.label.toLowerCase();
            return (
              <button
                key={net.id}
                type="button"
                onClick={() => handleSelectNetwork(net.id)}
                className={`w-full flex items-center gap-2 px-3 py-2 text-xs font-medium rounded-md transition ${
                  isSelected
                    ? "bg-slate-800 text-white"
                    : "text-slate-400 hover:text-slate-200 hover:bg-slate-950"
                }`}
              >
                <span className={`w-2 h-2 rounded-full ${net.badgeColor}`} />
                {net.label}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}