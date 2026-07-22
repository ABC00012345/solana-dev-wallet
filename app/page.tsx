"use client"

import { Sidebar } from "@/components/sidebar";
import { FaucetView } from "@/components/views/faucet";
import { ReceiveView } from "@/components/views/receive";
import { SendView } from "@/components/views/send";
import { SwapView } from "@/components/views/swap";
import { WalletView } from "@/components/views/wallet";
import Image from "next/image";
import { useState } from "react";

export default function Home() {

  const [activeTab, setActiveTab] = useState("wallet");

  return (
    <>
    <div className="flex min-h-screen bg-slate-950 text-slate-100">
    <Sidebar activeTab={activeTab} setActiveTab={setActiveTab} />
    
    <main className="p-8 flex-1 max-w-5xl">
      {activeTab === "wallet" && <div><WalletView /></div>}
      {activeTab === "send" && <div><SendView /></div>}
      {activeTab === "receive" && <div><ReceiveView /></div>}
      {activeTab === "swap" && <div><SwapView /></div>}
      {activeTab === "faucet" && <div><FaucetView /></div>}
      {activeTab === "inspector" && <div>Live Raw JSON-RPC Inspector</div>}
    </main>
    </div>
    </>
  );
}
