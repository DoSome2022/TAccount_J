"use client";

import { useState } from "react";
import { trpc } from "@/lib/trpc/client";

type PendingPayload = {
  input?: { description?: string; entryDate?: string; sourceType?: string; sourceNumber?: string; lines?: unknown[] };
};

function summarize(payload: unknown): string {
  const p = (payload ?? {}) as PendingPayload;
  const input = p.input;
  if (!input) return "—";
  const amount = Array.isArray(input.lines) ? `${input.lines.length} 行` : "—";
  return `${input.entryDate ?? ""} ${input.description ?? ""}（${amount}）`;
}

/** 批核／拒絕整合提交的待批核分錄 */
export function ApprovalsManager() {
  const q = trpc.approval.list.useQuery({ status: "PENDING" });
  const approveM = trpc.approval.approve.useMutation();
  const rejectM = trpc.approval.reject.useMutation();
  const [error, setError] = useState<string | null>(null);

  async function approve(pendingId: string) {
    setError(null);
    if (!confirm("確定批核並寫入正式分錄（Hash 鏈）？")) return;
    try {
      await approveM.mutateAsync({ pendingId });
      q.refetch();
    } catch (e) {
      setError(e instanceof Error ? e.message : "批核失敗");
    }
  }

  async function reject(pendingId: string) {
    setError(null);
    const note = prompt("拒絕原因（可留空）") ?? "";
    try {
      await rejectM.mutateAsync({ pendingId, note: note || undefined });
      q.refetch();
    } catch (e) {
      setError(e instanceof Error ? e.message : "拒絕失敗");
    }
  }

  if (q.isLoading) return <p className="text-sm text-slate-500">載入中…</p>;
  if (q.error) return <p className="text-sm text-red-600">{q.error.message}</p>;
  const rows = q.data ?? [];

  return (
    <div className="space-y-4">
      {error && <p className="text-sm text-red-600">{error}</p>}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-slate-500 bg-slate-50 border-b border-slate-200">
              <th className="py-2 px-4">來源</th>
              <th className="py-2 px-4">來源編號</th>
              <th className="py-2 px-4">內容</th>
              <th className="py-2 px-4">提交者</th>
              <th className="py-2 px-4">時間</th>
              <th className="py-2 px-4 text-right">操作</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr><td colSpan={6} className="py-6 text-center text-slate-400">冇待批核分錄</td></tr>
            ) : rows.map((r) => (
              <tr key={r.id} className="border-b border-slate-100">
                <td className="py-2 px-4">{r.sourceSystem}</td>
                <td className="py-2 px-4 font-mono text-xs">{r.sourceEntryId}</td>
                <td className="py-2 px-4">{summarize(r.payload)}</td>
                <td className="py-2 px-4 text-slate-500">{r.submittedByExternal ?? "—"}</td>
                <td className="py-2 px-4 text-slate-500">{new Date(r.createdAt).toLocaleString()}</td>
                <td className="py-2 px-4 text-right space-x-3">
                  <button
                    disabled={approveM.isPending || rejectM.isPending}
                    onClick={() => approve(r.id)}
                    className="text-xs text-green-600 hover:underline disabled:opacity-40"
                  >
                    批核
                  </button>
                  <button
                    disabled={approveM.isPending || rejectM.isPending}
                    onClick={() => reject(r.id)}
                    className="text-xs text-red-500 hover:underline disabled:opacity-40"
                  >
                    拒絕
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
