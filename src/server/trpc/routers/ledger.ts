/**
 * 高效總帳與報表 router（Phase 4）
 * 效能鐵律：試算表/資產負債表/損益表基於 account_period_balances 快照，
 * 絕不對 journal_lines 全表 SUM()。查詢成本 = O(帳戶數)，與分錄總量無關。
 * 例外：現金流量表（直接法）與逐筆交易試算表必須逐筆讀取「本期」分錄；
 * 屬單期索引範圍查詢（journal_entries [companyId, entryDate]），非全表掃描。
 */
import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { Prisma } from "@/generated/prisma/client";
import { router } from "@/server/trpc/init";
import { authed } from "@/server/trpc/procedures";
import { allAccountBalancesAt } from "@/server/snapshots";
import { prevPeriod, periodOf, nextPeriod } from "@/server/accounting";
import { CASH_ACCOUNT_CODES, summarizeCashFlow } from "@/server/cashflow";
import { recomputeChain } from "@/server/hashchain";

const PERIOD_RE = /^\d{4}-\d{2}$/;

/** 帳戶結餘列：signed balance（借正貸負）拆成試算表的借/貸欄 */
function toTrialRow(a: {
  code: string;
  name: string;
  type: string;
  normal: string;
  balance: Prisma.Decimal;
}) {
  const debit = a.balance.greaterThan(0) ? a.balance : new Prisma.Decimal(0);
  const credit = a.balance.lessThan(0) ? a.balance.negated() : new Prisma.Decimal(0);
  return { ...a, debit, credit };
}

export const ledgerRouter = router({
  /** 試算表：截至指定期別的全帳戶結餘 */
  trialBalance: authed
    .input(z.object({ period: z.string().regex(PERIOD_RE).optional() }))
    .query(async ({ ctx, input }) => {
      const companyId = ctx.session.activeCompanyId;
      if (!companyId) throw new TRPCError({ code: "FORBIDDEN", message: "尚未選擇公司" });

      const period = input.period ?? periodOf(new Date());
      const [accounts, balances] = await Promise.all([
        ctx.prisma.accountChart.findMany({
          where: { companyId, isActive: true },
          select: { code: true, name: true, type: true, normal: true },
          orderBy: { code: "asc" },
        }),
        allAccountBalancesAt(ctx.prisma, companyId, period),
      ]);

      const rows = accounts.map((a) =>
        toTrialRow({ ...a, balance: balances.get(a.code) ?? new Prisma.Decimal(0) }),
      );
      const totalDebit = rows.reduce((s, r) => s.plus(r.debit), new Prisma.Decimal(0));
      const totalCredit = rows.reduce((s, r) => s.plus(r.credit), new Prisma.Decimal(0));

      return { period, rows, totalDebit, totalCredit, balanced: totalDebit.equals(totalCredit) };
    }),

  /** 逐筆交易明細（試算表頁）：日期範圍內全部正式分錄，每筆含借/貸科目與金額。 */
  entriesByPeriod: authed
    .input(z.object({
      startPeriod: z.string().regex(PERIOD_RE),
      endPeriod: z.string().regex(PERIOD_RE),
    }))
    .query(async ({ ctx, input }) => {
      const companyId = ctx.session.activeCompanyId;
      if (!companyId) throw new TRPCError({ code: "FORBIDDEN", message: "尚未選擇公司" });

      const entries = await ctx.prisma.journalEntry.findMany({
        where: {
          companyId,
          status: "POSTED",
          entryDate: {
            gte: new Date(`${input.startPeriod}-01T00:00:00.000Z`),
            lt: new Date(`${nextPeriod(input.endPeriod)}-01T00:00:00.000Z`),
          },
        },
        orderBy: { entryNo: "asc" },
        select: {
          entryNo: true,
          entryDate: true,
          description: true,
          status: true,
          lines: {
            select: {
              accountCode: true,
              account: { select: { name: true } },
              debit: true,
              credit: true,
            },
            orderBy: { accountCode: "asc" },
          },
        },
      });
      return { startPeriod: input.startPeriod, endPeriod: input.endPeriod, entries };
    }),

  /** 資產負債表（快照直讀；含會計恆等式驗證） */
  balanceSheet: authed
    .input(z.object({ period: z.string().regex(PERIOD_RE).optional() }))
    .query(async ({ ctx, input }) => {
      const companyId = ctx.session.activeCompanyId;
      if (!companyId) throw new TRPCError({ code: "FORBIDDEN", message: "尚未選擇公司" });

      const period = input.period ?? periodOf(new Date());
      const [accounts, balances] = await Promise.all([
        ctx.prisma.accountChart.findMany({
          where: { companyId, isActive: true },
          select: { code: true, name: true, type: true },
          orderBy: { code: "asc" },
        }),
        allAccountBalancesAt(ctx.prisma, companyId, period),
      ]);
      const bal = (code: string) => balances.get(code) ?? new Prisma.Decimal(0);

      const group = (types: string[]) =>
        accounts
          .filter((a) => types.includes(a.type))
          .map((a) => ({ code: a.code, name: a.name, balance: bal(a.code) }));

      const assets = group(["ASSET"]);
      const liabilities = group(["LIABILITY"]);
      const equity = group(["EQUITY"]);
      const revenue = group(["REVENUE"]);
      const cogs = group(["COGS"]);
      const expenses = group(["EXPENSE"]);

      const sum = (rows: { balance: Prisma.Decimal }[]) =>
        rows.reduce((s, r) => s.plus(r.balance), new Prisma.Decimal(0));

      const totalAssets = sum(assets);
      const totalLiabilities = sum(liabilities);
      const totalEquity = sum(equity);
      const netIncome = sum(revenue)
        .plus(sum(cogs))
        .plus(sum(expenses));

      const lhs = totalAssets.plus(sum(cogs)).plus(sum(expenses));
      const rhs = totalLiabilities.plus(totalEquity).plus(sum(revenue));
      const identityHolds = lhs.plus(rhs).isZero();

      return {
        period,
        assets,
        liabilities,
        equity,
        netIncome,
        totalAssets,
        totalLiabilities,
        totalEquity,
        identityHolds,
      };
    }),

  /** 損益表：本期異動 = 期末快照 − 期初快照（支援日期範圍） */
  incomeStatement: authed
    .input(z.object({
      startPeriod: z.string().regex(PERIOD_RE),
      endPeriod: z.string().regex(PERIOD_RE),
    }))
    .query(async ({ ctx, input }) => {
      const companyId = ctx.session.activeCompanyId;
      if (!companyId) throw new TRPCError({ code: "FORBIDDEN", message: "尚未選擇公司" });

      const prev = prevPeriod(input.startPeriod);
      const [accounts, cur, pre] = await Promise.all([
        ctx.prisma.accountChart.findMany({
          where: { companyId, isActive: true, type: { in: ["REVENUE", "COGS", "EXPENSE"] } },
          select: { code: true, name: true, type: true },
          orderBy: { code: "asc" },
        }),
        allAccountBalancesAt(ctx.prisma, companyId, input.endPeriod),
        allAccountBalancesAt(ctx.prisma, companyId, prev),
      ]);

      const rows = accounts.map((a) => {
        const curBal = cur.get(a.code) ?? new Prisma.Decimal(0);
        const preBal = pre.get(a.code) ?? new Prisma.Decimal(0);
        const movement = curBal.minus(preBal);
        const amount = a.type === "REVENUE" ? movement.negated() : movement;
        return {
          code: a.code,
          name: a.name,
          type: a.type,
          amount,
        };
      });
      const sumBy = (t: string) =>
        rows.filter((r) => r.type === t).reduce((s, r) => s.plus(r.amount), new Prisma.Decimal(0));

      const revenue = sumBy("REVENUE");
      const cogs = sumBy("COGS");
      const expenses = sumBy("EXPENSE");
      return {
        startPeriod: input.startPeriod,
        endPeriod: input.endPeriod,
        rows,
        revenue,
        cogs,
        grossProfit: revenue.minus(cogs),
        expenses,
        netIncome: revenue.minus(cogs).minus(expenses),
      };
    }),

  /** 現金流量表（直接法）：日期範圍內含現金科目的 POSTED 分錄。 */
  cashFlow: authed
    .input(z.object({
      startPeriod: z.string().regex(PERIOD_RE),
      endPeriod: z.string().regex(PERIOD_RE),
    }))
    .query(async ({ ctx, input }) => {
      const companyId = ctx.session.activeCompanyId;
      if (!companyId) throw new TRPCError({ code: "FORBIDDEN", message: "尚未選擇公司" });

      const prev = prevPeriod(input.startPeriod);
      const [entries, curBalances, preBalances] = await Promise.all([
        ctx.prisma.journalEntry.findMany({
          where: {
            companyId,
            status: "POSTED",
            entryDate: {
              gte: new Date(`${input.startPeriod}-01T00:00:00.000Z`),
              lt: new Date(`${nextPeriod(input.endPeriod)}-01T00:00:00.000Z`),
            },
            lines: { some: { accountCode: { in: [...CASH_ACCOUNT_CODES] } } },
          },
          select: {
            lines: {
              select: { accountCode: true, debit: true, credit: true },
            },
          },
        }),
        allAccountBalancesAt(ctx.prisma, companyId, input.endPeriod),
        allAccountBalancesAt(ctx.prisma, companyId, prev),
      ]);

      const cashTotal = (balances: Map<string, Prisma.Decimal>) =>
        CASH_ACCOUNT_CODES.reduce(
          (sum, code) => sum.plus(balances.get(code) ?? new Prisma.Decimal(0)),
          new Prisma.Decimal(0),
        );

      const openingCash = cashTotal(preBalances);
      const closingCash = cashTotal(curBalances);
      const netChange = closingCash.minus(openingCash);
      const flows = summarizeCashFlow(entries);

      return {
        startPeriod: input.startPeriod,
        endPeriod: input.endPeriod,
        openingCash,
        closingCash,
        netChange,
        operating: flows.operating,
        investing: flows.investing,
        financing: flows.financing,
        totalFlows: flows.totalFlows,
        reconciled: flows.totalFlows.equals(netChange),
      };
    }),

  /** T Account 對數：單一科目在某期別範圍內的逐筆借貸明細 */
  tAccount: authed
    .input(z.object({
      accountCode: z.string(),
      startPeriod: z.string().regex(PERIOD_RE),
      endPeriod: z.string().regex(PERIOD_RE),
    }))
    .query(async ({ ctx, input }) => {
      const companyId = ctx.session.activeCompanyId;
      if (!companyId) throw new TRPCError({ code: "FORBIDDEN", message: "尚未選擇公司" });

      const account = await ctx.prisma.accountChart.findFirst({
        where: { companyId, code: input.accountCode, isActive: true },
        select: { code: true, name: true, type: true, normal: true },
      });
      if (!account) throw new TRPCError({ code: "NOT_FOUND", message: "科目不存在" });

      const entries = await ctx.prisma.journalEntry.findMany({
        where: {
          companyId,
          status: "POSTED",
          entryDate: {
            gte: new Date(`${input.startPeriod}-01T00:00:00.000Z`),
            lt: new Date(`${nextPeriod(input.endPeriod)}-01T00:00:00.000Z`),
          },
          lines: { some: { accountCode: input.accountCode } },
        },
        orderBy: [{ entryDate: "asc" }, { entryNo: "asc" }],
        select: {
          entryNo: true,
          entryDate: true,
          description: true,
          lines: {
            select: { accountCode: true, account: { select: { name: true } }, debit: true, credit: true },
          },
        },
      });

      const rows = entries.map((e) => {
        const mine = e.lines.filter((l) => l.accountCode === input.accountCode);
        const debit = mine.reduce((s, l) => s.plus(l.debit), new Prisma.Decimal(0));
        const credit = mine.reduce((s, l) => s.plus(l.credit), new Prisma.Decimal(0));
        // 對方科目：彙總所有非本科目明細（一對多分錄不可只顯示第一筆）
        const others = new Map<string, string>();
        for (const l of e.lines) {
          if (l.accountCode !== input.accountCode) {
            others.set(l.accountCode, l.account?.name ?? l.accountCode);
          }
        }
        return {
          entryNo: e.entryNo,
          entryDate: e.entryDate,
          description: e.description,
          debit,
          credit,
          counterpartCode: [...others.keys()].join("、"),
          counterpartName: [...others.values()].join("、"),
        };
      });

      const totalDebit = rows.reduce((s, r) => s.plus(r.debit), new Prisma.Decimal(0));
      const totalCredit = rows.reduce((s, r) => s.plus(r.credit), new Prisma.Decimal(0));

      return { account, rows, totalDebit, totalCredit };
    }),

  /** Hash 鏈完整性校驗（隨時檢查歷史分錄是否遭竄改） */
  verifyChain: authed.query(async ({ ctx }) => {
    const companyId = ctx.session.activeCompanyId;
    if (!companyId) throw new TRPCError({ code: "FORBIDDEN", message: "尚未選擇公司" });

    const company = await ctx.prisma.company.findUniqueOrThrow({
      where: { id: companyId },
      select: { genesisHash: true },
    });
    const entries = await ctx.prisma.journalEntry.findMany({
      where: { companyId },
      orderBy: { entryNo: "asc" },
      include: {
        lines: {
          select: { accountCode: true, debit: true, credit: true, description: true },
          orderBy: { accountCode: "asc" },
        },
      },
    });
    const broken = recomputeChain(
      company.genesisHash,
      entries.map((e) => ({
        entryNo: e.entryNo,
        entryDate: e.entryDate,
        description: e.description,
        hash: e.hash,
        prevHash: e.prevHash,
        status: e.status,
        lines: e.lines.map((l) => ({
          accountCode: l.accountCode,
          debit: l.debit.toFixed(2),
          credit: l.credit.toFixed(2),
          description: l.description,
        })),
      })),
    );
    return {
      ok: broken.length === 0,
      checked: entries.length,
      genesisHash: company.genesisHash,
      broken: broken.map((b) => ({ entryNo: b.entryNo, expected: b.expected, stored: b.stored })),
    };
  }),
});
