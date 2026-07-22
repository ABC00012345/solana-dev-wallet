import { NextResponse } from "next/server";

const CLUSTER_ENDPOINTS: Record<string, string> = {
  "mainnet-beta": "https://api.mainnet-beta.solana.com",
  mainnet: "https://api.mainnet-beta.solana.com",
  devnet: "https://api.devnet.solana.com",
  testnet: "https://api.testnet.solana.com",
};

function resolveEndpoint(cluster: string | null): string | null {
  if (!cluster) return CLUSTER_ENDPOINTS["mainnet-beta"];
  const normalized = cluster.toLowerCase();
  return CLUSTER_ENDPOINTS[normalized] ?? null;
}

export async function POST(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const cluster = searchParams.get("cluster");
    const endpoint = resolveEndpoint(cluster);

    if (!endpoint) {
      return NextResponse.json(
        { error: `Unknown cluster "${cluster}". Use mainnet-beta, devnet, or testnet.` },
        { status: 400 }
      );
    }

    const body = await request.json();

    const solanaResponse = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });

    if (!solanaResponse.ok) {
      const text = await solanaResponse.text().catch(() => "");
      console.error(`Solana RPC (${cluster ?? "mainnet-beta"}) non-OK response:`, solanaResponse.status, text);
      return NextResponse.json(
        { error: `RPC upstream error (${solanaResponse.status})` },
        { status: solanaResponse.status }
      );
    }

    const data = await solanaResponse.json();
    return NextResponse.json(data);
  } catch (error) {
    console.error("Solana RPC proxy error:", error);
    return NextResponse.json(
      { error: "Failed to communicate with Solana RPC" },
      { status: 500 }
    );
  }
}