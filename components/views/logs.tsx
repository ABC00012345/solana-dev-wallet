"use client";

import { useMemo, useState } from "react";
import {
  Terminal,
  Trash2,
  ChevronDown,
  ChevronRight,
  CheckCircle2,
  XCircle,
  Loader2,
  Clock,
} from "lucide-react";
import { useRpc } from "@/providers/SolanaProvider";
import { useRpcLogs, clearRpcLogs, type RpcLogEntry } from "@/lib/rpcLogStore";
import { cn } from "@/lib/utils";

function statusIcon(status: RpcLogEntry["status"]) {
  switch (status) {
    case "success":
      return <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />;
    case "error":
      return <XCircle className="w-3.5 h-3.5 text-red-400" />;
    default:
      return <Loader2 className="w-3.5 h-3.5 text-amber-400 animate-spin" />;
  }
}

function statusLabelClass(status: RpcLogEntry["status"]) {
  switch (status) {
    case "success":
      return "text-emerald-400 border-emerald-500/20 bg-emerald-500/10";
    case "error":
      return "text-red-400 border-red-500/20 bg-red-500/10";
    default:
      return "text-amber-400 border-amber-500/20 bg-amber-500/10";
  }
}

function formatTime(ts: number) {
  return new Date(ts).toLocaleTimeString(undefined, {
    hour12: false,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function LogRow({ entry }: { entry: RpcLogEntry }) {
  const [open, setOpen] = useState(false);

  return (
    <div className="border border-slate-800 rounded-lg overflow-hidden bg-slate-900/40">
      <button
        onClick={() => setOpen((o) => !o)}
        className="w-full flex items-center gap-3 px-3 py-2.5 text-left hover:bg-slate-800/40 transition-colors"
      >
        {open ? (
          <ChevronDown className="w-3.5 h-3.5 text-slate-500 shrink-0" />
        ) : (
          <ChevronRight className="w-3.5 h-3.5 text-slate-500 shrink-0" />
        )}

        {statusIcon(entry.status)}

        <span className="font-mono text-xs text-slate-200 truncate">{entry.method}</span>

        <span
          className={cn(
            "ml-auto shrink-0 text-[10px] font-bold uppercase tracking-wider border rounded px-1.5 py-0.5",
            statusLabelClass(entry.status)
          )}
        >
          {entry.status}
        </span>

        <span className="shrink-0 text-[10px] text-slate-500 font-mono w-14 text-right">
          {entry.durationMs !== null ? `${entry.durationMs}ms` : "—"}
        </span>

        <span className="shrink-0 flex items-center gap-1 text-[10px] text-slate-500 font-mono w-16">
          <Clock className="w-3 h-3" />
          {formatTime(entry.startedAt)}
        </span>
      </button>

      {open && (
        <div className="px-3 pb-3 space-y-2 border-t border-slate-800 pt-2">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
              Cluster
            </p>
            <p className="font-mono text-xs text-slate-300">{entry.cluster}</p>
          </div>

          <div>
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
              Params
            </p>
            <pre className="font-mono text-[11px] text-slate-300 bg-slate-950 rounded-md p-2 overflow-x-auto max-h-40">
              {JSON.stringify(entry.params, null, 2)}
            </pre>
          </div>

          <div>
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
              {entry.status === "error" ? "Error" : "Result"}
            </p>
            <pre
              className={cn(
                "font-mono text-[11px] rounded-md p-2 overflow-x-auto max-h-56",
                entry.status === "error"
                  ? "bg-red-950/40 text-red-300"
                  : "bg-slate-950 text-slate-300"
              )}
            >
              {entry.status === "error"
                ? entry.error
                : entry.result !== null
                ? JSON.stringify(entry.result, null, 2)
                : "Pending…"}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
}

export function LogsView() {
  const { networkName } = useRpc();
  const logs = useRpcLogs();
  const [filter, setFilter] = useState<"all" | "success" | "error">("all");

  const filtered = useMemo(() => {
    if (filter === "all") return logs;
    return logs.filter((l) => l.status === filter);
  }, [logs, filter]);

  const counts = useMemo(
    () => ({
      total: logs.length,
      success: logs.filter((l) => l.status === "success").length,
      error: logs.filter((l) => l.status === "error").length,
    }),
    [logs]
  );

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-purple-600/10 border border-purple-500/20 flex items-center justify-center">
            <Terminal className="w-4 h-4 text-purple-400" />
          </div>
          <div>
            <h1 className="text-lg font-bold text-slate-100">RPC Inspector</h1>
            <p className="text-xs text-slate-500">
              Live JSON-RPC calls against {networkName}
            </p>
          </div>
        </div>

        <button
          onClick={clearRpcLogs}
          disabled={logs.length === 0}
          className="flex items-center gap-1.5 text-xs font-medium text-slate-400 hover:text-red-400 disabled:opacity-40 disabled:hover:text-slate-400 border border-slate-800 hover:border-red-500/30 rounded-md px-2.5 py-1.5 transition-colors"
        >
          <Trash2 className="w-3.5 h-3.5" />
          Clear
        </button>
      </div>

      {/* Filter tabs */}
      <div className="flex items-center gap-1.5">
        {(
          [
            { id: "all", label: `All (${counts.total})` },
            { id: "success", label: `Success (${counts.success})` },
            { id: "error", label: `Errors (${counts.error})` },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            onClick={() => setFilter(tab.id)}
            className={cn(
              "text-xs font-medium rounded-md px-2.5 py-1.5 border transition-colors",
              filter === tab.id
                ? "bg-purple-600/10 text-purple-400 border-purple-500/20"
                : "text-slate-500 border-transparent hover:text-slate-300 hover:bg-slate-800/50"
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Log list */}
      {filtered.length === 0 ? (
        <div className="border border-dashed border-slate-800 rounded-lg py-12 text-center">
          <Terminal className="w-6 h-6 text-slate-700 mx-auto mb-2" />
          <p className="text-sm text-slate-500">
            {logs.length === 0
              ? "No RPC calls yet. Interact with the wallet to see live requests here."
              : "No logs match this filter."}
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          {filtered.map((entry) => (
            <LogRow key={entry.id} entry={entry} />
          ))}
        </div>
      )}
    </div>
  );
}
