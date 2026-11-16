"use client";

import {
  type PeriodFilter,
  fiscalYearOptions,
  resolveRange,
} from "@/lib/period-range";

const MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

const RANGES: { value: string; label: string }[] = [
  { value: "4-3", label: "4月-3月（財政年度）" },
  { value: "7-6", label: "7月-6月" },
  { value: "10-9", label: "10月-9月" },
  { value: "1-12", label: "1月-12月" },
  { value: "custom", label: "其他" },
];

function monthLabel(fy: string, m: number): string {
  const start = parseInt(fy, 10);
  const year = m >= 4 ? start : start + 1;
  return `${m}月 (${year})`;
}

export function PeriodFilterBar({
  value,
  onChange,
}: {
  value: PeriodFilter;
  onChange: (f: PeriodFilter) => void;
}) {
  const fys = fiscalYearOptions();
  const r = resolveRange(value);

  return (
    <div className="flex flex-wrap items-center gap-3 text-sm">
      <span className="text-slate-600 font-medium">期間</span>

      {/* 會計年度 */}
      <select
        value={value.fy}
        onChange={(e) => onChange({ ...value, fy: e.target.value })}
        className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm bg-white"
      >
        {fys.map((fy) => (
          <option key={fy} value={fy}>
            {fy}
          </option>
        ))}
      </select>

      {/* 月份 / 全年 */}
      <select
        value={value.mode === "full" ? "full" : String(value.month ?? 1)}
        onChange={(e) => {
          const v = e.target.value;
          if (v === "full") onChange({ ...value, mode: "full", range: value.range ?? "4-3" });
          else onChange({ ...value, mode: "month", month: Number(v) });
        }}
        className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm bg-white"
      >
        {MONTHS.map((m) => (
          <option key={m} value={m}>
            {monthLabel(value.fy, m)}
          </option>
        ))}
        <option value="full">全年</option>
      </select>

      {/* 全年 → 範圍 */}
      {value.mode === "full" && (
        <select
          value={value.range ?? "4-3"}
          onChange={(e) => onChange({ ...value, range: e.target.value as PeriodFilter["range"] })}
          className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm bg-white"
        >
          {RANGES.map((r) => (
            <option key={r.value} value={r.value}>
              {r.label}
            </option>
          ))}
        </select>
      )}

      {/* 其他 → 兩個月份 picker */}
      {value.mode === "full" && value.range === "custom" && (
        <>
          <input
            type="month"
            value={value.startPeriod ?? ""}
            onChange={(e) => onChange({ ...value, startPeriod: e.target.value })}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
          />
          <span className="text-slate-400">至</span>
          <input
            type="month"
            value={value.endPeriod ?? ""}
            onChange={(e) => onChange({ ...value, endPeriod: e.target.value })}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
          />
        </>
      )}

      <span className="text-xs text-slate-400">
        {r.startPeriod} ~ {r.endPeriod}
      </span>
    </div>
  );
}
