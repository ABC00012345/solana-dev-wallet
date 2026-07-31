import { useSyncExternalStore } from "react";

export type RpcLogStatus = "pending" | "success" | "error";

export interface RpcLogEntry {
  id: string;
  method: string;
  params: unknown[];
  cluster: string;
  status: RpcLogStatus;
  startedAt: number;
  durationMs: number | null;
  result: unknown;
  error: string | null;
}

const MAX_ENTRIES = 200;

let entries: RpcLogEntry[] = [];
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function getSnapshot() {
  return entries;
}

function getServerSnapshot() {
  return entries;
}

/** Called right before a JSON-RPC request goes out. Returns the entry id. */
export function logRpcStart(method: string, params: unknown[], cluster: string): string {
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const entry: RpcLogEntry = {
    id,
    method,
    params,
    cluster,
    status: "pending",
    startedAt: Date.now(),
    durationMs: null,
    result: null,
    error: null,
  };

  entries = [entry, ...entries].slice(0, MAX_ENTRIES);
  emit();
  return id;
}

/** Called once the request settles (success or error). */
export function logRpcSettle(id: string, patch: Partial<RpcLogEntry>) {
  entries = entries.map((e) => (e.id === id ? { ...e, ...patch } : e));
  emit();
}

export function clearRpcLogs() {
  entries = [];
  emit();
}

/** Live-subscribes to the RPC log list. Re-renders on every request/response. */
export function useRpcLogs(): RpcLogEntry[] {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
