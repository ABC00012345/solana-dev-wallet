"use client";

import { Wallet, Send, ArrowDownLeft, Droplets, Terminal } from "lucide-react";
import { NetworkSelector } from "@/components/network-selector";
import { useRpc } from "@/providers/SolanaProvider";

interface SidebarProps {
  activeTab: string;
  setActiveTab: (tab: string) => void;
}

export function Sidebar({ activeTab, setActiveTab }: SidebarProps) {
  const { networkName } = useRpc();

  const navItems = [
    { id: "wallet", label: "Wallet", icon: Wallet },
    { id: "send", label: "Send", icon: Send },
    { id: "receive", label: "Receive", icon: ArrowDownLeft },
    { id: "swap", label: "Swap", icon: Droplets },
    { id: "faucet", label: "Faucet", icon: Droplets },
    { id: "inspector", label: "RPC Logs", icon: Terminal },
  ];

  return (
    <aside className="w-64 bg-slate-900 border-r border-slate-800 flex flex-col justify-between h-screen sticky top-0 shrink-0">
      <div>
        {/* App Branding */}
        <div className="p-5 border-b border-slate-800 flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-gradient-to-tr from-purple-500 to-emerald-400 flex items-center justify-center font-bold text-slate-950">
            S
          </div>
          <div>
            <h2 className="font-bold text-sm tracking-wide text-slate-100">Solana Dev</h2>
            <p className="text-[10px] text-slate-400 font-mono">v0.1.0-alpha</p>
          </div>
        </div>

        {/* Navigation Items */}
        <nav className="p-3 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-md text-sm font-medium transition-colors ${
                  isActive
                    ? "bg-purple-600/10 text-purple-400 border border-purple-500/20"
                    : "text-slate-400 hover:text-slate-200 hover:bg-slate-800/50"
                }`}
              >
                <Icon className="w-4 h-4" />
                {item.label}
              </button>
            );
          })}
        </nav>
      </div>

      {/* Network Selector & Live Status Footer */}
      <div className="p-4 border-t border-slate-800 space-y-3">
        <div className="flex items-center justify-between text-[10px] font-bold text-slate-400 uppercase tracking-wider">
          <span>Active Network</span>
          <span className="flex items-center gap-1.5 font-normal text-emerald-400 normal-case">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
            {networkName}
          </span>
        </div>

        {/* Dropdown Selector */}
        <NetworkSelector />
      </div>
    </aside>
  );
}