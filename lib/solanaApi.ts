import { logRpcStart, logRpcSettle } from "@/lib/rpcLogStore";

export type SolanaCluster = "mainnet-beta" | "devnet" | "testnet";

interface RpcRequest {
  jsonrpc: string;
  id: number;
  method: string;
  params: any[];
}

async function rpcCall<T>(
  method: string,
  params: any[],
  cluster: SolanaCluster
): Promise<T> {
  const logId = logRpcStart(method, params, cluster);
  const startedAt = Date.now();

  try {
    const response = await fetch(`/api/solana?cluster=${cluster}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method,
        params,
      } as RpcRequest),
    });

    if (!response.ok) {
      const errData = await response.json().catch(() => ({}));
      const message = errData.error || `HTTP error ${response.status}`;
      logRpcSettle(logId, {
        status: "error",
        error: message,
        durationMs: Date.now() - startedAt,
      });
      throw new Error(message);
    }

    const data = await response.json();

    if (data.error) {
      const message = `Solana RPC Error: ${data.error.message}`;
      logRpcSettle(logId, {
        status: "error",
        error: message,
        durationMs: Date.now() - startedAt,
      });
      throw new Error(message);
    }

    logRpcSettle(logId, {
      status: "success",
      result: data.result,
      durationMs: Date.now() - startedAt,
    });

    return data.result as T;
  } catch (err) {
    if (
      err instanceof Error &&
      (err.message.startsWith("Solana RPC Error:") || err.message.includes("HTTP error"))
    ) {
      // Already logged above.
      throw err;
    }
    logRpcSettle(logId, {
      status: "error",
      error: err instanceof Error ? err.message : "Unknown error",
      durationMs: Date.now() - startedAt,
    });
    throw err;
  }
}

// ---- getBalance ----

interface BalanceResponse {
  context: { slot: number };
  value: number; // Balance in Lamports
}

export async function getBalance(pubkey: string, cluster: SolanaCluster): Promise<number> {
  // "confirmed" rather than "finalized" — finalized commitment lags a couple
  // of slots behind confirmed, so a balance refresh right after a send/swap
  // (which confirms at "confirmed") could still show the pre-transaction
  // amount if we asked for finalized here.
  const result = await rpcCall<BalanceResponse>(
    "getBalance",
    [pubkey, { commitment: "confirmed" }],
    cluster
  );
  return result.value;
}

// ---- getAccountInfo ----

export interface RpcAccountInfo {
  lamports: number;
  owner: string;
  executable: boolean;
  rentEpoch: number;
  data: [string, string];
}

interface AccountInfoResponse {
  context: { slot: number };
  value: RpcAccountInfo | null;
}

export async function getAccountInfo(
  pubkey: string,
  cluster: SolanaCluster
): Promise<RpcAccountInfo | null> {
  const result = await rpcCall<AccountInfoResponse>(
    "getAccountInfo",
    [pubkey, { encoding: "base64", commitment: "confirmed" }],
    cluster
  );
  return result.value;
}

// ---- getSignaturesForAddress ----

export interface RpcSignatureInfo {
  signature: string;
  slot: number;
  err: any;
  memo: string | null;
  blockTime: number | null;
  confirmationStatus?: string;
}

export async function getSignaturesForAddress(
  pubkey: string,
  cluster: SolanaCluster,
  limit = 8
): Promise<RpcSignatureInfo[]> {
  return rpcCall<RpcSignatureInfo[]>(
    "getSignaturesForAddress",
    [pubkey, { limit }],
    cluster
  );
}

// ---- getTokenAccountsByOwner (jsonParsed) ----

export interface ParsedTokenAccountInfo {
  mint: string;
  owner: string;
  tokenAmount: {
    amount: string;
    decimals: number;
    uiAmount: number | null;
    uiAmountString: string;
  };
}

export interface ParsedTokenAccount {
  pubkey: string;
  account: {
    data: {
      parsed: { info: ParsedTokenAccountInfo; type: string };
      program: string;
      space: number;
    };
    executable: boolean;
    lamports: number;
    owner: string;
    rentEpoch: number;
  };
}

interface TokenAccountsResponse {
  context: { slot: number };
  value: ParsedTokenAccount[];
}

const SPL_TOKEN_PROGRAM_ID = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";

export async function getParsedTokenAccountsByOwner(
  ownerPubkey: string,
  cluster: SolanaCluster,
  filter: { programId?: string; mint?: string } = {}
): Promise<ParsedTokenAccount[]> {
  const filterParam = filter.mint
    ? { mint: filter.mint }
    : { programId: filter.programId || SPL_TOKEN_PROGRAM_ID };

  const result = await rpcCall<TokenAccountsResponse>(
    "getTokenAccountsByOwner",
    [ownerPubkey, filterParam, { encoding: "jsonParsed", commitment: "confirmed" }],
    cluster
  );
  return result.value;
}