/**
 * 會計期間範圍解析 — 香港財政年度制（4月1日 至 翌年3月31日）
 * 將 filter（會計年度 + 月份／全年範圍）解析成 { startPeriod, endPeriod }（YYYY-MM）
 */

export type PeriodRange = {
  startPeriod: string; // "YYYY-MM"
  endPeriod: string;   // "YYYY-MM"
};

export type PeriodFilter = {
  fy: string;                        // 會計年度，例如 "2026-2027"
  mode: "month" | "full";            // 單月 vs 全年
  month?: number;                    // 1-12（mode = month）
  range?: "4-3" | "7-6" | "10-9" | "1-12" | "custom"; // mode = full
  startPeriod?: string;              // custom 起 "YYYY-MM"
  endPeriod?: string;                // custom 訖 "YYYY-MM"
};

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

/** 會計年度「2026-2027」→ 起始西曆年（4月所屬年份，即 2026） */
export function fiscalYearStart(fy: string): number {
  const n = parseInt(fy, 10);
  return Number.isNaN(n) ? new Date().getFullYear() : n;
}

/** 目前會計年度（例如 2026-11 → "2026-2027"） */
export function currentFiscalYear(date: Date = new Date()): string {
  const m = date.getMonth() + 1;
  const y = date.getFullYear();
  return m >= 4 ? `${y}-${y + 1}` : `${y - 1}-${y}`;
}

/** 產生會計年度選項（前後各 span 年） */
export function fiscalYearOptions(span = 3, date: Date = new Date()): string[] {
  const cur = currentFiscalYear(date);
  const start = fiscalYearStart(cur);
  const out: string[] = [];
  for (let i = start - span; i <= start + span; i++) out.push(`${i}-${i + 1}`);
  return out;
}

/** "YYYY-MM" 加 n 個月 */
export function addMonths(period: string, n: number): string {
  const [y, m] = period.split("-").map(Number);
  const total = y * 12 + (m - 1) + n;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  return `${ny}-${pad(nm)}`;
}

/** 預設 filter：今個會計年度 + 全年（4月-3月） */
export function defaultFilter(): PeriodFilter {
  return { fy: currentFiscalYear(), mode: "full", range: "4-3" };
}

/** filter → { startPeriod, endPeriod } */
export function resolveRange(f: PeriodFilter): PeriodRange {
  // 單月
  if (f.mode === "month" && f.month) {
    const start = fiscalYearStart(f.fy);
    const year = f.month >= 4 ? start : start + 1;
    const p = `${year}-${pad(f.month)}`;
    return { startPeriod: p, endPeriod: p };
  }

  // 自訂範圍
  if (f.range === "custom" && f.startPeriod && f.endPeriod) {
    const a = f.startPeriod;
    const b = f.endPeriod;
    return a <= b ? { startPeriod: a, endPeriod: b } : { startPeriod: b, endPeriod: a };
  }

  // 預設範圍（各 12 個月，起月 4/7/10/1）
  const startMonth: Record<string, number> = { "4-3": 4, "7-6": 7, "10-9": 10, "1-12": 1 };
  const sm = startMonth[f.range ?? "4-3"] ?? 4;
  const start = fiscalYearStart(f.fy);
  const startYear = sm >= 4 ? start : start + 1;
  const startPeriod = `${startYear}-${pad(sm)}`;
  return { startPeriod, endPeriod: addMonths(startPeriod, 11) };
}
