"use client";

import { useState } from "react";
import { trpc } from "@/lib/trpc/client";

function fmt(n: unknown): string {
  return Number(n).toFixed(2);
}
function fmtDate(d: string | Date): string {
  return new Date(d).toLocaleDateString();
}

function TPanel({ code, name, data, loading, error }: {
  code: string;
  name: string;
  data: any;
  loading: boolean;
  error?: string;
}) {
  if (loading) return <div className="rounded-xl border border-slate-200 p-6 text-sm text-slate-700">載入中…</div>;
  if (error) return <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-sm text-red-600">{error}</div>;
  const rows = data?.rows ?? [];
  const debitRows = rows.filter((r: any) => Number(r.debit) > 0);
  const creditRows = rows.filter((r: any) => Number(r.credit) > 0);

  return (
    <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
      <div className="px-4 py-2.5 border-b border-slate-200 bg-slate-50 text-center font-semibold">
        {code} {name}
      </div>
      <div className="grid grid-cols-2 text-sm">
        <div className="border-r border-slate-200">
          <div className="px-3 py-1.5 bg-slate-50 border-b border-slate-100 text-center text-slate-700 font-medium">借方 Dr</div>
          {debitRows.map((r: any, i: number) => (
            <div key={`d${r.entryNo}-${i}`} className="px-3 py-1.5 border-b border-slate-100">
              <div className="text-xs text-slate-600">{fmtDate(r.entryDate)} · #{String(r.entryNo).padStart(3, "0")}</div>
              <div className="flex justify-between gap-2">
                <span className="text-black truncate">{r.counterpartName || r.counterpartCode}</span>
                <span className="font-mono">{fmt(r.debit)}</span>
              </div>
            </div>
          ))}
          <div className="px-3 py-1.5 flex justify-between font-semibold">
            <span>合計</span><span className="font-mono">{fmt(data?.totalDebit ?? 0)}</span>
          </div>
        </div>
        <div>
          <div className="px-3 py-1.5 bg-slate-50 border-b border-slate-100 text-center text-slate-700 font-medium">貸方 Cr</div>
          {creditRows.map((r: any, i: number) => (
            <div key={`c${r.entryNo}-${i}`} className="px-3 py-1.5 border-b border-slate-100">
              <div className="text-xs text-slate-600">{fmtDate(r.entryDate)} · #{String(r.entryNo).padStart(3, "0")}</div>
              <div className="flex justify-between gap-2">
                <span className="text-black truncate">{r.counterpartName || r.counterpartCode}</span>
                <span className="font-mono">{fmt(r.credit)}</span>
              </div>
            </div>
          ))}
          <div className="px-3 py-1.5 flex justify-between font-semibold">
            <span>合計</span><span className="font-mono">{fmt(data?.totalCredit ?? 0)}</span>
          </div>
        </div>
      </div>
    </div>
  );
}

export function TAccount() {
  const accounts = trpc.account.list.useQuery();
  const [period, setPeriod] = useState(() => new Date().toISOString().slice(0, 7));
  const [leftCode, setLeftCode] = useState("");
  const [rightCode, setRightCode] = useState("");

  const left = trpc.ledger.tAccount.useQuery(
    { accountCode: leftCode, startPeriod: period, endPeriod: period },
    { enabled: !!leftCode },
  );
  const right = trpc.ledger.tAccount.useQuery(
    { accountCode: rightCode, startPeriod: period, endPeriod: period },
    { enabled: !!rightCode },
  );

  const list = accounts.data ?? [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <span className="text-black font-medium">期別</span>
        <input type="month" value={period} onChange={(e) => setPeriod(e.target.value)} className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm" />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-2">
          <select value={leftCode} onChange={(e) => setLeftCode(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm bg-white">
            <option value="">選擇科目（左）</option>
            {list.map((a) => (
              <option key={a.code} value={a.code}>{a.code} {a.name}</option>
            ))}
          </select>
          <TPanel code={leftCode} name={list.find((a) => a.code === leftCode)?.name ?? ""} data={left.data} loading={left.isLoading} error={left.error?.message} />
        </div>
        <div className="space-y-2">
          <select value={rightCode} onChange={(e) => setRightCode(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm bg-white">
            <option value="">選擇科目（右）</option>
            {list.map((a) => (
              <option key={a.code} value={a.code}>{a.code} {a.name}</option>
            ))}
          </select>
          <TPanel code={rightCode} name={list.find((a) => a.code === rightCode)?.name ?? ""} data={right.data} loading={right.isLoading} error={right.error?.message} />
        </div>
      </div>
    </div>
  );
}
