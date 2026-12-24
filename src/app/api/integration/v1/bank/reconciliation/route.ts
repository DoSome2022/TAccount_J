import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/server/db";
import { withIntegration } from "@/server/integration/http";
import { CASH_ACCOUNT_CODES } from "@/server/cashflow";
import { summarizeReconciliation } from "@/server/integration/reconcile";

export async function GET(req: NextRequest) {
  return withIntegration(req, async ({ client }) => {
    const monthParam = req.nextUrl.searchParams.get("month");
    const now = new Date();
    const month = monthParam && /^\d{4}-\d{2}$/.test(monthParam)
      ? monthParam
      : `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
    const [y, m] = month.split("-").map(Number);
    const start = new Date(Date.UTC(y, m - 1, 1));
    const end = new Date(Date.UTC(y, m, 1));

    const entries = await prisma.journalEntry.findMany({
      where: { companyId: client.companyId, status: "POSTED", entryDate: { gte: start, lt: end } },
      select: {
        lines: {
          where: { accountCode: { in: [...CASH_ACCOUNT_CODES] } },
          select: { debit: true, credit: true },
        },
      },
    });
    let ledger = new Prisma.Decimal(0);
    for (const e of entries) {
      for (const l of e.lines) ledger = ledger.plus(l.debit).minus(l.credit);
    }
    const txns = await prisma.bankTransaction.findMany({
      where: { companyId: client.companyId, txnDate: { gte: start, lt: end } },
      select: { amount: true, status: true },
    });
    let statement = new Prisma.Decimal(0);
    let matched = 0;
    let unmatched = 0;
    for (const t of txns) {
      statement = statement.plus(t.amount);
      if (t.status === "MATCHED") matched += 1;
      else unmatched += 1;
    }
    const ledgerCents = Number(ledger.mul(100).toDecimalPlaces(0).toString());
    const statementCents = Number(statement.mul(100).toDecimalPlaces(0).toString());
    const summary = summarizeReconciliation({
      ledgerCents,
      statementCents,
      matchedCount: matched,
      unmatchedCount: unmatched,
    });
    return NextResponse.json({
      month,
      ledgerMovementCents: String(ledgerCents),
      statementMovementCents: String(statementCents),
      differenceCents: String(summary.differenceCents),
      reconciled: summary.reconciled,
      transactions: { total: summary.totalCount, matched, unmatched },
    });
  });
}
